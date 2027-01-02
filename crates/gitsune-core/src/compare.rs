//! Comparaison de deux révisions (branches, tags, commits, stashs) : les fichiers qui
//! diffèrent, l'écart en commits, et ce qu'on en fait (extraire des fichiers dans la copie
//! de travail pour un hotfix, exporter un patch).

use std::path::Path;

use git2::{DiffFormat, Repository};

use crate::diff::{changes_of, range_diff};
use crate::error::Result;
use crate::repo::{self, open, workdir};
use crate::types::{CompareMode, ComparedRev, Comparison, DiffOptions};

/// Révision demandée (`main`, `v1.2`, `abc1234`, `stash@{0}`, `HEAD~2`…) et son commit.
fn resolve<'r>(repo: &'r Repository, rev: &str) -> Result<(ComparedRev, git2::Commit<'r>)> {
    let commit = repo::resolve_commit(repo, rev.trim())?;
    let compared = ComparedRev {
        rev: rev.trim().to_string(),
        id: commit.id().to_string(),
        summary: repo::summary_of(&commit).summary,
    };
    Ok((compared, commit))
}

/// Commit d'où part le diff : `from`, ou son point de divergence avec `to`.
fn start<'r>(
    repo: &'r Repository,
    from: &git2::Commit<'r>,
    to: &git2::Commit<'r>,
    mode: CompareMode,
) -> Result<(git2::Commit<'r>, Option<String>)> {
    if mode == CompareMode::MergeBase {
        if let Ok(base) = repo.merge_base(from.id(), to.id()) {
            return Ok((repo.find_commit(base)?, Some(base.to_string())));
        }
    }
    Ok((from.clone(), None))
}

/// Compare `from` et `to` : fichiers modifiés (avec leurs lignes) et commits d'écart.
pub fn compare(path: &str, from: &str, to: &str, mode: CompareMode) -> Result<Comparison> {
    let repo = open(path)?;
    let (from_rev, from_commit) = resolve(&repo, from)?;
    let (to_rev, to_commit) = resolve(&repo, to)?;
    let (start_commit, base) = start(&repo, &from_commit, &to_commit, mode)?;
    let diff = range_diff(
        &repo,
        &start_commit,
        &to_commit,
        &DiffOptions::default(),
        &[],
    )?;
    let files = changes_of(&diff, true, &|| true)?;
    let (ahead, behind) = repo
        .graph_ahead_behind(to_commit.id(), from_commit.id())
        .unwrap_or((0, 0));
    Ok(Comparison {
        additions: files.iter().map(|f| f.additions).sum(),
        deletions: files.iter().map(|f| f.deletions).sum(),
        from: from_rev,
        to: to_rev,
        base,
        files,
        ahead,
        behind,
    })
}

/// Patch unifié (applicable avec `git apply`) des fichiers `files` entre `from` et `to`.
pub fn compare_patch(
    path: &str,
    from: &str,
    to: &str,
    mode: CompareMode,
    files: &[String],
) -> Result<String> {
    let repo = open(path)?;
    let (_, from_commit) = resolve(&repo, from)?;
    let (_, to_commit) = resolve(&repo, to)?;
    let (start_commit, _) = start(&repo, &from_commit, &to_commit, mode)?;
    let diff = range_diff(
        &repo,
        &start_commit,
        &to_commit,
        &DiffOptions::default(),
        files,
    )?;
    let mut out = Vec::new();
    diff.print(DiffFormat::Patch, |_, _, line| {
        // En-têtes et contexte : le caractère d'origine fait partie de la ligne pour les
        // lignes de contenu seulement.
        if matches!(line.origin(), '+' | '-' | ' ') {
            out.push(line.origin() as u8);
        }
        out.extend_from_slice(line.content());
        true
    })?;
    Ok(String::from_utf8_lossy(&out).into_owned())
}

/// Met les fichiers `files` dans l'état de `rev`, dans l'index et la copie de travail
/// (`git checkout <rev> -- fichiers`) : ceux absents de `rev` sont supprimés. Les
/// modifications locales de ces fichiers sont remplacées (l'interface prévient avant).
pub fn checkout_files(path: &str, rev: &str, files: &[String]) -> Result<()> {
    let repo = open(path)?;
    let root = workdir(&repo)?;
    let commit = repo::resolve_commit(&repo, rev.trim())?;
    let tree = commit.tree()?;
    let (present, absent): (Vec<&String>, Vec<&String>) = files
        .iter()
        .partition(|file| tree.get_path(Path::new(file.as_str())).is_ok());
    // Chemins vérifiés : dans le dépôt, sans « .. » ni lien qui en sorte.
    for file in files {
        crate::ai::safe_path(&root, file)?;
    }
    if !present.is_empty() {
        let mut checkout = git2::build::CheckoutBuilder::new();
        checkout.force().disable_pathspec_match(true);
        for file in &present {
            checkout.path(file.as_str())?;
        }
        repo.checkout_tree(commit.as_object(), Some(&mut checkout))?;
    }
    if !absent.is_empty() {
        let mut index = repo.index()?;
        for file in &absent {
            let _ = index.remove_path(Path::new(file.as_str()));
            let on_disk = crate::ai::safe_path(&root, file)?;
            if on_disk.is_file() {
                std::fs::remove_file(on_disk)?;
            }
        }
        index.write()?;
    }
    Ok(())
}
