//! Ordre de l'historique (graphe des commits), gardé en mémoire entre deux appels.
//!
//! Trier l'historique dans l'ordre topologique oblige libgit2 à lire tous les commits
//! accessibles (des centaines de millisecondes pour 50 000 commits) ; le graphe le demande
//! pourtant à chaque page et à chaque rechargement. Tant que les références, HEAD et les
//! remises n'ont pas bougé, l'ordre est le même : on le garde, et une page ne lit plus que
//! ses propres commits.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use std::hash::{Hash, Hasher};
use std::sync::{Arc, Mutex};

use git2::{Oid, Repository, Sort};

use crate::error::Result;

/// Dépôts dont l'ordre est gardé (les plus récemment lus).
const CAPACITY: usize = 6;

struct Entry {
    dir: std::path::PathBuf,
    key: u64,
    ids: Arc<Vec<Oid>>,
}

static CACHE: Mutex<Vec<Entry>> = Mutex::new(Vec::new());

/// Empreinte de ce qui détermine l'historique : toutes les références parcourues, HEAD,
/// les remises, la branche choisie et le fichier `shallow` (clone partiel approfondi).
fn fingerprint(repo: &Repository, tip: Option<Oid>, stashes: &HashSet<Oid>) -> Result<u64> {
    let mut hasher = DefaultHasher::new();
    tip.map(|t| t.as_bytes().to_vec()).hash(&mut hasher);
    if tip.is_none() {
        let mut refs: Vec<(String, Option<Oid>)> = Vec::new();
        for reference in repo.references()?.flatten() {
            let Ok(name) = reference.name() else {
                continue;
            };
            if name.starts_with("refs/heads/")
                || name.starts_with("refs/remotes/")
                || name.starts_with("refs/tags/")
            {
                refs.push((name.to_string(), reference.target()));
            }
        }
        refs.sort();
        for (name, target) in &refs {
            name.hash(&mut hasher);
            target.map(|t| t.as_bytes().to_vec()).hash(&mut hasher);
        }
        repo.head()
            .ok()
            .and_then(|h| h.target())
            .map(|t| t.as_bytes().to_vec())
            .hash(&mut hasher);
    }
    let mut stashes: Vec<&Oid> = stashes.iter().collect();
    stashes.sort();
    for id in stashes {
        id.as_bytes().hash(&mut hasher);
    }
    if let Ok(meta) = std::fs::metadata(repo.path().join("shallow")) {
        meta.len().hash(&mut hasher);
        meta.modified().ok().hash(&mut hasher);
    }
    Ok(hasher.finish())
}

/// Identifiants de l'historique, du plus récent au plus ancien, dans l'ordre topologique :
/// d'une branche (`tip`) ou de toutes les références et de HEAD, avec les remises (sans
/// leurs commits internes : index, fichiers non suivis).
pub fn ordered_ids(
    repo: &Repository,
    tip: Option<Oid>,
    stashes: &HashSet<Oid>,
) -> Result<Arc<Vec<Oid>>> {
    let key = fingerprint(repo, tip, stashes)?;
    let dir = repo.path().to_path_buf();
    if let Ok(cache) = CACHE.lock() {
        if let Some(entry) = cache.iter().find(|e| e.dir == dir && e.key == key) {
            return Ok(entry.ids.clone());
        }
    }

    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    match tip {
        Some(tip) => walk.push(tip)?,
        None => {
            walk.push_glob("refs/heads")?;
            walk.push_glob("refs/remotes")?;
            walk.push_glob("refs/tags")?;
            if repo.head().is_ok() {
                walk.push_head()?;
            }
        }
    }
    for id in stashes {
        walk.push(*id)?;
    }
    let mut internal = HashSet::new();
    for id in stashes {
        if let Ok(commit) = repo.find_commit(*id) {
            internal.extend(commit.parent_ids().skip(1));
        }
    }
    let mut ids = Vec::new();
    for id in walk {
        let id = id?;
        if !internal.contains(&id) {
            ids.push(id);
        }
    }
    let ids = Arc::new(ids);

    if let Ok(mut cache) = CACHE.lock() {
        cache.retain(|e| e.dir != dir);
        if cache.len() >= CAPACITY {
            cache.remove(0);
        }
        cache.push(Entry {
            dir,
            key,
            ids: ids.clone(),
        });
    }
    Ok(ids)
}

/// Écarts déjà calculés (dépôt, commit, référence) → (en avance, en retard).
type GapKey = (std::path::PathBuf, Oid, Oid);
static GAPS: Mutex<Option<std::collections::HashMap<GapKey, (usize, usize)>>> = Mutex::new(None);
/// Au-delà, le cache des écarts repart de zéro (quelques centaines de branches suivies).
const GAPS_CAPACITY: usize = 4096;

/// Commits de `local` absents de `upstream` et inversement, gardés en mémoire : un écart ne
/// dépend que des deux commits, et le recalculer parcourt l'historique jusqu'à leur ancêtre
/// commun (coûteux pour une vieille branche, à chaque rechargement des références).
pub fn ahead_behind(repo: &Repository, local: Oid, upstream: Oid) -> (usize, usize) {
    if local == upstream {
        return (0, 0);
    }
    let key = (repo.path().to_path_buf(), local, upstream);
    if let Ok(gaps) = GAPS.lock() {
        if let Some(found) = gaps.as_ref().and_then(|g| g.get(&key)) {
            return *found;
        }
    }
    let Ok(gap) = repo.graph_ahead_behind(local, upstream) else {
        return (0, 0);
    };
    if let Ok(mut gaps) = GAPS.lock() {
        let map = gaps.get_or_insert_with(Default::default);
        if map.len() >= GAPS_CAPACITY {
            map.clear();
        }
        map.insert(key, gap);
    }
    gap
}

/// Écarts de plusieurs paires (commit, référence), dans l'ordre : depuis le cache, sinon
/// calculés sur plusieurs fils (statistiques par branche : une paire par branche).
pub fn ahead_behind_many(repo: &Repository, pairs: &[(Oid, Oid)]) -> Vec<(usize, usize)> {
    let dir = repo.path().to_path_buf();
    let known = |local: Oid, upstream: Oid| -> Option<(usize, usize)> {
        if local == upstream {
            return Some((0, 0));
        }
        let gaps = GAPS.lock().ok()?;
        gaps.as_ref()?.get(&(dir.clone(), local, upstream)).copied()
    };
    let missing: Vec<(Oid, Oid)> = pairs
        .iter()
        .filter(|(l, u)| known(*l, *u).is_none())
        .copied()
        .collect();
    if missing.len() > 1 {
        let threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .clamp(1, 8)
            .min(missing.len());
        let chunk = missing.len().div_ceil(threads);
        std::thread::scope(|scope| {
            for part in missing.chunks(chunk) {
                let dir = dir.clone();
                scope.spawn(move || {
                    if let Ok(repo) = Repository::open(&dir) {
                        for (local, upstream) in part {
                            ahead_behind(&repo, *local, *upstream);
                        }
                    }
                });
            }
        });
    }
    pairs
        .iter()
        .map(|(local, upstream)| {
            known(*local, *upstream).unwrap_or_else(|| ahead_behind(repo, *local, *upstream))
        })
        .collect()
}
