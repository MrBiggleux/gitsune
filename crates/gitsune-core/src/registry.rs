//! Registre des dépôts : `<config>/repositories.json`, référence des dépôts connus de
//! Gitsune (récents, nom donné à l'onglet, étiquettes) et des espaces de travail. Lisible
//! par d'autres programmes (serveur MCP de Gitsune) ; écrit d'un coup (jamais à moitié).
//!
//! Chaque dépôt du registre a un identifiant stable, recopié dans `.git/gitsune/repo.json`
//! (jamais commité) avec son nom et ses étiquettes :
//! - dossier déplacé ou renommé : le dépôt est reconnu à son identifiant et retrouve son nom
//!   et ses étiquettes (`relink`) ;
//! - registre perdu (réinstallation, profil effacé) : nom et étiquettes se relisent dans le
//!   dépôt lui-même.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};

use crate::config_text::write_atomic;
use crate::error::Result;

/// Version du format de `repositories.json`.
pub const VERSION: u32 = 1;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registry {
    #[serde(default)]
    pub version: u32,
    /// Dernière modification (ms) : l'interface garde la plus récente des deux copies.
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub repos: Vec<RegistryRepo>,
    #[serde(default)]
    pub labels: Vec<RegistryLabel>,
    /// Dossiers des espaces de travail (leurs dépôts sont cherchés à la demande).
    #[serde(default)]
    pub workspaces: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryRepo {
    /// Identifiant stable (attribué à l'enregistrement si absent).
    #[serde(default)]
    pub id: String,
    pub path: String,
    /// Nom donné à l'onglet du dépôt (sinon celui du dossier).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Identifiants des étiquettes (`labels` du registre).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<String>,
    /// Présent dans les récents.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recent: Option<RecentInfo>,
    /// Icône choisie pour le dépôt (paramètres du dépôt).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<RepoIcon>,
}

/// Icône d'un dépôt : nom d'une icône de l'interface et couleur (celles des groupes), ou
/// SVG pris dans le dépôt.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoIcon {
    pub name: String,
    pub color: String,
    /// SVG pris dans le dépôt : son chemin relatif…
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// … et sa copie (data URL), affichée même si le fichier change de branche.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentInfo {
    /// Dernière ouverture (ms).
    pub last_opened: i64,
    #[serde(default)]
    pub opens: u32,
    #[serde(default)]
    pub pinned: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryLabel {
    pub id: String,
    pub name: String,
    pub color: String,
}

/// Étiquette telle que recopiée dans un dépôt (sans identifiant : propre à un registre).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelCopy {
    pub name: String,
    pub color: String,
}

/// `.git/gitsune/repo.json` : identité du dépôt et copie de ce que le registre en sait.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoIdentity {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<LabelCopy>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<RepoIcon>,
}

/// Dépôt reconnu à son identifiant : déplacé (`from` : ancien chemin) ou à rétablir (registre
/// perdu : nom, étiquettes et icône relus dans le dépôt).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Relink {
    pub path: String,
    pub from: Option<String>,
    pub name: Option<String>,
    pub labels: Vec<LabelCopy>,
    pub icon: Option<RepoIcon>,
}

/* ── Fichier du registre ────────────────────────────────────────────────── */

/// Registre lu (`None` : pas encore de fichier ; illisible : erreur, il n'est pas écrasé).
pub fn load(file: &Path) -> Result<Option<Registry>> {
    match fs::read(file) {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes).map_err(|e| {
            crate::err!(Io, file.to_string_lossy()).detail(e.to_string())
        })?)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Enregistre le registre : identifiants gardés (par chemin) ou attribués, copie dans chaque
/// dépôt dont le nom, les étiquettes ou l'icône ont changé, puis écriture d'un coup. Renvoie le
/// registre enregistré (avec les identifiants).
pub fn save(file: &Path, mut doc: Registry) -> Result<Registry> {
    let old = load(file).ok().flatten().unwrap_or_default();
    let previous: HashMap<&str, &RegistryRepo> =
        old.repos.iter().map(|r| (r.path.as_str(), r)).collect();
    doc.version = VERSION;
    for repo in &mut doc.repos {
        let before = previous.get(repo.path.as_str()).copied();
        if repo.id.is_empty() {
            repo.id = before.map(|r| r.id.clone()).unwrap_or_default();
        }
        let copy_changed = before.is_none_or(|b| {
            b.name != repo.name
                || b.icon != repo.icon
                || copies(&old.labels, &b.labels) != copies(&doc.labels, &repo.labels)
        });
        if repo.id.is_empty() || copy_changed {
            // Identifiant déjà noté dans le dépôt (registre perdu, ou dépôt revenu) : repris.
            let existing = read_identity(&repo.path).map(|i| i.id);
            if repo.id.is_empty() {
                repo.id = existing.clone().unwrap_or_else(new_id);
            }
            let identity = RepoIdentity {
                id: repo.id.clone(),
                name: repo.name.clone(),
                labels: copies(&doc.labels, &repo.labels),
                icon: repo.icon.clone(),
            };
            // Copie dans le dépôt : utile, pas indispensable (dossier absent, lecture seule…).
            let _ = write_identity(&repo.path, &identity);
        }
    }
    // Dépôts sortis du registre : leur copie est vidée (identifiant gardé), pour qu'un nom
    // ou des étiquettes retirés ne soient pas « rétablis » plus tard.
    for gone in old
        .repos
        .iter()
        .filter(|r| !doc.repos.iter().any(|n| n.path == r.path))
        .filter(|r| r.name.is_some() || !r.labels.is_empty() || r.icon.is_some())
    {
        let _ = write_identity(
            &gone.path,
            &RepoIdentity {
                id: gone.id.clone(),
                ..RepoIdentity::default()
            },
        );
    }
    let mut bytes = serde_json::to_vec_pretty(&doc)
        .map_err(|e| crate::err!(Io, file.to_string_lossy()).detail(e.to_string()))?;
    bytes.push(b'\n');
    write_atomic(file, &bytes)?;
    Ok(doc)
}

/// Dépôts de `paths` absents du registre mais reconnus à l'identifiant noté chez eux :
/// déplacés (ancien chemin disparu) ou à rétablir (identifiant inconnu du registre).
pub fn relink(file: &Path, paths: &[String]) -> Result<Vec<Relink>> {
    let registry = load(file)?.unwrap_or_default();
    let known: HashMap<&str, &RegistryRepo> = registry
        .repos
        .iter()
        .map(|r| (r.path.as_str(), r))
        .collect();
    let by_id: HashMap<&str, &RegistryRepo> =
        registry.repos.iter().map(|r| (r.id.as_str(), r)).collect();
    let mut found = Vec::new();
    for path in paths {
        if known.contains_key(path.as_str()) {
            continue;
        }
        let Some(identity) = read_identity(path) else {
            continue;
        };
        match by_id.get(identity.id.as_str()) {
            // Même dépôt sous un autre chemin, l'ancien n'existant plus : déplacé.
            Some(entry) if !Path::new(&entry.path).exists() => found.push(Relink {
                path: path.clone(),
                from: Some(entry.path.clone()),
                ..Relink::default()
            }),
            // Ancien chemin toujours là : copie du dossier, un autre dépôt.
            Some(_) => {}
            None if identity.name.is_some()
                || !identity.labels.is_empty()
                || identity.icon.is_some() =>
            {
                found.push(Relink {
                    path: path.clone(),
                    from: None,
                    name: identity.name,
                    labels: identity.labels,
                    icon: identity.icon,
                })
            }
            None => {}
        }
    }
    Ok(found)
}

/// Étiquettes (identifiants) recopiées par nom et couleur.
fn copies(labels: &[RegistryLabel], ids: &[String]) -> Vec<LabelCopy> {
    ids.iter()
        .filter_map(|id| labels.iter().find(|l| &l.id == id))
        .map(|l| LabelCopy {
            name: l.name.clone(),
            color: l.color.clone(),
        })
        .collect()
}

fn new_id() -> String {
    format!("r{:016x}", OsRng.next_u64())
}

/* ── Identité dans le dépôt ─────────────────────────────────────────────── */

/// Dossier `.git` d'un dépôt : `.git` lui-même, ou celui qu'indique le fichier `.git` d'un
/// worktree ou d'un sous-module.
fn git_dir(path: &str) -> Option<PathBuf> {
    let dot_git = Path::new(path).join(".git");
    if dot_git.is_dir() {
        return Some(dot_git);
    }
    if dot_git.is_file() {
        return git2::Repository::open(path)
            .ok()
            .map(|r| r.path().to_path_buf());
    }
    None
}

fn identity_file(path: &str) -> Option<PathBuf> {
    git_dir(path).map(|dir| dir.join("gitsune").join("repo.json"))
}

/// Identité notée dans le dépôt, s'il y en a une (lisible).
pub fn read_identity(path: &str) -> Option<RepoIdentity> {
    let bytes = fs::read(identity_file(path)?).ok()?;
    serde_json::from_slice::<RepoIdentity>(&bytes)
        .ok()
        .filter(|i| !i.id.is_empty())
}

fn write_identity(path: &str, identity: &RepoIdentity) -> Result<()> {
    let Some(file) = identity_file(path) else {
        return Ok(());
    };
    if fs::read(&file)
        .ok()
        .and_then(|b| serde_json::from_slice::<RepoIdentity>(&b).ok())
        .as_ref()
        == Some(identity)
    {
        return Ok(());
    }
    let mut bytes = serde_json::to_vec_pretty(identity)
        .map_err(|e| crate::err!(Io, file.to_string_lossy()).detail(e.to_string()))?;
    bytes.push(b'\n');
    write_atomic(&file, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo_dir(root: &Path, name: &str) -> String {
        let dir = root.join(name);
        git2::Repository::init(&dir).unwrap();
        dir.to_string_lossy().into_owned()
    }

    fn label(id: &str, name: &str) -> RegistryLabel {
        RegistryLabel {
            id: id.into(),
            name: name.into(),
            color: "blue".into(),
        }
    }

    #[test]
    fn enregistrement_identifiants_et_copies() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("config").join("repositories.json");
        assert_eq!(load(&file).unwrap(), None);
        let a = repo_dir(root.path(), "a");
        let doc = Registry {
            updated_at: 1,
            labels: vec![label("l1", "Client X")],
            repos: vec![RegistryRepo {
                path: a.clone(),
                name: Some("Backend".into()),
                labels: vec!["l1".into()],
                ..RegistryRepo::default()
            }],
            workspaces: vec!["/w".into()],
            ..Registry::default()
        };
        let saved = save(&file, doc.clone()).unwrap();
        let id = saved.repos[0].id.clone();
        assert!(id.starts_with('r') && id.len() == 17);
        assert_eq!(load(&file).unwrap().unwrap(), saved);
        let identity = read_identity(&a).unwrap();
        assert_eq!(identity.id, id);
        assert_eq!(identity.name.as_deref(), Some("Backend"));
        assert_eq!(identity.labels[0].name, "Client X");
        // Nouvel enregistrement sans identifiant (l'interface n'en garde pas) : le même.
        assert_eq!(save(&file, doc).unwrap().repos[0].id, id);
    }

    #[test]
    fn depot_deplace_puis_registre_perdu() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("repositories.json");
        let a = repo_dir(root.path(), "a");
        save(
            &file,
            Registry {
                labels: vec![label("l1", "Perso")],
                repos: vec![RegistryRepo {
                    path: a.clone(),
                    name: Some("Mon outil".into()),
                    labels: vec!["l1".into()],
                    icon: Some(RepoIcon {
                        name: "rocket".into(),
                        color: "purple".into(),
                        ..RepoIcon::default()
                    }),
                    ..RegistryRepo::default()
                }],
                ..Registry::default()
            },
        )
        .unwrap();

        // Déplacé : reconnu, l'ancien chemin est donné.
        let moved = root.path().join("b").to_string_lossy().into_owned();
        fs::rename(&a, &moved).unwrap();
        let found = relink(&file, std::slice::from_ref(&moved)).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].from.as_deref(), Some(a.as_str()));

        // Déjà connu sous ce chemin : rien à faire.
        assert!(relink(&file, std::slice::from_ref(&a)).unwrap().is_empty());

        // Registre perdu : nom et étiquettes relus dans le dépôt.
        fs::remove_file(&file).unwrap();
        let found = relink(&file, std::slice::from_ref(&moved)).unwrap();
        assert_eq!(found[0].from, None);
        assert_eq!(found[0].name.as_deref(), Some("Mon outil"));
        assert_eq!(found[0].labels[0].name, "Perso");
        assert_eq!(
            found[0].icon.as_ref().map(|i| i.name.as_str()),
            Some("rocket")
        );

        // Sorti du registre : sa copie est vidée, plus rien à rétablir.
        save(
            &file,
            Registry {
                repos: vec![RegistryRepo {
                    path: moved.clone(),
                    name: Some("Mon outil".into()),
                    ..RegistryRepo::default()
                }],
                ..Registry::default()
            },
        )
        .unwrap();
        save(&file, Registry::default()).unwrap();
        assert!(relink(&file, std::slice::from_ref(&moved))
            .unwrap()
            .is_empty());
        assert!(read_identity(&moved).unwrap().name.is_none());

        // Copie du dossier (l'original existe toujours) : un autre dépôt.
        let c = repo_dir(root.path(), "c");
        save(
            &file,
            Registry {
                repos: vec![RegistryRepo {
                    path: c.clone(),
                    ..RegistryRepo::default()
                }],
                ..Registry::default()
            },
        )
        .unwrap();
        let copy = root.path().join("c2");
        fs::create_dir_all(copy.join(".git").join("gitsune")).unwrap();
        fs::copy(
            Path::new(&c).join(".git/gitsune/repo.json"),
            copy.join(".git/gitsune/repo.json"),
        )
        .unwrap();
        let copy = copy.to_string_lossy().into_owned();
        assert!(relink(&file, &[copy]).unwrap().is_empty());
    }

    #[test]
    fn registre_illisible_non_ecrase() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("repositories.json");
        fs::write(&file, "{ pas du json").unwrap();
        assert!(load(&file).is_err());
    }
}
