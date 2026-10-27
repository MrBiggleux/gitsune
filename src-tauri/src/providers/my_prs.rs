//! « Mon travail » côté hébergeurs : pull requests ouvertes dont vous êtes l'auteur, et
//! celles dont la relecture vous est demandée, sur tous les dépôts d'un compte. Quelques
//! requêtes par compte (recherche de l'hébergeur), jamais une par dépôt ou par PR.

use futures::future::join_all;
use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::github_org::OrgPullRequest;
use super::{azure, github, gitlab, text};
use crate::accounts::Account;

/// PR lues au plus par liste (les plus récemment modifiées).
const LIMIT: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MyPullRequests {
    pub account_id: String,
    pub provider: ProviderKind,
    /// Vos pull requests ouvertes (`repo` : `propriétaire/dépôt`).
    pub authored: Vec<OrgPullRequest>,
    /// Pull requests ouvertes dont la relecture vous est demandée.
    pub review_requested: Vec<OrgPullRequest>,
    /// Lecture en échec pour ce compte (les autres comptes ne sont pas concernés).
    pub error: Option<Error>,
}

/* ── GitHub : deux recherches dans une requête GraphQL ─────────────────────── */

fn github_query() -> String {
    format!(
        r#"query($mine: String!, $review: String!) {{
  mine: search(query: $mine, type: ISSUE, first: {LIMIT}) {{
    nodes {{ ... on PullRequest {{ repository {{ nameWithOwner }} {fields} }} }}
  }}
  review: search(query: $review, type: ISSUE, first: {LIMIT}) {{
    nodes {{ ... on PullRequest {{ repository {{ nameWithOwner }} {fields} }} }}
  }}
}}"#,
        fields = super::github_org::PR_FIELDS
    )
}

fn github_list(nodes: &Value) -> Vec<OrgPullRequest> {
    nodes
        .as_array()
        .into_iter()
        .flatten()
        .filter(|n| n["number"].is_u64())
        .map(|n| OrgPullRequest {
            repo: text(&n["repository"]["nameWithOwner"]).unwrap_or_default(),
            pr: github::parse_pull_request(n),
        })
        .collect()
}

async fn github(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<(Vec<OrgPullRequest>, Vec<OrgPullRequest>), Error> {
    let body = json!({
        "query": github_query(),
        "variables": {
            "mine": "is:pr is:open author:@me archived:false sort:updated-desc",
            "review": "is:pr is:open review-requested:@me archived:false sort:updated-desc",
        },
    });
    let data = super::github_org::post(client, account, token, body).await?;
    if data["data"].is_null() {
        let message = text(&data["errors"][0]["message"]).unwrap_or_default();
        return Err(err!(ProviderApi, account.host.clone()).detail(message));
    }
    Ok((
        github_list(&data["data"]["mine"]["nodes"]),
        github_list(&data["data"]["review"]["nodes"]),
    ))
}

/* ── GitLab : merge requests de l'API globale ──────────────────────────────── */

fn gitlab_list(list: &Value) -> Vec<OrgPullRequest> {
    list.as_array()
        .into_iter()
        .flatten()
        .map(|mr| OrgPullRequest {
            // `groupe/projet!12` → `groupe/projet`.
            repo: text(&mr["references"]["full"])
                .and_then(|r| r.split('!').next().map(str::to_string))
                .unwrap_or_default(),
            pr: gitlab::parse_merge_request(mr, None, None),
        })
        .collect()
}

async fn gitlab(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<(Vec<OrgPullRequest>, Vec<OrgPullRequest>), Error> {
    let api = gitlab::api(account);
    let common = format!("state=opened&order_by=updated_at&per_page={LIMIT}");
    let mine_url = format!("{api}/merge_requests?scope=created_by_me&{common}");
    let mine = gitlab::get(client, &mine_url, token);
    let review = async {
        if account.username.is_empty() {
            return Ok(Value::Array(Vec::new()));
        }
        gitlab::get(
            client,
            &format!(
                "{api}/merge_requests?scope=all&reviewer_username={}&{common}",
                azure::encode(&account.username)
            ),
            token,
        )
        .await
    };
    let (mine, review) = futures::join!(mine, review);
    Ok((gitlab_list(&mine?), gitlab_list(&review?)))
}

/* ── Azure DevOps : recherche dans toute l'organisation ────────────────────── */

fn azure_list(account: &Account, org: &str, data: &Value) -> Vec<OrgPullRequest> {
    data["value"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|pr| {
            let repo = &pr["repository"];
            let name = text(&repo["name"]).unwrap_or_default();
            let project = text(&repo["project"]["name"]).unwrap_or_else(|| name.clone());
            let hosted = HostedRepo {
                provider: ProviderKind::Azure,
                host: account.host.clone(),
                owner: org.to_string(),
                name: name.clone(),
                project: Some(project.clone()),
                web_url: format!(
                    "{}/{}/_git/{}",
                    azure::base(&account.host, org),
                    azure::encode(&project),
                    azure::encode(&name)
                ),
            };
            OrgPullRequest {
                repo: format!("{project}/{name}"),
                pr: azure::parse_pull_request(pr, None, &hosted),
            }
        })
        .collect()
}

async fn azure(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<(Vec<OrgPullRequest>, Vec<OrgPullRequest>), Error> {
    let org = account
        .organization
        .as_deref()
        .filter(|o| !o.is_empty())
        .ok_or_else(|| err!(AzureOrganizationRequired))?;
    let base = azure::base(&account.host, org);
    let me = azure::get(
        client,
        &format!("{base}/_apis/connectionData?api-version=7.1-preview"),
        token,
    )
    .await?;
    let id = text(&me["authenticatedUser"]["id"]).unwrap_or_default();
    let search = |criterion: &str| {
        format!(
            "{base}/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.{criterion}={id}&$top={LIMIT}&{}",
            azure::API
        )
    };
    let (mine_url, review_url) = (search("creatorId"), search("reviewerId"));
    let (mine, review) = futures::join!(
        azure::get(client, &mine_url, token),
        azure::get(client, &review_url, token),
    );
    Ok((
        azure_list(account, org, &mine?),
        azure_list(account, org, &review?),
    ))
}

/// Vos pull requests et celles à relire, pour un compte (GitHub, GitLab, Azure DevOps).
pub async fn my_pull_requests(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<MyPullRequests, Error> {
    let (authored, review_requested) = match account.provider {
        ProviderKind::Github => github(client, account, token).await?,
        ProviderKind::Gitlab => gitlab(client, account, token).await?,
        ProviderKind::Azure => azure(client, account, token).await?,
        other => return Err(super::unsupported(other)),
    };
    Ok(MyPullRequests {
        account_id: account.id.clone(),
        provider: account.provider,
        authored,
        review_requested,
        error: None,
    })
}

/// Comptes pris en charge par « Mon travail ».
pub fn supported(provider: ProviderKind) -> bool {
    matches!(
        provider,
        ProviderKind::Github | ProviderKind::Gitlab | ProviderKind::Azure
    )
}

/// Pour plusieurs comptes à la fois (un échec n'empêche pas les autres).
pub async fn for_accounts(
    client: &reqwest::Client,
    accounts: &[(Account, String)],
) -> Vec<MyPullRequests> {
    join_all(accounts.iter().map(|(account, token)| async move {
        my_pull_requests(client, account, token)
            .await
            .unwrap_or_else(|error| MyPullRequests {
                account_id: account.id.clone(),
                provider: account.provider,
                authored: Vec::new(),
                review_requested: Vec::new(),
                error: Some(error),
            })
    }))
    .await
}
