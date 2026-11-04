//! Pull requests de toute une organisation GitHub (ou d'un compte) : la liste de ses dépôts
//! avec leur nombre de pull requests ouvertes (une requête par centaine de dépôts), puis
//! les pull requests des seuls dépôts retenus (filtre de l'interface), regroupés par
//! requêtes GraphQL avec alias. Aucune requête par dépôt ni par pull request.
//!
//! Organisations et dépôts : requêtes propres à Gitsune, envoyées par le client GitHub du kit
//! (`GitHubApi::graphql`) ; pull requests des dépôts retenus : `open_pull_requests` du kit.

use bestiaire_connectors::github::RepoRef;
use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::github::{account_of, github, graphql};
use super::{parse_time, text, PullRequest, UnixTime};
use crate::accounts::Account;
use crate::kit;

/// Dépôt d'une organisation (archivés exclus).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrgRepo {
    pub name: String,
    pub private: bool,
    /// Pull requests ouvertes : les dépôts sans PR ne sont pas interrogés.
    pub open_prs: u64,
    pub pushed_at: UnixTime,
}

/// Dépôts d'une organisation, et le compte connecté (filtre « à relire par moi »).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrgRepos {
    pub owner: String,
    pub viewer: String,
    pub repos: Vec<OrgRepo>,
    /// Liste interrompue (plus de `MAX_REPO_PAGES` centaines de dépôts).
    pub truncated: bool,
}

/// Pull request ouverte, avec le dépôt où elle se trouve.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrgPullRequest {
    pub repo: String,
    #[serde(flatten)]
    pub pr: PullRequest,
}

/// Dépôt dont la lecture a échoué (droits, dépôt renommé…), avec l'erreur (traduite par
/// l'interface).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoFailure {
    pub repo: String,
    pub error: Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrgPullRequests {
    pub items: Vec<OrgPullRequest>,
    pub failed: Vec<RepoFailure>,
}

/// Au plus 50 000 dépôts (500 pages de 100).
const MAX_REPO_PAGES: usize = 500;
const OWNERS_QUERY: &str = r#"
query {
  viewer { login organizations(first: 100) { nodes { login } } }
}"#;

const REPOS_QUERY: &str = r#"
query($login: String!, $after: String) {
  viewer { login }
  repositoryOwner(login: $login) {
    login
    repositories(first: 100, after: $after, orderBy: {field: NAME, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes { name isPrivate isArchived pushedAt pullRequests(states: OPEN) { totalCount } }
    }
  }
}"#;

/// Messages d'erreur GraphQL d'une réponse, joints.
fn messages(reply: &bestiaire_connectors::github::Graphql) -> String {
    reply
        .errors
        .iter()
        .map(|e| e.message.as_str())
        .collect::<Vec<_>>()
        .join(" ; ")
}

/// Organisations du compte, et le compte lui-même (ses propres dépôts).
pub async fn owners(account: &Account, token: &str) -> Result<Vec<String>, Error> {
    let reply = graphql(account, token, OWNERS_QUERY, json!({})).await?;
    if reply.data.is_null() {
        return Err(err!(ProviderApi, account.host.clone()).detail(messages(&reply)));
    }
    let viewer = &reply.data["viewer"];
    let mut out: Vec<String> = viewer["organizations"]["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|o| text(&o["login"]))
        .collect();
    out.sort_by_key(|o| o.to_lowercase());
    if let Some(login) = text(&viewer["login"]) {
        out.push(login);
    }
    Ok(out)
}

/// Dépôts non archivés d'une organisation (ou d'un compte), par ordre alphabétique.
pub async fn repos(account: &Account, token: &str, owner: &str) -> Result<OrgRepos, Error> {
    let mut out = OrgRepos {
        owner: owner.to_string(),
        viewer: String::new(),
        repos: Vec::new(),
        truncated: false,
    };
    let mut after: Option<String> = None;
    for page in 0.. {
        if page == MAX_REPO_PAGES {
            out.truncated = true;
            break;
        }
        let reply = graphql(
            account,
            token,
            REPOS_QUERY,
            json!({ "login": owner, "after": after }),
        )
        .await?;
        let data = &reply.data;
        if data["repositoryOwner"].is_null() {
            return Err(err!(NotFound, owner).detail(messages(&reply)));
        }
        out.viewer = text(&data["viewer"]["login"]).unwrap_or_default();
        if let Some(login) = text(&data["repositoryOwner"]["login"]) {
            out.owner = login;
        }
        let connection = &data["repositoryOwner"]["repositories"];
        out.repos.extend(parse_repos(connection));
        if connection["pageInfo"]["hasNextPage"].as_bool() != Some(true) {
            break;
        }
        after = text(&connection["pageInfo"]["endCursor"]);
    }
    Ok(out)
}

fn parse_repos(connection: &Value) -> Vec<OrgRepo> {
    connection["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|n| n["isArchived"].as_bool() != Some(true))
        .filter_map(|n| {
            Some(OrgRepo {
                name: text(&n["name"])?,
                private: n["isPrivate"].as_bool().unwrap_or(false),
                open_prs: n["pullRequests"]["totalCount"].as_u64().unwrap_or(0),
                pushed_at: parse_time(&n["pushedAt"]),
            })
        })
        .collect()
}

/// Pull requests ouvertes des dépôts donnés (noms dans `owner`), les plus récemment
/// modifiées d'abord : requêtes à alias du kit (20 dépôts par requête, 3 à la fois). Un
/// dépôt illisible ne fait pas échouer les autres.
pub async fn pull_requests(
    account: &Account,
    token: &str,
    owner: &str,
    repos: &[String],
) -> Result<OrgPullRequests, Error> {
    let gh = account_of(account, token)?;
    let mut failed = Vec::new();
    let refs: Vec<RepoRef> = repos
        .iter()
        .filter_map(|name| match RepoRef::new(owner, name) {
            Ok(r) => Some(r),
            Err(e) => {
                failed.push(RepoFailure {
                    repo: name.clone(),
                    error: kit::error(e),
                });
                None
            }
        })
        .collect();
    let list = github()
        .open_pull_requests(&gh, &refs)
        .await
        .map_err(kit::error)?;
    // Le kit nomme les dépôts `propriétaire/nom` : l'écran d'une organisation, son seul nom.
    let short = |repo: String| match repo.split_once('/') {
        Some((_, name)) => name.to_string(),
        None => repo,
    };
    let items = list
        .items
        .into_iter()
        .map(|item| {
            Ok(OrgPullRequest {
                repo: short(item.repo),
                pr: kit::convert(item.pr)?,
            })
        })
        .collect::<Result<Vec<_>, Error>>()?;
    failed.extend(list.failed.into_iter().map(|f| RepoFailure {
        repo: short(f.repo),
        error: kit::error(f.error),
    }));
    failed.sort_by(|a, b| a.repo.cmp(&b.repo));
    Ok(OrgPullRequests { items, failed })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn depots_d_une_organisation() {
        let connection = json!({
            "nodes": [
                { "name": "equipe-api", "isPrivate": true, "isArchived": false,
                  "pushedAt": "2026-10-20T10:00:00Z", "pullRequests": { "totalCount": 3 } },
                { "name": "ancien", "isPrivate": false, "isArchived": true,
                  "pushedAt": null, "pullRequests": { "totalCount": 0 } }
            ]
        });
        let repos = parse_repos(&connection);
        assert_eq!(repos.len(), 1, "archivés exclus");
        assert_eq!(repos[0].name, "equipe-api");
        assert_eq!(repos[0].open_prs, 3);
        assert!(repos[0].private);
    }
}
