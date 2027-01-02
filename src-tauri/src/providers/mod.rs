//! Hébergeurs : vérification d'un compte, liste des dépôts, pull requests et checks,
//! issues et projets (voir `issues.rs`).
//! Les jetons restent côté Rust : l'interface ne les voit jamais.

pub(crate) mod azure;
mod azure_issues;
mod azure_review;
mod bitbucket_issues;
pub(crate) mod github;
mod github_agents;
mod github_issues;
pub mod github_org;
mod github_review;
pub mod github_security;
mod gitlab;
mod gitlab_issues;
mod gitlab_review;
pub mod host_status;
mod issues;
pub mod my_prs;
pub mod org;
mod review;

pub use github_agents::{
    agent_task, agent_tasks, start_agent_task, AgentTask, AgentTaskDetail, NewAgentTask,
};
pub use issues::*;
pub use review::*;

use gitsune_core::types::{HostedRepo, ProviderKind, UnixTime};
use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};

use crate::accounts::{Account, AccountCheck};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteRepo {
    pub account_id: String,
    pub provider: ProviderKind,
    pub full_name: String,
    pub name: String,
    pub owner: String,
    pub description: Option<String>,
    pub https_url: String,
    pub ssh_url: Option<String>,
    pub web_url: String,
    pub private: bool,
    pub fork: bool,
    pub default_branch: Option<String>,
    pub language: Option<String>,
    pub updated_at: Option<UnixTime>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ReviewState {
    Approved,
    ChangesRequested,
    ReviewRequired,
    Commented,
    None,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum CheckState {
    Success,
    Failure,
    Pending,
    Neutral,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckRun {
    pub name: String,
    pub state: CheckState,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Reviewer {
    pub name: String,
    pub avatar_url: Option<String>,
    pub state: ReviewState,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub id: String,
    pub number: u64,
    pub title: String,
    pub author: String,
    pub author_avatar: Option<String>,
    pub source_branch: String,
    pub target_branch: String,
    pub url: String,
    pub draft: bool,
    /// « open », « merged », « closed ».
    pub state: String,
    pub review: ReviewState,
    pub reviewers: Vec<Reviewer>,
    pub checks: CheckState,
    pub check_runs: Vec<CheckRun>,
    pub comments: u64,
    pub additions: Option<u64>,
    pub deletions: Option<u64>,
    pub created_at: UnixTime,
    pub updated_at: UnixTime,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestList {
    pub supported: bool,
    pub hosted: Option<HostedRepo>,
    pub account_id: Option<String>,
    pub items: Vec<PullRequest>,
    pub error: Option<Error>,
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Gitsune/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if follows_redirect(attempt.previous(), attempt.url()) {
                attempt.follow()
            } else {
                // La réponse de redirection est rendue telle quelle (erreur de l'hôte).
                attempt.stop()
            }
        }))
        .build()
        .unwrap_or_default()
}

/// Redirections suivies au plus par une requête vers un hébergeur.
const MAX_REDIRECTS: usize = 5;

/// Une redirection est-elle suivie ? Jamais de HTTPS vers HTTP (la requête, et ce que
/// reqwest y laisse d'en-têtes, partirait en clair), et cinq au plus. Les jetons voyagent
/// dans `Authorization`, que reqwest retire dès que l'hôte ou le port change.
fn follows_redirect(previous: &[reqwest::Url], next: &reqwest::Url) -> bool {
    let downgrade =
        previous.last().is_some_and(|from| from.scheme() == "https") && next.scheme() != "https";
    !downgrade && previous.len() < MAX_REDIRECTS
}

/// Date RFC 3339 → secondes Unix (0 si illisible).
pub(crate) fn parse_time(value: &serde_json::Value) -> UnixTime {
    value
        .as_str()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp())
        .unwrap_or(0)
}

pub(crate) fn text(value: &serde_json::Value) -> Option<String> {
    value.as_str().map(str::to_string)
}

/// Erreur HTTP structurée : statut, hôte et message de l'API quand il y en a un.
pub(crate) async fn check_status(response: reqwest::Response) -> Result<reqwest::Response, Error> {
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let host = response.url().host_str().unwrap_or_default().to_string();
    let body = response.text().await.unwrap_or_default();
    let message = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v["message"].as_str().map(str::to_string))
        .unwrap_or_default();
    Err(match status.as_u16() {
        401 => err!(TokenRejected, host),
        403 => err!(Forbidden, host).detail(message),
        404 => err!(ProviderNotFound, host),
        code => err!(ProviderApi, host).detail(format!("{code} {message}")),
    })
}

pub(crate) fn net_error(e: reqwest::Error) -> Error {
    let host = e
        .url()
        .and_then(|u| u.host_str())
        .unwrap_or_default()
        .to_string();
    if e.is_timeout() {
        err!(Timeout, host)
    } else if e.is_decode() {
        err!(ProviderApi, host).detail(e)
    } else {
        err!(Network, host).detail(e)
    }
}

pub(crate) fn unsupported(provider: ProviderKind) -> Error {
    err!(UnsupportedProvider, format!("{provider:?}").to_lowercase())
}

pub async fn check_account(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> AccountCheck {
    let result = match account.provider {
        ProviderKind::Github => github::check(account, token).await,
        ProviderKind::Azure => azure::check(client, account, token).await,
        ProviderKind::Gitlab => gitlab::check(client, account, token).await,
        ProviderKind::Bitbucket => bitbucket_issues::check(client, account, token).await,
        other => Err(unsupported(other)),
    };
    result.unwrap_or_else(|error| AccountCheck {
        ok: false,
        error: Some(error),
        ..Default::default()
    })
}

/// Dépôts d'un compte, limités à son filtre de noms sauf `all` (le filtre réduit ce que
/// l'interface reçoit et affiche ; l'hébergeur ne sait pas filtrer par motif).
pub async fn remote_repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    all: bool,
) -> Result<Vec<RemoteRepo>, Error> {
    let mut repos = match account.provider {
        ProviderKind::Github => github::repos(account, token).await,
        ProviderKind::Azure => azure::repos(client, account, token).await,
        ProviderKind::Gitlab => gitlab::repos(client, account, token).await,
        other => Err(unsupported(other)),
    }?;
    let filter =
        crate::repo_filter::RepoFilter::parse(account.repo_filter.as_deref().unwrap_or(""));
    if !all && !filter.is_empty() {
        repos.retain(|r| filter.matches(&r.name));
    }
    Ok(repos)
}

/// PR à lister : ouvertes, fermées (fusionnées ou abandonnées) ou toutes.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PrFilter {
    #[default]
    Open,
    Closed,
    All,
}

impl PrFilter {
    /// Garde une PR d'état « open », « merged » ou « closed ».
    pub fn keeps(self, state: &str) -> bool {
        match self {
            PrFilter::Open => state == "open",
            PrFilter::Closed => state != "open",
            PrFilter::All => true,
        }
    }
}

pub fn supports_pull_requests(provider: ProviderKind) -> bool {
    matches!(
        provider,
        ProviderKind::Github | ProviderKind::Azure | ProviderKind::Gitlab
    )
}

/// Requêtes simultanées au plus vers un hébergeur pour les détails des PR (approbations,
/// pipelines, statuts) : les serveurs auto-hébergés limitent ce débit.
pub(crate) const PR_DETAILS_PARALLEL: usize = 6;

/// PR du dépôt. `light` : sans approbations ni vérifications (aucune requête par PR), pour
/// qui ne lit que la branche et l'état (recherche des branches fusionnées).
pub async fn pull_requests(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    filter: PrFilter,
    light: bool,
) -> Result<Vec<PullRequest>, Error> {
    let items = match hosted.provider {
        ProviderKind::Github => github::pull_requests(account, token, hosted, filter).await,
        ProviderKind::Azure => {
            azure::pull_requests(client, account, token, hosted, filter, light).await
        }
        ProviderKind::Gitlab => {
            gitlab::pull_requests(client, account, token, hosted, filter, light).await
        }
        other => Err(unsupported(other)),
    }?;
    Ok(items
        .into_iter()
        .filter(|pr| filter.keeps(&pr.state))
        .collect())
}

/// Pull request d'où vient un commit (blame, historique d'un fichier).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitPullRequest {
    pub number: u64,
    pub title: String,
    pub url: String,
    /// `open`, `merged` ou `closed`.
    pub state: String,
}

/// Pull request qui a apporté `sha`, chez GitHub ou GitLab (une requête, pour le seul commit
/// consulté). `None` : aucune, ou hébergeur sans cette recherche.
pub async fn commit_pull_request(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    sha: &str,
) -> Result<Option<CommitPullRequest>, Error> {
    match hosted.provider {
        ProviderKind::Github => github::commit_pull_request(account, token, hosted, sha).await,
        ProviderKind::Gitlab => {
            let url = format!(
                "{}/projects/{}/repository/commits/{sha}/merge_requests",
                gitlab::api(account),
                gitlab::encode_project(&format!("{}/{}", hosted.owner, hosted.name))
            );
            let list = gitlab::get(client, &url, token).await?;
            let items = list.as_array().cloned().unwrap_or_default();
            let pick = items
                .iter()
                .find(|p| p["state"] == "merged")
                .or(items.first());
            Ok(pick.map(|p| CommitPullRequest {
                number: p["iid"].as_u64().unwrap_or_default(),
                title: p["title"].as_str().unwrap_or_default().to_string(),
                url: p["web_url"].as_str().unwrap_or_default().to_string(),
                state: match p["state"].as_str().unwrap_or("opened") {
                    "opened" => "open".into(),
                    other => other.to_string(),
                },
            }))
        }
        _ => Ok(None),
    }
}

/// Avatar demandé : l'adresse d'un auteur et un de ses commits (GitHub retrouve le compte
/// lié à l'adresse à partir du commit).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AvatarRequest {
    pub email: String,
    pub sha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AvatarResult {
    pub email: String,
    /// `None` : aucun compte de l'hébergeur ne correspond à cette adresse.
    pub url: Option<String>,
}

/// Avatars des auteurs chez l'hébergeur du dépôt (GitHub, GitLab ; vide ailleurs).
pub async fn avatars(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    requests: &[AvatarRequest],
) -> Result<Vec<AvatarResult>, Error> {
    match hosted.provider {
        ProviderKind::Github => github::avatars(account, token, hosted, requests).await,
        ProviderKind::Gitlab => gitlab::avatars(client, account, token, requests).await,
        _ => Ok(Vec::new()),
    }
}

pub async fn upload_ssh_key(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    title: &str,
    key: &str,
) -> Result<(), Error> {
    match account.provider {
        ProviderKind::Github => github::upload_key(client, account, token, title, key).await,
        ProviderKind::Gitlab => gitlab::upload_key(client, account, token, title, key).await,
        other => Err(unsupported(other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Redirections : même hôte ou autre hôte en HTTPS suivies (reqwest retire alors
    /// `Authorization`), jamais de HTTPS vers HTTP, cinq au plus.
    #[test]
    fn redirections_suivies() {
        let url = |s: &str| reqwest::Url::parse(s).unwrap();
        let from = [url("https://gitlab.exemple.fr/api/v4/projects/a%2Fb")];
        assert!(follows_redirect(
            &from,
            &url("https://gitlab.exemple.fr/api/v4/projects/7")
        ));
        assert!(follows_redirect(&from, &url("https://autre.exemple.fr/x")));
        assert!(!follows_redirect(
            &from,
            &url("http://gitlab.exemple.fr/api/v4/projects/7")
        ));
        assert!(!follows_redirect(&from, &url("http://autre.exemple.fr/x")));
        let many: Vec<_> = (0..MAX_REDIRECTS).map(|_| from[0].clone()).collect();
        assert!(!follows_redirect(
            &many,
            &url("https://gitlab.exemple.fr/fin")
        ));
    }
}
