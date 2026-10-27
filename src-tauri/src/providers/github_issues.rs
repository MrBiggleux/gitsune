//! GitHub Issues (GraphQL pour la lecture, REST pour les modifications) et GitHub
//! Projects v2 (GraphQL uniquement). Portées du jeton : `repo` (ou « Issues » pour un jeton
//! à granularité fine) ; `read:project` pour lire les projets, `project` pour les modifier.

use gitsune_core::types::HostedRepo;
use gitsune_core::{err, Error};
use serde_json::{json, Value};

use super::github::{api, graphql};
use super::issues::*;
use super::{check_status, net_error, parse_time, text, PrFilter};
use crate::accounts::Account;

/// Éléments de projet chargés au plus (pages de 100).
const MAX_PROJECT_PAGES: usize = 5;

/// Portées attendues selon l'opération (message d'erreur sans portée lisible).
const READ_PROJECT: &str = "read:project";
const WRITE_PROJECT: &str = "project";

/* ── Requêtes ─────────────────────────────────────────────────────────────── */

/// Requête GraphQL ; les erreurs de l'API deviennent des erreurs structurées. `scope` :
/// portée à signaler si GitHub refuse l'accès sans la nommer (projets).
pub(crate) async fn query(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    query: &str,
    variables: Value,
    scope: Option<&str>,
) -> Result<Value, Error> {
    let response = client
        .post(graphql(account))
        .bearer_auth(token)
        .json(&json!({ "query": query, "variables": variables }))
        .send()
        .await
        .map_err(net_error)?;
    let body: Value = check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)?;
    match graphql_error(&account.host, &body, scope) {
        Some(error) => Err(error),
        None => Ok(body["data"].clone()),
    }
}

/// Erreur d'une réponse GraphQL : portée manquante (`INSUFFICIENT_SCOPES`, ou accès refusé
/// à un projet), introuvable, ou message de l'API.
pub(crate) fn graphql_error(host: &str, body: &Value, scope: Option<&str>) -> Option<Error> {
    let errors = body["errors"].as_array().filter(|e| !e.is_empty())?;
    // GitHub renvoie une erreur par champ refusé : messages identiques dédoublonnés.
    let mut messages: Vec<&str> = Vec::new();
    for m in errors.iter().filter_map(|e| e["message"].as_str()) {
        if !messages.contains(&m) {
            messages.push(m);
        }
    }
    let message = messages.join(" ; ");
    let has = |kind: &str| errors.iter().any(|e| e["type"] == kind);
    // Portée manquante : une seule erreur courte, la portée suffit à l'expliquer.
    if has("INSUFFICIENT_SCOPES")
        || messages
            .iter()
            .any(|m| m.contains("has not been granted the required scopes"))
    {
        let wanted = messages
            .iter()
            .find_map(|m| required_scope(m))
            .or(scope.map(str::to_string))
            .unwrap_or_else(|| READ_PROJECT.into());
        return Some(err!(MissingScope, wanted));
    }
    if has("FORBIDDEN") {
        // Jeton à granularité fine sans la permission « Projects » : pas de portée nommée.
        if let Some(scope) = scope {
            return Some(err!(MissingScope, scope).detail(message));
        }
        return Some(err!(Forbidden, host.to_string()).detail(message));
    }
    if has("NOT_FOUND") {
        return Some(err!(ProviderNotFound, host.to_string()).detail(message));
    }
    Some(err!(ProviderApi, host.to_string()).detail(message))
}

/// Portée citée par GitHub : « … requires one of the following scopes: ['read:project'] … ».
pub(crate) fn required_scope(message: &str) -> Option<String> {
    let start = message.find("following scopes: [")? + "following scopes: [".len();
    let rest = &message[start..];
    let scope: String = rest
        .trim_start_matches(['\'', '"'])
        .chars()
        .take_while(|c| !matches!(c, '\'' | '"' | ']' | ','))
        .collect();
    Some(scope.trim().to_string()).filter(|s| !s.is_empty())
}

/// Requête REST qui envoie du JSON (création, modification, commentaire).
async fn send(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: String,
    token: &str,
    body: Value,
) -> Result<Value, Error> {
    let response = client
        .request(method, url)
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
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

fn issues_url(account: &Account, hosted: &HostedRepo) -> String {
    format!(
        "{}/repos/{}/{}/issues",
        api(account),
        hosted.owner,
        hosted.name
    )
}

/* ── Conversion ───────────────────────────────────────────────────────────── */

fn nodes(value: &Value) -> impl Iterator<Item = &Value> {
    value["nodes"].as_array().into_iter().flatten()
}

fn array(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn user(value: &Value) -> Option<IssueUser> {
    Some(IssueUser {
        login: text(&value["login"])?,
        avatar_url: text(&value["avatarUrl"]).or_else(|| text(&value["avatar_url"])),
        name: None,
    })
}

fn label(value: &Value) -> IssueLabel {
    IssueLabel {
        name: text(&value["name"]).unwrap_or_default(),
        color: text(&value["color"]).unwrap_or_else(|| "8b949e".into()),
        description: text(&value["description"]).filter(|d| !d.is_empty()),
    }
}

/// Raison d'état : GraphQL (`NOT_PLANNED`) ou REST (`not_planned`).
fn state_reason(value: &Value) -> Option<IssueStateReason> {
    match value.as_str()?.to_ascii_lowercase().as_str() {
        "completed" => Some(IssueStateReason::Completed),
        "not_planned" => Some(IssueStateReason::NotPlanned),
        "reopened" => Some(IssueStateReason::Reopened),
        "duplicate" => Some(IssueStateReason::Duplicate),
        _ => None,
    }
}

fn issue_state(value: &Value) -> IssueState {
    if value
        .as_str()
        .is_some_and(|s| s.eq_ignore_ascii_case("closed"))
    {
        IssueState::Closed
    } else {
        IssueState::Open
    }
}

/// Issue d'une réponse GraphQL (voir `ISSUE_FIELDS`).
pub(crate) fn parse_issue(n: &Value) -> Issue {
    Issue {
        id: text(&n["id"]).unwrap_or_default(),
        number: n["number"].as_u64().unwrap_or(0),
        title: text(&n["title"]).unwrap_or_default(),
        state: issue_state(&n["state"]),
        state_reason: state_reason(&n["stateReason"]),
        author: user(&n["author"]),
        labels: nodes(&n["labels"]).map(label).collect(),
        assignees: nodes(&n["assignees"]).filter_map(user).collect(),
        comments: n["commentCount"]["totalCount"].as_u64().unwrap_or(0),
        milestone: text(&n["milestone"]["title"]),
        url: text(&n["url"]).unwrap_or_default(),
        created_at: parse_time(&n["createdAt"]),
        updated_at: parse_time(&n["updatedAt"]),
        closed_at: Some(parse_time(&n["closedAt"])).filter(|t| *t > 0),
        ..Default::default()
    }
}

/// Issue d'une réponse REST (création, modification).
pub(crate) fn parse_rest_issue(n: &Value) -> Issue {
    Issue {
        id: text(&n["node_id"]).unwrap_or_default(),
        number: n["number"].as_u64().unwrap_or(0),
        title: text(&n["title"]).unwrap_or_default(),
        state: issue_state(&n["state"]),
        state_reason: state_reason(&n["state_reason"]),
        author: user(&n["user"]),
        labels: array(&n["labels"]).map(label).collect(),
        assignees: array(&n["assignees"]).filter_map(user).collect(),
        comments: n["comments"].as_u64().unwrap_or(0),
        milestone: text(&n["milestone"]["title"]),
        url: text(&n["html_url"]).unwrap_or_default(),
        created_at: parse_time(&n["created_at"]),
        updated_at: parse_time(&n["updated_at"]),
        closed_at: Some(parse_time(&n["closed_at"])).filter(|t| *t > 0),
        ..Default::default()
    }
}

fn parse_comment(n: &Value) -> IssueComment {
    IssueComment {
        id: text(&n["id"])
            .or_else(|| text(&n["node_id"]))
            .unwrap_or_default(),
        author: user(&n["author"]).or_else(|| user(&n["user"])),
        body: text(&n["body"]).unwrap_or_default(),
        url: text(&n["url"])
            .or_else(|| text(&n["html_url"]))
            .unwrap_or_default(),
        created_at: Some(parse_time(&n["createdAt"]))
            .filter(|t| *t > 0)
            .unwrap_or_else(|| parse_time(&n["created_at"])),
    }
}

fn pr_state(n: &Value) -> String {
    match n["state"].as_str() {
        Some("MERGED") => "merged",
        Some("CLOSED") => "closed",
        _ => "open",
    }
    .into()
}

/// PR liées d'après la chronologie (références croisées, liens « fermera »), sans doublon.
pub(crate) fn linked_pull_requests(timeline: &Value) -> Vec<LinkedPullRequest> {
    let mut out: Vec<LinkedPullRequest> = Vec::new();
    for event in nodes(timeline) {
        let pr = if event["source"]["number"].is_u64() {
            &event["source"]
        } else {
            &event["subject"]
        };
        let Some(number) = pr["number"].as_u64() else {
            continue;
        };
        if out.iter().any(|p| p.number == number) {
            continue;
        }
        out.push(LinkedPullRequest {
            number,
            title: text(&pr["title"]).unwrap_or_default(),
            url: text(&pr["url"]).unwrap_or_default(),
            state: pr_state(pr),
        });
    }
    out
}

/// Recherche GitHub : `repo:o/n is:issue is:open label:"bug" assignee:@me … sort:updated-desc`.
pub(crate) fn search_query(hosted: &HostedRepo, q: &IssueQuery) -> String {
    let mut parts = vec![
        format!("repo:{}/{}", hosted.owner, hosted.name),
        "is:issue".to_string(),
    ];
    match q.state {
        PrFilter::Open => parts.push("is:open".into()),
        PrFilter::Closed => parts.push("is:closed".into()),
        PrFilter::All => {}
    }
    for name in &q.labels {
        let name = name.replace('"', "");
        if !name.trim().is_empty() {
            parts.push(format!("label:\"{name}\""));
        }
    }
    if q.assigned_to_me {
        parts.push("assignee:@me".into());
    }
    if q.created_by_me {
        parts.push("author:@me".into());
    }
    let search = q.search.trim();
    if !search.is_empty() {
        parts.push(search.to_string());
    }
    parts.push("sort:updated-desc".into());
    parts.join(" ")
}

/* ── Issues ───────────────────────────────────────────────────────────────── */

const ISSUE_FIELDS: &str = r#"
fragment IssueFields on Issue {
  id number title url state stateReason createdAt updatedAt closedAt
  author { login avatarUrl }
  labels(first: 20) { nodes { name color description } }
  assignees(first: 10) { nodes { login avatarUrl } }
  commentCount: comments { totalCount }
  milestone { title }
}"#;

pub async fn issues(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    q: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    let gql = format!(
        "query($q: String!) {{
          viewer {{ login }}
          search(type: ISSUE, query: $q, first: 50) {{
            issueCount
            nodes {{ ... on Issue {{ ...IssueFields }} }}
          }}
        }}{ISSUE_FIELDS}"
    );
    let data = query(
        client,
        account,
        token,
        &gql,
        json!({ "q": search_query(hosted, q) }),
        None,
    )
    .await?;
    let items = nodes(&data["search"])
        .filter(|n| n["number"].is_u64())
        .map(parse_issue)
        .collect();
    Ok((
        items,
        data["search"]["issueCount"].as_u64().unwrap_or(0),
        text(&data["viewer"]["login"]),
    ))
}

/// Titres d'issues ou de pull requests : une seule requête, un alias par numéro. Un numéro
/// inconnu donne une erreur `NOT_FOUND` pour son alias seulement : les autres restent lus.
pub async fn issue_titles(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    numbers: &[u64],
) -> Result<Vec<IssueTitle>, Error> {
    let fields: String = numbers
        .iter()
        .map(|n| {
            format!(
                "i{n}: issueOrPullRequest(number: {n}) {{ __typename \
                 ... on Issue {{ number title url state }} \
                 ... on PullRequest {{ number title url state }} }} "
            )
        })
        .collect();
    let gql = format!(
        "query($owner: String!, $name: String!) {{ repository(owner: $owner, name: $name) {{ {fields}}} }}"
    );
    let response = client
        .post(graphql(account))
        .bearer_auth(token)
        .json(&json!({ "query": gql, "variables": { "owner": hosted.owner, "name": hosted.name } }))
        .send()
        .await
        .map_err(net_error)?;
    let body: Value = check_status(response)
        .await?
        .json()
        .await
        .map_err(net_error)?;
    let repository = &body["data"]["repository"];
    if repository.is_null() {
        return Err(graphql_error(&account.host, &body, None)
            .unwrap_or_else(|| err!(ProviderNotFound, account.host.clone())));
    }
    Ok(parse_titles(repository))
}

/// Titres d'une réponse à alias (`i12: issueOrPullRequest(…)`).
pub(crate) fn parse_titles(repository: &Value) -> Vec<IssueTitle> {
    let Some(map) = repository.as_object() else {
        return Vec::new();
    };
    let mut titles: Vec<IssueTitle> = map
        .values()
        .filter(|n| n.is_object())
        .map(|n| IssueTitle {
            number: n["number"].as_u64().unwrap_or(0),
            title: text(&n["title"]).unwrap_or_default(),
            state: n["state"].as_str().unwrap_or("open").to_ascii_lowercase(),
            pull_request: n["__typename"].as_str() == Some("PullRequest"),
            url: text(&n["url"]).unwrap_or_default(),
            work_item_type: None,
        })
        .filter(|t| t.number > 0)
        .collect();
    titles.sort_by_key(|t| t.number);
    titles
}

pub async fn issue_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    let gql = format!(
        "query($owner: String!, $name: String!, $number: Int!) {{
          repository(owner: $owner, name: $name) {{
            issue(number: $number) {{
              ...IssueFields
              body
              comments(last: 100) {{ nodes {{ id body url createdAt author {{ login avatarUrl }} }} }}
              timelineItems(first: 50, itemTypes: [CROSS_REFERENCED_EVENT, CONNECTED_EVENT]) {{
                nodes {{
                  ... on CrossReferencedEvent {{ source {{ ... on PullRequest {{ number title url state }} }} }}
                  ... on ConnectedEvent {{ subject {{ ... on PullRequest {{ number title url state }} }} }}
                }}
              }}
            }}
          }}
        }}{ISSUE_FIELDS}"
    );
    let data = query(
        client,
        account,
        token,
        &gql,
        json!({ "owner": hosted.owner, "name": hosted.name, "number": number }),
        None,
    )
    .await?;
    let n = &data["repository"]["issue"];
    if n.is_null() {
        return Err(err!(ProviderNotFound, account.host.clone()).detail(format!("#{number}")));
    }
    let mut detail = IssueDetail {
        issue: parse_issue(n),
        body: text(&n["body"]).unwrap_or_default(),
        comments: nodes(&n["comments"]).map(parse_comment).collect(),
        linked_pull_requests: linked_pull_requests(&n["timelineItems"]),
        ..Default::default()
    };
    // Projets à part : sans la portée `read:project`, le reste du détail reste lisible.
    match issue_projects(client, account, token, &detail.issue.id).await {
        Ok(projects) => detail.projects = projects,
        Err(error) => detail.projects_error = Some(error),
    }
    Ok(detail)
}

async fn issue_projects(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    id: &str,
) -> Result<Vec<IssueProjectItem>, Error> {
    const Q: &str = r#"
query($id: ID!) {
  node(id: $id) {
    ... on Issue {
      projectItems(first: 20) {
        nodes {
          id
          project { id number title url }
          fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
        }
      }
    }
  }
}"#;
    let data = query(
        client,
        account,
        token,
        Q,
        json!({ "id": id }),
        Some(READ_PROJECT),
    )
    .await?;
    Ok(parse_issue_projects(&data["node"]["projectItems"]))
}

pub(crate) fn parse_issue_projects(items: &Value) -> Vec<IssueProjectItem> {
    nodes(items)
        .filter(|n| n["project"]["id"].is_string())
        .map(|n| IssueProjectItem {
            item_id: text(&n["id"]).unwrap_or_default(),
            project_id: text(&n["project"]["id"]).unwrap_or_default(),
            project_number: n["project"]["number"].as_u64().unwrap_or(0),
            project_title: text(&n["project"]["title"]).unwrap_or_default(),
            project_url: text(&n["project"]["url"]).unwrap_or_default(),
            status: text(&n["fieldValueByName"]["name"]),
        })
        .collect()
}

pub async fn issue_meta(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    const Q: &str = r#"
query($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    labels(first: 100, orderBy: {field: NAME, direction: ASC}) { nodes { name color description } }
    assignableUsers(first: 100) { nodes { login avatarUrl } }
  }
}"#;
    let data = query(
        client,
        account,
        token,
        Q,
        json!({ "owner": hosted.owner, "name": hosted.name }),
        None,
    )
    .await?;
    let repo = &data["repository"];
    Ok(IssueMeta {
        labels: nodes(&repo["labels"]).map(label).collect(),
        assignees: nodes(&repo["assignableUsers"]).filter_map(user).collect(),
        viewer: text(&data["viewer"]["login"]),
        ..Default::default()
    })
}

pub async fn create_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    let body = json!({
        "title": issue.title,
        "body": issue.body,
        "labels": issue.labels,
        "assignees": issue.assignees,
    });
    let created = send(
        client,
        reqwest::Method::POST,
        issues_url(account, hosted),
        token,
        body,
    )
    .await?;
    Ok(parse_rest_issue(&created))
}

/// Corps REST d'une modification : seuls les champs présents.
pub(crate) fn update_body(update: &IssueUpdate) -> Value {
    let mut body = serde_json::Map::new();
    if let Some(title) = &update.title {
        body.insert("title".into(), json!(title));
    }
    if let Some(text) = &update.body {
        body.insert("body".into(), json!(text));
    }
    if let Some(state) = update.state {
        let state = match state {
            IssueState::Open => "open",
            IssueState::Closed => "closed",
        };
        body.insert("state".into(), json!(state));
    }
    if let Some(reason) = update.state_reason {
        let reason = match reason {
            IssueStateReason::Completed => "completed",
            IssueStateReason::NotPlanned => "not_planned",
            IssueStateReason::Reopened => "reopened",
            IssueStateReason::Duplicate => "duplicate",
        };
        body.insert("state_reason".into(), json!(reason));
    }
    if let Some(labels) = &update.labels {
        body.insert("labels".into(), json!(labels));
    }
    if let Some(assignees) = &update.assignees {
        body.insert("assignees".into(), json!(assignees));
    }
    Value::Object(body)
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
        reqwest::Method::PATCH,
        format!("{}/{number}", issues_url(account, hosted)),
        token,
        update_body(update),
    )
    .await?;
    Ok(parse_rest_issue(&updated))
}

pub async fn comment_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    let created = send(
        client,
        reqwest::Method::POST,
        format!("{}/{number}/comments", issues_url(account, hosted)),
        token,
        json!({ "body": body }),
    )
    .await?;
    Ok(parse_comment(&created))
}

/* ── Projets ──────────────────────────────────────────────────────────────── */

const PROJECT_FIELDS: &str = r#"
fragment ProjectFields on ProjectV2 {
  id number title url closed shortDescription
  itemCount: items { totalCount }
  owner { ... on User { login } ... on Organization { login } }
}"#;

fn parse_project(n: &Value, linked: bool) -> ProjectSummary {
    ProjectSummary {
        id: text(&n["id"]).unwrap_or_default(),
        number: n["number"].as_u64().unwrap_or(0),
        title: text(&n["title"]).unwrap_or_default(),
        url: text(&n["url"]).unwrap_or_default(),
        owner: text(&n["owner"]["login"]).unwrap_or_default(),
        description: text(&n["shortDescription"]).filter(|d| !d.is_empty()),
        closed: n["closed"].as_bool().unwrap_or(false),
        linked,
        items: n["itemCount"]["totalCount"].as_u64().unwrap_or(0),
    }
}

/// Projets liés au dépôt, puis ceux de son propriétaire (sans doublon) ; ouverts d'abord.
pub(crate) fn parse_projects(repository: &Value) -> Vec<ProjectSummary> {
    let mut out: Vec<ProjectSummary> = nodes(&repository["projectsV2"])
        .map(|n| parse_project(n, true))
        .collect();
    for n in nodes(&repository["owner"]["projectsV2"]) {
        let project = parse_project(n, false);
        if !out.iter().any(|p| p.id == project.id) {
            out.push(project);
        }
    }
    out.retain(|p| !p.id.is_empty());
    // Tri stable : l'ordre de l'API (mise à jour récente) est gardé dans chaque groupe.
    out.sort_by_key(|p| (p.closed, !p.linked));
    out
}

pub async fn projects(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<ProjectSummary>, Error> {
    let gql = format!(
        "query($owner: String!, $name: String!) {{
          repository(owner: $owner, name: $name) {{
            projectsV2(first: 50, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{ nodes {{ ...ProjectFields }} }}
            owner {{
              ... on User {{ projectsV2(first: 50, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{ nodes {{ ...ProjectFields }} }} }}
              ... on Organization {{ projectsV2(first: 50, orderBy: {{field: UPDATED_AT, direction: DESC}}) {{ nodes {{ ...ProjectFields }} }} }}
            }}
          }}
        }}{PROJECT_FIELDS}"
    );
    let data = query(
        client,
        account,
        token,
        &gql,
        json!({ "owner": hosted.owner, "name": hosted.name }),
        Some(READ_PROJECT),
    )
    .await?;
    Ok(parse_projects(&data["repository"]))
}

const BOARD_QUERY: &str = r#"
query($id: ID!, $after: String) {
  node(id: $id) {
    ... on ProjectV2 {
      ...ProjectFields
      fields(first: 50) {
        nodes {
          __typename
          ... on ProjectV2FieldCommon { id name }
          ... on ProjectV2SingleSelectField { options { id name color description } }
          ... on ProjectV2IterationField { configuration { iterations { id title } completedIterations { id title } } }
        }
      }
      items(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id isArchived
          fieldValues(first: 30) {
            nodes {
              __typename
              ... on ProjectV2ItemFieldSingleSelectValue { optionId field { ... on ProjectV2FieldCommon { id } } }
              ... on ProjectV2ItemFieldIterationValue { title field { ... on ProjectV2FieldCommon { id } } }
            }
          }
          content {
            __typename
            ... on Issue {
              id number title url issueState: state stateReason
              repository { nameWithOwner }
              labels(first: 10) { nodes { name color description } }
              assignees(first: 5) { nodes { login avatarUrl } }
            }
            ... on PullRequest {
              id number title url prState: state isDraft
              repository { nameWithOwner }
              labels(first: 10) { nodes { name color description } }
              assignees(first: 5) { nodes { login avatarUrl } }
            }
            ... on DraftIssue { id title assignees(first: 5) { nodes { login avatarUrl } } }
          }
        }
      }
    }
  }
}"#;

pub(crate) fn parse_field(n: &Value) -> Option<ProjectField> {
    let id = text(&n["id"])?;
    let option = |o: &Value| ProjectOption {
        id: text(&o["id"]).unwrap_or_default(),
        name: text(&o["name"])
            .or_else(|| text(&o["title"]))
            .unwrap_or_default(),
        color: text(&o["color"]).map(|c| c.to_ascii_lowercase()),
        description: text(&o["description"]).filter(|d| !d.is_empty()),
    };
    let (kind, options) = match n["__typename"].as_str() {
        Some("ProjectV2SingleSelectField") => (
            ProjectFieldKind::SingleSelect,
            n["options"]
                .as_array()
                .into_iter()
                .flatten()
                .map(option)
                .collect(),
        ),
        Some("ProjectV2IterationField") => {
            let config = &n["configuration"];
            let iterations = config["iterations"].as_array().into_iter().flatten();
            let done = config["completedIterations"]
                .as_array()
                .into_iter()
                .flatten();
            (
                ProjectFieldKind::Iteration,
                iterations.chain(done).map(option).collect(),
            )
        }
        _ => (ProjectFieldKind::Other, Vec::new()),
    };
    Some(ProjectField {
        id,
        name: text(&n["name"]).unwrap_or_default(),
        kind,
        options,
    })
}

/// Champ des colonnes : le champ à choix unique « Status » (quelle que soit la casse),
/// sinon le premier champ à choix unique.
pub(crate) fn status_field(fields: &[ProjectField]) -> Option<ProjectField> {
    let single = || {
        fields
            .iter()
            .filter(|f| f.kind == ProjectFieldKind::SingleSelect)
    };
    single()
        .find(|f| f.name.eq_ignore_ascii_case("status"))
        .or_else(|| single().next())
        .cloned()
}

pub(crate) fn parse_item(n: &Value, status_field: Option<&str>) -> ProjectItem {
    let content = &n["content"];
    let kind = match content["__typename"].as_str() {
        Some("Issue") => ProjectItemKind::Issue,
        Some("PullRequest") => ProjectItemKind::PullRequest,
        Some("DraftIssue") => ProjectItemKind::DraftIssue,
        _ => ProjectItemKind::Redacted,
    };
    let state = match kind {
        ProjectItemKind::Issue => Some(match issue_state(&content["issueState"]) {
            IssueState::Open => "open".to_string(),
            IssueState::Closed => "closed".to_string(),
        }),
        ProjectItemKind::PullRequest => Some(match content["prState"].as_str() {
            Some("MERGED") => "merged".to_string(),
            Some("CLOSED") => "closed".to_string(),
            _ if content["isDraft"].as_bool() == Some(true) => "draft".to_string(),
            _ => "open".to_string(),
        }),
        _ => None,
    };
    let mut status = None;
    let mut iteration = None;
    for value in nodes(&n["fieldValues"]) {
        match value["__typename"].as_str() {
            Some("ProjectV2ItemFieldSingleSelectValue")
                if status_field.is_some() && value["field"]["id"].as_str() == status_field =>
            {
                status = text(&value["optionId"]);
            }
            Some("ProjectV2ItemFieldIterationValue") if iteration.is_none() => {
                iteration = text(&value["title"]);
            }
            _ => {}
        }
    }
    ProjectItem {
        id: text(&n["id"]).unwrap_or_default(),
        kind,
        content_id: text(&content["id"]),
        number: content["number"].as_u64(),
        title: text(&content["title"]).unwrap_or_default(),
        url: text(&content["url"]),
        state,
        repository: text(&content["repository"]["nameWithOwner"]),
        labels: nodes(&content["labels"]).map(label).collect(),
        assignees: nodes(&content["assignees"]).filter_map(user).collect(),
        status,
        iteration,
        work_item_type: None,
    }
}

pub async fn project_board(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    project_id: &str,
) -> Result<ProjectBoard, Error> {
    let gql = format!("{BOARD_QUERY}{PROJECT_FIELDS}");
    let mut board = ProjectBoard::default();
    let mut after: Option<String> = None;
    for page in 0..MAX_PROJECT_PAGES {
        let data = query(
            client,
            account,
            token,
            &gql,
            json!({ "id": project_id, "after": after }),
            Some(READ_PROJECT),
        )
        .await?;
        let node = &data["node"];
        if node["id"].is_null() {
            return Err(err!(ProviderNotFound, account.host.clone()));
        }
        if page == 0 {
            board.project = parse_project(node, false);
            board.fields = nodes(&node["fields"]).filter_map(parse_field).collect();
            board.status_field = status_field(&board.fields);
        }
        let status = board.status_field.as_ref().map(|f| f.id.as_str());
        board.items.extend(
            nodes(&node["items"])
                .filter(|n| n["isArchived"].as_bool() != Some(true))
                .map(|n| parse_item(n, status)),
        );
        let info = &node["items"]["pageInfo"];
        if info["hasNextPage"].as_bool() != Some(true) {
            return Ok(board);
        }
        after = text(&info["endCursor"]);
    }
    board.truncated = true;
    Ok(board)
}

pub async fn move_project_item(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    target: &ProjectItemMove,
) -> Result<(), Error> {
    let (gql, variables) = match &target.option_id {
        Some(option) => (
            r#"mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
              updateProjectV2ItemFieldValue(input: {projectId: $project, itemId: $item, fieldId: $field, value: {singleSelectOptionId: $option}}) { projectV2Item { id } }
            }"#,
            json!({ "project": target.project_id, "item": target.item_id, "field": target.field_id, "option": option }),
        ),
        None => (
            r#"mutation($project: ID!, $item: ID!, $field: ID!) {
              clearProjectV2ItemFieldValue(input: {projectId: $project, itemId: $item, fieldId: $field}) { projectV2Item { id } }
            }"#,
            json!({ "project": target.project_id, "item": target.item_id, "field": target.field_id }),
        ),
    };
    query(client, account, token, gql, variables, Some(WRITE_PROJECT)).await?;
    Ok(())
}

pub async fn add_to_project(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    project_id: &str,
    content_id: &str,
) -> Result<String, Error> {
    const Q: &str = r#"mutation($project: ID!, $content: ID!) {
      addProjectV2ItemById(input: {projectId: $project, contentId: $content}) { item { id } }
    }"#;
    let data = query(
        client,
        account,
        token,
        Q,
        json!({ "project": project_id, "content": content_id }),
        Some(WRITE_PROJECT),
    )
    .await?;
    Ok(text(&data["addProjectV2ItemById"]["item"]["id"]).unwrap_or_default())
}

/// Crée un projet chez le propriétaire du dépôt (personne ou organisation), lié au dépôt.
/// GitHub lui donne d'office un champ « Status » (Todo, In Progress, Done).
pub async fn create_project(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    title: &str,
) -> Result<ProjectSummary, Error> {
    const IDS: &str = r#"query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) { id owner { id } }
    }"#;
    let ids = query(
        client,
        account,
        token,
        IDS,
        json!({ "owner": hosted.owner, "name": hosted.name }),
        None,
    )
    .await?;
    let repository = text(&ids["repository"]["id"]);
    let owner = text(&ids["repository"]["owner"]["id"]);
    let (Some(repository), Some(owner)) = (repository, owner) else {
        return Err(err!(ProviderNotFound, account.host.clone()));
    };
    let gql = format!(
        "mutation($owner: ID!, $repository: ID!, $title: String!) {{
          createProjectV2(input: {{ownerId: $owner, repositoryId: $repository, title: $title}}) {{
            projectV2 {{ ...ProjectFields }}
          }}
        }}{PROJECT_FIELDS}"
    );
    let data = query(
        client,
        account,
        token,
        &gql,
        json!({ "owner": owner, "repository": repository, "title": title.trim() }),
        Some(WRITE_PROJECT),
    )
    .await?;
    Ok(parse_project(&data["createProjectV2"]["projectV2"], true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use gitsune_core::types::ProviderKind;
    use gitsune_core::ErrorCode;

    fn hosted() -> HostedRepo {
        HostedRepo {
            provider: ProviderKind::Github,
            host: "github.com".into(),
            owner: "MrBiggleux".into(),
            name: "gitsune".into(),
            project: None,
            web_url: "https://github.com/MrBiggleux/gitsune".into(),
        }
    }

    #[test]
    fn search_query_filters() {
        let q = IssueQuery {
            state: PrFilter::Open,
            labels: vec!["bug".into(), "good \"first\" issue".into(), " ".into()],
            assigned_to_me: true,
            created_by_me: false,
            search: "  graphe lent ".into(),
        };
        assert_eq!(
            search_query(&hosted(), &q),
            "repo:MrBiggleux/gitsune is:issue is:open label:\"bug\" label:\"good first issue\" \
             assignee:@me graphe lent sort:updated-desc"
        );
        let all = IssueQuery {
            state: PrFilter::All,
            created_by_me: true,
            ..Default::default()
        };
        assert_eq!(
            search_query(&hosted(), &all),
            "repo:MrBiggleux/gitsune is:issue author:@me sort:updated-desc"
        );
    }

    #[test]
    fn issue_graphql_and_rest() {
        let node = json!({
            "id": "I_1", "number": 12, "title": "Graphe lent", "url": "https://github.com/a/b/issues/12",
            "state": "CLOSED", "stateReason": "NOT_PLANNED",
            "createdAt": "2026-10-01T10:00:00Z", "updatedAt": "2026-10-02T10:00:00Z",
            "closedAt": "2026-10-03T10:00:00Z",
            "author": { "login": "alice", "avatarUrl": "https://avatars/alice" },
            "labels": { "nodes": [ { "name": "bug", "color": "d73a4a", "description": "" } ] },
            "assignees": { "nodes": [ { "login": "bob", "avatarUrl": null } ] },
            "commentCount": { "totalCount": 4 },
            "milestone": null
        });
        let issue = parse_issue(&node);
        assert_eq!(issue.number, 12);
        assert_eq!(issue.state, IssueState::Closed);
        assert_eq!(issue.state_reason, Some(IssueStateReason::NotPlanned));
        assert_eq!(issue.labels[0].color, "d73a4a");
        assert_eq!(issue.labels[0].description, None);
        assert_eq!(issue.assignees[0].login, "bob");
        assert_eq!(issue.comments, 4);
        assert!(issue.closed_at.is_some());
        let v = serde_json::to_value(&issue).unwrap();
        assert_eq!(v["stateReason"], "not-planned");
        assert_eq!(v["state"], "closed");
        assert_eq!(v["author"]["avatarUrl"], "https://avatars/alice");

        let rest = json!({
            "node_id": "I_2", "number": 13, "title": "Nouvelle", "html_url": "https://github.com/a/b/issues/13",
            "state": "open", "state_reason": null, "comments": 0,
            "user": { "login": "MrBiggleux", "avatar_url": "https://avatars/me" },
            "labels": [ { "name": "enhancement", "color": "a2eeef", "description": "Nouvelle fonction" } ],
            "assignees": [], "milestone": { "title": "v1.0" },
            "created_at": "2026-10-05T08:00:00Z", "updated_at": "2026-10-05T08:00:00Z", "closed_at": null
        });
        let issue = parse_rest_issue(&rest);
        assert_eq!(issue.id, "I_2");
        assert_eq!(issue.state, IssueState::Open);
        assert_eq!(
            issue.author.unwrap().avatar_url.as_deref(),
            Some("https://avatars/me")
        );
        assert_eq!(issue.milestone.as_deref(), Some("v1.0"));
        assert_eq!(issue.closed_at, None);
    }

    #[test]
    fn linked_prs_without_duplicates() {
        let timeline = json!({ "nodes": [
            { "source": { "number": 40, "title": "fix: graphe", "url": "u40", "state": "MERGED" } },
            { "source": {} },
            { "subject": { "number": 41, "title": "feat", "url": "u41", "state": "OPEN" } },
            { "source": { "number": 40, "title": "fix: graphe", "url": "u40", "state": "MERGED" } }
        ] });
        let prs = linked_pull_requests(&timeline);
        assert_eq!(prs.len(), 2);
        assert_eq!(prs[0].state, "merged");
        assert_eq!(prs[1].number, 41);
    }

    #[test]
    fn update_body_only_present_fields() {
        let body = update_body(&IssueUpdate {
            state: Some(IssueState::Closed),
            state_reason: Some(IssueStateReason::NotPlanned),
            labels: Some(vec!["bug".into()]),
            ..Default::default()
        });
        assert_eq!(
            body,
            json!({ "state": "closed", "state_reason": "not_planned", "labels": ["bug"] })
        );
        assert_eq!(update_body(&IssueUpdate::default()), json!({}));
    }

    #[test]
    fn scope_errors() {
        let body = json!({ "errors": [ {
            "type": "INSUFFICIENT_SCOPES",
            "message": "Your token has not been granted the required scopes to execute this query. The 'projectsV2' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['repo'] scopes."
        } ] });
        let error = graphql_error("github.com", &body, None).unwrap();
        assert_eq!(error.code, ErrorCode::MissingScope);
        assert_eq!(error.subject.as_deref(), Some("read:project"));
        assert_eq!(error.detail, None, "pas de long message : la portée suffit");

        // Une erreur par champ refusé, sans type : une seule erreur de portée.
        let repeated = |field: &str| json!({ "message": format!("Your token has not been granted the required scopes to execute this query. The '{field}' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['repo'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.") });
        let errors: Vec<Value> = ["id", "title", "url", "number"].map(repeated).to_vec();
        let body = json!({ "errors": errors });
        let error = graphql_error("github.com", &body, None).unwrap();
        assert_eq!(error.code, ErrorCode::MissingScope);
        assert_eq!(error.subject.as_deref(), Some("read:project"));

        let twice = json!({ "errors": [ { "message": "Boom" }, { "message": "Boom" } ] });
        assert_eq!(
            graphql_error("github.com", &twice, None)
                .unwrap()
                .detail
                .as_deref(),
            Some("Boom")
        );

        let forbidden = json!({ "errors": [ { "type": "FORBIDDEN", "message": "Resource not accessible by personal access token" } ] });
        let error = graphql_error("github.com", &forbidden, Some(WRITE_PROJECT)).unwrap();
        assert_eq!(error.code, ErrorCode::MissingScope);
        assert_eq!(error.subject.as_deref(), Some("project"));
        let error = graphql_error("github.com", &forbidden, None).unwrap();
        assert_eq!(error.code, ErrorCode::Forbidden);

        let missing =
            json!({ "errors": [ { "type": "NOT_FOUND", "message": "Could not resolve" } ] });
        assert_eq!(
            graphql_error("github.com", &missing, None).unwrap().code,
            ErrorCode::ProviderNotFound
        );
        assert!(graphql_error("github.com", &json!({ "data": {}, "errors": [] }), None).is_none());
        assert_eq!(required_scope("no scope here"), None);
    }

    #[test]
    fn projects_linked_first() {
        let repo = json!({
            "projectsV2": { "nodes": [
                { "id": "P_1", "number": 1, "title": "Feuille de route", "url": "p1", "closed": false,
                  "shortDescription": "", "itemCount": { "totalCount": 12 }, "owner": { "login": "MrBiggleux" } }
            ] },
            "owner": { "projectsV2": { "nodes": [
                { "id": "P_3", "number": 3, "title": "Archive", "url": "p3", "closed": true,
                  "itemCount": { "totalCount": 2 }, "owner": { "login": "MrBiggleux" } },
                { "id": "P_1", "number": 1, "title": "Feuille de route", "url": "p1", "closed": false,
                  "itemCount": { "totalCount": 12 }, "owner": { "login": "MrBiggleux" } },
                { "id": "P_2", "number": 2, "title": "Idées", "url": "p2", "closed": false,
                  "itemCount": { "totalCount": 5 }, "owner": { "login": "MrBiggleux" } }
            ] } }
        });
        let projects = parse_projects(&repo);
        let ids: Vec<&str> = projects.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["P_1", "P_2", "P_3"]);
        assert!(projects[0].linked && !projects[1].linked);
        assert_eq!(projects[0].description, None);
        assert_eq!(projects[0].items, 12);
    }

    #[test]
    fn board_fields_and_items() {
        let fields: Vec<ProjectField> = [
            json!({ "__typename": "ProjectV2Field", "id": "F_title", "name": "Title" }),
            json!({ "__typename": "ProjectV2SingleSelectField", "id": "F_prio", "name": "Priorité",
                    "options": [ { "id": "o_h", "name": "Haute", "color": "RED", "description": "" } ] }),
            json!({ "__typename": "ProjectV2SingleSelectField", "id": "F_status", "name": "status",
                    "options": [
                        { "id": "o_todo", "name": "Todo", "color": "GRAY", "description": "À faire" },
                        { "id": "o_doing", "name": "In progress", "color": "YELLOW", "description": "" },
                        { "id": "o_done", "name": "Done", "color": "GREEN", "description": "" }
                    ] }),
            json!({ "__typename": "ProjectV2IterationField", "id": "F_it", "name": "Sprint",
                    "configuration": { "iterations": [ { "id": "i2", "title": "Sprint 2" } ],
                                       "completedIterations": [ { "id": "i1", "title": "Sprint 1" } ] } }),
            json!({}),
        ]
        .iter()
        .filter_map(parse_field)
        .collect();
        assert_eq!(fields.len(), 4);
        let status = status_field(&fields).unwrap();
        assert_eq!(status.id, "F_status");
        assert_eq!(status.options[1].color.as_deref(), Some("yellow"));
        assert_eq!(fields[3].kind, ProjectFieldKind::Iteration);
        assert_eq!(fields[3].options.len(), 2);
        // Sans champ « Status » : le premier champ à choix unique.
        assert_eq!(status_field(&fields[..2]).unwrap().id, "F_prio");
        assert!(status_field(&fields[..1]).is_none());

        let item = parse_item(
            &json!({
                "id": "PVTI_1",
                "fieldValues": { "nodes": [
                    { "__typename": "ProjectV2ItemFieldSingleSelectValue", "optionId": "o_h", "field": { "id": "F_prio" } },
                    { "__typename": "ProjectV2ItemFieldSingleSelectValue", "optionId": "o_doing", "field": { "id": "F_status" } },
                    { "__typename": "ProjectV2ItemFieldIterationValue", "title": "Sprint 2", "field": { "id": "F_it" } }
                ] },
                "content": { "__typename": "PullRequest", "id": "PR_9", "number": 9, "title": "feat",
                             "url": "u9", "prState": "OPEN", "isDraft": true,
                             "repository": { "nameWithOwner": "MrBiggleux/gitsune" },
                             "labels": { "nodes": [] }, "assignees": { "nodes": [ { "login": "MrBiggleux" } ] } }
            }),
            Some("F_status"),
        );
        assert_eq!(item.kind, ProjectItemKind::PullRequest);
        assert_eq!(item.status.as_deref(), Some("o_doing"));
        assert_eq!(item.state.as_deref(), Some("draft"));
        assert_eq!(item.iteration.as_deref(), Some("Sprint 2"));
        assert_eq!(item.repository.as_deref(), Some("MrBiggleux/gitsune"));

        let draft = parse_item(
            &json!({ "id": "PVTI_2", "fieldValues": { "nodes": [] },
                     "content": { "__typename": "DraftIssue", "id": "DI_1", "title": "Idée" } }),
            Some("F_status"),
        );
        assert_eq!(draft.kind, ProjectItemKind::DraftIssue);
        assert_eq!(draft.status, None);
        assert_eq!(draft.number, None);
        let redacted = parse_item(&json!({ "id": "PVTI_3", "content": null }), None);
        assert_eq!(redacted.kind, ProjectItemKind::Redacted);
        let v = serde_json::to_value(&item).unwrap();
        assert_eq!(v["kind"], "pull-request");
        assert_eq!(v["contentId"], "PR_9");
    }

    #[test]
    fn issue_projects_status() {
        let items = json!({ "nodes": [
            { "id": "PVTI_1", "project": { "id": "P_1", "number": 1, "title": "Feuille de route", "url": "p1" },
              "fieldValueByName": { "name": "Todo" } },
            { "id": "PVTI_2", "project": null }
        ] });
        let projects = parse_issue_projects(&items);
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].status.as_deref(), Some("Todo"));
    }

    #[test]
    fn titres_par_alias() {
        let repository = json!({
            "i12": { "__typename": "Issue", "number": 12, "title": "Graphe", "url": "u12", "state": "CLOSED" },
            "i40": { "__typename": "PullRequest", "number": 40, "title": "fix", "url": "u40", "state": "MERGED" },
            "i99": null
        });
        let titles = parse_titles(&repository);
        assert_eq!(titles.len(), 2);
        assert_eq!(titles[0].state, "closed");
        assert!(!titles[0].pull_request);
        assert_eq!(titles[1].state, "merged");
        assert!(titles[1].pull_request);
    }
}
