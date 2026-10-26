//! Diff d'une pull request calculé dans la copie locale, quand l'hébergeur ne fournit pas de
//! patch (Azure DevOps) : du point de divergence avec la branche visée jusqu'à la tête de la
//! PR, comme l'affichent les hébergeurs. Aucun réseau ici.

use git2::{Delta, DiffFindOptions, DiffOptions, Oid, Patch};
use serde::Serialize;

use crate::repo::open;
use crate::Result;

/// Au-delà, le patch d'un fichier n'est pas renvoyé (comme les hébergeurs pour les gros fichiers).
const MAX_PATCH: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RangeFile {
    pub path: String,
    pub old_path: Option<String>,
    /// « added », « removed », « renamed », « modified ».
    pub status: String,
    pub additions: u64,
    pub deletions: u64,
    /// Blocs `@@` du patch unifié (sans les en-têtes de fichier) ; absent : binaire ou trop gros.
    pub patch: Option<String>,
}

/// Blocs `@@` d'un patch, sans les en-têtes `diff --git`, `---`, `+++`.
fn hunks_of(patch: &mut Patch<'_>) -> Result<Option<String>> {
    let buf = patch.to_buf()?;
    let text = String::from_utf8_lossy(&buf);
    Ok(text
        .find("\n@@")
        .map(|i| i + 1)
        .or_else(|| text.starts_with("@@").then_some(0))
        .map(|start| text[start..].trim_end_matches('\n').to_string()))
}

/// Point de divergence de `base` et `head`, et `head` ; `None` si l'un des deux commits
/// n'est pas dans la copie.
fn range_commits<'r>(
    repo: &'r git2::Repository,
    base: &str,
    head: &str,
) -> Option<(git2::Commit<'r>, git2::Commit<'r>)> {
    let (base, head) = (Oid::from_str(base).ok()?, Oid::from_str(head).ok()?);
    let (base_commit, head_commit) = (repo.find_commit(base).ok()?, repo.find_commit(head).ok()?);
    let from = repo
        .merge_base(base, head)
        .ok()
        .and_then(|oid| repo.find_commit(oid).ok())
        .unwrap_or(base_commit);
    Some((from, head_commit))
}

/// Au-delà, même le diff demandé explicitement n'est pas renvoyé.
const MAX_FULL_PATCH: usize = 16 * 1024 * 1024;

/// Diff complet d'un seul fichier de la PR (`file` : son chemin, ou l'ancien en cas de
/// renommage), sans la limite de taille de [`range_patches`] : pour les fichiers dont
/// l'hébergeur ne donne pas le patch, trop gros. `Ok(None)` : fichier binaire, ou vraiment
/// trop gros ; erreur `MissingCommits` si les commits ne sont pas dans la copie.
pub fn range_file_patch(path: &str, base: &str, head: &str, file: &str) -> Result<Option<String>> {
    let repo = open(path)?;
    let Some((from, head_commit)) = range_commits(&repo, base, head) else {
        bail!(MissingCommits);
    };
    let mut options = DiffOptions::new();
    options.context_lines(3);
    let mut diff = repo.diff_tree_to_tree(
        Some(&from.tree()?),
        Some(&head_commit.tree()?),
        Some(&mut options),
    )?;
    diff.find_similar(Some(DiffFindOptions::new().renames(true)))?;
    let name = |f: git2::DiffFile| f.path().map(|p| p.to_string_lossy().replace('\\', "/"));
    let Some(index) = diff.deltas().position(|d| {
        name(d.new_file()).as_deref() == Some(file) || name(d.old_file()).as_deref() == Some(file)
    }) else {
        bail!(FileNotInCommit, file);
    };
    let Some(mut patch) = Patch::from_diff(&diff, index)? else {
        return Ok(None);
    };
    let delta = patch.delta();
    if delta.new_file().is_binary() || delta.old_file().is_binary() {
        return Ok(None);
    }
    Ok(hunks_of(&mut patch)?.filter(|h| h.len() <= MAX_FULL_PATCH))
}

/// Fichiers modifiés entre le point de divergence de `base` et `head`. `None` si l'un des
/// deux commits n'est pas dans la copie (un fetch les apporte).
pub fn range_patches(path: &str, base: &str, head: &str) -> Result<Option<Vec<RangeFile>>> {
    let repo = open(path)?;
    let Some((from, head_commit)) = range_commits(&repo, base, head) else {
        return Ok(None);
    };
    let mut options = DiffOptions::new();
    options.context_lines(3);
    let mut diff = repo.diff_tree_to_tree(
        Some(&from.tree()?),
        Some(&head_commit.tree()?),
        Some(&mut options),
    )?;
    diff.find_similar(Some(DiffFindOptions::new().renames(true)))?;
    let mut out = Vec::new();
    for index in 0..diff.deltas().len() {
        let Some(delta) = diff.get_delta(index) else {
            continue;
        };
        let file = |f: git2::DiffFile| f.path().map(|p| p.to_string_lossy().replace('\\', "/"));
        let new_path = file(delta.new_file());
        let old_path = file(delta.old_file());
        let status = match delta.status() {
            Delta::Added => "added",
            Delta::Deleted => "removed",
            Delta::Renamed => "renamed",
            _ => "modified",
        };
        let mut file_out = RangeFile {
            path: new_path.clone().or(old_path.clone()).unwrap_or_default(),
            old_path: if delta.status() == Delta::Renamed {
                old_path
            } else {
                None
            },
            status: status.into(),
            additions: 0,
            deletions: 0,
            patch: None,
        };
        if let Some(mut patch) = Patch::from_diff(&diff, index)? {
            let (_, additions, deletions) = patch.line_stats()?;
            file_out.additions = additions as u64;
            file_out.deletions = deletions as u64;
            let binary = delta.new_file().is_binary() || delta.old_file().is_binary();
            if !binary {
                file_out.patch = hunks_of(&mut patch)?.filter(|h| h.len() <= MAX_PATCH);
            }
        }
        out.push(file_out);
    }
    Ok(Some(out))
}
