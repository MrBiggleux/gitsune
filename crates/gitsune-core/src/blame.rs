//! Blame d'un fichier (auteur et commit de chaque ligne) et historique de ses
//! modifications, renommages compris.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use git2::{BlameOptions, DiffFindOptions, Oid, Repository};
use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::repo::{self, open};
use crate::types::{ChangeStatus, CommitSummary};

/// Au-delà, le blame n'est pas calculé (fichier généré, données) : trop long à afficher.
const MAX_BYTES: usize = 4 * 1024 * 1024;
const MAX_LINES: usize = 100_000;
/// Commits examinés au plus par page d'historique : un fichier rarement modifié ne bloque
/// pas sur tout l'historique, la page suivante reprend où celle-ci s'est arrêtée.
const MAX_SCAN: usize = 20_000;

/// Suite de lignes venues du même commit.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BlameHunk {
    /// `None` : lignes pas encore commitées (copie de travail).
    pub commit: Option<String>,
    /// Première ligne (à partir de 1) dans la version affichée.
    pub start: usize,
    pub lines: usize,
    /// Chemin et première ligne dans ce commit (le fichier a pu être renommé depuis).
    pub orig_path: String,
    pub orig_start: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileBlame {
    pub path: String,
    /// Version annotée : un commit, ou `None` pour la copie de travail.
    pub rev: Option<String>,
    pub lines: Vec<String>,
    pub hunks: Vec<BlameHunk>,
    /// Commits cités par les blocs, une fois chacun.
    pub commits: Vec<CommitSummary>,
    pub binary: bool,
    pub too_large: bool,
}

/// Contenu du fichier dans la version voulue (copie de travail ou commit).
fn content_of(repo: &Repository, file: &str, rev: Option<Oid>) -> Result<Option<Vec<u8>>> {
    match rev {
        None => {
            let full = repo::workdir(repo)?.join(file);
            // Jamais à travers un lien symbolique (sa cible peut être hors du dépôt).
            if full
                .symlink_metadata()
                .is_ok_and(|m| m.file_type().is_symlink())
            {
                return Ok(None);
            }
            Ok(std::fs::read(full).ok())
        }
        Some(id) => {
            let tree = repo.find_commit(id)?.tree()?;
            let Ok(entry) = tree.get_path(Path::new(file)) else {
                return Ok(None);
            };
            Ok(repo
                .find_blob(entry.id())
                .ok()
                .map(|b| b.content().to_vec()))
        }
    }
}

fn split_lines(content: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(content);
    let mut lines: Vec<String> = text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l).to_string())
        .collect();
    if text.ends_with('\n') {
        lines.pop();
    }
    lines
}

/// Blame du fichier dans la copie de travail (`rev` vide : lignes non commitées
/// comprises) ou dans un commit.
pub fn blame(path: &str, file: &str, rev: Option<&str>) -> Result<FileBlame> {
    let repo = open(path)?;
    let rev = rev
        .map(|r| repo::resolve_commit(&repo, r).map(|c| c.id()))
        .transpose()?;
    let mut out = FileBlame {
        path: file.to_string(),
        rev: rev.map(|r| r.to_string()),
        lines: Vec::new(),
        hunks: Vec::new(),
        commits: Vec::new(),
        binary: false,
        too_large: false,
    };
    let Some(content) = content_of(&repo, file, rev)? else {
        bail!(PathNotFound, file);
    };
    if content.iter().take(8000).any(|b| *b == 0) {
        out.binary = true;
        return Ok(out);
    }
    if content.len() > MAX_BYTES {
        out.too_large = true;
        return Ok(out);
    }
    out.lines = split_lines(&content);
    if out.lines.len() > MAX_LINES {
        out.lines.clear();
        out.too_large = true;
        return Ok(out);
    }

    let mut opts = BlameOptions::new();
    if let Some(id) = rev {
        opts.newest_commit(id);
    }
    // Fichier jamais commité (nouveau, ou dépôt sans commit) : tout est à venir.
    let blame = match repo.blame_file(Path::new(file), Some(&mut opts)) {
        Ok(blame) => blame,
        Err(_) if rev.is_none() => {
            if !out.lines.is_empty() {
                out.hunks.push(BlameHunk {
                    commit: None,
                    start: 1,
                    lines: out.lines.len(),
                    orig_path: file.to_string(),
                    orig_start: 1,
                });
            }
            return Ok(out);
        }
        Err(e) => return Err(e.into()),
    };
    // Copie de travail : les lignes modifiées depuis HEAD n'ont pas encore de commit.
    let blame = if rev.is_none() {
        blame.blame_buffer(&content)?
    } else {
        blame
    };

    let mut seen: HashSet<Oid> = HashSet::new();
    for hunk in blame.iter() {
        let id = hunk.final_commit_id();
        let commit = (!id.is_zero()).then_some(id);
        if let Some(id) = commit {
            if seen.insert(id) {
                if let Ok(c) = repo.find_commit(id) {
                    out.commits.push(repo::summary_of(&c));
                }
            }
        }
        out.hunks.push(BlameHunk {
            commit: commit.map(|c| c.to_string()),
            start: hunk.final_start_line(),
            lines: hunk.lines_in_hunk(),
            orig_path: hunk
                .path()
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|| file.to_string()),
            orig_start: hunk.orig_start_line(),
        });
    }
    Ok(out)
}

/// Commit qui modifie le fichier.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileCommit {
    pub commit: CommitSummary,
    /// Chemin du fichier dans ce commit.
    pub path: String,
    /// Chemin avant ce commit quand il le renomme.
    pub old_path: Option<String>,
    pub status: ChangeStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryPage {
    pub entries: Vec<FileCommit>,
    /// Où reprendre (rang dans l'historique), `None` : tout l'historique a été parcouru.
    pub next: Option<usize>,
    /// Chemin à suivre pour la page suivante (renommage rencontré dans celle-ci).
    pub next_path: String,
}

/// Contenu (blob) du chemin dans un commit, gardé pour ne lire chaque arbre qu'une fois.
fn entry_in(
    repo: &Repository,
    cache: &mut HashMap<(Oid, String), Option<Oid>>,
    commit: Oid,
    path: &str,
) -> Option<Oid> {
    if let Some(known) = cache.get(&(commit, path.to_string())) {
        return *known;
    }
    let entry = repo
        .find_commit(commit)
        .and_then(|c| c.tree())
        .ok()
        .and_then(|tree| tree.get_path(Path::new(path)).ok().map(|e| e.id()));
    if cache.len() > 4096 {
        cache.clear();
    }
    cache.insert((commit, path.to_string()), entry);
    entry
}

/// Ancien chemin du fichier si `commit` l'a renommé (détection des renommages de Git).
fn renamed_from(repo: &Repository, commit: &git2::Commit<'_>, path: &str) -> Option<String> {
    let parent = commit.parent(0).ok()?;
    let mut diff = repo
        .diff_tree_to_tree(Some(&parent.tree().ok()?), Some(&commit.tree().ok()?), None)
        .ok()?;
    let mut find = DiffFindOptions::new();
    find.renames(true);
    diff.find_similar(Some(&mut find)).ok()?;
    diff.deltas()
        .find(|d| {
            d.status() == git2::Delta::Renamed
                && d.new_file().path().is_some_and(|p| p == Path::new(path))
        })
        .and_then(|d| d.old_file().path())
        .map(|p| p.to_string_lossy().replace('\\', "/"))
}

/// Commits de la branche courante qui modifient `file`, du plus récent au plus ancien, à
/// partir du rang `from` de l'historique (ordre en cache de `history`). Un commit de fusion
/// n'apparaît que s'il diffère de tous ses parents (comme `git log`). Avec `follow`, un
/// renommage est suivi : la suite porte sur l'ancien chemin (`next_path`).
pub fn file_history(
    path: &str,
    file: &str,
    from: usize,
    limit: usize,
    follow: bool,
) -> Result<FileHistoryPage> {
    let repo = open(path)?;
    let mut out = FileHistoryPage {
        entries: Vec::new(),
        next: None,
        next_path: file.to_string(),
    };
    let Some(head) = repo::head_commit(&repo)? else {
        return Ok(out);
    };
    let ids = crate::history::ordered_ids(&repo, Some(head.id()), &HashSet::new(), &[])?;
    let mut cache = HashMap::new();
    let mut current = file.to_string();
    let end = ids.len().min(from.saturating_add(MAX_SCAN));
    for (rank, &id) in ids.iter().enumerate().take(end).skip(from) {
        if out.entries.len() >= limit {
            out.next = Some(rank);
            break;
        }
        let Ok(commit) = repo.find_commit(id) else {
            continue;
        };
        let mine = entry_in(&repo, &mut cache, id, &current);
        let parents: Vec<Option<Oid>> = commit
            .parent_ids()
            .map(|p| entry_in(&repo, &mut cache, p, &current))
            .collect();
        let touched = if parents.is_empty() {
            mine.is_some()
        } else {
            parents.iter().all(|p| *p != mine)
        };
        if !touched {
            continue;
        }
        let mut entry = FileCommit {
            commit: repo::summary_of(&commit),
            path: current.clone(),
            old_path: None,
            status: match (parents.first().copied().flatten(), mine) {
                (None, Some(_)) => ChangeStatus::Added,
                (Some(_), None) => ChangeStatus::Deleted,
                _ => ChangeStatus::Modified,
            },
        };
        if follow && entry.status == ChangeStatus::Added && parents.len() == 1 {
            if let Some(old) = renamed_from(&repo, &commit, &current) {
                entry.status = ChangeStatus::Renamed;
                entry.old_path = Some(old.clone());
                current = old;
            }
        }
        out.entries.push(entry);
    }
    if out.next.is_none() && end < ids.len() {
        out.next = Some(end);
    }
    out.next_path = current;
    Ok(out)
}

/// Étapes au plus de l'historique d'une ligne (chacune : un blame limité à la ligne et le
/// diff d'un fichier).
const MAX_LINE_STEPS: usize = 30;

/// Version d'une ligne : le commit qui l'a écrite ainsi, et son texte à ce moment.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LineChange {
    pub commit: CommitSummary,
    /// Chemin du fichier et numéro de la ligne (à partir de 1) dans ce commit.
    pub path: String,
    pub line: usize,
    pub text: String,
    /// La ligne apparaît dans ce commit (pas de version plus ancienne).
    pub created: bool,
}

/// Ligne `line` (à partir de 1) du fichier dans ce commit.
fn line_at(repo: &Repository, commit: Oid, path: &str, line: usize) -> String {
    content_of(repo, path, Some(commit))
        .ok()
        .flatten()
        .map(|c| split_lines(&c))
        .and_then(|lines| lines.get(line.saturating_sub(1)).cloned())
        .unwrap_or_default()
}

/// Où se trouvait la ligne `line` de `path` (dans `commit`) avant ce commit : chemin et
/// ligne dans le premier parent, ou `None` si le commit l'a créée.
fn before(
    repo: &Repository,
    commit: &git2::Commit<'_>,
    path: &str,
    line: usize,
) -> Result<Option<(Oid, String, usize)>> {
    let Ok(parent) = commit.parent(0) else {
        return Ok(None);
    };
    let old_path = renamed_from(repo, commit, path).unwrap_or_else(|| path.to_string());
    let old_tree = parent.tree()?;
    let Ok(old_entry) = old_tree.get_path(Path::new(&old_path)) else {
        return Ok(None);
    };
    let new_entry = commit.tree()?.get_path(Path::new(path))?;
    let old_blob = repo.find_blob(old_entry.id())?;
    let new_blob = repo.find_blob(new_entry.id())?;
    let mut opts = git2::DiffOptions::new();
    opts.context_lines(0);
    let patch = git2::Patch::from_blobs(&old_blob, None, &new_blob, None, Some(&mut opts))?;
    // Décalage des blocs avant la ligne ; la ligne dans un bloc : sa version d'avant.
    let mut shift: i64 = 0;
    for h in 0..patch.num_hunks() {
        let (hunk, _) = patch.hunk(h)?;
        let (new_start, new_lines) = (hunk.new_start() as usize, hunk.new_lines() as usize);
        let (old_start, old_lines) = (hunk.old_start() as usize, hunk.old_lines() as usize);
        if line < new_start {
            break;
        }
        if line < new_start + new_lines {
            if old_lines == 0 {
                return Ok(None);
            }
            let offset = (line - new_start).min(old_lines - 1);
            return Ok(Some((parent.id(), old_path, old_start + offset)));
        }
        shift += old_lines as i64 - new_lines as i64;
    }
    let old_line = (line as i64 + shift).max(1) as usize;
    Ok(Some((parent.id(), old_path, old_line)))
}

/// Versions successives d'une ligne, de la plus récente à sa création : le commit qui l'a
/// écrite telle qu'affichée (copie de travail si `rev` est vide, sinon ce commit), puis,
/// en suivant la ligne dans chaque diff, ceux qui l'avaient écrite avant.
pub fn line_history(
    path: &str,
    file: &str,
    line: usize,
    rev: Option<&str>,
) -> Result<Vec<LineChange>> {
    let repo = open(path)?;
    let mut rev = rev
        .map(|r| repo::resolve_commit(&repo, r).map(|c| c.id()))
        .transpose()?;
    let mut path_now = file.to_string();
    let mut line_now = line.max(1);
    let mut out: Vec<LineChange> = Vec::new();
    // Copie de travail : la ligne y est peut-être modifiée, la blame sur le contenu actuel.
    let content = content_of(&repo, file, rev)?.ok_or_else(|| err!(PathNotFound, file))?;
    for _ in 0..MAX_LINE_STEPS {
        let mut opts = BlameOptions::new();
        opts.min_line(line_now).max_line(line_now);
        if let Some(id) = rev {
            opts.newest_commit(id);
        }
        let Ok(blame) = repo.blame_file(Path::new(&path_now), Some(&mut opts)) else {
            break;
        };
        let blame = if rev.is_none() && out.is_empty() {
            blame.blame_buffer(&content)?
        } else {
            blame
        };
        let Some(hunk) = blame.get_line(line_now) else {
            break;
        };
        let id = hunk.final_commit_id();
        if id.is_zero() {
            // Ligne pas encore commitée : sa version commitée est sous la même place dans HEAD.
            break;
        }
        let commit = repo.find_commit(id)?;
        let orig_path = hunk
            .path()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|| path_now.clone());
        let orig_line = hunk.orig_start_line() + (line_now - hunk.final_start_line());
        let previous = before(&repo, &commit, &orig_path, orig_line)?;
        out.push(LineChange {
            commit: repo::summary_of(&commit),
            path: orig_path.clone(),
            line: orig_line,
            text: line_at(&repo, id, &orig_path, orig_line),
            created: previous.is_none(),
        });
        let Some((parent, old_path, old_line)) = previous else {
            break;
        };
        rev = Some(parent);
        path_now = old_path;
        line_now = old_line;
    }
    Ok(out)
}
