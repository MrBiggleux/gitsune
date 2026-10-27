//! GitHub (github.com et GitHub Enterprise Server) : REST pour le compte et les dépôts,
//! GraphQL pour les pull requests (revues et checks en une seule requête).

use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::{err, Error};
use serde_json::{json, Value};

use super::{
    check_status, net_error, parse_time, text, AvatarRequest, AvatarResult, CheckRun, CheckState,
    PrFilter, PullRequest, RemoteRepo, ReviewState, Reviewer,
};
use crate::accounts::{Account, AccountCheck};

pub(super) fn api(account: &Account) -> String {
    if account.host == "github.com" {
        "https://api.github.com".into()
    } else {
        format!("https://{}/api/v3", account.host)
    }
}

pub(super) fn graphql(account: &Account) -> String {
    if account.host == "github.com" {
        "https://api.github.com/graphql".into()
    } else {
        format!("https://{}/api/graphql", account.host)
    }
}

pub(super) async fn get(client: &reqwest::Client, url: &str, token: &str) -> Result<Value, Error> {
    let response = client
        .get(url)
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(net_error)?;
    check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)
}

/// Portées du jeton classique utilisées par Gitsune : dépôts, workflows (pousser un fichier
/// de `.github/workflows`), organisations et projets des issues en lecture, clés SSH (ajout
/// depuis Réglages › Clés SSH). Les mêmes que celles pré-cochées par l'interface
/// (`GITHUB_SCOPES`, AccountsDialog.tsx).
pub(crate) const SCOPES: [&str; 5] = [
    "repo",
    "workflow",
    "read:org",
    "read:project",
    "write:public_key",
];

/// Portées de `wanted` absentes de `granted` (en-tête `X-OAuth-Scopes`), en tenant compte des
/// portées qui en incluent d'autres : `admin:org` ou `write:org` donnent `read:org`,
/// `project` donne `read:project`, `admin:public_key` donne `write:public_key`…
pub(crate) fn missing_scopes(granted: &str, wanted: &[&str]) -> Vec<String> {
    let granted: Vec<&str> = granted.split(',').map(str::trim).collect();
    let covered = |scope: &str| {
        granted.contains(&scope)
            || match scope.split_once(':') {
                Some(("read", base)) => {
                    ["write", "admin"]
                        .iter()
                        .any(|level| granted.contains(&format!("{level}:{base}").as_str()))
                        || granted.contains(&base)
                }
                Some(("write", base)) => granted.contains(&format!("admin:{base}").as_str()),
                _ => false,
            }
    };
    wanted
        .iter()
        .filter(|scope| !covered(scope))
        .map(|scope| scope.to_string())
        .collect()
}

pub async fn check(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<AccountCheck, Error> {
    let response = client
        .get(format!("{}/user", api(account)))
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(net_error)?;
    let response = check_status(response).await?;
    // Jeton classique (ou OAuth) seulement : un jeton à granularité fine n'envoie pas
    // l'en-tête, ses droits ne se lisent pas ici.
    let scopes = response
        .headers()
        .get("x-oauth-scopes")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let user: Value = response.json().await.map_err(net_error)?;
    Ok(parse_user(&user, scopes.as_deref()))
}

/// Profil de `GET /user` et portées du jeton classique (`X-OAuth-Scopes`, absent pour un
/// jeton à granularité fine). `email` : l'adresse publique du profil, `null` si elle est
/// privée.
pub(crate) fn parse_user(user: &Value, scopes: Option<&str>) -> AccountCheck {
    AccountCheck {
        ok: true,
        username: text(&user["login"]),
        name: text(&user["name"]).filter(|n| !n.is_empty()),
        avatar_url: text(&user["avatar_url"]),
        email: text(&user["email"]).filter(|e| !e.is_empty()),
        error: None,
        missing_scopes: scopes
            .map(|granted| missing_scopes(granted, &SCOPES))
            .unwrap_or_default(),
    }
}

/// Pages de 100 dépôts lues au plus (5 000 dépôts : grandes organisations comprises).
const REPO_PAGES: u32 = 50;
/// Pages lues en parallèle.
const REPO_PARALLEL: u32 = 4;

fn remote_repo(account: &Account, r: &Value) -> RemoteRepo {
    RemoteRepo {
        account_id: account.id.clone(),
        provider: ProviderKind::Github,
        full_name: text(&r["full_name"]).unwrap_or_default(),
        name: text(&r["name"]).unwrap_or_default(),
        owner: text(&r["owner"]["login"]).unwrap_or_default(),
        description: text(&r["description"]),
        https_url: text(&r["clone_url"]).unwrap_or_default(),
        ssh_url: text(&r["ssh_url"]),
        web_url: text(&r["html_url"]).unwrap_or_default(),
        private: r["private"].as_bool().unwrap_or(false),
        fork: r["fork"].as_bool().unwrap_or(false),
        default_branch: text(&r["default_branch"]),
        language: text(&r["language"]),
        updated_at: Some(parse_time(&r["pushed_at"])).filter(|t| *t > 0),
    }
}

/// Dépôts accessibles au compte (les siens, ceux de ses organisations), par pages de 100
/// lues `REPO_PARALLEL` à la fois : une organisation de 1 300 dépôts se lit en 4 vagues
/// au lieu de 14 requêtes l'une après l'autre.
pub async fn repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<RemoteRepo>, Error> {
    let page = |n: u32| async move {
        let url = format!(
            "{}/user/repos?per_page=100&sort=updated&page={n}",
            api(account)
        );
        get(client, &url, token).await
    };
    let mut out = Vec::new();
    let mut next = 1;
    while next <= REPO_PAGES {
        let wave: Vec<u32> = (next..(next + REPO_PARALLEL).min(REPO_PAGES + 1)).collect();
        next += REPO_PARALLEL;
        // Pages d'une vague dans l'ordre (tri « mis à jour récemment » conservé).
        let pages = futures::future::join_all(wave.iter().map(|n| page(*n))).await;
        let mut last = false;
        for items in pages {
            let items = items?;
            let items = items.as_array().map(Vec::as_slice).unwrap_or_default();
            out.extend(items.iter().map(|r| remote_repo(account, r)));
            last |= items.len() < 100;
        }
        if last {
            break;
        }
    }
    Ok(out)
}

const PR_QUERY: &str = r#"
query($owner: String!, $name: String!, $states: [PullRequestState!]) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: $states, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes {
        id number title url isDraft state createdAt updatedAt additions deletions
        headRefName baseRefName reviewDecision
        author { login avatarUrl }
        comments { totalCount }
        latestReviews(first: 20) { nodes { state author { login avatarUrl } } }
        reviewRequests(first: 20) {
          nodes { requestedReviewer { ... on User { login avatarUrl } ... on Team { name } } }
        }
        commits(last: 1) {
          nodes { commit { statusCheckRollup {
            state
            contexts(first: 50) { nodes {
              __typename
              ... on CheckRun { name conclusion status detailsUrl }
              ... on StatusContext { context state targetUrl }
            } }
          } } }
        }
      }
    }
  }
}"#;

fn review_state(value: &str) -> ReviewState {
    match value {
        "APPROVED" => ReviewState::Approved,
        "CHANGES_REQUESTED" => ReviewState::ChangesRequested,
        "REVIEW_REQUIRED" => ReviewState::ReviewRequired,
        "COMMENTED" => ReviewState::Commented,
        _ => ReviewState::None,
    }
}

fn rollup_state(value: &str) -> CheckState {
    match value {
        "SUCCESS" => CheckState::Success,
        "FAILURE" | "ERROR" => CheckState::Failure,
        "PENDING" | "EXPECTED" => CheckState::Pending,
        "" => CheckState::None,
        _ => CheckState::Neutral,
    }
}

fn check_run(node: &Value) -> CheckRun {
    if node["__typename"] == "StatusContext" {
        return CheckRun {
            name: text(&node["context"]).unwrap_or_default(),
            state: rollup_state(node["state"].as_str().unwrap_or("")),
            url: text(&node["targetUrl"]),
        };
    }
    let state = if node["status"].as_str() != Some("COMPLETED") {
        CheckState::Pending
    } else {
        match node["conclusion"].as_str().unwrap_or("") {
            "SUCCESS" => CheckState::Success,
            "NEUTRAL" | "SKIPPED" | "STALE" => CheckState::Neutral,
            _ => CheckState::Failure,
        }
    };
    CheckRun {
        name: text(&node["name"]).unwrap_or_default(),
        state,
        url: text(&node["detailsUrl"]),
    }
}

/// Convertit un nœud GraphQL en pull request.
pub(crate) fn parse_pull_request(n: &Value) -> PullRequest {
    let mut reviewers: Vec<Reviewer> = n["latestReviews"]["nodes"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|r| Reviewer {
                    name: text(&r["author"]["login"]).unwrap_or_default(),
                    avatar_url: text(&r["author"]["avatarUrl"]),
                    state: review_state(r["state"].as_str().unwrap_or("")),
                })
                .collect()
        })
        .unwrap_or_default();
    for r in n["reviewRequests"]["nodes"]
        .as_array()
        .into_iter()
        .flatten()
    {
        let who = &r["requestedReviewer"];
        let name = text(&who["login"]).or_else(|| text(&who["name"]));
        if let Some(name) = name {
            if !reviewers.iter().any(|x| x.name == name) {
                reviewers.push(Reviewer {
                    name,
                    avatar_url: text(&who["avatarUrl"]),
                    state: ReviewState::ReviewRequired,
                });
            }
        }
    }
    let review = match n["reviewDecision"].as_str() {
        Some(decision) => review_state(decision),
        None if reviewers.iter().any(|r| r.state == ReviewState::Commented) => {
            ReviewState::Commented
        }
        None => ReviewState::None,
    };
    let rollup = &n["commits"]["nodes"][0]["commit"]["statusCheckRollup"];
    let check_runs: Vec<CheckRun> = rollup["contexts"]["nodes"]
        .as_array()
        .map(|a| a.iter().map(check_run).collect())
        .unwrap_or_default();
    PullRequest {
        id: text(&n["id"]).unwrap_or_default(),
        number: n["number"].as_u64().unwrap_or(0),
        title: text(&n["title"]).unwrap_or_default(),
        author: text(&n["author"]["login"]).unwrap_or_else(|| "fantôme".into()),
        author_avatar: text(&n["author"]["avatarUrl"]),
        source_branch: text(&n["headRefName"]).unwrap_or_default(),
        target_branch: text(&n["baseRefName"]).unwrap_or_default(),
        url: text(&n["url"]).unwrap_or_default(),
        draft: n["isDraft"].as_bool().unwrap_or(false),
        state: match n["state"].as_str() {
            Some("MERGED") => "merged",
            Some("CLOSED") => "closed",
            _ => "open",
        }
        .into(),
        review,
        reviewers,
        checks: rollup_state(rollup["state"].as_str().unwrap_or("")),
        check_runs,
        comments: n["comments"]["totalCount"].as_u64().unwrap_or(0),
        additions: n["additions"].as_u64(),
        deletions: n["deletions"].as_u64(),
        created_at: parse_time(&n["createdAt"]),
        updated_at: parse_time(&n["updatedAt"]),
    }
}

pub async fn pull_requests(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    filter: PrFilter,
) -> Result<Vec<PullRequest>, Error> {
    let states = match filter {
        PrFilter::Open => json!(["OPEN"]),
        PrFilter::Closed => json!(["CLOSED", "MERGED"]),
        PrFilter::All => json!(["OPEN", "CLOSED", "MERGED"]),
    };
    let response = client
        .post(graphql(account))
        .bearer_auth(token)
        .json(&json!({
            "query": PR_QUERY,
            "variables": { "owner": hosted.owner, "name": hosted.name, "states": states },
        }))
        .send()
        .await
        .map_err(net_error)?;
    let body: Value = check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)?;
    if let Some(errors) = body["errors"].as_array().filter(|e| !e.is_empty()) {
        let message = errors
            .iter()
            .filter_map(|e| e["message"].as_str())
            .collect::<Vec<_>>()
            .join(" ; ");
        return Err(err!(ProviderApi, account.host.clone()).detail(message));
    }
    Ok(body["data"]["repository"]["pullRequests"]["nodes"]
        .as_array()
        .map(|nodes| nodes.iter().map(parse_pull_request).collect())
        .unwrap_or_default())
}

/// Commits demandés par requête GraphQL (alias `c0`, `c1`… dans une seule requête).
const AVATAR_BATCH: usize = 50;

/// Avatars des auteurs : le compte GitHub lié à l'adresse d'un commit (`author.user`).
pub async fn avatars(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    requests: &[AvatarRequest],
) -> Result<Vec<AvatarResult>, Error> {
    let mut out = Vec::new();
    for batch in requests.chunks(AVATAR_BATCH) {
        let fields: String = batch
            .iter()
            .enumerate()
            .filter(|(_, r)| r.sha.chars().all(|c| c.is_ascii_hexdigit()))
            .map(|(i, r)| {
                format!(
                    "c{i}: object(oid: \"{}\") {{ ... on Commit {{ author {{ user {{ avatarUrl(size: 96) }} }} }} }}\n",
                    r.sha
                )
            })
            .collect();
        let query = format!(
            "query($owner: String!, $name: String!) {{ repository(owner: $owner, name: $name) {{ {fields} }} }}"
        );
        let response = client
            .post(graphql(account))
            .bearer_auth(token)
            .json(&json!({
                "query": query,
                "variables": { "owner": hosted.owner, "name": hosted.name },
            }))
            .send()
            .await
            .map_err(net_error)?;
        let body: Value = check_status(response)
            .await?
            .json()
            .await
            .map_err(net_error)?;
        let repository = &body["data"]["repository"];
        for (i, request) in batch.iter().enumerate() {
            let url = repository[format!("c{i}")]["author"]["user"]["avatarUrl"]
                .as_str()
                .map(str::to_string);
            out.push(AvatarResult {
                email: request.email.clone(),
                url,
            });
        }
    }
    Ok(out)
}

pub async fn upload_key(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    title: &str,
    key: &str,
) -> Result<(), Error> {
    let response = client
        .post(format!("{}/user/keys", api(account)))
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .json(&json!({ "title": title, "key": key }))
        .send()
        .await
        .map_err(net_error)?;
    // GitHub répond 404 (et non 403) quand le jeton n'a pas la portée `write:public_key`.
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(err!(MissingScope, "write:public_key"));
    }
    check_status(response).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Formes réelles de `GET /user` : jeton classique (en-tête des portées) avec une adresse
    /// publique, puis jeton à granularité fine (sans en-tête) au profil privé.
    #[test]
    fn verification_du_compte() {
        let classic = parse_user(
            &json!({
                "login": "MrBiggleux", "name": "Sylvain", "email": "moi@exemple.fr",
                "avatar_url": "https://avatars.githubusercontent.com/u/25501848?v=4"
            }),
            Some("repo, read:org, workflow"),
        );
        assert!(classic.ok);
        assert_eq!(classic.username.as_deref(), Some("MrBiggleux"));
        assert_eq!(classic.email.as_deref(), Some("moi@exemple.fr"));
        assert_eq!(classic.missing_scopes, ["read:project", "write:public_key"]);
        let fine = parse_user(
            &json!({ "login": "MrBiggleux", "name": null, "email": null, "avatar_url": "a" }),
            None,
        );
        assert_eq!(fine.name, None);
        assert_eq!(fine.email, None);
        assert!(fine.missing_scopes.is_empty());
    }

    #[test]
    fn scopes() {
        let all = "repo, workflow, read:org, read:project, write:public_key";
        assert!(missing_scopes(all, &SCOPES).is_empty());
        // Portées qui en incluent d'autres.
        assert!(missing_scopes(
            "repo, workflow, admin:org, project, admin:public_key",
            &SCOPES
        )
        .is_empty());
        assert_eq!(
            missing_scopes("repo, workflow, read:org, read:project", &SCOPES),
            ["write:public_key"]
        );
        assert_eq!(
            missing_scopes("read:public_key, repo", &["write:public_key", "read:org"]),
            ["write:public_key", "read:org"]
        );
        assert_eq!(missing_scopes("", &["repo"]), ["repo"]);
    }

    #[test]
    fn pull_request_graphql() {
        let node = json!({
            "id": "PR_1", "number": 42, "title": "Ajoute le graphe", "url": "https://github.com/a/b/pull/42",
            "isDraft": false, "state": "OPEN", "createdAt": "2026-10-01T10:00:00Z",
            "updatedAt": "2026-10-02T10:00:00Z", "additions": 120, "deletions": 8,
            "headRefName": "feature/graphe", "baseRefName": "main", "reviewDecision": "CHANGES_REQUESTED",
            "author": { "login": "alice", "avatarUrl": "https://avatars/alice" },
            "comments": { "totalCount": 3 },
            "latestReviews": { "nodes": [
                { "state": "CHANGES_REQUESTED", "author": { "login": "bob", "avatarUrl": null } }
            ] },
            "reviewRequests": { "nodes": [
                { "requestedReviewer": { "login": "carole", "avatarUrl": null } },
                { "requestedReviewer": { "name": "equipe-web" } }
            ] },
            "commits": { "nodes": [ { "commit": { "statusCheckRollup": {
                "state": "FAILURE",
                "contexts": { "nodes": [
                    { "__typename": "CheckRun", "name": "build", "conclusion": "SUCCESS", "status": "COMPLETED", "detailsUrl": "u1" },
                    { "__typename": "CheckRun", "name": "tests", "conclusion": null, "status": "IN_PROGRESS", "detailsUrl": null },
                    { "__typename": "CheckRun", "name": "lint", "conclusion": "FAILURE", "status": "COMPLETED", "detailsUrl": null },
                    { "__typename": "StatusContext", "context": "ci/legacy", "state": "SUCCESS", "targetUrl": "u2" }
                ] }
            } } } ] }
        });
        let pr = parse_pull_request(&node);
        assert_eq!(pr.number, 42);
        assert_eq!(pr.review, ReviewState::ChangesRequested);
        assert_eq!(pr.checks, CheckState::Failure);
        assert_eq!(pr.reviewers.len(), 3);
        assert_eq!(pr.reviewers[1].state, ReviewState::ReviewRequired);
        assert_eq!(pr.reviewers[2].name, "equipe-web");
        let states: Vec<CheckState> = pr.check_runs.iter().map(|c| c.state).collect();
        assert_eq!(
            states,
            vec![
                CheckState::Success,
                CheckState::Pending,
                CheckState::Failure,
                CheckState::Success
            ]
        );
        assert_eq!(pr.created_at, 1_790_848_800);
        let v = serde_json::to_value(&pr).unwrap();
        assert_eq!(v["review"], "changes-requested");
        assert_eq!(v["checkRuns"][0]["state"], "success");
        assert_eq!(v["sourceBranch"], "feature/graphe");
    }
}
