//! Transfert des réglages vers une autre machine : instantané des dépôts connus (remotes,
//! branche, paramètres propres au dépôt), pour les recloner et les reconfigurer à l'import.

use std::path::Path;

use git2::Repository;
use serde::{Deserialize, Serialize};

use crate::repo::strings;
use crate::repo_settings::local_settings;
use crate::types::RepoSettings;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteEntry {
    pub name: String,
    pub url: String,
}

/// Ce qu'un export retient d'un dépôt.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSnapshot {
    pub path: String,
    /// Faux : dossier absent ou qui n'est plus un dépôt (rien d'autre n'est lu).
    pub exists: bool,
    /// `origin` d'abord, puis les autres par ordre alphabétique.
    pub remotes: Vec<RemoteEntry>,
    /// Branche extraite (`None` : HEAD détachée ou dépôt vide).
    pub branch: Option<String>,
    /// Niveau du dépôt seulement (les règles communes et des espaces voyagent à part).
    pub settings: Option<RepoSettings>,
    pub inherit: bool,
}

/// Instantané d'un dépôt : aucune lecture de l'historique, seulement sa configuration.
pub fn snapshot(path: &str) -> RepoSnapshot {
    let missing = RepoSnapshot {
        path: path.to_string(),
        exists: false,
        remotes: Vec::new(),
        branch: None,
        settings: None,
        inherit: true,
    };
    if !Path::new(path).exists() {
        return missing;
    }
    let Ok(repo) = Repository::open(path) else {
        return missing;
    };
    let mut remotes: Vec<RemoteEntry> = repo
        .remotes()
        .map(|names| strings(&names))
        .unwrap_or_default()
        .into_iter()
        .filter_map(|name| {
            // Sans identifiants (`https://moi:jeton@…`) : le fichier est fait pour circuler.
            let url = crate::sources::sanitize(repo.find_remote(&name).ok()?.url().ok()?);
            Some(RemoteEntry { name, url })
        })
        .collect();
    remotes.sort_by(|a, b| (a.name != "origin", &a.name).cmp(&(b.name != "origin", &b.name)));
    let branch = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.shorthand().ok().map(str::to_string));
    let (settings, inherit) = match local_settings(&repo) {
        Ok((settings, inherit)) => (Some(settings), inherit),
        Err(e) => {
            log::warn!("paramètres de {path} illisibles : {e}");
            (None, true)
        }
    };
    RepoSnapshot {
        path: path.to_string(),
        exists: true,
        remotes,
        branch,
        settings,
        inherit,
    }
}

/// Instantanés de plusieurs dépôts, lus en parallèle (chaque lecture touche le disque).
pub fn snapshots(paths: &[String]) -> Vec<RepoSnapshot> {
    let workers = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(1, 8);
    let chunk = paths.len().div_ceil(workers).max(1);
    std::thread::scope(|scope| {
        let handles: Vec<_> = paths
            .chunks(chunk)
            .map(|part| scope.spawn(move || part.iter().map(|p| snapshot(p)).collect::<Vec<_>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    })
}
