//! Pull requests de toute une organisation GitHub (ou d'un compte) : la liste de ses dépôts
//! avec leur nombre de pull requests ouvertes (une requête par centaine de dépôts), puis
//! les pull requests des seuls dépôts retenus (filtre de l'interface), regroupés par
//! requêtes GraphQL avec alias. Aucune requête par dépôt ni par pull request.

use futures::stream::{self, StreamExt};
use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::github::{graphql, parse_pull_request};
use super::{check_status, net_error, parse_time, text, PullRequest, UnixTime};
use crate::accounts::Account;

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OrgPullRequests {
    pub items: Vec<OrgPullRequest>,
    /// Dépôts dont la lecture a échoué (droits, dépôt renommé…), avec l'erreur.
    pub failed: Vec<(String, String)>,
}

/// Au plus 50 000 dépôts (500 pages de 100).
const MAX_REPO_PAGES: usize = 500;
/// Dépôts par requête de pull requests (alias `r0`, `r1`…).
const REPO_BATCH: usize = 20;
/// Requêtes de pull requests en parallèle.
const PARALLEL: usize = 3;
/// Pull requests ouvertes lues par dépôt (les plus récentes).
const PRS_PER_REPO: usize = 30;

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

/// Champs d'une pull request pour la liste (plus légers que la vue d'un dépôt : l'état des
/// checks sans leur détail).
pub(super) const PR_FIELDS: &str = r#"
  id number title url isDraft state createdAt updatedAt additions deletions
  headRefName baseRefName reviewDecision
  author { login avatarUrl }
  comments { totalCount }
  latestReviews(first: 10) { nodes { state author { login avatarUrl } } }
  reviewRequests(first: 10) {
    nodes { requestedReviewer { ... on User { login avatarUrl } ... on Team { name } } }
  }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
"#;

pub(super) async fn post(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    body: Value,
) -> Result<Value, Error> {
    let response = client
        .post(graphql(account))
        .bearer_auth(token)
        .json(&body)
        .send()
        .await
        .map_err(net_error)?;
    check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)
}

/// Messages d'erreur GraphQL (une réponse peut contenir des données et des erreurs).
fn errors(body: &Value) -> Vec<(Option<String>, String)> {
    body["errors"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|e| {
            let alias = e["path"][0].as_str().map(str::to_string);
            (alias, text(&e["message"]).unwrap_or_default())
        })
        .collect()
}

/// Organisations du compte, et le compte lui-même (ses propres dépôts).
pub async fn owners(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<String>, Error> {
    let body = post(client, account, token, json!({ "query": OWNERS_QUERY })).await?;
    if body["data"].is_null() {
        let message = errors(&body)
            .into_iter()
            .map(|(_, m)| m)
            .collect::<Vec<_>>();
        return Err(err!(ProviderApi, account.host.clone()).detail(message.join(" ; ")));
    }
    let viewer = &body["data"]["viewer"];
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
pub async fn repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    owner: &str,
) -> Result<OrgRepos, Error> {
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
        let body = post(
            client,
            account,
            token,
            json!({ "query": REPOS_QUERY, "variables": { "login": owner, "after": after } }),
        )
        .await?;
        let data = &body["data"];
        if data["repositoryOwner"].is_null() {
            let message = errors(&body)
                .into_iter()
                .map(|(_, m)| m)
                .collect::<Vec<_>>();
            return Err(err!(NotFound, owner).detail(message.join(" ; ")));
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

/// Nom de dépôt sûr dans une requête GraphQL (lettres, chiffres, `.`, `_`, `-`, comme
/// GitHub l'impose) : écrit tel quel entre guillemets.
fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 100
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// Requête des pull requests ouvertes d'un lot de dépôts (un alias par dépôt).
fn batch_query(repos: &[String]) -> String {
    let fields: String = repos
        .iter()
        .enumerate()
        .map(|(i, name)| {
            format!(
                "r{i}: repository(owner: $owner, name: \"{name}\") {{ pullRequests(states: OPEN, first: {PRS_PER_REPO}, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{ nodes {{ {PR_FIELDS} }} }} }}\n"
            )
        })
        .collect();
    format!("query($owner: String!) {{\n{fields}}}")
}

/// Pull requests ouvertes des dépôts donnés, les plus récemment modifiées d'abord.
pub async fn pull_requests(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    owner: &str,
    repos: &[String],
) -> Result<OrgPullRequests, Error> {
    let mut failed: Vec<(String, String)> = Vec::new();
    let names: Vec<String> = repos
        .iter()
        .filter(|name| {
            let ok = safe_name(name);
            if !ok {
                failed.push(((*name).clone(), "nom de dépôt invalide".into()));
            }
            ok
        })
        .cloned()
        .collect();
    let batches: Vec<Vec<String>> = names.chunks(REPO_BATCH).map(|c| c.to_vec()).collect();
    // Astuce Rust : `buffer_unordered` lance au plus `PARALLEL` requêtes à la fois.
    let results: Vec<(Vec<String>, Result<Value, Error>)> = stream::iter(batches)
        .map(|batch| async move {
            let body = json!({ "query": batch_query(&batch), "variables": { "owner": owner } });
            let result = post(client, account, token, body).await;
            (batch, result)
        })
        .buffer_unordered(PARALLEL)
        .collect()
        .await;
    let mut items = Vec::new();
    for (batch, result) in results {
        let body = match result {
            Ok(body) => body,
            Err(e) => {
                let message = e.detail.clone().unwrap_or_else(|| format!("{:?}", e.code));
                failed.extend(batch.into_iter().map(|name| (name, message.clone())));
                continue;
            }
        };
        let errors = errors(&body);
        for (i, name) in batch.into_iter().enumerate() {
            let alias = format!("r{i}");
            let node = &body["data"][&alias];
            if node.is_null() {
                let message = errors
                    .iter()
                    .find(|(a, _)| a.as_deref() == Some(alias.as_str()))
                    .map(|(_, m)| m.clone())
                    .unwrap_or_else(|| "dépôt introuvable".into());
                failed.push((name, message));
                continue;
            }
            items.extend(
                node["pullRequests"]["nodes"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|n| OrgPullRequest {
                        repo: name.clone(),
                        pr: parse_pull_request(n),
                    }),
            );
        }
    }
    items.sort_by_key(|item| std::cmp::Reverse(item.pr.updated_at));
    failed.sort();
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

    #[test]
    fn requete_groupee() {
        let query = batch_query(&["a".into(), "b.c".into()]);
        assert!(query.starts_with("query($owner: String!)"));
        assert!(query.contains("r0: repository(owner: $owner, name: \"a\")"));
        assert!(query.contains("r1: repository(owner: $owner, name: \"b.c\")"));
        assert!(safe_name("equipe-api_v2.0"));
        assert!(!safe_name("a\") { x }"));
        assert!(!safe_name(""));
    }
}
