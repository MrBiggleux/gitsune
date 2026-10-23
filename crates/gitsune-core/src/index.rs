//! Index (zone de préparation) et commits.

use std::path::{Path, PathBuf};

use git2::{build::CheckoutBuilder, ApplyLocation, ApplyOptions, Repository, Status};

use crate::diff::workdir_diff;
use crate::error::Result;
use crate::lfs::{self, GitRuntime};
use crate::repo::{self, open};
use crate::types::DiffOptions;

pub fn stage(path: &str, files: &[String]) -> Result<()> {
    stage_with(path, files, &GitRuntime::default())
}

/// Indexe des fichiers (ou des dossiers non suivis entiers). Un fichier suivi par LFS
/// passe par `git lfs clean` : l'index reçoit son pointeur, pas son contenu.
pub fn stage_with(path: &str, files: &[String], runtime: &GitRuntime) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let lfs = lfs::declares_lfs(&repo);
    let mut index = repo.index()?;
    // Fichiers LFS rencontrés dans les dossiers, indexés ensuite par `git lfs clean`.
    let mut lfs_files: Vec<PathBuf> = Vec::new();
    for file in files {
        let full = dir.join(file);
        if full.symlink_metadata().is_ok() {
            if full.is_dir() {
                // Dossier non suivi : tout son contenu.
                let mut skip = |rel: &Path, _: &[u8]| -> i32 {
                    if lfs && lfs::is_lfs_file(&repo, rel) {
                        lfs_files.push(rel.to_path_buf());
                        1
                    } else {
                        0
                    }
                };
                index.add_all(
                    [format!("{file}/*")],
                    git2::IndexAddOption::DEFAULT,
                    Some(&mut skip),
                )?;
            } else if lfs && lfs::is_lfs_file(&repo, Path::new(file)) {
                lfs_files.push(PathBuf::from(file));
            } else {
                index.add_path(Path::new(file))?;
            }
        } else {
            match index.remove_path(Path::new(file)) {
                Ok(()) => {}
                Err(e) if e.code() == git2::ErrorCode::NotFound => {}
                Err(e) => return Err(e.into()),
            }
        }
    }
    for rel in &lfs_files {
        lfs::stage_lfs(&repo, &mut index, rel, runtime)?;
    }
    index.write()?;
    Ok(())
}

pub fn unstage(path: &str, files: &[String]) -> Result<()> {
    let repo = open(path)?;
    match repo::head_commit(&repo)? {
        Some(head) => repo.reset_default(Some(head.as_object()), files)?,
        None => {
            // Pas encore de commit : on retire simplement de l'index.
            let mut index = repo.index()?;
            for file in files {
                let _ = index.remove_path(Path::new(file));
            }
            index.write()?;
        }
    }
    Ok(())
}

/// Abandonne les modifications non indexées (fichiers non suivis : supprimés).
pub fn discard(path: &str, files: &[String]) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let mut tracked = Vec::new();
    for file in files {
        let status = repo.status_file(Path::new(file)).unwrap_or(Status::WT_NEW);
        if status.contains(Status::WT_NEW) {
            let full = dir.join(file);
            if full.is_dir() {
                std::fs::remove_dir_all(&full)?;
            } else if full.symlink_metadata().is_ok() {
                std::fs::remove_file(&full)?;
            }
        } else {
            tracked.push(file);
        }
    }
    if !tracked.is_empty() {
        let mut checkout = CheckoutBuilder::new();
        checkout.force().disable_pathspec_match(true);
        for file in tracked {
            checkout.path(file);
        }
        repo.checkout_index(None, Some(&mut checkout))?;
    }
    Ok(())
}

/// Applique un seul bloc d'un diff.
fn apply_hunk(
    repo: &Repository,
    diff: &git2::Diff<'_>,
    hunk: usize,
    location: ApplyLocation,
) -> Result<()> {
    let mut seen = 0usize;
    let mut found = false;
    let mut opts = ApplyOptions::new();
    opts.hunk_callback(|h| {
        if h.is_none() {
            return false;
        }
        let keep = seen == hunk;
        found |= keep;
        seen += 1;
        keep
    });
    repo.apply(diff, location, Some(&mut opts))?;
    drop(opts);
    if !found {
        bail!(HunkNotFound);
    }
    Ok(())
}

/// Indexe (`staged` faux) ou désindexe (`staged` vrai) le bloc `hunk` du fichier, tel
/// qu'affiché par `diff(Workdir { staged }, view)` avec les mêmes réglages `view`.
pub fn stage_hunk(
    path: &str,
    file: &str,
    hunk: usize,
    staged: bool,
    view: &DiffOptions,
) -> Result<()> {
    // Un bloc calculé sans les espaces ne correspond pas au contenu réel du fichier.
    if view.ignore_whitespace {
        bail!(HunkWithIgnoredWhitespace);
    }
    let repo = open(path)?;
    let diff = workdir_diff(&repo, file, staged, staged, view)?;
    apply_hunk(&repo, &diff, hunk, ApplyLocation::Index)
}

/// Abandonne un bloc non indexé de la copie de travail.
pub fn discard_hunk(path: &str, file: &str, hunk: usize, view: &DiffOptions) -> Result<()> {
    if view.ignore_whitespace {
        bail!(HunkWithIgnoredWhitespace);
    }
    let repo = open(path)?;
    let diff = workdir_diff(&repo, file, false, true, view)?;
    apply_hunk(&repo, &diff, hunk, ApplyLocation::WorkDir)
}

/// Commits à donner comme parents en plus de HEAD (fusion en cours).
pub fn merge_heads(repo: &Repository) -> Vec<git2::Oid> {
    std::fs::read_to_string(repo.path().join("MERGE_HEAD"))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| git2::Oid::from_str(l.trim()).ok())
        .collect()
}

/// Valide l'index ; renvoie l'identifiant du commit créé.
pub fn commit(path: &str, message: &str, amend: bool) -> Result<String> {
    let repo = open(path)?;
    commit_in(&repo, message, amend)
}

pub fn commit_in(repo: &Repository, message: &str, amend: bool) -> Result<String> {
    let message = message.trim();
    if message.is_empty() {
        bail!(EmptyMessage);
    }
    let message = format!("{message}\n");
    let sig = repo::signature(repo)?;
    let mut index = repo.index()?;
    if index.has_conflicts() {
        bail!(Conflicts);
    }
    let tree_id = index.write_tree()?;
    let tree = repo.find_tree(tree_id)?;
    let head = repo::head_commit(repo)?;

    if amend {
        let head = head.ok_or_else(|| err!(UnbornHead))?;
        // Signé si le dépôt le demande (`commit.gpgsign`), comme les autres commits.
        let id = crate::signing::amend(repo, &head, &sig, &message, &tree)?;
        return Ok(id.to_string());
    }

    let merging = repo.state() == git2::RepositoryState::Merge;
    let extra = if merging {
        merge_heads(repo)
    } else {
        Vec::new()
    };
    let unchanged = match &head {
        Some(head) => head.tree_id() == tree_id,
        None => index.is_empty(),
    };
    if unchanged && !merging {
        bail!(NothingToCommit);
    }
    let mut parents = Vec::new();
    if let Some(head) = head {
        parents.push(head);
    }
    for id in extra {
        parents.push(repo.find_commit(id)?);
    }
    let refs: Vec<&git2::Commit<'_>> = parents.iter().collect();
    let id = crate::signing::commit(repo, &sig, &sig, &message, &tree, &refs)?;
    if merging {
        repo.cleanup_state()?;
    }
    Ok(id.to_string())
}

pub fn head_message(path: &str) -> Result<String> {
    let repo = open(path)?;
    let head = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
    Ok(String::from_utf8_lossy(head.message_bytes())
        .trim_end()
        .to_string())
}
