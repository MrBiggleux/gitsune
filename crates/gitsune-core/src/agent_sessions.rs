//! Sessions d'agents cloud retrouvées dans l'historique : Claude Code (sur le web) note
//! `Claude-Session: https://claude.ai/code/session_…` en pied de ses commits. Aucune API
//! publique ne liste ces sessions ; les commits poussés en gardent la trace.
//!
//! Parcours borné (les plus récents d'abord, toutes branches) : jamais tout l'historique.

use std::collections::HashMap;

use serde::Serialize;

use crate::error::Result;
use crate::repo;

/// Commits lus au plus (des plus récents aux plus anciens, toutes branches confondues).
pub const MAX_COMMITS: usize = 3_000;
/// Sessions renvoyées au plus.
const MAX_SESSIONS: usize = 50;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSessionTrace {
    /// Adresse de la session (claude.ai/code/session_…).
    pub url: String,
    /// Dernier commit de la session : résumé, identifiant, date, auteur.
    pub title: String,
    pub commit: String,
    pub time: i64,
    pub author: String,
    /// Commits de la session parmi ceux parcourus.
    pub commits: usize,
    /// Branches dont le sommet est un commit de la session.
    pub branches: Vec<String>,
}

/// Adresse de session d'un message de commit (ligne `Claude-Session:`).
pub fn session_url(message: &str) -> Option<&str> {
    message.lines().find_map(|line| {
        let value = line.trim().strip_prefix("Claude-Session:")?.trim();
        value.starts_with("https://").then_some(value)
    })
}

/// Sessions Claude Code des commits récents du dépôt, la plus récente d'abord.
pub fn claude_sessions(path: &str, max_commits: usize) -> Result<Vec<AgentSessionTrace>> {
    let git = repo::open(path)?;
    // Sommets des branches locales et distantes, et branche courante.
    let mut tips: HashMap<git2::Oid, Vec<String>> = HashMap::new();
    for reference in git.references()?.flatten() {
        let Ok(name) = reference.shorthand().map(str::to_string) else {
            continue;
        };
        if !(reference.is_branch() || reference.is_remote()) || name.ends_with("/HEAD") {
            continue;
        }
        if let Ok(commit) = reference.peel_to_commit() {
            tips.entry(commit.id()).or_default().push(name);
        }
    }
    let mut starts: Vec<git2::Oid> = tips.keys().copied().collect();
    starts.extend(git.head().ok().and_then(|h| h.target()));

    let mut sessions: Vec<AgentSessionTrace> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    // Parcours borné aux `max_commits` plus récents (jamais tout l'historique).
    for commit in crate::history::recent_commits(&git, starts, None, max_commits) {
        let id = commit.id();
        let Some(url) = commit.message().ok().and_then(session_url) else {
            continue;
        };
        let branches = tips.get(&id).cloned().unwrap_or_default();
        match index.get(url) {
            Some(&i) => {
                let session = &mut sessions[i];
                session.commits += 1;
                for branch in branches {
                    if !session.branches.contains(&branch) {
                        session.branches.push(branch);
                    }
                }
            }
            None => {
                index.insert(url.to_string(), sessions.len());
                sessions.push(AgentSessionTrace {
                    url: url.to_string(),
                    title: commit
                        .summary()
                        .ok()
                        .flatten()
                        .unwrap_or_default()
                        .to_string(),
                    commit: id.to_string(),
                    time: commit.time().seconds(),
                    author: commit.author().name().unwrap_or_default().to_string(),
                    commits: 1,
                    branches,
                });
            }
        }
    }
    sessions.truncate(MAX_SESSIONS);
    Ok(sessions)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn adresse_de_session() {
        let message = "feat: x\n\nCorps.\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n\
                       Claude-Session: https://claude.ai/code/session_01AbC\n";
        assert_eq!(
            session_url(message),
            Some("https://claude.ai/code/session_01AbC")
        );
        assert_eq!(
            session_url("fix: y\n\nClaude-Session: pas une adresse"),
            None
        );
        assert_eq!(session_url("fix: z"), None);
    }

    #[test]
    fn sessions_des_commits() {
        let dir = tempfile::tempdir().unwrap();
        let git = git2::Repository::init(dir.path()).unwrap();
        let sig = |t| git2::Signature::new("Claude", "c@a", &git2::Time::new(t, 0)).unwrap();
        let tree = {
            let mut index = git.index().unwrap();
            git.find_tree(index.write_tree().unwrap()).unwrap()
        };
        let mut parent: Option<git2::Commit> = None;
        let messages = [
            "init",
            "feat: a\n\nClaude-Session: https://claude.ai/code/session_A",
            "fix: b\n\nClaude-Session: https://claude.ai/code/session_B",
            "feat: c\n\nClaude-Session: https://claude.ai/code/session_A",
        ];
        for (i, message) in messages.iter().enumerate() {
            let parents: Vec<&git2::Commit> = parent.iter().collect();
            let s = sig(1_000 + i as i64);
            let id = git
                .commit(Some("HEAD"), &s, &s, message, &tree, &parents)
                .unwrap();
            parent = Some(git.find_commit(id).unwrap());
        }
        let path = dir.path().to_string_lossy().into_owned();
        let found = claude_sessions(&path, MAX_COMMITS).unwrap();
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].url, "https://claude.ai/code/session_A");
        assert_eq!(found[0].title, "feat: c");
        assert_eq!(found[0].commits, 2);
        assert!(found[0]
            .branches
            .iter()
            .any(|b| b == "main" || b == "master"));
        assert_eq!(found[1].commits, 1);
        assert!(found[1].branches.is_empty());
        // Parcours borné : seuls les commits les plus récents comptent.
        assert_eq!(claude_sessions(&path, 1).unwrap().len(), 1);
        assert!(Path::new(&path).exists());
    }
}
