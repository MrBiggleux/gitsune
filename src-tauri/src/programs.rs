//! Ce que Gitsune lance ou écrit à la demande de l'interface, gardé côté moteur pour qu'une
//! faille de la webview ne vaille pas exécution de code :
//!
//! - **programmes approuvés** (`<config>/programs.json`) : commande du terminal, outil de
//!   fusion et commandes personnalisées. Un changement passe par une confirmation **native**
//!   (hors de la webview) qui montre la commande exacte ; l'interface ne fait ensuite que
//!   demander « ouvrir le terminal », « lancer l'outil de fusion » ou « exécuter la commande
//!   n° … » ;
//! - **scripts de package.json et fichiers de script** du dépôt : relus par le moteur,
//!   approuvés une fois par dépôt et par script (confirmation native, à nouveau si le script
//!   change : sa commande, ou l'empreinte SHA-256 du fichier) ;
//! - **ouverture de fichiers** : un fichier exécutable (programme, script, raccourci) n'est
//!   jamais ouvert, seulement montré dans son dossier ;
//! - **fichiers de réglages** : écrits ou lus seulement à l'emplacement choisi dans un
//!   dialogue natif ouvert par le moteur.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use gitsune_core::merge_tool::MergeTool;
use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Programmes approuvés par l'utilisateur.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Programs {
    /// Commande du terminal (`None` : celui du système).
    #[serde(default)]
    pub terminal: Option<String>,
    /// Outil de fusion externe (`None` : aucun).
    #[serde(default)]
    pub merge_tool: Option<MergeTool>,
    /// Commandes personnalisées (scripts lancés dans un terminal).
    #[serde(default)]
    pub commands: Vec<CustomCommand>,
    /// Scripts de package.json autorisés (dépôt, dossier, nom, commande approuvée).
    #[serde(default)]
    pub package_scripts: Vec<ApprovedScript>,
    /// Fichiers de script autorisés (dépôt, chemin relatif, empreinte du contenu approuvé).
    #[serde(default)]
    pub script_files: Vec<ApprovedFile>,
}

/// Commande personnalisée : un script exécuté dans un terminal, dans le dossier du dépôt.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomCommand {
    pub id: String,
    pub name: String,
    /// Script (plusieurs lignes), pour le shell du profil.
    pub script: String,
    /// Profil du terminal (`None` : shell par défaut des scripts).
    #[serde(default)]
    pub profile: Option<String>,
    /// Dépôt où la commande est proposée (`None` : tous).
    #[serde(default)]
    pub repo: Option<String>,
    /// Masquée du menu Commandes et de la palette (toujours dans les paramètres).
    #[serde(default)]
    pub hidden: bool,
    /// Exécutée en administrateur (invite UAC sous Windows, `sudo` ailleurs).
    #[serde(default)]
    pub admin: bool,
}

/// Script de package.json autorisé, tel qu'il était à l'autorisation.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApprovedScript {
    pub repo: String,
    /// Dossier du package.json dans le dépôt (vide : la racine).
    #[serde(default)]
    pub dir: String,
    pub name: String,
    pub command: String,
}

/// Fichier de script autorisé, tel qu'il était à l'autorisation.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ApprovedFile {
    pub repo: String,
    /// Chemin relatif au dépôt, avec des `/`.
    pub path: String,
    /// Empreinte SHA-256 (hexadécimale) du contenu approuvé.
    pub sha256: String,
}

pub struct ProgramsStore {
    file: PathBuf,
    data: Mutex<Programs>,
}

impl ProgramsStore {
    pub fn load(file: PathBuf) -> Self {
        let data = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            file,
            data: Mutex::new(data),
        }
    }

    pub fn get(&self) -> Programs {
        self.data.lock().map(|d| d.clone()).unwrap_or_default()
    }

    fn save(&self, next: Programs) -> Result<(), Error> {
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(&next).map_err(|e| err!(Io).detail(e))?;
        std::fs::write(&self.file, text)?;
        *self.data.lock().map_err(|e| err!(Task).detail(e))? = next;
        Ok(())
    }

    /// Change la commande du terminal (vide : celui du système) ; une nouvelle commande doit
    /// être acceptée dans un dialogue natif. Renvoie `false` si l'utilisateur refuse.
    pub fn set_terminal(&self, app: &tauri::AppHandle, command: &str) -> Result<bool, Error> {
        let command = command.trim();
        let next = (!command.is_empty()).then(|| command.to_string());
        let current = self.get();
        if current.terminal == next {
            return Ok(true);
        }
        if let Some(command) = &next {
            if !approve(app, "Commande du terminal", command) {
                return Ok(false);
            }
        }
        self.save(Programs {
            terminal: next,
            ..current
        })?;
        Ok(true)
    }

    /// Change l'outil de fusion (`None` : aucun) ; un nouvel outil doit être accepté.
    pub fn set_merge_tool(
        &self,
        app: &tauri::AppHandle,
        tool: Option<MergeTool>,
    ) -> Result<bool, Error> {
        let next = tool.filter(|t| !t.path.trim().is_empty());
        let current = self.get();
        if current.merge_tool == next {
            return Ok(true);
        }
        if let Some(tool) = &next {
            let shown = format!("{} {}", tool.path, tool.args);
            if !approve(app, "Outil de fusion", shown.trim()) {
                return Ok(false);
            }
        }
        self.save(Programs {
            merge_tool: next,
            ..current
        })?;
        Ok(true)
    }

    /// Ajoute ou modifie une commande personnalisée ; un script nouveau ou changé doit être
    /// accepté dans un dialogue natif. Renvoie `false` si l'utilisateur refuse.
    pub fn set_command(
        &self,
        app: &tauri::AppHandle,
        command: CustomCommand,
    ) -> Result<bool, Error> {
        let command = clean_command(command)?;
        let current = self.get();
        if !is_known(&current, &command) {
            let (title, shown) = if command.admin {
                (
                    "Commande personnalisée (administrateur)",
                    format!(
                        "« {} », exécutée en administrateur :\n\n{}",
                        command.name, command.script
                    ),
                )
            } else {
                (
                    "Commande personnalisée",
                    format!("« {} »\n\n{}", command.name, command.script),
                )
            };
            if !approve(app, title, &shown) {
                return Ok(false);
            }
        }
        self.save(with_command(current, command))?;
        Ok(true)
    }

    /// Retire une commande personnalisée.
    pub fn delete_command(&self, id: &str) -> Result<(), Error> {
        let mut next = self.get();
        next.commands.retain(|c| c.id != id);
        self.save(next)
    }

    /// Commande personnalisée `id`.
    pub fn command(&self, id: &str) -> Option<CustomCommand> {
        self.get().commands.into_iter().find(|c| c.id == id)
    }

    /// Le script `name` du package.json du dossier `dir` de `repo` peut-il s'exécuter ? Déjà
    /// autorisé tel quel, ou accepté maintenant dans un dialogue natif (`false` : refusé).
    pub fn allow_package_script(
        &self,
        app: &tauri::AppHandle,
        repo: &str,
        dir: &str,
        name: &str,
        command: &str,
    ) -> Result<bool, Error> {
        let current = self.get();
        let script = ApprovedScript {
            repo: repo.into(),
            dir: dir.into(),
            name: name.into(),
            command: command.into(),
        };
        if is_approved(&current, &script) {
            return Ok(true);
        }
        let file = if dir.is_empty() {
            "package.json".to_string()
        } else {
            format!("{dir}/package.json")
        };
        let accepted = ask(
            app,
            "Autoriser : script de package.json",
            &format!(
                "Gitsune va exécuter le script « {name} » de {file}, dans le dépôt :\n{repo}\n\n{command}\n\nIl vient du dépôt : ne l'autorisez que si vous faites confiance à son contenu. Gitsune redemandera s'il change."
            ),
        );
        if !accepted {
            return Ok(false);
        }
        self.save(with_approved(current, script))?;
        Ok(true)
    }

    /// Le fichier de script `path` (relatif à `repo`, de contenu `content`) peut-il
    /// s'exécuter ? Déjà autorisé avec ce contenu, ou accepté maintenant dans un dialogue
    /// natif qui en montre le début (`false` : refusé).
    pub fn allow_script_file(
        &self,
        app: &tauri::AppHandle,
        repo: &str,
        path: &str,
        content: &str,
    ) -> Result<bool, Error> {
        let current = self.get();
        let file = ApprovedFile {
            repo: repo.into(),
            path: path.into(),
            sha256: sha256(content),
        };
        if current.script_files.contains(&file) {
            return Ok(true);
        }
        let accepted = ask(
            app,
            "Autoriser : fichier de script",
            &format!(
                "Gitsune va exécuter le fichier « {path} » du dépôt :\n{repo}\n\n{}\n\nIl vient du dépôt : ne l'autorisez que si vous faites confiance à son contenu. Gitsune redemandera s'il change.",
                preview(content)
            ),
        );
        if !accepted {
            return Ok(false);
        }
        self.save(with_approved_file(current, file))?;
        Ok(true)
    }
}

/// Commande nettoyée (espaces autour du nom, champs vides), refusée si incomplète.
fn clean_command(command: CustomCommand) -> Result<CustomCommand, Error> {
    let filled = |v: Option<String>| v.map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let command = CustomCommand {
        id: command.id.trim().to_string(),
        name: command.name.trim().to_string(),
        script: command.script.trim_end().to_string(),
        profile: filled(command.profile),
        repo: filled(command.repo),
        ..command
    };
    if command.id.is_empty() || command.name.is_empty() {
        bail!(NameRequired);
    }
    if command.script.trim().is_empty() {
        bail!(CommandFailed, command.name);
    }
    Ok(command)
}

/// `command` déjà approuvée telle quelle : même script, sans élévation nouvelle (masquer une
/// commande ou lui retirer l'élévation ne redemande rien).
fn is_known(programs: &Programs, command: &CustomCommand) -> bool {
    programs
        .commands
        .iter()
        .any(|c| c.id == command.id && c.script == command.script && (c.admin || !command.admin))
}

/// `programs` avec `command` ajoutée, ou remplaçant celle de même identifiant (à sa place).
fn with_command(mut programs: Programs, command: CustomCommand) -> Programs {
    match programs.commands.iter_mut().find(|c| c.id == command.id) {
        Some(existing) => *existing = command,
        None => programs.commands.push(command),
    }
    programs
}

fn is_approved(programs: &Programs, script: &ApprovedScript) -> bool {
    programs.package_scripts.contains(script)
}

/// `programs` avec le script autorisé (remplace une autorisation plus ancienne).
fn with_approved(mut programs: Programs, script: ApprovedScript) -> Programs {
    programs
        .package_scripts
        .retain(|s| !(s.repo == script.repo && s.dir == script.dir && s.name == script.name));
    programs.package_scripts.push(script);
    programs
}

/// `programs` avec le fichier autorisé (remplace une autorisation plus ancienne).
fn with_approved_file(mut programs: Programs, file: ApprovedFile) -> Programs {
    programs
        .script_files
        .retain(|f| !(f.repo == file.repo && f.path == file.path));
    programs.script_files.push(file);
    programs
}

/// Empreinte SHA-256 en hexadécimal.
fn sha256(text: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Lignes montrées dans la confirmation d'un fichier de script : son début, lignes longues
/// coupées.
const PREVIEW_LINES: usize = 20;
const PREVIEW_WIDTH: usize = 120;

/// Début d'un script pour la confirmation (et le nombre de lignes qui suivent).
fn preview(content: &str) -> String {
    let lines: Vec<&str> = content.lines().collect();
    let mut shown: Vec<String> = lines
        .iter()
        .take(PREVIEW_LINES)
        .map(|line| {
            if line.chars().count() > PREVIEW_WIDTH {
                let cut: String = line.chars().take(PREVIEW_WIDTH - 1).collect();
                format!("{cut}…")
            } else {
                line.to_string()
            }
        })
        .collect();
    if lines.len() > PREVIEW_LINES {
        shown.push(format!(
            "… ({} lignes de plus)",
            lines.len() - PREVIEW_LINES
        ));
    }
    shown.join("\n")
}

/// Confirmation native : la webview ne peut ni l'afficher à sa façon ni y répondre.
fn approve(app: &tauri::AppHandle, what: &str, command: &str) -> bool {
    ask(
        app,
        &format!("Autoriser : {what}"),
        &format!(
            "Gitsune lancera ce programme à votre demande :\n\n{command}\n\nNe l'autorisez que si vous venez de le saisir ou de le choisir dans les Réglages."
        ),
    )
}

/// Dialogue natif Autoriser / Refuser.
pub(crate) fn ask(app: &tauri::AppHandle, title: &str, message: &str) -> bool {
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Autoriser".into(),
            "Refuser".into(),
        ))
        .blocking_show()
}

/* ── Ouverture de fichiers ─────────────────────────────────────────────────────── */

/// Extensions qui lancent un programme quand le système « ouvre » le fichier (Windows,
/// macOS, Linux confondus) : un fichier de dépôt cloné ne doit pas s'exécuter d'un clic.
const EXECUTABLE: &[&str] = &[
    // Windows
    "exe",
    "com",
    "bat",
    "cmd",
    "ps1",
    "psm1",
    "psd1",
    "ps1xml",
    "vbs",
    "vbe",
    "js",
    "jse",
    "wsf",
    "wsh",
    "msi",
    "msp",
    "mst",
    "scr",
    "pif",
    "lnk",
    "hta",
    "cpl",
    "reg",
    "msc",
    "inf",
    "chm",
    "appref-ms",
    "application",
    "gadget",
    "scf",
    "settingcontent-ms",
    "appx",
    "appxbundle",
    "msix",
    "msixbundle",
    "library-ms",
    "url",
    "xll",
    "sys",
    "dll",
    "wsc",
    "sct",
    "ws",
    "appinstaller",
    "diagcab",
    "diagcfg",
    "website",
    "search-ms",
    "searchconnector-ms",
    "theme",
    "themepack",
    "msu",
    "cab",
    "xbap",
    "iso",
    "img",
    "vhd",
    "vhdx",
    // macOS
    "app",
    "command",
    "tool",
    "terminal",
    "workflow",
    "scpt",
    "scptd",
    "pkg",
    "mpkg",
    "action",
    "osx",
    "dylib",
    "kext",
    "prefpane",
    "inetloc",
    "fileloc",
    "webloc",
    "dmg",
    "mobileconfig",
    "jnlp",
    // Linux et scripts
    "desktop",
    "sh",
    "bash",
    "zsh",
    "fish",
    "csh",
    "ksh",
    "run",
    "bin",
    "appimage",
    "deb",
    "rpm",
    "flatpakref",
    "snap",
    "so",
    // Interpréteurs associés par défaut sur certains systèmes
    "jar",
    "py",
    "pyw",
    "pyc",
    "pyz",
    "rb",
    "pl",
    "php",
];

/// Le fichier (ou dossier `.app`) lancerait un programme s'il était ouvert.
pub fn is_executable(path: &Path) -> bool {
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if EXECUTABLE.contains(&extension.as_str()) {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            return meta.is_file() && meta.permissions().mode() & 0o111 != 0;
        }
    }
    false
}

/// Ouvre un fichier ou un dossier avec l'application du système ; un exécutable est refusé
/// (`ExecutableFile`) : l'interface propose alors de le montrer dans son dossier.
pub fn open_path(path: &str) -> Result<(), Error> {
    let target = Path::new(path);
    if !target.exists() {
        bail!(PathNotFound, path);
    }
    if is_executable(target) {
        bail!(ExecutableFile, path);
    }
    tauri_plugin_opener::open_path(target, None::<&str>).map_err(|e| err!(Io).detail(e))
}

/// Montre un fichier dans le gestionnaire de fichiers (sans l'ouvrir).
pub fn reveal_path(path: &str) -> Result<(), Error> {
    let target = Path::new(path);
    if !target.exists() {
        bail!(PathNotFound, path);
    }
    tauri_plugin_opener::reveal_item_in_dir(target).map_err(|e| err!(Io).detail(e))
}

/* ── Fichiers de réglages ──────────────────────────────────────────────────────── */

/// Taille maximale d'un fichier de réglages (le registre de milliers de dépôts en fait
/// quelques mégaoctets) : au-delà, ce n'est pas un export de Gitsune.
const SETTINGS_FILE_MAX: u64 = 32 * 1024 * 1024;

/// Fichier de réglages choisi dans le dialogue natif d'enregistrement, puis écrit ; `None` :
/// dialogue annulé. L'interface ne donne jamais de chemin.
pub fn save_settings_file(
    app: &tauri::AppHandle,
    content: &str,
    file_name: &str,
    title: &str,
    filter: &str,
) -> Result<Option<String>, Error> {
    let saved = save_text_file(app, content, file_name, title, filter, "json")?;
    if let Some(path) = &saved {
        log::info!("réglages exportés dans {path}");
    }
    Ok(saved)
}

/// Texte enregistré là où l'utilisateur le choisit (dialogue natif, dossier personnel
/// proposé) ; `None` : annulé.
pub fn save_text_file(
    app: &tauri::AppHandle,
    content: &str,
    file_name: &str,
    title: &str,
    filter: &str,
    extension: &str,
) -> Result<Option<String>, Error> {
    let mut dialog = app
        .dialog()
        .file()
        .set_title(title)
        .set_file_name(safe_file_name(file_name))
        .add_filter(filter, &[extension]);
    if let Some(home) = dirs_home() {
        dialog = dialog.set_directory(home);
    }
    let Some(path) = dialog
        .blocking_save_file()
        .and_then(|p| p.as_path().map(Path::to_path_buf))
    else {
        return Ok(None);
    };
    std::fs::write(&path, content)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Fichier de réglages choisi dans le dialogue natif d'ouverture, et son contenu.
pub fn open_settings_file(
    app: &tauri::AppHandle,
    title: &str,
    filter: &str,
) -> Result<Option<(String, String)>, Error> {
    let Some(path) = app
        .dialog()
        .file()
        .set_title(title)
        .add_filter(filter, &["json"])
        .blocking_pick_file()
        .and_then(|p| p.as_path().map(Path::to_path_buf))
    else {
        return Ok(None);
    };
    if std::fs::metadata(&path)?.len() > SETTINGS_FILE_MAX {
        return Err(err!(Io).detail("fichier trop volumineux pour un export de Gitsune"));
    }
    let content = std::fs::read_to_string(&path)?;
    Ok(Some((path.to_string_lossy().into_owned(), content)))
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Nom proposé sans dossier (le dialogue choisit l'emplacement).
fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name).trim();
    if base.is_empty() || base == "." || base == ".." {
        "gitsune-reglages.json".into()
    } else {
        base.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn executables_reconnus() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "setup.exe",
            "run.BAT",
            "outil.ps1",
            "lien.lnk",
            "app.desktop",
            "x.sh",
            "lieu.inetloc",
            "paquet.appinstaller",
            "aide.diagcab",
            "composant.SCT",
            "disque.iso",
        ] {
            assert!(is_executable(&dir.path().join(name)), "{name}");
        }
        let readme = dir.path().join("README.md");
        std::fs::write(&readme, "texte").unwrap();
        assert!(!is_executable(&readme));
        assert!(is_executable(Path::new("/Applications/Calculette.app")));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let script = dir.path().join("deployer");
            std::fs::write(&script, "#!/bin/sh").unwrap();
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
            assert!(is_executable(&script), "bit d'exécution");
        }
    }

    #[test]
    fn ouverture_refusee_pour_un_executable() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("piege.cmd");
        std::fs::write(&exe, "calc").unwrap();
        let error = open_path(&exe.to_string_lossy()).unwrap_err();
        assert_eq!(error.code, gitsune_core::ErrorCode::ExecutableFile);
        let missing = open_path(&dir.path().join("absent.txt").to_string_lossy()).unwrap_err();
        assert_eq!(missing.code, gitsune_core::ErrorCode::PathNotFound);
    }

    #[test]
    fn programmes_enregistres() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("programs.json");
        let store = ProgramsStore::load(file.clone());
        assert_eq!(store.get(), Programs::default());
        store
            .save(Programs {
                terminal: Some("wt -d {dir}".into()),
                ..Programs::default()
            })
            .unwrap();
        let reloaded = ProgramsStore::load(file);
        assert_eq!(reloaded.get().terminal.as_deref(), Some("wt -d {dir}"));
        assert_eq!(safe_file_name("../../x.json"), "x.json");
        // Ancien fichier (sans commandes) : relu tel quel.
        std::fs::write(dir.path().join("ancien.json"), r#"{"terminal":null}"#).unwrap();
        let old = ProgramsStore::load(dir.path().join("ancien.json"));
        assert!(old.get().commands.is_empty());
    }

    #[test]
    fn commandes_et_scripts_autorises() {
        let command = |id: &str, script: &str| CustomCommand {
            id: id.into(),
            name: " Build ".into(),
            script: script.into(),
            profile: Some(String::new()),
            repo: None,
            ..Default::default()
        };
        let clean = clean_command(command("a", "cargo build\n\n")).unwrap();
        assert_eq!(
            (clean.name.as_str(), clean.script.as_str()),
            ("Build", "cargo build")
        );
        assert_eq!(clean.profile, None);
        assert!(clean_command(command("", "x")).is_err());
        assert!(clean_command(command("a", "  \n")).is_err());
        let programs = with_command(Programs::default(), clean.clone());
        let programs = with_command(programs, clean_command(command("b", "y")).unwrap());
        let programs = with_command(programs, clean_command(command("a", "z")).unwrap());
        let scripts: Vec<&str> = programs
            .commands
            .iter()
            .map(|c| c.script.as_str())
            .collect();
        assert_eq!(scripts, ["z", "y"]);
        // Masquer ou retirer l'élévation : rien à confirmer ; élever : confirmé à nouveau.
        let known = clean_command(command("b", "y")).unwrap();
        let hidden = CustomCommand {
            hidden: true,
            ..known.clone()
        };
        assert!(is_known(&programs, &hidden));
        let admin = CustomCommand {
            admin: true,
            ..known.clone()
        };
        assert!(!is_known(&programs, &admin));
        let programs = with_command(programs, admin.clone());
        assert!(is_known(&programs, &admin));
        assert!(is_known(&programs, &known));
        assert!(!is_known(
            &programs,
            &clean_command(command("b", "y2")).unwrap()
        ));
        // Script de package.json : autorisé pour ce dépôt, ce dossier, ce nom et cette commande.
        let script = |repo: &str, dir: &str, command: &str| ApprovedScript {
            repo: repo.into(),
            dir: dir.into(),
            name: "build".into(),
            command: command.into(),
        };
        let programs = with_approved(programs, script("/r", "", "vite build"));
        assert!(is_approved(&programs, &script("/r", "", "vite build")));
        assert!(!is_approved(
            &programs,
            &script("/r", "", "vite build && rm -rf ~")
        ));
        assert!(!is_approved(&programs, &script("/autre", "", "vite build")));
        assert!(!is_approved(&programs, &script("/r", "web", "vite build")));
        let programs = with_approved(programs, script("/r", "", "tsc"));
        let programs = with_approved(programs, script("/r", "web", "tsc"));
        assert_eq!(programs.package_scripts.len(), 2);
        // Fichier de script : autorisé pour ce contenu.
        let file = |text: &str| ApprovedFile {
            repo: "/r".into(),
            path: "build.ps1".into(),
            sha256: sha256(text),
        };
        let programs = with_approved_file(programs, file("a"));
        let programs = with_approved_file(programs, file("b"));
        assert_eq!(programs.script_files, [file("b")]);
        assert_eq!(
            sha256("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        // Début du script montré dans la confirmation.
        let long = (1..=25).map(|n| format!("ligne {n}")).collect::<Vec<_>>();
        let shown = preview(&long.join("\n"));
        assert!(shown.starts_with("ligne 1\nligne 2"));
        assert!(shown.ends_with("ligne 20\n… (5 lignes de plus)"));
        assert_eq!(preview(&"x".repeat(200)).chars().count(), PREVIEW_WIDTH);
        // Ancien programs.json : scripts autorisés sans dossier (la racine).
        let old: Programs = serde_json::from_str(
            r#"{"packageScripts":[{"repo":"/r","name":"dev","command":"vite"}]}"#,
        )
        .unwrap();
        assert_eq!(old.package_scripts[0].dir, "");
        assert!(old.script_files.is_empty());
        assert_eq!(safe_file_name(".."), "gitsune-reglages.json");
    }
}
