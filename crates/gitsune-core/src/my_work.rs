//! « Mon travail » : ce qui attend dans les dépôts récents, sans réseau ni statut de
//! fichiers. Branches locales avec des commits à pousser, et les vôtres jamais poussées
//! (ni fusionnées dans la branche principale), plus les remises en attente.

use git2::{BranchType, Oid, Repository};
use serde::{Deserialize, Serialize};

use crate::repo::open;
use crate::types::{HostedRepo, LastCommit};

/// Branche locale qui attend quelque chose de vous.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchWork {
    pub name: String,
    /// Branche suivie ; `None` : jamais poussée.
    pub upstream: Option<String>,
    /// Branche suivie supprimée sur le serveur.
    pub gone: bool,
    pub ahead: usize,
    pub behind: usize,
    /// Branche extraite dans la copie de travail.
    pub current: bool,
    pub last_commit: Option<LastCommit>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoWork {
    pub path: String,
    pub name: String,
    /// Dépôt illisible (dossier disparu…) : rien d'autre n'est rempli.
    pub missing: bool,
    pub branch: Option<String>,
    pub hosted: Option<HostedRepo>,
    pub branches: Vec<BranchWork>,
    pub stashes: usize,
}

/// Branches dont l'absence de branche suivie ne dit rien de vous (branche principale).
const MAIN_NAMES: [&str; 4] = ["main", "master", "develop", "trunk"];

/// Branche principale distante (`origin/HEAD`, sinon `origin/main`…), pour savoir si une
/// branche jamais poussée a déjà été fusionnée.
fn main_tip(repo: &Repository) -> Option<Oid> {
    let head = repo.find_reference("refs/remotes/origin/HEAD").ok();
    if let Some(target) = head.and_then(|r| r.resolve().ok()).and_then(|r| r.target()) {
        return Some(target);
    }
    MAIN_NAMES.iter().find_map(|name| {
        repo.find_reference(&format!("refs/remotes/origin/{name}"))
            .or_else(|_| repo.find_reference(&format!("refs/heads/{name}")))
            .ok()
            .and_then(|r| r.target())
    })
}

fn last_commit(commit: &git2::Commit<'_>) -> LastCommit {
    LastCommit {
        summary: commit
            .summary_bytes()
            .map(|s| String::from_utf8_lossy(s).into_owned())
            .unwrap_or_default(),
        time: commit.time().seconds(),
        author: String::from_utf8_lossy(commit.author().name_bytes()).into_owned(),
    }
}

fn repo_work(path: &str, emails: &[String]) -> RepoWork {
    let name = std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string());
    let mut out = RepoWork {
        path: path.to_string(),
        name,
        missing: true,
        branch: None,
        hosted: None,
        branches: Vec::new(),
        stashes: 0,
    };
    let Ok(repo) = open(path) else {
        return out;
    };
    out.missing = false;
    out.branch = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.shorthand().ok().map(str::to_string));
    // Remote principal (choisi, sinon `origin`, sinon le premier hébergé).
    out.hosted = crate::repo::remotes(&repo)
        .ok()
        .and_then(|remotes| crate::repo::main_hosted(&remotes).and_then(|r| r.hosted.clone()));
    out.stashes = repo.reflog("refs/stash").map(|r| r.len()).unwrap_or(0);

    // Adresses de l'utilisateur : celles des réglages, sinon `user.email` du dépôt.
    let mine: Vec<String> = if emails.is_empty() {
        repo.config()
            .and_then(|c| c.get_string("user.email"))
            .map(|e| vec![e.to_lowercase()])
            .unwrap_or_default()
    } else {
        emails.iter().map(|e| e.to_lowercase()).collect()
    };
    let main = main_tip(&repo);

    let Ok(branches) = repo.branches(Some(BranchType::Local)) else {
        return out;
    };
    for (branch, _) in branches.flatten() {
        let Some(name) = branch.name().ok().flatten().map(str::to_string) else {
            continue;
        };
        let Some(tip) = branch.get().target() else {
            continue;
        };
        let Ok(commit) = repo.find_commit(tip) else {
            continue;
        };
        let configured = repo
            .branch_upstream_name(&format!("refs/heads/{name}"))
            .ok()
            .and_then(|n| n.as_str().ok().map(str::to_string));
        let upstream = branch.upstream().ok();
        let current = branch.is_head();
        let mut work = BranchWork {
            name: name.clone(),
            upstream: upstream
                .as_ref()
                .and_then(|u| u.name().ok().flatten().map(str::to_string)),
            gone: configured.is_some() && upstream.is_none(),
            ahead: 0,
            behind: 0,
            current,
            last_commit: Some(last_commit(&commit)),
        };
        let keep = match upstream.as_ref().and_then(|u| u.get().target()) {
            Some(theirs) => {
                let (ahead, behind) = crate::history::ahead_behind(&repo, tip, theirs);
                work.ahead = ahead;
                work.behind = behind;
                ahead > 0
            }
            // Jamais poussée (ou branche suivie supprimée) : la vôtre, et pas déjà fusionnée.
            None => {
                let email = String::from_utf8_lossy(commit.author().email_bytes()).to_lowercase();
                let merged = main
                    .is_some_and(|m| m == tip || repo.graph_descendant_of(m, tip).unwrap_or(false));
                !MAIN_NAMES.contains(&name.as_str()) && mine.contains(&email) && !merged
            }
        };
        if keep {
            out.branches.push(work);
        }
    }
    // Branche courante d'abord, puis les plus récentes.
    out.branches.sort_by(|a, b| {
        (b.current, b.last_commit.as_ref().map(|c| c.time))
            .cmp(&(a.current, a.last_commit.as_ref().map(|c| c.time)))
    });

    out
}

/// Travail en attente dans chaque dépôt (plusieurs dépôts à la fois, dans l'ordre donné).
pub fn my_work(paths: &[String], emails: &[String]) -> Vec<RepoWork> {
    crate::stats::in_parallel(paths, |p| repo_work(p, emails))
}
