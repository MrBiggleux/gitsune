//! Ordre de l'historique (graphe des commits), gardé entre deux appels.
//!
//! Trier l'historique dans l'ordre topologique oblige libgit2 à lire tous les commits
//! accessibles (des centaines de millisecondes pour 50 000 commits) ; le graphe le demande
//! pourtant à chaque page et à chaque rechargement. On garde donc l'ordre :
//!
//! - en mémoire, tant que les références, HEAD et les remises n'ont pas bougé ;
//! - mis à jour par morceaux quand elles ont seulement avancé (commit, fetch, pull, nouvelle
//!   branche, remise) : seuls les nouveaux commits sont lus, puis insérés au bon endroit ;
//! - sur disque (`.git/gitsune/history-order`), pour que la première ouverture après un
//!   redémarrage profite des deux points précédents.
//!
//! Au moindre doute (branche reculée ou réécrite, commits devenus inaccessibles, clone
//! partiel approfondi), on relit tout l'historique.

use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use git2::{Oid, Repository, Sort};

use crate::error::Result;

/// Ordres gardés : par dépôt, portée (tout l'historique ou une branche) et branches masquées.
const CAPACITY: usize = 8;
/// Au-delà, l'ordre n'est pas écrit sur disque (fichier de plus de 40 Mo).
const DISK_MAX_COMMITS: usize = 2_000_000;
/// Version du format du fichier `history-order` (2 : motifs des branches masquées).
const DISK_VERSION: u32 = 2;

/// Ce qui détermine l'historique affiché : les références parcourues (cible brute) et HEAD,
/// ou le sommet d'une branche ; les remises ; le fichier `shallow`.
#[derive(Clone, PartialEq, Eq, Debug)]
struct Snapshot {
    /// Branche seule : son sommet (les références n'entrent alors pas en compte).
    tip: Option<Oid>,
    /// Références (`refs/heads`, `refs/remotes`, `refs/tags`) et `HEAD`, triées par nom.
    refs: Vec<(String, Oid)>,
    /// Remises, triées.
    stashes: Vec<Oid>,
    /// Taille et date du fichier `shallow` (clone partiel).
    shallow: Option<(u64, u128)>,
    /// Motifs des branches masquées (paramètres du dépôt) : leurs références sont absentes
    /// de `refs`, et l'ordre gardé n'est réutilisé qu'avec les mêmes motifs.
    hidden: Vec<String>,
}

struct Entry {
    dir: PathBuf,
    snapshot: Snapshot,
    ids: Arc<Vec<Oid>>,
}

static CACHE: Mutex<Vec<Entry>> = Mutex::new(Vec::new());

/// D'où vient l'ordre renvoyé (tests et mesures).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Source {
    Memory,
    Disk,
    Incremental,
    Full,
}

fn snapshot(
    repo: &Repository,
    tip: Option<Oid>,
    stashes: &HashSet<Oid>,
    hidden: &[String],
) -> Result<Snapshot> {
    let mut refs: Vec<(String, Oid)> = Vec::new();
    // Branche seule : les motifs ne s'appliquent pas (on l'a choisie).
    let hidden: Vec<String> = if tip.is_none() {
        hidden
            .iter()
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect()
    } else {
        Vec::new()
    };
    if tip.is_none() {
        for reference in repo.references()?.flatten() {
            let Ok(name) = reference.name() else {
                continue;
            };
            if (name.starts_with("refs/heads/")
                || name.starts_with("refs/remotes/")
                || name.starts_with("refs/tags/"))
                && !crate::repo_settings::ref_matches(name, &hidden)
            {
                if let Some(target) = reference.target() {
                    refs.push((name.to_string(), target));
                }
            }
        }
        if let Some(head) = repo.head().ok().and_then(|h| h.target()) {
            refs.push(("HEAD".to_string(), head));
        }
        refs.sort();
    }
    let mut stashes: Vec<Oid> = stashes.iter().copied().collect();
    stashes.sort();
    let shallow = std::fs::metadata(repo.path().join("shallow"))
        .ok()
        .map(|meta| {
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_nanos());
            (meta.len(), modified)
        });
    Ok(Snapshot {
        tip,
        refs,
        stashes,
        shallow,
        hidden,
    })
}

/// Commits internes des remises (index, fichiers non suivis) : jamais affichés.
fn stash_internals(repo: &Repository, stashes: &[Oid]) -> HashSet<Oid> {
    let mut internal = HashSet::new();
    for id in stashes {
        if let Ok(commit) = repo.find_commit(*id) {
            internal.extend(commit.parent_ids().skip(1));
        }
    }
    internal
}

/// Parcours complet, du plus récent au plus ancien, dans l'ordre topologique.
fn full_walk(repo: &Repository, snapshot: &Snapshot) -> Result<Vec<Oid>> {
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    match snapshot.tip {
        Some(tip) => walk.push(tip)?,
        // Sommets retenus un par un (tags annotés : le commit étiqueté). Une référence vers
        // un objet absent de la copie (dépôt abîmé, clone partiel, `alternates` introuvable,
        // fetch interrompu) est ignorée : avec `push_glob`, elle empêchait d'ouvrir le dépôt
        // (« object not found - no match for id »).
        None => {
            for (name, target) in &snapshot.refs {
                match peel(repo, *target) {
                    Some(id) => walk.push(id)?,
                    None if repo.find_object(*target, None).is_err() => {
                        log::warn!("référence {name} ignorée : objet {target} absent de la copie");
                    }
                    // Tag d'arbre ou de fichier : ignoré aussi par Git.
                    None => {}
                }
            }
        }
    }
    for id in &snapshot.stashes {
        if repo.find_commit(*id).is_ok() {
            walk.push(*id)?;
        }
    }
    let internal = stash_internals(repo, &snapshot.stashes);
    let mut ids = Vec::new();
    for id in walk {
        match id {
            Ok(id) if !internal.contains(&id) => ids.push(id),
            Ok(_) => {}
            // Parent absent (historique incomplet) : l'historique s'arrête là plutôt que de
            // rendre le dépôt impossible à ouvrir.
            Err(e) => {
                log::warn!("historique incomplet : {}", e.message());
                break;
            }
        }
    }
    Ok(ids)
}

/// Commit désigné par une cible de référence (tag annoté : le commit étiqueté) ; `None` pour
/// un tag d'arbre ou de fichier, que le parcours ignore aussi.
fn peel(repo: &Repository, target: Oid) -> Option<Oid> {
    let object = repo.find_object(target, None).ok()?;
    object.peel_to_commit().ok().map(|c| c.id())
}

fn time_of(repo: &Repository, id: Oid) -> i64 {
    repo.find_commit(id).map_or(0, |c| c.time().seconds())
}

/// Met à jour un ordre connu sans relire tout l'historique : les commits devenus accessibles
/// (commit, fetch, nouvelle branche, remise) sont ajoutés, ceux qui ne le sont plus (branche
/// supprimée, réécrite, remise abandonnée) retirés. `None` : relire tout l'historique.
fn incremental(repo: &Repository, old: &Snapshot, ids: &[Oid], new: &Snapshot) -> Option<Vec<Oid>> {
    if old.shallow != new.shallow || old.tip.is_some() != new.tip.is_some() {
        return None;
    }
    // Nouveaux motifs de branches masquées : chercher les commits devenus inaccessibles
    // coûterait autant qu'un parcours complet (souvent plus, avec des centaines de branches).
    if new.hidden.iter().any(|p| !old.hidden.contains(p)) {
        return None;
    }
    let refs = |snapshot: &Snapshot| -> HashMap<String, Oid> {
        match snapshot.tip {
            Some(tip) => HashMap::from([(String::new(), tip)]),
            None => snapshot.refs.iter().cloned().collect(),
        }
    };
    let (old_refs, new_refs) = (refs(old), refs(new));
    let new_targets: HashSet<Oid> = new_refs.values().copied().collect();
    // Sommets qui ont bougé ou apparu (à parcourir) ; anciens sommets disparus ou déplacés
    // (leurs commits ne sont peut-être plus accessibles).
    let mut pushes: Vec<Oid> = Vec::new();
    let mut left: Vec<Oid> = Vec::new();
    for (name, old_target) in &old_refs {
        match new_refs.get(name) {
            Some(target) if target == old_target => {}
            Some(target) => {
                pushes.extend(peel(repo, *target));
                left.push(*old_target);
            }
            None => left.push(*old_target),
        }
    }
    for (name, target) in &new_refs {
        if !old_refs.contains_key(name) {
            pushes.extend(peel(repo, *target));
        }
    }
    let old_stashes: HashSet<Oid> = old.stashes.iter().copied().collect();
    let new_stashes: HashSet<Oid> = new.stashes.iter().copied().collect();
    let added: HashSet<Oid> = new_stashes.difference(&old_stashes).copied().collect();
    pushes.extend(&added);
    let mut doubt: HashSet<Oid> = old_stashes.difference(&new_stashes).copied().collect();
    doubt.extend(
        left.iter()
            .filter(|t| !new_targets.contains(t))
            .filter_map(|t| peel(repo, *t)),
    );
    if pushes.is_empty() && doubt.is_empty() {
        return Some(ids.to_vec());
    }

    // Nouveaux commits : les ancêtres de ce qui a bougé, jusqu'aux commits déjà connus. (Le
    // parcours de libgit2 avec `hide` relit une grande partie de l'historique : on remonte
    // ici les seuls nouveaux commits.) Les commits connus atteints restent accessibles.
    let known: HashSet<Oid> = ids.iter().copied().collect();
    let mut fresh: HashMap<Oid, (i64, Vec<Oid>)> = HashMap::new();
    let mut alive: HashSet<Oid> = HashSet::new();
    let mut stack: Vec<Oid> = pushes;
    while let Some(id) = stack.pop() {
        if known.contains(&id) {
            alive.insert(id);
            continue;
        }
        if fresh.contains_key(&id) {
            continue;
        }
        // Clone partiel : parent absent, la limite de l'historique.
        let Ok(commit) = repo.find_commit(id) else {
            continue;
        };
        // Remise : seul son premier parent compte (les autres sont internes).
        let parents: Vec<Oid> = if added.contains(&id) {
            commit.parent_ids().take(1).collect()
        } else {
            commit.parent_ids().collect()
        };
        stack.extend(&parents);
        fresh.insert(id, (commit.time().seconds(), parents));
    }

    let gone = if doubt.iter().all(|id| alive.contains(id)) {
        HashSet::new()
    } else {
        alive.extend(new_refs.values().filter_map(|t| peel(repo, *t)));
        alive.extend(&new_stashes);
        unreachable(repo, ids, &known, alive, doubt)?
    };
    let old_ids = ids.iter().copied().filter(|id| !gone.contains(id));
    Some(interleave(repo, old_ids, topological(fresh), ids.len()))
}

/// Commits de l'ancien ordre qui ne sont plus accessibles. Seuls les ancêtres des sommets
/// disparus (`doubt`) peuvent l'être. On descend l'ordre (enfants avant parents) : un commit
/// reste accessible s'il est pointé (`alive`) ou si l'un de ses enfants l'est ; on s'arrête
/// dès qu'aucun commit n'est plus en doute.
fn unreachable(
    repo: &Repository,
    ids: &[Oid],
    known: &HashSet<Oid>,
    mut alive: HashSet<Oid>,
    mut doubt: HashSet<Oid>,
) -> Option<HashSet<Oid>> {
    doubt.retain(|id| !alive.contains(id));
    let mut gone = HashSet::new();
    for id in ids {
        if doubt.is_empty() {
            break;
        }
        let commit = repo.find_commit(*id).ok()?;
        let parents = commit.parent_ids().filter(|p| known.contains(p));
        if doubt.remove(id) && !alive.contains(id) {
            gone.insert(*id);
            for parent in parents {
                if !alive.contains(&parent) {
                    doubt.insert(parent);
                }
            }
        } else {
            alive.extend(parents);
        }
    }
    Some(gone)
}

/// Ordre topologique (enfants avant parents) des nouveaux commits, les plus récents d'abord
/// parmi ceux qui sont prêts.
fn topological(commits: HashMap<Oid, (i64, Vec<Oid>)>) -> Vec<(Oid, i64, Vec<Oid>)> {
    use std::collections::BinaryHeap;
    let mut children: HashMap<Oid, usize> = HashMap::new();
    for (_, parents) in commits.values() {
        for parent in parents {
            if commits.contains_key(parent) {
                *children.entry(*parent).or_default() += 1;
            }
        }
    }
    let mut ready: BinaryHeap<(i64, Oid)> = commits
        .iter()
        .filter(|(id, _)| !children.contains_key(id))
        .map(|(id, (time, _))| (*time, *id))
        .collect();
    let mut out = Vec::with_capacity(commits.len());
    while let Some((time, id)) = ready.pop() {
        let parents = commits[&id].1.clone();
        for parent in &parents {
            if let Some(count) = children.get_mut(parent) {
                *count -= 1;
                if *count == 0 {
                    ready.push((commits[parent].0, *parent));
                }
            }
        }
        out.push((id, time, parents));
    }
    out
}

/// Insère les nouveaux commits (ordre topologique) dans l'ancien ordre, par date, sans
/// jamais placer un commit après l'un de ses parents. Les anciens commits n'ont aucun
/// parent parmi les nouveaux : il suffit que chaque nouveau précède ses anciens parents.
fn interleave(
    repo: &Repository,
    old: impl Iterator<Item = Oid>,
    fresh: Vec<(Oid, i64, Vec<Oid>)>,
    capacity: usize,
) -> Vec<Oid> {
    let mut out = Vec::with_capacity(capacity + fresh.len());
    let fresh_set: HashSet<Oid> = fresh.iter().map(|(id, _, _)| *id).collect();
    // Ancien parent → dernier nouveau commit (indice) qui doit le précéder.
    let mut before: HashMap<Oid, usize> = HashMap::new();
    for (k, (_, _, parents)) in fresh.iter().enumerate() {
        for parent in parents {
            if !fresh_set.contains(parent) {
                before.insert(*parent, k);
            }
        }
    }
    let times: Vec<i64> = fresh.iter().map(|(_, time, _)| *time).collect();
    let fresh: Vec<Oid> = fresh.into_iter().map(|(id, _, _)| id).collect();
    let mut next = 0;
    for id in old {
        if next < fresh.len() {
            if let Some(&last) = before.get(&id) {
                if last >= next {
                    out.extend_from_slice(&fresh[next..=last]);
                    next = last + 1;
                }
            }
            if next < fresh.len() {
                let time = time_of(repo, id);
                while next < fresh.len() && times[next] >= time {
                    out.push(fresh[next]);
                    next += 1;
                }
            }
        }
        out.push(id);
    }
    out.extend_from_slice(&fresh[next..]);
    out
}

/* ── Fichier `.git/gitsune/history-order` ─────────────────────────────────── */

fn disk_file(repo: &Repository) -> PathBuf {
    repo.path().join("gitsune").join("history-order")
}

fn put_oid(out: &mut Vec<u8>, id: &Oid) {
    out.extend_from_slice(id.as_bytes());
}

fn encode(snapshot: &Snapshot, ids: &[Oid]) -> Vec<u8> {
    let oid_len = ids.first().map_or(20, |id| id.as_bytes().len());
    let mut out = Vec::with_capacity(16 + snapshot.refs.len() * 64 + ids.len() * oid_len);
    out.extend_from_slice(b"GSHO");
    out.extend_from_slice(&DISK_VERSION.to_le_bytes());
    out.push(oid_len as u8);
    match snapshot.shallow {
        Some((len, modified)) => {
            out.push(1);
            out.extend_from_slice(&len.to_le_bytes());
            out.extend_from_slice(&modified.to_le_bytes());
        }
        None => out.push(0),
    }
    out.extend_from_slice(&(snapshot.hidden.len() as u32).to_le_bytes());
    for pattern in &snapshot.hidden {
        out.extend_from_slice(&(pattern.len() as u32).to_le_bytes());
        out.extend_from_slice(pattern.as_bytes());
    }
    out.extend_from_slice(&(snapshot.refs.len() as u32).to_le_bytes());
    for (name, target) in &snapshot.refs {
        out.extend_from_slice(&(name.len() as u32).to_le_bytes());
        out.extend_from_slice(name.as_bytes());
        put_oid(&mut out, target);
    }
    out.extend_from_slice(&(snapshot.stashes.len() as u32).to_le_bytes());
    for id in &snapshot.stashes {
        put_oid(&mut out, id);
    }
    out.extend_from_slice(&(ids.len() as u32).to_le_bytes());
    for id in ids {
        put_oid(&mut out, id);
    }
    out
}

struct Reader<'a> {
    data: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let end = self.at.checked_add(n)?;
        let slice = self.data.get(self.at..end)?;
        self.at = end;
        Some(slice)
    }
    fn u8(&mut self) -> Option<u8> {
        self.take(1).map(|b| b[0])
    }
    fn u32(&mut self) -> Option<u32> {
        Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    fn u64(&mut self) -> Option<u64> {
        Some(u64::from_le_bytes(self.take(8)?.try_into().ok()?))
    }
    fn u128(&mut self) -> Option<u128> {
        Some(u128::from_le_bytes(self.take(16)?.try_into().ok()?))
    }
    fn oid(&mut self, len: usize) -> Option<Oid> {
        Oid::from_bytes(self.take(len)?).ok()
    }
}

fn decode(data: &[u8]) -> Option<(Snapshot, Vec<Oid>)> {
    let mut r = Reader { data, at: 0 };
    if r.take(4)? != b"GSHO" || r.u32()? != DISK_VERSION {
        return None;
    }
    let oid_len = r.u8()? as usize;
    let shallow = match r.u8()? {
        1 => Some((r.u64()?, r.u128()?)),
        _ => None,
    };
    let count = r.u32()? as usize;
    let mut hidden = Vec::with_capacity(count.min(1000));
    for _ in 0..count {
        let len = r.u32()? as usize;
        hidden.push(std::str::from_utf8(r.take(len)?).ok()?.to_string());
    }
    let count = r.u32()? as usize;
    let mut refs = Vec::with_capacity(count.min(100_000));
    for _ in 0..count {
        let len = r.u32()? as usize;
        let name = std::str::from_utf8(r.take(len)?).ok()?.to_string();
        refs.push((name, r.oid(oid_len)?));
    }
    let count = r.u32()? as usize;
    let mut stashes = Vec::with_capacity(count.min(10_000));
    for _ in 0..count {
        stashes.push(r.oid(oid_len)?);
    }
    let count = r.u32()? as usize;
    if count > DISK_MAX_COMMITS || data.len() - r.at != count * oid_len {
        return None;
    }
    let mut ids = Vec::with_capacity(count);
    for _ in 0..count {
        ids.push(r.oid(oid_len)?);
    }
    let snapshot = Snapshot {
        tip: None,
        refs,
        stashes,
        shallow,
        hidden,
    };
    Some((snapshot, ids))
}

fn load(repo: &Repository) -> Option<(Snapshot, Vec<Oid>)> {
    let mut data = Vec::new();
    std::fs::File::open(disk_file(repo))
        .ok()?
        .read_to_end(&mut data)
        .ok()?;
    decode(&data)
}

/// Écrit l'ordre (tout l'historique seulement) en arrière-plan ; erreurs ignorées : le
/// fichier n'est qu'un accélérateur.
fn save(dir: &Path, snapshot: Snapshot, ids: Arc<Vec<Oid>>) {
    if snapshot.tip.is_some() || ids.len() > DISK_MAX_COMMITS {
        return;
    }
    let folder = dir.join("gitsune");
    std::thread::spawn(move || {
        let data = encode(&snapshot, &ids);
        let _ = std::fs::create_dir_all(&folder);
        // Nom propre à chaque écriture : deux écritures peuvent se croiser.
        static WRITES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = WRITES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let temp = folder.join(format!("history-order.{}.{n}.tmp", std::process::id()));
        let written = std::fs::File::create(&temp).and_then(|mut file| {
            file.write_all(&data)?;
            file.flush()
        });
        if written.is_err() || std::fs::rename(&temp, folder.join("history-order")).is_err() {
            let _ = std::fs::remove_file(&temp);
        }
    });
}

/// Identifiants de l'historique, du plus récent au plus ancien, dans l'ordre topologique :
/// d'une branche (`tip`) ou de toutes les références (sauf les branches masquées par
/// `hidden`) et de HEAD, avec les remises (sans leurs commits internes : index, fichiers
/// non suivis).
pub fn ordered_ids(
    repo: &Repository,
    tip: Option<Oid>,
    stashes: &HashSet<Oid>,
    hidden: &[String],
) -> Result<Arc<Vec<Oid>>> {
    ordered_ids_from(repo, tip, stashes, hidden).map(|(ids, _)| ids)
}

/// Comme [`ordered_ids`], en disant d'où vient l'ordre.
pub fn ordered_ids_from(
    repo: &Repository,
    tip: Option<Oid>,
    stashes: &HashSet<Oid>,
    hidden: &[String],
) -> Result<(Arc<Vec<Oid>>, Source)> {
    let snapshot = snapshot(repo, tip, stashes, hidden)?;
    let dir = repo.path().to_path_buf();
    let scoped = tip.is_some();
    // Ordre gardé pour les mêmes branches masquées (basculer de l'un à l'autre ne relit
    // rien), sinon le plus récent du dépôt, mis à jour par morceaux.
    let previous = CACHE.lock().ok().and_then(|cache| {
        let same = |e: &&Entry| e.dir == dir && e.snapshot.tip.is_some() == scoped;
        cache
            .iter()
            .rev()
            .filter(same)
            .find(|e| e.snapshot.hidden == snapshot.hidden)
            .or_else(|| cache.iter().rev().find(same))
            .map(|e| (e.snapshot.clone(), e.ids.clone()))
    });
    if let Some((known, ids)) = &previous {
        if *known == snapshot {
            return Ok((ids.clone(), Source::Memory));
        }
    }
    // Premier appel depuis le démarrage : l'ordre écrit sur disque, s'il y en a un.
    let previous = previous.or_else(|| {
        if scoped {
            return None;
        }
        load(repo).map(|(s, ids)| (s, Arc::new(ids)))
    });
    let (ids, source) = match &previous {
        Some((known, ids)) if *known == snapshot => (ids.clone(), Source::Disk),
        Some((known, ids)) => match incremental(repo, known, ids, &snapshot) {
            Some(ids) => (Arc::new(ids), Source::Incremental),
            None => (Arc::new(full_walk(repo, &snapshot)?), Source::Full),
        },
        None => (Arc::new(full_walk(repo, &snapshot)?), Source::Full),
    };
    if source != Source::Disk {
        save(&dir, snapshot.clone(), ids.clone());
    }

    if let Ok(mut cache) = CACHE.lock() {
        cache.retain(|e| {
            !(e.dir == dir
                && e.snapshot.tip.is_some() == scoped
                && e.snapshot.hidden == snapshot.hidden)
        });
        if cache.len() >= CAPACITY {
            cache.remove(0);
        }
        cache.push(Entry {
            dir,
            snapshot,
            ids: ids.clone(),
        });
    }
    Ok((ids, source))
}

/// Oublie l'ordre gardé en mémoire (tests : simuler un redémarrage).
pub fn forget(dir: &Path) {
    if let Ok(mut cache) = CACHE.lock() {
        cache.retain(|e| e.dir != dir);
    }
}

/// Parcours complet, sans cache (tests : comparer avec la mise à jour par morceaux).
pub fn ordered_ids_uncached(
    repo: &Repository,
    tip: Option<Oid>,
    stashes: &HashSet<Oid>,
    hidden: &[String],
) -> Result<Vec<Oid>> {
    full_walk(repo, &snapshot(repo, tip, stashes, hidden)?)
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
/// calculés ensemble sur un graphe des commits lu une seule fois (`Ancestry`). Les branches
/// d'un dépôt partagent presque tout leur historique : libgit2, lui, relit pour chaque paire
/// tous les commits jusqu'à l'ancêtre commun (des secondes pour des centaines de branches en
/// retard, à l'ouverture du dépôt et dans les statistiques par branche).
pub fn ahead_behind_many(repo: &Repository, pairs: &[(Oid, Oid)]) -> Vec<(usize, usize)> {
    let dir = repo.path().to_path_buf();
    let mut found: Vec<Option<(usize, usize)>> = {
        let gaps = GAPS.lock().ok();
        let known = gaps.as_ref().and_then(|g| g.as_ref());
        pairs
            .iter()
            .map(|&(local, upstream)| {
                if local == upstream {
                    return Some((0, 0));
                }
                known?.get(&(dir.clone(), local, upstream)).copied()
            })
            .collect()
    };
    if found.iter().filter(|gap| gap.is_none()).count() > 1 {
        let mut ancestry = Ancestry::new(repo);
        let mut computed = Vec::new();
        for (slot, &(local, upstream)) in found.iter_mut().zip(pairs) {
            if slot.is_none() {
                // Commit illisible (clone partiel…) : laissé à libgit2, ci-dessous.
                if let Some(gap) = ancestry.gap(local, upstream) {
                    *slot = Some(gap);
                    computed.push(((dir.clone(), local, upstream), gap));
                }
            }
        }
        if let Ok(mut gaps) = GAPS.lock() {
            let map = gaps.get_or_insert_with(Default::default);
            if map.len() + computed.len() > GAPS_CAPACITY {
                map.clear();
            }
            map.extend(computed);
        }
    }
    found
        .into_iter()
        .zip(pairs)
        .map(|(gap, &(local, upstream))| gap.unwrap_or_else(|| ahead_behind(repo, local, upstream)))
        .collect()
}

/// Date (du committer) et parents lus dans l'en-tête d'un commit brut ; `None` : en-tête
/// inattendu.
fn commit_header(data: &[u8]) -> Option<(i64, Vec<Oid>)> {
    let mut parents = Vec::new();
    for line in data.split(|&b| b == b'\n') {
        if line.is_empty() {
            // Fin de l'en-tête sans committer.
            return None;
        }
        if let Some(hex) = line.strip_prefix(b"parent ") {
            parents.push(Oid::from_str(std::str::from_utf8(hex).ok()?).ok()?);
        } else if let Some(committer) = line.strip_prefix(b"committer ") {
            // `Nom <adresse> 1700000000 +0100` : la date suit le dernier `>`.
            let after = &committer[committer.iter().rposition(|&b| b == b'>')? + 1..];
            let time = std::str::from_utf8(after).ok()?.split_whitespace().next()?;
            return Some((time.parse().ok()?, parents));
        }
    }
    None
}

const FROM_LOCAL: u8 = 1;
const FROM_UPSTREAM: u8 = 2;
/// Ancêtre commun déjà trouvé plus haut : ses ancêtres n'intéressent plus le parcours.
const STALE: u8 = 4;
/// Ancêtre commun (premier passage), puis commit déjà compté (second passage).
const DONE: u8 = 8;

/// Graphe des commits lus à la demande (date et parents), partagé par les écarts d'un même
/// appel : chaque commit n'est lu qu'une fois, puis les parcours se font en mémoire. Même
/// algorithme que `git_graph_ahead_behind` de libgit2 (marquage par date décroissante, puis
/// comptage), exact en plus quand des commits partagent la même date ; vérifié par un test
/// sur des historiques tirés au hasard.
struct Ancestry<'r> {
    /// Base d'objets du dépôt ; `None` : illisible, tout est laissé à libgit2.
    odb: Option<git2::Odb<'r>>,
    index: HashMap<Oid, u32>,
    ids: Vec<Oid>,
    /// Date et parents ; `None` : pas encore lu.
    nodes: Vec<Option<(i64, Box<[u32]>)>>,
    flags: Vec<u8>,
    /// Commits marqués par la paire en cours, remis à zéro après elle.
    touched: Vec<u32>,
}

impl<'r> Ancestry<'r> {
    fn new(repo: &'r Repository) -> Self {
        Self {
            // Objets bruts, lus par la base d'objets : un commit lu par `find_commit`
            // remplacerait, dans le cache du dépôt, l'objet brut que les parcours de libgit2
            // (`revwalk`) y cherchent ensuite, et qu'ils reliraient du paquet à chaque fois.
            odb: repo.odb().ok(),
            index: HashMap::new(),
            ids: Vec::new(),
            nodes: Vec::new(),
            flags: Vec::new(),
            touched: Vec::new(),
        }
    }

    fn node(&mut self, id: Oid) -> u32 {
        if let Some(&node) = self.index.get(&id) {
            return node;
        }
        let node = self.ids.len() as u32;
        self.index.insert(id, node);
        self.ids.push(id);
        self.nodes.push(None);
        self.flags.push(0);
        node
    }

    /// Date du commit, lu si besoin ; `None` : illisible.
    fn load(&mut self, node: u32) -> Option<i64> {
        if let Some((time, _)) = &self.nodes[node as usize] {
            return Some(*time);
        }
        let (time, parents) = {
            let object = self.odb.as_ref()?.read(self.ids[node as usize]).ok()?;
            if object.kind() != git2::ObjectType::Commit {
                return None;
            }
            commit_header(object.data())?
        };
        let parents = parents.into_iter().map(|id| self.node(id)).collect();
        self.nodes[node as usize] = Some((time, parents));
        Some(time)
    }

    fn mark(&mut self, node: u32, flags: u8) {
        if self.flags[node as usize] == 0 {
            self.touched.push(node);
        }
        self.flags[node as usize] |= flags;
    }

    /// Commits de `local` absents de `upstream`, et inversement ; `None` : un commit n'a pas
    /// pu être lu.
    fn gap(&mut self, local: Oid, upstream: Oid) -> Option<(usize, usize)> {
        let gap = self.walk(local, upstream);
        for node in self.touched.drain(..) {
            self.flags[node as usize] = 0;
        }
        gap
    }

    fn walk(&mut self, local: Oid, upstream: Oid) -> Option<(usize, usize)> {
        use std::collections::BinaryHeap;
        if local == upstream {
            return Some((0, 0));
        }
        let (one, two) = (self.node(local), self.node(upstream));

        // Premier passage : chaque commit reçoit l'origine (locale, suivie) de ceux qui y
        // mènent, du plus récent au plus ancien, jusqu'à ne plus croiser que des ancêtres
        // communs.
        let mut queue = BinaryHeap::new();
        for (node, flag) in [(one, FROM_LOCAL), (two, FROM_UPSTREAM)] {
            let time = self.load(node)?;
            self.mark(node, flag);
            queue.push((time, node));
        }
        let mut roots: Vec<u32> = Vec::new();
        // Date la plus ancienne d'un commit sorti avec une seule origine.
        let mut oldest = i64::MAX;
        loop {
            let fresh = |node: &u32| self.flags[*node as usize] & STALE == 0;
            // Il ne reste que des ancêtres communs. Ceux qui ne sont pas plus anciens que
            // tous les commits déjà sortis sont encore suivis : un commit de même date que
            // son parent (rebase, commits d'un script) peut sortir après lui, et le parent
            // garderait une seule origine (libgit2 le compte alors à tort).
            if !queue.iter().any(|(_, node)| fresh(node))
                && !roots.iter().any(fresh)
                && queue.peek().is_none_or(|(time, _)| *time < oldest)
            {
                break;
            }
            let Some((time, node)) = queue.pop() else {
                break;
            };
            let mut flags = self.flags[node as usize] & (FROM_LOCAL | FROM_UPSTREAM | STALE);
            if flags & STALE == 0 && flags != FROM_LOCAL | FROM_UPSTREAM {
                oldest = oldest.min(time);
            }
            if flags == FROM_LOCAL | FROM_UPSTREAM {
                self.flags[node as usize] |= DONE;
                flags |= STALE;
            }
            let parents = self.nodes[node as usize].as_ref()?.1.clone();
            for &parent in parents.iter() {
                if self.flags[parent as usize] & flags == flags {
                    continue;
                }
                let time = self.load(parent)?;
                self.mark(parent, flags);
                queue.push((time, parent));
            }
            if parents.is_empty() {
                roots.push(node);
            }
        }

        // Second passage : les commits d'une seule origine sont comptés, sans descendre sous
        // les ancêtres communs.
        let (mut ahead, mut behind) = (0, 0);
        let mut queue = BinaryHeap::new();
        for node in [one, two] {
            queue.push((self.load(node)?, node));
        }
        while let Some((_, node)) = queue.pop() {
            let flags = self.flags[node as usize];
            if flags & DONE != 0
                || flags & (FROM_LOCAL | FROM_UPSTREAM) == FROM_LOCAL | FROM_UPSTREAM
            {
                continue;
            }
            if flags & FROM_LOCAL != 0 {
                ahead += 1;
            } else if flags & FROM_UPSTREAM != 0 {
                behind += 1;
            }
            let parents = self.nodes[node as usize].as_ref()?.1.clone();
            for &parent in parents.iter() {
                queue.push((self.load(parent)?, parent));
            }
            self.flags[node as usize] |= DONE;
        }
        Some((ahead, behind))
    }
}

/// Commits accessibles depuis `tips`, du plus récent au plus ancien (date de commit), au
/// plus `limit`, et aucun commit antérieur à `since` (secondes). Un `revwalk` trié de
/// libgit2 lit tout l'historique avant de rendre le premier commit (`limit_list`), même
/// suivi d'un `take(n)` : ici, seuls les commits utiles sont lus (file de priorité sur la
/// date, comme `git log`).
pub fn recent_commits<'r>(
    repo: &'r Repository,
    tips: impl IntoIterator<Item = Oid>,
    since: Option<i64>,
    limit: usize,
) -> Vec<git2::Commit<'r>> {
    use std::collections::BinaryHeap;
    let mut heap: BinaryHeap<(i64, Oid)> = BinaryHeap::new();
    let mut seen: HashSet<Oid> = HashSet::new();
    let mut push = |heap: &mut BinaryHeap<(i64, Oid)>, id: Oid| {
        if seen.insert(id) {
            if let Ok(commit) = repo.find_commit(id) {
                heap.push((commit.time().seconds(), id));
            }
        }
    };
    for tip in tips {
        push(&mut heap, tip);
    }
    let mut out = Vec::new();
    while let Some((time, id)) = heap.pop() {
        if out.len() >= limit || since.is_some_and(|s| time < s) {
            break;
        }
        let Ok(commit) = repo.find_commit(id) else {
            continue;
        };
        for parent in commit.parent_ids() {
            push(&mut heap, parent);
        }
        out.push(commit);
    }
    out
}
