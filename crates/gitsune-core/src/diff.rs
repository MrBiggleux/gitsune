//! Différences : détail d'un commit, fichiers de la copie de travail, état (status).

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use git2::{Delta, Diff, DiffFindOptions, Oid, Patch, Repository, Status, StatusOptions};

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

pub(crate) fn path_string(path: Option<&std::path::Path>) -> String {
    path.map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

pub(crate) fn find_renames(diff: &mut Diff<'_>) -> Result<()> {
    let mut find = DiffFindOptions::new();
    find.renames(true).copies(false).rename_threshold(50);
    diff.find_similar(Some(&mut find))?;
    Ok(())
}

/// Fichiers d'un diff, avec (`line_stats`) le nombre de lignes ajoutées et supprimées.
/// Compter oblige à charger les deux versions de chaque fichier : sur un gros commit,
/// c'est l'essentiel du temps du détail. `still_wanted` : interrogé régulièrement, le calcul
/// s'arrête (`Superseded`) dès qu'il répond non.
pub(crate) fn changes_of(
    diff: &Diff<'_>,
    line_stats: bool,
    still_wanted: &dyn Fn() -> bool,
) -> Result<Vec<FileChange>> {
    let with_stats = line_stats && diff.deltas().len() <= MAX_FILES_WITH_STATS;
    let mut out = Vec::with_capacity(diff.deltas().len());
    for (i, delta) in diff.deltas().enumerate() {
        if i % 64 == 63 && !still_wanted() {
            return Err(err!(Superseded));
        }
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
            directory: false,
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

/// Diff entre deux commits (comparaison), limité à `paths` (tous les fichiers si vide), avec
/// détection des renommages.
pub(crate) fn range_diff<'r>(
    repo: &'r Repository,
    from: &git2::Commit<'r>,
    to: &git2::Commit<'r>,
    view: &DiffOptions,
    paths: &[String],
) -> Result<Diff<'r>> {
    let mut opts = git_options(view);
    for path in paths {
        opts.pathspec(path)?;
    }
    if !paths.is_empty() {
        opts.disable_pathspec_match(true);
    }
    let mut diff =
        repo.diff_tree_to_tree(Some(&from.tree()?), Some(&to.tree()?), Some(&mut opts))?;
    find_renames(&mut diff)?;
    Ok(diff)
}

/// Diff d'un commit avec son premier parent (ou l'arbre vide pour le premier commit).
fn commit_diff<'r>(
    repo: &'r Repository,
    commit: &git2::Commit<'r>,
    view: &DiffOptions,
) -> Result<Diff<'r>> {
    commit_diff_of(repo, commit, view, &[])
}

/// Diff d'un commit limité à `paths` (tous les fichiers si vide).
fn commit_diff_of<'r>(
    repo: &'r Repository,
    commit: &git2::Commit<'r>,
    view: &DiffOptions,
    paths: &[String],
) -> Result<Diff<'r>> {
    let options = || {
        let mut opts = git_options(view);
        for path in paths {
            // Seul un octet nul dans le chemin le refuserait : Git n'en connaît pas.
            let _ = opts.pathspec(path);
        }
        if !paths.is_empty() {
            opts.disable_pathspec_match(true);
        }
        opts
    };
    let tree = commit.tree()?;
    let parent_tree = match commit.parent(0) {
        Ok(parent) => Some(parent.tree()?),
        Err(_) => None,
    };
    let mut diff =
        repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&tree), Some(&mut options()))?;
    find_renames(&mut diff)?;
    // Stash enregistré avec les fichiers non suivis (`-u`) : ils sont dans le troisième
    // parent, ajoutés à la liste (sinon le détail du stash les tairait).
    if let Some(untracked) = stash_untracked(repo, commit) {
        let extra = repo.diff_tree_to_tree(None, Some(&untracked.tree()?), Some(&mut options()))?;
        diff.merge(&extra)?;
    }
    Ok(diff)
}

/// Commit des fichiers non suivis d'un stash (`stash@{n}^3`), si `commit` en est un.
fn stash_untracked<'r>(
    repo: &'r Repository,
    commit: &git2::Commit<'r>,
) -> Option<git2::Commit<'r>> {
    if commit.parent_count() != 3 {
        return None;
    }
    // Liste des stashs (petite) : un commit de fusion à trois parents n'est pas forcément un stash.
    let reflog = repo.reflog("refs/stash").ok()?;
    if !reflog.iter().any(|entry| entry.id_new() == commit.id()) {
        return None;
    }
    commit.parent(2).ok()
}

/// Détail d'un commit ; sans `line_stats`, les lignes ajoutées et supprimées ne sont pas
/// comptées (0 partout). Les totaux sont la somme des fichiers comptés : `Diff::stats`
/// recalculerait tous les patches, y compris ceux des très gros commits (des secondes pour
/// des centaines de milliers de fichiers) et des fichiers trop gros pour être affichés.
pub fn commit_detail(path: &str, id: &str, line_stats: bool) -> Result<CommitDetail> {
    let repo = open(path)?;
    let commit = repo::resolve_commit(&repo, id)?;
    let key = (path.to_string(), commit.id(), line_stats);
    if let Some(detail) = cached_detail(&key) {
        return Ok(detail);
    }
    // Génération de ce dépôt : une sélection plus récente (flèche dans le graphe) abandonne
    // ce calcul au lieu de le laisser tourner pour rien.
    let generation = next_generation(path);
    let still_wanted = || current_generation(path) == generation;
    let diff = commit_diff(&repo, &commit, &DiffOptions::default())?;
    let files = changes_of(&diff, line_stats, &still_wanted)?;
    let additions = files.iter().map(|f| f.additions).sum();
    let deletions = files.iter().map(|f| f.deletions).sum();
    let summary = repo::summary_of(&commit);
    Ok(CommitDetail {
        id: summary.id,
        parents: summary.parents,
        author: summary.author,
        committer: summary.committer,
        summary: summary.summary,
        message: String::from_utf8_lossy(commit.message_bytes()).into_owned(),
        files,
        additions,
        deletions,
        signed: repo.extract_signature(&commit.id(), None).is_ok(),
    })
    .inspect(|detail| remember_detail(key, detail))
}

/// (dépôt, commit, comptes de lignes) : clé du cache des détails.
type DetailKey = (String, Oid, bool);
/// Derniers détails calculés (un commit ne change jamais) : revenir sur un commit ou
/// ouvrir le diff d'un de ses fichiers ne refait ni le diff des arbres ni les comptes.
static DETAILS: Mutex<Vec<(DetailKey, CommitDetail)>> = Mutex::new(Vec::new());
const DETAILS_MAX: usize = 32;
/// Génération des demandes de détail, par dépôt.
static GENERATIONS: Mutex<Option<HashMap<String, u64>>> = Mutex::new(None);

fn cached_detail(key: &DetailKey) -> Option<CommitDetail> {
    let mut cache = DETAILS.lock().ok()?;
    let index = cache.iter().position(|(k, _)| k == key)?;
    // Le plus récent en dernier (LRU).
    let entry = cache.remove(index);
    let detail = entry.1.clone();
    cache.push(entry);
    Some(detail)
}

fn remember_detail(key: DetailKey, detail: &CommitDetail) {
    if let Ok(mut cache) = DETAILS.lock() {
        cache.retain(|(k, _)| *k != key);
        if cache.len() >= DETAILS_MAX {
            cache.remove(0);
        }
        cache.push((key, detail.clone()));
    }
}

/// Fichiers déjà connus d'un commit (détail en cache, avec ou sans comptes).
fn cached_files(path: &str, commit: Oid) -> Option<Vec<FileChange>> {
    let cache = DETAILS.lock().ok()?;
    cache
        .iter()
        .rev()
        .find(|((p, id, _), _)| p == path && *id == commit)
        .map(|(_, detail)| detail.files.clone())
}

fn next_generation(path: &str) -> u64 {
    let Ok(mut map) = GENERATIONS.lock() else {
        return 0;
    };
    let counter = map
        .get_or_insert_with(HashMap::new)
        .entry(path.to_string())
        .or_insert(0);
    *counter += 1;
    *counter
}

fn current_generation(path: &str) -> u64 {
    GENERATIONS
        .lock()
        .ok()
        .and_then(|map| map.as_ref()?.get(path).copied())
        .unwrap_or(0)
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
    opts.pathspec(file)?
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
            // Fichiers du commit connus (détail affiché) : diff limité à ce fichier (et à son
            // ancien nom), au lieu de tout le commit et de la détection des renommages.
            let known = cached_files(path, commit.id())
                .and_then(|files| files.into_iter().find(|f| f.path == *file));
            let diff = match known {
                Some(change) => {
                    let mut paths = vec![change.path];
                    paths.extend(change.old_path);
                    commit_diff_of(&repo, &commit, view, &paths)?
                }
                None => commit_diff(&repo, &commit, view)?,
            };
            let index = diff
                .deltas()
                .position(|d| {
                    path_string(d.new_file().path()) == *file
                        || path_string(d.old_file().path()) == *file
                })
                .ok_or_else(|| err!(FileNotInCommit, file.as_str()))?;
            file_diff_of(&diff, index)
        }
        DiffTarget::Range {
            from,
            to,
            path: file,
            old_path,
        } => {
            let (from, to) = (
                repo::resolve_commit(&repo, from)?,
                repo::resolve_commit(&repo, to)?,
            );
            let mut paths = vec![file.clone()];
            paths.extend(old_path.clone());
            let diff = range_diff(&repo, &from, &to, view, &paths)?;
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

/// Lignes ajoutées, supprimées, fichier binaire.
type Counts = (usize, usize, bool);

/// Ce qui détermine le compte d'un fichier : les deux versions comparées. Côté index, les
/// deux blobs ; côté copie de travail, le blob de l'index et la taille et la date du fichier.
#[derive(Clone, PartialEq, Eq, Hash)]
enum CountKey {
    Staged(Oid, Oid),
    Unstaged(PathBuf, String, Oid, u64, u128),
}

/// Comptes déjà faits : un rafraîchissement ne recompte que les fichiers qui ont changé
/// (des milliers de fichiers modifiés : l'essentiel du temps du statut).
static COUNTS: Mutex<Option<HashMap<CountKey, Counts>>> = Mutex::new(None);
const COUNTS_CAPACITY: usize = 50_000;

/// Taille et date d'un fichier, et s'il peut être gardé en cache : un fichier modifié il y a
/// moins de 2 s peut changer encore sans que sa date bouge (systèmes de fichiers à la
/// seconde près), on le recompte alors à chaque fois.
fn file_stamp(root: &Path, path: &str) -> (u64, u128, bool) {
    std::fs::symlink_metadata(root.join(path)).map_or((0, 0, true), |meta| {
        let modified = meta.modified().ok();
        let settled = modified
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age >= std::time::Duration::from_secs(2));
        let nanos = modified
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos());
        (meta.len(), nanos, settled)
    })
}

/// Compte les lignes des fichiers `paths` (côté index ou copie de travail), sur plusieurs
/// fils quand ils sont nombreux (un dépôt ouvert par fil).
fn count_paths(dir: &Path, staged: bool, paths: Vec<String>) -> HashMap<String, Counts> {
    fn count(dir: &Path, staged: bool, paths: &[String]) -> HashMap<String, Counts> {
        let Ok(repo) = Repository::open(dir) else {
            return HashMap::new();
        };
        let mut opts = git2::DiffOptions::new();
        opts.disable_pathspec_match(true);
        for path in paths {
            // Seul un octet nul dans le chemin le refuserait : Git n'en connaît pas.
            let _ = opts.pathspec(path);
        }
        let diff = if staged {
            let tree = repo::head_commit(&repo)
                .ok()
                .flatten()
                .and_then(|c| c.tree().ok());
            repo.diff_tree_to_index(tree.as_ref(), None, Some(&mut opts))
        } else {
            repo.diff_index_to_workdir(None, Some(&mut opts))
        };
        diff.map(|d| line_counts(&d)).unwrap_or_default()
    }
    const PER_THREAD: usize = 128;
    let threads = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .clamp(1, 8)
        .min(paths.len().div_ceil(PER_THREAD));
    if threads <= 1 {
        return count(dir, staged, &paths);
    }
    let chunk = paths.len().div_ceil(threads);
    std::thread::scope(|scope| {
        let parts: Vec<_> = paths
            .chunks(chunk)
            .map(|part| scope.spawn(move || count(dir, staged, part)))
            .collect();
        parts
            .into_iter()
            .filter_map(|part| part.join().ok())
            .flatten()
            .collect()
    })
}

/// Comptes des fichiers `wanted` (chemin, clé) : depuis le cache, le reste calculé.
fn cached_counts(
    dir: &Path,
    staged: bool,
    wanted: Vec<(String, CountKey, bool)>,
) -> HashMap<String, Counts> {
    let mut out = HashMap::with_capacity(wanted.len());
    if wanted.is_empty() || wanted.len() > MAX_FILES_WITH_STATS {
        return out;
    }
    let mut missing: Vec<(String, CountKey, bool)> = Vec::new();
    if let Ok(cache) = COUNTS.lock() {
        for (path, key, settled) in wanted {
            match cache.as_ref().filter(|_| settled).and_then(|c| c.get(&key)) {
                Some(found) => {
                    out.insert(path, *found);
                }
                None => missing.push((path, key, settled)),
            }
        }
    } else {
        missing = wanted;
    }
    if missing.is_empty() {
        return out;
    }
    let counted = count_paths(
        dir,
        staged,
        missing.iter().map(|(p, _, _)| p.clone()).collect(),
    );
    let mut cache = COUNTS.lock().ok();
    if let Some(cache) = cache.as_mut() {
        let cache = cache.get_or_insert_with(HashMap::new);
        if cache.len() + missing.len() > COUNTS_CAPACITY {
            cache.clear();
        }
    }
    for (path, key, settled) in missing {
        // Fichier non compté (trop gros, sans patch) : (0, 0) comme avant, gardé aussi.
        let found = counted.get(&path).copied().unwrap_or_default();
        if settled {
            if let Some(cache) = cache.as_mut().and_then(|c| c.as_mut()) {
                cache.insert(key, found);
            }
        }
        out.insert(path, found);
    }
    out
}

/// Entrée de l'état, détachée du dépôt (elle peut venir d'un autre fil).
struct RawEntry {
    path: String,
    status: Status,
    /// HEAD → index : chemins ancien et nouveau, blobs ancien et nouveau.
    staged: Option<(Option<String>, Option<String>, Oid, Oid)>,
    /// Index → copie de travail : chemin et blob de l'index.
    unstaged: Option<(String, Oid)>,
}

fn raw_entries(statuses: &git2::Statuses<'_>) -> Vec<RawEntry> {
    statuses
        .iter()
        .map(|entry| RawEntry {
            path: String::from_utf8_lossy(entry.path_bytes()).into_owned(),
            status: entry.status(),
            staged: entry.head_to_index().map(|d| {
                (
                    d.old_file().path().map(|p| path_string(Some(p))),
                    d.new_file().path().map(|p| path_string(Some(p))),
                    d.old_file().id(),
                    d.new_file().id(),
                )
            }),
            unstaged: entry.index_to_workdir().map(|d| {
                (
                    path_string(d.new_file().path().or(d.old_file().path())),
                    d.old_file().id(),
                )
            }),
        })
        .collect()
}

/// Au-delà de ce nombre de fichiers suivis, l'état est calculé en parallèle, par groupes de
/// dossiers de premier niveau (chaque fil ne parcourt que les siens).
const PARALLEL_FROM: usize = 20_000;
/// Fichiers non suivis listés un à un au plus (au-delà, leurs dossiers restent d'un bloc,
/// comme `git status` : un `node_modules/` non ignoré en compte des centaines de milliers).
const UNTRACKED_FILES: usize = 3_000;

fn status_options(untracked_recurse: bool) -> StatusOptions {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(untracked_recurse)
        .renames_head_to_index(true)
        .exclude_submodules(false);
    opts
}

/// État de tout le dépôt (dossiers non suivis non dépliés), en parallèle sur les gros dépôts.
fn collect_entries(repo: &Repository, dir: &Path, parallel_from: usize) -> Result<Vec<RawEntry>> {
    let index = repo.index()?;
    let threads = std::thread::available_parallelism()
        .map_or(1, |n| n.get())
        .clamp(1, 8);
    if index.len() < parallel_from || threads < 2 || repo.workdir().is_none() {
        let mut opts = status_options(false);
        return Ok(raw_entries(&repo.statuses(Some(&mut opts))?));
    }
    // Noms de premier niveau : ceux de l'index (fichiers suivis, même supprimés) et ceux du
    // dossier (non suivis), pesés par leur nombre de fichiers suivis.
    let mut weights: HashMap<String, usize> = HashMap::new();
    for entry in index.iter() {
        let path = String::from_utf8_lossy(&entry.path).into_owned();
        let top = path.split('/').next().unwrap_or_default().to_string();
        *weights.entry(top).or_default() += 1;
    }
    if let Ok(read) = std::fs::read_dir(dir) {
        for item in read.flatten() {
            let name = item.file_name().to_string_lossy().into_owned();
            if name != ".git" {
                weights.entry(name).or_insert(1);
            }
        }
    }
    drop(index);
    // Répartition gloutonne : le plus lourd d'abord, dans le groupe le moins chargé.
    let mut names: Vec<(String, usize)> = weights.into_iter().collect();
    names.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let mut groups: Vec<(usize, Vec<String>)> = vec![(0, Vec::new()); threads];
    for (name, weight) in names {
        if let Some(group) = groups.iter_mut().min_by_key(|g| g.0) {
            group.0 += weight;
            group.1.push(name);
        }
    }
    let dir = dir.to_path_buf();
    let parts: Vec<Result<Vec<RawEntry>>> = std::thread::scope(|scope| {
        let handles: Vec<_> = groups
            .into_iter()
            .filter(|g| !g.1.is_empty())
            .map(|(_, names)| {
                let dir = dir.clone();
                scope.spawn(move || -> Result<Vec<RawEntry>> {
                    let repo = Repository::open(&dir)?;
                    let mut opts = status_options(false);
                    // Chemins littéraux : libgit2 ne descend que dans ces dossiers.
                    opts.disable_pathspec_match(true);
                    for name in &names {
                        opts.pathspec(name)?;
                    }
                    let statuses = repo.statuses(Some(&mut opts))?;
                    Ok(raw_entries(&statuses))
                })
            })
            .collect();
        handles
            .into_iter()
            .map(|h| h.join().unwrap_or_else(|_| Err(err!(Task))))
            .collect()
    });
    let mut out = Vec::new();
    for part in parts {
        out.extend(part?);
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// Fichiers sous `dir`, comptés jusqu'à `limit` (au-delà : `None`). Un dépôt imbriqué (un
/// `.git` dedans) n'est jamais déplié : Git le montre aussi d'un bloc.
fn count_files(dir: &Path, limit: usize) -> Option<usize> {
    let mut count = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let read = std::fs::read_dir(&current).ok()?;
        for item in read.flatten() {
            let Ok(kind) = item.file_type() else {
                continue;
            };
            if kind.is_dir() {
                if item.file_name() == ".git" {
                    return None;
                }
                stack.push(item.path());
            } else {
                count += 1;
                if count > limit {
                    return None;
                }
            }
        }
    }
    Some(count)
}

/// Déplie les dossiers non suivis tant que le total reste sous `UNTRACKED_FILES` : les
/// autres restent d'un bloc (entrée `directory`).
fn expand_untracked(
    repo: &Repository,
    dir: &Path,
    entries: Vec<RawEntry>,
    budget: usize,
) -> Result<(Vec<RawEntry>, Vec<String>)> {
    let untracked_dirs: Vec<String> = entries
        .iter()
        .filter(|e| e.status == Status::WT_NEW && e.path.ends_with('/'))
        .map(|e| e.path.clone())
        .collect();
    if untracked_dirs.is_empty() {
        return Ok((entries, Vec::new()));
    }
    let mut left = budget.saturating_sub(
        entries
            .iter()
            .filter(|e| e.status == Status::WT_NEW && !e.path.ends_with('/'))
            .count(),
    );
    let mut expand = Vec::new();
    let mut collapsed = Vec::new();
    for path in untracked_dirs {
        match count_files(&dir.join(path.trim_end_matches('/')), left) {
            Some(n) => {
                left -= n;
                expand.push(path);
            }
            None => collapsed.push(path.trim_end_matches('/').to_string()),
        }
    }
    let mut out: Vec<RawEntry> = entries
        .into_iter()
        .filter(|e| !(e.status == Status::WT_NEW && e.path.ends_with('/')))
        .collect();
    if !expand.is_empty() {
        let mut opts = StatusOptions::new();
        opts.include_untracked(true)
            .recurse_untracked_dirs(true)
            .show(git2::StatusShow::Workdir)
            .exclude_submodules(true)
            .disable_pathspec_match(true);
        for path in &expand {
            opts.pathspec(path.trim_end_matches('/'))?;
        }
        let statuses = repo.statuses(Some(&mut opts))?;
        out.extend(
            raw_entries(&statuses)
                .into_iter()
                .filter(|e| e.status == Status::WT_NEW && !e.path.ends_with('/')),
        );
        out.sort_by(|a, b| a.path.cmp(&b.path));
    }
    Ok((out, collapsed))
}

/// État de la copie de travail ; sans `line_stats`, les lignes ajoutées et supprimées par
/// fichier ne sont pas comptées (0).
pub fn status(path: &str, line_stats: bool) -> Result<WorkingStatus> {
    status_with(path, PARALLEL_FROM, UNTRACKED_FILES, line_stats)
}

/// `status`, avec ses seuils (les tests les abaissent).
pub fn status_with(
    path: &str,
    parallel_from: usize,
    untracked: usize,
    line_stats: bool,
) -> Result<WorkingStatus> {
    let repo = open(path)?;
    let workdir = repo.workdir().map(Path::to_path_buf).unwrap_or_default();
    let started = std::time::Instant::now();
    let entries = collect_entries(&repo, &workdir, parallel_from)?;
    // Statut lent : index sans doute périmé (dates des fichiers), rafraîchi à côté.
    crate::index_refresh::after_status(&workdir, started.elapsed());
    let (entries, collapsed) = expand_untracked(&repo, &workdir, entries, untracked)?;

    // Fichiers à compter, avec ce qui détermine leur compte.
    let (mut staged_wanted, mut unstaged_wanted) = (Vec::new(), Vec::new());
    for entry in entries.iter().filter(|_| line_stats) {
        let s = entry.status;
        if s.is_conflicted() {
            continue;
        }
        if let Some((old_path, new_path, old_id, new_id)) = &entry.staged {
            let new_path = new_path.clone().or(old_path.clone()).unwrap_or_default();
            staged_wanted.push((new_path, CountKey::Staged(*old_id, *new_id), true));
        }
        if s.intersects(Status::WT_MODIFIED | Status::WT_DELETED | Status::WT_TYPECHANGE) {
            if let Some((path, old_id)) = &entry.unstaged {
                let (size, modified, settled) = file_stamp(&workdir, path);
                let key =
                    CountKey::Unstaged(workdir.clone(), path.clone(), *old_id, size, modified);
                unstaged_wanted.push((path.clone(), key, settled));
            }
        }
    }
    let dir = repo.workdir().unwrap_or(repo.path()).to_path_buf();
    let staged_counts = cached_counts(&dir, true, staged_wanted);
    let unstaged_counts = cached_counts(&dir, false, unstaged_wanted);

    let mut out = WorkingStatus::default();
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
            directory: false,
        }
    };
    let none = HashMap::new();
    for entry in &entries {
        let s = entry.status;
        let path = &entry.path;
        if s.is_conflicted() {
            out.conflicted
                .push(make(ChangeStatus::Conflicted, None, &none, path));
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
                let (old, new) = entry
                    .staged
                    .as_ref()
                    .map(|(old, new, _, _)| (old.clone(), new.clone()))
                    .unwrap_or_default();
                (
                    ChangeStatus::Renamed,
                    old,
                    new.unwrap_or_else(|| path.clone()),
                )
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
                .push(make(status, None, &unstaged_counts, path));
        }
    }
    for path in collapsed {
        let mut change = make(ChangeStatus::Untracked, None, &none, &path);
        change.directory = true;
        out.unstaged.push(change);
    }
    out.unstaged.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}
