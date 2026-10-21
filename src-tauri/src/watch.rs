//! Surveillance des dépôts ouverts : l'interface est prévenue (`gitsune://repo-changed`)
//! quand la copie de travail ou l'état Git changent.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use gitsune_core::{err, Error};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use tauri::{AppHandle, Emitter};

pub const REPO_CHANGED: &str = "gitsune://repo-changed";

#[derive(Default)]
pub struct Watchers(Mutex<HashMap<String, Debouncer<RecommendedWatcher>>>);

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

/// Le changement mérite un rafraîchissement : dans `.git`, seulement les fichiers d'état ;
/// ailleurs, seulement les fichiers non ignorés par .gitignore.
fn relevant(root: &Path, git_dir: &Path, path: &Path, repo: Option<&git2::Repository>) -> bool {
    if let Ok(relative) = path.strip_prefix(git_dir) {
        return relevant_git_path(relative);
    }
    let Ok(relative) = path.strip_prefix(root) else {
        return false;
    };
    match repo {
        Some(repo) => !repo.is_path_ignored(relative).unwrap_or(false),
        None => true,
    }
}

impl Watchers {
    pub fn watch(&self, app: &AppHandle, path: &str) -> Result<(), Error> {
        let mut watchers = self.0.lock().map_err(|e| err!(Task).detail(e))?;
        if watchers.contains_key(path) {
            return Ok(());
        }
        let root = PathBuf::from(path);
        let git_dir = git2::Repository::open(&root)
            .map(|r| r.path().to_path_buf())
            .unwrap_or_else(|_| root.join(".git"));
        let app = app.clone();
        let key = path.to_string();
        let (root2, git_dir2) = (root.clone(), git_dir.clone());
        let mut debouncer = new_debouncer(
            Duration::from_millis(400),
            move |result: DebounceEventResult| {
                let Ok(events) = result else {
                    return;
                };
                let repo = git2::Repository::open(&root2).ok();
                if events
                    .iter()
                    .any(|e| relevant(&root2, &git_dir2, &e.path, repo.as_ref()))
                {
                    let _ = app.emit(REPO_CHANGED, key.clone());
                }
            },
        )
        .map_err(|e| err!(Io, path).detail(e))?;
        debouncer
            .watcher()
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|e| err!(Io, path).detail(e))?;
        // .git hors de la copie de travail (worktrees, --separate-git-dir).
        if !git_dir.starts_with(&root) {
            let _ = debouncer
                .watcher()
                .watch(&git_dir, RecursiveMode::Recursive);
        }
        watchers.insert(path.to_string(), debouncer);
        Ok(())
    }

    pub fn unwatch(&self, path: &str) {
        if let Ok(mut watchers) = self.0.lock() {
            watchers.remove(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fichiers_de_git_pertinents() {
        assert!(relevant_git_path(Path::new("HEAD")));
        assert!(relevant_git_path(Path::new("refs/heads/main")));
        assert!(relevant_git_path(Path::new("index")));
        assert!(!relevant_git_path(Path::new("index.lock")));
        assert!(!relevant_git_path(Path::new("objects/ab/cdef")));
        assert!(!relevant_git_path(Path::new("logs/HEAD")));
    }
}
