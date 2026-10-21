//! Propriétaire des dépôts. Git refuse un dépôt dont le dossier n'appartient pas à
//! l'utilisateur courant (« dubious ownership »). Sous Windows, tout ce que crée un
//! programme lancé en administrateur appartient au groupe « Administrateurs » : un dépôt
//! cloné ainsi est ensuite refusé par Git (et les autres clients) lancés normalement.
//! Même chose sous macOS et Linux pour un dépôt créé avec `sudo` (propriétaire root).
//!
//! Deux remèdes : rendre le dossier à l'utilisateur après l'avoir créé, et, pour un dépôt
//! existant, l'ajouter aux dossiers de confiance (`safe.directory`, configuration globale).

use std::path::Path;
use std::process::Command;
use std::sync::OnceLock;

use git2::Config;

use crate::error::Result;
use crate::identity;

/// Gitsune tourne-t-il avec des droits élevés (administrateur sous Windows, root ailleurs) ?
pub fn is_elevated() -> bool {
    static ELEVATED: OnceLock<bool> = OnceLock::new();
    *ELEVATED.get_or_init(detect_elevation)
}

#[cfg(windows)]
fn detect_elevation() -> bool {
    use std::os::windows::process::CommandExt;
    // Niveau d'intégrité « élevé » (S-1-16-12288) dans le jeton : processus élevé.
    Command::new("whoami")
        .arg("/groups")
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).contains("S-1-16-12288"))
        .unwrap_or(false)
}

#[cfg(unix)]
fn detect_elevation() -> bool {
    Command::new("id")
        .arg("-u")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "0")
        .unwrap_or(false)
}

/// Après la création d'un dépôt (clone, init) avec des droits élevés : le dossier est
/// rendu à l'utilisateur, pour que Git et les autres outils l'acceptent ensuite.
pub fn after_create(path: &str) {
    if is_elevated() {
        let _ = give_back(Path::new(path));
    }
}

/// Rend le dossier (récursivement) à l'utilisateur de la session.
#[cfg(windows)]
pub fn give_back(path: &Path) -> Result<()> {
    use std::os::windows::process::CommandExt;
    let user = match (std::env::var("USERDOMAIN"), std::env::var("USERNAME")) {
        (Ok(domain), Ok(name)) => format!("{domain}\\{name}"),
        (_, Ok(name)) => name,
        _ => return Ok(()),
    };
    let status = Command::new("icacls")
        .arg(path)
        .args(["/setowner", &user, "/T", "/C", "/Q"])
        .creation_flags(0x0800_0000)
        .status()?;
    if !status.success() {
        crate::bail!(Io, path.to_string_lossy());
    }
    Ok(())
}

/// Sous `sudo`, rend le dossier à l'utilisateur qui l'a lancé (`SUDO_UID`, `SUDO_GID`).
#[cfg(unix)]
pub fn give_back(path: &Path) -> Result<()> {
    let id = |key: &str| std::env::var(key).ok().and_then(|v| v.parse::<u32>().ok());
    let (Some(uid), gid) = (id("SUDO_UID"), id("SUDO_GID")) else {
        return Ok(());
    };
    fn walk(path: &Path, uid: u32, gid: Option<u32>) -> std::io::Result<()> {
        std::os::unix::fs::lchown(path, Some(uid), gid)?;
        if path.is_dir() && !path.is_symlink() {
            for entry in std::fs::read_dir(path)? {
                walk(&entry?.path(), uid, gid)?;
            }
        }
        Ok(())
    }
    walk(path, uid, gid)?;
    Ok(())
}

/// Chemin tel que Git l'écrit dans `safe.directory` (barres obliques, même sous Windows).
pub fn safe_directory_value(path: &str) -> String {
    let path = path.trim().replace('\\', "/");
    path.trim_end_matches('/').to_string()
}

/// Ajoute le dossier aux dossiers de confiance de Git (`git config --global --add
/// safe.directory …`), s'il n'y est pas déjà.
pub fn trust(path: &str) -> Result<()> {
    let file = identity::global_config_file().ok_or_else(|| crate::err!(Io, "~/.gitconfig"))?;
    trust_in(&file, path)
}

/// Comme [`trust`], dans un fichier de configuration donné (tests).
pub fn trust_in(file: &Path, path: &str) -> Result<()> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if !file.exists() {
        std::fs::write(file, "")?;
    }
    let mut config = Config::open(file)?;
    let value = safe_directory_value(path);
    let mut present = false;
    if let Ok(mut entries) = config.multivar("safe.directory", None) {
        while let Some(Ok(entry)) = entries.next() {
            if entry
                .value()
                .is_ok_and(|v| safe_directory_value(v) == value)
            {
                present = true;
            }
        }
    }
    if !present {
        config.set_multivar("safe.directory", "^$", &value)?;
    }
    Ok(())
}
