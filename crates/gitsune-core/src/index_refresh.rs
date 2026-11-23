//! Informations de fichier de l'index (dates, tailles) remises à jour.
//!
//! libgit2 ne rafraîchit jamais l'index de lui-même : quand la date d'un fichier ne
//! correspond plus à celle notée dans l'index (fichiers réécrits à l'identique par Visual
//! Studio, une extraction faite par un autre outil, un antivirus, `core.autocrlf`…), chaque
//! statut relit et hache son contenu pour savoir s'il a changé. Sur un gros dépôt sous
//! Windows, c'est plusieurs secondes à chaque statut, à chaque lancement. `git status`, lui,
//! réécrit l'index avec les nouvelles dates : le statut suivant redevient instantané.
//!
//! Même remède ici, après un statut lent, en tâche de fond et au plus une fois par dépôt
//! toutes les 10 minutes, avec le protocole de Git : `index.lock` est pris **avant** de lire
//! l'index et gardé jusqu'à son remplacement. Le rafraîchissement natif de libgit2
//! (`update_index`) ne prend le verrou qu'au moment d'écrire : un `git add` ou une
//! extraction faite entre-temps par un autre outil serait écrasée. Index déjà verrouillé :
//! rien n'est fait. Extensions de l'index que libgit2 ne réécrit pas (index partagé, cache
//! des non suivis, fsmonitor) : rien non plus, Git s'en charge mieux.

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use git2::{Repository, StatusOptions};

use crate::error::Result;

/// Au-delà, un statut est lent : l'index est peut-être à rafraîchir.
pub const SLOW_STATUS: Duration = Duration::from_millis(300);
/// Un dépôt est rafraîchi au plus une fois par période (un statut reste lent quand des
/// fichiers sont réellement modifiés : inutile de recommencer à chaque fois).
const PERIOD: Duration = Duration::from_secs(600);

/// Dernier rafraîchissement tenté, par dépôt.
static LAST: Mutex<Option<HashMap<PathBuf, Instant>>> = Mutex::new(None);

/// Après un statut de `elapsed` sur le dépôt `path` : rafraîchit son index en tâche de fond
/// si le statut a été lent (et pas déjà tenté récemment). Ne bloque jamais l'appelant.
pub fn after_status(path: &Path, elapsed: Duration) {
    if elapsed < SLOW_STATUS {
        return;
    }
    let path = path.to_path_buf();
    {
        let Ok(mut last) = LAST.lock() else {
            return;
        };
        let last = last.get_or_insert_with(HashMap::new);
        if last.get(&path).is_some_and(|at| at.elapsed() < PERIOD) {
            return;
        }
        last.insert(path.clone(), Instant::now());
    }
    std::thread::spawn(move || {
        let _slot = crate::stats::status_slot();
        let started = Instant::now();
        match refresh(&path) {
            Ok(true) => log::info!(
                "{} : index rafraîchi après un statut de {} ms ({} ms)",
                path.display(),
                elapsed.as_millis(),
                started.elapsed().as_millis()
            ),
            Ok(false) => {}
            Err(e) => log::warn!("{} : index non rafraîchi : {e}", path.display()),
        }
    });
}

/// Fichiers (`index.lock`, copie de travail) effacés en sortant, sauf s'ils ont été
/// consommés.
struct Cleanup(Vec<PathBuf>);

impl Drop for Cleanup {
    fn drop(&mut self) {
        for file in &self.0 {
            let _ = std::fs::remove_file(file);
        }
    }
}

/// Rafraîchit l'index du dépôt `path` (`true` : réécrit ; `false` : rien à faire, verrou
/// déjà pris ou index que Git gère seul).
pub fn refresh(path: &Path) -> Result<bool> {
    let repo = Repository::open(path)?;
    if repo.is_bare() || git_only_index(&repo) {
        return Ok(false);
    }
    let gitdir = repo.path().to_path_buf();
    let index_file = gitdir.join("index");
    if !index_file.is_file() {
        return Ok(false);
    }
    // Le verrou d'abord, comme Git : plus personne n'écrit l'index jusqu'à la fin.
    let lock_file = gitdir.join("index.lock");
    let mut lock = match OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&lock_file)
    {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return Ok(false),
        Err(e) => return Err(e.into()),
    };
    let copy = gitdir.join("gitsune-index-refresh");
    let mut cleanup = Cleanup(vec![lock_file.clone(), copy.clone()]);
    let original = std::fs::read(&index_file)?;
    std::fs::write(&copy, &original)?;
    {
        // Statut sur une copie de l'index, que libgit2 réécrit avec les dates à jour.
        let repo = Repository::open(path)?;
        let mut index = git2::Index::open(&copy)?;
        repo.set_index(&mut index)?;
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(false)
            .exclude_submodules(true)
            .update_index(true);
        repo.statuses(Some(&mut options))?;
    }
    let refreshed = std::fs::read(&copy)?;
    if refreshed == original {
        return Ok(false);
    }
    lock.write_all(&refreshed)?;
    lock.sync_all()?;
    drop(lock);
    // Remplacement atomique, comme Git (`index.lock` renommé en `index`).
    std::fs::rename(&lock_file, &index_file)?;
    cleanup.0.retain(|f| f != &lock_file);
    Ok(true)
}

/// Index aux extensions que libgit2 ne lit pas ou ne réécrit pas : index partagé, cache des
/// fichiers non suivis, fsmonitor (et `feature.manyFiles`, qui les active).
fn git_only_index(repo: &Repository) -> bool {
    let Ok(config) = repo.config() else {
        return true;
    };
    let on = |key: &str| config.get_bool(key).unwrap_or(false);
    let set = |key: &str| {
        config.get_string(key).is_ok_and(|v| {
            !v.is_empty() && !matches!(v.to_lowercase().as_str(), "false" | "no" | "off" | "0")
        })
    };
    on("core.splitIndex")
        || on("feature.manyFiles")
        || set("core.untrackedCache")
        || set("core.fsmonitor")
}
