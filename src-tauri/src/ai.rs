//! Aides IA : messages de commit (et, ensuite, explications et relectures) rédigés par
//! Claude, via l'API Messages d'Anthropic (HTTP direct : pas de SDK officiel en Rust).
//!
//! - La clé d'API est dans le trousseau (`ai:anthropic`), jamais envoyée à l'interface.
//! - Réponse en flux (SSE) : le texte arrive à l'interface au fur et à mesure (événement
//!   `gitsune://ai`) ; une demande peut être annulée.
//! - Seul ce que l'utilisateur demande est envoyé (diff indexé, derniers résumés de commit).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Clé du trousseau de la clé d'API d'Anthropic.
pub const ANTHROPIC_KEY: &str = "ai:anthropic";
/// Nom affiché du fournisseur (sujet des erreurs).
const ANTHROPIC: &str = "Claude";
const API: &str = "https://api.anthropic.com/v1";
const VERSION: &str = "2026-10-21";
/// Modèles qui acceptent le repli côté serveur en cas de refus (`fallbacks: "default"`).
const FALLBACK_MODELS: [&str; 2] = ["claude-opus-5-5", "claude-sonnet-5-5"];
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";

/// Demandes en cours, annulables par leur identifiant d'opération.
#[derive(Default)]
pub struct AiJobs(Mutex<HashMap<String, Arc<AtomicBool>>>);

impl AiJobs {
    fn start(&self, op_id: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut jobs) = self.0.lock() {
            jobs.insert(op_id.to_string(), flag.clone());
        }
        flag
    }

    fn finish(&self, op_id: &str) {
        if let Ok(mut jobs) = self.0.lock() {
            jobs.remove(op_id);
        }
    }

    pub fn cancel(&self, op_id: &str) {
        if let Ok(jobs) = self.0.lock() {
            if let Some(flag) = jobs.get(op_id) {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }

    /// Lance `work` comme demande `op_id` (annulable), puis l'oublie.
    pub async fn run<T, F>(&self, op_id: &str, work: impl FnOnce(Arc<AtomicBool>) -> F) -> T
    where
        F: std::future::Future<Output = T>,
    {
        let flag = self.start(op_id);
        let result = work(flag).await;
        self.finish(op_id);
        result
    }
}

/// Demande au modèle : consigne (system), message, longueur et effort.
pub struct Prompt {
    pub system: String,
    pub user: String,
    pub max_tokens: u32,
    /// `low` pour les tâches courtes (message de commit), plus pour une relecture.
    pub effort: &'static str,
}

/// Texte reçu, et s'il a été interrompu par l'utilisateur.
#[derive(Debug, Default, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiText {
    pub text: String,
    pub cancelled: bool,
}

fn request_body(model: &str, prompt: &Prompt) -> Value {
    let mut body = json!({
        "model": model,
        "max_tokens": prompt.max_tokens,
        "stream": true,
        "system": prompt.system,
        "messages": [{ "role": "user", "content": prompt.user }],
        "output_config": { "effort": prompt.effort },
    });
    if FALLBACK_MODELS.contains(&model) {
        body["fallbacks"] = json!("default");
    }
    body
}

/// Erreur structurée d'une réponse HTTP en échec (corps JSON `{error: {type, message}}`).
fn http_error(status: u16, body: &str) -> Error {
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v["error"]["message"].as_str().map(str::to_string))
        .unwrap_or_default();
    match status {
        401 | 403 => err!(AiKeyRejected, ANTHROPIC).detail(message),
        429 | 529 => err!(AiBusy, ANTHROPIC).detail(message),
        _ => err!(ProviderApi, "api.anthropic.com").detail(format!("{status} {message}")),
    }
}

/// Événement du flux : texte à ajouter, ou fin avec la raison d'arrêt.
#[derive(Debug, PartialEq, Eq)]
enum Event {
    Text(String),
    Stop(String),
    Refusal(String),
    Error(String, String),
    Other,
}

/// Lit un événement SSE (lignes `event:` / `data:`).
fn parse_event(block: &str) -> Event {
    let data: String = block
        .lines()
        .filter_map(|line| line.strip_prefix("data:"))
        .map(str::trim_start)
        .collect::<Vec<_>>()
        .join("\n");
    let Ok(value) = serde_json::from_str::<Value>(&data) else {
        return Event::Other;
    };
    match value["type"].as_str() {
        Some("content_block_delta") if value["delta"]["type"] == "text_delta" => Event::Text(
            value["delta"]["text"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        ),
        Some("message_delta") => match value["delta"]["stop_reason"].as_str() {
            Some("refusal") => Event::Refusal(
                value["delta"]["stop_details"]["category"]
                    .as_str()
                    .unwrap_or("refusal")
                    .to_string(),
            ),
            Some(reason) => Event::Stop(reason.to_string()),
            None => Event::Other,
        },
        Some("error") => Event::Error(
            value["error"]["type"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
            value["error"]["message"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        ),
        _ => Event::Other,
    }
}

/// Envoie `prompt` à `model` en flux ; `on_text` reçoit chaque morceau de texte.
pub async fn complete(
    client: &reqwest::Client,
    key: &str,
    model: &str,
    prompt: &Prompt,
    cancel: &AtomicBool,
    mut on_text: impl FnMut(&str),
) -> Result<AiText, Error> {
    let mut request = client
        .post(format!("{API}/messages"))
        .header("x-api-key", key)
        .header("anthropic-version", VERSION)
        .header("content-type", "application/json")
        // Réponse en flux : pas de délai global (celui du client coupe à 30 s).
        .timeout(std::time::Duration::from_secs(300))
        .json(&request_body(model, prompt));
    if FALLBACK_MODELS.contains(&model) {
        request = request.header("anthropic-beta", FALLBACK_BETA);
    }
    let mut response = request.send().await.map_err(net_error)?;
    let status = response.status().as_u16();
    if status != 200 {
        let body = response.text().await.unwrap_or_default();
        return Err(http_error(status, &body));
    }
    let mut out = AiText::default();
    let mut buffer = String::new();
    while let Some(chunk) = response.chunk().await.map_err(net_error)? {
        if cancel.load(Ordering::Relaxed) {
            out.cancelled = true;
            return Ok(out);
        }
        buffer.push_str(&String::from_utf8_lossy(&chunk).replace("\r\n", "\n"));
        while let Some(end) = buffer.find("\n\n") {
            let block: String = buffer.drain(..end + 2).collect();
            match parse_event(&block) {
                Event::Text(text) => {
                    out.text.push_str(&text);
                    on_text(&text);
                }
                Event::Refusal(category) => return Err(err!(AiRefused, category)),
                Event::Error(kind, message) => {
                    return Err(match kind.as_str() {
                        "overloaded_error" | "rate_limit_error" => {
                            err!(AiBusy, ANTHROPIC).detail(message)
                        }
                        "authentication_error" | "permission_error" => {
                            err!(AiKeyRejected, ANTHROPIC).detail(message)
                        }
                        _ => err!(ProviderApi, "api.anthropic.com").detail(message),
                    })
                }
                Event::Stop(_) | Event::Other => {}
            }
        }
    }
    Ok(out)
}

/// Vérifie une clé (liste des modèles : gratuit, sans rien envoyer d'autre).
pub async fn check_key(client: &reqwest::Client, key: &str) -> Result<(), Error> {
    let response = client
        .get(format!("{API}/models?limit=1"))
        .header("x-api-key", key)
        .header("anthropic-version", VERSION)
        .send()
        .await
        .map_err(net_error)?;
    let status = response.status().as_u16();
    if status == 200 {
        return Ok(());
    }
    let body = response.text().await.unwrap_or_default();
    Err(http_error(status, &body))
}

fn net_error(e: reqwest::Error) -> Error {
    if e.is_timeout() {
        err!(Timeout, "api.anthropic.com")
    } else {
        err!(Network, "api.anthropic.com").detail(e)
    }
}

/* ── Message de commit ───────────────────────────────────────────────────── */

/// Convention des messages du dépôt (Conventional Commits), telle que l'interface l'applique.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Convention {
    pub types: Vec<String>,
    #[serde(default)]
    pub scopes: Vec<String>,
}

/// Ce que l'interface sait du dépôt et de l'utilisateur pour rédiger le message.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitMessageRequest {
    pub path: String,
    pub model: String,
    /// Langue de l'interface (« français »…), à défaut de commits existants.
    pub language: String,
    pub convention: Option<Convention>,
    pub max_summary: usize,
}

/// Consigne et message pour rédiger un message de commit.
pub fn commit_message_prompt(
    request: &CommitMessageRequest,
    recent: &[String],
    patch: &gitsune_core::assist::PatchText,
) -> Prompt {
    let style = match &request.convention {
        Some(c) => {
            let scopes = if c.scopes.is_empty() {
                "a short scope of your choice, optional".to_string()
            } else {
                format!("one of {} (optional)", c.scopes.join(", "))
            };
            format!(
                "Follow Conventional Commits: `type(scope): description`. Type: one of {}. \
                 Scope: {scopes}.",
                c.types.join(", ")
            )
        }
        None => "Match the style of the recent commit subjects.".to_string(),
    };
    let system = format!(
        "You write the Git commit message for the changes a developer is about to commit.\n\
         Rules:\n\
         - Reply with the commit message only: a summary line, then, if useful, a blank line \
         and a body. No preamble, no code fence, no quotes.\n\
         - Summary: imperative mood, at most {max} characters, no final period.\n\
         - {style}\n\
         - Body only when the change needs explaining (why, notable consequences), wrapped at \
         72 columns; `-` bullets allowed.\n\
         - Language: the language of the recent commit subjects; if there are none, {language}.\n\
         - Describe only what the diff shows: no invented motivation, issue number or file. \
         Lines `--- path : +N -M` only give a file's line counts (content left out).",
        max = request.max_summary,
        language = request.language,
    );
    let mut user = String::new();
    if !recent.is_empty() {
        user.push_str("Recent commit subjects:\n");
        for subject in recent {
            user.push_str(&format!("- {subject}\n"));
        }
        user.push('\n');
    }
    user.push_str(&format!(
        "Staged changes ({} files):\n<diff>\n{}</diff>",
        patch.files, patch.text
    ));
    Prompt {
        system,
        user,
        max_tokens: 4000,
        effort: "low",
    }
}

/* ── Script de hook ──────────────────────────────────────────────────────── */

/// Taille maximale du script actuel envoyé avec la demande, en caractères.
const MAX_SCRIPT: usize = 40_000;

/// Demande de script pour un hook global : ce que le hook doit faire, et le script actuel
/// (modèle d'un nouveau hook, ou script à modifier).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookScriptRequest {
    pub model: String,
    /// Langue de l'interface, pour les commentaires et les messages du script.
    pub language: String,
    /// Nom du hook (`pre-commit`…).
    pub hook: String,
    /// Paramètres du hook tels que l'aide de Gitsune les décrit (arguments, entrée).
    pub params: String,
    pub script: String,
    pub instruction: String,
}

/// Consigne et message pour écrire (ou modifier) le script d'un hook.
pub fn hook_script_prompt(request: &HookScriptRequest) -> Prompt {
    let system = format!(
        "You write Git hook scripts for a developer, inside the hook editor of a Git client.\n\
         Rules:\n\
         - Reply with the complete script only, starting with its shebang line. No preamble, \
         no explanation outside the script, no code fence.\n\
         - The hook is `{hook}`. Its parameters: {params}\n\
         - The developer is on {os}; hooks run through Git's shell (Git Bash on Windows). \
         Prefer portable POSIX sh (`#!/bin/sh`) and tools every Git install has (git, sed, \
         grep, awk); keep the current script's interpreter if it is not sh.\n\
         - To refuse the operation, print a clear message to stderr and exit with a non-zero \
         status; otherwise exit 0.\n\
         - Quote variables, handle file names with spaces, keep the script short and readable.\n\
         - Comments and messages in {language}.\n\
         - If the current script is only a template (comments and `exit 0`), replace it; \
         otherwise apply the request to it and keep the rest unchanged.\n\
         - Never put secrets, tokens or network calls in the script unless explicitly asked.",
        hook = request.hook,
        params = request.params.trim(),
        os = match std::env::consts::OS {
            "macos" => "macOS",
            "windows" => "Windows",
            _ => "Linux",
        },
        language = request.language,
    );
    let script: String = request.script.chars().take(MAX_SCRIPT).collect();
    let user = format!(
        "Current script:\n<script>\n{script}\n</script>\n\nRequest:\n<request>\n{}\n</request>",
        request.instruction.trim()
    );
    Prompt {
        system,
        user,
        max_tokens: 8000,
        effort: "medium",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evenements_du_flux() {
        assert_eq!(
            parse_event(
                "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"feat: \"}}\n\n"
            ),
            Event::Text("feat: ".into())
        );
        assert_eq!(
            parse_event("event: message_delta\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"}}"),
            Event::Stop("end_turn".into())
        );
        assert_eq!(
            parse_event("data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"refusal\",\"stop_details\":{\"category\":\"cyber\"}}}"),
            Event::Refusal("cyber".into())
        );
        assert_eq!(
            parse_event("event: error\ndata: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"),
            Event::Error("overloaded_error".into(), "Overloaded".into())
        );
        // Pensée (bloc vide) et événements sans texte : ignorés.
        assert_eq!(
            parse_event("data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"\"}}"),
            Event::Other
        );
        assert_eq!(
            parse_event("event: ping\ndata: {\"type\":\"ping\"}"),
            Event::Other
        );
    }

    #[test]
    fn erreurs_http() {
        assert_eq!(
            http_error(
                401,
                r#"{"error":{"type":"authentication_error","message":"invalid x-api-key"}}"#
            )
            .code,
            gitsune_core::ErrorCode::AiKeyRejected
        );
        assert_eq!(http_error(529, "").code, gitsune_core::ErrorCode::AiBusy);
        assert_eq!(
            http_error(500, "").code,
            gitsune_core::ErrorCode::ProviderApi
        );
    }

    #[test]
    fn corps_de_requete() {
        let prompt = Prompt {
            system: "s".into(),
            user: "u".into(),
            max_tokens: 100,
            effort: "low",
        };
        let haiku = request_body("claude-haiku-5-5", &prompt);
        assert_eq!(haiku["output_config"]["effort"], "low");
        assert!(haiku.get("fallbacks").is_none());
        // Aucun paramètre d'échantillonnage (refusés par la version 2026-10-21).
        assert!(haiku.get("temperature").is_none());
        assert_eq!(
            request_body("claude-opus-5-5", &prompt)["fallbacks"],
            "default"
        );
    }

    #[test]
    fn consigne_du_message_de_commit() {
        let request = CommitMessageRequest {
            path: "/d".into(),
            model: "claude-haiku-5-5".into(),
            language: "français".into(),
            convention: Some(Convention {
                types: vec!["feat".into(), "fix".into()],
                scopes: vec![],
            }),
            max_summary: 72,
        };
        let patch = gitsune_core::assist::PatchText {
            text: "+ligne\n".into(),
            files: 1,
            truncated: vec![],
        };
        let prompt = commit_message_prompt(&request, &["fix: a".into()], &patch);
        assert!(prompt.system.contains("Type: one of feat, fix"));
        assert!(prompt.system.contains("at most 72 characters"));
        assert!(prompt.system.contains("if there are none, français"));
        assert!(prompt.user.contains("- fix: a"));
        assert!(prompt.user.contains("<diff>\n+ligne\n</diff>"));
    }

    #[test]
    fn consigne_du_script_de_hook() {
        let request = HookScriptRequest {
            model: "claude-haiku-5-5".into(),
            language: "French".into(),
            hook: "commit-msg".into(),
            params: "$1 : fichier du message".into(),
            script: "#!/bin/sh\nexit 0\n".into(),
            instruction: "  refuser les messages sans numéro de ticket ".into(),
        };
        let prompt = hook_script_prompt(&request);
        assert!(prompt.system.contains("The hook is `commit-msg`"));
        assert!(prompt.system.contains("$1 : fichier du message"));
        assert!(prompt.system.contains("Comments and messages in French"));
        assert!(prompt
            .user
            .contains("<script>\n#!/bin/sh\nexit 0\n\n</script>"));
        assert!(prompt
            .user
            .contains("<request>\nrefuser les messages sans numéro de ticket\n</request>"));
    }
}
