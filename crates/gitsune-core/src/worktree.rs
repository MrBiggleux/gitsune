//! Worktrees : copies de travail supplémentaires d'un même dépôt, chacune sur sa branche
//! (relire une PR sans quitter la sienne, laisser un agent travailler à part). Liste,
//! création, suppression, verrou et nettoyage des entrées dont le dossier a disparu.

use std::path::{Path, PathBuf};

use git2::{
    BranchType, Repository, StatusOptions, WorktreeAddOptions, WorktreeLockStatus,
    WorktreePruneOptions,
};
use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::repo::{self, open};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    /// Nom interne (dossier dans `.git/worktrees`) ; vide pour la copie principale.
    pub name: String,
    pub path: String,
    /// Branche extraite ; `None` : HEAD détachée (ou worktree introuvable).
    pub branch: Option<String>,
    /// Commit extrait.
    pub head: Option<String>,
    /// Copie principale du dépôt.
    pub main: bool,
    /// Copie ouverte (celle dont le chemin a été demandé).
    pub current: bool,
    pub locked: bool,
    pub lock_reason: Option<String>,
    /// Dossier introuvable (déplacé ou supprimé à la main) : à nettoyer.
    pub missing: bool,
}

/// Nouveau worktree : dossier à créer, branche à y extraire.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NewWorktree {
    pub path: String,
    /// Branche locale à extraire (créée si `base` est donné).
    pub branch: String,
    /// Point de départ d'une nouvelle branche (commit, branche, `origin/…` : la nouvelle
    /// branche la suit alors) ; `None` : la branche locale existe déjà.
    pub base: Option<String>,
}

/// Dépôt principal (celui qui porte les worktrees), depuis n'importe laquelle de ses copies.
fn main_repo(repo: &Repository) -> Result<Repository> {
    if repo.is_worktree() {
        Ok(Repository::open(repo.commondir())?)
    } else {
        Ok(Repository::open(repo.path())?)
    }
}

/// Chemin comparable (résolu, sans séparateur final).
fn same_path(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        p.canonicalize()
            .unwrap_or_else(|_| p.to_path_buf())
            .to_string_lossy()
            .trim_end_matches(['/', '\\'])
            .to_string()
    };
    norm(a) == norm(b)
}

fn head_of(repo: &Repository) -> (Option<String>, Option<String>) {
    match repo.head() {
        Ok(head) => (
            head.is_branch()
                .then(|| head.shorthand().ok().map(str::to_string))
                .flatten(),
            head.target().map(|t| t.to_string()),
        ),
        Err(_) => (None, None),
    }
}

/// La copie principale puis les worktrees liés, dans l'ordre de leurs noms.
pub fn list(path: &str) -> Result<Vec<WorktreeInfo>> {
    let repo = open(path)?;
    let here = repo::workdir(&repo)?;
    let main = main_repo(&repo)?;
    let mut out = Vec::new();
    if let Some(workdir) = main.workdir() {
        let (branch, head) = head_of(&main);
        out.push(WorktreeInfo {
            name: String::new(),
            path: repo::workdir_string(&main)?,
            branch,
            head,
            main: true,
            current: same_path(workdir, &here),
            locked: false,
            lock_reason: None,
            missing: false,
        });
    }
    let mut names = repo::strings(&main.worktrees()?);
    names.sort();
    for name in names {
        let Ok(wt) = main.find_worktree(&name) else {
            continue;
        };
        let missing = wt.validate().is_err() || !wt.path().exists();
        let (branch, head) = if missing {
            (None, None)
        } else {
            Repository::open_from_worktree(&wt)
                .map(|r| head_of(&r))
                .unwrap_or((None, None))
        };
        let (locked, lock_reason) = match wt.is_locked() {
            Ok(WorktreeLockStatus::Locked(reason)) => (true, reason.filter(|r| !r.is_empty())),
            _ => (false, None),
        };
        let wt_path = wt.path().to_string_lossy();
        out.push(WorktreeInfo {
            name: name.clone(),
            path: wt_path.trim_end_matches(['/', '\\']).to_string(),
            branch,
            head,
            main: false,
            current: !missing && same_path(wt.path(), &here),
            locked,
            lock_reason,
            missing,
        });
    }
    Ok(out)
}

/// Nom interne libre, tiré du dossier (`.git/worktrees/<nom>`).
fn free_name(main: &Repository, folder: &Path) -> String {
    let base: String = folder
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "worktree".into())
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let base = base.trim_matches(['-', '.']).to_string();
    let base = if base.is_empty() {
        "worktree".to_string()
    } else {
        base
    };
    let taken = |n: &str| main.path().join("worktrees").join(n).exists();
    if !taken(&base) {
        return base;
    }
    (2..)
        .map(|i| format!("{base}-{i}"))
        .find(|n| !taken(n))
        .unwrap_or(base)
}

/// Worktree qui a déjà extrait cette branche, s'il y en a un.
fn checked_out_in(main: &Repository, branch: &str) -> Option<String> {
    list_of(main)
        .into_iter()
        .find(|w| w.branch.as_deref() == Some(branch))
        .map(|w| w.path)
}

fn list_of(main: &Repository) -> Vec<WorktreeInfo> {
    main.workdir()
        .and_then(|w| list(&w.to_string_lossy()).ok())
        .unwrap_or_default()
}

/// Crée un worktree sur une branche (existante, ou nouvelle depuis `base`). Le dossier ne
/// doit pas exister, ou être vide.
pub fn add(path: &str, new: &NewWorktree) -> Result<WorktreeInfo> {
    let repo = open(path)?;
    let main = main_repo(&repo)?;
    let branch = new.branch.trim();
    if branch.is_empty() {
        bail!(NameRequired);
    }
    let target = PathBuf::from(new.path.trim());
    if target.as_os_str().is_empty() {
        bail!(PathNotFound, new.path.as_str());
    }
    if target.exists()
        && std::fs::read_dir(&target)
            .map(|mut d| d.next().is_some())
            .unwrap_or(true)
    {
        bail!(AlreadyExists, target.to_string_lossy());
    }

    // Branche à extraire : la créer d'abord si demandé (suivie si la base est distante).
    let local = match &new.base {
        Some(base) => {
            if main.find_branch(branch, BranchType::Local).is_ok() {
                bail!(BranchExists, branch);
            }
            let commit = repo::resolve_commit(&main, base)?;
            let mut created = main.branch(branch, &commit, false)?;
            if main.find_branch(base, BranchType::Remote).is_ok() {
                let _ = created.set_upstream(Some(base));
            }
            created
        }
        None => {
            if let Some(other) = checked_out_in(&main, branch) {
                bail!(BranchCheckedOut, format!("{branch} → {other}"));
            }
            main.find_branch(branch, BranchType::Local)
                .map_err(|_| err!(BranchNotFound, branch))?
        }
    };
    let reference = local.into_reference();

    // Le dossier parent est créé au besoin ; libgit2 crée le dossier lui-même.
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if target.exists() {
        std::fs::remove_dir(&target)?;
    }
    let name = free_name(&main, &target);
    let mut opts = WorktreeAddOptions::new();
    opts.reference(Some(&reference));
    let wt = main.worktree(&name, &target, Some(&opts))?;
    let opened = Repository::open_from_worktree(&wt)?;
    let (branch, head) = head_of(&opened);
    Ok(WorktreeInfo {
        name,
        path: wt
            .path()
            .to_string_lossy()
            .trim_end_matches(['/', '\\'])
            .to_string(),
        branch,
        head,
        main: false,
        current: false,
        locked: false,
        lock_reason: None,
        missing: false,
    })
}

/// Modifications (fichiers non suivis compris) d'une copie de travail.
fn has_changes(repo: &Repository) -> bool {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .include_ignored(false)
        .recurse_untracked_dirs(false);
    repo.statuses(Some(&mut opts))
        .map(|s| !s.is_empty())
        .unwrap_or(false)
}

/// Supprime un worktree lié : son dossier puis son entrée. Refusé s'il est verrouillé, ou
/// s'il a des modifications sans `force` (elles seraient perdues). La branche reste.
pub fn remove(path: &str, name: &str, force: bool) -> Result<()> {
    let repo = open(path)?;
    let main = main_repo(&repo)?;
    let wt = main.find_worktree(name).map_err(|_| err!(NotFound, name))?;
    if let Ok(WorktreeLockStatus::Locked(_)) = wt.is_locked() {
        bail!(WorktreeLocked, name);
    }
    let present = wt.validate().is_ok() && wt.path().exists();
    if present && !force {
        let opened = Repository::open_from_worktree(&wt)?;
        if has_changes(&opened) {
            bail!(WorktreeHasChanges, name);
        }
    }
    let mut opts = WorktreePruneOptions::new();
    opts.valid(true).working_tree(true);
    wt.prune(Some(&mut opts))?;
    // Dossier encore là (fichier verrouillé un instant sous Windows, par exemple) : retiré
    // ici, sans jamais suivre de lien.
    if present && wt.path().exists() {
        crate::sources::remove_dir_all_safe(wt.path())?;
    }
    Ok(())
}

/// Verrouille (un nettoyage ne le retirera pas, même déplacé) ou déverrouille un worktree.
pub fn set_locked(path: &str, name: &str, locked: bool, reason: Option<&str>) -> Result<()> {
    let repo = open(path)?;
    let main = main_repo(&repo)?;
    let wt = main.find_worktree(name).map_err(|_| err!(NotFound, name))?;
    if locked {
        wt.lock(reason.filter(|r| !r.trim().is_empty()))?;
    } else {
        wt.unlock()?;
    }
    Ok(())
}

/// Retire les entrées dont le dossier a disparu (non verrouillées) ; renvoie leur nombre.
pub fn prune(path: &str) -> Result<usize> {
    let repo = open(path)?;
    let main = main_repo(&repo)?;
    let mut removed = 0;
    for name in repo::strings(&main.worktrees()?) {
        let Ok(wt) = main.find_worktree(&name) else {
            continue;
        };
        if wt.is_prunable(None).unwrap_or(false) {
            wt.prune(None)?;
            removed += 1;
        }
    }
    Ok(removed)
}
