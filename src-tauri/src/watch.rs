//! Surveillance des dépôts ouverts : l'interface est prévenue (`gitsune://repo-changed`)
//! quand la copie de travail ou l'état Git changent.
//!
//! Sous Linux, inotify demande une surveillance par dossier : surveiller récursivement un
//! dépôt avec `node_modules/` ou `target/` en pose des dizaines de milliers (limite du
//! système vite atteinte, mise en place lente, événements inutiles à chaque compilation).
//! On n'y surveille donc que les dossiers non ignorés par .gitignore, et, dans `.git`, les
//! seuls fichiers d'état. macOS et Windows surveillent un dossier récursivement avec une
//! seule ressource : on garde la surveillance récursive, et les événements des chemins
//! ignorés sont filtrés partout.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use gitsune_core::{err, Error};
use notify::event::{AccessKind, AccessMode};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

pub const REPO_CHANGED: &str = "gitsune://repo-changed";

/// Regroupement des événements : au plus un rafraîchissement par intervalle.
const DEBOUNCE: Duration = Duration::from_millis(400);

/// Surveillance d'un dépôt, gardée vivante tant que l'onglet est ouvert.
type Shared = Arc<Mutex<Option<RecommendedWatcher>>>;

#[derive(Default)]
pub struct Watchers(Mutex<HashMap<String, Shared>>);

/// Fichiers de `.git` qui reflètent un changement visible : HEAD, index, références, état
/// d'une opération. Les objets et les journaux sont ignorés.
fn relevant_git_path(relative: &Path) -> bool {
    let mut parts = relative
        .components()
        .map(|c| c.as_os_str().to_string_lossy());
    let Some(first) = parts.next() else {
        return false;
    };
    matches!(
        first.as_ref(),
        "HEAD"
            | "index"
            | "refs"
            | "packed-refs"
            | "MERGE_HEAD"
            | "CHERRY_PICK_HEAD"
            | "REVERT_HEAD"
            | "rebase-merge"
            | "rebase-apply"
            | "FETCH_HEAD"
    ) && !relative.to_string_lossy().ends_with(".lock")
}

/// Emplacements d'un dépôt.
#[derive(Clone)]
struct Layout {
    root: PathBuf,
    /// `.git` (ou `.git/worktrees/<nom>` d'un worktree).
    git_dir: PathBuf,
    /// Dossier commun (références d'un worktree) ; égal à `git_dir` sinon.
    common_dir: PathBuf,
}

/// Mémoire des dossiers ignorés pendant le tri d'un lot d'événements : le contenu d'un
/// dossier ignoré l'est aussi, on ne demande donc qu'une fois par dossier.
struct IgnoreCheck<'a> {
    repo: Option<&'a git2::Repository>,
    dirs: HashMap<PathBuf, bool>,
}

impl IgnoreCheck<'_> {
    fn ignored(&mut self, relative: &Path) -> bool {
        let Some(repo) = self.repo else {
            return false;
        };
        if let Some(parent) = relative.parent().filter(|p| !p.as_os_str().is_empty()) {
            let parent = parent.to_path_buf();
            let known = self.dirs.get(&parent).copied();
            let parent_ignored = known.unwrap_or_else(|| {
                let ignored = repo.is_path_ignored(&parent).unwrap_or(false);
                self.dirs.insert(parent, ignored);
                ignored
            });
            if parent_ignored {
                return true;
            }
        }
        repo.is_path_ignored(relative).unwrap_or(false)
    }
}

/// Le changement mérite un rafraîchissement : dans `.git`, seulement les fichiers d'état ;
/// ailleurs, seulement les fichiers non ignorés par .gitignore.
fn relevant(layout: &Layout, path: &Path, check: &mut IgnoreCheck) -> bool {
    for dir in [&layout.git_dir, &layout.common_dir] {
        if let Ok(relative) = path.strip_prefix(dir) {
            return relevant_git_path(relative);
        }
    }
    let Ok(relative) = path.strip_prefix(&layout.root) else {
        return false;
    };
    // `.git` d'un sous-module ou fichier `.git` d'un worktree : jamais intéressant.
    if relative.components().any(|c| c.as_os_str() == ".git") {
        return false;
    }
    !check.ignored(relative)
}

/// Dossiers non ignorés sous `dir` (lui compris), sans `.git`.
fn visible_dirs(root: &Path, dir: &Path) -> Vec<PathBuf> {
    let mut walk = ignore::WalkBuilder::new(dir);
    walk.hidden(false)
        .parents(true)
        .git_ignore(true)
        .git_exclude(true)
        .git_global(true)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|entry| entry.file_name() != ".git");
    // Les règles des dossiers parents (entre la racine et `dir`) s'appliquent aussi.
    if dir != root {
        walk.add_custom_ignore_filename(".gitignore");
    }
    walk.build()
        .flatten()
        .filter(|entry| entry.file_type().is_some_and(|t| t.is_dir()))
        .map(|entry| entry.into_path())
        .collect()
}

/// Surveillance par dossier (Linux) : ce qui est déjà surveillé, pour compléter quand des
/// dossiers apparaissent ou que .gitignore change.
#[derive(Default)]
struct PerDir {
    watched: HashSet<PathBuf>,
}

impl PerDir {
    /// Oublie les dossiers supprimés (et leur contenu).
    fn forget(&mut self, removed: &[PathBuf]) {
        self.watched
            .retain(|dir| !removed.iter().any(|gone| dir.starts_with(gone)));
    }

    fn add(&mut self, watcher: &mut RecommendedWatcher, dirs: Vec<PathBuf>) {
        for dir in dirs {
            if self.watched.insert(dir.clone())
                && watcher.watch(&dir, RecursiveMode::NonRecursive).is_err()
            {
                self.watched.remove(&dir);
            }
        }
    }
}

/// Événement qui modifie quelque chose. inotify signale aussi les simples lectures
/// (ouverture, fermeture sans écriture) : les compter ferait boucler les rafraîchissements,
/// puisque rafraîchir relit l'index, les références et les fichiers modifiés.
fn is_change(event: &Event) -> bool {
    match event.kind {
        EventKind::Access(AccessKind::Close(AccessMode::Write)) => true,
        EventKind::Access(_) => false,
        _ => true,
    }
}

/// Trie un lot d'événements : faut-il rafraîchir ? Sous Linux, complète aussi la
/// surveillance (nouveaux dossiers, règles .gitignore modifiées).
fn handle_batch(
    layout: &Layout,
    paths: &[PathBuf],
    per_dir: bool,
    shared: &Weak<Mutex<Option<RecommendedWatcher>>>,
    state: &Mutex<PerDir>,
) -> bool {
    let repo = git2::Repository::open(&layout.root).ok();
    let mut check = IgnoreCheck {
        repo: repo.as_ref(),
        dirs: HashMap::new(),
    };
    let mut changed = false;
    let mut new_dirs: Vec<PathBuf> = Vec::new();
    let mut removed: Vec<PathBuf> = Vec::new();
    let mut rules_changed = false;
    for path in paths {
        if !relevant(layout, path, &mut check) {
            continue;
        }
        changed = true;
        if !per_dir {
            break;
        }
        if path.file_name().is_some_and(|n| n == ".gitignore") {
            rules_changed = true;
        } else if path.starts_with(&layout.git_dir) || path.starts_with(&layout.common_dir) {
            // Opération en cours (rebase…) : son dossier d'état.
            if path.is_dir() {
                new_dirs.push(path.clone());
            }
        } else if path.is_dir() {
            new_dirs.extend(visible_dirs(&layout.root, path));
        } else if !path.exists() {
            // Dossier supprimé (changement de branche…) : inotify a retiré ses surveillances ;
            // on les oublie pour les reposer s'il réapparaît.
            removed.push(path.clone());
        }
    }
    if !removed.is_empty() {
        if let Ok(mut state) = state.lock() {
            state.forget(&removed);
        }
    }
    if rules_changed {
        new_dirs.extend(visible_dirs(&layout.root, &layout.root));
    }
    if !new_dirs.is_empty() {
        if let Some(shared) = shared.upgrade() {
            if let (Ok(mut watcher), Ok(mut state)) = (shared.lock(), state.lock()) {
                if let Some(watcher) = watcher.as_mut() {
                    state.add(watcher, new_dirs);
                }
            }
        }
    }
    changed
}

/// Lance la surveillance : `on_change` est appelé (au plus une fois par intervalle) quand
/// un changement visible survient.
fn start(path: &str, on_change: impl Fn() + Send + 'static) -> Result<Shared, Error> {
    let root = PathBuf::from(path);
    let opened = git2::Repository::open(&root).ok();
    let git_dir = opened
        .as_ref()
        .map(|r| r.path().to_path_buf())
        .unwrap_or_else(|| root.join(".git"));
    let common_dir = opened
        .as_ref()
        .map(|r| r.commondir().to_path_buf())
        .unwrap_or_else(|| git_dir.clone());
    drop(opened);
    let layout = Layout {
        root,
        git_dir,
        common_dir,
    };
    let per_dir = cfg!(target_os = "linux");
    let shared: Shared = Arc::new(Mutex::new(None));
    let state = Arc::new(Mutex::new(PerDir::default()));

    // Les événements partent vers un fil qui les regroupe ; il s'arrête quand la
    // surveillance est abandonnée (l'émetteur, tenu par la surveillance, disparaît).
    let (sender, receiver) = channel::<PathBuf>();
    let watcher = notify::recommended_watcher(move |result: notify::Result<Event>| match result {
        Ok(event) if is_change(&event) => {
            for path in event.paths {
                let _ = sender.send(path);
            }
        }
        Ok(_) => {}
        Err(e) => log::warn!("surveillance des fichiers : {e}"),
    })
    .map_err(|e| err!(Io, path).detail(e))?;
    let (layout2, state2, weak) = (layout.clone(), state.clone(), Arc::downgrade(&shared));
    std::thread::spawn(move || {
        while let Ok(first) = receiver.recv() {
            let deadline = Instant::now() + DEBOUNCE;
            let mut paths = vec![first];
            loop {
                let left = deadline.saturating_duration_since(Instant::now());
                match receiver.recv_timeout(left) {
                    Ok(path) => paths.push(path),
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            paths.sort();
            paths.dedup();
            if handle_batch(&layout2, &paths, per_dir, &weak, &state2) {
                on_change();
            }
        }
    });

    let mut guard = shared.lock().map_err(|e| err!(Task).detail(e))?;
    let watcher = guard.insert(watcher);
    if per_dir {
        let mut state = state.lock().map_err(|e| err!(Task).detail(e))?;
        state.add(watcher, visible_dirs(&layout.root, &layout.root));
        // `.git` : ses fichiers d'état (non récursif), ses références, une opération en cours.
        let mut git_dirs = vec![layout.git_dir.clone(), layout.common_dir.clone()];
        for name in ["rebase-merge", "rebase-apply"] {
            let dir = layout.git_dir.join(name);
            if dir.is_dir() {
                git_dirs.push(dir);
            }
        }
        state.add(watcher, git_dirs);
        let refs = layout.common_dir.join("refs");
        if state.watched.insert(refs.clone()) {
            if let Err(e) = watcher.watch(&refs, RecursiveMode::Recursive) {
                log::warn!("surveillance de {} impossible : {e}", refs.display());
            }
        }
    } else {
        watcher
            .watch(&layout.root, RecursiveMode::Recursive)
            .map_err(|e| err!(Io, path).detail(e))?;
        // .git hors de la copie de travail (worktrees, --separate-git-dir).
        for dir in [&layout.git_dir, &layout.common_dir] {
            if !dir.starts_with(&layout.root) {
                if let Err(e) = watcher.watch(dir, RecursiveMode::Recursive) {
                    log::warn!("surveillance de {} impossible : {e}", dir.display());
                }
            }
        }
    }
    drop(guard);
    Ok(shared)
}

impl Watchers {
    pub fn watch(&self, app: &AppHandle, path: &str) -> Result<(), Error> {
        if self
            .0
            .lock()
            .map_err(|e| err!(Task).detail(e))?
            .contains_key(path)
        {
            return Ok(());
        }
        // Mise en place hors du verrou : sur un très gros dépôt elle peut durer, et `unwatch`
        // (changement d'onglet) ne doit pas l'attendre.
        let app = app.clone();
        let key = path.to_string();
        let shared = start(path, move || {
            let _ = app.emit(REPO_CHANGED, key.clone());
        })?;
        let mut watchers = self.0.lock().map_err(|e| err!(Task).detail(e))?;
        // Surveillance posée entre-temps par un autre appel : la nôtre s'arrête.
        watchers.entry(path.to_string()).or_insert(shared);
        Ok(())
    }

    pub fn unwatch(&self, path: &str) {
        if let Ok(mut watchers) = self.0.lock() {
            if let Some(shared) = watchers.remove(path) {
                // Arrête la surveillance même si un lot d'événements la tient encore.
                if let Ok(mut watcher) = shared.lock() {
                    watcher.take();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn fichiers_de_git_pertinents() {
        assert!(relevant_git_path(Path::new("HEAD")));
        assert!(relevant_git_path(Path::new("refs/heads/main")));
        assert!(relevant_git_path(Path::new("index")));
        assert!(!relevant_git_path(Path::new("index.lock")));
        assert!(!relevant_git_path(Path::new("objects/ab/cdef")));
        assert!(!relevant_git_path(Path::new("logs/HEAD")));
    }

    /// Surveillances inotify du processus (Linux).
    #[cfg(target_os = "linux")]
    fn inotify_watches() -> usize {
        let mut count = 0;
        for fd in std::fs::read_dir("/proc/self/fdinfo").unwrap().flatten() {
            if let Ok(info) = std::fs::read_to_string(fd.path()) {
                count += info
                    .lines()
                    .filter(|l| l.starts_with("inotify wd:"))
                    .count();
            }
        }
        count
    }

    fn wait_for(counter: &AtomicUsize, at_least: usize) -> bool {
        for _ in 0..60 {
            if counter.load(Ordering::SeqCst) >= at_least {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }

    /// Un seul test : les compteurs inotify sont ceux de tout le processus.
    #[test]
    #[cfg(target_os = "linux")]
    fn surveillance_sans_les_dossiers_ignores() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("depot");
        let repo = git2::Repository::init(&root).unwrap();
        std::fs::write(root.join(".gitignore"), "target/\nnode_modules/\n").unwrap();
        for i in 0..20 {
            std::fs::create_dir_all(root.join(format!("src/m{i}"))).unwrap();
        }
        for i in 0..400 {
            std::fs::create_dir_all(root.join(format!("target/debug/deps/d{i}"))).unwrap();
            std::fs::create_dir_all(root.join(format!("node_modules/p{i}/lib"))).unwrap();
        }
        drop(repo);

        let before = inotify_watches();
        let changes = Arc::new(AtomicUsize::new(0));
        let counter = changes.clone();
        let shared = start(root.to_str().unwrap(), move || {
            counter.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap();
        let watches = inotify_watches() - before;
        // Racine, src et ses 20 sous-dossiers, `.git` et ses références : pas les 2 000
        // dossiers ignorés.
        assert!(watches < 40, "{watches} surveillances");

        // Écriture dans un dossier ignoré : aucun rafraîchissement.
        std::fs::write(root.join("target/debug/deps/d1/out.o"), "x").unwrap();
        std::thread::sleep(Duration::from_millis(700));
        assert_eq!(changes.load(Ordering::SeqCst), 0);

        // Fichier suivi modifié : un rafraîchissement.
        std::fs::write(root.join("src/m3/lib.rs"), "fn f() {}").unwrap();
        assert!(wait_for(&changes, 1));

        // Nouveau dossier (créé avec son contenu) : surveillé à son tour.
        std::fs::create_dir_all(root.join("src/neuf/profond")).unwrap();
        assert!(wait_for(&changes, 2));
        std::thread::sleep(Duration::from_millis(100));
        let seen = changes.load(Ordering::SeqCst);
        std::fs::write(root.join("src/neuf/profond/a.rs"), "x").unwrap();
        assert!(wait_for(&changes, seen + 1));

        // Dossier supprimé puis recréé (changement de branche) : surveillé de nouveau.
        std::fs::remove_dir_all(root.join("src/neuf")).unwrap();
        assert!(wait_for(&changes, seen + 2));
        std::thread::sleep(Duration::from_millis(600));
        std::fs::create_dir_all(root.join("src/neuf/profond")).unwrap();
        std::thread::sleep(Duration::from_millis(600));
        let seen = changes.load(Ordering::SeqCst);
        std::fs::write(root.join("src/neuf/profond/b.rs"), "x").unwrap();
        assert!(wait_for(&changes, seen + 1));

        // Références (commit, fetch…) : un rafraîchissement.
        let seen = changes.load(Ordering::SeqCst);
        std::fs::create_dir_all(root.join(".git/refs/heads")).unwrap();
        std::fs::write(root.join(".git/refs/heads/feature"), "0".repeat(40)).unwrap();
        assert!(wait_for(&changes, seen + 1));
        // Simples lectures (rafraîchissement qui relit l'index, les références, les
        // fichiers) : rien, sinon les rafraîchissements boucleraient.
        std::thread::sleep(Duration::from_millis(500));
        let seen = changes.load(Ordering::SeqCst);
        let repo = git2::Repository::open(&root).unwrap();
        let _ = repo.statuses(None).unwrap();
        let _ = repo.references().unwrap().count();
        let _ = std::fs::read_to_string(root.join("src/m3/lib.rs")).unwrap();
        std::thread::sleep(Duration::from_millis(700));
        assert_eq!(changes.load(Ordering::SeqCst), seen);
        // Objets : rien.
        std::thread::sleep(Duration::from_millis(500));
        let seen = changes.load(Ordering::SeqCst);
        std::fs::create_dir_all(root.join(".git/objects/ab")).unwrap();
        std::fs::write(root.join(".git/objects/ab/cdef"), "x").unwrap();
        std::thread::sleep(Duration::from_millis(700));
        assert_eq!(changes.load(Ordering::SeqCst), seen);
        drop(shared);
    }

    /// Mesure sur un vrai dépôt : `GS_WATCH_REPO=<dépôt> cargo test -p gitsune --release
    /// mesure_surveillance -- --ignored --nocapture`.
    #[test]
    #[ignore]
    #[cfg(target_os = "linux")]
    fn mesure_surveillance() {
        let path = std::env::var("GS_WATCH_REPO").expect("GS_WATCH_REPO");
        let before = inotify_watches();
        let start_at = std::time::Instant::now();
        let shared = start(&path, || {}).unwrap();
        println!(
            "par dossier : {} surveillances en {:?}",
            inotify_watches() - before,
            start_at.elapsed()
        );
        drop(shared);
        std::thread::sleep(Duration::from_millis(200));
        let before = inotify_watches();
        let start_at = std::time::Instant::now();
        let mut watcher = notify::recommended_watcher(|_: notify::Result<Event>| {}).unwrap();
        watcher
            .watch(Path::new(&path), RecursiveMode::Recursive)
            .unwrap();
        println!(
            "récursif : {} surveillances en {:?}",
            inotify_watches() - before,
            start_at.elapsed()
        );
    }
}
