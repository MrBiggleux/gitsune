//! Moteur Git de Gitsune : libgit2 embarqué, sans dépendance à Tauri (testable seul).
//!
//! Les fonctions publiques prennent le chemin du dépôt et l'ouvrent à chaque appel
//! (`git2::Repository` n'est pas partageable entre fils ; l'ouverture est peu coûteuse).

// En premier : les macros `bail!` et `err!` servent à tous les modules.
#[macro_use]
pub mod error;
pub mod agent_sessions;
pub mod ai;
pub mod assist;
pub mod attributes;
pub mod blame;
pub mod compare;
mod config_text;
pub mod conflicts;
pub mod deploy_rules;
pub mod diff;
pub mod explorer;
pub mod external;
pub mod flow;
pub mod gitignore;
pub mod history;
pub mod hooks;
pub mod hosted;
pub mod identity;
pub mod index;
pub mod index_refresh;
pub mod interactive;
pub mod lfs;
pub mod mcp;
pub mod mcp_bridge;
pub mod media;
pub mod mentions;
pub mod merge_tool;
pub mod merged;
pub mod my_work;
pub mod ops;
pub mod ownership;
pub mod personal_skills;
pub mod pr_diff;
pub mod readme;
pub mod registry;
pub mod remote;
pub mod repair;
pub mod repo;
pub mod repo_settings;
pub mod repo_sources;
pub mod repo_stats;
pub mod rules;
pub mod signing;
pub mod sources;
pub mod ssh;
pub mod stash;
pub mod stats;
pub mod submodule;
pub mod transfer;
pub mod types;
pub mod user_env;
pub mod workspace;
pub mod worktree;

pub use error::{Error, ErrorCode, Result};
pub use lfs::GitRuntime;
pub use remote::{CredentialProvider, NoCredentials, Progress};

#[cfg(test)]
mod tests;

/// Tests : la configuration Git système de la machine est ignorée (Git pour Windows y
/// active `core.autocrlf`, qui changerait les fins de ligne des fichiers extraits). Appelé
/// par les assistants qui créent les dépôts de test ; une seule fois par processus.
#[cfg(test)]
pub(crate) fn isolate_test_config() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let empty = std::env::temp_dir().join("gitsune-tests-sans-config-systeme");
        let _ = std::fs::create_dir_all(&empty);
        // SAFETY: réglage global de libgit2, fait une seule fois, avant toute lecture de
        // configuration par les tests de ce processus (appelé en tête de chaque assistant).
        unsafe {
            let _ = git2::opts::set_search_path(git2::ConfigLevel::System, &empty);
        }
    });
}
