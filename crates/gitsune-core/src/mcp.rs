//! Serveur MCP de Gitsune (Model Context Protocol, transport stdio) : les assistants de
//! code (Claude Code, GitHub Copilot, VS Code…) consultent les dépôts connus de Gitsune —
//! registre (`registry.rs`) et espaces de travail — par leur nom, leurs étiquettes, leur
//! état, leurs branches et leurs derniers commits.
//!
//! - Lecture seule par défaut : les outils de lecture ne modifient ni un dépôt ni un réglage.
//! - Outils d'écriture (créer une branche, extraire, committer, remiser, récupérer, tirer,
//!   pousser, ouvrir un dépôt) sur un second réglage, coupé par défaut : le serveur ne touche
//!   jamais un dépôt lui-même, il passe la demande à l'application ouverte (`mcp_bridge`),
//!   qui la fait confirmer par l'utilisateur et l'exécute comme ses propres opérations.
//! - Seuls les dépôts connus de Gitsune sont accessibles, jamais un chemin quelconque.
//! - Désactivé par défaut (`mcp.json`, Réglages › IA) : lancé désactivé, le serveur refuse.
//!
//! JSON-RPC 2.0, un message par ligne (transport stdio de MCP). Descriptions des outils en
//! anglais : elles s'adressent aux modèles, comme les consignes de `ai.rs`.

use std::collections::BTreeSet;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::registry::{self, Registry};
use crate::{diff, repo, stats, workspace};

/// Versions du protocole comprises (la plus récente d'abord).
const PROTOCOL_VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
/// Les espaces de travail sont parcourus de nouveau au-delà de ce délai.
const SCAN_TTL: Duration = Duration::from_secs(30);
/// Fichiers, branches et dépôts renvoyés au plus par un appel.
const MAX_FILES: usize = 200;
const MAX_ITEMS: usize = 300;
/// Résumés (branche, modifications) calculés au plus par `list_repositories`.
const MAX_DETAILS: usize = 50;

/// `mcp.json` : réglages du serveur, écrits par l'interface.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpSettings {
    #[serde(default)]
    pub enabled: bool,
    /// Outils d'écriture, confirmés dans Gitsune (coupés par défaut).
    #[serde(default)]
    pub write_tools: bool,
}

/// Réglages lus (absents ou illisibles : désactivé).
pub fn settings(file: &Path) -> McpSettings {
    std::fs::read(file)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

pub fn save_settings(file: &Path, settings: McpSettings) -> crate::error::Result<()> {
    let bytes = serde_json::to_vec_pretty(&settings).unwrap_or_default();
    crate::config_text::write_atomic(file, &bytes)
}

/// Dépôt connu de Gitsune.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Known {
    /// Nom affiché : celui donné à l'onglet, sinon celui du dossier.
    name: String,
    path: String,
    labels: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    workspace: Option<String>,
    recent: bool,
    pinned: bool,
}

pub struct Server {
    registry_file: PathBuf,
    cache: Mutex<Option<(Instant, Vec<Known>)>>,
    /// Point de rendez-vous de l'application (`mcp-bridge.json`) : outils d'écriture.
    bridge: Option<PathBuf>,
    /// Assistant connecté (`clientInfo` de `initialize`), montré dans la confirmation.
    client: Mutex<Option<String>>,
}

impl Server {
    pub fn new(registry_file: PathBuf) -> Self {
        Self {
            registry_file,
            cache: Mutex::new(None),
            bridge: None,
            client: Mutex::new(None),
        }
    }

    /// Avec les outils d'écriture, passés à l'application par le fichier `bridge`.
    pub fn with_bridge(mut self, bridge: PathBuf) -> Self {
        self.bridge = Some(bridge);
        self
    }

    /// Boucle du serveur : un message JSON par ligne lu, une réponse par ligne écrite.
    pub fn serve(&self, input: impl BufRead, mut output: impl Write) -> std::io::Result<()> {
        for line in input.lines() {
            let line = line?;
            if line.trim().is_empty() {
                continue;
            }
            let response = match serde_json::from_str::<Value>(&line) {
                Ok(message) => self.handle(&message),
                Err(e) => Some(error(Value::Null, -32700, &format!("parse error: {e}"))),
            };
            if let Some(response) = response {
                writeln!(output, "{response}")?;
                output.flush()?;
            }
        }
        Ok(())
    }

    /// Réponse à un message (`None` : notification, rien à répondre).
    pub fn handle(&self, message: &Value) -> Option<Value> {
        let id = message.get("id").cloned()?;
        let method = message["method"].as_str().unwrap_or_default();
        let params = &message["params"];
        Some(match method {
            "initialize" => {
                let asked = params["protocolVersion"].as_str().unwrap_or_default();
                let version = PROTOCOL_VERSIONS
                    .iter()
                    .find(|v| **v == asked)
                    .unwrap_or(&PROTOCOL_VERSIONS[0]);
                let info = &params["clientInfo"];
                let client = info["title"]
                    .as_str()
                    .or_else(|| info["name"].as_str())
                    .map(|c| c.chars().take(80).collect::<String>());
                if let Ok(mut current) = self.client.lock() {
                    *current = client;
                }
                let instructions = if self.bridge.is_some() {
                    "Access to the Git repositories known to the Gitsune desktop client                      (recent repositories, workspaces), with the names and labels the user gave                      them. Refer to a repository by its name, folder name or path, as returned                      by list_repositories. Write tools (create_branch, checkout, commit, stash,                      fetch, pull, push) are confirmed by the user in Gitsune, then run there:                      the result says what was done, or why not."
                } else {
                    "Read-only access to the Git repositories known to the Gitsune desktop                      client (recent repositories, workspaces), with the names and labels the                      user gave them. Refer to a repository by its name, folder name or path, as                      returned by list_repositories."
                };
                result(
                    id,
                    json!({
                        "protocolVersion": version,
                        "capabilities": { "tools": { "listChanged": false } },
                        "serverInfo": {
                            "name": "gitsune",
                            "title": "Gitsune",
                            "version": env!("CARGO_PKG_VERSION"),
                        },
                        "instructions": instructions,
                    }),
                )
            }
            "ping" => result(id, json!({})),
            "tools/list" => result(id, json!({ "tools": tools(self.bridge.is_some()) })),
            "tools/call" => {
                let name = params["name"].as_str().unwrap_or_default();
                let args = &params["arguments"];
                match self.call(name, args) {
                    Ok(value) => result(
                        id,
                        json!({
                            "content": [{ "type": "text", "text": value.to_string() }],
                            "structuredContent": value,
                            "isError": false,
                        }),
                    ),
                    Err(ToolError::Unknown) => error(id, -32602, &format!("unknown tool: {name}")),
                    Err(ToolError::Failed(message)) => result(
                        id,
                        json!({
                            "content": [{ "type": "text", "text": message }],
                            "isError": true,
                        }),
                    ),
                }
            }
            _ => error(id, -32601, &format!("method not found: {method}")),
        })
    }

    fn call(&self, name: &str, args: &Value) -> Result<Value, ToolError> {
        match name {
            "list_repositories" => Ok(self.list_repositories(args)),
            "list_labels" => Ok(self.list_labels()),
            "repository_status" => self.repository_status(args),
            "list_branches" => self.list_branches(args),
            "recent_commits" => self.recent_commits(args),
            _ if self.bridge.is_some() && WRITE_TOOLS.contains(&name) => self.write(name, args),
            _ => Err(ToolError::Unknown),
        }
    }

    /// Outil d'écriture : arguments vérifiés, dépôt résolu, puis demande à l'application, qui
    /// la fait confirmer et l'exécute. Résultat : ce que Gitsune a fait, ou pourquoi non.
    fn write(&self, name: &str, args: &Value) -> Result<Value, ToolError> {
        let Some(bridge) = &self.bridge else {
            return Err(ToolError::Unknown);
        };
        let arguments = write_arguments(name, args)?;
        let known = self.resolve(args)?;
        let client = self.client.lock().ok().and_then(|c| c.clone());
        let reply = crate::mcp_bridge::send(
            bridge,
            &crate::mcp_bridge::BridgeRequest {
                tool: name.to_string(),
                repository: known.path.clone(),
                arguments,
                client,
            },
            crate::mcp_bridge::ANSWER_TIMEOUT,
        )
        .map_err(|e| failed(&e))?;
        if !reply.ok {
            return Err(ToolError::Failed(reply.message));
        }
        Ok(json!({ "repository": known.name, "done": true, "message": reply.message }))
    }

    /* ── Dépôts connus ──────────────────────────────────────────────────── */

    fn registry(&self) -> Registry {
        registry::load(&self.registry_file)
            .ok()
            .flatten()
            .unwrap_or_default()
    }

    /// Dépôts du registre et des espaces de travail (parcourus au plus toutes les 30 s).
    fn known(&self) -> Vec<Known> {
        if let Ok(cache) = self.cache.lock() {
            if let Some((at, repos)) = cache.as_ref() {
                if at.elapsed() < SCAN_TTL {
                    return repos.clone();
                }
            }
        }
        let registry = self.registry();
        let label_name = |id: &String| {
            registry
                .labels
                .iter()
                .find(|l| &l.id == id)
                .map(|l| l.name.clone())
        };
        let mut repos: Vec<Known> = registry
            .repos
            .iter()
            .map(|r| Known {
                name: r.name.clone().unwrap_or_else(|| folder(&r.path)),
                path: r.path.clone(),
                labels: r.labels.iter().filter_map(label_name).collect(),
                workspace: None,
                recent: r.recent.is_some(),
                pinned: r.recent.as_ref().is_some_and(|x| x.pinned),
            })
            .collect();
        for root in &registry.workspaces {
            let Ok(scan) = workspace::scan(root, workspace::DEFAULT_DEPTH) else {
                continue;
            };
            for found in scan.repos {
                if let Some(known) = repos.iter_mut().find(|k| k.path == found.path) {
                    known.workspace = Some(root.clone());
                } else {
                    repos.push(Known {
                        name: folder(&found.path),
                        path: found.path,
                        labels: Vec::new(),
                        workspace: Some(root.clone()),
                        recent: false,
                        pinned: false,
                    });
                }
            }
        }
        repos.sort_by_key(|r| (!r.pinned, r.name.to_lowercase()));
        if let Ok(mut cache) = self.cache.lock() {
            *cache = Some((Instant::now(), repos.clone()));
        }
        repos
    }

    /// Dépôt désigné par son chemin, son nom (onglet ou dossier) ou la fin de son chemin.
    fn resolve(&self, args: &Value) -> Result<Known, ToolError> {
        let query = args["repository"]
            .as_str()
            .map(str::trim)
            .filter(|q| !q.is_empty())
            .ok_or_else(|| failed("missing argument: repository"))?;
        let repos = self.known();
        let trimmed = query.trim_end_matches(['/', '\\']);
        let lower = trimmed.to_lowercase();
        let suffix = |path: &str| {
            let path = path.replace('\\', "/").to_lowercase();
            path.ends_with(&format!("/{}", lower.replace('\\', "/")))
        };
        let tries: [&dyn Fn(&Known) -> bool; 4] = [
            &|k| k.path.trim_end_matches(['/', '\\']) == trimmed,
            &|k| k.name.to_lowercase() == lower,
            &|k| folder(&k.path).to_lowercase() == lower,
            &|k| suffix(&k.path),
        ];
        for matches in tries {
            let found: Vec<&Known> = repos.iter().filter(|k| matches(k)).collect();
            match found.as_slice() {
                [one] => return Ok((*one).clone()),
                [] => continue,
                many => {
                    let list: Vec<String> = many
                        .iter()
                        .map(|k| format!("{} ({})", k.name, k.path))
                        .collect();
                    return Err(failed(&format!(
                        "ambiguous repository \"{query}\": {}. Use its path.",
                        list.join(", ")
                    )));
                }
            }
        }
        Err(failed(&format!(
            "unknown repository \"{query}\": only repositories known to Gitsune are \
             available (see list_repositories)."
        )))
    }

    /* ── Outils ─────────────────────────────────────────────────────────── */

    fn list_repositories(&self, args: &Value) -> Value {
        let query = args["query"].as_str().unwrap_or_default().to_lowercase();
        let label = args["label"].as_str().unwrap_or_default().to_lowercase();
        let mut repos: Vec<Known> = self
            .known()
            .into_iter()
            .filter(|k| {
                query.is_empty()
                    || k.name.to_lowercase().contains(&query)
                    || k.path.to_lowercase().contains(&query)
            })
            .filter(|k| label.is_empty() || k.labels.iter().any(|l| l.to_lowercase() == label))
            .collect();
        let total = repos.len();
        repos.truncate(MAX_ITEMS);
        let details = args["details"].as_bool().unwrap_or(false);
        let summaries = if details {
            let paths: Vec<String> = repos
                .iter()
                .take(MAX_DETAILS)
                .map(|k| k.path.clone())
                .collect();
            stats::summaries(&paths)
        } else {
            Vec::new()
        };
        let items: Vec<Value> = repos
            .iter()
            .map(|k| {
                let mut item = serde_json::to_value(k).unwrap_or_default();
                if let Some(s) = summaries.iter().find(|s| s.path == k.path) {
                    item["exists"] = json!(s.exists);
                    item["branch"] = json!(s.branch);
                    item["changes"] = json!(s.changes);
                    item["ahead"] = json!(s.ahead);
                    item["behind"] = json!(s.behind);
                    if let Some(hosted) = &s.hosted {
                        item["remote"] =
                            json!(format!("{}/{}/{}", hosted.host, hosted.owner, hosted.name));
                    }
                }
                item
            })
            .collect();
        json!({ "repositories": items, "total": total })
    }

    fn list_labels(&self) -> Value {
        let registry = self.registry();
        let labels: Vec<Value> = registry
            .labels
            .iter()
            .map(|l| {
                let count = registry
                    .repos
                    .iter()
                    .filter(|r| r.labels.contains(&l.id))
                    .count();
                json!({ "name": l.name, "color": l.color, "repositories": count })
            })
            .collect();
        json!({ "labels": labels })
    }

    fn repository_status(&self, args: &Value) -> Result<Value, ToolError> {
        let known = self.resolve(args)?;
        let info = repo::info(&known.path).map_err(engine)?;
        let status = diff::status(&known.path, false).map_err(engine)?;
        let files = |list: &[crate::types::FileChange]| {
            let shown: Vec<Value> = list
                .iter()
                .take(MAX_FILES)
                .map(|f| json!({ "path": f.path, "status": f.status, "oldPath": f.old_path }))
                .collect();
            json!({ "count": list.len(), "files": shown })
        };
        Ok(json!({
            "repository": known,
            "branch": info.head.branch,
            "detached": info.head.detached,
            "commit": info.head.commit,
            "upstream": info.head.upstream,
            "upstreamGone": info.head.upstream_gone,
            "ahead": info.head.ahead,
            "behind": info.head.behind,
            "state": info.state,
            "remotes": info.remotes.iter().map(|r| json!({ "name": r.name, "url": r.url })).collect::<Vec<_>>(),
            "staged": files(&status.staged),
            "unstaged": files(&status.unstaged),
            "conflicted": files(&status.conflicted),
        }))
    }

    fn list_branches(&self, args: &Value) -> Result<Value, ToolError> {
        let known = self.resolve(args)?;
        let remotes = args["remotes"].as_bool().unwrap_or(false);
        let refs = repo::refs(&known.path).map_err(engine)?;
        let branches: Vec<Value> = refs
            .iter()
            .filter(|r| match r.kind {
                crate::types::RefKind::Local => true,
                crate::types::RefKind::Remote => remotes && !r.shorthand.ends_with("/HEAD"),
                _ => false,
            })
            .take(MAX_ITEMS)
            .map(|r| {
                json!({
                    "name": r.shorthand,
                    "kind": r.kind,
                    "current": r.is_head,
                    "commit": r.target,
                    "upstream": r.upstream,
                    "upstreamGone": r.upstream_gone,
                    "ahead": r.ahead,
                    "behind": r.behind,
                    "time": r.time,
                })
            })
            .collect();
        Ok(json!({ "repository": known.name, "branches": branches }))
    }

    fn recent_commits(&self, args: &Value) -> Result<Value, ToolError> {
        let known = self.resolve(args)?;
        let limit = args["limit"].as_u64().unwrap_or(20).clamp(1, 100) as usize;
        let git = repo::open(&known.path).map_err(engine)?;
        let reference = args["ref"].as_str().filter(|r| !r.trim().is_empty());
        let start = match reference {
            Some(name) => git.revparse_single(name).and_then(|o| o.peel_to_commit()),
            None => git.head().and_then(|h| h.peel_to_commit()),
        }
        .map_err(|e| {
            failed(&format!(
                "cannot resolve {}: {}",
                reference.unwrap_or("HEAD"),
                e.message()
            ))
        })?;
        // Parcours borné (date décroissante) : jamais tout l'historique.
        let commits: Vec<Value> = crate::history::recent_commits(&git, [start.id()], None, limit)
            .into_iter()
            .map(|c| {
                let author = c.author();
                json!({
                    "id": c.id().to_string(),
                    "summary": c.summary().unwrap_or_default(),
                    "author": author.name().unwrap_or_default(),
                    "email": author.email().unwrap_or_default(),
                    "time": c.time().seconds(),
                    "parents": c.parent_count(),
                })
            })
            .collect();
        Ok(
            json!({ "repository": known.name, "ref": reference.unwrap_or("HEAD"), "commits": commits }),
        )
    }
}

/* ── Description des outils ─────────────────────────────────────────────── */

fn repository_arg() -> Value {
    json!({
        "type": "string",
        "description": "Repository name (as given in Gitsune), folder name, end of path, or full path."
    })
}

fn read_only() -> Value {
    json!({ "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false })
}

/// Outils annoncés : lecture, et écriture si l'application peut les confirmer.
fn tools(write: bool) -> Value {
    let mut list = read_tools();
    if write {
        list.extend(write_tools());
    }
    Value::Array(list)
}

fn read_tools() -> Vec<Value> {
    let tools = json!([
        {
            "name": "list_repositories",
            "title": "List repositories",
            "description": "Repositories known to Gitsune (recent, pinned, workspaces), with the \
                name and labels the user gave them. Set details to add branch, uncommitted \
                changes and ahead/behind counts (first 50 results).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Filter on name or path." },
                    "label": { "type": "string", "description": "Only repositories with this label." },
                    "details": { "type": "boolean", "description": "Include branch and status (slower)." }
                }
            },
            "annotations": read_only(),
        },
        {
            "name": "list_labels",
            "title": "List labels",
            "description": "Labels the user created in Gitsune to sort repositories, with their \
                number of repositories.",
            "inputSchema": { "type": "object", "properties": {} },
            "annotations": read_only(),
        },
        {
            "name": "repository_status",
            "title": "Repository status",
            "description": "Current branch, upstream, ahead/behind, operation in progress \
                (merge, rebase…), remotes, and staged, unstaged and conflicted files.",
            "inputSchema": {
                "type": "object",
                "properties": { "repository": repository_arg() },
                "required": ["repository"]
            },
            "annotations": read_only(),
        },
        {
            "name": "list_branches",
            "title": "List branches",
            "description": "Local branches (and remote ones if asked) with their upstream and \
                ahead/behind counts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repository": repository_arg(),
                    "remotes": { "type": "boolean", "description": "Include remote branches." }
                },
                "required": ["repository"]
            },
            "annotations": read_only(),
        },
        {
            "name": "recent_commits",
            "title": "Recent commits",
            "description": "Latest commits of a branch, tag or commit (HEAD by default), newest first.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "repository": repository_arg(),
                    "ref": { "type": "string", "description": "Branch, tag or commit (default HEAD)." },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "description": "Default 20." }
                },
                "required": ["repository"]
            },
            "annotations": read_only(),
        },
    ]);
    tools.as_array().cloned().unwrap_or_default()
}

/* ── Outils d'écriture (confirmés dans Gitsune) ─────────────────────────── */

/// Outils d'écriture, passés à l'application.
const WRITE_TOOLS: [&str; 8] = [
    "create_branch",
    "checkout",
    "commit",
    "stash",
    "fetch",
    "pull",
    "push",
    "open_repository",
];

/// Longueur maximale d'un message de commit ou de remise.
const MAX_MESSAGE: usize = 10_000;

fn write_hints(network: bool) -> Value {
    json!({
        "readOnlyHint": false,
        "destructiveHint": false,
        "idempotentHint": false,
        "openWorldHint": network,
    })
}

fn confirmed(description: &str) -> String {
    format!(
        "{description} The user confirms it in Gitsune first (they may refuse); Gitsune then \
         runs it like its own operations and returns what happened."
    )
}

fn write_tools() -> Vec<Value> {
    let object = |properties: Value, required: &[&str]| {
        let mut required: Vec<&str> = required.to_vec();
        required.insert(0, "repository");
        let mut properties = properties;
        properties["repository"] = repository_arg();
        json!({ "type": "object", "properties": properties, "required": required })
    };
    vec![
        json!({
            "name": "create_branch",
            "title": "Create a branch",
            "description": confirmed("Create a local branch from a branch, tag or commit (the \
                current HEAD by default) and check it out unless checkout is false."),
            "inputSchema": object(json!({
                "name": { "type": "string", "description": "New branch name, e.g. feature/login." },
                "from": { "type": "string", "description": "Start point: branch, tag or commit (default HEAD)." },
                "checkout": { "type": "boolean", "description": "Check the new branch out (default true)." }
            }), &["name"]),
            "annotations": write_hints(false),
        }),
        json!({
            "name": "checkout",
            "title": "Check out a branch",
            "description": confirmed("Check out a local branch, or a remote one (origin/x), \
                creating a local branch that tracks it."),
            "inputSchema": object(json!({
                "branch": { "type": "string", "description": "Branch to check out." }
            }), &["branch"]),
            "annotations": write_hints(false),
        }),
        json!({
            "name": "commit",
            "title": "Commit",
            "description": confirmed("Commit the staged changes with this message; with \
                stage_all, stage every change (untracked files included) first."),
            "inputSchema": object(json!({
                "message": { "type": "string", "description": "Commit message: summary line, blank line, body." },
                "stage_all": { "type": "boolean", "description": "Stage all changes first (default false)." }
            }), &["message"]),
            "annotations": write_hints(false),
        }),
        json!({
            "name": "stash",
            "title": "Stash changes",
            "description": confirmed("Stash the uncommitted changes (untracked files too if \
                include_untracked)."),
            "inputSchema": object(json!({
                "message": { "type": "string", "description": "Stash message (optional)." },
                "include_untracked": { "type": "boolean", "description": "Include untracked files (default false)." }
            }), &[]),
            "annotations": write_hints(false),
        }),
        json!({
            "name": "fetch",
            "title": "Fetch",
            "description": confirmed("Fetch from the repository's remotes, with the user's \
                accounts in Gitsune."),
            "inputSchema": object(json!({}), &[]),
            "annotations": write_hints(true),
        }),
        json!({
            "name": "pull",
            "title": "Pull",
            "description": confirmed("Pull the current branch from its upstream, with the \
                repository's pull strategy (merge, rebase or fast-forward only)."),
            "inputSchema": object(json!({}), &[]),
            "annotations": write_hints(true),
        }),
        json!({
            "name": "push",
            "title": "Push",
            "description": confirmed("Push the current branch (or the given local branch) to \
                its remote; never forced."),
            "inputSchema": object(json!({
                "branch": { "type": "string", "description": "Local branch (default: the current one)." }
            }), &[]),
            "annotations": write_hints(true),
        }),
        json!({
            "name": "open_repository",
            "title": "Open in Gitsune",
            "description": "Open the repository in a Gitsune tab, to show the user its graph \
                and changes. No confirmation: nothing is modified.",
            "inputSchema": object(json!({}), &[]),
            "annotations": { "readOnlyHint": true, "destructiveHint": false, "openWorldHint": false },
        }),
    ]
}

/// Arguments d'un outil d'écriture, vérifiés et réduits à ceux attendus.
fn write_arguments(name: &str, args: &Value) -> Result<Value, ToolError> {
    let text = |key: &str| {
        args[key]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    };
    let flag = |key: &str, default: bool| args[key].as_bool().unwrap_or(default);
    let branch = |key: &str, required: bool| -> Result<Option<String>, ToolError> {
        match text(key) {
            Some(b) if git2::Reference::is_valid_name(&format!("refs/heads/{b}")) => Ok(Some(b)),
            Some(b) => Err(failed(&format!("invalid branch name: {b}"))),
            None if required => Err(failed(&format!("missing argument: {key}"))),
            None => Ok(None),
        }
    };
    let message = |required: bool| -> Result<Option<String>, ToolError> {
        let m = args["message"]
            .as_str()
            .map(|m| m.trim().to_string())
            .filter(|m| !m.is_empty());
        match m {
            Some(m) if m.chars().count() > MAX_MESSAGE => Err(failed("message too long")),
            None if required => Err(failed("missing argument: message")),
            m => Ok(m),
        }
    };
    Ok(match name {
        "create_branch" => json!({
            "name": branch("name", true)?,
            "from": text("from"),
            "checkout": flag("checkout", true),
        }),
        "checkout" => {
            // Branche distante (origin/x) acceptée : nom valide aussi comme référence.
            let b = text("branch").ok_or_else(|| failed("missing argument: branch"))?;
            if !git2::Reference::is_valid_name(&format!("refs/heads/{b}")) {
                return Err(failed(&format!("invalid branch name: {b}")));
            }
            json!({ "branch": b })
        }
        "commit" => json!({
            "message": message(true)?,
            "stageAll": flag("stage_all", false),
        }),
        "stash" => json!({
            "message": message(false)?.unwrap_or_default(),
            "includeUntracked": flag("include_untracked", false),
        }),
        "push" => json!({ "branch": branch("branch", false)? }),
        _ => json!({}),
    })
}

/* ── Utilitaires ────────────────────────────────────────────────────────── */

enum ToolError {
    Unknown,
    Failed(String),
}

fn failed(message: &str) -> ToolError {
    ToolError::Failed(message.to_string())
}

fn engine(error: crate::Error) -> ToolError {
    ToolError::Failed(error.to_string())
}

fn folder(path: &str) -> String {
    path.trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(path)
        .to_string()
}

fn result(id: Value, value: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": value })
}

fn error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Noms des outils de lecture (tests, interface).
pub fn tool_names() -> BTreeSet<String> {
    names(read_tools())
}

/// Noms des outils d'écriture (interface).
pub fn write_tool_names() -> BTreeSet<String> {
    names(write_tools())
}

fn names(tools: Vec<Value>) -> BTreeSet<String> {
    tools
        .iter()
        .filter_map(|t| t["name"].as_str().map(str::to_string))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::registry::{RecentInfo, RegistryLabel, RegistryRepo};

    struct Fixture {
        _root: tempfile::TempDir,
        server: Server,
        a: String,
    }

    /// Registre : un dépôt renommé et étiqueté, et un espace de travail de deux dépôts.
    fn fixture() -> Fixture {
        let root = tempfile::tempdir().unwrap();
        let make = |dir: &Path| {
            let repo = git2::Repository::init(dir).unwrap();
            let sig = git2::Signature::now("Test", "t@example.com").unwrap();
            std::fs::write(dir.join("a.txt"), "a\n").unwrap();
            let mut index = repo.index().unwrap();
            index.add_path(Path::new("a.txt")).unwrap();
            index.write().unwrap();
            let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
            repo.commit(Some("HEAD"), &sig, &sig, "premier", &tree, &[])
                .unwrap();
            std::fs::write(dir.join("b.txt"), "b\n").unwrap();
            repo::workdir_string(&repo).unwrap()
        };
        let a = make(&root.path().join("outils"));
        let ws = root.path().join("ws");
        make(&ws.join("api"));
        make(&ws.join("web"));
        let file = root.path().join("repositories.json");
        registry::save(
            &file,
            Registry {
                labels: vec![RegistryLabel {
                    id: "l1".into(),
                    name: "Client X".into(),
                    color: "blue".into(),
                }],
                repos: vec![RegistryRepo {
                    path: a.clone(),
                    name: Some("Backend".into()),
                    labels: vec!["l1".into()],
                    recent: Some(RecentInfo {
                        last_opened: 1,
                        opens: 1,
                        pinned: true,
                    }),
                    ..RegistryRepo::default()
                }],
                workspaces: vec![ws.to_string_lossy().into_owned()],
                ..Registry::default()
            },
        )
        .unwrap();
        Fixture {
            server: Server::new(file),
            a,
            _root: root,
        }
    }

    fn call(server: &Server, name: &str, args: Value) -> Value {
        let response = server
            .handle(&json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                "params": { "name": name, "arguments": args } }))
            .unwrap();
        response["result"].clone()
    }

    #[test]
    fn protocole() {
        let f = fixture();
        let init = f
            .server
            .handle(&json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize",
                "params": { "protocolVersion": "2025-06-18", "capabilities": {} } }))
            .unwrap();
        assert_eq!(init["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(init["result"]["serverInfo"]["name"], "gitsune");
        // Version inconnue : la plus récente comprise.
        let init = f
            .server
            .handle(&json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize",
                "params": { "protocolVersion": "2099-01-01" } }))
            .unwrap();
        assert_eq!(init["result"]["protocolVersion"], PROTOCOL_VERSIONS[0]);
        // Notification : pas de réponse.
        assert!(f
            .server
            .handle(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .is_none());
        let list = f
            .server
            .handle(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }))
            .unwrap();
        assert_eq!(list["result"]["tools"].as_array().unwrap().len(), 5);
        let unknown = f
            .server
            .handle(&json!({ "jsonrpc": "2.0", "id": 3, "method": "resources/list" }))
            .unwrap();
        assert_eq!(unknown["error"]["code"], -32601);

        // Boucle stdio : une ligne par message, réponse par ligne.
        let input = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n\nnot json\n";
        let mut out = Vec::new();
        f.server.serve(input.as_bytes(), &mut out).unwrap();
        let lines: Vec<Value> = String::from_utf8(out)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines[0]["result"], json!({}));
        assert_eq!(lines[1]["error"]["code"], -32700);
    }

    #[test]
    fn outils() {
        let f = fixture();
        let repos = call(&f.server, "list_repositories", json!({}));
        let names: Vec<&str> = repos["structuredContent"]["repositories"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["name"].as_str().unwrap())
            .collect();
        // Épinglé d'abord, puis par nom ; espace de travail compris.
        assert_eq!(names, ["Backend", "api", "web"]);
        let labelled = call(
            &f.server,
            "list_repositories",
            json!({ "label": "client x", "details": true }),
        );
        let only = &labelled["structuredContent"]["repositories"][0];
        assert_eq!(only["name"], "Backend");
        assert_eq!(only["changes"], 1);
        assert_eq!(
            call(&f.server, "list_labels", json!({}))["structuredContent"]["labels"][0]
                ["repositories"],
            1
        );

        // Par nom d'onglet, nom de dossier ou chemin.
        for query in ["Backend", "outils", f.a.as_str()] {
            let status = call(
                &f.server,
                "repository_status",
                json!({ "repository": query }),
            );
            assert_eq!(status["isError"], false, "{query}");
            assert_eq!(status["structuredContent"]["unstaged"]["count"], 1);
        }
        let commits = call(
            &f.server,
            "recent_commits",
            json!({ "repository": "api", "limit": 5 }),
        );
        assert_eq!(
            commits["structuredContent"]["commits"][0]["summary"],
            "premier"
        );
        let branches = call(&f.server, "list_branches", json!({ "repository": "web" }));
        assert_eq!(
            branches["structuredContent"]["branches"][0]["current"],
            true
        );

        // Dépôt inconnu de Gitsune : refusé, même s'il existe sur le disque.
        let outside = call(
            &f.server,
            "repository_status",
            json!({ "repository": "/etc" }),
        );
        assert_eq!(outside["isError"], true);
        let missing = call(&f.server, "repository_status", json!({}));
        assert_eq!(missing["isError"], true);
    }

    #[test]
    fn reglages() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("mcp.json");
        assert!(!settings(&file).enabled);
        save_settings(
            &file,
            McpSettings {
                enabled: true,
                write_tools: false,
            },
        )
        .unwrap();
        assert!(settings(&file).enabled);
        assert!(!settings(&file).write_tools);
        // Réglages d'une version précédente : outils d'écriture coupés.
        std::fs::write(&file, r#"{"enabled":true}"#).unwrap();
        assert!(!settings(&file).write_tools);
        assert_eq!(tool_names().len(), 5);
        assert_eq!(write_tool_names().len(), WRITE_TOOLS.len());
    }

    #[test]
    fn outils_d_ecriture() {
        use crate::mcp_bridge::{self, BridgeInfo, BridgeReply};
        let f = fixture();
        let list = |server: &Server| {
            let r = server
                .handle(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }))
                .unwrap();
            names(r["result"]["tools"].as_array().cloned().unwrap())
        };
        // Sans le réglage : lecture seule, outils d'écriture inconnus.
        assert!(!list(&f.server).contains("create_branch"));
        let refused = f
            .server
            .handle(&json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
                "params": { "name": "fetch", "arguments": { "repository": "outils" } } }))
            .unwrap();
        assert_eq!(refused["error"]["code"], -32602);

        let bridge = f._root.path().join(mcp_bridge::FILE);
        let server =
            Server::new(f._root.path().join("repositories.json")).with_bridge(bridge.clone());
        assert!(list(&server).is_superset(&write_tool_names()));
        server.handle(&json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize",
            "params": { "protocolVersion": "2025-06-18",
                "clientInfo": { "name": "claude-code", "version": "2.1" } } }));

        // Arguments vérifiés avant tout envoi ; dépôt inconnu refusé.
        let bad = call(
            &server,
            "create_branch",
            json!({ "repository": "outils", "name": "a..b" }),
        );
        assert_eq!(bad["isError"], true);
        let outside = call(&server, "fetch", json!({ "repository": "/etc" }));
        assert_eq!(outside["isError"], true);
        // Gitsune fermé : l'agent est prévenu.
        let closed = call(&server, "fetch", json!({ "repository": "outils" }));
        assert_eq!(closed["isError"], true);
        assert!(closed["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("not running"));

        // Gitsune ouvert : demande transmise (dépôt résolu, assistant), réponse rendue.
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let info = BridgeInfo {
            port: listener.local_addr().unwrap().port(),
            key: mcp_bridge::new_key(),
            pid: 1,
        };
        mcp_bridge::publish(&bridge, Some(&info)).unwrap();
        let (key, path) = (info.key.clone(), f.a.clone());
        let app = std::thread::spawn(move || {
            for answer in [true, false] {
                let (mut stream, _) = listener.accept().unwrap();
                let request = mcp_bridge::read_request(&mut stream, &key).unwrap();
                assert_eq!(request.tool, "create_branch");
                assert_eq!(request.repository, path);
                assert_eq!(request.client.as_deref(), Some("claude-code"));
                assert_eq!(request.arguments["name"], "feature/x");
                assert_eq!(request.arguments["checkout"], true);
                let message = if answer {
                    "Branche feature/x créée"
                } else {
                    "Refusé par l'utilisateur"
                };
                mcp_bridge::write_reply(
                    &mut stream,
                    &BridgeReply {
                        ok: answer,
                        message: message.into(),
                    },
                );
            }
        });
        let args = json!({ "repository": "outils", "name": "feature/x" });
        let done = call(&server, "create_branch", args.clone());
        assert_eq!(done["isError"], false);
        assert_eq!(
            done["structuredContent"]["message"],
            "Branche feature/x créée"
        );
        let refused = call(&server, "create_branch", args);
        assert_eq!(refused["isError"], true);
        assert_eq!(refused["content"][0]["text"], "Refusé par l'utilisateur");
        app.join().unwrap();
    }
}
