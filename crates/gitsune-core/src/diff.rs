//! Différences : détail d'un commit, fichiers de la copie de travail, état (status).

use std::collections::HashMap;

use git2::{Delta, Diff, DiffFindOptions, Patch, Repository, Status, StatusOptions};

use crate::error::Result;
use crate::repo::{self, open};
use crate::types::{
    ChangeStatus, CommitDetail, DiffLine, DiffLineKind, DiffOptions, DiffTarget, FileChange,
    FileDiff, Hunk, WorkingStatus,
};

/// Au-delà, le fichier n'est pas affiché (l'interface le signale).
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_LINES: usize = 20_000;
/// Au-delà, les lignes ajoutées/supprimées par fichier ne sont pas comptées (gros commits).
const MAX_FILES_WITH_STATS: usize = 3_000;

pub fn status_of(delta: Delta) -> ChangeStatus {
    match delta {
        Delta::Added => ChangeStatus::Added,
        Delta::Deleted => ChangeStatus::Deleted,
        Delta::Renamed => ChangeStatus::Renamed,
        Delta::Copied => ChangeStatus::Copied,
        Delta::Typechange => ChangeStatus::Typechange,
        Delta::Untracked => ChangeStatus::Untracked,
        Delta::Conflicted => ChangeStatus::Conflicted,
        _ => ChangeStatus::Modified,
    }
}

fn path_string(path: Option<&std::path::Path>) -> String {
    path.map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

fn find_renames(diff: &mut Diff<'_>) -> Result<()> {
    let mut find = DiffFindOptions::new();
    find.renames(true).copies(false).rename_threshold(50);
    diff.find_similar(Some(&mut find))?;
    Ok(())
}

/// Fichiers d'un diff, avec le nombre de lignes ajoutées et supprimées.
fn changes_of(diff: &Diff<'_>) -> Result<Vec<FileChange>> {
    let with_stats = diff.deltas().len() <= MAX_FILES_WITH_STATS;
    let mut out = Vec::with_capacity(diff.deltas().len());
    for (i, delta) in diff.deltas().enumerate() {
        let status = status_of(delta.status());
        let path = path_string(delta.new_file().path().or(delta.old_file().path()));
        let old = path_string(delta.old_file().path());
        let mut change = FileChange {
            old_path: (matches!(status, ChangeStatus::Renamed | ChangeStatus::Copied)
                && old != path)
                .then_some(old),
            path,
            status,
            additions: 0,
            deletions: 0,
            binary: delta.flags().is_binary(),
        };
        let big =
            delta.new_file().size() > MAX_FILE_BYTES || delta.old_file().size() > MAX_FILE_BYTES;
        if with_stats && !big {
            if let Some(patch) = Patch::from_diff(diff, i)? {
                change.binary |= patch.delta().flags().is_binary();
                let (_, add, del) = patch.line_stats()?;
                change.additions = add;
                change.deletions = del;
            }
        }
        out.push(change);
    }
    Ok(out)
}

/// Options libgit2 correspondant aux réglages d'affichage.
fn git_options(view: &DiffOptions) -> git2::DiffOptions {
    let mut opts = git2::DiffOptions::new();
    opts.context_lines(view.context_lines.min(100_000))
        .ignore_whitespace(view.ignore_whitespace)
        .ignore_whitespace_eol(view.ignore_whitespace);
    opts
}

/// Diff d'un commit avec son premier parent (ou l'arbre vide pour le premier commit).
fn commit_diff<'r>(
    repo: &'r Repository,
    commit: &git2::Commit<'r>,
    view: &DiffOptions,
) -> Result<Diff<'r>> {
    let tree = commit.tree()?;
    let parent_tree = match commit.parent(0) {
        Ok(parent) => Some(parent.tree()?),
        Err(_) => None,
    };
    let mut opts = git_options(view);
    let mut diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut opts))?;
    find_renames(&mut diff)?;
    Ok(diff)
}

pub fn commit_detail(path: &str, id: &str) -> Result<CommitDetail> {
    let repo = open(path)?;
    let commit = repo::resolve_commit(&repo, id)?;
    let diff = commit_diff(&repo, &commit, &DiffOptions::default())?;
    let files = changes_of(&diff)?;
    let stats = diff.stats()?;
    let summary = repo::summary_of(&commit);
    Ok(CommitDetail {
        id: summary.id,
        parents: summary.parents,
        author: summary.author,
        committer: summary.committer,
        summary: summary.summary,
        message: String::from_utf8_lossy(commit.message_bytes()).into_owned(),
        files,
        additions: stats.insertions(),
        deletions: stats.deletions(),
    })
}

/// Diff d'un seul fichier de la copie de travail : index → copie (`staged` faux) ou
/// HEAD → index (`staged` vrai). `reverse` inverse le sens (pour désindexer ou abandonner un
/// bloc) ; les blocs restent dans le même ordre, d'où des indices identiques, à
/// condition d'utiliser les mêmes réglages `view` que l'affichage.
pub fn workdir_diff<'r>(
    repo: &'r Repository,
    file: &str,
    staged: bool,
    reverse: bool,
    view: &DiffOptions,
) -> Result<Diff<'r>> {
    let mut opts = git_options(view);
    opts.pathspec(file)
        .disable_pathspec_match(true)
        .reverse(reverse);
    let diff = if staged {
        let head = repo::head_commit(repo)?;
        let tree = match &head {
            Some(c) => Some(c.tree()?),
            None => None,
        };
        repo.diff_tree_to_index(tree.as_ref(), None, Some(&mut opts))?
    } else {
        opts.include_untracked(true)
            .show_untracked_content(true)
            .recurse_untracked_dirs(true);
        repo.diff_index_to_workdir(None, Some(&mut opts))?
    };
    Ok(diff)
}

fn line_text(content: &[u8]) -> String {
    let text = String::from_utf8_lossy(content);
    text.trim_end_matches(['\n', '\r']).to_string()
}

/// Convertit le patch d'un fichier en blocs affichables.
fn file_diff_of(diff: &Diff<'_>, index: usize) -> Result<FileDiff> {
    let delta = diff.get_delta(index).ok_or_else(|| err!(NotFound))?;
    let status = status_of(delta.status());
    let path = path_string(delta.new_file().path().or(delta.old_file().path()));
    let old = path_string(delta.old_file().path());
    let mut out = FileDiff {
        old_path: (old != path && !old.is_empty()).then_some(old),
        path,
        status,
        binary: delta.flags().is_binary(),
        too_large: false,
        hunks: Vec::new(),
    };
    if delta.new_file().size() > MAX_FILE_BYTES || delta.old_file().size() > MAX_FILE_BYTES {
        out.too_large = true;
        return Ok(out);
    }
    let Some(patch) = Patch::from_diff(diff, index)? else {
        return Ok(out);
    };
    if patch.delta().flags().is_binary() {
        out.binary = true;
        return Ok(out);
    }
    let mut total = 0usize;
    for h in 0..patch.num_hunks() {
        total += patch.num_lines_in_hunk(h)?;
    }
    if total > MAX_LINES {
        out.too_large = true;
        return Ok(out);
    }
    for h in 0..patch.num_hunks() {
        let (hunk, lines) = patch.hunk(h)?;
        let mut item = Hunk {
            header: line_text(hunk.header()),
            old_start: hunk.old_start(),
            old_lines: hunk.old_lines(),
            new_start: hunk.new_start(),
            new_lines: hunk.new_lines(),
            lines: Vec::with_capacity(lines),
        };
        for l in 0..lines {
            let line = patch.line_in_hunk(h, l)?;
            let (kind, text) = match line.origin() {
                '+' => (DiffLineKind::Add, line_text(line.content())),
                '-' => (DiffLineKind::Del, line_text(line.content())),
                ' ' => (DiffLineKind::Context, line_text(line.content())),
                _ => (
                    DiffLineKind::Meta,
                    "Pas de retour à la ligne en fin de fichier".to_string(),
                ),
            };
            item.lines.push(DiffLine {
                kind,
                old_no: line.old_lineno(),
                new_no: line.new_lineno(),
                text,
            });
        }
        out.hunks.push(item);
    }
    Ok(out)
}

pub fn diff(path: &str, target: &DiffTarget, view: &DiffOptions) -> Result<FileDiff> {
    let repo = open(path)?;
    match target {
        DiffTarget::Commit { id, path: file } => {
            let commit = repo::resolve_commit(&repo, id)?;
            let diff = commit_diff(&repo, &commit, view)?;
            let index = diff
                .deltas()
                .position(|d| {
                    path_string(d.new_file().path()) == *file
                        || path_string(d.old_file().path()) == *file
                })
                .ok_or_else(|| err!(FileNotInCommit, file.as_str()))?;
            file_diff_of(&diff, index)
        }
        DiffTarget::Workdir { path: file, staged } => {
            let diff = workdir_diff(&repo, file, *staged, false, view)?;
            if diff.deltas().len() == 0 {
                return Ok(FileDiff {
                    path: file.clone(),
                    old_path: None,
                    status: ChangeStatus::Modified,
                    binary: false,
                    too_large: false,
                    hunks: Vec::new(),
                });
            }
            file_diff_of(&diff, 0)
        }
    }
}

/// Diff d'un commit avec les options par défaut (contexte inutile : seuls les fichiers comptent).
pub fn commit_diff_default<'r>(
    repo: &'r Repository,
    commit: &git2::Commit<'r>,
) -> Result<Diff<'r>> {
    commit_diff(repo, commit, &DiffOptions::default())
}

/// Diff d'un fichier de la copie de travail avec les options par défaut.
pub fn workdir_diff_default<'r>(
    repo: &'r Repository,
    file: &str,
    staged: bool,
) -> Result<Diff<'r>> {
    workdir_diff(repo, file, staged, false, &DiffOptions::default())
}

/// Lignes ajoutées/supprimées par fichier, pour l'état de la copie de travail.
fn line_counts(diff: &Diff<'_>) -> HashMap<String, (usize, usize, bool)> {
    let mut out = HashMap::new();
    if diff.deltas().len() > MAX_FILES_WITH_STATS {
        return out;
    }
    for (i, delta) in diff.deltas().enumerate() {
        if delta.new_file().size() > MAX_FILE_BYTES || delta.status() == Delta::Untracked {
            continue;
        }
        if let Ok(Some(patch)) = Patch::from_diff(diff, i) {
            let binary = patch.delta().flags().is_binary();
            if let Ok((_, add, del)) = patch.line_stats() {
                out.insert(path_string(delta.new_file().path()), (add, del, binary));
            }
        }
    }
    out
}

pub fn status(path: &str) -> Result<WorkingStatus> {
    let repo = open(path)?;
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(true)
        .exclude_submodules(false);
    let statuses = repo.statuses(Some(&mut opts))?;

    let head = repo::head_commit(&repo)?;
    let head_tree = match &head {
        Some(c) => Some(c.tree()?),
        None => None,
    };
    let staged_counts = repo
        .diff_tree_to_index(head_tree.as_ref(), None, None)
        .map(|d| line_counts(&d))
        .unwrap_or_default();
    let unstaged_counts = repo
        .diff_index_to_workdir(None, None)
        .map(|d| line_counts(&d))
        .unwrap_or_default();

    let mut out = WorkingStatus::default();
    for entry in statuses.iter() {
        let s = entry.status();
        let path = String::from_utf8_lossy(entry.path_bytes()).into_owned();
        let make = |status: ChangeStatus,
                    old: Option<String>,
                    counts: &HashMap<String, (usize, usize, bool)>,
                    path: &str| {
            let (additions, deletions, binary) = counts.get(path).copied().unwrap_or_default();
            FileChange {
                path: path.to_string(),
                old_path: old,
                status,
                additions,
                deletions,
                binary,
            }
        };
        if s.is_conflicted() {
            out.conflicted
                .push(make(ChangeStatus::Conflicted, None, &HashMap::new(), &path));
            continue;
        }
        if s.intersects(
            Status::INDEX_NEW
                | Status::INDEX_MODIFIED
                | Status::INDEX_DELETED
                | Status::INDEX_RENAMED
                | Status::INDEX_TYPECHANGE,
        ) {
            let (status, old, new_path) = if s.contains(Status::INDEX_NEW) {
                (ChangeStatus::Added, None, path.clone())
            } else if s.contains(Status::INDEX_DELETED) {
                (ChangeStatus::Deleted, None, path.clone())
            } else if s.contains(Status::INDEX_RENAMED) {
                let d = entry.head_to_index();
                let old = d.as_ref().map(|d| path_string(d.old_file().path()));
                let new = d
                    .as_ref()
                    .map(|d| path_string(d.new_file().path()))
                    .unwrap_or_else(|| path.clone());
                (ChangeStatus::Renamed, old, new)
            } else if s.contains(Status::INDEX_TYPECHANGE) {
                (ChangeStatus::Typechange, None, path.clone())
            } else {
                (ChangeStatus::Modified, None, path.clone())
            };
            out.staged
                .push(make(status, old, &staged_counts, &new_path));
        }
        if s.intersects(
            Status::WT_NEW
                | Status::WT_MODIFIED
                | Status::WT_DELETED
                | Status::WT_RENAMED
                | Status::WT_TYPECHANGE,
        ) {
            // Pas de détection des renommages ici (comme `git status`) : chaque chemin
            // s'indexe seul.
            let status = if s.contains(Status::WT_NEW) {
                ChangeStatus::Untracked
            } else if s.contains(Status::WT_DELETED) {
                ChangeStatus::Deleted
            } else if s.contains(Status::WT_TYPECHANGE) {
                ChangeStatus::Typechange
            } else {
                ChangeStatus::Modified
            };
            out.unstaged
                .push(make(status, None, &unstaged_counts, &path));
        }
    }
    Ok(out)
}
