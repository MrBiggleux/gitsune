//! Agent cloud de GitHub Copilot : tâches d'un dépôt (API REST « agent tasks », en
//! préversion publique). Une tâche est un travail confié à Copilot (prompt), mené en une ou
//! plusieurs sessions, qui produit une branche et souvent une pull request.

use gitsune_core::types::HostedRepo;
use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::github::api;
use super::{check_status, net_error};
use crate::accounts::Account;

/// Version de l'API des tâches (préversion publique, susceptible de changer).
const API_VERSION: &str = "2026-03-10";

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentTask {
    pub id: String,
    pub name: String,
    /// queued, in_progress, completed, failed, idle, waiting_for_user, timed_out, cancelled.
    pub state: String,
    pub html_url: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub session_count: u32,
    /// Branche produite (artefact « branch »), et sa base.
    pub branch: Option<String>,
    pub base: Option<String>,
    /// Une pull request a été ouverte (artefact « pull »).
    pub has_pull: bool,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    pub id: String,
    pub name: Option<String>,
    pub state: String,
    pub prompt: Option<String>,
    pub model: Option<String>,
    pub head_ref: Option<String>,
    pub base_ref: Option<String>,
    pub created_at: i64,
    pub completed_at: Option<i64>,
    pub error: Option<String>,
    /// Consommation : quantité et unité (`premium_requests`, `ai_credits`).
    pub usage: Option<(f64, String)>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTaskDetail {
    #[serde(flatten)]
    pub task: AgentTask,
    pub sessions: Vec<AgentSession>,
}

/// Nouvelle tâche : prompt, et facultativement branche de base, modèle, agent personnalisé
/// (`.github/agents/<nom>.agent.md`) et pull request à ouvrir.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAgentTask {
    pub prompt: String,
    pub base_ref: Option<String>,
    pub model: Option<String>,
    pub custom_agent: Option<String>,
    #[serde(default)]
    pub create_pull_request: bool,
}

fn tasks_url(account: &Account, hosted: &HostedRepo) -> String {
    format!(
        "{}/agents/repos/{}/{}/tasks",
        api(account),
        super::azure::encode(&hosted.owner),
        super::azure::encode(&hosted.name)
    )
}

fn time(value: &Value) -> i64 {
    super::parse_time(value)
}

fn string(value: &Value) -> Option<String> {
    match value {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

pub(crate) fn parse_task(value: &Value) -> AgentTask {
    let artifacts = value["artifacts"].as_array().cloned().unwrap_or_default();
    let branch = artifacts.iter().find(|a| a["type"] == "branch");
    AgentTask {
        id: string(&value["id"]).unwrap_or_default(),
        name: value["name"].as_str().unwrap_or_default().to_string(),
        state: value["state"].as_str().unwrap_or_default().to_string(),
        html_url: string(&value["html_url"]),
        created_at: time(&value["created_at"]),
        updated_at: time(&value["updated_at"]).max(time(&value["created_at"])),
        session_count: value["session_count"].as_u64().unwrap_or(0) as u32,
        branch: branch.and_then(|b| string(&b["data"]["head_ref"])),
        base: branch.and_then(|b| string(&b["data"]["base_ref"])),
        has_pull: artifacts.iter().any(|a| a["type"] == "pull"),
    }
}

pub(crate) fn parse_session(value: &Value) -> AgentSession {
    AgentSession {
        id: string(&value["id"]).unwrap_or_default(),
        name: string(&value["name"]),
        state: value["state"].as_str().unwrap_or_default().to_string(),
        prompt: string(&value["prompt"]),
        model: string(&value["model"]),
        head_ref: string(&value["head_ref"]),
        base_ref: string(&value["base_ref"]),
        created_at: time(&value["created_at"]),
        completed_at: Some(time(&value["completed_at"])).filter(|t| *t > 0),
        error: string(&value["error"]["message"]),
        usage: value["usage"]["amount"].as_f64().map(|amount| {
            (
                amount,
                value["usage"]["type"]
                    .as_str()
                    .unwrap_or_default()
                    .to_string(),
            )
        }),
    }
}

/// Refus de l'API (jeton classique non accepté, permission « Agent tasks » absente, agent
/// non activé pour le dépôt ou l'abonnement) : une erreur à part, que l'interface explique.
fn denied(error: Error) -> Error {
    use gitsune_core::ErrorCode as C;
    match error.code {
        C::TokenRejected | C::Forbidden | C::ProviderNotFound => {
            let mut denied = err!(AgentTasksDenied, error.subject.clone().unwrap_or_default());
            if let Some(detail) = error.detail.clone() {
                denied = denied.detail(detail);
            }
            denied
        }
        _ => error,
    }
}

async fn send(request: reqwest::RequestBuilder, token: &str) -> Result<Value, Error> {
    let response = request
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .send()
        .await
        .map_err(net_error)?;
    check_status(response)
        .await
        .map_err(denied)?
        .json()
        .await
        .map_err(net_error)
}

/// Tâches du dépôt, les plus récemment mises à jour d'abord.
pub async fn agent_tasks(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<AgentTask>, Error> {
    let url = format!(
        "{}?per_page=50&sort=updated_at&direction=desc",
        tasks_url(account, hosted)
    );
    let body = send(client.get(url), token).await?;
    Ok(body["tasks"]
        .as_array()
        .map(|tasks| tasks.iter().map(parse_task).collect())
        .unwrap_or_default())
}

/// Une tâche et ses sessions.
pub async fn agent_task(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: &str,
) -> Result<AgentTaskDetail, Error> {
    let url = format!(
        "{}/{}",
        tasks_url(account, hosted),
        super::azure::encode(id)
    );
    let body = send(client.get(url), token).await?;
    Ok(AgentTaskDetail {
        task: parse_task(&body),
        sessions: body["sessions"]
            .as_array()
            .map(|s| s.iter().map(parse_session).collect())
            .unwrap_or_default(),
    })
}

/// Démarre une tâche.
pub async fn start_agent_task(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    task: &NewAgentTask,
) -> Result<AgentTask, Error> {
    let mut body = json!({
        "prompt": task.prompt,
        "create_pull_request": task.create_pull_request,
    });
    let optional = [
        ("base_ref", &task.base_ref),
        ("model", &task.model),
        ("custom_agent", &task.custom_agent),
    ];
    for (key, value) in optional {
        if let Some(value) = value.as_ref().map(|v| v.trim()).filter(|v| !v.is_empty()) {
            body[key] = json!(value);
        }
    }
    let created = send(client.post(tasks_url(account, hosted)).json(&body), token).await?;
    Ok(parse_task(&created))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lecture_des_taches_et_sessions() {
        let task = json!({
            "id": "1234", "name": "Ajouter la pagination", "state": "in_progress",
            "html_url": "https://github.com/o/r/copilot/tasks/1234",
            "created_at": "2026-10-20T10:00:00Z", "updated_at": "2026-10-20T10:05:00Z",
            "session_count": 2,
            "artifacts": [
                { "provider": "github", "type": "branch",
                  "data": { "head_ref": "copilot/pagination", "base_ref": "main" } },
                { "provider": "github", "type": "pull", "data": { "id": 99, "global_id": "PR_x" } }
            ]
        });
        let parsed = parse_task(&task);
        assert_eq!(parsed.id, "1234");
        assert_eq!(parsed.branch.as_deref(), Some("copilot/pagination"));
        assert_eq!(parsed.base.as_deref(), Some("main"));
        assert!(parsed.has_pull);
        assert_eq!(parsed.session_count, 2);
        assert!(parsed.updated_at > parsed.created_at);
        // Identifiant numérique, sans artefact.
        let bare = parse_task(
            &json!({ "id": 7, "state": "queued", "created_at": "2026-10-20T10:00:00Z" }),
        );
        assert_eq!(bare.id, "7");
        assert_eq!(bare.updated_at, bare.created_at);
        assert!(!bare.has_pull && bare.branch.is_none());

        let session = parse_session(&json!({
            "id": "s1", "state": "failed", "prompt": "Ajoute…", "model": "claude-sonnet-4.6",
            "created_at": "2026-10-20T10:00:00Z", "completed_at": null,
            "usage": { "type": "premium_requests", "amount": 1.0 },
            "error": { "message": "Tests en échec" }
        }));
        assert_eq!(session.error.as_deref(), Some("Tests en échec"));
        assert_eq!(session.usage, Some((1.0, "premium_requests".into())));
        assert_eq!(session.completed_at, None);
    }

    #[test]
    fn refus_explique() {
        let forbidden = err!(Forbidden, "api.github.com").detail("Resource not accessible");
        let mapped = denied(forbidden);
        assert_eq!(mapped.code, gitsune_core::ErrorCode::AgentTasksDenied);
        assert_eq!(mapped.detail.as_deref(), Some("Resource not accessible"));
        let other = denied(err!(Timeout, "api.github.com"));
        assert_eq!(other.code, gitsune_core::ErrorCode::Timeout);
    }
}
