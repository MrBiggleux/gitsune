//! Issues GitLab (API v4) et tableaux d'issues. Un tableau GitLab est fait de listes, une
//! par étiquette, encadrées par les colonnes implicites « Open » et « Closed » : déplacer une
//! carte change donc les étiquettes de l'issue (et la ferme ou la rouvre). Portées du jeton :
//! `read_api` pour lire, `api` pour modifier.

use futures::future::join_all;
use gitsune_core::types::HostedRepo;
use gitsune_core::{err, Error};
use serde_json::{json, Value};

use super::gitlab::{api, encode_project};
use super::issues::*;
use super::{check_status, net_error, parse_time, text, PrFilter};
use crate::accounts::Account;

const READ_SCOPE: &str = "read_api";
const WRITE_SCOPE: &str = "api";

/// Colonnes implicites d'un tableau (identifiants d'option).
pub(crate) const OPEN_COLUMN: &str = "open";
pub(crate) const CLOSED_COLUMN: &str = "closed";

/// Issues chargées au plus pour un tableau (ouvertes, puis fermées récemment).
const BOARD_OPEN_PAGES: usize = 3;

/* ── Requêtes ─────────────────────────────────────────────────────────────── */

/// Requête à l'API : réponse JSON et nombre total de résultats (en-tête `X-Total`). Un refus
/// faute de portée (`insufficient_scope`) devient `MissingScope`.
async fn request(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: Option<Value>,
    scope: &str,
) -> Result<(Value, Option<u64>), Error> {
    let mut builder = client.request(method, url).header("PRIVATE-TOKEN", token);
    if let Some(body) = body {
        builder = builder.json(&body);
    }
    let response = builder.send().await.map_err(net_error)?;
    if response.status().as_u16() == 403 {
        let host = response.url().host_str().unwrap_or_default().to_string();
        let body = response.text().await.unwrap_or_default();
        return Err(scope_error(&host, &body, scope));
    }
    let response = check_status(response).await?;
    let total = response
        .headers()
        .get("x-total")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok());
    let value = response.json().await.map_err(net_error)?;
    Ok((value, total))
}

/// Erreur d'un refus (403) : portée manquante si GitLab le dit, sinon accès refusé.
pub(crate) fn scope_error(host: &str, body: &str, scope: &str) -> Error {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    if parsed["error"] == "insufficient_scope" || body.contains("insufficient_scope") {
        let wanted = text(&parsed["scope"])
            .and_then(|s| s.split_whitespace().next().map(str::to_string))
            .unwrap_or_else(|| scope.to_string());
        return err!(MissingScope, wanted)
            .detail(text(&parsed["error_description"]).unwrap_or_default());
    }
    let message = text(&parsed["message"]).unwrap_or_default();
    err!(Forbidden, host.to_string()).detail(message)
}

async fn get(client: &reqwest::Client, url: &str, token: &str) -> Result<Value, Error> {
    Ok(
        request(client, reqwest::Method::GET, url, token, None, READ_SCOPE)
            .await?
            .0,
    )
}

async fn send(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: Value,
) -> Result<Value, Error> {
    Ok(request(client, method, url, token, Some(body), WRITE_SCOPE)
        .await?
        .0)
}

fn project_url(account: &Account, hosted: &HostedRepo) -> String {
    format!(
        "{}/projects/{}",
        api(account),
        encode_project(&format!("{}/{}", hosted.owner, hosted.name))
    )
}

/// Paramètre d'URL encodé (recherche, étiquettes).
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

/* ── Conversion ───────────────────────────────────────────────────────────── */

fn array(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn user(value: &Value) -> Option<IssueUser> {
    let login = text(&value["username"])?;
    let name = text(&value["name"]).filter(|n| n != &login);
    Some(IssueUser {
        login,
        avatar_url: text(&value["avatar_url"]),
        name,
    })
}

/// Couleur GitLab (`#rrggbb`) → hexadécimal sans `#`.
pub(crate) fn color(value: &Value) -> String {
    text(value)
        .map(|c| c.trim_start_matches('#').to_ascii_lowercase())
        .filter(|c| c.len() == 6 && c.chars().all(|ch| ch.is_ascii_hexdigit()))
        .unwrap_or_default()
}

/// Étiquette : objet détaillé (`with_labels_details=true`) ou simple nom.
fn label(value: &Value) -> IssueLabel {
    match value.as_str() {
        Some(name) => IssueLabel {
            name: name.to_string(),
            color: String::new(),
            description: None,
        },
        None => IssueLabel {
            name: text(&value["name"]).unwrap_or_default(),
            color: color(&value["color"]),
            description: text(&value["description"]).filter(|d| !d.is_empty()),
        },
    }
}

pub(crate) fn parse_issue(n: &Value) -> Issue {
    let closed = n["state"].as_str() == Some("closed");
    let kind = text(&n["issue_type"])
        .or_else(|| text(&n["type"]).map(|t| t.to_ascii_lowercase()))
        .filter(|t| t != "issue");
    Issue {
        id: n["id"].as_u64().map(|i| i.to_string()).unwrap_or_default(),
        number: n["iid"].as_u64().unwrap_or(0),
        title: text(&n["title"]).unwrap_or_default(),
        state: if closed {
            IssueState::Closed
        } else {
            IssueState::Open
        },
        state_reason: closed.then_some(IssueStateReason::Completed),
        author: user(&n["author"]),
        labels: array(&n["labels"]).map(label).collect(),
        assignees: array(&n["assignees"]).filter_map(user).collect(),
        comments: n["user_notes_count"].as_u64().unwrap_or(0),
        milestone: text(&n["milestone"]["title"]),
        url: text(&n["web_url"]).unwrap_or_default(),
        created_at: parse_time(&n["created_at"]),
        updated_at: parse_time(&n["updated_at"]),
        closed_at: Some(parse_time(&n["closed_at"])).filter(|t| *t > 0),
        work_item_type: kind,
        state_name: None,
    }
}

fn parse_note(n: &Value, issue_url: &str) -> IssueComment {
    let id = n["id"].as_u64().unwrap_or(0);
    IssueComment {
        id: id.to_string(),
        author: user(&n["author"]),
        body: text(&n["body"]).unwrap_or_default(),
        url: format!("{issue_url}#note_{id}"),
        created_at: parse_time(&n["created_at"]),
    }
}

fn merge_request(n: &Value) -> Option<LinkedPullRequest> {
    Some(LinkedPullRequest {
        number: n["iid"].as_u64()?,
        title: text(&n["title"]).unwrap_or_default(),
        url: text(&n["web_url"]).unwrap_or_default(),
        state: match n["state"].as_str() {
            Some("merged") => "merged",
            Some("closed") | Some("locked") => "closed",
            _ => "open",
        }
        .into(),
    })
}

/// Paramètres de la liste : état, étiquettes, « moi », texte ou numéro.
pub(crate) fn list_params(q: &IssueQuery, viewer: Option<&str>) -> String {
    let mut params = vec![
        format!(
            "state={}",
            match q.state {
                PrFilter::Open => "opened",
                PrFilter::Closed => "closed",
                PrFilter::All => "all",
            }
        ),
        "order_by=updated_at".into(),
        "sort=desc".into(),
        "per_page=50".into(),
        "with_labels_details=true".into(),
        // Sans cela, GitLab limite la liste aux issues que l'on a ouvertes (jeton personnel).
        "scope=all".into(),
    ];
    if !q.labels.is_empty() {
        let labels: Vec<String> = q.labels.iter().map(|l| query_value(l)).collect();
        params.push(format!("labels={}", labels.join(",")));
    }
    if let Some(viewer) = viewer {
        if q.assigned_to_me {
            params.push(format!("assignee_username={}", query_value(viewer)));
        }
        if q.created_by_me {
            params.push(format!("author_username={}", query_value(viewer)));
        }
    }
    let search = q.search.trim();
    if let Ok(iid) = search.trim_start_matches('#').parse::<u64>() {
        params.push(format!("iids[]={iid}"));
    } else if !search.is_empty() {
        params.push(format!("search={}", query_value(search)));
    }
    params.join("&")
}

/* ── Issues ───────────────────────────────────────────────────────────────── */

async fn viewer(client: &reqwest::Client, account: &Account, token: &str) -> Option<String> {
    get(client, &format!("{}/user", api(account)), token)
        .await
        .ok()
        .and_then(|u| text(&u["username"]))
}

pub async fn issues(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    q: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    let me = viewer(client, account, token).await;
    let url = format!(
        "{}/issues?{}",
        project_url(account, hosted),
        list_params(q, me.as_deref())
    );
    let (list, total) = request(client, reqwest::Method::GET, &url, token, None, READ_SCOPE)
        .await
        .map_err(|e| disabled(e, hosted))?;
    let items: Vec<Issue> = array(&list).map(parse_issue).collect();
    let total = total.unwrap_or(items.len() as u64);
    Ok((items, total, me))
}

/// Titres d'issues par numéro interne (`iids[]`), en une requête.
pub async fn issue_titles(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    numbers: &[u64],
) -> Result<Vec<IssueTitle>, Error> {
    let iids: String = numbers.iter().map(|n| format!("&iids[]={n}")).collect();
    let url = format!("{}/issues?per_page=100{iids}", project_url(account, hosted));
    let list = get(client, &url, token).await?;
    Ok(array(&list)
        .map(|n| IssueTitle::of(&parse_issue(n)))
        .collect())
}

/// Un 404 sur les issues d'un projet existant : le suivi des issues y est désactivé.
fn disabled(error: Error, hosted: &HostedRepo) -> Error {
    if error.code == gitsune_core::ErrorCode::ProviderNotFound {
        err!(IssuesDisabled, format!("{}/{}", hosted.owner, hosted.name))
    } else {
        error
    }
}

pub async fn issue_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    let base = format!("{}/issues/{number}", project_url(account, hosted));
    let issue_url = format!("{base}?with_labels_details=true");
    let notes_url = format!("{base}/notes?sort=asc&order_by=created_at&per_page=100");
    let related_url = format!("{base}/related_merge_requests");
    let closing_url = format!("{base}/closed_by");
    let (issue, notes, related, closing, boards) = futures::join!(
        get(client, &issue_url, token),
        get(client, &notes_url, token),
        get(client, &related_url, token),
        get(client, &closing_url, token),
        boards(client, account, token, hosted),
    );
    let raw = issue?;
    let issue = parse_issue(&raw);
    let mut linked: Vec<LinkedPullRequest> = Vec::new();
    for mr in [closing.ok(), related.ok()]
        .iter()
        .flatten()
        .flat_map(array)
        .filter_map(merge_request)
    {
        if !linked.iter().any(|l| l.number == mr.number) {
            linked.push(mr);
        }
    }
    let (projects, projects_error) = match boards {
        Ok(boards) => (
            boards
                .iter()
                .filter(|b| b.contains(&issue))
                .map(|b| IssueProjectItem {
                    item_id: issue.number.to_string(),
                    project_id: b.summary.id.clone(),
                    project_number: b.summary.number,
                    project_title: b.summary.title.clone(),
                    project_url: b.summary.url.clone(),
                    status: Some(b.column_name(&b.column_of(&issue))),
                })
                .collect(),
            None,
        ),
        Err(e) => (Vec::new(), Some(e)),
    };
    Ok(IssueDetail {
        body: text(&raw["description"]).unwrap_or_default(),
        comments: array(&notes?)
            .filter(|n| n["system"].as_bool() != Some(true))
            .map(|n| parse_note(n, &issue.url))
            .collect(),
        linked_pull_requests: linked,
        projects,
        projects_error,
        issue,
    })
}

/// Membres du projet (y compris hérités des groupes), actifs.
async fn members(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<(u64, IssueUser)>, Error> {
    let list = get(
        client,
        &format!("{}/members/all?per_page=100", project_url(account, hosted)),
        token,
    )
    .await?;
    Ok(array(&list)
        .filter(|m| m["state"].as_str().is_none_or(|s| s == "active"))
        .filter_map(|m| Some((m["id"].as_u64()?, user(m)?)))
        .collect())
}

pub async fn issue_meta(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    let labels_url = format!(
        "{}/labels?per_page=100&include_ancestor_groups=true",
        project_url(account, hosted)
    );
    let (labels, people, me) = futures::join!(
        get(client, &labels_url, token),
        members(client, account, token, hosted),
        viewer(client, account, token),
    );
    let mut people: Vec<IssueUser> = people?.into_iter().map(|(_, u)| u).collect();
    people.sort_by_key(|u| u.login.to_lowercase());
    people.dedup_by(|a, b| a.login == b.login);
    Ok(IssueMeta {
        labels: array(&labels?).map(label).collect(),
        assignees: people,
        viewer: me,
        ..Default::default()
    })
}

/// Identifiants GitLab des personnes à assigner (d'après leur nom d'utilisateur).
async fn assignee_ids(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    logins: &[String],
) -> Result<Vec<u64>, Error> {
    if logins.is_empty() {
        return Ok(Vec::new());
    }
    let people = members(client, account, token, hosted).await?;
    Ok(logins
        .iter()
        .filter_map(|login| {
            people
                .iter()
                .find(|(_, u)| &u.login == login)
                .map(|(id, _)| *id)
        })
        .collect())
}

pub async fn create_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    let ids = assignee_ids(client, account, token, hosted, &issue.assignees).await?;
    let created = send(
        client,
        reqwest::Method::POST,
        &format!("{}/issues", project_url(account, hosted)),
        token,
        json!({
            "title": issue.title.trim(),
            "description": issue.body,
            "labels": issue.labels.join(","),
            "assignee_ids": ids,
        }),
    )
    .await?;
    refetch(client, account, token, hosted, &created).await
}

/// L'issue renvoyée par une écriture n'a pas le détail des étiquettes : on la relit.
async fn refetch(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    written: &Value,
) -> Result<Issue, Error> {
    let iid = written["iid"].as_u64().unwrap_or(0);
    match get(
        client,
        &format!(
            "{}/issues/{iid}?with_labels_details=true",
            project_url(account, hosted)
        ),
        token,
    )
    .await
    {
        Ok(full) => Ok(parse_issue(&full)),
        Err(_) => Ok(parse_issue(written)),
    }
}

pub async fn update_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    update: &IssueUpdate,
) -> Result<Issue, Error> {
    let mut body = json!({});
    if let Some(title) = &update.title {
        body["title"] = json!(title);
    }
    if let Some(text) = &update.body {
        body["description"] = json!(text);
    }
    if let Some(labels) = &update.labels {
        body["labels"] = json!(labels.join(","));
    }
    if let Some(assignees) = &update.assignees {
        body["assignee_ids"] =
            json!(assignee_ids(client, account, token, hosted, assignees).await?);
    }
    if let Some(state) = update.state {
        body["state_event"] = json!(match state {
            IssueState::Closed => "close",
            IssueState::Open => "reopen",
        });
    }
    let updated = send(
        client,
        reqwest::Method::PUT,
        &format!("{}/issues/{number}", project_url(account, hosted)),
        token,
        body,
    )
    .await?;
    refetch(client, account, token, hosted, &updated).await
}

pub async fn comment_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    let base = format!("{}/issues/{number}", project_url(account, hosted));
    let note = send(
        client,
        reqwest::Method::POST,
        &format!("{base}/notes"),
        token,
        json!({ "body": body }),
    )
    .await?;
    let web = format!("{}/-/issues/{number}", hosted.web_url);
    Ok(parse_note(&note, &web))
}

/* ── Tableaux ─────────────────────────────────────────────────────────────── */

/// Tableau GitLab : listes (une étiquette chacune) et périmètre (étiquettes, jalon,
/// personne assignée).
#[derive(Debug, Clone, Default)]
pub(crate) struct Board {
    pub summary: ProjectSummary,
    /// Étiquettes des listes, dans l'ordre (listes d'étiquette seulement).
    pub lists: Vec<IssueLabel>,
    pub scope_labels: Vec<String>,
    pub scope_milestone: Option<String>,
    pub scope_assignee: Option<String>,
}

impl Board {
    /// L'issue fait partie du périmètre du tableau.
    pub fn contains(&self, issue: &Issue) -> bool {
        self.scope_labels
            .iter()
            .all(|l| issue.labels.iter().any(|x| &x.name == l))
            && self
                .scope_milestone
                .as_ref()
                .is_none_or(|m| issue.milestone.as_ref() == Some(m))
            && self
                .scope_assignee
                .as_ref()
                .is_none_or(|a| issue.assignees.iter().any(|x| &x.login == a))
    }

    /// Colonne d'une issue : « Closed » si fermée, sinon la première liste dont elle porte
    /// l'étiquette, sinon « Open ».
    pub fn column_of(&self, issue: &Issue) -> String {
        if issue.state == IssueState::Closed {
            return CLOSED_COLUMN.into();
        }
        self.lists
            .iter()
            .find(|l| issue.labels.iter().any(|x| x.name == l.name))
            .map(|l| l.name.clone())
            .unwrap_or_else(|| OPEN_COLUMN.into())
    }

    pub fn column_name(&self, column: &str) -> String {
        match column {
            OPEN_COLUMN => "Open".into(),
            CLOSED_COLUMN => "Closed".into(),
            other => other.into(),
        }
    }

    /// Champ des colonnes : « Open », les listes, « Closed ».
    pub fn field(&self) -> ProjectField {
        let mut options = vec![ProjectOption {
            id: OPEN_COLUMN.into(),
            name: "Open".into(),
            color: Some("gray".into()),
            description: None,
        }];
        options.extend(self.lists.iter().map(|l| ProjectOption {
            id: l.name.clone(),
            name: l.name.clone(),
            color: Some(l.color.clone()).filter(|c| !c.is_empty()),
            description: l.description.clone(),
        }));
        options.push(ProjectOption {
            id: CLOSED_COLUMN.into(),
            name: "Closed".into(),
            color: Some("green".into()),
            description: None,
        });
        ProjectField {
            id: "gitlab-lists".into(),
            name: String::new(),
            kind: ProjectFieldKind::SingleSelect,
            options,
        }
    }
}

pub(crate) fn parse_board(n: &Value, hosted: &HostedRepo) -> Board {
    let id = n["id"].as_u64().unwrap_or(0);
    let mut lists: Vec<(i64, IssueLabel)> = array(&n["lists"])
        .filter(|l| l["label"].is_object())
        .map(|l| (l["position"].as_i64().unwrap_or(0), label(&l["label"])))
        .collect();
    lists.sort_by_key(|(p, _)| *p);
    let name = text(&n["name"]).filter(|s| !s.is_empty());
    Board {
        summary: ProjectSummary {
            id: id.to_string(),
            number: id,
            title: name.unwrap_or_else(|| "Development".into()),
            url: format!("{}/-/boards/{id}", hosted.web_url),
            owner: hosted.owner.clone(),
            description: None,
            closed: false,
            linked: true,
            items: 0,
        },
        lists: lists.into_iter().map(|(_, l)| l).collect(),
        scope_labels: array(&n["labels"])
            .filter_map(|l| text(&l["name"]).or_else(|| text(l)))
            .collect(),
        scope_milestone: text(&n["milestone"]["title"]),
        scope_assignee: text(&n["assignee"]["username"]),
    }
}

async fn boards(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<Board>, Error> {
    let list = get(
        client,
        &format!("{}/boards?per_page=50", project_url(account, hosted)),
        token,
    )
    .await?;
    Ok(array(&list).map(|b| parse_board(b, hosted)).collect())
}

pub async fn projects(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<ProjectSummary>, Error> {
    Ok(boards(client, account, token, hosted)
        .await?
        .into_iter()
        .map(|b| b.summary)
        .collect())
}

async fn board(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    board_id: &str,
) -> Result<Board, Error> {
    let raw = get(
        client,
        &format!(
            "{}/boards/{}",
            project_url(account, hosted),
            query_value(board_id)
        ),
        token,
    )
    .await?;
    Ok(parse_board(&raw, hosted))
}

pub(crate) fn board_item(issue: &Issue, board: &Board, hosted: &HostedRepo) -> ProjectItem {
    ProjectItem {
        id: issue.number.to_string(),
        kind: ProjectItemKind::Issue,
        content_id: Some(issue.id.clone()),
        number: Some(issue.number),
        title: issue.title.clone(),
        url: Some(issue.url.clone()),
        state: Some(
            match issue.state {
                IssueState::Open => "open",
                IssueState::Closed => "closed",
            }
            .into(),
        ),
        repository: Some(format!("{}/{}", hosted.owner, hosted.name)),
        labels: issue.labels.clone(),
        assignees: issue.assignees.clone(),
        status: Some(board.column_of(issue)),
        iteration: issue.milestone.clone(),
        work_item_type: issue.work_item_type.clone(),
    }
}

pub async fn project_board(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    board_id: &str,
) -> Result<ProjectBoard, Error> {
    let board = board(client, account, token, hosted, board_id).await?;
    let base = format!("{}/issues", project_url(account, hosted));
    let mut scope = String::from("&with_labels_details=true&scope=all&order_by=updated_at");
    if !board.scope_labels.is_empty() {
        let labels: Vec<String> = board.scope_labels.iter().map(|l| query_value(l)).collect();
        scope.push_str(&format!("&labels={}", labels.join(",")));
    }
    if let Some(m) = &board.scope_milestone {
        scope.push_str(&format!("&milestone={}", query_value(m)));
    }
    if let Some(a) = &board.scope_assignee {
        scope.push_str(&format!("&assignee_username={}", query_value(a)));
    }
    let mut urls: Vec<String> = (1..=BOARD_OPEN_PAGES)
        .map(|page| format!("{base}?state=opened&per_page=100&page={page}{scope}"))
        .collect();
    urls.push(format!("{base}?state=closed&per_page=50{scope}"));
    let pages = join_all(
        urls.iter()
            .map(|u| request(client, reqwest::Method::GET, u, token, None, READ_SCOPE)),
    )
    .await;
    let mut items: Vec<ProjectItem> = Vec::new();
    let mut truncated = false;
    for (i, page) in pages.into_iter().enumerate() {
        let (list, total) = page?;
        if i == BOARD_OPEN_PAGES - 1 && total.is_some_and(|t| t > (BOARD_OPEN_PAGES * 100) as u64) {
            truncated = true;
        }
        for issue in array(&list).map(parse_issue) {
            if !items.iter().any(|x| x.id == issue.number.to_string()) {
                items.push(board_item(&issue, &board, hosted));
            }
        }
    }
    let field = board.field();
    Ok(ProjectBoard {
        project: ProjectSummary {
            items: items.len() as u64,
            ..board.summary.clone()
        },
        status_field: Some(field.clone()),
        fields: vec![field],
        items,
        truncated,
    })
}

/// Modification d'une issue pour l'amener dans une colonne : étiquettes des autres listes
/// retirées, celle de la colonne ajoutée, issue fermée (« Closed ») ou rouverte.
pub(crate) fn move_body(board: &Board, current: IssueState, column: &str) -> Value {
    let remove: Vec<&str> = board
        .lists
        .iter()
        .map(|l| l.name.as_str())
        .filter(|l| *l != column)
        .collect();
    let mut body = json!({ "remove_labels": remove.join(",") });
    if column != OPEN_COLUMN && column != CLOSED_COLUMN {
        body["add_labels"] = json!(column);
    }
    match (column == CLOSED_COLUMN, current) {
        (true, IssueState::Open) => body["state_event"] = json!("close"),
        (false, IssueState::Closed) => body["state_event"] = json!("reopen"),
        _ => {}
    }
    body
}

pub async fn move_project_item(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    target: &ProjectItemMove,
) -> Result<(), Error> {
    let board = board(client, account, token, hosted, &target.project_id).await?;
    let url = format!(
        "{}/issues/{}",
        project_url(account, hosted),
        query_value(&target.item_id)
    );
    let current = parse_issue(&get(client, &url, token).await?);
    let column = target.option_id.as_deref().unwrap_or(OPEN_COLUMN);
    send(
        client,
        reqwest::Method::PUT,
        &url,
        token,
        move_body(&board, current.state, column),
    )
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use gitsune_core::types::ProviderKind;
    use gitsune_core::ErrorCode;

    fn hosted() -> HostedRepo {
        HostedRepo {
            provider: ProviderKind::Gitlab,
            host: "gitlab.com".into(),
            owner: "groupe/sous".into(),
            name: "projet".into(),
            project: None,
            web_url: "https://gitlab.com/groupe/sous/projet".into(),
        }
    }

    fn issue_json() -> Value {
        json!({
            "id": 9001, "iid": 12, "title": "Plantage au démarrage", "state": "opened",
            "author": {"username": "lea", "name": "Léa Martin", "avatar_url": "https://a/lea.png"},
            "assignees": [{"username": "MrBiggleux", "name": "MrBiggleux"}],
            "labels": [
                {"name": "bug", "color": "#D9534F", "description": "Anomalie"},
                {"name": "Doing", "color": "#428BCA", "description": ""}
            ],
            "user_notes_count": 3, "milestone": {"title": "v1.2"},
            "web_url": "https://gitlab.com/groupe/sous/projet/-/issues/12",
            "created_at": "2024-03-01T10:00:00.000Z", "updated_at": "2024-03-02T10:00:00Z",
            "closed_at": null, "issue_type": "issue"
        })
    }

    #[test]
    fn lecture_d_une_issue() {
        let issue = parse_issue(&issue_json());
        assert_eq!(issue.number, 12);
        assert_eq!(issue.id, "9001");
        assert_eq!(issue.state, IssueState::Open);
        assert_eq!(issue.labels[0].color, "d9534f");
        assert_eq!(issue.labels[1].description, None);
        let author = issue.author.unwrap();
        assert_eq!(author.login, "lea");
        assert_eq!(author.name.as_deref(), Some("Léa Martin"));
        assert_eq!(issue.assignees[0].name, None);
        assert_eq!(issue.milestone.as_deref(), Some("v1.2"));
        assert_eq!(issue.work_item_type, None);
        assert!(issue.created_at > 0);

        let incident = parse_issue(
            &json!({"iid": 1, "state": "closed", "issue_type": "incident", "labels": ["a"]}),
        );
        assert_eq!(incident.state, IssueState::Closed);
        assert_eq!(incident.work_item_type.as_deref(), Some("incident"));
        assert_eq!(incident.labels[0].name, "a");
        assert_eq!(incident.labels[0].color, "");
    }

    #[test]
    fn parametres_de_liste() {
        let q = IssueQuery {
            state: PrFilter::Closed,
            labels: vec!["bug".into(), "à faire".into()],
            assigned_to_me: true,
            created_by_me: false,
            search: "graphe lent".into(),
        };
        let params = list_params(&q, Some("moi"));
        assert!(params.contains("state=closed"));
        assert!(params.contains("labels=bug,%C3%A0%20faire"));
        assert!(params.contains("assignee_username=moi"));
        assert!(!params.contains("author_username"));
        assert!(params.contains("search=graphe%20lent"));
        let by_number = list_params(
            &IssueQuery {
                search: "#42".into(),
                ..Default::default()
            },
            None,
        );
        assert!(by_number.contains("iids[]=42"));
        assert!(by_number.contains("state=opened"));
    }

    #[test]
    fn colonnes_d_un_tableau() {
        let board = parse_board(
            &json!({
                "id": 7, "name": "Développement",
                "labels": [{"name": "équipe-web"}],
                "lists": [
                    {"id": 2, "position": 1, "label": {"name": "Doing", "color": "#428BCA"}},
                    {"id": 1, "position": 0, "label": {"name": "To Do", "color": "#F0AD4E"}},
                    {"id": 3, "position": 2, "assignee": {"username": "lea"}, "label": null}
                ]
            }),
            &hosted(),
        );
        assert_eq!(
            board.summary.url,
            "https://gitlab.com/groupe/sous/projet/-/boards/7"
        );
        let field = board.field();
        let names: Vec<&str> = field.options.iter().map(|o| o.name.as_str()).collect();
        assert_eq!(names, ["Open", "To Do", "Doing", "Closed"]);
        assert_eq!(field.options[1].color.as_deref(), Some("f0ad4e"));

        let mut issue = parse_issue(&issue_json());
        assert!(
            !board.contains(&issue),
            "hors du périmètre (étiquette équipe-web)"
        );
        assert_eq!(board.column_of(&issue), "Doing");
        issue.labels.retain(|l| l.name == "bug");
        assert_eq!(board.column_of(&issue), OPEN_COLUMN);
        issue.state = IssueState::Closed;
        assert_eq!(board.column_of(&issue), CLOSED_COLUMN);

        let item = board_item(&issue, &board, &hosted());
        assert_eq!(item.id, "12");
        assert_eq!(item.repository.as_deref(), Some("groupe/sous/projet"));

        let body = move_body(&board, IssueState::Open, "To Do");
        assert_eq!(body["add_labels"], "To Do");
        assert_eq!(body["remove_labels"], "Doing");
        assert!(body.get("state_event").is_none());
        let body = move_body(&board, IssueState::Open, CLOSED_COLUMN);
        assert_eq!(body["state_event"], "close");
        assert_eq!(body["remove_labels"], "To Do,Doing");
        let body = move_body(&board, IssueState::Closed, OPEN_COLUMN);
        assert_eq!(body["state_event"], "reopen");
        assert!(body.get("add_labels").is_none());
    }

    #[test]
    fn portee_manquante() {
        let error = scope_error(
            "gitlab.com",
            r#"{"error":"insufficient_scope","error_description":"The request requires higher privileges.","scope":"api read_api"}"#,
            READ_SCOPE,
        );
        assert_eq!(error.code, ErrorCode::MissingScope);
        assert_eq!(error.subject.as_deref(), Some("api"));
        let error = scope_error("gitlab.com", r#"{"message":"403 Forbidden"}"#, WRITE_SCOPE);
        assert_eq!(error.code, ErrorCode::Forbidden);
        assert_eq!(
            disabled(err!(ProviderNotFound, "gitlab.com"), &hosted()).code,
            ErrorCode::IssuesDisabled
        );
    }
}
