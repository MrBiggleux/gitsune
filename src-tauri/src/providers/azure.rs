//! Azure DevOps : jeton d'accès personnel (PAT) en authentification Basic.

use futures::future::join_all;
use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::{bail, err, Error};
use serde_json::Value;

use super::{
    check_status, net_error, parse_time, text, CheckRun, CheckState, PrFilter, PullRequest,
    RemoteRepo, ReviewState, Reviewer,
};
use crate::accounts::{Account, AccountCheck};

pub(super) const API: &str = "api-version=7.1";

fn organization(account: &Account) -> Result<&str, Error> {
    account
        .organization
        .as_deref()
        .filter(|o| !o.is_empty())
        .ok_or_else(|| err!(AzureOrganizationRequired))
}

pub(super) fn base(org: &str) -> String {
    format!("https://dev.azure.com/{}", encode(org))
}

/// Encodage d'un segment d'URL (projets avec espaces…).
pub(super) fn encode(segment: &str) -> String {
    let mut out = String::new();
    for b in segment.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

async fn get(client: &reqwest::Client, url: &str, token: &str) -> Result<Value, Error> {
    let response = client
        .get(url)
        .basic_auth("", Some(token))
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(net_error)?;
    // Un PAT refusé renvoie souvent 203 + page de connexion HTML.
    if response.status().as_u16() == 203 {
        bail!(TokenRejected, "dev.azure.com");
    }
    check_status(response)
        .await?
        .json()
        .await
        .map_err(|e| err!(ProviderApi, "dev.azure.com").detail(e))
}

/// Organisation inexistante : `dev.azure.com/<org>` répond 404 (« The resource cannot be
/// found »), avant même de regarder le jeton (refusé : redirection vers la connexion, 203).
fn organization_error(error: Error, org: &str) -> Error {
    if error.code == gitsune_core::ErrorCode::ProviderNotFound {
        err!(AzureOrganizationNotFound, org)
    } else {
        error
    }
}

pub async fn check(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<AccountCheck, Error> {
    let org = organization(account)?;
    let data = get(
        client,
        &format!("{}/_apis/connectionData?api-version=7.1-preview", base(org)),
        token,
    )
    .await
    .map_err(|error| organization_error(error, org))?;
    Ok(parse_connection(&data))
}

/// Utilisateur de `_apis/connectionData` : son adresse (propriété `Account`) sert aussi
/// d'identifiant pour Git en HTTPS.
pub(crate) fn parse_connection(data: &Value) -> AccountCheck {
    let user = &data["authenticatedUser"];
    let email = text(&user["properties"]["Account"]["$value"]).filter(|e| !e.is_empty());
    AccountCheck {
        ok: true,
        username: email.clone().or_else(|| text(&user["providerDisplayName"])),
        name: text(&user["providerDisplayName"]),
        avatar_url: None,
        email,
        error: None,
        missing_scopes: Vec::new(),
    }
}

pub async fn repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<RemoteRepo>, Error> {
    let org = organization(account)?;
    let data = get(
        client,
        &format!("{}/_apis/git/repositories?{API}", base(org)),
        token,
    )
    .await?;
    Ok(data["value"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["isDisabled"].as_bool() != Some(true))
        .map(|r| {
            let project = text(&r["project"]["name"]).unwrap_or_default();
            let name = text(&r["name"]).unwrap_or_default();
            RemoteRepo {
                account_id: account.id.clone(),
                provider: ProviderKind::Azure,
                full_name: format!("{project}/{name}"),
                owner: project,
                name,
                description: text(&r["project"]["description"]),
                https_url: text(&r["remoteUrl"]).unwrap_or_default(),
                ssh_url: text(&r["sshUrl"]),
                web_url: text(&r["webUrl"]).unwrap_or_default(),
                private: r["project"]["visibility"].as_str() != Some("public"),
                fork: r["isFork"].as_bool().unwrap_or(false),
                default_branch: text(&r["defaultBranch"])
                    .map(|b| b.trim_start_matches("refs/heads/").to_string()),
                language: None,
                updated_at: Some(parse_time(&r["project"]["lastUpdateTime"])).filter(|t| *t > 0),
            }
        })
        .collect())
}

fn vote_state(vote: i64) -> ReviewState {
    match vote {
        v if v >= 5 => ReviewState::Approved,
        v if v <= -5 => ReviewState::ChangesRequested,
        _ => ReviewState::ReviewRequired,
    }
}

/// Décision globale : un refus ou une attente l'emporte, puis l'approbation des
/// relecteurs obligatoires.
pub(crate) fn decision(reviewers: &[Value]) -> ReviewState {
    if reviewers.is_empty() {
        return ReviewState::None;
    }
    let votes: Vec<(i64, bool)> = reviewers
        .iter()
        .map(|r| {
            (
                r["vote"].as_i64().unwrap_or(0),
                r["isRequired"].as_bool().unwrap_or(false),
            )
        })
        .collect();
    if votes.iter().any(|(v, _)| *v <= -5) {
        return ReviewState::ChangesRequested;
    }
    let required_ok = votes.iter().filter(|(_, r)| *r).all(|(v, _)| *v >= 5);
    if required_ok && votes.iter().any(|(v, _)| *v >= 5) {
        ReviewState::Approved
    } else {
        ReviewState::ReviewRequired
    }
}

fn status_state(value: &str) -> CheckState {
    match value {
        "succeeded" => CheckState::Success,
        "failed" | "error" => CheckState::Failure,
        "pending" => CheckState::Pending,
        "notApplicable" => CheckState::Neutral,
        _ => CheckState::None,
    }
}

/// Dernier statut de chaque contexte, et état global.
pub(crate) fn summarize_statuses(statuses: &[Value]) -> (CheckState, Vec<CheckRun>) {
    let mut runs: Vec<CheckRun> = Vec::new();
    // Les statuts arrivent du plus ancien au plus récent : le dernier l'emporte.
    for s in statuses {
        let genre = text(&s["context"]["genre"]).unwrap_or_default();
        let name = text(&s["context"]["name"]).unwrap_or_default();
        let name = if genre.is_empty() {
            name
        } else {
            format!("{genre}/{name}")
        };
        let run = CheckRun {
            state: status_state(s["state"].as_str().unwrap_or("")),
            url: text(&s["targetUrl"]),
            name: name.clone(),
        };
        match runs.iter_mut().find(|r| r.name == name) {
            Some(existing) => *existing = run,
            None => runs.push(run),
        }
    }
    let state = if runs.is_empty() {
        CheckState::None
    } else if runs.iter().any(|r| r.state == CheckState::Failure) {
        CheckState::Failure
    } else if runs.iter().any(|r| r.state == CheckState::Pending) {
        CheckState::Pending
    } else {
        CheckState::Success
    };
    (state, runs)
}

pub async fn pull_requests(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    filter: PrFilter,
) -> Result<Vec<PullRequest>, Error> {
    let project = hosted
        .project
        .clone()
        .unwrap_or_else(|| hosted.name.clone());
    let repo_api = format!(
        "{}/{}/_apis/git/repositories/{}",
        base(&hosted.owner),
        encode(&project),
        encode(&hosted.name)
    );
    let data = get(
        client,
        &format!(
            "{repo_api}/pullrequests?searchCriteria.status={}&$top=50&{API}",
            match filter {
                PrFilter::Open => "active",
                _ => "all",
            }
        ),
        token,
    )
    .await?;
    let items: Vec<Value> = data["value"].as_array().cloned().unwrap_or_default();
    let statuses = join_all(items.iter().map(|pr| {
        let id = pr["pullRequestId"].as_u64().unwrap_or(0);
        let url = format!("{repo_api}/pullRequests/{id}/statuses?{API}");
        async move { get(client, &url, token).await.ok() }
    }))
    .await;
    Ok(items
        .iter()
        .zip(statuses)
        .map(|(pr, statuses)| {
            let number = pr["pullRequestId"].as_u64().unwrap_or(0);
            let reviewers_raw: Vec<Value> = pr["reviewers"].as_array().cloned().unwrap_or_default();
            let (checks, check_runs) = statuses
                .and_then(|s| s["value"].as_array().cloned())
                .map(|s| summarize_statuses(&s))
                .unwrap_or((CheckState::None, Vec::new()));
            let created = parse_time(&pr["creationDate"]);
            PullRequest {
                id: number.to_string(),
                number,
                title: text(&pr["title"]).unwrap_or_default(),
                author: text(&pr["createdBy"]["displayName"]).unwrap_or_default(),
                // Les avatars Azure exigent une authentification : non affichables tels quels.
                author_avatar: None,
                source_branch: text(&pr["sourceRefName"])
                    .unwrap_or_default()
                    .trim_start_matches("refs/heads/")
                    .to_string(),
                target_branch: text(&pr["targetRefName"])
                    .unwrap_or_default()
                    .trim_start_matches("refs/heads/")
                    .to_string(),
                url: format!("{}/pullrequest/{number}", hosted.web_url),
                draft: pr["isDraft"].as_bool().unwrap_or(false),
                state: match pr["status"].as_str() {
                    Some("completed") => "merged",
                    Some("abandoned") => "closed",
                    _ => "open",
                }
                .into(),
                review: decision(&reviewers_raw),
                reviewers: reviewers_raw
                    .iter()
                    .map(|r| Reviewer {
                        name: text(&r["displayName"]).unwrap_or_default(),
                        avatar_url: None,
                        state: vote_state(r["vote"].as_i64().unwrap_or(0)),
                    })
                    .collect(),
                checks,
                check_runs,
                comments: 0,
                additions: None,
                deletions: None,
                created_at: created,
                updated_at: created,
            }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `_apis/connectionData` et erreurs relevées sur le vrai service : organisation
    /// inexistante (404) signalée comme telle, jeton refusé (203 après redirection) inchangé.
    #[test]
    fn verification_du_compte() {
        let check = parse_connection(&serde_json::json!({
            "authenticatedUser": {
                "providerDisplayName": "Sylvain Fournier",
                "properties": { "Account": { "$type": "System.String", "$value": "moi@exemple.fr" } }
            }
        }));
        assert_eq!(check.username.as_deref(), Some("moi@exemple.fr"));
        assert_eq!(check.email.as_deref(), Some("moi@exemple.fr"));
        assert_eq!(check.name.as_deref(), Some("Sylvain Fournier"));
        let missing = organization_error(err!(ProviderNotFound, "dev.azure.com"), "contoso");
        assert_eq!(
            missing.code,
            gitsune_core::ErrorCode::AzureOrganizationNotFound
        );
        assert_eq!(missing.subject.as_deref(), Some("contoso"));
        let rejected = organization_error(err!(TokenRejected, "dev.azure.com"), "contoso");
        assert_eq!(rejected.code, gitsune_core::ErrorCode::TokenRejected);
    }
    use serde_json::json;

    #[test]
    fn votes_et_statuts() {
        assert_eq!(decision(&[]), ReviewState::None);
        assert_eq!(
            decision(&[json!({"vote": 10, "isRequired": true}), json!({"vote": 0})]),
            ReviewState::Approved
        );
        assert_eq!(
            decision(&[json!({"vote": 10}), json!({"vote": 0, "isRequired": true})]),
            ReviewState::ReviewRequired
        );
        assert_eq!(
            decision(&[json!({"vote": 10}), json!({"vote": -5})]),
            ReviewState::ChangesRequested
        );
        let (state, runs) = summarize_statuses(&[
            json!({"state": "pending", "context": {"name": "build", "genre": "ci"}}),
            json!({"state": "succeeded", "context": {"name": "build", "genre": "ci"}}),
            json!({"state": "failed", "context": {"name": "sonar"}}),
        ]);
        assert_eq!(runs.len(), 2);
        assert_eq!(runs[0].name, "ci/build");
        assert_eq!(runs[0].state, CheckState::Success);
        assert_eq!(state, CheckState::Failure);
        assert_eq!(encode("Mon Projet"), "Mon%20Projet");
    }
}
