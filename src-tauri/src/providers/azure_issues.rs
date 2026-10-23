//! Azure Boards : éléments de travail (Bug, User Story, Task, Issue…) du projet du dépôt et
//! tableaux de l'équipe par défaut. Les listes passent par WIQL puis une lecture groupée des
//! champs ; les textes (description, commentaires) sont en HTML, convertis en Markdown simple
//! pour l'affichage. Portées du PAT : « Work Items (Read) », « (Read & write) » pour modifier.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use futures::future::join_all;
use gitsune_core::types::HostedRepo;
use gitsune_core::{bail, err, Error};
use serde_json::{json, Value};

use super::azure::{base, encode, API};
use super::issues::*;
use super::{check_status, net_error, parse_time, text, PrFilter};
use crate::accounts::Account;

const READ_SCOPE: &str = "Work Items (Read)";
const WRITE_SCOPE: &str = "Work Items (Read & write)";
const HOST: &str = "dev.azure.com";

/// Résultats WIQL gardés au plus (le total affiché est plafonné d'autant).
const MAX_IDS: usize = 500;
/// Éléments de la liste des issues (les plus récemment modifiés).
const LIST_SIZE: usize = 50;
/// Taille d'un lot de `workitemsbatch` (limite de l'API).
const BATCH: usize = 200;

/// Champs lus pour un élément de travail.
const FIELDS: &[&str] = &[
    "System.Id",
    "System.Title",
    "System.State",
    "System.WorkItemType",
    "System.AssignedTo",
    "System.CreatedBy",
    "System.Tags",
    "System.CreatedDate",
    "System.ChangedDate",
    "System.CommentCount",
    "System.IterationPath",
    "System.BoardColumn",
    "Microsoft.VSTS.Common.ClosedDate",
];

/// Catégories de types masquées (tests, revues de code, retours…).
const HIDDEN_CATEGORIES: &[&str] = &[
    "Microsoft.HiddenCategory",
    "Microsoft.TestCaseCategory",
    "Microsoft.TestPlanCategory",
    "Microsoft.TestSuiteCategory",
    "Microsoft.SharedStepCategory",
    "Microsoft.SharedParameterCategory",
    "Microsoft.CodeReviewRequestCategory",
    "Microsoft.CodeReviewResponseCategory",
    "Microsoft.FeedbackRequestCategory",
    "Microsoft.FeedbackResponseCategory",
];

/* ── Requêtes ─────────────────────────────────────────────────────────────── */

/// Requête à l'API (authentification Basic avec le PAT). Un refus (403, ou 401 qui cite une
/// permission) devient `MissingScope` avec la permission attendue.
async fn request(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    token: &str,
    body: Option<(Value, &str)>,
    scope: &str,
) -> Result<Value, Error> {
    let mut builder = client
        .request(method, url)
        .basic_auth("", Some(token))
        .header("Accept", "application/json");
    if let Some((body, content_type)) = body {
        builder = builder
            .header("Content-Type", content_type)
            .body(body.to_string());
    }
    let response = builder.send().await.map_err(net_error)?;
    // Un PAT refusé renvoie souvent 203 + page de connexion HTML.
    if response.status().as_u16() == 203 {
        bail!(TokenRejected, HOST);
    }
    let status = response.status().as_u16();
    if status == 401 || status == 403 {
        let body = response.text().await.unwrap_or_default();
        return Err(refusal(status, &body, scope));
    }
    check_status(response)
        .await?
        .json()
        .await
        .map_err(|e| err!(ProviderApi, HOST).detail(e))
}

/// Refus d'Azure DevOps : permission manquante si le message parle d'autorisation ou de
/// portée, sinon jeton refusé (401) ou accès interdit (403).
pub(crate) fn refusal(status: u16, body: &str, scope: &str) -> Error {
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| text(&v["message"]))
        .unwrap_or_default();
    let lower = message.to_lowercase();
    let scoped = lower.contains("scope") || lower.contains("not authorized");
    match status {
        403 => err!(MissingScope, scope).detail(message),
        _ if scoped => err!(MissingScope, scope).detail(message),
        _ => err!(TokenRejected, HOST).detail(message),
    }
}

async fn get(client: &reqwest::Client, url: &str, token: &str) -> Result<Value, Error> {
    request(client, reqwest::Method::GET, url, token, None, READ_SCOPE).await
}

async fn post_json(
    client: &reqwest::Client,
    url: &str,
    token: &str,
    body: Value,
    scope: &str,
) -> Result<Value, Error> {
    request(
        client,
        reqwest::Method::POST,
        url,
        token,
        Some((body, "application/json")),
        scope,
    )
    .await
}

/// Modification JSON Patch d'un élément de travail (création ou mise à jour).
async fn patch(
    client: &reqwest::Client,
    method: reqwest::Method,
    url: &str,
    token: &str,
    ops: Vec<Value>,
) -> Result<Value, Error> {
    request(
        client,
        method,
        url,
        token,
        Some((Value::Array(ops), "application/json-patch+json")),
        WRITE_SCOPE,
    )
    .await
}

/// Organisation et projet du dépôt, et leurs adresses.
struct Ctx {
    /// `https://dev.azure.com/{org}`
    org: String,
    /// `https://dev.azure.com/{org}/{projet}`
    project: String,
    project_name: String,
}

fn ctx(hosted: &HostedRepo) -> Ctx {
    let project_name = hosted
        .project
        .clone()
        .unwrap_or_else(|| hosted.name.clone());
    let org = base(&hosted.owner);
    Ctx {
        project: format!("{org}/{}", encode(&project_name)),
        org,
        project_name,
    }
}

fn op(path: &str, value: Value) -> Value {
    json!({ "op": "add", "path": path, "value": value })
}

/* ── Types d'éléments (mis en cache quelques minutes) ─────────────────────── */

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct ItemState {
    pub name: String,
    /// `Proposed`, `InProgress`, `Resolved`, `Completed`, `Removed`.
    pub category: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct ItemType {
    pub name: String,
    pub states: Vec<ItemState>,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct Types {
    /// Types visibles (ni désactivés, ni masqués), dans l'ordre de l'API.
    pub visible: Vec<ItemType>,
}

impl Types {
    fn get(&self, name: &str) -> Option<&ItemType> {
        self.visible
            .iter()
            .find(|t| t.name.eq_ignore_ascii_case(name))
    }

    /// Catégorie d'un état (tous types confondus si le type est inconnu).
    pub fn category(&self, kind: &str, state: &str) -> Option<&str> {
        fn in_type<'a>(t: &'a ItemType, state: &str) -> Option<&'a str> {
            t.states
                .iter()
                .find(|s| s.name.eq_ignore_ascii_case(state))
                .map(|s| s.category.as_str())
        }
        self.get(kind)
            .and_then(|t| in_type(t, state))
            .or_else(|| self.visible.iter().find_map(|t| in_type(t, state)))
    }

    /// États d'une catégorie, tous types confondus (filtres WIQL), sans doublon.
    pub fn states_in(&self, categories: &[&str]) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for s in self.visible.iter().flat_map(|t| &t.states) {
            if categories.contains(&s.category.as_str()) && !out.contains(&s.name) {
                out.push(s.name.clone());
            }
        }
        out
    }

    /// Premier état d'un type dans une des catégories, par ordre de préférence.
    pub fn first_state(&self, kind: &str, categories: &[&str]) -> Option<String> {
        let t = self.get(kind)?;
        categories.iter().find_map(|c| {
            t.states
                .iter()
                .find(|s| s.category == *c)
                .map(|s| s.name.clone())
        })
    }
}

/// Types visibles d'après la liste des types et leurs catégories.
pub(crate) fn parse_types(types: &Value, categories: &Value) -> Types {
    let hidden: Vec<String> = array(&categories["value"])
        .filter(|c| {
            c["referenceName"]
                .as_str()
                .is_some_and(|r| HIDDEN_CATEGORIES.contains(&r))
        })
        .flat_map(|c| array(&c["workItemTypes"]))
        .filter_map(|t| text(&t["name"]))
        .collect();
    Types {
        visible: array(&types["value"])
            .filter(|t| t["isDisabled"].as_bool() != Some(true))
            .filter_map(|t| {
                let name = text(&t["name"])?;
                (!hidden.contains(&name)).then(|| ItemType {
                    states: array(&t["states"])
                        .map(|s| ItemState {
                            name: text(&s["name"]).unwrap_or_default(),
                            category: text(&s["category"]).unwrap_or_default(),
                        })
                        .collect(),
                    name,
                })
            })
            .collect(),
    }
}

type Cache = Mutex<HashMap<String, (Instant, Types)>>;

fn cache() -> &'static Cache {
    static CACHE: OnceLock<Cache> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

async fn types(client: &reqwest::Client, token: &str, c: &Ctx) -> Result<Types, Error> {
    let key = c.project.clone();
    if let Some((at, types)) = cache().lock().ok().and_then(|m| m.get(&key).cloned()) {
        if at.elapsed() < Duration::from_secs(600) {
            return Ok(types);
        }
    }
    let types_url = format!("{}/_apis/wit/workitemtypes?{API}", c.project);
    let categories_url = format!("{}/_apis/wit/workitemtypecategories?{API}", c.project);
    let (types, categories) = futures::join!(
        get(client, &types_url, token),
        get(client, &categories_url, token)
    );
    let parsed = parse_types(&types?, &categories.unwrap_or(Value::Null));
    if let Ok(mut map) = cache().lock() {
        map.insert(key, (Instant::now(), parsed.clone()));
    }
    Ok(parsed)
}

/* ── Conversion ───────────────────────────────────────────────────────────── */

fn array(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

/// Identité Azure (`IdentityRef`) : l'adresse (`uniqueName`) sert d'identifiant.
fn identity(value: &Value) -> Option<IssueUser> {
    let name = text(&value["displayName"]);
    let login = text(&value["uniqueName"]).or_else(|| name.clone())?;
    Some(IssueUser {
        name: name.filter(|n| n != &login),
        login,
        // Les avatars Azure exigent une authentification : non affichables tels quels.
        avatar_url: None,
    })
}

/// Étiquettes (« tags ») : `a; b; c`, sans couleur.
pub(crate) fn tags(value: &Value) -> Vec<IssueLabel> {
    value
        .as_str()
        .unwrap_or_default()
        .split(';')
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(|name| IssueLabel {
            name: name.to_string(),
            color: String::new(),
            description: None,
        })
        .collect()
}

/// Dernier segment d'un chemin d'itération (`Projet\Sprint 12` → `Sprint 12`) ; rien pour
/// l'itération racine.
fn iteration(value: &Value) -> Option<String> {
    let path = value.as_str()?;
    path.contains('\\')
        .then(|| path.rsplit('\\').next().unwrap_or(path).to_string())
}

pub(crate) fn work_item_url(project_web: &str, id: u64) -> String {
    format!("{project_web}/_workitems/edit/{id}")
}

pub(crate) fn parse_work_item(n: &Value, types: &Types, project_web: &str) -> Issue {
    let f = &n["fields"];
    let id = n["id"]
        .as_u64()
        .or_else(|| f["System.Id"].as_u64())
        .unwrap_or(0);
    let kind = text(&f["System.WorkItemType"]).unwrap_or_default();
    let state = text(&f["System.State"]).unwrap_or_default();
    let category = types.category(&kind, &state).unwrap_or_default();
    let closed = matches!(category, "Completed" | "Removed");
    let changed = parse_time(&f["System.ChangedDate"]);
    Issue {
        id: id.to_string(),
        number: id,
        title: text(&f["System.Title"]).unwrap_or_default(),
        state: if closed {
            IssueState::Closed
        } else {
            IssueState::Open
        },
        state_reason: match category {
            "Completed" => Some(IssueStateReason::Completed),
            "Removed" => Some(IssueStateReason::NotPlanned),
            _ => None,
        },
        author: identity(&f["System.CreatedBy"]),
        labels: tags(&f["System.Tags"]),
        assignees: identity(&f["System.AssignedTo"]).into_iter().collect(),
        comments: f["System.CommentCount"].as_u64().unwrap_or(0),
        milestone: iteration(&f["System.IterationPath"]),
        url: work_item_url(project_web, id),
        created_at: parse_time(&f["System.CreatedDate"]),
        updated_at: changed,
        closed_at: closed.then(|| {
            Some(parse_time(&f["Microsoft.VSTS.Common.ClosedDate"]))
                .filter(|t| *t > 0)
                .unwrap_or(changed)
        }),
        work_item_type: Some(kind).filter(|k| !k.is_empty()),
        state_name: Some(state).filter(|s| !s.is_empty()),
    }
}

/// Chaîne WIQL : apostrophes doublées.
fn quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

fn quoted_list(values: &[String]) -> String {
    values
        .iter()
        .map(|v| quote(v))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Requête WIQL de la liste des issues.
pub(crate) fn list_wiql(q: &IssueQuery, types: &Types) -> String {
    let mut clauses = vec!["[System.TeamProject] = @project".to_string()];
    let kinds: Vec<String> = types.visible.iter().map(|t| t.name.clone()).collect();
    if !kinds.is_empty() {
        clauses.push(format!(
            "[System.WorkItemType] IN ({})",
            quoted_list(&kinds)
        ));
    }
    let closed = types.states_in(&["Completed", "Removed"]);
    if !closed.is_empty() {
        match q.state {
            PrFilter::Open => {
                clauses.push(format!("[System.State] NOT IN ({})", quoted_list(&closed)))
            }
            PrFilter::Closed => {
                clauses.push(format!("[System.State] IN ({})", quoted_list(&closed)))
            }
            PrFilter::All => {}
        }
    }
    for tag in &q.labels {
        clauses.push(format!("[System.Tags] CONTAINS {}", quote(tag)));
    }
    if q.assigned_to_me {
        clauses.push("[System.AssignedTo] = @Me".into());
    }
    if q.created_by_me {
        clauses.push("[System.CreatedBy] = @Me".into());
    }
    let search = q.search.trim();
    if let Ok(id) = search.trim_start_matches('#').parse::<u64>() {
        clauses.push(format!("[System.Id] = {id}"));
    } else if !search.is_empty() {
        clauses.push(format!("[System.Title] CONTAINS {}", quote(search)));
    }
    format!(
        "SELECT [System.Id] FROM WorkItems WHERE {} ORDER BY [System.ChangedDate] DESC",
        clauses.join(" AND ")
    )
}

async fn wiql(
    client: &reqwest::Client,
    token: &str,
    c: &Ctx,
    query: String,
) -> Result<Vec<u64>, Error> {
    let result = post_json(
        client,
        &format!("{}/_apis/wit/wiql?$top={MAX_IDS}&{API}", c.project),
        token,
        json!({ "query": query }),
        READ_SCOPE,
    )
    .await?;
    Ok(array(&result["workItems"])
        .filter_map(|w| w["id"].as_u64())
        .collect())
}

/// Champs d'éléments par lots de 200, dans l'ordre des identifiants.
async fn fetch_items(
    client: &reqwest::Client,
    token: &str,
    c: &Ctx,
    ids: &[u64],
    extra: &[&str],
) -> Result<Vec<Value>, Error> {
    let url = format!("{}/_apis/wit/workitemsbatch?{API}", c.project);
    let fields: Vec<&str> = FIELDS.iter().chain(extra).copied().collect();
    let batches = join_all(ids.chunks(BATCH).map(|chunk| {
        post_json(
            client,
            &url,
            token,
            json!({ "ids": chunk, "fields": fields, "errorPolicy": "omit" }),
            READ_SCOPE,
        )
    }))
    .await;
    let mut items: Vec<Value> = Vec::new();
    for batch in batches {
        items.extend(array(&batch?["value"]).filter(|v| !v.is_null()).cloned());
    }
    items.sort_by_key(|v| ids.iter().position(|id| v["id"].as_u64() == Some(*id)));
    Ok(items)
}

/// Titres de work items, par lots (`workitemsbatch`, numéros inconnus omis).
pub async fn issue_titles(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    numbers: &[u64],
) -> Result<Vec<IssueTitle>, Error> {
    let c = ctx(hosted);
    let types = types(client, token, &c).await?;
    let items = fetch_items(client, token, &c, numbers, &[]).await?;
    Ok(items
        .iter()
        .map(|n| IssueTitle::of(&parse_work_item(n, &types, &c.project)))
        .collect())
}

/// Adresse de la personne connectée (sert à « M'assigner »).
async fn viewer(client: &reqwest::Client, token: &str, c: &Ctx) -> Option<String> {
    let data = get(
        client,
        &format!("{}/_apis/connectionData?api-version=7.1-preview", c.org),
        token,
    )
    .await
    .ok()?;
    text(&data["authenticatedUser"]["properties"]["Account"]["$value"])
}

/* ── HTML ↔ Markdown ──────────────────────────────────────────────────────── */

fn decode_entity(entity: &str) -> Option<char> {
    match entity {
        "amp" => Some('&'),
        "lt" => Some('<'),
        "gt" => Some('>'),
        "quot" => Some('"'),
        "apos" => Some('\''),
        "nbsp" => Some(' '),
        _ => {
            let number = entity.strip_prefix('#')?;
            let code = match number.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => number.parse().ok()?,
            };
            char::from_u32(code)
        }
    }
}

/// Valeur d'un attribut dans le texte d'une balise (`a href="…"`).
fn attribute(tag: &str, name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let start = lower.find(&format!("{name}="))? + name.len() + 1;
    let rest = &tag[start..];
    let value = match rest.chars().next()? {
        q @ ('"' | '\'') => rest[1..].split(q).next()?,
        _ => rest.split([' ', '>']).next()?,
    };
    Some(value.replace("&amp;", "&"))
}

/// HTML d'Azure (description, commentaires) → Markdown simple : paragraphes, retours à la
/// ligne, listes, titres, gras, italique, code, liens. Les autres balises sont retirées,
/// ainsi que le contenu des `<script>` et `<style>`.
pub(crate) fn html_to_markdown(html: &str) -> String {
    let mut out = String::new();
    let mut lists: Vec<Option<u32>> = Vec::new();
    let mut links: Vec<Option<String>> = Vec::new();
    let mut skip = false;
    let mut pre = false;
    let mut chars = html.char_indices().peekable();
    while let Some((i, ch)) = chars.next() {
        match ch {
            '<' => {
                let Some(end) = html[i..].find('>').map(|e| i + e) else {
                    out.push('<');
                    continue;
                };
                let tag = &html[i + 1..end];
                while chars.peek().is_some_and(|(j, _)| *j <= end) {
                    chars.next();
                }
                let closing = tag.starts_with('/');
                let name: String = tag
                    .trim_start_matches('/')
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric())
                    .collect::<String>()
                    .to_ascii_lowercase();
                if skip {
                    skip = !(closing && (name == "script" || name == "style"));
                    continue;
                }
                match (name.as_str(), closing) {
                    ("script" | "style", false) => skip = true,
                    ("br", _) => out.push('\n'),
                    ("p" | "div" | "table" | "tr" | "blockquote", _) => out.push_str("\n\n"),
                    ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", false) => {
                        let level = name[1..].parse::<usize>().unwrap_or(1);
                        out.push_str(&format!("\n\n{} ", "#".repeat(level)));
                    }
                    ("h1" | "h2" | "h3" | "h4" | "h5" | "h6", true) => out.push_str("\n\n"),
                    ("ul", false) => lists.push(None),
                    ("ol", false) => lists.push(Some(0)),
                    ("ul" | "ol", true) => {
                        lists.pop();
                        out.push('\n');
                    }
                    ("li", false) => {
                        let indent = "  ".repeat(lists.len().saturating_sub(1));
                        let marker = match lists.last_mut() {
                            Some(Some(n)) => {
                                *n += 1;
                                format!("{n}.")
                            }
                            _ => "-".into(),
                        };
                        out.push_str(&format!("\n{indent}{marker} "));
                    }
                    ("b" | "strong", _) => out.push_str("**"),
                    ("i" | "em", _) => out.push('_'),
                    ("code", _) if !pre => out.push('`'),
                    ("pre", false) => {
                        pre = true;
                        out.push_str("\n\n```\n");
                    }
                    ("pre", true) => {
                        pre = false;
                        out.push_str("\n```\n\n");
                    }
                    ("td" | "th", true) => out.push(' '),
                    ("a", false) => {
                        let href = attribute(tag, "href")
                            .filter(|h| h.starts_with("http://") || h.starts_with("https://"));
                        if href.is_some() {
                            out.push('[');
                        }
                        links.push(href);
                    }
                    ("a", true) => {
                        if let Some(Some(href)) = links.pop() {
                            out.push_str(&format!("]({href})"));
                        }
                    }
                    ("img", _) => {
                        if let Some(alt) = attribute(tag, "alt").filter(|a| !a.is_empty()) {
                            out.push_str(&alt);
                        }
                    }
                    _ => {}
                }
            }
            _ if skip => {}
            '&' => {
                let entity: String = html[i + 1..]
                    .chars()
                    .take_while(|c| *c != ';' && c.is_ascii_alphanumeric() || *c == '#')
                    .take(10)
                    .collect();
                let decoded = html[i + 1 + entity.len()..]
                    .starts_with(';')
                    .then(|| decode_entity(&entity))
                    .flatten();
                match decoded {
                    Some(c) => {
                        out.push(c);
                        for _ in 0..=entity.len() {
                            chars.next();
                        }
                    }
                    None => out.push('&'),
                }
            }
            '\n' | '\r' | '\t' if !pre => {
                if !out.ends_with([' ', '\n']) {
                    out.push(' ');
                }
            }
            c => out.push(c),
        }
    }
    tidy(&out)
}

/// Espaces en bout de ligne retirés, au plus une ligne vide d'affilée.
fn tidy(text: &str) -> String {
    let mut lines: Vec<&str> = Vec::new();
    for line in text.lines().map(str::trim_end) {
        if line.trim().is_empty() && lines.last().is_none_or(|l| l.trim().is_empty()) {
            continue;
        }
        lines.push(if line.trim().is_empty() { "" } else { line });
    }
    while lines.last().is_some_and(|l| l.is_empty()) {
        lines.pop();
    }
    lines
        .iter()
        .map(|l| {
            l.strip_prefix(' ')
                .filter(|s| !s.starts_with(' '))
                .unwrap_or(l)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Texte saisi (Markdown) → HTML pour Azure : échappé, paragraphes et retours à la ligne
/// gardés (le Markdown reste lisible tel quel).
pub(crate) fn text_to_html(text: &str) -> String {
    text.replace("\r\n", "\n")
        .split("\n\n")
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(|p| format!("<p>{}</p>", escape_html(p).replace('\n', "<br>")))
        .collect()
}

/* ── Issues ───────────────────────────────────────────────────────────────── */

pub async fn issues(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    q: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    let c = ctx(hosted);
    let types = types(client, token, &c).await?;
    let (ids, me) = futures::join!(
        wiql(client, token, &c, list_wiql(q, &types)),
        viewer(client, token, &c)
    );
    let ids = ids?;
    let shown: Vec<u64> = ids.iter().take(LIST_SIZE).copied().collect();
    let items = if shown.is_empty() {
        Vec::new()
    } else {
        fetch_items(client, token, &c, &shown, &[]).await?
    };
    Ok((
        items
            .iter()
            .map(|n| parse_work_item(n, &types, &c.project))
            .collect(),
        ids.len() as u64,
        me,
    ))
}

pub(crate) fn parse_comment(n: &Value, item_url: &str) -> IssueComment {
    let id = n["id"].as_u64().unwrap_or(0);
    IssueComment {
        id: id.to_string(),
        author: identity(&n["createdBy"]),
        body: html_to_markdown(n["text"].as_str().unwrap_or_default()),
        url: format!("{item_url}#{id}"),
        created_at: parse_time(&n["createdDate"]),
    }
}

/// Numéro d'une PR liée : `vstfs:///Git/PullRequestId/{projet}%2F{dépôt}%2F{numéro}`.
pub(crate) fn pull_request_id(relation: &Value) -> Option<u64> {
    let url = relation["url"].as_str()?;
    let rest = url.strip_prefix("vstfs:///Git/PullRequestId/")?;
    rest.replace("%2F", "/")
        .replace("%2f", "/")
        .rsplit('/')
        .next()?
        .parse()
        .ok()
}

async fn linked_pull_requests(
    client: &reqwest::Client,
    token: &str,
    c: &Ctx,
    relations: &Value,
) -> Vec<LinkedPullRequest> {
    let mut ids: Vec<u64> = array(relations)
        .filter(|r| r["rel"] == "ArtifactLink")
        .filter_map(pull_request_id)
        .collect();
    ids.sort_unstable();
    ids.dedup();
    join_all(ids.into_iter().take(10).map(|id| async move {
        let url = format!("{}/_apis/git/pullrequests/{id}?{API}", c.project);
        let pr = get(client, &url, token).await.ok();
        let web = pr
            .as_ref()
            .and_then(|p| text(&p["repository"]["webUrl"]))
            .map(|w| format!("{w}/pullrequest/{id}"))
            .unwrap_or_else(|| format!("{}/_git/pullrequest/{id}", c.project));
        LinkedPullRequest {
            number: id,
            title: pr
                .as_ref()
                .and_then(|p| text(&p["title"]))
                .unwrap_or_else(|| format!("Pull request {id}")),
            url: web,
            state: match pr.as_ref().and_then(|p| p["status"].as_str()) {
                Some("completed") => "merged",
                Some("abandoned") => "closed",
                _ => "open",
            }
            .into(),
        }
    }))
    .await
}

pub async fn issue_detail(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    let c = ctx(hosted);
    let item_url = format!(
        "{}/_apis/wit/workitems/{number}?$expand=all&{API}",
        c.project
    );
    let comments_url = format!(
        "{}/_apis/wit/workItems/{number}/comments?api-version=7.1-preview.4&order=asc",
        c.project
    );
    let (types, raw, comments, boards) = futures::join!(
        types(client, token, &c),
        get(client, &item_url, token),
        get(client, &comments_url, token),
        team_boards(client, token, &c),
    );
    let (types, raw) = (types?, raw?);
    let issue = parse_work_item(&raw, &types, &c.project);
    let f = &raw["fields"];
    let body = text(&f["System.Description"])
        .filter(|d| !d.trim().is_empty())
        .or_else(|| text(&f["Microsoft.VSTS.TCM.ReproSteps"]))
        .unwrap_or_default();
    let linked = linked_pull_requests(client, token, &c, &raw["relations"]).await;
    let kind = issue.work_item_type.clone().unwrap_or_default();
    let (projects, projects_error) = match boards {
        Ok(boards) => (
            boards
                .iter()
                .filter(|b| b.types.iter().any(|t| t.eq_ignore_ascii_case(&kind)))
                .map(|b| IssueProjectItem {
                    item_id: number.to_string(),
                    project_id: b.summary.id.clone(),
                    project_number: b.summary.number,
                    project_title: b.summary.title.clone(),
                    project_url: b.summary.url.clone(),
                    status: text(&f["System.BoardColumn"]),
                })
                .collect(),
            None,
        ),
        Err(e) => (Vec::new(), Some(e)),
    };
    Ok(IssueDetail {
        body: html_to_markdown(&body),
        comments: array(&comments.map(|c| c["comments"].clone()).unwrap_or_default())
            .map(|n| parse_comment(n, &issue.url))
            .collect(),
        linked_pull_requests: linked,
        projects,
        projects_error,
        issue,
    })
}

/// Équipe par défaut du projet : `(identifiant, nom)`.
async fn default_team(
    client: &reqwest::Client,
    token: &str,
    c: &Ctx,
) -> Result<(String, String), Error> {
    let project = get(
        client,
        &format!("{}/_apis/projects/{}?{API}", c.org, encode(&c.project_name)),
        token,
    )
    .await?;
    let team = &project["defaultTeam"];
    match (text(&team["id"]), text(&team["name"])) {
        (Some(id), Some(name)) => Ok((id, name)),
        _ => Err(err!(ProviderNotFound, HOST)),
    }
}

pub async fn issue_meta(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    let c = ctx(hosted);
    let tags_url = format!("{}/_apis/wit/tags?api-version=7.1-preview.1", c.project);
    let (types, tags, team, me) = futures::join!(
        types(client, token, &c),
        get(client, &tags_url, token),
        default_team(client, token, &c),
        viewer(client, token, &c),
    );
    let members = match team {
        Ok((team, _)) => get(
            client,
            &format!(
                "{}/_apis/projects/{}/teams/{team}/members?$top=200&{API}",
                c.org,
                encode(&c.project_name)
            ),
            token,
        )
        .await
        .ok(),
        Err(_) => None,
    };
    let mut people: Vec<IssueUser> = members
        .iter()
        .flat_map(|m| array(&m["value"]))
        .filter(|m| m["identity"]["isContainer"].as_bool() != Some(true))
        .filter_map(|m| identity(&m["identity"]))
        .collect();
    people.sort_by_key(|u| {
        u.name
            .clone()
            .unwrap_or_else(|| u.login.clone())
            .to_lowercase()
    });
    let mut labels: Vec<IssueLabel> = array(&tags.unwrap_or_default()["value"])
        .filter_map(|t| text(&t["name"]))
        .map(|name| IssueLabel {
            name,
            color: String::new(),
            description: None,
        })
        .collect();
    labels.sort_by_key(|l| l.name.to_lowercase());
    Ok(IssueMeta {
        labels,
        assignees: people,
        viewer: me,
        work_item_types: types?.visible.into_iter().map(|t| t.name).collect(),
        single_assignee: true,
    })
}

/// Champ de la description selon le type (les bogues des processus Agile, Scrum et CMMI
/// décrivent les étapes de reproduction).
fn description_field(kind: &str) -> &'static str {
    if kind.eq_ignore_ascii_case("bug") {
        "/fields/Microsoft.VSTS.TCM.ReproSteps"
    } else {
        "/fields/System.Description"
    }
}

/// Type par défaut : « Issue » (processus Basic), sinon un type courant présent.
pub(crate) fn default_kind(types: &Types) -> Option<String> {
    [
        "Issue",
        "Bug",
        "User Story",
        "Product Backlog Item",
        "Requirement",
        "Task",
    ]
    .iter()
    .find_map(|k| types.get(k).map(|t| t.name.clone()))
    .or_else(|| types.visible.first().map(|t| t.name.clone()))
}

pub async fn create_issue(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    let c = ctx(hosted);
    let types = types(client, token, &c).await?;
    let kind = issue
        .work_item_type
        .clone()
        .filter(|k| !k.is_empty())
        .or_else(|| default_kind(&types))
        .ok_or_else(|| err!(ProviderApi, HOST).detail("aucun type d'élément de travail"))?;
    let mut ops = vec![op("/fields/System.Title", json!(issue.title.trim()))];
    if !issue.body.trim().is_empty() {
        ops.push(op(
            description_field(&kind),
            json!(text_to_html(&issue.body)),
        ));
    }
    if !issue.labels.is_empty() {
        ops.push(op("/fields/System.Tags", json!(issue.labels.join("; "))));
    }
    if let Some(who) = issue.assignees.first() {
        ops.push(op("/fields/System.AssignedTo", json!(who)));
    }
    let created = patch(
        client,
        reqwest::Method::POST,
        &format!("{}/_apis/wit/workitems/${}?{API}", c.project, encode(&kind)),
        token,
        ops,
    )
    .await?;
    Ok(parse_work_item(&created, &types, &c.project))
}

/// État visé pour fermer ou rouvrir un élément d'un type donné.
pub(crate) fn target_state(
    types: &Types,
    kind: &str,
    state: IssueState,
    reason: Option<IssueStateReason>,
) -> Option<String> {
    match (state, reason) {
        (IssueState::Closed, Some(IssueStateReason::NotPlanned)) => {
            types.first_state(kind, &["Removed", "Completed"])
        }
        (IssueState::Closed, _) => types.first_state(kind, &["Completed"]),
        (IssueState::Open, _) => types.first_state(kind, &["Proposed", "InProgress"]),
    }
}

pub async fn update_issue(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    update: &IssueUpdate,
) -> Result<Issue, Error> {
    let c = ctx(hosted);
    let url = format!("{}/_apis/wit/workitems/{number}?{API}", c.project);
    let types = types(client, token, &c).await?;
    let mut ops = Vec::new();
    if let Some(title) = &update.title {
        ops.push(op("/fields/System.Title", json!(title)));
    }
    if let Some(labels) = &update.labels {
        ops.push(op("/fields/System.Tags", json!(labels.join("; "))));
    }
    if let Some(assignees) = &update.assignees {
        ops.push(op(
            "/fields/System.AssignedTo",
            json!(assignees.first().cloned().unwrap_or_default()),
        ));
    }
    if update.body.is_some() || update.state.is_some() {
        let current = get(client, &url, token).await?;
        let kind = text(&current["fields"]["System.WorkItemType"]).unwrap_or_default();
        if let Some(body) = &update.body {
            ops.push(op(description_field(&kind), json!(text_to_html(body))));
        }
        if let Some(state) = update.state {
            let target = target_state(&types, &kind, state, update.state_reason)
                .ok_or_else(|| err!(ProviderApi, HOST).detail(format!("état pour « {kind} »")))?;
            ops.push(op("/fields/System.State", json!(target)));
        }
    }
    let updated = patch(client, reqwest::Method::PATCH, &url, token, ops).await?;
    Ok(parse_work_item(&updated, &types, &c.project))
}

pub async fn comment_issue(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    let c = ctx(hosted);
    let comment = post_json(
        client,
        &format!(
            "{}/_apis/wit/workItems/{number}/comments?api-version=7.1-preview.4",
            c.project
        ),
        token,
        json!({ "text": text_to_html(body) }),
        WRITE_SCOPE,
    )
    .await?;
    Ok(parse_comment(&comment, &work_item_url(&c.project, number)))
}

/* ── Tableaux d'équipe ────────────────────────────────────────────────────── */

/// Tableau d'un niveau de backlog de l'équipe par défaut (Stories, Features, Epics…).
#[derive(Debug, Clone, Default)]
pub(crate) struct TeamBoard {
    pub summary: ProjectSummary,
    /// Types d'éléments du niveau de backlog.
    pub types: Vec<String>,
}

/// Tableaux d'après les niveaux de backlog et les tableaux de l'équipe : niveau des
/// exigences d'abord, puis les niveaux de portefeuille ; pas de tableau pour les tâches.
pub(crate) fn parse_team_boards(
    backlogs: &Value,
    boards: &Value,
    team: (&str, &str),
    project_web: &str,
) -> Vec<TeamBoard> {
    let mut levels: Vec<&Value> = array(&backlogs["value"])
        .filter(|b| b["isHidden"].as_bool() != Some(true))
        .filter(|b| b["type"].as_str() != Some("task"))
        .collect();
    levels.sort_by_key(|b| {
        (
            b["type"].as_str() != Some("requirement"),
            b["rank"].as_i64().unwrap_or(0),
        )
    });
    levels
        .iter()
        .filter_map(|level| {
            let name = text(&level["name"])?;
            let board = array(&boards["value"]).find(|b| b["name"].as_str() == Some(&name))?;
            let board_id = text(&board["id"])?;
            Some((name, board_id, level))
        })
        .enumerate()
        .map(|(i, (name, board_id, level))| {
            let types: Vec<String> = array(&level["workItemTypes"])
                .filter_map(|t| text(&t["name"]))
                .collect();
            TeamBoard {
                summary: ProjectSummary {
                    id: format!("{}/{board_id}", team.0),
                    number: i as u64 + 1,
                    title: name.clone(),
                    url: format!(
                        "{project_web}/_boards/board/t/{}/{}",
                        encode(team.1),
                        encode(&name)
                    ),
                    owner: team.1.to_string(),
                    description: Some(types.join(", ")).filter(|d| !d.is_empty()),
                    closed: false,
                    linked: true,
                    items: 0,
                },
                types,
            }
        })
        .collect()
}

async fn team_boards(
    client: &reqwest::Client,
    token: &str,
    c: &Ctx,
) -> Result<Vec<TeamBoard>, Error> {
    let (team_id, team_name) = default_team(client, token, c).await?;
    let team = format!("{}/{}", c.project, encode(&team_id));
    let backlogs_url = format!("{team}/_apis/work/backlogs?api-version=7.1-preview.1");
    let boards_url = format!("{team}/_apis/work/boards?{API}");
    let (backlogs, boards) = futures::join!(
        get(client, &backlogs_url, token),
        get(client, &boards_url, token)
    );
    Ok(parse_team_boards(
        &backlogs?,
        &boards?,
        (&team_id, &team_name),
        &c.project,
    ))
}

pub async fn projects(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<ProjectSummary>, Error> {
    let c = ctx(hosted);
    Ok(team_boards(client, token, &c)
        .await?
        .into_iter()
        .map(|b| b.summary)
        .collect())
}

/// Colonne d'un tableau : nom, type (`incoming`, `inProgress`, `outgoing`) et état associé
/// à chaque type d'élément.
#[derive(Debug, Clone, Default)]
pub(crate) struct Column {
    pub name: String,
    pub kind: String,
    pub description: Option<String>,
    pub states: HashMap<String, String>,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct BoardDef {
    pub columns: Vec<Column>,
    /// Champ qui porte la colonne (`WEF_…_Kanban.Column`).
    pub column_field: Option<String>,
}

impl BoardDef {
    /// Colonne d'un élément : son champ de colonne, sinon d'après son état.
    pub fn column_of(&self, kind: &str, state: &str, field: Option<&str>) -> Option<String> {
        field
            .filter(|f| self.columns.iter().any(|c| c.name == *f))
            .map(str::to_string)
            .or_else(|| {
                self.columns
                    .iter()
                    .find(|c| c.states.get(kind).is_some_and(|s| s == state))
                    .map(|c| c.name.clone())
            })
    }

    pub fn types(&self) -> Vec<String> {
        let mut types: Vec<String> = self
            .columns
            .iter()
            .flat_map(|c| c.states.keys().cloned())
            .collect();
        types.sort();
        types.dedup();
        types
    }

    pub fn field(&self) -> ProjectField {
        ProjectField {
            id: self.column_field.clone().unwrap_or_default(),
            name: String::new(),
            kind: ProjectFieldKind::SingleSelect,
            options: self
                .columns
                .iter()
                .map(|c| ProjectOption {
                    id: c.name.clone(),
                    name: c.name.clone(),
                    color: Some(
                        match c.kind.as_str() {
                            "outgoing" => "green",
                            "inProgress" => "blue",
                            _ => "gray",
                        }
                        .into(),
                    ),
                    description: c.description.clone(),
                })
                .collect(),
        }
    }
}

pub(crate) fn parse_board_def(n: &Value) -> BoardDef {
    BoardDef {
        columns: array(&n["columns"])
            .map(|c| Column {
                name: text(&c["name"]).unwrap_or_default(),
                kind: text(&c["columnType"]).unwrap_or_default(),
                description: text(&c["description"]).filter(|d| !d.is_empty()),
                states: c["stateMappings"]
                    .as_object()
                    .map(|m| {
                        m.iter()
                            .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string())))
                            .collect()
                    })
                    .unwrap_or_default(),
            })
            .collect(),
        column_field: text(&n["fields"]["columnField"]["referenceName"]),
    }
}

/// Identifiants `équipe/tableau` d'un projet (tableau) Azure.
fn split_board_id(id: &str) -> Result<(&str, &str), Error> {
    id.split_once('/')
        .ok_or_else(|| err!(ProviderNotFound, HOST))
}

async fn board_def(
    client: &reqwest::Client,
    token: &str,
    c: &Ctx,
    id: &str,
) -> Result<BoardDef, Error> {
    let (team, board) = split_board_id(id)?;
    let raw = get(
        client,
        &format!(
            "{}/{}/_apis/work/boards/{}?{API}",
            c.project,
            encode(team),
            encode(board)
        ),
        token,
    )
    .await?;
    Ok(parse_board_def(&raw))
}

/// Requête WIQL des éléments d'un tableau : types du niveau, zones de l'équipe, sans les
/// éléments supprimés ni ceux terminés depuis plus d'un mois.
pub(crate) fn board_wiql(kinds: &[String], areas: &Value, types: &Types) -> String {
    let mut clauses = vec![
        "[System.TeamProject] = @project".to_string(),
        format!("[System.WorkItemType] IN ({})", quoted_list(kinds)),
    ];
    let removed = types.states_in(&["Removed"]);
    if !removed.is_empty() {
        clauses.push(format!("[System.State] NOT IN ({})", quoted_list(&removed)));
    }
    let done = types.states_in(&["Completed"]);
    if !done.is_empty() {
        clauses.push(format!(
            "([System.State] NOT IN ({}) OR [System.ChangedDate] >= @Today - 30)",
            quoted_list(&done)
        ));
    }
    let field = text(&areas["field"]["referenceName"]).unwrap_or_else(|| "System.AreaPath".into());
    let areas: Vec<String> = array(&areas["values"])
        .filter_map(|v| {
            let value = text(&v["value"])?;
            Some(if v["includeChildren"].as_bool() == Some(true) {
                format!("[{field}] UNDER {}", quote(&value))
            } else {
                format!("[{field}] = {}", quote(&value))
            })
        })
        .collect();
    if !areas.is_empty() {
        clauses.push(format!("({})", areas.join(" OR ")));
    }
    format!(
        "SELECT [System.Id] FROM WorkItems WHERE {} ORDER BY [System.ChangedDate] DESC",
        clauses.join(" AND ")
    )
}

pub async fn project_board(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    project_id: &str,
) -> Result<ProjectBoard, Error> {
    let c = ctx(hosted);
    let (team, _) = split_board_id(project_id)?;
    let areas_url = format!(
        "{}/{}/_apis/work/teamsettings/teamfieldvalues?{API}",
        c.project,
        encode(team)
    );
    let (def, types, boards, areas) = futures::join!(
        board_def(client, token, &c, project_id),
        types(client, token, &c),
        team_boards(client, token, &c),
        get(client, &areas_url, token),
    );
    let (def, types) = (def?, types?);
    let summary = boards?
        .into_iter()
        .find(|b| b.summary.id == project_id)
        .map(|b| b.summary)
        .ok_or_else(|| err!(ProviderNotFound, HOST))?;
    let kinds = def.types();
    let ids = if kinds.is_empty() {
        Vec::new()
    } else {
        wiql(
            client,
            token,
            &c,
            board_wiql(&kinds, &areas.unwrap_or_default(), &types),
        )
        .await?
    };
    let extra: Vec<&str> = def.column_field.as_deref().into_iter().collect();
    let raw = if ids.is_empty() {
        Vec::new()
    } else {
        fetch_items(client, token, &c, &ids, &extra).await?
    };
    let items: Vec<ProjectItem> = raw
        .iter()
        .map(|n| {
            let issue = parse_work_item(n, &types, &c.project);
            let f = &n["fields"];
            let kind = issue.work_item_type.clone().unwrap_or_default();
            let field = def
                .column_field
                .as_deref()
                .and_then(|name| f[name].as_str())
                .or_else(|| f["System.BoardColumn"].as_str());
            ProjectItem {
                id: issue.number.to_string(),
                kind: ProjectItemKind::Issue,
                content_id: Some(issue.id.clone()),
                number: Some(issue.number),
                url: Some(issue.url.clone()),
                state: Some(
                    match issue.state {
                        IssueState::Open => "open",
                        IssueState::Closed => "closed",
                    }
                    .into(),
                ),
                repository: Some(format!("{}/{}", hosted.owner, hosted.name)),
                status: def.column_of(
                    &kind,
                    issue.state_name.as_deref().unwrap_or_default(),
                    field,
                ),
                iteration: issue.milestone.clone(),
                work_item_type: issue.work_item_type.clone(),
                title: issue.title,
                labels: issue.labels,
                assignees: issue.assignees,
            }
        })
        .collect();
    let field = def.field();
    Ok(ProjectBoard {
        project: ProjectSummary {
            items: items.len() as u64,
            ..summary
        },
        status_field: Some(field.clone()),
        fields: vec![field],
        truncated: ids.len() >= MAX_IDS,
        items,
    })
}

/// Opérations pour amener un élément dans une colonne : l'état associé à la colonne pour
/// son type (s'il change), puis le champ de colonne du tableau.
pub(crate) fn move_ops(def: &BoardDef, kind: &str, state: &str, column: &str) -> Vec<Value> {
    let mut ops = Vec::new();
    let target = def.columns.iter().find(|c| c.name == column);
    if let Some(next) = target.and_then(|c| c.states.get(kind)) {
        if next != state {
            ops.push(op("/fields/System.State", json!(next)));
        }
    }
    if let Some(field) = &def.column_field {
        ops.push(op(&format!("/fields/{field}"), json!(column)));
    }
    ops
}

pub async fn move_project_item(
    client: &reqwest::Client,
    _account: &Account,
    token: &str,
    hosted: &HostedRepo,
    target: &ProjectItemMove,
) -> Result<(), Error> {
    let c = ctx(hosted);
    let def = board_def(client, token, &c, &target.project_id).await?;
    let column = target
        .option_id
        .clone()
        .or_else(|| def.columns.first().map(|c| c.name.clone()))
        .ok_or_else(|| err!(ProviderNotFound, HOST))?;
    let url = format!(
        "{}/_apis/wit/workitems/{}?{API}",
        c.project,
        encode(&target.item_id)
    );
    let current = get(client, &url, token).await?;
    let f = &current["fields"];
    let ops = move_ops(
        &def,
        f["System.WorkItemType"].as_str().unwrap_or_default(),
        f["System.State"].as_str().unwrap_or_default(),
        &column,
    );
    patch(client, reqwest::Method::PATCH, &url, token, ops).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use gitsune_core::ErrorCode;

    fn types() -> Types {
        parse_types(
            &json!({"value": [
                {"name": "Bug", "states": [
                    {"name": "New", "category": "Proposed"},
                    {"name": "Active", "category": "InProgress"},
                    {"name": "Resolved", "category": "Resolved"},
                    {"name": "Closed", "category": "Completed"},
                    {"name": "Removed", "category": "Removed"}
                ]},
                {"name": "User Story", "states": [
                    {"name": "New", "category": "Proposed"},
                    {"name": "Closed", "category": "Completed"}
                ]},
                {"name": "Test Case", "states": [{"name": "Design", "category": "Proposed"}]},
                {"name": "Old", "isDisabled": true, "states": []}
            ]}),
            &json!({"value": [
                {"referenceName": "Microsoft.TestCaseCategory", "workItemTypes": [{"name": "Test Case"}]},
                {"referenceName": "Microsoft.BugCategory", "workItemTypes": [{"name": "Bug"}]}
            ]}),
        )
    }

    #[test]
    fn types_et_etats() {
        let types = types();
        let names: Vec<&str> = types.visible.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, ["Bug", "User Story"]);
        assert_eq!(types.category("Bug", "resolved"), Some("Resolved"));
        assert_eq!(
            types.states_in(&["Completed", "Removed"]),
            ["Closed", "Removed"]
        );
        assert_eq!(
            target_state(
                &types,
                "Bug",
                IssueState::Closed,
                Some(IssueStateReason::NotPlanned)
            )
            .as_deref(),
            Some("Removed")
        );
        assert_eq!(
            target_state(
                &types,
                "User Story",
                IssueState::Closed,
                Some(IssueStateReason::NotPlanned)
            )
            .as_deref(),
            Some("Closed")
        );
        assert_eq!(
            target_state(&types, "Bug", IssueState::Open, None).as_deref(),
            Some("New")
        );
        assert_eq!(default_kind(&types).as_deref(), Some("Bug"));
    }

    #[test]
    fn lecture_d_un_element() {
        let item = parse_work_item(
            &json!({"id": 4242, "fields": {
                "System.Title": "Export PDF tronqué",
                "System.State": "Removed",
                "System.WorkItemType": "Bug",
                "System.AssignedTo": {"displayName": "Léa Martin", "uniqueName": "lea@contoso.example"},
                "System.CreatedBy": {"displayName": "MrBiggleux", "uniqueName": "MrBiggleux"},
                "System.Tags": "export; pdf ;",
                "System.CreatedDate": "2024-05-01T08:00:00.12Z",
                "System.ChangedDate": "2024-05-03T08:00:00Z",
                "System.CommentCount": 2,
                "System.IterationPath": "Notylus\\Sprint 12"
            }}),
            &types(),
            "https://dev.azure.com/contoso/Notylus",
        );
        assert_eq!(item.number, 4242);
        assert_eq!(item.state, IssueState::Closed);
        assert_eq!(item.state_reason, Some(IssueStateReason::NotPlanned));
        assert_eq!(item.state_name.as_deref(), Some("Removed"));
        assert_eq!(item.work_item_type.as_deref(), Some("Bug"));
        assert_eq!(item.labels.len(), 2);
        assert_eq!(item.labels[1].name, "pdf");
        assert_eq!(item.assignees[0].login, "lea@contoso.example");
        assert_eq!(item.assignees[0].name.as_deref(), Some("Léa Martin"));
        assert_eq!(item.author.as_ref().unwrap().name, None);
        assert_eq!(item.milestone.as_deref(), Some("Sprint 12"));
        assert_eq!(item.closed_at, Some(item.updated_at));
        assert_eq!(
            item.url,
            "https://dev.azure.com/contoso/Notylus/_workitems/edit/4242"
        );
    }

    #[test]
    fn requetes_wiql() {
        let q = IssueQuery {
            labels: vec!["l'export".into()],
            assigned_to_me: true,
            search: "pdf".into(),
            ..Default::default()
        };
        let wiql = list_wiql(&q, &types());
        assert!(wiql.contains("[System.WorkItemType] IN ('Bug', 'User Story')"));
        assert!(wiql.contains("[System.State] NOT IN ('Closed', 'Removed')"));
        assert!(wiql.contains("[System.Tags] CONTAINS 'l''export'"));
        assert!(wiql.contains("[System.AssignedTo] = @Me"));
        assert!(wiql.contains("[System.Title] CONTAINS 'pdf'"));
        assert!(wiql.ends_with("ORDER BY [System.ChangedDate] DESC"));
        let by_id = list_wiql(
            &IssueQuery {
                state: PrFilter::Closed,
                search: "#12".into(),
                ..Default::default()
            },
            &types(),
        );
        assert!(by_id.contains("[System.State] IN ('Closed', 'Removed')"));
        assert!(by_id.contains("[System.Id] = 12"));

        let board = board_wiql(
            &["Bug".into()],
            &json!({"field": {"referenceName": "System.AreaPath"}, "values": [
                {"value": "Notylus\\Web", "includeChildren": true},
                {"value": "Notylus", "includeChildren": false}
            ]}),
            &types(),
        );
        assert!(board.contains("[System.State] NOT IN ('Removed')"));
        assert!(board.contains("@Today - 30"));
        assert!(board
            .contains("([System.AreaPath] UNDER 'Notylus\\Web' OR [System.AreaPath] = 'Notylus')"));
    }

    #[test]
    fn html_en_markdown() {
        let md = html_to_markdown(
            "<div>Bonjour&nbsp;<b>tout</b> le monde &amp; <i>bienvenue</i>.</div>\
             <div><br></div><ol><li>Ouvrir</li><li>Exporter <a href=\"https://exemple.org/x?a=1&amp;b=2\">ici</a></li></ol>\
             <ul><li>a</li></ul><p>Code : <code>npm&#32;test</code></p>\
             <script>alert(1)</script><a href=\"javascript:alert(1)\">piège</a>",
        );
        assert!(md.starts_with("Bonjour **tout** le monde & _bienvenue_."));
        assert!(md.contains("\n1. Ouvrir\n2. Exporter [ici](https://exemple.org/x?a=1&b=2)"));
        assert!(md.contains("\n- a"));
        assert!(md.contains("`npm test`"));
        assert!(!md.contains("alert"));
        assert!(md.ends_with("piège"));
        assert!(!md.contains("\n\n\n"));
        assert_eq!(
            html_to_markdown("a &lt;b&gt; &unknown; c"),
            "a <b> &unknown; c"
        );
        assert_eq!(
            text_to_html("Ligne 1\nLigne <2>\n\nSuite"),
            "<p>Ligne 1<br>Ligne &lt;2&gt;</p><p>Suite</p>"
        );
    }

    #[test]
    fn tableaux_et_deplacements() {
        let boards = parse_team_boards(
            &json!({"value": [
                {"name": "Epics", "type": "portfolio", "rank": 3, "workItemTypes": [{"name": "Epic"}]},
                {"name": "Tasks", "type": "task", "rank": 0, "workItemTypes": [{"name": "Task"}]},
                {"name": "Stories", "type": "requirement", "rank": 1, "workItemTypes": [{"name": "User Story"}, {"name": "Bug"}]},
                {"name": "Features", "type": "portfolio", "rank": 2, "workItemTypes": [{"name": "Feature"}]}
            ]}),
            &json!({"value": [
                {"id": "b-stories", "name": "Stories"},
                {"id": "b-features", "name": "Features"},
                {"id": "b-epics", "name": "Epics"}
            ]}),
            ("t1", "Notylus Team"),
            "https://dev.azure.com/contoso/Notylus",
        );
        let names: Vec<&str> = boards.iter().map(|b| b.summary.title.as_str()).collect();
        assert_eq!(names, ["Stories", "Features", "Epics"]);
        assert_eq!(boards[0].summary.id, "t1/b-stories");
        assert_eq!(boards[0].types, ["User Story", "Bug"]);
        assert_eq!(
            boards[0].summary.url,
            "https://dev.azure.com/contoso/Notylus/_boards/board/t/Notylus%20Team/Stories"
        );

        let def = parse_board_def(&json!({
            "columns": [
                {"name": "New", "columnType": "incoming", "stateMappings": {"Bug": "New", "User Story": "New"}},
                {"name": "Doing", "columnType": "inProgress", "stateMappings": {"Bug": "Active", "User Story": "Active"}},
                {"name": "Review", "columnType": "inProgress", "stateMappings": {"Bug": "Active", "User Story": "Active"}},
                {"name": "Closed", "columnType": "outgoing", "stateMappings": {"Bug": "Closed", "User Story": "Closed"}}
            ],
            "fields": {"columnField": {"referenceName": "WEF_ABC_Kanban.Column"}}
        }));
        assert_eq!(def.types(), ["Bug", "User Story"]);
        assert_eq!(
            def.column_of("Bug", "Active", Some("Review")).as_deref(),
            Some("Review")
        );
        assert_eq!(
            def.column_of("Bug", "Active", None).as_deref(),
            Some("Doing")
        );
        assert_eq!(
            def.column_of("Bug", "Active", Some("Inconnue")).as_deref(),
            Some("Doing")
        );
        let field = def.field();
        assert_eq!(field.id, "WEF_ABC_Kanban.Column");
        assert_eq!(field.options[3].color.as_deref(), Some("green"));

        let ops = move_ops(&def, "Bug", "Active", "Review");
        assert_eq!(ops.len(), 1, "même état : seule la colonne change");
        assert_eq!(ops[0]["path"], "/fields/WEF_ABC_Kanban.Column");
        let ops = move_ops(&def, "Bug", "Active", "Closed");
        assert_eq!(ops[0]["path"], "/fields/System.State");
        assert_eq!(ops[0]["value"], "Closed");
    }

    #[test]
    fn refus_et_liens() {
        assert_eq!(refusal(403, "{}", READ_SCOPE).code, ErrorCode::MissingScope);
        assert_eq!(
            refusal(
                401,
                r#"{"message":"The user is not authorized to access this resource."}"#,
                WRITE_SCOPE
            )
            .subject
            .as_deref(),
            Some(WRITE_SCOPE)
        );
        assert_eq!(refusal(401, "", READ_SCOPE).code, ErrorCode::TokenRejected);
        assert_eq!(
            pull_request_id(
                &json!({"rel": "ArtifactLink", "url": "vstfs:///Git/PullRequestId/p1%2Fr2%2F57"})
            ),
            Some(57)
        );
        assert_eq!(
            pull_request_id(&json!({"url": "vstfs:///Git/Commit/x"})),
            None
        );
    }
}
