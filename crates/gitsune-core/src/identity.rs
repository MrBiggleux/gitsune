//! Identité Git (auteur des commits) : configuration globale (`~/.gitconfig`) et
//! surcharge propre à un dépôt (`.git/config`). Git, et libgit2, prennent la valeur la plus
//! locale : dépôt, puis global, puis système.

use std::path::{Path, PathBuf};

use git2::{Config, ConfigLevel};

use crate::repo::open;
use crate::types::{Identity, RepoIdentity};
use crate::Result;

const NAME: &str = "user.name";
const EMAIL: &str = "user.email";

/// Nom et adresse lus dans une configuration (valeurs vides ignorées).
fn read(config: &Config) -> Identity {
    let get = |key: &str| {
        config
            .get_string(key)
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    };
    Identity {
        name: get(NAME),
        email: get(EMAIL),
    }
}

/// Écrit nom et adresse ; une valeur absente ou vide retire la clé.
fn write(config: &mut Config, identity: &Identity) -> Result<()> {
    for (key, value) in [(NAME, &identity.name), (EMAIL, &identity.email)] {
        match value.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
            Some(value) => config.set_str(key, value)?,
            None => remove(config, key)?,
        }
    }
    Ok(())
}

/// Retire une clé, sans erreur si elle n'existe pas.
fn remove(config: &mut Config, key: &str) -> Result<()> {
    match config.remove(key) {
        Err(e) if e.code() != git2::ErrorCode::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Identité qui s'applique hors de tout dépôt (configurations globale et système).
pub fn global_identity() -> Identity {
    Config::open_default().map(|c| read(&c)).unwrap_or_default()
}

/// Fichier de configuration globale : celui que Git utilise déjà (`~/.gitconfig` ou
/// `~/.config/git/config`), sinon `~/.gitconfig`, créé à l'écriture.
pub fn global_config_file() -> Option<PathBuf> {
    global_path()
}

fn global_path() -> Option<PathBuf> {
    if let Ok(path) = Config::find_global() {
        return Some(path);
    }
    if let Ok(path) = Config::find_xdg() {
        if path.exists() {
            return Some(path);
        }
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"))?;
    Some(PathBuf::from(home).join(".gitconfig"))
}

/// Identité d'un fichier de configuration donné (tests, ou configuration globale).
pub fn identity_at(path: &Path) -> Identity {
    if !path.exists() {
        return Identity::default();
    }
    Config::open(path).map(|c| read(&c)).unwrap_or_default()
}

/// Écrit l'identité dans un fichier de configuration (créé au besoin).
pub fn set_identity_at(path: &Path, identity: &Identity) -> Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if !path.exists() {
        std::fs::write(path, "")?;
    }
    let mut config = Config::open(path)?;
    write(&mut config, identity)
}

/// Écrit l'identité globale (`git config --global user.name / user.email`).
pub fn set_global_identity(identity: &Identity) -> Result<()> {
    let path = global_path().ok_or_else(|| err!(Io, "~/.gitconfig"))?;
    set_identity_at(&path, identity)
}

/// Identité d'un dépôt : surcharge locale, valeurs globales et celle qui s'applique.
pub fn repo_identity(path: &str) -> Result<RepoIdentity> {
    let repo = open(path)?;
    let mut config = repo.config()?;
    let local = config
        .open_level(ConfigLevel::Local)
        .map(|c| read(&c))
        .unwrap_or_default();
    let global = global_identity();
    // Astuce : la configuration du dépôt « voit » tous les niveaux, du plus local au système.
    let effective = read(&config.snapshot()?);
    Ok(RepoIdentity {
        local,
        global,
        effective,
    })
}

/// Surcharge l'identité pour ce dépôt seulement ; `None` retire la surcharge (retour à
/// l'identité globale).
pub fn set_repo_identity(path: &str, identity: Option<&Identity>) -> Result<()> {
    let repo = open(path)?;
    let mut local = repo.config()?.open_level(ConfigLevel::Local)?;
    write(&mut local, identity.unwrap_or(&Identity::default()))
}
