//! Aides IA : messages de commit, explications, revues, conflits et hooks, rédigés par le
//! modèle choisi dans Réglages › IA.
//!
//! - Claude (API Messages d'Anthropic), OpenAI (API Responses) et Gemini (API Gemini) : HTTP
//!   direct ; la clé d'API de chacun est dans le trousseau (`ai:<fournisseur>`), jamais
//!   envoyée à l'interface.
//! - GitHub Copilot : par la CLI de l'utilisateur (voir `copilot.rs`).
//! - Modèle local : un serveur sur la machine (ou le réseau local) qui parle l'API
//!   « Chat Completions » d'OpenAI (LM Studio, Ollama, Jan, llama.cpp…) ; pas de clé, rien
//!   ne quitte la machine.
//! - Compatible OpenAI (repris de Kodama : corriger ensemble) : un point d'accès « Chat
//!   Completions » avec une clé personnelle (Azure OpenAI, Mistral, OpenRouter, passerelle
//!   d'entreprise…), adresse choisie par l'utilisateur, clé dans le trousseau
//!   (`ai:compatible`).
//! - Réponse en flux (SSE) : le texte arrive à l'interface au fur et à mesure (événement
//!   `gitsune://ai`) ; une demande peut être annulée.
//! - Seul ce que l'utilisateur demande est envoyé (diff indexé, derniers résumés de commit…).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const ANTHROPIC_API: &str = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION: &str = "2026-10-21";
/// Modèles Claude qui acceptent le repli côté serveur en cas de refus (`fallbacks`).
const FALLBACK_MODELS: [&str; 2] = ["claude-opus-5-5", "claude-sonnet-5-5"];
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
const OPENAI_API: &str = "https://api.openai.com/v1";
const GEMINI_API: &str = "https://generativelanguage.googleapis.com/v1beta";
/// Diff envoyé à un modèle local (≈ 6 000 jetons).
const LOCAL_BUDGET: usize = 24_000;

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
#[derive(Debug, Clone)]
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

/// Fournisseur d'une demande.
#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Provider {
    #[default]
    Anthropic,
    Openai,
    Gemini,
    /// GitHub Copilot, par sa CLI (pas de clé : voir `copilot.rs`).
    Copilot,
    /// Serveur de modèles local compatible OpenAI (pas de clé, adresse dans `endpoint`).
    Local,
    /// Point d'accès compatible OpenAI avec une clé personnelle (adresse dans `endpoint`).
    Compatible,
}

impl Provider {
    /// Clé du trousseau de sa clé d'API (`None` : pas de clé, Copilot).
    pub fn key_name(self) -> Option<&'static str> {
        match self {
            Provider::Anthropic => Some("ai:anthropic"),
            Provider::Openai => Some("ai:openai"),
            Provider::Gemini => Some("ai:gemini"),
            Provider::Compatible => Some("ai:compatible"),
            Provider::Copilot | Provider::Local => None,
        }
    }

    /// Nom affiché (sujet des erreurs).
    pub fn label(self) -> &'static str {
        match self {
            Provider::Anthropic => "Claude",
            Provider::Openai => "OpenAI",
            Provider::Gemini => "Gemini",
            Provider::Copilot => "GitHub Copilot",
            Provider::Local => "modèle local",
            Provider::Compatible => "point d'accès compatible OpenAI",
        }
    }

    /// Taille du diff envoyé (en caractères) : réduite pour un modèle local, dont la fenêtre
    /// de contexte est souvent de quelques milliers de jetons seulement.
    pub fn patch_budget(self) -> usize {
        match self {
            Provider::Local => LOCAL_BUDGET,
            _ => gitsune_core::assist::DEFAULT_BUDGET,
        }
    }

    fn host(self) -> &'static str {
        match self {
            Provider::Anthropic => "api.anthropic.com",
            Provider::Openai => "api.openai.com",
            Provider::Gemini => "generativelanguage.googleapis.com",
            Provider::Copilot => "GitHub Copilot",
            Provider::Local => "localhost",
            Provider::Compatible => "compatible OpenAI",
        }
    }
}

/// Requête de génération en flux, selon le fournisseur.
fn request(
    client: &reqwest::Client,
    provider: Provider,
    key: &str,
    model: &str,
    prompt: &Prompt,
) -> reqwest::RequestBuilder {
    let builder = match provider {
        Provider::Openai => client
            .post(format!("{OPENAI_API}/responses"))
            .bearer_auth(key)
            .json(&json!({
                "model": model,
                "instructions": prompt.system,
                "input": prompt.user,
                "max_output_tokens": prompt.max_tokens,
                "reasoning": { "effort": prompt.effort },
                "stream": true,
                // Rien n'est gardé côté OpenAI après la réponse.
                "store": false,
            })),
        Provider::Gemini => client
            .post(format!(
                "{GEMINI_API}/models/{model}:streamGenerateContent?alt=sse"
            ))
            .header("x-goog-api-key", key)
            .json(&json!({
                "systemInstruction": { "parts": [{ "text": prompt.system }] },
                "contents": [{ "role": "user", "parts": [{ "text": prompt.user }] }],
                // La réflexion du modèle compte dans cette limite : marge large.
                "generationConfig": { "maxOutputTokens": (prompt.max_tokens * 4).min(65_536) },
            })),
        Provider::Anthropic | Provider::Copilot | Provider::Local | Provider::Compatible => {
            let mut body = json!({
                "model": model,
                "max_tokens": prompt.max_tokens,
                "stream": true,
                "system": prompt.system,
                "messages": [{ "role": "user", "content": prompt.user }],
                "output_config": { "effort": prompt.effort },
            });
            let mut builder = client
                .post(format!("{ANTHROPIC_API}/messages"))
                .header("x-api-key", key)
                .header("anthropic-version", ANTHROPIC_VERSION);
            if FALLBACK_MODELS.contains(&model) {
                body["fallbacks"] = json!("default");
                builder = builder.header("anthropic-beta", FALLBACK_BETA);
            }
            builder.json(&body)
        }
    };
    // Réponse en flux : pas de délai global (celui du client coupe à 30 s).
    builder.timeout(std::time::Duration::from_secs(300))
}

/// Erreur structurée d'une réponse HTTP en échec (corps JSON `{error: {message…}}`, commun
/// aux trois services).
fn http_error(provider: Provider, status: u16, body: &str) -> Error {
    let message = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v["error"]["message"].as_str().map(str::to_string))
        .unwrap_or_default();
    // Gemini : clé invalide en 400 (« API key not valid », raison API_KEY_INVALID).
    let bad_key = provider == Provider::Gemini && body.contains("API_KEY_INVALID");
    match status {
        401 | 403 => err!(AiKeyRejected, provider.label()).detail(message),
        400 if bad_key => err!(AiKeyRejected, provider.label()).detail(message),
        429 | 503 | 529 => err!(AiBusy, provider.label()).detail(message),
        _ => err!(ProviderApi, provider.host()).detail(format!("{status} {message}")),
    }
}

/// Événement du flux : texte à ajouter, échec, ou rien d'utile.
#[derive(Debug)]
enum Event {
    Text(String),
    Fail(Error),
    Other,
}

/// Données JSON d'un événement SSE (lignes `data:`).
fn event_data(block: &str) -> Option<Value> {
    let data: String = block
        .lines()
        .filter_map(|line| line.strip_prefix("data:"))
        .map(str::trim_start)
        .collect::<Vec<_>>()
        .join("\n");
    serde_json::from_str(&data).ok()
}

/// Message d'erreur d'un événement, s'il y en a un.
fn message_of(value: &Value) -> String {
    value["message"]
        .as_str()
        .or(value["error"]["message"].as_str())
        .unwrap_or_default()
        .to_string()
}

/// API Messages (Anthropic).
fn parse_anthropic(block: &str) -> Event {
    let Some(value) = event_data(block) else {
        return Event::Other;
    };
    let provider = Provider::Anthropic;
    match value["type"].as_str() {
        Some("content_block_delta") if value["delta"]["type"] == "text_delta" => Event::Text(
            value["delta"]["text"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        ),
        Some("message_delta") if value["delta"]["stop_reason"] == "refusal" => Event::Fail(err!(
            AiRefused,
            value["delta"]["stop_details"]["category"]
                .as_str()
                .unwrap_or("refusal")
        )),
        Some("error") => Event::Fail(match value["error"]["type"].as_str() {
            Some("overloaded_error" | "rate_limit_error") => {
                err!(AiBusy, provider.label()).detail(message_of(&value))
            }
            Some("authentication_error" | "permission_error") => {
                err!(AiKeyRejected, provider.label()).detail(message_of(&value))
            }
            _ => err!(ProviderApi, provider.host()).detail(message_of(&value)),
        }),
        _ => Event::Other,
    }
}

/// API Responses (OpenAI).
fn parse_openai(block: &str) -> Event {
    let Some(value) = event_data(block) else {
        return Event::Other;
    };
    let provider = Provider::Openai;
    match value["type"].as_str() {
        Some("response.output_text.delta") => {
            Event::Text(value["delta"].as_str().unwrap_or_default().to_string())
        }
        Some("response.refusal.done") => Event::Fail(
            err!(AiRefused, "refusal").detail(value["refusal"].as_str().unwrap_or_default()),
        ),
        Some("response.failed") => {
            let error = &value["response"]["error"];
            Event::Fail(match error["code"].as_str() {
                Some("rate_limit_exceeded" | "server_error") => {
                    err!(AiBusy, provider.label()).detail(message_of(error))
                }
                _ => err!(ProviderApi, provider.host()).detail(message_of(error)),
            })
        }
        Some("error") => Event::Fail(match value["code"].as_str() {
            Some("rate_limit_exceeded") => {
                err!(AiBusy, provider.label()).detail(message_of(&value))
            }
            _ => err!(ProviderApi, provider.host()).detail(message_of(&value)),
        }),
        _ => Event::Other,
    }
}

/// API Gemini (`streamGenerateContent`) : texte des parties hors réflexion du modèle.
fn parse_gemini(block: &str) -> Event {
    let Some(value) = event_data(block) else {
        return Event::Other;
    };
    if let Some(reason) = value["promptFeedback"]["blockReason"].as_str() {
        return Event::Fail(err!(AiRefused, reason));
    }
    if value["error"].is_object() {
        return Event::Fail(err!(ProviderApi, Provider::Gemini.host()).detail(message_of(&value)));
    }
    let candidate = &value["candidates"][0];
    if let Some(reason @ ("SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST" | "SPII" | "RECITATION")) =
        candidate["finishReason"].as_str()
    {
        return Event::Fail(err!(AiRefused, reason));
    }
    let text: String = candidate["content"]["parts"]
        .as_array()
        .map(|parts| {
            parts
                .iter()
                .filter(|p| p["thought"] != true)
                .filter_map(|p| p["text"].as_str())
                .collect()
        })
        .unwrap_or_default();
    if text.is_empty() {
        Event::Other
    } else {
        Event::Text(text)
    }
}

/// Fin du premier événement SSE complet de `buffer` : position et longueur du séparateur
/// (ligne vide, `\n\n` ou `\r\n\r\n`).
fn event_end(buffer: &[u8]) -> Option<(usize, usize)> {
    let lf = buffer.windows(2).position(|w| w == b"\n\n").map(|i| (i, 2));
    let crlf = buffer
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|i| (i, 4));
    match (lf, crlf) {
        (Some(a), Some(b)) => Some(if a.0 <= b.0 { a } else { b }),
        (a, b) => a.or(b),
    }
}

/// Envoie `prompt` à `model` du fournisseur `provider` (à clé d'API) en flux ; `on_text`
/// reçoit chaque morceau de texte.
pub async fn complete(
    client: &reqwest::Client,
    provider: Provider,
    key: &str,
    model: &str,
    prompt: &Prompt,
    cancel: &AtomicBool,
    on_text: impl FnMut(&str),
) -> Result<AiText, Error> {
    let response = request(client, provider, key, model, prompt)
        .send()
        .await
        .map_err(|e| net_error(provider, e))?;
    let status = response.status().as_u16();
    if status != 200 {
        let body = response.text().await.unwrap_or_default();
        return Err(http_error(provider, status, &body));
    }
    let parse = match provider {
        Provider::Openai => parse_openai,
        Provider::Gemini => parse_gemini,
        Provider::Anthropic | Provider::Copilot | Provider::Local | Provider::Compatible => {
            parse_anthropic
        }
    };
    read_stream(response, parse, cancel, on_text, |e| net_error(provider, e)).await
}

/// Lit un flux SSE jusqu'au bout (ou à l'annulation) : `parse` traduit chaque événement.
async fn read_stream(
    mut response: reqwest::Response,
    parse: fn(&str) -> Event,
    cancel: &AtomicBool,
    mut on_text: impl FnMut(&str),
    net_error: impl Fn(reqwest::Error) -> Error,
) -> Result<AiText, Error> {
    let mut out = AiText::default();
    // Octets reçus : un caractère accentué peut être coupé entre deux morceaux, on ne
    // décode que des événements complets.
    let mut buffer: Vec<u8> = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(&net_error)? {
        if cancel.load(Ordering::Relaxed) {
            out.cancelled = true;
            return Ok(out);
        }
        buffer.extend_from_slice(&chunk);
        while let Some((end, sep)) = event_end(&buffer) {
            let bytes: Vec<u8> = buffer.drain(..end + sep).collect();
            let block = String::from_utf8_lossy(&bytes).replace("\r\n", "\n");
            match parse(&block) {
                Event::Text(text) => {
                    out.text.push_str(&text);
                    on_text(&text);
                }
                Event::Fail(error) => return Err(error),
                Event::Other => {}
            }
        }
    }
    Ok(out)
}

/// Vérifie une clé (liste des modèles : gratuit, sans rien envoyer d'autre).
pub async fn check_key(
    client: &reqwest::Client,
    provider: Provider,
    key: &str,
) -> Result<(), Error> {
    // Point d'accès compatible : vérifié à son adresse (`local_models`), jamais ici, où sa
    // clé partirait chez Anthropic.
    if provider == Provider::Compatible {
        return Err(err!(ProviderApi, provider.label()));
    }
    let request = match provider {
        Provider::Openai => client.get(format!("{OPENAI_API}/models")).bearer_auth(key),
        Provider::Gemini => client
            .get(format!("{GEMINI_API}/models?pageSize=1"))
            .header("x-goog-api-key", key),
        Provider::Anthropic | Provider::Copilot | Provider::Local | Provider::Compatible => client
            .get(format!("{ANTHROPIC_API}/models?limit=1"))
            .header("x-api-key", key)
            .header("anthropic-version", ANTHROPIC_VERSION),
    };
    let response = request.send().await.map_err(|e| net_error(provider, e))?;
    let status = response.status().as_u16();
    if status == 200 {
        return Ok(());
    }
    let body = response.text().await.unwrap_or_default();
    Err(http_error(provider, status, &body))
}

fn net_error(provider: Provider, e: reqwest::Error) -> Error {
    if e.is_timeout() {
        err!(Timeout, provider.host())
    } else {
        err!(Network, provider.host()).detail(e)
    }
}

/* ── Modèle local ────────────────────────────────────────────────────────── */

/// Adresse de l'API d'un serveur local, sans `/` final (`http://localhost:1234/v1`).
pub fn local_endpoint(endpoint: Option<&str>) -> Result<String, Error> {
    let endpoint = endpoint.unwrap_or_default().trim().trim_end_matches('/');
    let valid = ["http://", "https://"]
        .iter()
        .any(|scheme| endpoint.len() > scheme.len() && endpoint.starts_with(scheme));
    if !valid || endpoint.contains(char::is_whitespace) {
        return Err(err!(AiServerUnreachable, endpoint).detail("adresse http(s) attendue"));
    }
    Ok(endpoint.to_string())
}

/// Client sans proxy : un serveur local (ou du réseau local) se joint directement, même
/// quand un proxy d'entreprise est configuré pour Internet.
pub fn local_client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Gitsune/", env!("CARGO_PKG_VERSION")))
        .no_proxy()
        .connect_timeout(std::time::Duration::from_secs(5))
        .build()
        .unwrap_or_default()
}

/// Erreur réseau vers le serveur local : arrêté (connexion refusée) ou trop lent.
fn local_net_error(endpoint: &str, e: reqwest::Error) -> Error {
    if e.is_timeout() && !e.is_connect() {
        err!(Timeout, endpoint)
    } else {
        err!(AiServerUnreachable, endpoint).detail(e)
    }
}

/// Erreur HTTP du serveur local. Les serveurs ne s'accordent pas sur la forme
/// (`{error: {message}}` pour la plupart, `{error: "…"}` pour d'autres) ni sur le statut d'un
/// modèle absent (404, 400…) : on reconnaît ce dernier à son message.
fn local_http_error(endpoint: &str, model: &str, status: u16, body: &str) -> Error {
    let value = serde_json::from_str::<Value>(body).unwrap_or_default();
    let message = value["error"]["message"]
        .as_str()
        .or(value["error"].as_str())
        .or(value["message"].as_str())
        .unwrap_or(body)
        .trim()
        .to_string();
    let lower = message.to_lowercase();
    let too_long = [
        "context length",
        "context size",
        "context window",
        "n_ctx",
        "too many tokens",
    ]
    .iter()
    .any(|m| lower.contains(m));
    let missing = lower.contains("not found")
        || lower.contains("no models loaded")
        || lower.contains("not loaded")
        || lower.contains("does not exist")
        || lower.contains("try pulling");
    match status {
        // Point d'accès compatible OpenAI : clé personnelle refusée.
        401 | 403 => err!(AiKeyRejected, Provider::Compatible.label()).detail(message),
        400 | 413 if too_long => err!(AiContextExceeded, model).detail(message),
        404 | 400 if missing => err!(AiModelMissing, model).detail(message),
        429 | 503 => err!(AiBusy, Provider::Local.label()).detail(message),
        _ => err!(ProviderApi, endpoint).detail(format!("{status} {message}")),
    }
}

/// API Chat Completions en flux (`data: {choices: [{delta: {content}}]}`, fin `[DONE]`).
/// La réflexion des modèles qui en ont une (`reasoning_content`, ou `reasoning` chez Ollama)
/// est ignorée ; celle écrite en ligne (`<think>…</think>`) est retirée par l'interface.
fn parse_chat(block: &str) -> Event {
    let Some(value) = event_data(block) else {
        return Event::Other;
    };
    if value["error"].is_object() || value["error"].is_string() {
        let message = value["error"]["message"]
            .as_str()
            .or(value["error"].as_str())
            .unwrap_or_default();
        let code = if message.to_lowercase().contains("context") {
            err!(AiContextExceeded, Provider::Local.label())
        } else {
            err!(ProviderApi, Provider::Local.label())
        };
        return Event::Fail(code.detail(message));
    }
    let choice = &value["choices"][0];
    if choice["finish_reason"] == "content_filter" {
        return Event::Fail(err!(AiRefused, "content_filter"));
    }
    match choice["delta"]["content"].as_str() {
        Some(text) if !text.is_empty() => Event::Text(text.to_string()),
        _ => Event::Other,
    }
}

/// Envoie `prompt` au serveur `endpoint` (déjà validé, API « Chat Completions ») en flux ;
/// `key` : clé personnelle d'un point d'accès compatible OpenAI (aucune pour un modèle local).
pub async fn complete_local(
    client: &reqwest::Client,
    endpoint: &str,
    key: Option<&str>,
    model: &str,
    prompt: &Prompt,
    cancel: &AtomicBool,
    on_text: impl FnMut(&str),
) -> Result<AiText, Error> {
    if model.trim().is_empty() {
        return Err(err!(AiModelMissing, ""));
    }
    let response = local_request(client, endpoint, key, model, prompt)
        .send()
        .await
        .map_err(|e| local_net_error(endpoint, e))?;
    let status = response.status().as_u16();
    if status != 200 {
        let body = response.text().await.unwrap_or_default();
        return Err(local_http_error(endpoint, model, status, &body));
    }
    read_stream(response, parse_chat, cancel, on_text, |e| {
        local_net_error(endpoint, e)
    })
    .await
}

fn local_request(
    client: &reqwest::Client,
    endpoint: &str,
    key: Option<&str>,
    model: &str,
    prompt: &Prompt,
) -> reqwest::RequestBuilder {
    let builder = client.post(format!("{endpoint}/chat/completions"));
    let builder = match key {
        Some(key) => builder.bearer_auth(key),
        None => builder,
    };
    builder
        .json(&json!({
            "model": model,
            "messages": [
                { "role": "system", "content": prompt.system },
                { "role": "user", "content": prompt.user },
            ],
            // Marge pour les modèles qui réfléchissent avant de répondre.
            "max_tokens": (prompt.max_tokens * 4).min(32_768),
            "stream": true,
        }))
        // Un modèle local peut mettre plusieurs minutes à lire un long diff (et à se
        // charger en mémoire) ; l'utilisateur peut toujours arrêter la demande.
        .timeout(std::time::Duration::from_secs(1800))
}

/// Modèles proposés par le serveur (`GET /models`, triés) : sert aussi de test de
/// connexion (et de la clé, pour un point d'accès compatible OpenAI).
pub async fn local_models(
    client: &reqwest::Client,
    endpoint: &str,
    key: Option<&str>,
) -> Result<Vec<String>, Error> {
    let request = client.get(format!("{endpoint}/models"));
    let request = match key {
        Some(key) => request.bearer_auth(key),
        None => request,
    };
    let response = request
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| local_net_error(endpoint, e))?;
    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    if status != 200 {
        return Err(local_http_error(endpoint, "", status, &body));
    }
    let value: Value = serde_json::from_str(&body)
        .map_err(|e| err!(ProviderApi, endpoint).detail(format!("réponse illisible : {e}")))?;
    let mut models: Vec<String> = value["data"]
        .as_array()
        .map(|data| {
            data.iter()
                .filter_map(|m| m["id"].as_str())
                // Modèles de plongement (embeddings) : inutiles pour rédiger.
                .filter(|id| !id.to_lowercase().contains("embed"))
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    models.sort_by_key(|m| m.to_lowercase());
    models.dedup();
    Ok(models)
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
    #[serde(default)]
    pub provider: Provider,
    pub model: String,
    /// Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI.
    #[serde(default)]
    pub endpoint: Option<String>,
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

/* ── Explication d'un commit ─────────────────────────────────────────────── */

/// Demande commune aux aides qui ne portent que sur un dépôt (et un commit) : modèle et
/// langue de la réponse.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoRequest {
    pub path: String,
    #[serde(default)]
    pub provider: Provider,
    pub model: String,
    /// Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI.
    #[serde(default)]
    pub endpoint: Option<String>,
    /// Langue de la réponse, en toutes lettres et en anglais (« French »).
    pub language: String,
    /// Commit concerné (explication) ; ignoré pour la revue du diff indexé.
    #[serde(default)]
    pub commit: Option<String>,
    /// Branche à expliquer, et sa base de comparaison (branche principale…).
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
}

/// Consigne et message pour expliquer un commit.
pub fn explain_commit_prompt(
    request: &RepoRequest,
    commit: &gitsune_core::assist::CommitPatch,
) -> Prompt {
    let system = format!(
        "You explain a Git commit to a developer who is reading the history.\n\
         Rules:\n\
         - Answer in {language}, in Markdown, without preamble or title.\n\
         - Start with one or two sentences: what the commit does and why, as far as the \
         message and the diff show it.\n\
         - Then a short `-` list of the notable changes, grouped by area, with file names in \
         backticks. Skip trivial details.\n\
         - End with a line about risks or things to check only if there is something \
         concrete (behaviour change, migration, removed API…).\n\
         - Stay factual: no invented motivation, issue or file. Lines `--- path : +N -M` only \
         give a file's line counts (content left out).",
        language = request.language,
    );
    let kind = if commit.merge {
        "Merge commit (diff against its first parent: what the merge brought in)"
    } else {
        "Commit"
    };
    let user = format!(
        "{kind} message:\n<message>\n{}\n</message>\n\nChanges ({} files):\n<diff>\n{}</diff>",
        commit.message, commit.patch.files, commit.patch.text
    );
    Prompt {
        system,
        user,
        max_tokens: 4000,
        effort: "low",
    }
}

/* ── Explication d'une branche ───────────────────────────────────────────── */

/// Consigne et message pour expliquer ce qui se passe sur une branche.
pub fn explain_branch_prompt(
    request: &RepoRequest,
    context: &gitsune_core::assist::BranchContext,
) -> Prompt {
    let system = format!(
        "You explain a Git branch to a developer who wants to know what is going on there.\n\
         Rules:\n\
         - Answer in {language}, in Markdown, without preamble or title.\n\
         - Start with two or three sentences: the purpose of the branch and where it stands, \
         as far as the commits and the diff show it.\n\
         - Then a `###` section of the main changes, grouped by theme, with file names in \
         backticks; then a short section on the state of the branch (commits ahead and \
         behind its base, authors, last activity) only with the facts given.\n\
         - End with what to check before merging (risky changes, missing tests, likely \
         conflicts with the base if it moved on) only when there is something concrete.\n\
         - Stay factual: no invented intent, issue or file. Lines `--- path : +N -M` only \
         give a file's line counts (content left out).",
        language = request.language,
    );
    let mut user = match &context.base {
        Some(base) => format!(
            "Branch `{}` compared to `{base}`: {} commits ahead, {} behind.\n",
            context.branch, context.ahead, context.behind
        ),
        None => format!(
            "Branch `{}` (no base to compare with: its latest commits).\n",
            context.branch
        ),
    };
    user.push_str("\nCommits (newest first):\n");
    for line in &context.commits {
        user.push_str(&format!("- {line}\n"));
    }
    if context.more_commits > 0 {
        user.push_str(&format!("- … and {} older commits\n", context.more_commits));
    }
    if !context.patch.text.is_empty() {
        user.push_str(&format!(
            "\nChanges since the common ancestor ({} files):\n<diff>\n{}</diff>",
            context.patch.files, context.patch.text
        ));
    }
    Prompt {
        system,
        user,
        max_tokens: 6000,
        effort: "medium",
    }
}

/* ── Revue avant commit ──────────────────────────────────────────────────── */

/// Consigne et message pour relire le diff indexé avant de le commiter.
pub fn review_prompt(request: &RepoRequest, patch: &gitsune_core::assist::PatchText) -> Prompt {
    let system = format!(
        "You review the changes a developer is about to commit, like a careful senior \
         colleague.\n\
         Rules:\n\
         - Answer in {language}, in Markdown, without preamble or title.\n\
         - Report only real problems, most serious first: bugs and logic errors, security \
         issues (secrets, tokens, injections), leftovers (debug output, commented-out code, \
         temporary files), missing error handling, inconsistencies with the surrounding code.\n\
         - One `-` item per finding: a bold severity word (blocking, to check, suggestion — \
         translated), the location as `path:line` when the diff gives it, then the problem and \
         the fix in one or two sentences.\n\
         - No praise, no summary of the changes, no style nitpicks a formatter would fix.\n\
         - If nothing deserves attention, say so in one sentence.\n\
         - Lines `--- path : +N -M` only give a file's line counts (content left out): do not \
         guess their content.",
        language = request.language,
    );
    let user = format!(
        "Staged changes ({} files):\n<diff>\n{}</diff>",
        patch.files, patch.text
    );
    Prompt {
        system,
        user,
        max_tokens: 8000,
        effort: "medium",
    }
}

/* ── Revue d'une pull request ────────────────────────────────────────────── */

/// Fichier de la PR envoyé à l'IA : son patch unifié tel que l'hébergeur le donne.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewFile {
    pub path: String,
    #[serde(default)]
    pub patch: Option<String>,
    #[serde(default)]
    pub additions: u64,
    #[serde(default)]
    pub deletions: u64,
}

/// Revue d'une PR par l'IA : titre, description et fichiers modifiés.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewRequest {
    #[serde(default)]
    pub provider: Provider,
    pub model: String,
    #[serde(default)]
    pub endpoint: Option<String>,
    pub language: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub files: Vec<PrReviewFile>,
}

/// Patch annoté de ses numéros de ligne, pour que les remarques visent la bonne ligne :
/// `R12 +` ligne ajoutée (nouvelle ligne 12), `L7 -` ligne supprimée (ancienne ligne 7),
/// `R13  ` contexte (repéré dans la nouvelle version). Les en-têtes `@@` sont gardés.
pub fn annotate_patch(patch: &str) -> String {
    let mut out = String::with_capacity(patch.len() + patch.len() / 4);
    let (mut old, mut new) = (0u64, 0u64);
    for line in patch.lines() {
        if let Some(rest) = line.strip_prefix("@@") {
            // @@ -a,b +c,d @@
            let mut parts = rest.split_whitespace();
            let start = |p: Option<&str>, sign: char| {
                p.and_then(|p| p.strip_prefix(sign))
                    .and_then(|p| p.split(',').next())
                    .and_then(|n| n.parse::<u64>().ok())
                    .unwrap_or(1)
            };
            old = start(parts.next(), '-');
            new = start(parts.next(), '+');
            out.push_str(line);
        } else if let Some(text) = line.strip_prefix('+') {
            out.push_str(&format!("R{new} +{text}"));
            new += 1;
        } else if let Some(text) = line.strip_prefix('-') {
            out.push_str(&format!("L{old} -{text}"));
            old += 1;
        } else if line.starts_with('\\') {
            out.push_str(line);
        } else {
            let text = line.strip_prefix(' ').unwrap_or(line);
            out.push_str(&format!("R{new}  {text}"));
            old += 1;
            new += 1;
        }
        out.push('\n');
    }
    out
}

/// Consigne et message de la revue d'une PR, et les fichiers résumés faute de place.
pub fn pr_review_prompt(request: &PrReviewRequest) -> (Prompt, Vec<String>) {
    let budget = request.provider.patch_budget();
    let mut diff = String::new();
    let mut truncated = Vec::new();
    for file in &request.files {
        let stats = format!(
            "--- {} : +{} -{}\n",
            file.path, file.additions, file.deletions
        );
        match &file.patch {
            Some(patch) if !gitsune_core::assist::summarized(&file.path) => {
                let annotated = annotate_patch(patch);
                if diff.len() + annotated.len() > budget {
                    truncated.push(file.path.clone());
                    diff.push_str(&stats);
                } else {
                    diff.push_str(&format!("=== {}\n{annotated}", file.path));
                }
            }
            _ => diff.push_str(&stats),
        }
    }
    let system = format!(
        "You review a pull request like a careful senior colleague, before it is merged.\n\
         Rules:\n\
         - Report only real problems, most serious first: bugs and logic errors, security \
         issues (secrets, injections, unchecked input), missing error handling, race \
         conditions, leftovers (debug output, commented-out code), inconsistencies with the \
         surrounding code, missing tests for risky changes.\n\
         - No praise, no style nitpicks a formatter would fix, no restating of the changes.\n\
         - Each diff line starts with its number: `R12 +` added line 12 of the new file, \
         `L7 -` removed line 7 of the old file, `R13  ` unchanged line 13. Point each finding \
         at one of these lines (side \"right\" for R, \"left\" for L).\n\
         - Lines `--- path : +N -M` only give a file's line counts: do not guess their content.\n\
         - Answer with JSON only, no Markdown fence, exactly this shape:\n\
         {{\"summary\": \"…\", \"findings\": [{{\"path\": \"src/a.ts\", \"line\": 12, \
         \"side\": \"right\", \"severity\": \"blocking\", \"body\": \"…\"}}]}}\n\
         - severity is one of \"blocking\", \"warning\", \"suggestion\".\n\
         - body: the problem and the fix in one to three sentences, in {language}, Markdown \
         allowed, addressed to the author.\n\
         - summary: two or three sentences in {language} for the review's overall comment \
         (what the PR does well enough to merge or not, and the main risks).\n\
         - If nothing deserves attention, return an empty findings array.",
        language = request.language,
    );
    let mut user = format!("Pull request title: {}\n", request.title);
    if !request.description.trim().is_empty() {
        user.push_str(&format!(
            "Description:\n<description>\n{}\n</description>\n",
            request.description.trim()
        ));
    }
    user.push_str(&format!(
        "Changed files ({}):\n<diff>\n{diff}</diff>",
        request.files.len()
    ));
    (
        Prompt {
            system,
            user,
            max_tokens: 8000,
            effort: "medium",
        },
        truncated,
    )
}

/* ── Conflits ────────────────────────────────────────────────────────────── */

/// Taille maximale des conflits envoyés (caractères) : au-delà, les suivants sont omis.
const CONFLICTS_BUDGET: usize = 60_000;

/// Un conflit du fichier, avec quelques lignes de contexte de chaque côté.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictPart {
    /// Rang du conflit dans le fichier (0, 1…).
    pub index: usize,
    pub before: String,
    pub ours: String,
    pub theirs: String,
    /// Version d'origine (style diff3), si connue.
    pub base: Option<String>,
    pub after: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictsRequest {
    #[serde(default)]
    pub provider: Provider,
    pub model: String,
    /// Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI.
    #[serde(default)]
    pub endpoint: Option<String>,
    pub language: String,
    /// Fichier en conflit, relatif au dépôt.
    pub file: String,
    pub ours_label: String,
    pub theirs_label: String,
    pub conflicts: Vec<ConflictPart>,
}

/// Consigne et message pour proposer une résolution de chaque conflit d'un fichier ; le
/// second élément : nombre de conflits omis faute de place.
pub fn conflicts_prompt(request: &ConflictsRequest) -> (Prompt, usize) {
    let budget = match request.provider {
        Provider::Local => LOCAL_BUDGET,
        _ => CONFLICTS_BUDGET,
    };
    let system = format!(
        "You help a developer resolve Git conflicts in the file `{file}`.\n\
         For each conflict, propose the resolved code: combine both sides when their intents \
         are compatible; when they contradict, keep the most plausible one and say so.\n\
         Output format, for each conflict in order, and nothing else:\n\
         <conflict n=\"N\">\n<why>One short sentence in {language} explaining the \
         resolution.</why>\n<result>\nthe resolved lines\n</result>\n</conflict>\n\
         Rules for <result>: exact code with the original indentation, no conflict markers, \
         only the lines replacing the conflict (not the context); empty if the right \
         resolution removes everything.",
        file = request.file,
        language = request.language,
    );
    let mut user = String::new();
    let mut skipped = 0;
    for part in &request.conflicts {
        let mut block = format!(
            "Conflict {n}\nContext before:\n<before>\n{before}\n</before>\n\
             Ours ({ours_label}):\n<ours>\n{ours}\n</ours>\n",
            n = part.index + 1,
            before = part.before,
            ours_label = request.ours_label,
            ours = part.ours,
        );
        if let Some(base) = &part.base {
            block.push_str(&format!(
                "Base (common ancestor):\n<base>\n{base}\n</base>\n"
            ));
        }
        block.push_str(&format!(
            "Theirs ({theirs_label}):\n<theirs>\n{theirs}\n</theirs>\n\
             Context after:\n<after>\n{after}\n</after>\n\n",
            theirs_label = request.theirs_label,
            theirs = part.theirs,
            after = part.after,
        ));
        if user.len() + block.len() > budget && !user.is_empty() {
            skipped += 1;
        } else {
            user.push_str(&block);
        }
    }
    (
        Prompt {
            system,
            user,
            max_tokens: 16000,
            effort: "medium",
        },
        skipped,
    )
}

/* ── Fichiers des assistants (skills, instructions…) ─────────────────────── */

/// Demande de rédaction d'un fichier lu par les assistants de code : ce qu'il doit dire,
/// d'après son contenu actuel.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantFileRequest {
    #[serde(default)]
    pub provider: Provider,
    pub model: String,
    /// Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI.
    #[serde(default)]
    pub endpoint: Option<String>,
    pub language: String,
    /// `skill`, `instructions`, `prompt` ou `agent`.
    pub kind: String,
    /// Chemin (ou nom) du fichier, pour le contexte.
    pub path: String,
    /// Assistants qui le lisent (« Claude Code », « GitHub Copilot »…).
    pub tools: Vec<String>,
    pub content: String,
    pub instruction: String,
}

/// Consigne et message pour écrire (ou modifier) un fichier d'assistant.
pub fn assistant_file_prompt(request: &AssistantFileRequest) -> Prompt {
    let format = match request.kind.as_str() {
        "skill" => {
            "A skill: a `SKILL.md` file. Start with a YAML front matter between `---` lines \
             containing `name` (lowercase letters, digits and hyphens, matching the skill \
             folder) and `description` (one or two sentences saying what the skill does AND \
             when the assistant should use it, in the third person, under 1024 characters). \
             Then the Markdown body: the instructions the assistant follows when the skill is \
             used — purpose, numbered steps, rules, short examples; concise, imperative, no \
             filler."
        }
        "prompt" => {
            "A reusable prompt (slash command): Markdown instructions the assistant runs on \
             demand; keep any existing front matter fields."
        }
        "agent" => {
            "A custom agent definition: front matter (`name`, `description`, and existing \
             fields such as tools or model) then the agent's system instructions in Markdown."
        }
        _ => {
            "Project instructions read at the start of every session: concise Markdown \
             sections (overview, commands, conventions, rules), facts the assistant cannot \
             guess, no generic advice; keep any existing front matter (`applyTo`, `globs`)."
        }
    };
    let system = format!(
        "You write files that AI coding assistants ({tools}) read, inside a Git client.\n\
         File: `{path}`. Kind: {format}\n\
         Rules:\n\
         - Reply with the complete file only. No preamble, no explanation, no code fence \
         around it.\n\
         - Write the content in {language}, except identifiers, commands and the `name` field.\n\
         - If the current file is empty or only a template, write it from the request; \
         otherwise apply the request and keep the rest unchanged.\n\
         - Never invent project facts (commands, paths, names) that the request or the \
         current file do not give: leave a clearly marked placeholder instead.",
        tools = if request.tools.is_empty() {
            "Claude Code, GitHub Copilot".to_string()
        } else {
            request.tools.join(", ")
        },
        path = request.path,
        language = request.language,
    );
    let content: String = request.content.chars().take(MAX_SCRIPT).collect();
    let user = format!(
        "Current file:\n<file>\n{content}\n</file>\n\nRequest:\n<request>\n{}\n</request>",
        request.instruction.trim()
    );
    Prompt {
        system,
        user,
        max_tokens: 8000,
        effort: "medium",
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
    #[serde(default)]
    pub provider: Provider,
    pub model: String,
    /// Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI.
    #[serde(default)]
    pub endpoint: Option<String>,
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
    fn revue_de_pr_annotee() {
        let patch = "@@ -10,4 +10,5 @@ fn main() {\n contexte\n-ancien\n+nouveau\n+ajout\n fin\n\\ No newline at end of file";
        let annotated = annotate_patch(patch);
        let lines: Vec<&str> = annotated.lines().collect();
        assert_eq!(lines[0], "@@ -10,4 +10,5 @@ fn main() {");
        assert_eq!(lines[1], "R10  contexte");
        assert_eq!(lines[2], "L11 -ancien");
        assert_eq!(lines[3], "R11 +nouveau");
        assert_eq!(lines[4], "R12 +ajout");
        assert_eq!(lines[5], "R13  fin");
        assert_eq!(lines[6], "\\ No newline at end of file");

        let request = PrReviewRequest {
            provider: Provider::Anthropic,
            model: "m".into(),
            endpoint: None,
            language: "French".into(),
            title: "Pagination".into(),
            description: "Ajoute la pagination.".into(),
            files: vec![
                PrReviewFile {
                    path: "src/a.ts".into(),
                    patch: Some(patch.into()),
                    additions: 2,
                    deletions: 1,
                },
                PrReviewFile {
                    path: "package-lock.json".into(),
                    patch: Some("@@ -1 +1 @@\n-a\n+b".into()),
                    additions: 1,
                    deletions: 1,
                },
                PrReviewFile {
                    path: "image.png".into(),
                    patch: None,
                    additions: 0,
                    deletions: 0,
                },
            ],
        };
        let (prompt, truncated) = pr_review_prompt(&request);
        assert!(truncated.is_empty());
        assert!(prompt.user.contains("=== src/a.ts\n@@ -10,4"));
        assert!(prompt.user.contains("R11 +nouveau"));
        // Verrou et binaire : statistiques seulement.
        assert!(prompt.user.contains("--- package-lock.json : +1 -1"));
        assert!(!prompt.user.contains("-a\n+b"));
        assert!(prompt.user.contains("--- image.png : +0 -0"));
        assert!(prompt.user.contains("<description>\nAjoute la pagination."));
        assert!(prompt.system.contains("in French"));

        // Au-delà du budget : fichier résumé et signalé.
        let big = PrReviewRequest {
            files: vec![PrReviewFile {
                path: "gros.ts".into(),
                patch: Some(format!("@@ -1 +1,9000 @@\n{}", "+x\n".repeat(90_000))),
                additions: 90_000,
                deletions: 0,
            }],
            ..request
        };
        let (prompt, truncated) = pr_review_prompt(&big);
        assert_eq!(truncated, ["gros.ts"]);
        assert!(prompt.user.contains("--- gros.ts : +90000 -0"));
    }

    fn text(event: Event) -> Option<String> {
        match event {
            Event::Text(text) => Some(text),
            _ => None,
        }
    }

    fn code(event: Event) -> Option<gitsune_core::ErrorCode> {
        match event {
            Event::Fail(error) => Some(error.code),
            _ => None,
        }
    }

    #[test]
    fn flux_anthropic() {
        assert_eq!(
            text(parse_anthropic(
                "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"feat: \"}}\n\n"
            )),
            Some("feat: ".into())
        );
        assert!(matches!(
            parse_anthropic(
                "data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"}}"
            ),
            Event::Other
        ));
        assert_eq!(
            code(parse_anthropic("data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"refusal\",\"stop_details\":{\"category\":\"cyber\"}}}")),
            Some(gitsune_core::ErrorCode::AiRefused)
        );
        assert_eq!(
            code(parse_anthropic("event: error\ndata: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}")),
            Some(gitsune_core::ErrorCode::AiBusy)
        );
        // Pensée et événements sans texte : ignorés.
        assert!(matches!(
            parse_anthropic("data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"\"}}"),
            Event::Other
        ));
        assert!(matches!(
            parse_anthropic("event: ping\ndata: {\"type\":\"ping\"}"),
            Event::Other
        ));
    }

    #[test]
    fn flux_openai() {
        assert_eq!(
            text(parse_openai("event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"item_id\":\"msg\",\"output_index\":0,\"content_index\":0,\"delta\":\"Hi\",\"sequence_number\":4}")),
            Some("Hi".into())
        );
        assert_eq!(
            code(parse_openai(
                "data: {\"type\":\"response.refusal.done\",\"refusal\":\"non\"}"
            )),
            Some(gitsune_core::ErrorCode::AiRefused)
        );
        assert_eq!(
            code(parse_openai("data: {\"type\":\"response.failed\",\"response\":{\"error\":{\"code\":\"server_error\",\"message\":\"oups\"}}}")),
            Some(gitsune_core::ErrorCode::AiBusy)
        );
        assert_eq!(
            code(parse_openai("data: {\"type\":\"error\",\"code\":\"ERR\",\"message\":\"Something went wrong\",\"param\":null}")),
            Some(gitsune_core::ErrorCode::ProviderApi)
        );
        assert!(matches!(
            parse_openai("data: {\"type\":\"response.created\"}"),
            Event::Other
        ));
    }

    #[test]
    fn flux_local() {
        let delta = |content: &str| {
            format!(r#"data: {{"choices":[{{"index":0,"delta":{{"content":"{content}"}}}}]}}"#)
        };
        assert_eq!(text(parse_chat(&delta("Bon"))).as_deref(), Some("Bon"));
        // Réflexion à part (LM Studio, Ollama) et fin du flux : rien à afficher.
        let reasoning = r#"data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}"#;
        assert!(text(parse_chat(reasoning)).is_none());
        assert!(text(parse_chat("data: [DONE]")).is_none());
        assert!(text(parse_chat(&delta(""))).is_none());
        assert_eq!(
            code(parse_chat(r#"data: {"error":"Model unloaded"}"#)),
            Some(gitsune_core::ErrorCode::ProviderApi)
        );
        let filtered = r#"data: {"choices":[{"delta":{},"finish_reason":"content_filter"}]}"#;
        assert_eq!(
            code(parse_chat(filtered)),
            Some(gitsune_core::ErrorCode::AiRefused)
        );
    }

    #[test]
    fn serveur_local() {
        assert_eq!(
            local_endpoint(Some(" http://localhost:1234/v1/ ")).unwrap(),
            "http://localhost:1234/v1"
        );
        for bad in [
            None,
            Some(""),
            Some("localhost:1234"),
            Some("http://"),
            Some("file:///x"),
        ] {
            assert_eq!(
                local_endpoint(bad).unwrap_err().code,
                gitsune_core::ErrorCode::AiServerUnreachable
            );
        }
        let url = "http://localhost:11434/v1";
        // Ollama : modèle à télécharger ; LM Studio : modèle non chargé.
        let ollama = r#"{"error":{"message":"model \"qwen3\" not found, try pulling it first"}}"#;
        assert_eq!(
            local_http_error(url, "qwen3", 404, ollama).code,
            gitsune_core::ErrorCode::AiModelMissing
        );
        assert_eq!(
            local_http_error(url, "qwen3", 400, r#"{"error":"No models loaded."}"#).code,
            gitsune_core::ErrorCode::AiModelMissing
        );
        let long = r#"{"error":"The number of tokens to keep from the initial prompt is greater than the context length"}"#;
        assert_eq!(
            local_http_error(url, "qwen3", 400, long).code,
            gitsune_core::ErrorCode::AiContextExceeded
        );
        assert_eq!(
            local_http_error(url, "qwen3", 500, "boom").code,
            gitsune_core::ErrorCode::ProviderApi
        );
        let client = reqwest::Client::new();
        let prompt = Prompt {
            system: "s".into(),
            user: "u".into(),
            max_tokens: 100,
            effort: "low",
        };
        let built = local_request(&client, url, None, "qwen3", &prompt)
            .build()
            .unwrap();
        assert_eq!(
            built.url().as_str(),
            "http://localhost:11434/v1/chat/completions"
        );
        assert!(built.headers().get("authorization").is_none());
        let body: Value =
            serde_json::from_slice(built.body().unwrap().as_bytes().unwrap()).unwrap();
        assert_eq!(body["messages"][0]["role"], "system");
        assert_eq!(body["messages"][1]["content"], "u");
        assert_eq!(body["stream"], true);
    }

    /// Point d'accès compatible OpenAI (repris de Kodama) : même API que le modèle local,
    /// avec la clé personnelle du trousseau ; une clé refusée est signalée comme telle.
    #[test]
    fn point_d_acces_compatible() {
        let provider: Provider = serde_json::from_str(r#""compatible""#).unwrap();
        assert_eq!(provider, Provider::Compatible);
        assert_eq!(provider.key_name(), Some("ai:compatible"));
        assert_eq!(
            provider.patch_budget(),
            gitsune_core::assist::DEFAULT_BUDGET
        );
        let url = "https://api.mistral.ai/v1";
        for status in [401, 403] {
            let error = local_http_error(url, "", status, r#"{"message":"Unauthorized"}"#);
            assert_eq!(error.code, gitsune_core::ErrorCode::AiKeyRejected);
        }
        assert_eq!(
            local_http_error(url, "mistral-small", 429, "").code,
            gitsune_core::ErrorCode::AiBusy
        );
        let client = reqwest::Client::new();
        let prompt = Prompt {
            system: "s".into(),
            user: "u".into(),
            max_tokens: 100,
            effort: "low",
        };
        let built = local_request(&client, url, Some("cle-de-test"), "mistral-small", &prompt)
            .build()
            .unwrap();
        assert_eq!(
            built.url().as_str(),
            "https://api.mistral.ai/v1/chat/completions"
        );
        assert_eq!(
            built.headers().get("authorization").unwrap(),
            "Bearer cle-de-test"
        );
    }

    /// Bout en bout contre un faux serveur local : texte en flux (accent coupé entre deux
    /// paquets), liste des modèles, serveur arrêté.
    #[test]
    fn serveur_local_de_bout_en_bout() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming().take(2) {
                let mut stream = stream.unwrap();
                let mut request = [0u8; 4096];
                let n = stream.read(&mut request).unwrap();
                let request = String::from_utf8_lossy(&request[..n]).to_string();
                if request.starts_with("GET /v1/models") {
                    let body = r#"{"data":[{"id":"qwen3-8b"},{"id":"Gemma-3"},{"id":"nomic-embed-text"}]}"#;
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n{body}",
                        body.len()
                    );
                    continue;
                }
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n",
                );
                let event = "data: {\"choices\":[{\"delta\":{\"content\":\"fix: corrigé\"}}]}\n\n";
                let (a, b) = event.as_bytes().split_at(event.find('é').unwrap() + 1);
                let _ = stream.write_all(a);
                let _ = stream.flush();
                std::thread::sleep(std::time::Duration::from_millis(20));
                let _ = stream.write_all(b);
                let _ = stream.write_all(b"data: [DONE]\n\n");
            }
        });
        let client = local_client();
        let models =
            tauri::async_runtime::block_on(local_models(&client, &endpoint, None)).unwrap();
        assert_eq!(models, ["Gemma-3", "qwen3-8b"]);
        let prompt = Prompt {
            system: "s".into(),
            user: "u".into(),
            max_tokens: 100,
            effort: "low",
        };
        let mut chunks = Vec::new();
        let cancel = AtomicBool::new(false);
        let text = tauri::async_runtime::block_on(complete_local(
            &client,
            &endpoint,
            None,
            "qwen3-8b",
            &prompt,
            &cancel,
            |t| chunks.push(t.to_string()),
        ))
        .unwrap();
        assert_eq!(text.text, "fix: corrigé");
        assert_eq!(chunks, ["fix: corrigé"]);
        // Plus personne n'écoute : serveur injoignable.
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let gone = format!("http://{}/v1", closed.local_addr().unwrap());
        drop(closed);
        let error = tauri::async_runtime::block_on(local_models(&client, &gone, None)).unwrap_err();
        assert_eq!(error.code, gitsune_core::ErrorCode::AiServerUnreachable);
    }

    #[test]
    fn flux_gemini() {
        assert_eq!(
            text(parse_gemini("data: {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\"réflexion\",\"thought\":true},{\"text\":\"feat: a\"}]}}]}")),
            Some("feat: a".into())
        );
        assert_eq!(
            code(parse_gemini(
                "data: {\"promptFeedback\":{\"blockReason\":\"SAFETY\"}}"
            )),
            Some(gitsune_core::ErrorCode::AiRefused)
        );
        assert_eq!(
            code(parse_gemini(
                "data: {\"candidates\":[{\"finishReason\":\"PROHIBITED_CONTENT\"}]}"
            )),
            Some(gitsune_core::ErrorCode::AiRefused)
        );
        assert!(matches!(
            parse_gemini(
                "data: {\"candidates\":[{\"content\":{\"parts\":[]},\"finishReason\":\"STOP\"}]}"
            ),
            Event::Other
        ));
    }

    #[test]
    fn erreurs_http() {
        assert_eq!(
            http_error(
                Provider::Anthropic,
                401,
                r#"{"error":{"type":"authentication_error","message":"invalid x-api-key"}}"#
            )
            .code,
            gitsune_core::ErrorCode::AiKeyRejected
        );
        assert_eq!(
            http_error(Provider::Anthropic, 529, "").code,
            gitsune_core::ErrorCode::AiBusy
        );
        assert_eq!(
            http_error(
                Provider::Gemini,
                400,
                r#"{"error":{"code":400,"message":"API key not valid.","status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}"#
            )
            .code,
            gitsune_core::ErrorCode::AiKeyRejected
        );
        assert_eq!(
            http_error(Provider::Openai, 500, "").code,
            gitsune_core::ErrorCode::ProviderApi
        );
    }

    #[test]
    fn corps_de_requete() {
        let client = reqwest::Client::new();
        let prompt = Prompt {
            system: "s".into(),
            user: "u".into(),
            max_tokens: 100,
            effort: "low",
        };
        let body = |provider, model| -> Value {
            let req = request(&client, provider, "k", model, &prompt)
                .build()
                .unwrap();
            serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap()
        };
        let haiku = body(Provider::Anthropic, "claude-haiku-5-5");
        assert_eq!(haiku["output_config"]["effort"], "low");
        assert!(haiku.get("fallbacks").is_none());
        // Aucun paramètre d'échantillonnage (refusés par la version 2026-10-21).
        assert!(haiku.get("temperature").is_none());
        assert_eq!(
            body(Provider::Anthropic, "claude-opus-5-5")["fallbacks"],
            "default"
        );
        let openai = body(Provider::Openai, "gpt-6-luna");
        assert_eq!(openai["instructions"], "s");
        assert_eq!(openai["store"], false);
        assert_eq!(openai["reasoning"]["effort"], "low");
        let gemini = body(Provider::Gemini, "gemini-3.8-flash");
        assert_eq!(gemini["systemInstruction"]["parts"][0]["text"], "s");
        assert_eq!(gemini["contents"][0]["parts"][0]["text"], "u");
        let url = request(&client, Provider::Gemini, "k", "gemini-3.8-flash", &prompt)
            .build()
            .unwrap()
            .url()
            .to_string();
        assert!(url.ends_with("/models/gemini-3.8-flash:streamGenerateContent?alt=sse"));
    }

    #[test]
    fn consigne_du_message_de_commit() {
        let request = CommitMessageRequest {
            path: "/d".into(),
            provider: Provider::Anthropic,
            model: "claude-haiku-5-5".into(),
            endpoint: None,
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
            provider: Provider::Anthropic,
            model: "claude-haiku-5-5".into(),
            endpoint: None,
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

    #[test]
    fn consignes_explication_revue_conflits() {
        let request = RepoRequest {
            path: "/d".into(),
            provider: Provider::Anthropic,
            model: "claude-haiku-5-5".into(),
            endpoint: None,
            language: "French".into(),
            commit: Some("HEAD".into()),
            branch: None,
            base: None,
        };
        let commit = gitsune_core::assist::CommitPatch {
            message: "feat: a".into(),
            merge: true,
            patch: gitsune_core::assist::PatchText {
                text: "+x\n".into(),
                files: 1,
                truncated: vec![],
            },
        };
        let explain = explain_commit_prompt(&request, &commit);
        assert!(explain.system.contains("Answer in French"));
        assert!(explain.user.starts_with("Merge commit"));
        assert!(explain.user.contains("<message>\nfeat: a\n</message>"));
        let review = review_prompt(&request, &commit.patch);
        assert!(review.user.contains("<diff>\n+x\n</diff>"));
        assert_eq!(review.effort, "medium");

        let part = |index, ours: &str| ConflictPart {
            index,
            before: "avant".into(),
            ours: ours.into(),
            theirs: "eux".into(),
            base: None,
            after: "après".into(),
        };
        let conflicts = ConflictsRequest {
            provider: Provider::Copilot,
            model: "claude-haiku-5-5".into(),
            endpoint: None,
            language: "French".into(),
            file: "src/a.rs".into(),
            ours_label: "HEAD".into(),
            theirs_label: "feature/x".into(),
            conflicts: vec![part(0, "nous"), part(1, &"x".repeat(CONFLICTS_BUDGET))],
        };
        let (prompt, skipped) = conflicts_prompt(&conflicts);
        assert!(prompt.system.contains("`src/a.rs`"));
        assert!(prompt.user.contains("Conflict 1\n"));
        assert!(prompt.user.contains("Ours (HEAD):\n<ours>\nnous\n</ours>"));
        assert!(!prompt.user.contains("<base>"));
        // Second conflit trop long : omis et compté.
        assert_eq!(skipped, 1);
        assert!(!prompt.user.contains("Conflict 2"));
    }

    #[test]
    fn fin_des_evenements() {
        assert_eq!(event_end(b"data: a\n\ndata: b"), Some((7, 2)));
        assert_eq!(event_end(b"data: a\r\n\r\nx"), Some((7, 4)));
        assert_eq!(event_end(b"data: \xc3"), None);
    }

    #[test]
    fn consigne_des_fichiers_d_assistant() {
        let request = AssistantFileRequest {
            provider: Provider::Anthropic,
            model: "claude-haiku-5-5".into(),
            endpoint: None,
            language: "French".into(),
            kind: "skill".into(),
            path: "~/.claude/skills/revue/SKILL.md".into(),
            tools: vec!["Claude Code".into()],
            content: "---\nname: revue\n---\n".into(),
            instruction: " relire une PR ".into(),
        };
        let prompt = assistant_file_prompt(&request);
        assert!(prompt.system.contains("`SKILL.md`"));
        assert!(prompt.system.contains("(Claude Code)"));
        assert!(prompt.system.contains("in French"));
        assert!(prompt.user.contains("<request>\nrelire une PR\n</request>"));
    }

    #[test]
    fn consigne_de_l_explication_d_une_branche() {
        let request = RepoRequest {
            path: "/d".into(),
            provider: Provider::Anthropic,
            model: "claude-haiku-5-5".into(),
            endpoint: None,
            language: "French".into(),
            commit: None,
            branch: Some("feature/x".into()),
            base: Some("main".into()),
        };
        let context = gitsune_core::assist::BranchContext {
            branch: "feature/x".into(),
            base: Some("main".into()),
            ahead: 2,
            behind: 5,
            commits: vec!["abc1234 feat: a — Moi, 2026-10-25".into()],
            more_commits: 1,
            patch: gitsune_core::assist::PatchText {
                text: "+x\n".into(),
                files: 1,
                truncated: vec![],
            },
        };
        let prompt = explain_branch_prompt(&request, &context);
        assert!(prompt
            .user
            .starts_with("Branch `feature/x` compared to `main`: 2 commits ahead, 5 behind."));
        assert!(prompt.user.contains("- abc1234 feat: a"));
        assert!(prompt.user.contains("1 older commits"));
        assert!(prompt.user.contains("<diff>\n+x\n</diff>"));
    }
}
