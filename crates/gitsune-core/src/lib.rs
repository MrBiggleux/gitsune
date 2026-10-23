//! Moteur Git de Gitsune : libgit2 embarqué, sans dépendance à Tauri (testable seul).
//!
//! Les fonctions publiques prennent le chemin du dépôt et l'ouvrent à chaque appel
//! (`git2::Repository` n'est pas partageable entre fils ; l'ouverture est peu coûteuse).

// En premier : les macros `bail!` et `err!` servent à tous les modules.
#[macro_use]
pub mod error;
pub mod ai;
pub mod attributes;
pub mod conflicts;
pub mod diff;
pub mod flow;
pub mod gitignore;
pub mod history;
pub mod hooks;
pub mod hosted;
pub mod identity;
pub mod index;
pub mod lfs;
pub mod media;
pub mod mentions;
pub mod merged;
pub mod ops;
pub mod ownership;
pub mod remote;
pub mod repo;
pub mod repo_settings;
pub mod repo_sources;
pub mod repo_stats;
pub mod signing;
pub mod sources;
pub mod ssh;
pub mod stash;
pub mod stats;
pub mod submodule;
pub mod types;
pub mod workspace;

pub use error::{Error, ErrorCode, Result};
pub use lfs::GitRuntime;
pub use remote::{CredentialProvider, NoCredentials, Progress};

#[cfg(test)]
mod tests;
