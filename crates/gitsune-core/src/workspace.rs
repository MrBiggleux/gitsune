//! Espaces de travail : dossiers qui contiennent des dépôts (souvent tous ceux de
//! l'utilisateur). On les parcourt pour lister les dépôts, sans descendre dans un dépôt
//! trouvé ni dans les dossiers de dépendances ou de build.

use std::fs;
use std::path::{Path, PathBuf};

use crate::error::Result;
use crate::types::{WorkspaceRepo, WorkspaceScan};

/// Profondeur maximale par défaut sous la racine (`racine/a/b/c/d/dépôt`).
pub const DEFAULT_DEPTH: usize = 6;
/// Au-delà, le parcours s'arrête (dossier racine trop large, comme `/` ou `C:\`).
const MAX_REPOS: usize = 2_000;

/// Dossiers jamais parcourus : dépendances, builds, caches.
const SKIPPED: &[&str] = &[
    "node_modules",
    "bower_components",
    "vendor",
    "target",
    "bin",
    "obj",
    "dist",
    "build",
    "out",
    "packages",
    "__pycache__",
    "venv",
    "Library",
    "AppData",
];

/// Un dossier est un dépôt s'il contient `.git` (dossier, ou fichier pour un worktree ou
/// un sous-module).
fn is_repo(dir: &Path) -> bool {
    dir.join(".git").exists()
}

fn skipped(name: &str) -> bool {
    name.starts_with('.') || SKIPPED.iter().any(|s| s.eq_ignore_ascii_case(name))
}

/// Liste les dépôts sous `root` (la racine elle-même comprise si c'en est un), triés par
/// chemin relatif. Les liens symboliques ne sont pas suivis (boucles).
pub fn scan(root: &str, max_depth: usize) -> Result<WorkspaceScan> {
    let root_path = PathBuf::from(root);
    if !root_path.is_dir() {
        bail!(PathNotFound, root);
    }
    let mut repos = Vec::new();
    let mut truncated = false;
    let mut stack = vec![(root_path.clone(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        if is_repo(&dir) {
            if repos.len() >= MAX_REPOS {
                truncated = true;
                break;
            }
            let relative = dir
                .strip_prefix(&root_path)
                .unwrap_or(&dir)
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/");
            // Chemin tel que l'ouverture du dépôt le donnera (libgit2 : liens symboliques
            // résolus, `/` sous Windows) : étiquettes, onglet et récents désignent alors le
            // même dépôt, qu'on l'ait choisi fermé ou ouvert.
            let path = git2::Repository::open(&dir)
                .ok()
                .and_then(|repo| crate::repo::workdir(&repo).ok())
                .unwrap_or_else(|| dir.clone());
            repos.push(WorkspaceRepo {
                path: path.to_string_lossy().into_owned(),
                relative,
            });
            continue;
        }
        if depth >= max_depth {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let name = entry.file_name().to_string_lossy().into_owned();
            if kind.is_dir() && !kind.is_symlink() && !skipped(&name) {
                stack.push((entry.path(), depth + 1));
            }
        }
    }
    repos.sort_by_key(|r| r.relative.to_lowercase());
    Ok(WorkspaceScan {
        root: root.to_string(),
        repos,
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mkrepo(path: &Path) {
        fs::create_dir_all(path).unwrap();
        git2::Repository::init(path).unwrap();
    }

    /// Espace de travail derrière un lien symbolique : le chemin d'un dépôt trouvé est celui
    /// que donne son ouverture (sinon ses étiquettes ne le suivent pas dans l'onglet).
    #[cfg(unix)]
    #[test]
    fn chemin_identique_a_l_ouverture() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("vrai");
        mkrepo(&real.join("perso/app"));
        let link = dir.path().join("lien");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let scan = scan(&link.to_string_lossy(), DEFAULT_DEPTH).unwrap();
        let found = &scan.repos[0];
        assert_eq!(found.relative, "perso/app");
        let opened = crate::repo::info_with(&link.join("perso/app").to_string_lossy(), false)
            .unwrap()
            .path;
        assert_eq!(found.path, opened);
    }

    #[test]
    fn liste_les_depots_en_respectant_l_arborescence() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        mkrepo(&root.join("perso/gitsune"));
        mkrepo(&root.join("perso/loggy"));
        mkrepo(&root.join("travail/clients/acme/api"));
        mkrepo(&root.join("solo"));
        // Ignorés : dans un dépôt, dans node_modules, dans un dossier caché, trop profond.
        mkrepo(&root.join("perso/gitsune/sous-projet"));
        mkrepo(&root.join("app/node_modules/lib"));
        mkrepo(&root.join(".cache/x"));
        mkrepo(&root.join("a/b/c/d/e/f/g/profond"));
        fs::create_dir_all(root.join("vide/rien")).unwrap();

        let scan = scan(&root.to_string_lossy(), DEFAULT_DEPTH).unwrap();
        let relative: Vec<_> = scan.repos.iter().map(|r| r.relative.as_str()).collect();
        assert_eq!(
            relative,
            [
                "perso/gitsune",
                "perso/loggy",
                "solo",
                "travail/clients/acme/api"
            ]
        );
        assert!(!scan.truncated);
    }

    #[test]
    fn la_racine_peut_etre_un_depot() {
        let dir = tempfile::tempdir().unwrap();
        mkrepo(dir.path());
        let scan = scan(&dir.path().to_string_lossy(), 3).unwrap();
        assert_eq!(scan.repos.len(), 1);
        assert_eq!(scan.repos[0].relative, "");
    }

    #[test]
    fn dossier_introuvable() {
        let err = scan("/chemin/qui/n/existe/pas", 3).unwrap_err();
        assert_eq!(err.code, crate::ErrorCode::PathNotFound);
    }
}
