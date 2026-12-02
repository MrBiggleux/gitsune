//! Assistant : agents de code locaux (GitHub Copilot CLI par ACP, Claude Code par son flux
//! JSON, couche `bestiaire-agents` du kit) pilotés depuis un fil de discussion par dépôt.
//!
//! - Un fil = une conversation avec un agent, dans un worktree créé pour lui (branche
//!   `assistant/<id>`, dossier `<parent>/<dépôt>.worktrees/assistant-<id>`) ou, sur demande,
//!   dans la copie de travail du dépôt.
//! - Historique local, par dépôt : `<données>/assistant/<clé du dépôt>/threads.json` (liste
//!   des fils) et `<id du fil>.jsonl` (une entrée par ligne : demande, événement de l'agent,
//!   réponse à une autorisation). Les morceaux de texte qui se suivent sont réunis avant
//!   d'être écrits.
//! - Les événements partent vers l'interface par `gitsune://assistant`, avec l'état du fil.
//! - Rien ne part ailleurs que vers la CLI de l'agent : ni jeton, ni clé (chaque CLI a sa
//!   propre connexion).

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use bestiaire_agents::{
    AgentErrorCode, AgentEvent, AgentKind, AgentSession, PermissionKind, PermissionOption,
    StartOptions, ToolKind,
};
use gitsune_core::{err, Error, ErrorCode, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

/// Événement Tauri des fils de l'assistant.
pub const ASSISTANT_EVENT: &str = "gitsune://assistant";

/// Mode d'autorisation d'un fil : ce que Gitsune accepte de lui-même quand l'agent demande
/// l'autorisation d'agir (les autres demandes attendent la réponse de l'utilisateur).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionMode {
    /// Chaque demande attend l'utilisateur.
    #[default]
    Ask,
    /// Lectures, recherches et modifications de fichiers acceptées ; commandes, suppressions
    /// et accès au réseau attendent l'utilisateur.
    Edits,
    /// Tout est accepté.
    All,
}

impl PermissionMode {
    /// Demande acceptée d'office pour un outil de type `kind` (`None` : inconnu).
    pub fn allows(self, kind: Option<ToolKind>) -> bool {
        match self {
            PermissionMode::Ask => false,
            PermissionMode::Edits => matches!(
                kind,
                Some(
                    ToolKind::Read
                        | ToolKind::Search
                        | ToolKind::Think
                        | ToolKind::Edit
                        | ToolKind::Move
                )
            ),
            PermissionMode::All => true,
        }
    }
}

/// Choix « autoriser une fois » d'une demande (sinon « toujours ») : réponse automatique.
fn allow_option(options: &[PermissionOption]) -> Option<&PermissionOption> {
    options
        .iter()
        .find(|o| o.kind == PermissionKind::AllowOnce)
        .or_else(|| {
            options
                .iter()
                .find(|o| o.kind == PermissionKind::AllowAlways)
        })
}

/// Fil de discussion avec un agent.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantThread {
    pub id: String,
    pub agent: AgentKind,
    /// Première ligne de la première demande, coupée.
    pub title: String,
    /// Dates en millisecondes depuis l'époque Unix.
    pub created_at: i64,
    pub updated_at: i64,
    /// Dossier où l'agent travaille (le worktree, ou le dépôt).
    pub cwd: String,
    /// Worktree créé pour le fil, et sa branche.
    #[serde(default)]
    pub worktree: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    /// Commit de départ du worktree (sa branche est retirée avec lui si elle n'a pas bougé).
    #[serde(default)]
    pub base: Option<String>,
    /// Session de l'agent, reprise au message suivant.
    #[serde(default)]
    pub session_id: Option<String>,
    /// Coût cumulé annoncé par l'agent (Claude Code), en dollars.
    #[serde(default)]
    pub cost_usd: f64,
    /// Demandes d'autorisation acceptées d'office (voir [`PermissionMode`]).
    #[serde(default)]
    pub permission_mode: PermissionMode,
    /// Processus de l'agent lancé, tour en cours (jamais relus du fichier).
    #[serde(default, skip_deserializing)]
    pub live: bool,
    #[serde(default, skip_deserializing)]
    pub busy: bool,
}

/// Entrée enregistrée d'un fil (type `ThreadEntry` de `@bestiaire/ai`, plus les skills).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum ThreadEntry {
    User {
        /// Texte envoyé, secrets reconnaissables déjà masqués (jamais écrits sur le disque).
        text: String,
        /// Skills demandées avec ce message (noms).
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        skills: Vec<String>,
        /// Des secrets ont été masqués avant l'envoi.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        masked: bool,
        at: i64,
    },
    Event {
        event: AgentEvent,
        at: i64,
    },
    Answer {
        request_id: String,
        option_id: String,
        /// Réponse donnée par Gitsune d'après le mode d'autorisation du fil.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        auto: bool,
        at: i64,
    },
}

/// Skill jointe à une demande : son nom et le chemin de son `SKILL.md`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillRef {
    pub name: String,
    pub path: String,
}

/// Nouvelle entrée (ou nouvel état) d'un fil, pour l'interface.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantUpdate {
    /// Dépôt du fil (chemin donné par l'interface).
    pub repo: String,
    pub thread: AssistantThread,
    pub entry: Option<ThreadEntry>,
}

/// Fichier des fils d'un dépôt.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Index {
    repo: String,
    threads: Vec<AssistantThread>,
}

/// Agent lancé pour un fil.
struct Live {
    /// `None` le temps du lancement.
    session: Option<AgentSession>,
    /// Lancement auquel il appartient : la fin d'un ancien processus ne retire pas le nouveau.
    generation: u64,
    busy: bool,
    /// Type des appels d'outils annoncés (la demande d'autorisation ne cite que l'appel).
    tools: HashMap<String, ToolKind>,
    /// Demandes d'autorisation sans réponse : type de l'outil et choix proposés.
    asks: HashMap<String, (Option<ToolKind>, Vec<PermissionOption>)>,
}

#[derive(Default)]
struct Inner {
    live: HashMap<String, Live>,
    /// Morceau de texte (message ou réflexion) pas encore écrit, par fil.
    pending: HashMap<String, (String, ThreadEntry)>,
    generation: u64,
}

struct Shared {
    dir: PathBuf,
    app: AppHandle,
    version: String,
    inner: Mutex<Inner>,
}

/// Service de l'assistant (`AppState.assistant`).
#[derive(Clone)]
pub struct Assistant(Arc<Shared>);

/// Longueur gardée du titre d'un fil.
const TITLE_MAX: usize = 80;
/// Texte en attente au-delà duquel il est écrit sans attendre la fin du morceau.
const PENDING_MAX: usize = 16 * 1024;

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Clé d'un dépôt : empreinte de son chemin (séparateurs unifiés, casse ignorée sous
/// Windows), pour un nom de dossier sûr.
fn repo_key(repo: &str) -> String {
    let mut path = repo.replace('\\', "/");
    while path.len() > 1 && path.ends_with('/') {
        path.pop();
    }
    if cfg!(windows) {
        path = path.to_lowercase();
    }
    let digest = Sha256::digest(path.as_bytes());
    digest.iter().take(10).map(|b| format!("{b:02x}")).collect()
}

/// Identifiant de fil reçu de l'interface : lettres, chiffres et `-` seulement (il sert de
/// nom de fichier).
fn check_id(id: &str) -> Result<()> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(err!(NotFound, id));
    }
    Ok(())
}

fn title_of(prompt: &str) -> String {
    let line = prompt
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    if line.chars().count() <= TITLE_MAX {
        return line.to_string();
    }
    let mut title: String = line.chars().take(TITLE_MAX - 1).collect();
    title.push('…');
    title
}

/// Erreur de lancement d'un agent, pour l'interface.
fn start_error(kind: AgentKind, code: AgentErrorCode, detail: Option<String>) -> Error {
    let error = match (code, kind) {
        (AgentErrorCode::NotInstalled, AgentKind::Copilot) => Error::new(ErrorCode::CopilotMissing),
        (AgentErrorCode::NotInstalled, AgentKind::Claude) => Error::new(ErrorCode::ClaudeMissing),
        _ => Error::new(ErrorCode::Io),
    };
    match detail {
        Some(detail) => error.detail(detail),
        None => error,
    }
}

impl Assistant {
    pub fn new(dir: PathBuf, app: AppHandle, version: String) -> Self {
        Self(Arc::new(Shared {
            dir,
            app,
            version,
            inner: Mutex::new(Inner::default()),
        }))
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /* Fichiers */

    fn repo_dir(&self, repo: &str) -> PathBuf {
        self.0.dir.join(repo_key(repo))
    }

    fn index_file(&self, repo: &str) -> PathBuf {
        self.repo_dir(repo).join("threads.json")
    }

    fn transcript_file(&self, repo: &str, id: &str) -> PathBuf {
        self.repo_dir(repo).join(format!("{id}.jsonl"))
    }

    fn read_index(&self, repo: &str) -> Index {
        fs::read(self.index_file(repo))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_else(|| Index {
                repo: repo.to_string(),
                threads: Vec::new(),
            })
    }

    fn write_index(&self, repo: &str, index: &Index) -> Result<()> {
        let file = self.index_file(repo);
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)?;
        }
        let bytes = serde_json::to_vec_pretty(index).map_err(|e| err!(Io).detail(e))?;
        // Écrit à côté puis renommé : un arrêt brutal ne laisse pas un fichier à moitié écrit.
        let tmp = file.with_extension("json.tmp");
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, &file)?;
        Ok(())
    }

    /// Modifie un fil enregistré ; renvoie son nouvel état (avec `live` / `busy`).
    fn update_thread(
        &self,
        inner: &Inner,
        repo: &str,
        id: &str,
        change: impl FnOnce(&mut AssistantThread),
    ) -> Option<AssistantThread> {
        let mut index = self.read_index(repo);
        let thread = index.threads.iter_mut().find(|t| t.id == id)?;
        change(thread);
        let mut thread = thread.clone();
        if let Err(e) = self.write_index(repo, &index) {
            log::warn!("assistant : fils de {repo} non enregistrés : {e}");
        }
        fill_state(inner, &mut thread);
        Some(thread)
    }

    fn thread(&self, inner: &Inner, repo: &str, id: &str) -> Result<AssistantThread> {
        let mut thread = self
            .read_index(repo)
            .threads
            .into_iter()
            .find(|t| t.id == id)
            .ok_or_else(|| err!(NotFound, id))?;
        fill_state(inner, &mut thread);
        Ok(thread)
    }

    fn append(&self, repo: &str, id: &str, entry: &ThreadEntry) {
        let write = || -> std::io::Result<()> {
            let file = self.transcript_file(repo, id);
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut line = serde_json::to_vec(entry)?;
            line.push(b'\n');
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(file)?
                .write_all(&line)
        };
        if let Err(e) = write() {
            log::warn!("assistant : historique du fil {id} non écrit : {e}");
        }
    }

    /// Écrit le texte en attente d'un fil.
    fn flush(&self, inner: &mut Inner, id: &str) {
        if let Some((repo, entry)) = inner.pending.remove(id) {
            self.append(&repo, id, &entry);
        }
    }

    /// Enregistre une entrée ; les morceaux de texte qui se suivent sont réunis.
    fn record(&self, inner: &mut Inner, repo: &str, id: &str, entry: &ThreadEntry) {
        if let ThreadEntry::Event { event, .. } = entry {
            let chunk = match event {
                AgentEvent::Message { text } | AgentEvent::Thought { text } => Some(text),
                _ => None,
            };
            if let Some(text) = chunk {
                // Même genre que le morceau en attente : ajouté à la suite.
                let mut merged = None;
                if let Some((_, ThreadEntry::Event { event: pending, .. })) =
                    inner.pending.get_mut(id)
                {
                    match (pending, event) {
                        (AgentEvent::Message { text: kept }, AgentEvent::Message { .. })
                        | (AgentEvent::Thought { text: kept }, AgentEvent::Thought { .. }) => {
                            kept.push_str(text);
                            merged = Some(kept.len() > PENDING_MAX);
                        }
                        _ => {}
                    }
                }
                if let Some(too_long) = merged {
                    if too_long {
                        self.flush(inner, id);
                    }
                    return;
                }
                self.flush(inner, id);
                inner
                    .pending
                    .insert(id.to_string(), (repo.to_string(), entry.clone()));
                return;
            }
        }
        self.flush(inner, id);
        self.append(repo, id, entry);
    }

    fn emit(&self, repo: &str, thread: AssistantThread, entry: Option<ThreadEntry>) {
        let _ = self.0.app.emit(
            ASSISTANT_EVENT,
            AssistantUpdate {
                repo: repo.to_string(),
                thread,
                entry,
            },
        );
    }

    /* Commandes */

    /// Fils d'un dépôt, les plus récents d'abord.
    pub fn threads(&self, repo: &str) -> Vec<AssistantThread> {
        let inner = self.lock();
        let mut threads = self.read_index(repo).threads;
        for thread in &mut threads {
            fill_state(&inner, thread);
        }
        threads.sort_by_key(|t| std::cmp::Reverse(t.updated_at));
        threads
    }

    /// Historique d'un fil (lignes illisibles ignorées).
    pub fn transcript(&self, repo: &str, id: &str) -> Result<Vec<ThreadEntry>> {
        check_id(id)?;
        self.flush(&mut self.lock(), id);
        let text = match fs::read_to_string(self.transcript_file(repo, id)) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e.into()),
        };
        Ok(text
            .lines()
            .filter(|l| !l.trim().is_empty())
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect())
    }

    /// Crée un fil (et son worktree si `isolate`) ; travail bloquant (Git).
    pub fn create(
        &self,
        repo: &str,
        agent: AgentKind,
        prompt: &str,
        isolate: bool,
        permission_mode: PermissionMode,
    ) -> Result<AssistantThread> {
        let id = uuid::Uuid::new_v4().simple().to_string();
        let short = &id[..8];
        let (cwd, worktree, branch, base) = if isolate {
            let (path, branch, base) = create_worktree(repo, short)?;
            (path.clone(), Some(path), Some(branch), Some(base))
        } else {
            (repo.to_string(), None, None, None)
        };
        let at = now();
        let thread = AssistantThread {
            id,
            agent,
            // Titre tiré de la demande masquée : aucun secret dans `threads.json`.
            title: title_of(&bestiaire_ai::redact(prompt)),
            created_at: at,
            updated_at: at,
            cwd,
            worktree,
            branch,
            base,
            session_id: None,
            cost_usd: 0.0,
            permission_mode,
            live: false,
            busy: false,
        };
        let _inner = self.lock();
        let mut index = self.read_index(repo);
        index.repo = repo.to_string();
        index.threads.push(thread.clone());
        self.write_index(repo, &index)?;
        Ok(thread)
    }

    /// Envoie une demande sur un fil ; lance (ou relance, en reprenant sa session) l'agent au
    /// besoin. À appeler depuis le runtime tokio.
    pub fn send(
        &self,
        repo: &str,
        id: &str,
        text: &str,
        skills: &[SkillRef],
    ) -> Result<AssistantThread> {
        check_id(id)?;
        let (thread, first, launch) = {
            let mut inner = self.lock();
            let thread = self.thread(&inner, repo, id)?;
            if inner.live.get(id).is_some_and(|l| l.busy) {
                return Err(err!(Locked, thread.title.as_str()));
            }
            let first = thread.session_id.is_none() && !self.transcript_file(repo, id).exists();
            let launch = if inner.live.contains_key(id) {
                None
            } else {
                inner.generation += 1;
                let generation = inner.generation;
                inner.live.insert(
                    id.to_string(),
                    Live {
                        session: None,
                        generation,
                        busy: false,
                        tools: HashMap::new(),
                        asks: HashMap::new(),
                    },
                );
                Some(generation)
            };
            (thread, first, launch)
        };

        if let Some(generation) = launch {
            let options = StartOptions {
                kind: thread.agent,
                cwd: PathBuf::from(&thread.cwd),
                resume: thread.session_id.clone(),
                client_name: "Gitsune".to_string(),
                client_version: self.0.version.clone(),
            };
            let service = self.clone();
            let (repo_owned, id_owned) = (repo.to_string(), id.to_string());
            let started = bestiaire_agents::start(options, move |event| {
                service.on_event(&repo_owned, &id_owned, generation, event);
            });
            let mut inner = self.lock();
            match started {
                Ok(session) => match inner.live.get_mut(id) {
                    Some(live) if live.generation == generation => live.session = Some(session),
                    // Déjà terminé (sortie immédiate) : la session est lâchée, donc arrêtée.
                    _ => drop(session),
                },
                Err((code, detail)) => {
                    if inner
                        .live
                        .get(id)
                        .is_some_and(|l| l.generation == generation)
                    {
                        inner.live.remove(id);
                    }
                    return Err(start_error(thread.agent, code, detail));
                }
            }
        }

        let mut inner = self.lock();
        // Secrets reconnaissables (mots de passe, jetons, clés, chaînes de connexion) masqués
        // avant l'envoi à l'agent et dans l'historique.
        let safe = bestiaire_ai::redact(text);
        let masked = safe != text;
        let entry = ThreadEntry::User {
            text: safe.clone(),
            skills: skills.iter().map(|s| s.name.clone()).collect(),
            masked,
            at: now(),
        };
        self.record(&mut inner, repo, id, &entry);
        let message = crate::ai::assistant_prompt(&safe, skills, first.then_some(&thread), masked);
        let Some(live) = inner.live.get_mut(id) else {
            return Err(err!(NotFound, id));
        };
        live.busy = true;
        if let Some(session) = &live.session {
            session.prompt(message);
        }
        let at = now();
        let thread = self
            .update_thread(&inner, repo, id, |t| t.updated_at = at)
            .unwrap_or(thread);
        self.emit(repo, thread.clone(), Some(entry));
        Ok(thread)
    }

    /// Réponse de l'utilisateur à une demande d'autorisation.
    pub fn respond(&self, repo: &str, id: &str, request_id: &str, option_id: &str) -> Result<()> {
        let mut inner = self.lock();
        let Some(live) = inner.live.get_mut(id) else {
            return Err(err!(NotFound, id));
        };
        let Some(session) = live.session.as_ref() else {
            return Err(err!(NotFound, id));
        };
        session.respond(request_id, option_id);
        live.asks.remove(request_id);
        let entry = ThreadEntry::Answer {
            request_id: request_id.to_string(),
            option_id: option_id.to_string(),
            auto: false,
            at: now(),
        };
        self.record(&mut inner, repo, id, &entry);
        if let Ok(thread) = self.thread(&inner, repo, id) {
            self.emit(repo, thread, Some(entry));
        }
        Ok(())
    }

    /// Change le mode d'autorisation d'un fil ; les demandes en attente qu'il couvre
    /// reçoivent aussitôt leur réponse.
    pub fn set_permission_mode(
        &self,
        repo: &str,
        id: &str,
        mode: PermissionMode,
    ) -> Result<AssistantThread> {
        check_id(id)?;
        let mut inner = self.lock();
        self.thread(&inner, repo, id)?;
        let thread = self
            .update_thread(&inner, repo, id, |t| t.permission_mode = mode)
            .ok_or_else(|| err!(NotFound, id))?;
        self.emit(repo, thread.clone(), None);
        let waiting: Vec<(String, Option<ToolKind>, Vec<PermissionOption>)> = inner
            .live
            .get(id)
            .map(|l| {
                l.asks
                    .iter()
                    .map(|(r, (k, o))| (r.clone(), *k, o.clone()))
                    .collect()
            })
            .unwrap_or_default();
        for (request_id, kind, options) in waiting {
            self.auto_answer(&mut inner, repo, &thread, &request_id, kind, &options);
        }
        Ok(thread)
    }

    /// Répond d'office à une demande si le mode du fil la couvre (`true` : répondue).
    fn auto_answer(
        &self,
        inner: &mut Inner,
        repo: &str,
        thread: &AssistantThread,
        request_id: &str,
        kind: Option<ToolKind>,
        options: &[PermissionOption],
    ) -> bool {
        if !thread.permission_mode.allows(kind) {
            return false;
        }
        let Some(option) = allow_option(options) else {
            return false;
        };
        let Some(live) = inner.live.get_mut(&thread.id) else {
            return false;
        };
        let Some(session) = live.session.as_ref() else {
            return false;
        };
        session.respond(request_id, &option.id);
        live.asks.remove(request_id);
        let entry = ThreadEntry::Answer {
            request_id: request_id.to_string(),
            option_id: option.id.clone(),
            auto: true,
            at: now(),
        };
        self.record(inner, repo, &thread.id, &entry);
        self.emit(repo, thread.clone(), Some(entry));
        true
    }

    /// Interrompt le tour en cours.
    pub fn cancel(&self, id: &str) {
        if let Some(session) = self.lock().live.get(id).and_then(|l| l.session.as_ref()) {
            session.cancel();
        }
    }

    /// Arrête l'agent d'un fil (la conversation reprendra au prochain message).
    pub fn stop(&self, repo: &str, id: &str) {
        let mut inner = self.lock();
        self.flush(&mut inner, id);
        let live = inner.live.remove(id);
        if let Ok(thread) = self.thread(&inner, repo, id) {
            self.emit(repo, thread, None);
        }
        drop(inner);
        if let Some(session) = live.and_then(|l| l.session) {
            session.close();
        }
    }

    /// Supprime un fil, son historique et, si demandé, son worktree (et sa branche si
    /// l'agent n'y a rien commité).
    /// `discard` : la branche du fil est supprimée même si l'agent y a commité (« Abandonner »).
    pub fn delete(&self, repo: &str, id: &str, remove_worktree: bool, discard: bool) -> Result<()> {
        check_id(id)?;
        self.stop(repo, id);
        let mut inner = self.lock();
        inner.pending.remove(id);
        let mut index = self.read_index(repo);
        let Some(at) = index.threads.iter().position(|t| t.id == id) else {
            return Ok(());
        };
        let thread = index.threads[at].clone();
        if remove_worktree {
            if let Some(path) = &thread.worktree {
                let base = if discard {
                    None
                } else {
                    thread.base.as_deref()
                };
                remove_worktree_of(repo, path, thread.branch.as_deref(), base)?;
            }
        }
        index.threads.remove(at);
        self.write_index(repo, &index)?;
        let _ = fs::remove_file(self.transcript_file(repo, id));
        Ok(())
    }

    /// Travail laissé dans le worktree d'un fil (vide : fil sans worktree).
    pub fn work(&self, repo: &str, id: &str) -> Result<AssistantWork> {
        let thread = self.thread(&self.lock(), repo, id)?;
        match &thread.worktree {
            Some(path) => work_of(path, thread.base.as_deref()),
            None => Ok(AssistantWork::default()),
        }
    }

    /// Événement d'un agent (fil d'une tâche tokio).
    fn on_event(&self, repo: &str, id: &str, generation: u64, event: AgentEvent) {
        let mut inner = self.lock();
        let current = inner
            .live
            .get(id)
            .is_some_and(|l| l.generation == generation);
        // Demande d'autorisation, et le type de son outil : annoncé avant (même appel),
        // sinon une modification si elle porte un diff.
        let mut ask: Option<(String, Option<ToolKind>, Vec<PermissionOption>)> = None;
        if current {
            if let Some(live) = inner.live.get_mut(id) {
                match &event {
                    AgentEvent::Tool(call) => {
                        if let Some(kind) = call.kind {
                            live.tools.insert(call.id.clone(), kind);
                        }
                    }
                    AgentEvent::Permission {
                        request_id,
                        tool_call_id,
                        diffs,
                        options,
                        ..
                    } => {
                        let kind = tool_call_id
                            .as_ref()
                            .and_then(|t| live.tools.get(t).copied())
                            .or((!diffs.is_empty()).then_some(ToolKind::Edit));
                        live.asks
                            .insert(request_id.clone(), (kind, options.clone()));
                        ask = Some((request_id.clone(), kind, options.clone()));
                    }
                    AgentEvent::PermissionCancelled { request_id } => {
                        live.asks.remove(request_id);
                    }
                    AgentEvent::TurnEnded { .. } => live.asks.clear(),
                    _ => {}
                }
            }
        }
        match &event {
            AgentEvent::TurnEnded { .. } if current => {
                if let Some(live) = inner.live.get_mut(id) {
                    live.busy = false;
                }
            }
            AgentEvent::Exited { .. } if current => {
                inner.live.remove(id);
            }
            _ => {}
        }
        // Fin d'un processus arrêté exprès (fil fermé, relancé) : rien à montrer.
        if matches!(event, AgentEvent::Exited { .. }) && !current {
            self.flush(&mut inner, id);
            return;
        }
        let entry = ThreadEntry::Event { event, at: now() };
        self.record(&mut inner, repo, id, &entry);
        let ThreadEntry::Event { event, .. } = &entry else {
            return;
        };
        let thread = match event {
            AgentEvent::Ready { session_id, .. } => {
                let session_id = session_id.clone();
                self.update_thread(&inner, repo, id, |t| t.session_id = Some(session_id))
            }
            AgentEvent::TurnEnded { cost_usd, .. } => {
                let (cost, at) = (cost_usd.unwrap_or(0.0), now());
                self.flush(&mut inner, id);
                self.update_thread(&inner, repo, id, |t| {
                    t.cost_usd += cost;
                    t.updated_at = at;
                })
            }
            AgentEvent::Exited { .. } => {
                self.flush(&mut inner, id);
                self.thread(&inner, repo, id).ok()
            }
            _ => self.thread(&inner, repo, id).ok(),
        };
        if let Some(thread) = thread {
            self.emit(repo, thread.clone(), Some(entry));
            // Mode du fil qui couvre la demande : Gitsune répond aussitôt, après l'avoir
            // montrée (l'historique garde la demande et sa réponse automatique).
            if let Some((request_id, kind, options)) = ask {
                self.auto_answer(&mut inner, repo, &thread, &request_id, kind, &options);
            }
        }
    }
}

/// Travail laissé par l'agent dans le worktree d'un fil (actions de fin de tâche).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantWork {
    /// Worktree encore là.
    pub exists: bool,
    /// Fichiers modifiés, ajoutés ou supprimés, non commités (dossiers non suivis comptés une
    /// fois).
    pub changes: usize,
    /// Commits de la branche depuis son commit de départ.
    pub commits: usize,
}

/// Travail d'un worktree : statut (sans descendre dans les dossiers non suivis) et avance de
/// sa HEAD sur le commit de départ. Lecture seule, un appel par fin de tour.
pub fn work_of(worktree: &str, base: Option<&str>) -> Result<AssistantWork> {
    if !Path::new(worktree).exists() {
        return Ok(AssistantWork::default());
    }
    let repo = git2::Repository::open(worktree)?;
    let mut opts = git2::StatusOptions::new();
    opts.include_untracked(true)
        .include_ignored(false)
        .recurse_untracked_dirs(false)
        .exclude_submodules(true);
    let changes = repo.statuses(Some(&mut opts))?.len();
    let commits = match (repo.head().ok().and_then(|h| h.target()), base) {
        (Some(head), Some(base)) => git2::Oid::from_str(base)
            .ok()
            .and_then(|base| repo.graph_ahead_behind(head, base).ok())
            .map_or(0, |(ahead, _)| ahead),
        _ => 0,
    };
    Ok(AssistantWork {
        exists: true,
        changes,
        commits,
    })
}

fn fill_state(inner: &Inner, thread: &mut AssistantThread) {
    let live = inner.live.get(&thread.id);
    thread.live = live.is_some();
    thread.busy = live.is_some_and(|l| l.busy);
}

/// Worktree d'un fil : branche `assistant/<id>` depuis HEAD, dans le dossier des worktrees
/// du dépôt (`<parent>/<dépôt>.worktrees/assistant-<id>`, convention de Gitsune). Renvoie
/// son chemin, sa branche et le commit de départ.
fn create_worktree(repo: &str, short: &str) -> Result<(String, String, String)> {
    let opened = git2::Repository::open(repo)?;
    let main = if opened.is_worktree() {
        git2::Repository::open(opened.commondir())?
    } else {
        opened
    };
    let root = main.workdir().ok_or_else(|| err!(BareRepo))?.to_path_buf();
    let base = git2::Repository::open(repo)?
        .head()
        .and_then(|h| h.peel_to_commit())
        .map_err(|_| err!(UnbornHead))?
        .id()
        .to_string();
    let root = Path::new(root.to_string_lossy().trim_end_matches(['/', '\\'])).to_path_buf();
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "repo".to_string());
    let parent = root
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| root.clone());
    let path = parent
        .join(format!("{name}.worktrees"))
        .join(format!("assistant-{short}"));
    let branch = format!("assistant/{short}");
    let info = gitsune_core::worktree::add(
        repo,
        &gitsune_core::worktree::NewWorktree {
            path: path.to_string_lossy().into_owned(),
            branch: branch.clone(),
            base: Some(base.clone()),
        },
    )?;
    Ok((info.path, branch, base))
}

/// Retire le worktree d'un fil (même avec des modifications : l'utilisateur l'a demandé), et
/// sa branche si elle est restée sur son commit de départ (`base`), ou dans tous les cas sans
/// `base` (travail abandonné).
fn remove_worktree_of(
    repo: &str,
    path: &str,
    branch: Option<&str>,
    base: Option<&str>,
) -> Result<()> {
    let same = |a: &str, b: &str| {
        let norm = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_string();
        if cfg!(windows) {
            norm(a).eq_ignore_ascii_case(&norm(b))
        } else {
            norm(a) == norm(b)
        }
    };
    let worktrees = gitsune_core::worktree::list(repo)?;
    if let Some(wt) = worktrees.iter().find(|w| !w.main && same(&w.path, path)) {
        gitsune_core::worktree::remove(repo, &wt.name, true)?;
    }
    if let Some(branch) = branch {
        let opened = git2::Repository::open(repo)?;
        let main = if opened.is_worktree() {
            git2::Repository::open(opened.commondir())?
        } else {
            opened
        };
        if let Ok(mut local) = main.find_branch(branch, git2::BranchType::Local) {
            let unchanged = base.is_none_or(|base| {
                local
                    .get()
                    .target()
                    .is_some_and(|oid| oid.to_string() == base)
            });
            if unchanged && !local.is_head() {
                local.delete()?;
            }
        };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repo_keys_ignore_separators() {
        assert_eq!(repo_key("C:\\dev\\app"), repo_key("C:/dev/app/"));
        assert_ne!(repo_key("/dev/a"), repo_key("/dev/b"));
        assert_eq!(repo_key("/dev/a").len(), 20);
    }

    #[test]
    fn thread_ids_are_file_names() {
        assert!(check_id("0f3a9c-b2").is_ok());
        assert!(check_id("../x").is_err());
        assert!(check_id("").is_err());
    }

    #[test]
    fn titles_never_hold_secrets() {
        let title = title_of(&bestiaire_ai::redact(
            "Échec avec password=Sup3rS3cret! en recette",
        ));
        assert!(!title.contains("Sup3rS3cret"), "{title}");
    }

    #[test]
    fn titles_are_clipped() {
        assert_eq!(title_of("\n  Ajoute un test\nsuite"), "Ajoute un test");
        let long = "a".repeat(200);
        assert_eq!(title_of(&long).chars().count(), TITLE_MAX);
    }

    #[test]
    fn entries_match_the_kit_contract() {
        let entry = ThreadEntry::Answer {
            request_id: "r1".into(),
            option_id: "allow".into(),
            auto: false,
            at: 5,
        };
        let json = serde_json::to_value(&entry).unwrap();
        assert_eq!(json["kind"], "answer");
        assert_eq!(json["requestId"], "r1");
        // Réponse de l'utilisateur : pas de champ `auto` (historiques d'avant inchangés).
        assert!(json.get("auto").is_none());
        let auto: ThreadEntry = serde_json::from_str(
            r#"{"kind":"answer","requestId":"r2","optionId":"allow","auto":true,"at":6}"#,
        )
        .unwrap();
        assert!(matches!(auto, ThreadEntry::Answer { auto: true, .. }));
        let user: ThreadEntry =
            serde_json::from_str(r#"{"kind":"user","text":"x","at":1}"#).unwrap();
        assert!(
            matches!(user, ThreadEntry::User { skills, masked, .. } if skills.is_empty() && !masked)
        );
        let event = ThreadEntry::Event {
            event: AgentEvent::Message { text: "hi".into() },
            at: 2,
        };
        let json = serde_json::to_value(&event).unwrap();
        assert_eq!(json["event"]["type"], "message");
    }

    #[test]
    fn permission_modes_cover_tool_kinds() {
        use PermissionMode::*;
        assert!(!Ask.allows(Some(ToolKind::Read)));
        for kind in [
            ToolKind::Read,
            ToolKind::Search,
            ToolKind::Edit,
            ToolKind::Move,
        ] {
            assert!(Edits.allows(Some(kind)), "{kind:?}");
        }
        for kind in [
            ToolKind::Execute,
            ToolKind::Delete,
            ToolKind::Fetch,
            ToolKind::Other,
        ] {
            assert!(!Edits.allows(Some(kind)), "{kind:?}");
            assert!(All.allows(Some(kind)), "{kind:?}");
        }
        // Outil inconnu : seul « tout autoriser » le couvre.
        assert!(!Edits.allows(None));
        assert!(All.allows(None));
        // Fils d'avant ce réglage : « demander ».
        let thread: serde_json::Value = serde_json::json!({
            "id": "a", "agent": "claude", "title": "t", "createdAt": 1, "updatedAt": 1, "cwd": "/r"
        });
        let thread: AssistantThread = serde_json::from_value(thread).unwrap();
        assert_eq!(thread.permission_mode, Ask);
        assert_eq!(serde_json::to_value(Edits).unwrap(), "edits");
    }

    #[test]
    fn automatic_answers_allow_once_first() {
        let option = |id: &str, kind| PermissionOption {
            id: id.into(),
            kind,
            name: id.into(),
        };
        let options = [
            option("never", PermissionKind::RejectOnce),
            option("always", PermissionKind::AllowAlways),
            option("once", PermissionKind::AllowOnce),
        ];
        assert_eq!(allow_option(&options).unwrap().id, "once");
        assert_eq!(allow_option(&options[..2]).unwrap().id, "always");
        assert!(allow_option(&options[..1]).is_none());
    }

    /// Dépôt temporaire avec un commit.
    fn repo_with_commit(dir: &Path) -> String {
        let repo = git2::Repository::init(dir).unwrap();
        std::fs::write(dir.join("a.txt"), "a").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("a.txt")).unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::now("Test", "test@example.com").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "init", &tree, &[])
            .unwrap();
        dir.to_string_lossy().into_owned()
    }

    #[test]
    fn worktree_of_a_thread_and_its_branch() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("app");
        std::fs::create_dir(&root).unwrap();
        let repo = repo_with_commit(&root);

        let (path, branch, base) = create_worktree(&repo, "abcd1234").unwrap();
        assert_eq!(branch, "assistant/abcd1234");
        assert!(Path::new(&path).join("a.txt").exists());
        assert!(path
            .replace('\\', "/")
            .ends_with("app.worktrees/assistant-abcd1234"));

        // Branche restée sur son commit de départ : retirée avec le worktree.
        remove_worktree_of(&repo, &path, Some(&branch), Some(&base)).unwrap();
        assert!(!Path::new(&path).exists());
        let opened = git2::Repository::open(&repo).unwrap();
        assert!(opened
            .find_branch(&branch, git2::BranchType::Local)
            .is_err());

        // Branche avec un commit de l'agent : gardée.
        let (path, branch, base) = create_worktree(&repo, "ef567890").unwrap();
        let wt = git2::Repository::open(&path).unwrap();
        std::fs::write(Path::new(&path).join("b.txt"), "b").unwrap();
        let mut index = wt.index().unwrap();
        index.add_path(Path::new("b.txt")).unwrap();
        index.write().unwrap();
        let tree = wt.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::now("Agent", "agent@example.com").unwrap();
        let parent = wt.head().unwrap().peel_to_commit().unwrap();
        wt.commit(Some("HEAD"), &sig, &sig, "agent", &tree, &[&parent])
            .unwrap();
        assert_eq!(
            work_of(&path, Some(&base)).unwrap(),
            AssistantWork {
                exists: true,
                changes: 0,
                commits: 1
            }
        );
        std::fs::write(Path::new(&path).join("c.txt"), "c").unwrap();
        assert_eq!(work_of(&path, Some(&base)).unwrap().changes, 1);
        remove_worktree_of(&repo, &path, Some(&branch), Some(&base)).unwrap();
        assert!(opened.find_branch(&branch, git2::BranchType::Local).is_ok());
        assert!(!work_of(&path, Some(&base)).unwrap().exists);

        // Travail abandonné : branche supprimée malgré son commit.
        let (path, branch, _) = create_worktree(&repo, "99887766").unwrap();
        std::fs::write(Path::new(&path).join("d.txt"), "d").unwrap();
        remove_worktree_of(&repo, &path, Some(&branch), None).unwrap();
        assert!(opened
            .find_branch(&branch, git2::BranchType::Local)
            .is_err());
    }
}
