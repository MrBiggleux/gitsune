//! Fichiers d'exclusion : `.gitignore` à la racine (partagé) et `.git/info/exclude` (local).
//! Lecture, écriture (sans commit), ajout de règles sans doublon, et aperçu de ce qu'un jeu
//! de règles ignorerait dans le dépôt, évalué à part des règles déjà en place.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use git2::{Repository, StatusOptions};
use ignore::gitignore::{Gitignore, GitignoreBuilder};

use crate::error::Result;
use crate::repo::{open, workdir};
use crate::types::{IgnoreEntry, IgnorePreview, IgnoreTarget};

/// Nombre maximal d'éléments renvoyés par l'aperçu.
const MAX_ENTRIES: usize = 2000;

fn target_path(repo: &Repository, target: IgnoreTarget) -> Result<PathBuf> {
    Ok(match target {
        IgnoreTarget::Gitignore => workdir(repo)?.join(".gitignore"),
        IgnoreTarget::Exclude => repo.path().join("info").join("exclude"),
    })
}

/// Contenu du fichier (vide s'il n'existe pas).
pub fn read_ignore(path: &str, target: IgnoreTarget) -> Result<String> {
    let repo = open(path)?;
    let file = target_path(&repo, target)?;
    Ok(crate::repo::read_no_follow(&file))
}

/// Remplace le contenu du fichier (créé au besoin). Aucun commit n'est fait.
pub fn write_ignore(path: &str, target: IgnoreTarget, content: &str) -> Result<()> {
    let repo = open(path)?;
    let file = target_path(&repo, target)?;
    crate::repo::write_no_follow(&file, content.as_bytes(), false)
}

/// Ajoute des règles en fin de fichier (séparées par une ligne vide), sans répéter une
/// règle déjà présente. Renvoie le nombre de règles ajoutées.
pub fn append_ignore(path: &str, target: IgnoreTarget, rules: &[String]) -> Result<usize> {
    let repo = open(path)?;
    let file = target_path(&repo, target)?;
    let current = crate::repo::read_no_follow(&file);
    let mut known: HashSet<String> = current.lines().map(|l| l.trim().to_string()).collect();
    let fresh: Vec<&str> = rules
        .iter()
        .map(|r| r.trim())
        .filter(|r| !r.is_empty() && known.insert(r.to_string()))
        .collect();
    if fresh.is_empty() {
        return Ok(0);
    }
    let mut text = current.clone();
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    if !text.trim().is_empty() && !text.ends_with("\n\n") {
        text.push('\n');
    }
    for rule in &fresh {
        text.push_str(rule);
        text.push('\n');
    }
    crate::repo::write_no_follow(&file, text.as_bytes(), false)?;
    Ok(fresh.len())
}

/// Retire des fichiers de l'index (`git rm --cached`) sans toucher à la copie de travail.
/// Un dossier (`dossier/`) retire tout ce qu'il contient.
pub fn untrack(path: &str, files: &[String]) -> Result<()> {
    let repo = open(path)?;
    let mut index = repo.index()?;
    let specs: Vec<String> = files
        .iter()
        .map(|f| {
            let f = f.trim_start_matches('/');
            match f.strip_suffix('/') {
                Some(dir) => format!("{dir}/*"),
                None => f.to_string(),
            }
        })
        .collect();
    index.remove_all(specs.iter(), None)?;
    index.write()?;
    Ok(())
}

fn matcher(root: &Path, rules: &str) -> Gitignore {
    let mut builder = GitignoreBuilder::new(root);
    for line in rules.lines() {
        // Une règle invalide est simplement sans effet (comme pour Git).
        let _ = builder.add_line(None, line);
    }
    builder.build().unwrap_or_else(|_| Gitignore::empty())
}

/// Aperçu : éléments du dépôt (suivis, non suivis et déjà ignorés) que `rules` ignorerait.
/// Un dossier entièrement ignoré n'apparaît qu'une fois, avec son nombre de fichiers.
/// Candidats de l'aperçu, par dépôt : (date et taille de l'index, moment du calcul, liste).
type Candidates = Arc<Vec<(String, bool)>>;
type CandidatesCache = HashMap<String, (IndexStamp, Instant, Candidates)>;
static CANDIDATES: Mutex<Option<CandidatesCache>> = Mutex::new(None);
/// Durée de vie des candidats : les fichiers non suivis créés entre-temps apparaissent vite.
const CANDIDATES_TTL: Duration = Duration::from_secs(15);

/// Date de modification et taille de l'index : il change à chaque `git add`, commit, checkout.
type IndexStamp = Option<(SystemTime, u64)>;

fn index_stamp(repo: &Repository) -> IndexStamp {
    let meta = std::fs::metadata(repo.path().join("index")).ok()?;
    Some((meta.modified().ok()?, meta.len()))
}

/// Candidats : fichiers suivis (index), non suivis, et dossiers déjà ignorés (un seul
/// élément chacun : on ne descend pas dedans). Un statut complet descend tous les dossiers
/// non suivis (des secondes sur 100 000 fichiers) : gardé quelques secondes par dépôt, l'aperçu
/// recalculé à chaque pause de frappe ne refait que la correspondance avec les règles.
fn candidates_of(path: &str, repo: &Repository) -> Result<Candidates> {
    let stamp = index_stamp(repo);
    if let Some(found) = CANDIDATES.lock().ok().and_then(|cache| {
        let (seen, at, list) = cache.as_ref()?.get(path)?;
        (*seen == stamp && at.elapsed() < CANDIDATES_TTL).then(|| list.clone())
    }) {
        return Ok(found);
    }
    let mut candidates: Vec<(String, bool)> = Vec::new();
    let index = repo.index()?;
    for entry in index.iter() {
        candidates.push((String::from_utf8_lossy(&entry.path).into_owned(), true));
    }
    let mut options = StatusOptions::new();
    options
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(true)
        .recurse_ignored_dirs(false)
        .exclude_submodules(true);
    for status in repo.statuses(Some(&mut options))?.iter() {
        let flags = status.status();
        if flags.is_wt_new() || flags.is_ignored() {
            if let Ok(p) = status.path() {
                candidates.push((p.to_string(), false));
            }
        }
    }
    let candidates = Arc::new(candidates);
    if let Ok(mut cache) = CANDIDATES.lock() {
        let cache = cache.get_or_insert_with(HashMap::new);
        // Peu de dépôts à la fois : on oublie les anciens.
        cache.retain(|_, (_, at, _)| at.elapsed() < CANDIDATES_TTL);
        cache.insert(
            path.to_string(),
            (stamp, Instant::now(), candidates.clone()),
        );
    }
    Ok(candidates)
}

pub fn ignore_preview(path: &str, rules: &str) -> Result<IgnorePreview> {
    let repo = open(path)?;
    let root = workdir(&repo)?;
    let ignore = matcher(&root, rules);
    if ignore.is_empty() {
        return Ok(IgnorePreview::default());
    }

    let candidates = candidates_of(path, &repo)?;

    // Dossier ignoré le plus haut placé, sinon le fichier lui-même.
    let mut dirs: BTreeMap<String, IgnoreEntry> = BTreeMap::new();
    let mut files: BTreeMap<String, IgnoreEntry> = BTreeMap::new();
    for (path, tracked) in candidates.iter().map(|(p, t)| (p.as_str(), *t)) {
        let is_dir = path.ends_with('/');
        let trimmed = path.trim_end_matches('/');
        let parts: Vec<&str> = trimmed.split('/').collect();
        let mut hit: Option<String> = None;
        for depth in 1..=parts.len() {
            let prefix = parts[..depth].join("/");
            let as_dir = depth < parts.len() || is_dir;
            if ignore.matched(Path::new(&prefix), as_dir).is_ignore() {
                hit = Some(if as_dir { format!("{prefix}/") } else { prefix });
                break;
            }
        }
        let Some(hit) = hit else { continue };
        if hit.ends_with('/') {
            let entry = dirs.entry(hit.clone()).or_insert_with(|| IgnoreEntry {
                path: hit,
                is_dir: true,
                tracked: false,
                files: 0,
            });
            entry.files += 1;
            entry.tracked |= tracked;
        } else {
            let entry = files.entry(hit.clone()).or_insert_with(|| IgnoreEntry {
                path: hit,
                is_dir: false,
                tracked: false,
                files: 1,
            });
            entry.tracked |= tracked;
        }
    }

    let total = dirs.len() + files.len();
    let tracked = dirs
        .values()
        .chain(files.values())
        .filter(|e| e.tracked)
        .count();
    let entries: Vec<IgnoreEntry> = dirs
        .into_values()
        .chain(files.into_values())
        .take(MAX_ENTRIES)
        .collect();
    Ok(IgnorePreview {
        truncated: entries.len() < total,
        entries,
        total,
        tracked,
    })
}
