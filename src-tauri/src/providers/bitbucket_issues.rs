//! Issues Bitbucket Cloud (API 2.0, suivi d'issues intégré au dépôt). Pas de tableaux, une
//! seule personne assignée, une « composante » par issue (présentée comme une étiquette, sans
//! couleur). Authentification Basic : nom d'utilisateur et mot de passe d'application, ou
//! adresse et jeton d'API Atlassian. Portées : `issue` pour lire, `issue:write` pour modifier.

use std::collections::HashMap;
use std::sync::Mutex;

use gitsune_core::types::HostedRepo;
use gitsune_core::{bail, err, Error};
use serde_json::{json, Value};

use super::issues::*;
use super::{net_error, parse_time, text, PrFilter};
use crate::accounts::{Account, AccountCheck};

const API: &str = "https://api.bitbucket.org/2.0";
const HOST: &str = "bitbucket.org";
const READ_SCOPE: &str = "issue";
const WRITE_SCOPE: &str = "issue:write";

/// Portée pour lire le profil (« Account: Read » d'un mot de passe d'application,
/// `read:user:bitbucket` d'un jeton d'API).
const ACCOUNT_SCOPE: &str = "account";

/// Types d'issue proposés à la création.
const KINDS: &[&str] = &["bug", "enhancement", "proposal", "task"];

/* ── Requêtes ─────────────────────────────────────────────────────────────── */

/// Identifiant accepté par compte (nom d'utilisateur ou adresse), retenu pour la session :
/// les requêtes suivantes l'essaient d'abord, au lieu d'être toutes doublées après un 401.
static WORKING_LOGIN: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// Identifiants essayés pour l'authentification Basic : celui qui a déjà fonctionné pour ce
/// compte, sinon le nom d'utilisateur (mot de passe d'application), puis l'adresse du compte
/// (jeton d'API Atlassian).
fn logins(account: &Account) -> Vec<String> {
    let mut out = vec![account.username.clone()];
    if let Some(email) = account.email.as_ref().filter(|e| !e.is_empty()) {
        if !out.contains(email) {
            out.push(email.clone());
        }
    }
    let known = WORKING_LOGIN
        .lock()
        .ok()
        .and_then(|map| map.as_ref()?.get(&account.id).cloned());
    if let Some(index) = known.and_then(|login| out.iter().position(|l| *l == login)) {
        let login = out.remove(index);
        out.insert(0, login);
    }
    out
}

fn remember_login(account: &Account, login: &str) {
    if let Ok(mut map) = WORKING_LOGIN.lock() {
        map.get_or_insert_with(HashMap::new)
            .insert(account.id.clone(), login.to_string());
    }
}

/// Requête à l'API. 401 : identifiants refusés ; 403 : portée manquante ; 404 : introuvable.
async fn request(
    client: &reqwest::Client,
    account: &Account,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: Option<&Value>,
    scope: &str,
) -> Result<Value, Error> {
    // L'API visée est celle de bitbucket.org : le jeton d'un compte d'un autre hôte
    // (Bitbucket Data Center…) n'y est jamais envoyé.
    if !is_cloud_host(&account.host) {
        bail!(UnsupportedProvider, account.host.trim());
    }
    let candidates = logins(account);
    let mut last = err!(TokenRejected, HOST);
    for login in &candidates {
        let mut builder = client
            .request(method.clone(), url)
            .basic_auth(login, Some(token))
            .header("Accept", "application/json");
        if let Some(body) = body {
            builder = builder.json(body);
        }
        let response = builder.send().await.map_err(net_error)?;
        let status = response.status().as_u16();
        if (200..300).contains(&status) {
            remember_login(account, login);
            if status == 204 {
                return Ok(Value::Null);
            }
            return response.json().await.map_err(net_error);
        }
        let text = response.text().await.unwrap_or_default();
        last = api_error(status, &text, scope);
        // Une autre identité ne change rien qu'à un refus d'authentification.
        if status != 401 {
            break;
        }
    }
    Err(last)
}

/// Erreur structurée d'une réponse Bitbucket (`{"type": "error", "error": {"message"}}`).
pub(crate) fn api_error(status: u16, body: &str, scope: &str) -> Error {
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| text(&v["error"]["message"]).or_else(|| text(&v["message"])))
        .unwrap_or_default();
    match status {
        401 => err!(TokenRejected, HOST).detail(message),
        403 => err!(MissingScope, scope).detail(message),
        404 => err!(ProviderNotFound, HOST).detail(message),
        code => err!(ProviderApi, HOST).detail(format!("{code} {message}")),
    }
}

async fn get(
    client: &reqwest::Client,
    account: &Account,
    url: &str,
    token: &str,
) -> Result<Value, Error> {
    request(
        client,
        account,
        reqwest::Method::GET,
        url,
        token,
        None,
        READ_SCOPE,
    )
    .await
}

async fn send(
    client: &reqwest::Client,
    account: &Account,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: Value,
) -> Result<Value, Error> {
    request(
        client,
        account,
        method,
        url,
        token,
        Some(&body),
        WRITE_SCOPE,
    )
    .await
}

/// L'hôte d'un compte est-il Bitbucket Cloud (`bitbucket.org`, avec ou sans schéma) ?
fn is_cloud_host(host: &str) -> bool {
    let host = host.trim().to_ascii_lowercase();
    let host = host
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/');
    host == HOST || host == "www.bitbucket.org"
}

fn repo_url(hosted: &HostedRepo) -> String {
    // Noms repris de l'URL du remote : encodés, ils ne changent pas l'adresse visée.
    format!(
        "{API}/repositories/{}/{}",
        super::azure::encode(&hosted.owner),
        super::azure::encode(&hosted.name)
    )
}

/// Paramètre d'URL encodé (requête BBQL).
fn query_value(value: &str) -> String {
    let mut out = String::new();
    for b in value.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Un 404 sur les issues : le suivi est désactivé si le dépôt, lui, existe.
async fn disabled(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    error: Error,
) -> Error {
    if error.code != gitsune_core::ErrorCode::ProviderNotFound {
        return error;
    }
    match get(client, account, &repo_url(hosted), token).await {
        Ok(repo) if repo["has_issues"].as_bool() != Some(true) => {
            err!(IssuesDisabled, format!("{}/{}", hosted.owner, hosted.name))
        }
        _ => error,
    }
}

/* ── Conversion ───────────────────────────────────────────────────────────── */

fn array(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

/// Personne : l'UUID sert d'identifiant (stable, accepté pour assigner), le nom affiché à part.
fn user(value: &Value) -> Option<IssueUser> {
    let login = text(&value["uuid"]).or_else(|| text(&value["account_id"]))?;
    Some(IssueUser {
        login,
        avatar_url: text(&value["links"]["avatar"]["href"]),
        name: text(&value["display_name"]).or_else(|| text(&value["nickname"])),
    })
}

fn component(name: &str) -> IssueLabel {
    IssueLabel {
        name: name.to_string(),
        color: String::new(),
        description: None,
    }
}

/// États « fermés » de Bitbucket.
const CLOSED_STATES: &[&str] = &["resolved", "closed", "invalid", "duplicate", "wontfix"];
const OPEN_STATES: &[&str] = &["new", "open", "on hold"];

pub(crate) fn parse_issue(n: &Value, hosted: &HostedRepo) -> Issue {
    let id = n["id"].as_u64().unwrap_or(0);
    let state = text(&n["state"]).unwrap_or_default();
    let closed = CLOSED_STATES.contains(&state.as_str());
    let updated = parse_time(&n["updated_on"]);
    Issue {
        id: id.to_string(),
        number: id,
        title: text(&n["title"]).unwrap_or_default(),
        state: if closed {
            IssueState::Closed
        } else {
            IssueState::Open
        },
        state_reason: match state.as_str() {
            "resolved" | "closed" => Some(IssueStateReason::Completed),
            "wontfix" | "invalid" => Some(IssueStateReason::NotPlanned),
            "duplicate" => Some(IssueStateReason::Duplicate),
            _ => None,
        },
        author: user(&n["reporter"]),
        labels: text(&n["component"]["name"])
            .map(|c| vec![component(&c)])
            .unwrap_or_default(),
        assignees: user(&n["assignee"]).into_iter().collect(),
        // L'API ne donne pas le nombre de commentaires dans la liste.
        comments: 0,
        milestone: text(&n["milestone"]["name"]).or_else(|| text(&n["version"]["name"])),
        url: text(&n["links"]["html"]["href"])
            .unwrap_or_else(|| format!("{}/issues/{id}", hosted.web_url)),
        created_at: parse_time(&n["created_on"]),
        updated_at: updated,
        closed_at: closed.then_some(updated),
        work_item_type: text(&n["kind"]),
        state_name: Some(state).filter(|s| !s.is_empty()),
    }
}

fn bbql_string(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

fn any_state(states: &[&str]) -> String {
    let parts: Vec<String> = states
        .iter()
        .map(|s| format!("state={}", bbql_string(s)))
        .collect();
    format!("({})", parts.join(" OR "))
}

/// Filtre BBQL de la liste : état, composantes (étiquettes), « moi », texte ou numéro.
pub(crate) fn bbql(q: &IssueQuery, viewer: Option<&str>) -> String {
    let mut clauses: Vec<String> = Vec::new();
    match q.state {
        PrFilter::Open => clauses.push(any_state(OPEN_STATES)),
        PrFilter::Closed => clauses.push(any_state(CLOSED_STATES)),
        PrFilter::All => {}
    }
    for label in &q.labels {
        clauses.push(format!("component.name={}", bbql_string(label)));
    }
    if let Some(me) = viewer {
        if q.assigned_to_me {
            clauses.push(format!("assignee.uuid={}", bbql_string(me)));
        }
        if q.created_by_me {
            clauses.push(format!("reporter.uuid={}", bbql_string(me)));
        }
    }
    let search = q.search.trim();
    if let Ok(id) = search.trim_start_matches('#').parse::<u64>() {
        clauses.push(format!("id={id}"));
    } else if !search.is_empty() {
        clauses.push(format!("title~{}", bbql_string(search)));
    }
    clauses.join(" AND ")
}

/* ── Issues ───────────────────────────────────────────────────────────────── */

async fn viewer(client: &reqwest::Client, account: &Account, token: &str) -> Option<String> {
    get(client, account, &format!("{API}/user"), token)
        .await
        .ok()
        .and_then(|u| text(&u["uuid"]))
}

pub async fn issues(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    q: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    let me = viewer(client, account, token).await;
    let filter = bbql(q, me.as_deref());
    let mut url = format!("{}/issues?sort=-updated_on&pagelen=50", repo_url(hosted));
    if !filter.is_empty() {
        url.push_str(&format!("&q={}", query_value(&filter)));
    }
    let page = match get(client, account, &url, token).await {
        Ok(page) => page,
        Err(e) => return Err(disabled(client, account, token, hosted, e).await),
    };
    let items: Vec<Issue> = array(&page["values"])
        .map(|n| parse_issue(n, hosted))
        .collect();
    let total = page["size"].as_u64().unwrap_or(items.len() as u64);
    Ok((items, total, me))
}

fn parse_comment(n: &Value, issue_url: &str) -> IssueComment {
    let id = n["id"].as_u64().unwrap_or(0);
    IssueComment {
        id: id.to_string(),
        author: user(&n["user"]),
        body: text(&n["content"]["raw"]).unwrap_or_default(),
        url: text(&n["links"]["html"]["href"])
            .unwrap_or_else(|| format!("{issue_url}#comment-{id}")),
        created_at: parse_time(&n["created_on"]),
    }
}

/// Requête BBQL des numéros donnés : `(id = 1 OR id = 2)`.
pub(crate) fn ids_query(numbers: &[u64]) -> String {
    let ids: Vec<String> = numbers.iter().map(|n| format!("id = {n}")).collect();
    format!("({})", ids.join(" OR "))
}

/// Titres d'issues, en une requête filtrée par numéro.
pub async fn issue_titles(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    numbers: &[u64],
) -> Result<Vec<IssueTitle>, Error> {
    let url = format!(
        "{}/issues?pagelen=50&q={}",
        repo_url(hosted),
        query_value(&ids_query(numbers))
    );
    let list = get(client, account, &url, token).await?;
    Ok(array(&list["values"])
        .map(|n| IssueTitle::of(&parse_issue(n, hosted)))
        .collect())
}

pub async fn issue_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    let base = format!("{}/issues/{number}", repo_url(hosted));
    let comments_url = format!("{base}/comments?pagelen=100&sort=created_on");
    let (raw, comments) = futures::join!(
        get(client, account, &base, token),
        get(client, account, &comments_url, token),
    );
    let raw = raw?;
    let mut issue = parse_issue(&raw, hosted);
    // Les changements d'état laissent des commentaires vides : ils sont écartés.
    let comments: Vec<IssueComment> = array(&comments?["values"])
        .map(|c| parse_comment(c, &issue.url))
        .filter(|c| !c.body.trim().is_empty())
        .collect();
    issue.comments = comments.len() as u64;
    Ok(IssueDetail {
        body: text(&raw["content"]["raw"]).unwrap_or_default(),
        comments,
        linked_pull_requests: Vec::new(),
        projects: Vec::new(),
        projects_error: None,
        issue,
    })
}

pub async fn issue_meta(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    let components_url = format!("{}/components?pagelen=100", repo_url(hosted));
    let members_url = format!(
        "{API}/workspaces/{}/members?pagelen=100",
        super::azure::encode(&hosted.owner)
    );
    let (components, members, me) = futures::join!(
        get(client, account, &components_url, token),
        get(client, account, &members_url, token),
        viewer(client, account, token),
    );
    // Membres de l'espace de travail : portée `account` ; sans elle, pas de liste.
    let mut people: Vec<IssueUser> = members
        .ok()
        .iter()
        .flat_map(|m| array(&m["values"]))
        .filter_map(|m| user(&m["user"]))
        .collect();
    people.sort_by_key(|u| u.name.clone().unwrap_or_default().to_lowercase());
    Ok(IssueMeta {
        labels: array(&components?["values"])
            .filter_map(|c| text(&c["name"]))
            .map(|name| component(&name))
            .collect(),
        assignees: people,
        viewer: me,
        work_item_types: KINDS.iter().map(|k| k.to_string()).collect(),
        single_assignee: true,
    })
}

/// Personne assignée : UUID (`{…}`) ou identifiant de compte Atlassian ; rien pour retirer.
fn assignee(login: Option<&String>) -> Value {
    match login {
        Some(id) if id.starts_with('{') => json!({ "uuid": id }),
        Some(id) => json!({ "account_id": id }),
        None => Value::Null,
    }
}

/// Composante : la première étiquette choisie (une seule par issue chez Bitbucket).
fn component_value(labels: &[String]) -> Value {
    labels
        .first()
        .map(|name| json!({ "name": name }))
        .unwrap_or(Value::Null)
}

pub(crate) fn create_body(issue: &NewIssue) -> Value {
    let kind = issue
        .work_item_type
        .as_deref()
        .filter(|k| KINDS.contains(k))
        .unwrap_or("bug");
    let mut body = json!({
        "title": issue.title.trim(),
        "content": { "raw": issue.body },
        "kind": kind,
        "priority": "major",
    });
    if !issue.labels.is_empty() {
        body["component"] = component_value(&issue.labels);
    }
    if !issue.assignees.is_empty() {
        body["assignee"] = assignee(issue.assignees.first());
    }
    body
}

pub async fn create_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    let created = send(
        client,
        account,
        reqwest::Method::POST,
        &format!("{}/issues", repo_url(hosted)),
        token,
        create_body(issue),
    )
    .await?;
    Ok(parse_issue(&created, hosted))
}

/// État Bitbucket pour une fermeture (selon la raison) ou une réouverture.
pub(crate) fn target_state(state: IssueState, reason: Option<IssueStateReason>) -> &'static str {
    match (state, reason) {
        (IssueState::Open, _) => "open",
        (IssueState::Closed, Some(IssueStateReason::NotPlanned)) => "wontfix",
        (IssueState::Closed, Some(IssueStateReason::Duplicate)) => "duplicate",
        (IssueState::Closed, _) => "resolved",
    }
}

pub(crate) fn update_body(update: &IssueUpdate) -> Value {
    let mut body = json!({});
    if let Some(title) = &update.title {
        body["title"] = json!(title);
    }
    if let Some(text) = &update.body {
        body["content"] = json!({ "raw": text });
    }
    if let Some(labels) = &update.labels {
        body["component"] = component_value(labels);
    }
    if let Some(assignees) = &update.assignees {
        body["assignee"] = assignee(assignees.first());
    }
    if let Some(state) = update.state {
        body["state"] = json!(target_state(state, update.state_reason));
    }
    body
}

pub async fn update_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    update: &IssueUpdate,
) -> Result<Issue, Error> {
    let updated = send(
        client,
        account,
        reqwest::Method::PUT,
        &format!("{}/issues/{number}", repo_url(hosted)),
        token,
        update_body(update),
    )
    .await?;
    Ok(parse_issue(&updated, hosted))
}

pub async fn comment_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    let comment = send(
        client,
        account,
        reqwest::Method::POST,
        &format!("{}/issues/{number}/comments", repo_url(hosted)),
        token,
        json!({ "content": { "raw": body } }),
    )
    .await?;
    Ok(parse_comment(
        &comment,
        &format!("{}/issues/{number}", hosted.web_url),
    ))
}

/* ── Compte ─────────────────────────────────────────────────────────────── */

/// Profil renvoyé par `GET /2.0/user`. Bitbucket ne publie pas d'adresse : l'adresse des
/// commits reste celle saisie (ou celle de l'auteur global).
pub(crate) fn parse_user(user: &Value) -> AccountCheck {
    AccountCheck {
        ok: true,
        username: text(&user["username"]),
        name: text(&user["display_name"]),
        avatar_url: text(&user["links"]["avatar"]["href"]),
        email: None,
        error: None,
        missing_scopes: Vec::new(),
    }
}

/// Vérifie un compte : mêmes identifiants que pour les issues (nom d'utilisateur, puis
/// adresse du compte avec un jeton d'API Atlassian).
pub async fn check(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
) -> Result<AccountCheck, Error> {
    let user = request(
        client,
        account,
        reqwest::Method::GET,
        &format!("{API}/user"),
        token,
        None,
        ACCOUNT_SCOPE,
    )
    .await?;
    Ok(parse_user(&user))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `GET /2.0/user`, et refus réel d'un jeton invalide (401, message de l'API gardé).
    #[test]
    fn hote_de_bitbucket_cloud() {
        for host in [
            "bitbucket.org",
            " https://Bitbucket.org/ ",
            "www.bitbucket.org",
        ] {
            assert!(is_cloud_host(host), "{host}");
        }
        for host in [
            "bitbucket.exemple.fr",
            "bitbucket.org.exemple.fr",
            "evil-bitbucket.org",
            "",
        ] {
            assert!(!is_cloud_host(host), "{host}");
        }
    }

    #[test]
    fn verification_du_compte() {
        let check = parse_user(&json!({
            "username": "sylvain", "display_name": "Sylvain",
            "links": { "avatar": { "href": "https://bitbucket.org/account/sylvain/avatar/" } }
        }));
        assert!(check.ok);
        assert_eq!(check.username.as_deref(), Some("sylvain"));
        assert_eq!(check.name.as_deref(), Some("Sylvain"));
        assert!(check.avatar_url.unwrap().contains("avatar"));
        assert_eq!(check.email, None);
        let refused = api_error(
            401,
            r#"{"type": "error", "error": {"message": "Token is invalid, expired, or not supported for this endpoint."}}"#,
            ACCOUNT_SCOPE,
        );
        assert_eq!(refused.code, gitsune_core::ErrorCode::TokenRejected);
        assert!(refused.detail.unwrap().starts_with("Token is invalid"));
    }
    use gitsune_core::types::ProviderKind;
    use gitsune_core::ErrorCode;

    fn hosted() -> HostedRepo {
        HostedRepo {
            provider: ProviderKind::Bitbucket,
            host: HOST.into(),
            owner: "atelier".into(),
            name: "kitsune-docs".into(),
            project: None,
            web_url: "https://bitbucket.org/atelier/kitsune-docs".into(),
        }
    }

    #[test]
    fn lecture_d_une_issue() {
        let issue = parse_issue(
            &json!({
                "id": 7, "title": "Lien mort dans le guide", "state": "wontfix", "kind": "bug",
                "reporter": {"display_name": "Léa Martin", "uuid": "{1111}", "links": {"avatar": {"href": "https://a/l.png"}}},
                "assignee": null,
                "component": {"name": "guide"}, "milestone": {"name": "v2"},
                "created_on": "2024-02-01T10:00:00.000000+00:00",
                "updated_on": "2024-02-03T10:00:00.000000+00:00",
                "links": {"html": {"href": "https://bitbucket.org/atelier/kitsune-docs/issues/7"}}
            }),
            &hosted(),
        );
        assert_eq!(issue.number, 7);
        assert_eq!(issue.state, IssueState::Closed);
        assert_eq!(issue.state_reason, Some(IssueStateReason::NotPlanned));
        assert_eq!(issue.state_name.as_deref(), Some("wontfix"));
        assert_eq!(issue.work_item_type.as_deref(), Some("bug"));
        assert_eq!(issue.labels[0].name, "guide");
        assert_eq!(issue.labels[0].color, "");
        assert!(issue.assignees.is_empty());
        let author = issue.author.unwrap();
        assert_eq!(author.login, "{1111}");
        assert_eq!(author.name.as_deref(), Some("Léa Martin"));
        assert_eq!(issue.milestone.as_deref(), Some("v2"));
        assert!(issue.created_at > 0);
        assert_eq!(issue.closed_at, Some(issue.updated_at));

        let open = parse_issue(&json!({"id": 3, "state": "on hold"}), &hosted());
        assert_eq!(open.state, IssueState::Open);
        assert_eq!(
            open.url,
            "https://bitbucket.org/atelier/kitsune-docs/issues/3"
        );
    }

    #[test]
    fn filtre_bbql() {
        let q = IssueQuery {
            labels: vec!["guide \"v2\"".into()],
            assigned_to_me: true,
            created_by_me: true,
            search: "lien mort".into(),
            ..Default::default()
        };
        assert_eq!(
            bbql(&q, Some("{me}")),
            "(state=\"new\" OR state=\"open\" OR state=\"on hold\") AND component.name=\"guide \\\"v2\\\"\" \
             AND assignee.uuid=\"{me}\" AND reporter.uuid=\"{me}\" AND title~\"lien mort\""
        );
        let all = bbql(
            &IssueQuery {
                state: PrFilter::All,
                search: "#12".into(),
                ..Default::default()
            },
            None,
        );
        assert_eq!(all, "id=12");
        let closed = bbql(
            &IssueQuery {
                state: PrFilter::Closed,
                assigned_to_me: true,
                ..Default::default()
            },
            None,
        );
        assert!(closed.starts_with("(state=\"resolved\""));
        assert!(
            !closed.contains("assignee"),
            "sans identité, pas de filtre « moi »"
        );
    }

    #[test]
    fn ecritures() {
        let body = create_body(&NewIssue {
            title: " Titre ".into(),
            body: "Texte".into(),
            labels: vec!["guide".into(), "autre".into()],
            assignees: vec!["{2222}".into()],
            work_item_type: Some("task".into()),
        });
        assert_eq!(body["title"], "Titre");
        assert_eq!(body["kind"], "task");
        assert_eq!(body["component"]["name"], "guide");
        assert_eq!(body["assignee"]["uuid"], "{2222}");
        let body = create_body(&NewIssue {
            title: "x".into(),
            work_item_type: Some("inconnu".into()),
            ..Default::default()
        });
        assert_eq!(body["kind"], "bug");
        assert!(body.get("component").is_none());

        let body = update_body(&IssueUpdate {
            state: Some(IssueState::Closed),
            state_reason: Some(IssueStateReason::NotPlanned),
            labels: Some(vec![]),
            assignees: Some(vec!["557058:abc".into()]),
            ..Default::default()
        });
        assert_eq!(body["state"], "wontfix");
        assert!(body["component"].is_null());
        assert_eq!(body["assignee"]["account_id"], "557058:abc");
        assert_eq!(target_state(IssueState::Open, None), "open");
        assert_eq!(target_state(IssueState::Closed, None), "resolved");
    }

    #[test]
    fn erreurs() {
        let error = api_error(
            403,
            r#"{"type":"error","error":{"message":"Your credentials lack one or more required privilege scopes."}}"#,
            WRITE_SCOPE,
        );
        assert_eq!(error.code, ErrorCode::MissingScope);
        assert_eq!(error.subject.as_deref(), Some("issue:write"));
        assert_eq!(
            api_error(401, "", READ_SCOPE).code,
            ErrorCode::TokenRejected
        );
        assert_eq!(
            api_error(404, "", READ_SCOPE).code,
            ErrorCode::ProviderNotFound
        );
        let account = Account {
            id: "a".into(),
            provider: ProviderKind::Bitbucket,
            label: "BB".into(),
            host: HOST.into(),
            username: "moi".into(),
            email: Some("moi@exemple.org".into()),
            organization: None,
            auth: Default::default(),
            tenant: None,
            repo_filter: None,
            ssh_key_path: None,
            avatar_url: None,
            has_token: true,
            has_ssh_passphrase: false,
            is_default: false,
        };
        assert_eq!(logins(&account), ["moi", "moi@exemple.org"]);
    }

    #[test]
    fn requete_des_numeros() {
        assert_eq!(ids_query(&[3, 14]), "(id = 3 OR id = 14)");
    }
}
