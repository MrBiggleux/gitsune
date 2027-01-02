//! GitLab (gitlab.com et instances auto-hébergées) : API v4 avec un jeton personnel.

use futures::stream::{self, StreamExt};
use gitsune_core::types::{HostedRepo, ProviderKind};
use gitsune_core::Error;
use serde_json::{json, Value};

use super::{
    check_status, net_error, parse_time, text, AvatarRequest, AvatarResult, CheckRun, CheckState,
    PrFilter, PullRequest, RemoteRepo, ReviewState, Reviewer, PR_DETAILS_PARALLEL,
};
use crate::accounts::{Account, AccountCheck};

pub(super) fn api(account: &Account) -> String {
    format!("https://{}/api/v4", account.host)
}

pub(super) async fn get(client: &reqwest::Client, url: &str, token: &str) -> Result<Value, Error> {
    let response = client
        .get(url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(net_error)?;
    check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)
}

pub async fn check(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<AccountCheck, Error> {
    let user = get(client, &format!("{}/user", api(account)), token).await?;
    Ok(parse_user(&user))
}

/// Profil de `GET /user`. L'adresse publique est une chaîne vide quand elle n'est pas
/// renseignée : on prend alors l'adresse du compte (renvoyée à son propriétaire).
pub(crate) fn parse_user(user: &Value) -> AccountCheck {
    let filled = |key: &str| text(&user[key]).filter(|v| !v.trim().is_empty());
    AccountCheck {
        ok: true,
        username: filled("username"),
        name: filled("name"),
        avatar_url: filled("avatar_url"),
        email: filled("public_email").or_else(|| filled("email")),
        error: None,
        missing_scopes: Vec::new(),
    }
}

pub async fn repos(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<Vec<RemoteRepo>, Error> {
    let mut out = Vec::new();
    for page in 1..=5 {
        let url = format!(
            "{}/projects?membership=true&per_page=100&order_by=last_activity_at&page={page}",
            api(account)
        );
        let items = get(client, &url, token).await?;
        let Some(items) = items.as_array() else {
            break;
        };
        for p in items {
            out.push(RemoteRepo {
                account_id: account.id.clone(),
                provider: ProviderKind::Gitlab,
                full_name: text(&p["path_with_namespace"]).unwrap_or_default(),
                name: text(&p["path"]).unwrap_or_default(),
                owner: text(&p["namespace"]["full_path"]).unwrap_or_default(),
                description: text(&p["description"]).filter(|d| !d.is_empty()),
                https_url: text(&p["http_url_to_repo"]).unwrap_or_default(),
                ssh_url: text(&p["ssh_url_to_repo"]),
                web_url: text(&p["web_url"]).unwrap_or_default(),
                private: p["visibility"].as_str() != Some("public"),
                fork: p.get("forked_from_project").is_some_and(|f| !f.is_null()),
                default_branch: text(&p["default_branch"]),
                language: None,
                updated_at: Some(parse_time(&p["last_activity_at"])).filter(|t| *t > 0),
            });
        }
        if items.len() < 100 {
            break;
        }
    }
    Ok(out)
}

fn pipeline_state(value: &str) -> CheckState {
    match value {
        "success" => CheckState::Success,
        "failed" => CheckState::Failure,
        "running" | "pending" | "created" | "waiting_for_resource" | "preparing" | "scheduled" => {
            CheckState::Pending
        }
        "" => CheckState::None,
        _ => CheckState::Neutral,
    }
}

/// Chemin d'un projet dans une URL de l'API (`groupe%2Fsous%2Fprojet`) : tout caractère
/// hors des lettres, chiffres et `-_.~` est encodé (un nom `projet#x` ou `a?b`, repris de
/// l'URL du remote, viserait sinon un autre projet ou une autre adresse).
pub(super) fn encode_project(path: &str) -> String {
    super::azure::encode(path)
}

pub async fn pull_requests(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    filter: PrFilter,
    light: bool,
) -> Result<Vec<PullRequest>, Error> {
    let project = format!(
        "{}/projects/{}",
        api(account),
        encode_project(&format!("{}/{}", hosted.owner, hosted.name))
    );
    let list = get(
        client,
        &format!(
            "{project}/merge_requests?state={}&per_page=50&order_by=updated_at",
            match filter {
                PrFilter::Open => "opened",
                _ => "all",
            }
        ),
        token,
    )
    .await?;
    let items: Vec<Value> = list.as_array().cloned().unwrap_or_default();
    // Approbations et dernier pipeline de chaque MR : au plus `PR_DETAILS_PARALLEL` requêtes
    // à la fois (au lieu de 2 × 50 d'un coup), aucune en mode léger. Astuce Rust :
    // `buffered` garde l'ordre des MR, contrairement à `buffer_unordered`.
    let project = &project;
    let details: Vec<(Option<Value>, Option<Value>)> = if light {
        vec![(None, None); items.len()]
    } else {
        // Futures construites d'abord (pas de fermeture dans le flux : les commandes Tauri
        // exigent des futures `Send` pour toute durée de vie).
        let requests: Vec<_> = items
            .iter()
            .map(|mr| {
                let iid = mr["iid"].as_u64().unwrap_or(0);
                let approvals = format!("{project}/merge_requests/{iid}/approvals");
                let pipelines = format!("{project}/merge_requests/{iid}/pipelines?per_page=1");
                async move {
                    let (approvals, pipeline) = futures::join!(
                        get(client, &approvals, token),
                        get(client, &pipelines, token)
                    );
                    (approvals.ok(), pipeline.ok())
                }
            })
            .collect();
        stream::iter(requests)
            .buffered(PR_DETAILS_PARALLEL / 2)
            .collect()
            .await
    };

    Ok(items
        .iter()
        .zip(details)
        .map(|(mr, (approvals, pipelines))| {
            parse_merge_request(mr, approvals.as_ref(), pipelines.as_ref())
        })
        .collect())
}

/// Merge request de l'API v4, avec ses approbations et son dernier pipeline (lus à part).
pub(crate) fn parse_merge_request(
    mr: &Value,
    approvals: Option<&Value>,
    pipelines: Option<&Value>,
) -> PullRequest {
    let approved_by: Vec<String> = approvals
        .as_ref()
        .and_then(|a| a["approved_by"].as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|u| text(&u["user"]["username"]))
        .collect();
    let mut reviewers: Vec<Reviewer> = mr["reviewers"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|r| {
            let name = text(&r["username"]).unwrap_or_default();
            Reviewer {
                state: if approved_by.contains(&name) {
                    ReviewState::Approved
                } else {
                    ReviewState::ReviewRequired
                },
                avatar_url: text(&r["avatar_url"]),
                name,
            }
        })
        .collect();
    for name in &approved_by {
        if !reviewers.iter().any(|r| &r.name == name) {
            reviewers.push(Reviewer {
                name: name.clone(),
                avatar_url: None,
                state: ReviewState::Approved,
            });
        }
    }
    let approved = approvals
        .as_ref()
        .and_then(|a| a["approved"].as_bool())
        .unwrap_or(false);
    let review = if approved && !approved_by.is_empty() {
        ReviewState::Approved
    } else if !reviewers.is_empty() {
        ReviewState::ReviewRequired
    } else {
        ReviewState::None
    };
    let pipeline = pipelines
        .as_ref()
        .and_then(|p| p.as_array().and_then(|a| a.first().cloned()));
    let (checks, check_runs) = match pipeline {
        Some(p) => {
            let state = pipeline_state(p["status"].as_str().unwrap_or(""));
            (
                state,
                vec![CheckRun {
                    name: format!("Pipeline #{}", p["id"].as_u64().unwrap_or(0)),
                    state,
                    url: text(&p["web_url"]),
                }],
            )
        }
        None => (CheckState::None, Vec::new()),
    };
    let number = mr["iid"].as_u64().unwrap_or(0);
    PullRequest {
        id: mr["id"].as_u64().unwrap_or(0).to_string(),
        number,
        title: text(&mr["title"]).unwrap_or_default(),
        author: text(&mr["author"]["username"]).unwrap_or_default(),
        author_avatar: text(&mr["author"]["avatar_url"]),
        source_branch: text(&mr["source_branch"]).unwrap_or_default(),
        target_branch: text(&mr["target_branch"]).unwrap_or_default(),
        url: text(&mr["web_url"]).unwrap_or_default(),
        draft: mr["draft"].as_bool().unwrap_or(false),
        state: match mr["state"].as_str() {
            Some("merged") => "merged",
            Some("closed") | Some("locked") => "closed",
            _ => "open",
        }
        .into(),
        review,
        reviewers,
        checks,
        check_runs,
        comments: mr["user_notes_count"].as_u64().unwrap_or(0),
        additions: None,
        deletions: None,
        created_at: parse_time(&mr["created_at"]),
        updated_at: parse_time(&mr["updated_at"]),
    }
}

/// Avatars des auteurs : `GET /avatar?email=` (compte GitLab dont l'adresse publique
/// correspond, sinon Gravatar si l'instance l'utilise : écarté, c'est un réglage à part).
pub async fn avatars(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    requests: &[AvatarRequest],
) -> Result<Vec<AvatarResult>, Error> {
    let base = api(account);
    // Une requête par adresse (pas de recherche groupée chez GitLab) : 6 à la fois au plus.
    let lookups: Vec<_> = requests
        .iter()
        .map(|r| {
            let email = r.email.clone();
            let url = reqwest::Url::parse_with_params(
                &format!("{base}/avatar"),
                &[("size", "96"), ("email", r.email.as_str())],
            );
            async move {
                let avatar = match url {
                    Ok(url) => get(client, url.as_str(), token).await.ok(),
                    Err(_) => None,
                }
                .and_then(|v| v["avatar_url"].as_str().map(str::to_string))
                .filter(|u| !u.contains("gravatar.com"));
                AvatarResult { email, url: avatar }
            }
        })
        .collect();
    let results: Vec<AvatarResult> = stream::iter(lookups)
        .buffer_unordered(PR_DETAILS_PARALLEL)
        .collect()
        .await;
    Ok(results)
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
        .json(&json!({ "title": title, "key": key }))
        .send()
        .await
        .map_err(net_error)?;
    check_status(response).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `GET /user` : adresse publique vide quand elle n'est pas renseignée (adresse du compte
    /// alors), ou renseignée.
    #[test]
    fn verification_du_compte() {
        let private = parse_user(&json!({
            "username": "sylvain", "name": "Sylvain", "public_email": "",
            "email": "compte@exemple.fr", "avatar_url": "https://gitlab.com/a.png"
        }));
        assert_eq!(private.username.as_deref(), Some("sylvain"));
        assert_eq!(private.email.as_deref(), Some("compte@exemple.fr"));
        let public = parse_user(&json!({
            "username": "sylvain", "public_email": "public@exemple.fr", "email": "c@exemple.fr"
        }));
        assert_eq!(public.email.as_deref(), Some("public@exemple.fr"));
        assert_eq!(public.name, None);
    }

    #[test]
    fn etats() {
        assert_eq!(pipeline_state("running"), CheckState::Pending);
        assert_eq!(pipeline_state("failed"), CheckState::Failure);
        assert_eq!(pipeline_state("canceled"), CheckState::Neutral);
        assert_eq!(
            encode_project("groupe/sous/projet"),
            "groupe%2Fsous%2Fprojet"
        );
        // Caractères de l'URL du remote qui changeraient l'adresse visée.
        assert_eq!(encode_project("grp/proj#x?y"), "grp%2Fproj%23x%3Fy");
    }
}
