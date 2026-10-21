//! Fichiers en conflit : versions de base, « nôtre » et « leur », et résolution.

use std::path::Path;

use git2::{IndexEntry, Repository, RepositoryState};

use crate::error::Result;
use crate::ops::prepared_message;
use crate::repo::{self, open};
use crate::types::ConflictFile;

fn entry_path(entry: &IndexEntry) -> String {
    String::from_utf8_lossy(&entry.path).into_owned()
}

/// Contenu d'une version (`None` : fichier absent de ce côté). Renvoie aussi `binaire`.
fn blob_text(repo: &Repository, entry: Option<&IndexEntry>) -> (Option<String>, bool) {
    let Some(entry) = entry else {
        return (None, false);
    };
    match repo.find_blob(entry.id) {
        Ok(blob) if blob.is_binary() => (None, true),
        Ok(blob) => (
            Some(String::from_utf8_lossy(blob.content()).into_owned()),
            false,
        ),
        Err(_) => (None, false),
    }
}

fn short(id: &str) -> String {
    id.chars().take(7).collect()
}

/// Nom lisible d'un commit : une branche locale qui le pointe, sinon l'identifiant court.
fn commit_label(repo: &Repository, id: git2::Oid) -> String {
    if let Ok(branches) = repo.branches(None) {
        for (branch, _) in branches.flatten() {
            if branch.get().target() == Some(id) {
                if let Ok(Some(name)) = branch.name() {
                    return name.to_string();
                }
            }
        }
    }
    short(&id.to_string())
}

fn read_git_file(repo: &Repository, name: &str) -> Option<String> {
    std::fs::read_to_string(repo.path().join(name))
        .ok()
        .map(|s| s.trim().to_string())
}

/// Libellés des deux côtés selon l'opération en cours.
pub fn labels(repo: &Repository) -> (String, String) {
    let current = repo::head_info(repo)
        .ok()
        .and_then(|h| h.branch)
        .unwrap_or_else(|| "HEAD".into());
    match repo.state() {
        RepositoryState::Merge => {
            // MERGE_MSG : « Merge branch 'x' into y » ou « Merge remote-tracking branch 'o/x' ».
            let theirs = prepared_message(repo)
                .and_then(|m| m.split('\'').nth(1).map(str::to_string))
                .or_else(|| {
                    read_git_file(repo, "MERGE_HEAD")
                        .and_then(|id| git2::Oid::from_str(id.lines().next()?).ok())
                        .map(|id| commit_label(repo, id))
                })
                .unwrap_or_else(|| "MERGE_HEAD".into());
            (current, theirs)
        }
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => {
            // Pendant un rebase, « nous » est la base, « eux » les commits rejoués.
            let onto = read_git_file(repo, "rebase-merge/onto")
                .and_then(|id| git2::Oid::from_str(&id).ok())
                .map(|id| commit_label(repo, id))
                .unwrap_or_else(|| "base".into());
            let branch = read_git_file(repo, "rebase-merge/head-name")
                .map(|n| n.trim_start_matches("refs/heads/").to_string())
                .unwrap_or_else(|| "branche".into());
            (onto, branch)
        }
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
            let theirs = read_git_file(repo, "CHERRY_PICK_HEAD")
                .map(|id| format!("cherry-pick {}", short(&id)))
                .unwrap_or_else(|| "cherry-pick".into());
            (current, theirs)
        }
        RepositoryState::Revert | RepositoryState::RevertSequence => {
            let theirs = read_git_file(repo, "REVERT_HEAD")
                .map(|id| format!("revert {}", short(&id)))
                .unwrap_or_else(|| "revert".into());
            (current, theirs)
        }
        _ => (current, "remise".into()),
    }
}

pub fn conflicts(path: &str) -> Result<Vec<ConflictFile>> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let index = repo.index()?;
    let (ours_label, theirs_label) = labels(&repo);
    let mut out = Vec::new();
    for conflict in index.conflicts()? {
        let conflict = conflict?;
        let Some(any) = conflict
            .our
            .as_ref()
            .or(conflict.their.as_ref())
            .or(conflict.ancestor.as_ref())
        else {
            continue;
        };
        let file = entry_path(any);
        let (base, b1) = blob_text(&repo, conflict.ancestor.as_ref());
        let (ours, b2) = blob_text(&repo, conflict.our.as_ref());
        let (theirs, b3) = blob_text(&repo, conflict.their.as_ref());
        let raw = std::fs::read(dir.join(&file)).unwrap_or_default();
        let binary = b1 || b2 || b3 || raw.contains(&0);
        out.push(ConflictFile {
            current: if binary {
                String::new()
            } else {
                String::from_utf8_lossy(&raw).into_owned()
            },
            path: file,
            base,
            ours,
            theirs,
            binary,
            ours_label: ours_label.clone(),
            theirs_label: theirs_label.clone(),
        });
    }
    Ok(out)
}

/// Écrit le contenu résolu et marque le fichier comme résolu.
pub fn resolve_conflict(path: &str, file: &str, content: &str) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    std::fs::write(dir.join(file), content)?;
    let mut index = repo.index()?;
    index.add_path(Path::new(file))?;
    index.write()?;
    Ok(())
}

/// Garde entièrement une des deux versions (fichiers binaires, suppression d'un côté…).
pub fn resolve_with(path: &str, file: &str, side: &str) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let mut index = repo.index()?;
    let conflict = index
        .conflicts()?
        .flatten()
        .find(|c| {
            [&c.our, &c.their, &c.ancestor]
                .iter()
                .any(|e| e.as_ref().map(entry_path).as_deref() == Some(file))
        })
        .ok_or_else(|| err!(NotConflicted, file))?;
    let entry = match side {
        "ours" => conflict.our,
        "theirs" => conflict.their,
        other => bail!(InvalidSide, other),
    };
    let full = dir.join(file);
    match entry {
        Some(entry) => {
            let blob = repo.find_blob(entry.id)?;
            if let Some(parent) = full.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(&full, blob.content())?;
            index.add_path(Path::new(file))?;
        }
        None => {
            // Supprimé de ce côté : la résolution est la suppression.
            if full.exists() {
                std::fs::remove_file(&full)?;
            }
            index.remove_path(Path::new(file))?;
            let _ = index.conflict_remove(Path::new(file));
        }
    }
    index.write()?;
    Ok(())
}
