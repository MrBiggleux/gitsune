//! Commandes Tauri : une par méthode de `src/lib/backend/index.ts` (même nom en
//! snake_case). Le travail Git tourne hors du fil principal (`spawn_blocking`) pour ne
//! jamais figer l'interface.

use std::path::Path;
use std::sync::Arc;

use gitsune_core::ai;
use gitsune_core::attributes;
use gitsune_core::blame::{FileBlame, FileHistoryPage, LineChange};
use gitsune_core::external::{ExternalGit, ExternalGitInfo};
use gitsune_core::gitignore;
use gitsune_core::hooks;
use gitsune_core::ownership;
use gitsune_core::repo_sources;
use gitsune_core::sources::{
    self, NewSource, SkillTarget, SourceOptions, SourcesCheck, SourcesInfo,
};
use gitsune_core::types::*;
use gitsune_core::worktree::{self, NewWorktree, WorktreeInfo};
use gitsune_core::{
    conflicts, diff, err, flow, index, lfs, ops, remote, repo, ssh, stash, stats, Error,
    GitRuntime, Progress,
};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::accounts::{Account, AccountAuth, AccountCheck, AccountInput, AccountStore};
use crate::credentials::AppCredentials;
use crate::providers::{
    self, Issue, IssueComment, IssueDetail, IssueList, IssueMeta, IssueQuery, IssueTitle,
    IssueUpdate, NewIssue, ProjectBoard, ProjectItemMove, ProjectList, ProjectSummary,
    PullRequestList, RemoteRepo,
};
use crate::watch::Watchers;

pub const PROGRESS: &str = "gitsune://progress";

pub struct AppState {
    pub accounts: Arc<AccountStore>,
    pub global_hooks: crate::global_hooks::GlobalHooksStore,
    pub sources: Arc<sources::SourcesStore>,
    pub runtime: GitRuntime,
    pub http: reqwest::Client,
    /// Registre des dépôts (`<config>/repositories.json`).
    pub registry: std::path::PathBuf,
    /// Réglages du serveur MCP (`<config>/mcp.json`).
    pub mcp_settings: std::path::PathBuf,
    pub watchers: Watchers,
    /// Fichiers des règles des espaces de travail (`<config>/workspaces`).
    pub rules_dir: std::path::PathBuf,
    /// Fichier des règles communes (`<config>/common.gitconfig`).
    pub common_rules: std::path::PathBuf,
    /// Service IA du kit : fournisseurs, clés au trousseau, demandes en cours (annulables).
    pub ai: Arc<bestiaire_ai::Ai>,
    /// Programmes approuvés (terminal, outil de fusion), `<config>/programs.json`.
    pub programs: Arc<crate::programs::ProgramsStore>,
    /// Pont des outils MCP d'écriture (`None` : écoute impossible).
    pub mcp_bridge: Option<Arc<crate::mcp_bridge::Bridge>>,
    /// Assistant : agents de code locaux, fils par dépôt (`<données>/assistant`).
    pub assistant: crate::assistant::Assistant,
}

/// Fichiers des niveaux de règles : configuration globale de Git (cherchée à chaque appel :
/// elle peut être créée entre-temps ; Gitsune n'y ajoute que ses `include` / `includeIf`),
/// fichier des règles communes et dossier des espaces de travail.
fn rule_files(state: &AppState) -> gitsune_core::rules::RuleFiles {
    gitsune_core::rules::RuleFiles {
        global: gitsune_core::identity::global_config_file(),
        common: state.common_rules.clone(),
        workspaces_dir: state.rules_dir.clone(),
    }
}

/// Erreurs structurées `{ code, subject?, detail? }`, traduites par l'interface.
type CmdResult<T> = Result<T, Error>;

/// Exécute du travail Git bloquant sur un fil dédié.
async fn blocking<T, F>(work: F) -> CmdResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> gitsune_core::Result<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| {
            log::error!("tâche de fond interrompue : {e}");
            err!(Task).detail(e)
        })?
}

/// Contexte des hooks pour une opération (`verify` faux : comme `--no-verify`).
fn hook_context(state: &AppState, verify: bool) -> hooks::HookContext {
    hooks::HookContext {
        runtime: state.runtime.clone(),
        verify,
        global: state.global_hooks.get(),
    }
}

/// Opération qui modifie des références : hooks du dépôt, encadrés par le hook
/// `reference-transaction` (qui peut refuser et faire revenir les références).
async fn with_ref_hooks<T, F>(state: &AppState, verify: bool, path: String, work: F) -> CmdResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CmdResult<T> + Send + 'static,
{
    let context = hook_context(state, verify);
    blocking(move || hooks::with_hooks(context, || hooks::ref_transaction(&path, work))).await
}

/// Opération lancée avec les hooks du dépôt (post-checkout, post-merge, pre-rebase…).
async fn with_hooks<T, F>(state: &AppState, verify: bool, work: F) -> CmdResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CmdResult<T> + Send + 'static,
{
    let context = hook_context(state, verify);
    blocking(move || hooks::with_hooks(context, work)).await
}

/// Rapporteur de progression vers l'interface pour l'opération `op_id`.
fn reporter(app: AppHandle, op_id: String) -> impl Fn(Progress) + Sync + Send + 'static {
    move |p: Progress| {
        let _ = app.emit(
            PROGRESS,
            ProgressEvent {
                op_id: op_id.clone(),
                phase: p.phase,
                current: p.current,
                total: p.total,
                bytes: p.bytes,
            },
        );
    }
}

fn credentials(state: &AppState, account_id: Option<String>) -> AppCredentials {
    AppCredentials::new(state.accounts.clone(), account_id)
}

/// Git externe pour un transfert, si l'opération le demande et qu'un Git est disponible
/// (sinon le moteur embarqué, avec une trace au journal). Gitsune lui-même sert de programme
/// de saisie des identifiants.
fn external_git(state: &AppState, engine: GitEngine) -> Option<ExternalGit> {
    if engine != GitEngine::External {
        return None;
    }
    let askpass = std::env::current_exe().ok()?;
    let git = ExternalGit::new(&state.runtime, askpass);
    if git.is_none() {
        log::warn!("Git externe demandé mais introuvable : moteur embarqué utilisé");
    }
    git
}

/// Git externe disponible (réglages).
#[tauri::command]
pub async fn external_git_info(state: State<'_, AppState>) -> CmdResult<ExternalGitInfo> {
    let runtime = state.runtime.clone();
    blocking(move || Ok(ExternalGit::info(&runtime))).await
}

/// Identifiants d'une opération sur les remotes d'un dépôt : chaque remote avec le compte
/// choisi pour lui (un fetch de tous les remotes ne prête pas le compte de l'un à l'autre).
fn repo_credentials(
    state: &AppState,
    path: &str,
    account_id: Option<String>,
    chosen: &std::collections::BTreeMap<String, String>,
) -> AppCredentials {
    let creds = credentials(state, account_id);
    if chosen.is_empty() {
        return creds;
    }
    let remotes = remote::remote_urls(path).unwrap_or_default();
    creds.with_remotes(&remotes, chosen)
}

/* ── Système ──────────────────────────────────────────────────────────────── */

/// Entrée du journal de l'application envoyée par l'interface (erreurs des commandes,
/// erreurs non rattrapées, résumés des opérations Git), nettoyée et limitée en débit.
#[tauri::command]
pub fn log_frontend(
    limiter: State<'_, crate::applog::FrontLimiter>,
    level: crate::applog::FrontLevel,
    message: String,
) {
    crate::applog::log_front(&limiter, level, &message);
}

/// Dossier des journaux de l'application.
#[tauri::command]
pub fn log_dir(app: AppHandle) -> Option<String> {
    crate::applog::log_dir(&app).map(|d| d.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn default_clone_dir() -> String {
    stats::default_clone_dir()
}

/* ── Dépôt ────────────────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn open_repo(path: String, counts: Option<bool>) -> CmdResult<RepoInfo> {
    blocking(move || repo::info_with(&path, counts.unwrap_or(true))).await
}

#[tauri::command]
pub async fn init_repo(path: String) -> CmdResult<RepoInfo> {
    blocking(move || {
        let info = repo::init(&path)?;
        // Gitsune lancé en administrateur (ou avec sudo) : le dépôt est rendu à l'utilisateur.
        ownership::after_create(&path);
        Ok(info)
    })
    .await
}

/// Ajoute le dépôt aux dossiers de confiance de Git (`safe.directory`, configuration
/// globale) : il appartient à un autre utilisateur (créé en administrateur, par exemple).
#[tauri::command]
pub async fn trust_repository(path: String) -> CmdResult<()> {
    blocking(move || ownership::trust(&path)).await
}

#[tauri::command]
pub async fn refs(path: String) -> CmdResult<Vec<RefInfo>> {
    blocking(move || repo::refs(&path)).await
}

#[tauri::command]
pub async fn log(path: String, options: LogOptions) -> CmdResult<CommitPage> {
    blocking(move || repo::log(&path, &options)).await
}

#[tauri::command]
pub async fn commit_detail(
    path: String,
    id: String,
    line_stats: Option<bool>,
) -> CmdResult<CommitDetail> {
    blocking(move || diff::commit_detail(&path, &id, line_stats.unwrap_or(true))).await
}

#[tauri::command]
pub async fn diff(path: String, target: DiffTarget, options: DiffOptions) -> CmdResult<FileDiff> {
    blocking(move || diff::diff(&path, &target, &options)).await
}

#[tauri::command]
pub async fn status(path: String, line_stats: Option<bool>) -> CmdResult<WorkingStatus> {
    blocking(move || diff::status(&path, line_stats.unwrap_or(true))).await
}

/// Asynchrone : la surveillance récursive d'un gros dépôt peut prendre un moment.
#[tauri::command]
pub async fn watch(app: AppHandle, path: String) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>().watchers.watch(&app, &path)
    })
    .await
    .map_err(|e| err!(Task).detail(e))?
}

/// Asynchrone : jamais sur le fil principal (il attendrait une surveillance en cours).
#[tauri::command]
pub async fn unwatch(app: AppHandle, path: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        app.state::<AppState>().watchers.unwatch(&path)
    })
    .await;
}

/* ── Index et commits ─────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn stage(state: State<'_, AppState>, path: String, files: Vec<String>) -> CmdResult<()> {
    let runtime = state.runtime.clone();
    with_ref_hooks(&state, true, path.clone(), move || {
        index::stage_with(&path, &files, &runtime)?;
        hooks::after_index_change(&path, false);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn unstage(
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        index::unstage(&path, &files)?;
        hooks::after_index_change(&path, false);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn discard(
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        index::discard(&path, &files)?;
        hooks::after_index_change(&path, true);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn stage_hunk(
    state: State<'_, AppState>,
    path: String,
    file: String,
    hunk: usize,
    staged: bool,
    options: DiffOptions,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        index::stage_hunk(&path, &file, hunk, staged, &options)?;
        hooks::after_index_change(&path, false);
        Ok(())
    })
    .await
}

/// Indexe ou désindexe seulement des lignes choisies d'un fichier.
#[tauri::command]
pub async fn stage_lines(
    state: State<'_, AppState>,
    path: String,
    file: String,
    staged: bool,
    lines: Vec<LineRef>,
    options: DiffOptions,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        index::stage_lines(&path, &file, staged, &lines, &options)?;
        hooks::after_index_change(&path, false);
        Ok(())
    })
    .await
}

/// Abandonne seulement des lignes choisies des modifications non indexées.
#[tauri::command]
pub async fn discard_lines(
    state: State<'_, AppState>,
    path: String,
    file: String,
    lines: Vec<LineRef>,
    options: DiffOptions,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        index::discard_lines(&path, &file, &lines, &options)?;
        hooks::after_index_change(&path, true);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn discard_hunk(
    state: State<'_, AppState>,
    path: String,
    file: String,
    hunk: usize,
    options: DiffOptions,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        index::discard_hunk(&path, &file, hunk, &options)?;
        hooks::after_index_change(&path, true);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn commit(
    state: State<'_, AppState>,
    path: String,
    message: String,
    amend: bool,
    no_verify: Option<bool>,
) -> CmdResult<String> {
    // Les hooks de commit (pre-commit, commit-msg, post-commit) passent par Gitsune.
    let runtime = state.runtime.clone();
    let verify = !no_verify.unwrap_or(false);
    with_ref_hooks(&state, verify, path.clone(), move || {
        hooks::commit_with_hooks(&path, &message, amend, verify, &runtime)
    })
    .await
}

/* ── Hooks ────────────────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn hooks_info(state: State<'_, AppState>, path: String) -> CmdResult<HooksInfo> {
    let global = state.global_hooks.get();
    blocking(move || hooks::hooks_info(&path, &global)).await
}

// `async` : commande lancée hors du fil principal (lecture de dossiers), l'interface ne
// se fige pas sur un disque lent ou un partage réseau.
#[tauri::command(async)]
pub fn global_hooks_info(state: State<'_, AppState>) -> CmdResult<GlobalHooksInfo> {
    Ok(hooks::global_hooks_info(&state.global_hooks.get()))
}

/// Dossier des hooks globaux (`None` : aucun hook global).
#[tauri::command(async)]
pub fn set_global_hooks_dir(
    state: State<'_, AppState>,
    dir: Option<String>,
) -> CmdResult<GlobalHooksInfo> {
    let dir = dir.map(|d| d.trim().to_string()).filter(|d| !d.is_empty());
    if let Some(d) = &dir {
        if !std::path::Path::new(d).is_dir() {
            return Err(err!(PathNotFound, d));
        }
    }
    let global = state.global_hooks.update(|g| {
        g.dir = dir;
        g.source = None;
    })?;
    Ok(hooks::global_hooks_info(&global))
}

/// Crée (si besoin) le dossier proposé par défaut et en fait le dossier global.
#[tauri::command(async)]
pub fn default_global_hooks_dir(state: State<'_, AppState>) -> CmdResult<GlobalHooksInfo> {
    let dir = state.global_hooks.default_dir();
    std::fs::create_dir_all(&dir)?;
    let path = dir.to_string_lossy().into_owned();
    let global = state.global_hooks.update(|g| {
        g.dir = Some(path);
        g.source = None;
    })?;
    Ok(hooks::global_hooks_info(&global))
}

#[tauri::command(async)]
pub fn set_global_hook_enabled(
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
) -> CmdResult<GlobalHooksInfo> {
    let global = state.global_hooks.update(|g| {
        g.disabled.retain(|n| n != &name);
        if !enabled {
            g.disabled.push(name);
        }
    })?;
    Ok(hooks::global_hooks_info(&global))
}

/// Contenu d'un hook du dossier global, pour l'éditeur.
#[tauri::command]
pub async fn read_global_hook(state: State<'_, AppState>, name: String) -> CmdResult<String> {
    let global = state.global_hooks.get();
    blocking(move || hooks::read_global_hook(&global, &name)).await
}

/// Hooks globaux modifiables : pas ceux d'une source partagée (sa mise à jour les écraserait).
fn editable_global_hooks(state: &AppState) -> CmdResult<GlobalHooks> {
    let global = state.global_hooks.get();
    match &global.source {
        Some(source) => Err(err!(SourceHooks, source)),
        None => Ok(global),
    }
}

/// Écrit (ou crée) un hook du dossier global, rendu exécutable.
#[tauri::command]
pub async fn write_global_hook(
    state: State<'_, AppState>,
    name: String,
    content: String,
) -> CmdResult<GlobalHooksInfo> {
    let global = editable_global_hooks(&state)?;
    blocking(move || {
        hooks::write_global_hook(&global, &name, &content)?;
        Ok(hooks::global_hooks_info(&global))
    })
    .await
}

#[tauri::command]
pub async fn delete_global_hook(
    state: State<'_, AppState>,
    name: String,
) -> CmdResult<GlobalHooksInfo> {
    let global = editable_global_hooks(&state)?;
    blocking(move || {
        hooks::delete_global_hook(&global, &name)?;
        Ok(hooks::global_hooks_info(&global))
    })
    .await
}

#[tauri::command]
pub async fn set_use_global_hooks(path: String, enabled: bool) -> CmdResult<()> {
    blocking(move || hooks::set_use_global_hooks(&path, enabled)).await
}

#[tauri::command]
pub async fn link_hooks(path: String, folder: String) -> CmdResult<()> {
    blocking(move || hooks::link_hooks(&path, &folder)).await
}

#[tauri::command]
pub async fn copy_hooks(path: String, folder: String, overwrite: bool) -> CmdResult<Vec<String>> {
    blocking(move || hooks::copy_hooks(&path, &folder, overwrite)).await
}

#[tauri::command]
pub async fn unset_hooks_path(path: String) -> CmdResult<()> {
    blocking(move || hooks::unset_hooks_path(&path)).await
}

#[tauri::command]
pub async fn set_hook_enabled(path: String, name: String, enabled: bool) -> CmdResult<()> {
    blocking(move || hooks::set_hook_enabled(&path, &name, enabled)).await
}

#[tauri::command]
pub async fn remove_hook(path: String, name: String) -> CmdResult<()> {
    blocking(move || hooks::remove_hook(&path, &name)).await
}

#[tauri::command]
pub async fn head_message(path: String) -> CmdResult<String> {
    blocking(move || index::head_message(&path)).await
}

/* ── Branches et historique ───────────────────────────────────────────────── */

#[tauri::command]
pub async fn checkout(
    state: State<'_, AppState>,
    path: String,
    reference: String,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::checkout(&path, &reference)
    })
    .await
}

#[tauri::command]
pub async fn checkout_commit(
    state: State<'_, AppState>,
    path: String,
    id: String,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::checkout_commit(&path, &id)
    })
    .await
}

#[tauri::command]
pub async fn create_branch(
    state: State<'_, AppState>,
    path: String,
    name: String,
    from: String,
    checkout: bool,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::create_branch(&path, &name, &from, checkout)
    })
    .await
}

#[tauri::command]
pub async fn delete_branch(
    state: State<'_, AppState>,
    path: String,
    name: String,
    force: bool,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::delete_branch(&path, &name, force)
    })
    .await
}

#[tauri::command]
pub async fn rename_branch(
    state: State<'_, AppState>,
    path: String,
    from: String,
    to: String,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::rename_branch(&path, &from, &to)
    })
    .await
}

#[tauri::command]
pub async fn set_upstream(path: String, branch: String, upstream: Option<String>) -> CmdResult<()> {
    blocking(move || ops::set_upstream(&path, &branch, upstream.as_deref())).await
}

/// Branches déjà fusionnées dans `into` : classique, par squash ou par rebase.
#[tauri::command]
pub async fn merge_states(
    path: String,
    branches: Vec<String>,
    into: String,
) -> CmdResult<Vec<gitsune_core::merged::BranchMergeState>> {
    blocking(move || gitsune_core::merged::merge_states(&path, &branches, &into)).await
}

#[tauri::command]
pub async fn merge(
    state: State<'_, AppState>,
    path: String,
    reference: String,
    options: MergeOptions,
) -> CmdResult<MergeOutcome> {
    let verify = !options.no_verify;
    with_ref_hooks(&state, verify, path.clone(), move || {
        ops::merge(&path, &reference, &options)
    })
    .await
}

#[tauri::command]
pub async fn rebase(
    state: State<'_, AppState>,
    path: String,
    onto: String,
    no_verify: Option<bool>,
) -> CmdResult<RebaseOutcome> {
    let verify = !no_verify.unwrap_or(false);
    with_ref_hooks(&state, verify, path.clone(), move || {
        ops::rebase(&path, &onto)
    })
    .await
}

/// Rebase interactif : commits réécrivables, à partir de `from` (compris) jusqu'à HEAD ;
/// sans `from`, ceux qui ne sont pas encore poussés, sinon les derniers.
#[tauri::command]
pub async fn interactive_rebase_todo(
    path: String,
    from: Option<String>,
) -> CmdResult<gitsune_core::interactive::RebaseTodo> {
    blocking(move || gitsune_core::interactive::todo(&path, from.as_deref())).await
}

/// Rebase interactif : réécrit les commits de `base` (exclu) à `head` selon `steps`, en
/// mémoire puis d'un coup (rien n'est touché en cas de conflit). `noVerify` : le hook
/// `pre-rebase` (et `commit-msg` des messages changés) est sauté.
#[tauri::command]
pub async fn interactive_rebase(
    state: State<'_, AppState>,
    path: String,
    base: Option<String>,
    head: String,
    steps: Vec<gitsune_core::interactive::TodoStep>,
    no_verify: Option<bool>,
) -> CmdResult<gitsune_core::interactive::InteractiveResult> {
    let verify = !no_verify.unwrap_or(false);
    with_ref_hooks(&state, verify, path.clone(), move || {
        gitsune_core::interactive::run(&path, base.as_deref(), &head, &steps)
    })
    .await
}

#[tauri::command]
pub async fn cherry_pick(
    state: State<'_, AppState>,
    path: String,
    id: String,
) -> CmdResult<MergeOutcome> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::cherry_pick(&path, &id)
    })
    .await
}

#[tauri::command]
pub async fn revert(
    state: State<'_, AppState>,
    path: String,
    id: String,
) -> CmdResult<MergeOutcome> {
    with_ref_hooks(&state, true, path.clone(), move || ops::revert(&path, &id)).await
}

#[tauri::command]
pub async fn reset(
    state: State<'_, AppState>,
    path: String,
    id: String,
    mode: ResetMode,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::reset(&path, &id, mode)
    })
    .await
}

#[tauri::command]
pub async fn create_tag(
    state: State<'_, AppState>,
    path: String,
    name: String,
    target: String,
    message: Option<String>,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::create_tag(&path, &name, &target, message.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn delete_tag(state: State<'_, AppState>, path: String, name: String) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::delete_tag(&path, &name)
    })
    .await
}

/* ── Opération en cours ───────────────────────────────────────────────────── */

#[tauri::command]
pub async fn continue_operation(
    state: State<'_, AppState>,
    path: String,
    message: Option<String>,
    no_verify: Option<bool>,
) -> CmdResult<RebaseOutcome> {
    let verify = !no_verify.unwrap_or(false);
    with_ref_hooks(&state, verify, path.clone(), move || {
        ops::continue_operation(&path, message.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn abort_operation(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::abort_operation(&path)
    })
    .await
}

#[tauri::command]
pub async fn skip_rebase_step(
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<RebaseOutcome> {
    with_ref_hooks(&state, true, path.clone(), move || {
        ops::skip_rebase_step(&path)
    })
    .await
}

#[tauri::command]
pub async fn conflicts(path: String) -> CmdResult<Vec<ConflictFile>> {
    blocking(move || conflicts::conflicts(&path)).await
}

#[tauri::command]
pub async fn resolve_conflict(path: String, file: String, content: String) -> CmdResult<()> {
    blocking(move || conflicts::resolve_conflict(&path, &file, &content)).await
}

#[tauri::command]
pub async fn resolve_with(path: String, file: String, side: String) -> CmdResult<()> {
    blocking(move || conflicts::resolve_with(&path, &file, &side)).await
}

/// Outils de fusion externes connus, avec ceux trouvés sur ce poste.
#[tauri::command]
pub async fn merge_tools() -> CmdResult<Vec<gitsune_core::merge_tool::MergeToolInfo>> {
    blocking(|| Ok(gitsune_core::merge_tool::merge_tools())).await
}

/// Ouvre un fichier en conflit dans l'outil de fusion externe et attend sa fermeture.
#[tauri::command]
pub async fn run_merge_tool(
    state: State<'_, AppState>,
    path: String,
    file: String,
) -> CmdResult<gitsune_core::merge_tool::MergeToolResult> {
    // Outil approuvé côté moteur (confirmation native), jamais fourni par l'interface.
    let tool = state
        .programs
        .get()
        .merge_tool
        .ok_or_else(|| err!(MergeToolNotSet))?;
    log::info!("outil de fusion : {} ({file})", tool.path);
    blocking(move || gitsune_core::merge_tool::run_merge_tool(&path, &file, &tool)).await
}

/* ── Remises ──────────────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn stashes(path: String) -> CmdResult<Vec<StashInfo>> {
    blocking(move || stash::stashes(&path)).await
}

/// Met les modifications en cours dans un stash (`keep` : elles restent aussi dans la copie
/// de travail) ; rend ce qu'il contient et ce qui est resté.
#[tauri::command]
pub async fn stash_save(
    state: State<'_, AppState>,
    path: String,
    message: String,
    include_untracked: bool,
    keep: bool,
) -> CmdResult<StashOutcome> {
    with_ref_hooks(&state, true, path.clone(), move || {
        stash::stash_save(&path, &message, include_untracked, keep)
    })
    .await
}

#[tauri::command]
pub async fn stash_apply(
    state: State<'_, AppState>,
    path: String,
    index: usize,
    pop: bool,
) -> CmdResult<MergeOutcome> {
    with_ref_hooks(&state, true, path.clone(), move || {
        stash::stash_apply(&path, index, pop)
    })
    .await
}

/// Références qui désignent un objet absent de la copie (dépôt abîmé, fetch interrompu).
#[tauri::command]
pub async fn broken_refs(path: String) -> CmdResult<Vec<gitsune_core::repair::BrokenRef>> {
    blocking(move || gitsune_core::repair::broken_refs(&path)).await
}

/// Retire des références cassées (jamais la branche courante) ; renvoie celles retirées.
#[tauri::command]
pub async fn remove_broken_refs(path: String, names: Vec<String>) -> CmdResult<Vec<String>> {
    blocking(move || gitsune_core::repair::remove_broken_refs(&path, &names)).await
}

#[tauri::command]
pub async fn stash_drop(state: State<'_, AppState>, path: String, index: usize) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        stash::stash_drop(&path, index)
    })
    .await
}

/* ── Remotes et réseau ────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn add_remote(path: String, name: String, url: String) -> CmdResult<()> {
    blocking(move || remote::add_remote(&path, &name, &url)).await
}

#[tauri::command]
pub async fn remove_remote(
    state: State<'_, AppState>,
    path: String,
    name: String,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        remote::remove_remote(&path, &name)
    })
    .await
}

#[tauri::command]
pub async fn update_remote(
    state: State<'_, AppState>,
    path: String,
    name: String,
    new_name: String,
    url: String,
    push_url: Option<String>,
) -> CmdResult<()> {
    with_ref_hooks(&state, true, path.clone(), move || {
        remote::update_remote(&path, &name, &new_name, &url, push_url.as_deref())
    })
    .await
}

/// Choisit le remote principal du dépôt (`None` : `origin`, sinon le premier hébergé).
#[tauri::command]
pub async fn set_primary_remote(path: String, name: Option<String>) -> CmdResult<()> {
    blocking(move || remote::set_primary_remote(&path, name.as_deref())).await
}

/* ── Assistants IA (instructions, skills, prompts) ─────────────────────────── */

#[tauri::command]
pub async fn ai_files(path: String) -> CmdResult<AiFiles> {
    blocking(move || ai::ai_files(&path)).await
}

/// Fichier texte du dépôt (chemin relatif, limité à la copie de travail).
#[tauri::command]
pub async fn read_repo_file(path: String, rel: String) -> CmdResult<String> {
    blocking(move || ai::read_repo_file(&path, &rel)).await
}

/// Comparaison de deux révisions (branches, tags, commits, stashs).
#[tauri::command]
pub async fn compare(
    path: String,
    from: String,
    to: String,
    mode: gitsune_core::types::CompareMode,
) -> CmdResult<gitsune_core::types::Comparison> {
    blocking(move || gitsune_core::compare::compare(&path, &from, &to, mode)).await
}

/// Patch des fichiers choisis d'une comparaison, enregistré là où l'utilisateur le choisit
/// (`None` : annulé).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn save_compare_patch(
    app: AppHandle,
    path: String,
    from: String,
    to: String,
    mode: gitsune_core::types::CompareMode,
    files: Vec<String>,
    file_name: String,
    title: String,
) -> CmdResult<Option<String>> {
    blocking(move || {
        let patch = gitsune_core::compare::compare_patch(&path, &from, &to, mode, &files)?;
        crate::programs::save_text_file(&app, &patch, &file_name, &title, "Patch", "patch")
    })
    .await
}

/// Patch des fichiers choisis d'une comparaison (copie dans le presse-papiers).
#[tauri::command]
pub async fn compare_patch(
    path: String,
    from: String,
    to: String,
    mode: gitsune_core::types::CompareMode,
    files: Vec<String>,
) -> CmdResult<String> {
    blocking(move || gitsune_core::compare::compare_patch(&path, &from, &to, mode, &files)).await
}

/// Fichiers remis dans l'état de `rev` (index et copie de travail).
#[tauri::command]
pub async fn checkout_files(path: String, rev: String, files: Vec<String>) -> CmdResult<()> {
    blocking(move || gitsune_core::compare::checkout_files(&path, &rev, &files)).await
}

/// Fichiers suivis du dépôt d'une extension donnée (icône SVG du dépôt).
#[tauri::command]
pub async fn tracked_files_with(path: String, suffix: String) -> CmdResult<Vec<String>> {
    blocking(move || ai::tracked_files_with(&path, &suffix, 500)).await
}

#[tauri::command]
pub async fn write_repo_file(path: String, rel: String, content: String) -> CmdResult<()> {
    blocking(move || ai::write_repo_file(&path, &rel, &content)).await
}

#[tauri::command]
pub async fn delete_repo_file(path: String, rel: String) -> CmdResult<()> {
    blocking(move || ai::delete_repo_file(&path, &rel)).await
}

/* ── Fichiers d'exclusion (.gitignore) ────────────────────────────────────── */

#[tauri::command]
pub async fn read_ignore(path: String, target: IgnoreTarget) -> CmdResult<String> {
    blocking(move || gitignore::read_ignore(&path, target)).await
}

#[tauri::command]
pub async fn write_ignore(path: String, target: IgnoreTarget, content: String) -> CmdResult<()> {
    blocking(move || gitignore::write_ignore(&path, target, &content)).await
}

#[tauri::command]
pub async fn append_ignore(
    path: String,
    target: IgnoreTarget,
    rules: Vec<String>,
) -> CmdResult<usize> {
    blocking(move || gitignore::append_ignore(&path, target, &rules)).await
}

#[tauri::command]
pub async fn ignore_preview(path: String, rules: String) -> CmdResult<IgnorePreview> {
    blocking(move || gitignore::ignore_preview(&path, &rules)).await
}

/* ── Attributs (.gitattributes) ───────────────────────────────────────────── */

#[tauri::command]
pub async fn read_attributes(path: String, target: AttributesTarget) -> CmdResult<String> {
    blocking(move || attributes::read_attributes(&path, target)).await
}

#[tauri::command]
pub async fn write_attributes(
    path: String,
    target: AttributesTarget,
    content: String,
) -> CmdResult<()> {
    blocking(move || attributes::write_attributes(&path, target, &content)).await
}

#[tauri::command]
pub async fn attributes_preview(
    path: String,
    content: String,
    probe: Option<String>,
) -> CmdResult<AttributesPreview> {
    blocking(move || attributes::attributes_preview(&path, &content, probe.as_deref())).await
}

#[tauri::command]
pub async fn renormalize(state: State<'_, AppState>, path: String) -> CmdResult<usize> {
    let runtime = state.runtime.clone();
    blocking(move || attributes::renormalize(&path, &runtime)).await
}

#[tauri::command]
pub async fn untrack(path: String, files: Vec<String>) -> CmdResult<()> {
    blocking(move || gitignore::untrack(&path, &files)).await
}

/// Vérifie l'accès à un remote (URL et compte du dialogue d'édition), sans rien récupérer.
#[tauri::command]
pub async fn verify_remote(
    state: State<'_, AppState>,
    path: String,
    url: String,
    account_id: Option<String>,
) -> CmdResult<gitsune_core::types::RemoteCheck> {
    let creds = credentials(&state, account_id);
    blocking(move || remote::verify_remote(&path, &url, &creds, &|_| {})).await
}

#[tauri::command]
pub async fn fetch(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    options: FetchOptions,
    op_id: String,
) -> CmdResult<()> {
    let creds = repo_credentials(
        &state,
        &path,
        options.account_id.clone(),
        &options.remote_accounts,
    );
    let report = reporter(app, op_id);
    let external = external_git(&state, options.engine);
    with_ref_hooks(&state, true, path.clone(), move || {
        remote::fetch_with(&path, &options, &creds, &report, external.as_ref())
    })
    .await
}

#[tauri::command]
pub async fn pull(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    options: PullOptions,
    op_id: String,
) -> CmdResult<MergeOutcome> {
    let creds = repo_credentials(
        &state,
        &path,
        options.account_id.clone(),
        &options.remote_accounts,
    );
    let report = reporter(app, op_id);
    let verify = !options.no_verify;
    let external = external_git(&state, options.engine);
    with_ref_hooks(&state, verify, path.clone(), move || {
        remote::pull_with(&path, &options, &creds, &report, external.as_ref())
    })
    .await
}

#[tauri::command]
pub async fn push(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    options: PushOptions,
    op_id: String,
) -> CmdResult<()> {
    let creds = repo_credentials(
        &state,
        &path,
        options.account_id.clone(),
        &options.remote_accounts,
    );
    let report = reporter(app, op_id);
    let runtime = state.runtime.clone();
    let verify = !options.no_verify;
    with_ref_hooks(&state, verify, path.clone(), move || {
        // Hook pre-push d'abord (sauf --no-verify) : un refus arrête le push.
        if !options.no_verify {
            hooks::run_pre_push(&path, &options, &runtime)?;
        }
        remote::push(&path, &options, &creds, &report)
    })
    .await
}

#[tauri::command]
pub async fn delete_remote_branch(
    state: State<'_, AppState>,
    path: String,
    remote: String,
    branch: String,
    account_id: Option<String>,
) -> CmdResult<()> {
    let creds = credentials(&state, account_id);
    with_ref_hooks(&state, true, path.clone(), move || {
        remote::delete_remote_branch(&path, &remote, &branch, &creds, &|_: Progress| {})
    })
    .await
}

/// Supprime un tag sur le serveur ; `false` s'il n'y était pas.
#[tauri::command]
pub async fn delete_remote_tag(
    state: State<'_, AppState>,
    path: String,
    remote: String,
    tag: String,
    account_id: Option<String>,
) -> CmdResult<bool> {
    let creds = credentials(&state, account_id);
    blocking(move || remote::delete_remote_tag(&path, &remote, &tag, &creds, &|_: Progress| {}))
        .await
}

#[tauri::command]
pub async fn clone(
    app: AppHandle,
    state: State<'_, AppState>,
    options: CloneOptions,
    op_id: String,
) -> CmdResult<String> {
    let creds = credentials(&state, options.account_id.clone());
    let report = reporter(app, op_id);
    let external = external_git(&state, options.engine);
    with_hooks(&state, true, move || {
        let path = match &external {
            Some(git) => git.clone(&options, &creds, &report)?,
            None => remote::clone(&options, &creds, &report)?,
        };
        // Gitsune lancé en administrateur (ou avec sudo) : le dépôt est rendu à l'utilisateur.
        ownership::after_create(&path);
        // Comme `git clone` : post-checkout (HEAD vide → HEAD extrait), s'il est installé.
        if let Ok(repo) = repo::open(&path) {
            hooks::after_checkout(&repo, None, true);
        }
        Ok(path)
    })
    .await
}

/* ── Sous-modules ─────────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn submodules(path: String) -> CmdResult<Vec<SubmoduleInfo>> {
    blocking(move || gitsune_core::submodule::list(&path)).await
}

/// Init + récupération + extraction du commit enregistré, récursivement (`names` : tous si
/// absent). `submodule_accounts` : compte choisi par sous-module (nom → compte), reporté sur
/// son URL ; les autres (sous-modules imbriqués compris) suivent `account_id`, sinon le
/// compte retenu d'après leur hôte.
#[tauri::command]
pub async fn submodule_update(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    names: Option<Vec<String>>,
    account_id: Option<String>,
    submodule_accounts: Option<std::collections::BTreeMap<String, String>>,
    op_id: String,
) -> CmdResult<()> {
    let creds = credentials(&state, account_id);
    let report = reporter(app, op_id);
    blocking(move || {
        let chosen = submodule_accounts.unwrap_or_default();
        let creds = if chosen.is_empty() {
            creds
        } else {
            let urls: Vec<(String, Vec<String>)> = gitsune_core::submodule::list(&path)?
                .into_iter()
                .map(|s| (s.name, s.url.into_iter().collect()))
                .collect();
            creds.with_remotes(&urls, &chosen)
        };
        gitsune_core::submodule::update(&path, names.as_deref(), true, true, &creds, &report)
    })
    .await
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn submodule_add(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    url: String,
    sub_path: String,
    branch: Option<String>,
    account_id: Option<String>,
    op_id: String,
) -> CmdResult<()> {
    let creds = credentials(&state, account_id);
    let report = reporter(app, op_id);
    blocking(move || {
        gitsune_core::submodule::add(&path, &url, &sub_path, branch.as_deref(), &creds, &report)
    })
    .await
}

#[tauri::command]
pub async fn submodule_remove(path: String, name: String) -> CmdResult<()> {
    blocking(move || gitsune_core::submodule::remove(&path, &name)).await
}

#[tauri::command]
pub async fn submodule_sync(path: String) -> CmdResult<()> {
    blocking(move || gitsune_core::submodule::sync(&path)).await
}

/* ── Git Flow et LFS ──────────────────────────────────────────────────────── */

#[tauri::command]
pub async fn flow_config(path: String) -> CmdResult<FlowConfig> {
    blocking(move || flow::flow_config(&path)).await
}

#[tauri::command]
pub async fn flow_init(
    state: State<'_, AppState>,
    path: String,
    config: FlowConfig,
) -> CmdResult<FlowConfig> {
    with_ref_hooks(&state, true, path.clone(), move || {
        flow::flow_init(&path, &config)
    })
    .await
}

#[tauri::command]
pub async fn flow_disable(path: String) -> CmdResult<()> {
    blocking(move || flow::flow_disable(&path)).await
}

#[tauri::command]
pub async fn flow_start(
    state: State<'_, AppState>,
    path: String,
    kind: FlowKind,
    name: String,
) -> CmdResult<String> {
    with_ref_hooks(&state, true, path.clone(), move || {
        flow::flow_start(&path, kind, &name)
    })
    .await
}

#[tauri::command]
pub async fn flow_finish(
    state: State<'_, AppState>,
    path: String,
    kind: FlowKind,
    name: String,
    options: FlowFinishOptions,
) -> CmdResult<MergeOutcome> {
    with_ref_hooks(&state, true, path.clone(), move || {
        flow::flow_finish(&path, kind, &name, &options)
    })
    .await
}

#[tauri::command]
pub async fn lfs_info(state: State<'_, AppState>, path: String) -> CmdResult<LfsInfo> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_info(&path, &runtime)).await
}

#[tauri::command]
pub async fn lfs_status(state: State<'_, AppState>, path: String) -> CmdResult<LfsStatus> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_status(&path, &runtime)).await
}

#[tauri::command]
pub async fn lfs_install(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_install(&path, &runtime)).await
}

#[tauri::command]
pub async fn lfs_prune(state: State<'_, AppState>, path: String) -> CmdResult<u64> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_prune(&path, &runtime)).await
}

#[tauri::command]
pub async fn lfs_convert(state: State<'_, AppState>, path: String) -> CmdResult<usize> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_convert(&path, &runtime)).await
}

#[tauri::command]
pub async fn lfs_track(
    state: State<'_, AppState>,
    path: String,
    pattern: String,
) -> CmdResult<LfsInfo> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_track(&path, &pattern, &runtime)).await
}

#[tauri::command]
pub async fn lfs_untrack(
    state: State<'_, AppState>,
    path: String,
    pattern: String,
) -> CmdResult<LfsInfo> {
    let runtime = state.runtime.clone();
    blocking(move || lfs::lfs_untrack(&path, &pattern, &runtime)).await
}

#[tauri::command]
pub async fn lfs_pull(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
) -> CmdResult<()> {
    let runtime = state.runtime.clone();
    let creds = credentials(&state, account_id);
    blocking(move || {
        // Jeton du compte associé au remote principal, pour les transferts HTTPS.
        let auth = repo::open(&path)
            .ok()
            .and_then(|r| repo::remotes(&r).ok())
            .and_then(|remotes| repo::main_remote(&remotes).map(|r| r.url.clone()))
            .and_then(|url| {
                let (user, token) = gitsune_core::CredentialProvider::https(&creds, &url)?;
                Some(lfs::LfsAuth { url, user, token })
            });
        lfs::lfs_pull(&path, &runtime, auth)
    })
    .await
}

/* ── Comptes, secrets, hébergeurs ─────────────────────────────────────────── */

#[tauri::command]
pub fn accounts(state: State<'_, AppState>) -> Vec<Account> {
    state.accounts.list()
}

#[tauri::command]
pub async fn save_account(
    state: State<'_, AppState>,
    mut input: AccountInput,
) -> CmdResult<Account> {
    // Connexion Microsoft terminée : son jeton d'actualisation va au trousseau sans passer
    // par l'interface (qui ne connaît que l'identifiant de la connexion).
    input.tenant = None;
    let mut access = None;
    if input.auth == AccountAuth::Entra {
        input.token = None;
        if let Some(flow) = input.entra_flow.take() {
            let (refresh, tenant, token, expires) = crate::entra::take(&flow)?;
            input.token = Some(refresh);
            input.tenant = Some(tenant);
            access = Some((token, expires));
        }
    }
    // Connexion par code GitHub terminée : son jeton OAuth devient le jeton du compte, rangé
    // au trousseau sans passer par l'interface.
    if let Some(flow) = input.device_flow.take() {
        input.token = Some(crate::github_login::take(&flow)?);
    }
    let store = state.accounts.clone();
    let account = tauri::async_runtime::spawn_blocking(move || store.save(input))
        .await
        .map_err(|e| err!(Task).detail(e))??;
    crate::entra::forget(&account.id);
    if let Some((token, expires)) = access {
        crate::entra::remember(&account.id, token, expires);
    }
    Ok(account)
}

#[tauri::command]
pub async fn delete_account(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    crate::entra::forget(&id);
    let store = state.accounts.clone();
    tauri::async_runtime::spawn_blocking(move || store.delete(&id))
        .await
        .map_err(|e| err!(Task).detail(e))?
}

/// Connexion Microsoft Entra ID (Azure DevOps) : code à saisir dans le navigateur.
#[tauri::command]
pub async fn entra_start(
    state: State<'_, AppState>,
    organization: String,
) -> CmdResult<crate::entra::DeviceCode> {
    crate::entra::start(&state.http, &organization).await
}

/// Attend la fin de la connexion Microsoft, puis vérifie le compte dans l'organisation
/// (nom, adresse) ; le jeton reste dans le moteur jusqu'à l'enregistrement du compte.
#[tauri::command]
pub async fn entra_wait(
    state: State<'_, AppState>,
    flow_id: String,
    organization: String,
) -> CmdResult<AccountCheck> {
    let token = crate::entra::wait(&state.http, &flow_id).await?;
    let account = Account {
        id: String::new(),
        provider: gitsune_core::types::ProviderKind::Azure,
        label: String::new(),
        host: providers::azure::CLOUD.into(),
        username: String::new(),
        email: None,
        organization: Some(organization.trim().to_string()),
        auth: AccountAuth::Entra,
        tenant: None,
        repo_filter: None,
        ssh_key_path: None,
        avatar_url: None,
        has_token: true,
        has_ssh_passphrase: false,
        is_default: false,
    };
    Ok(providers::check_account(&state.http, &account, &token).await)
}

/// Abandonne une connexion Microsoft (dialogue fermé, code expiré).
#[tauri::command]
pub fn entra_cancel(flow_id: String) {
    crate::entra::cancel(&flow_id);
}

/* ── Jira (connecteur facultatif, kit du Bestiaire) ───────────────────────────── */

/// Jeton d'un site Jira lu dans le trousseau (sur un fil à part : le trousseau peut bloquer).
/// Jeton d'un site Jira pour l'adresse que l'interface donne avec lui (`jira::token_for`).
async fn jira_token(state: &AppState, site: &crate::jira::SiteInput) -> CmdResult<Option<String>> {
    let secrets = state.accounts.secrets.clone();
    let (id, base_url) = (site.id.clone(), site.base_url.clone());
    tauri::async_runtime::spawn_blocking(move || {
        crate::jira::token_for(secrets.as_ref(), &id, &base_url)
    })
    .await
    .map_err(|e| err!(Task).detail(e))?
}

/// Enregistre (ou retire, `None`) le jeton d'un site Jira dans le trousseau, lié à
/// l'adresse `base_url` du site. Il n'en ressort jamais vers l'interface : seules les
/// requêtes à cette adresse le lisent.
#[tauri::command]
pub async fn jira_set_token(
    state: State<'_, AppState>,
    site_id: String,
    base_url: String,
    token: Option<String>,
) -> CmdResult<()> {
    let secrets = state.accounts.secrets.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::jira::save_token(secrets.as_ref(), &site_id, &base_url, token.as_deref())
    })
    .await
    .map_err(|e| err!(Task).detail(e))?
}

/// Un jeton est-il enregistré pour ce site ?
#[tauri::command]
pub async fn jira_has_token(state: State<'_, AppState>, site_id: String) -> CmdResult<bool> {
    let secrets = state.accounts.secrets.clone();
    let key = crate::jira::token_key(&site_id);
    let token = tauri::async_runtime::spawn_blocking(move || secrets.get(&key))
        .await
        .map_err(|e| err!(Task).detail(e))??;
    Ok(token.is_some())
}

/// Vérifie un site Jira (adresse, identifiants).
#[tauri::command]
pub async fn jira_test(
    state: State<'_, AppState>,
    site: crate::jira::SiteInput,
) -> CmdResult<serde_json::Value> {
    let token = jira_token(&state, &site).await?;
    crate::jira::test(&site, token).await
}

/// Tickets d'un site Jira (cités dans les commits), en une requête par lot de clés.
#[tauri::command]
pub async fn jira_issues(
    state: State<'_, AppState>,
    site: crate::jira::SiteInput,
    keys: Vec<String>,
) -> CmdResult<Vec<bestiaire_connectors::jira::JiraIssue>> {
    let token = jira_token(&state, &site).await?;
    crate::jira::issues(&site, token, &keys).await
}

/// Tickets Jira assignés au compte connecté et pas encore terminés (« Mon travail »).
#[tauri::command]
pub async fn jira_my_issues(
    state: State<'_, AppState>,
    site: crate::jira::SiteInput,
) -> CmdResult<Vec<bestiaire_connectors::jira::JiraIssue>> {
    let token = jira_token(&state, &site).await?;
    crate::jira::my_issues(&site, token).await
}

/// Connexion par code GitHub proposée ? (application OAuth de Gitsune configurée).
#[tauri::command]
pub fn github_device_available() -> bool {
    crate::github_login::available()
}

/// Connexion par code GitHub (OAuth device flow) : code à saisir sur github.com/login/device.
#[tauri::command]
pub async fn github_device_start(host: String) -> CmdResult<crate::github_login::DeviceLogin> {
    crate::github_login::start(&host).await
}

/// Attend la fin de la connexion par code, puis vérifie le compte (identifiant, nom, adresse,
/// portées) ; le jeton reste dans le moteur jusqu'à l'enregistrement du compte.
#[tauri::command]
pub async fn github_device_wait(flow_id: String) -> CmdResult<AccountCheck> {
    let token = crate::github_login::wait(&flow_id).await?;
    let account = Account {
        id: String::new(),
        provider: gitsune_core::types::ProviderKind::Github,
        label: String::new(),
        host: "github.com".into(),
        username: String::new(),
        email: None,
        organization: None,
        auth: AccountAuth::Token,
        tenant: None,
        repo_filter: None,
        ssh_key_path: None,
        avatar_url: None,
        has_token: true,
        has_ssh_passphrase: false,
        is_default: false,
    };
    Ok(providers::github::check(&account, &token)
        .await
        .unwrap_or_else(|error| AccountCheck {
            ok: false,
            error: Some(error),
            ..Default::default()
        }))
}

/// Abandonne une connexion par code GitHub (dialogue fermé, code expiré).
#[tauri::command]
pub fn github_device_cancel(flow_id: String) {
    crate::github_login::cancel(&flow_id);
}

#[tauri::command]
pub async fn set_default_account(
    state: State<'_, AppState>,
    id: String,
    is_default: bool,
) -> CmdResult<()> {
    let store = state.accounts.clone();
    tauri::async_runtime::spawn_blocking(move || store.set_default(&id, is_default))
        .await
        .map_err(|e| err!(Task).detail(e))?
}

/// Filtre des noms de dépôts d'un compte (panneau des pull requests de l'organisation).
#[tauri::command]
pub async fn set_account_repo_filter(
    state: State<'_, AppState>,
    id: String,
    filter: String,
) -> CmdResult<Account> {
    let store = state.accounts.clone();
    tauri::async_runtime::spawn_blocking(move || store.set_repo_filter(&id, &filter))
        .await
        .map_err(|e| err!(Task).detail(e))?
}

/// Compte et jeton (lu dans le trousseau hors du fil principal). Compte Entra : jeton
/// d'accès (en mémoire, renouvelé au besoin) ; compte Windows : `WINDOWS_AUTH`.
async fn account_and_token(state: &AppState, id: &str) -> CmdResult<(Account, String)> {
    let store = state.accounts.clone();
    let id = id.to_string();
    let (account, secret) = tauri::async_runtime::spawn_blocking(move || {
        let account = store.get(&id)?;
        let token = store.require_token(&account)?;
        Ok::<_, gitsune_core::Error>((account, token))
    })
    .await
    .map_err(|e| err!(Task).detail(e))??;
    if account.auth == AccountAuth::Entra {
        let token =
            crate::entra::access_token(&state.http, &state.accounts, &account, &secret).await?;
        return Ok((account, token));
    }
    Ok((account, secret))
}

#[tauri::command]
pub async fn check_account(state: State<'_, AppState>, id: String) -> CmdResult<AccountCheck> {
    let (account, token) = match account_and_token(&state, &id).await {
        Ok(v) => v,
        Err(error) => {
            return Ok(AccountCheck {
                ok: false,
                error: Some(error),
                ..Default::default()
            })
        }
    };
    let check = providers::check_account(&state.http, &account, &token).await;
    if check.ok {
        state.accounts.set_avatar(&id, check.avatar_url.clone())?;
    }
    Ok(check)
}

/// Vérifie un compte avant (ou sans) l'enregistrer : jeton saisi, ou celui du trousseau.
#[tauri::command]
pub async fn check_account_input(
    state: State<'_, AppState>,
    input: AccountInput,
) -> CmdResult<AccountCheck> {
    let store = state.accounts.clone();
    let http = state.http.clone();
    let preview = tauri::async_runtime::spawn_blocking(move || {
        // Connexion Microsoft : jeton d'accès de la connexion en cours, sinon celui du compte.
        let pending = input
            .entra_flow
            .as_deref()
            .and_then(crate::entra::pending_access);
        let mut input = input;
        if input.auth == AccountAuth::Entra {
            input.token = pending;
        }
        // Connexion par code GitHub : jeton OAuth de la connexion terminée.
        if let Some(token) = input
            .device_flow
            .as_deref()
            .and_then(crate::github_login::pending)
        {
            input.token = Some(token);
        }
        store
            .preview(&input)
            .map(|(account, token)| (account, token, store))
    })
    .await
    .map_err(|e| err!(Task).detail(e))?;
    let preview = match preview {
        Ok((account, token, store))
            if account.auth == AccountAuth::Entra && !providers::azure::is_bearer(&token) =>
        {
            // Jeton d'actualisation d'un compte existant : échangé contre un jeton d'accès.
            let saved = store.get(&account.id)?;
            crate::entra::access_token(&http, &store, &saved, &token)
                .await
                .map(|t| (account, t))
        }
        other => other.map(|(account, token, _)| (account, token)),
    };
    Ok(match preview {
        Ok((account, token)) => providers::check_account(&state.http, &account, &token).await,
        Err(error) => AccountCheck {
            ok: false,
            error: Some(error),
            ..Default::default()
        },
    })
}

#[tauri::command]
/// Dépôts d'un compte, limités au filtre de noms du compte sauf `all`.
pub async fn remote_repos(
    state: State<'_, AppState>,
    account_id: String,
    all: Option<bool>,
) -> CmdResult<Vec<RemoteRepo>> {
    let (account, token) = account_and_token(&state, &account_id).await?;
    providers::remote_repos(&state.http, &account, &token, all.unwrap_or(false)).await
}

/// Compte du panneau des pull requests d'une organisation (GitHub, GitLab, Azure DevOps).
async fn org_account(state: &AppState, account_id: &str) -> CmdResult<(Account, String)> {
    let (account, token) = account_and_token(state, account_id).await?;
    if !providers::org::supported(account.provider) {
        return Err(providers::unsupported(account.provider));
    }
    Ok((account, token))
}

/// Organisations d'un compte GitHub (puis le compte lui-même), groupes GitLab ou projets
/// Azure DevOps.
#[tauri::command]
pub async fn org_owners(state: State<'_, AppState>, account_id: String) -> CmdResult<Vec<String>> {
    let (account, token) = org_account(&state, &account_id).await?;
    providers::org::owners(&state.http, &account, &token).await
}

/// Dépôts d'une organisation, avec leur nombre de pull requests ouvertes.
#[tauri::command]
pub async fn org_repos(
    state: State<'_, AppState>,
    account_id: String,
    owner: String,
) -> CmdResult<providers::github_org::OrgRepos> {
    let (account, token) = org_account(&state, &account_id).await?;
    providers::org::repos(&state.http, &account, &token, &owner).await
}

/// Pull requests ouvertes des dépôts choisis d'une organisation (requêtes groupées).
#[tauri::command]
pub async fn org_pull_requests(
    state: State<'_, AppState>,
    account_id: String,
    owner: String,
    repos: Vec<String>,
) -> CmdResult<providers::github_org::OrgPullRequests> {
    let (account, token) = org_account(&state, &account_id).await?;
    providers::org::pull_requests(&state.http, &account, &token, &owner, &repos).await
}

/// Version de Gitsune plus récente dans les releases GitHub (`None` : à jour) ; notes dans
/// la langue de l'interface (`language` : `fr`, `en`, `sr`).
#[tauri::command]
pub async fn check_update(
    app: AppHandle,
    state: State<'_, AppState>,
    updates: State<'_, crate::updater::UpdateState>,
    prerelease: bool,
    language: Option<String>,
) -> CmdResult<Option<crate::updater::UpdateInfo>> {
    let language = language.as_deref().unwrap_or("fr");
    crate::updater::check(&app, &state.http, &updates, prerelease, language).await
}

/// Télécharge et vérifie le paquet de `version` (progression : `op_id`) ; rien n'est installé.
#[tauri::command]
pub async fn download_update(
    app: AppHandle,
    updates: State<'_, crate::updater::UpdateState>,
    version: String,
    op_id: String,
) -> CmdResult<()> {
    let report = reporter(app, op_id);
    crate::updater::download(&updates, &version, |received, total| {
        report(Progress {
            phase: gitsune_core::types::ProgressPhase::Downloading,
            current: received as usize,
            total: total as usize,
            bytes: received as usize,
        })
    })
    .await
}

/// Installe la mise à jour téléchargée et redémarre Gitsune (ne revient qu'en cas d'échec).
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    updates: State<'_, crate::updater::UpdateState>,
) -> CmdResult<()> {
    crate::updater::install(&app, &updates).await
}

/// Clone local d'un dépôt hébergé parmi les dépôts connus (récents, espaces de travail) :
/// où relire une pull request de l'organisation.
#[tauri::command]
pub async fn find_clone(
    paths: Vec<String>,
    target: gitsune_core::types::HostedRepo,
) -> CmdResult<Option<String>> {
    blocking(move || Ok(gitsune_core::hosted::find_clone(&paths, &target))).await
}

/// « Mon travail » : branches à pousser et remises des dépôts donnés (sans réseau).
#[tauri::command]
pub async fn my_work(
    paths: Vec<String>,
    emails: Vec<String>,
) -> CmdResult<Vec<gitsune_core::my_work::RepoWork>> {
    blocking(move || Ok(gitsune_core::my_work::my_work(&paths, &emails))).await
}

/// « Mon travail » : vos pull requests ouvertes et celles à relire, pour chaque compte
/// GitHub, GitLab et Azure DevOps qui a un jeton (quelques requêtes par compte).
#[tauri::command]
pub async fn my_pull_requests(
    state: State<'_, AppState>,
) -> CmdResult<Vec<providers::my_prs::MyPullRequests>> {
    let mut accounts = Vec::new();
    for account in state.accounts.list() {
        if !account.has_token || !providers::my_prs::supported(account.provider) {
            continue;
        }
        if let Ok(pair) = account_and_token(&state, &account.id).await {
            accounts.push(pair);
        }
    }
    Ok(providers::my_prs::for_accounts(&state.http, &accounts).await)
}

/// Copie principale et worktrees liés du dépôt.
#[tauri::command]
pub async fn worktrees(path: String) -> CmdResult<Vec<WorktreeInfo>> {
    blocking(move || worktree::list(&path)).await
}

#[tauri::command]
pub async fn add_worktree(path: String, worktree: NewWorktree) -> CmdResult<WorktreeInfo> {
    blocking(move || worktree::add(&path, &worktree)).await
}

/// Supprime un worktree (dossier et entrée) ; `force` : même avec des modifications.
#[tauri::command]
pub async fn remove_worktree(path: String, name: String, force: bool) -> CmdResult<()> {
    blocking(move || worktree::remove(&path, &name, force)).await
}

#[tauri::command]
pub async fn lock_worktree(
    path: String,
    name: String,
    locked: bool,
    reason: Option<String>,
) -> CmdResult<()> {
    blocking(move || worktree::set_locked(&path, &name, locked, reason.as_deref())).await
}

/// Nettoie les worktrees dont le dossier a disparu ; renvoie leur nombre.
#[tauri::command]
pub async fn prune_worktrees(path: String) -> CmdResult<usize> {
    blocking(move || worktree::prune(&path)).await
}

/// Blame d'un fichier : copie de travail (`rev` vide) ou version d'un commit.
#[tauri::command]
pub async fn blame(path: String, file: String, rev: Option<String>) -> CmdResult<FileBlame> {
    blocking(move || gitsune_core::blame::blame(&path, &file, rev.as_deref())).await
}

/// Explorateur : entrées du dossier `dir` (vide : la racine) dans la révision `rev` (vide :
/// HEAD).
#[tauri::command]
pub async fn tree_entries(
    path: String,
    rev: Option<String>,
    dir: String,
) -> CmdResult<gitsune_core::explorer::RevTree> {
    blocking(move || gitsune_core::explorer::tree_entries(&path, rev.as_deref(), &dir)).await
}

/// Explorateur : tous les fichiers de la révision `rev` (recherche par nom).
#[tauri::command]
pub async fn tree_files(
    path: String,
    rev: Option<String>,
) -> CmdResult<gitsune_core::explorer::TreeFiles> {
    blocking(move || gitsune_core::explorer::tree_files(&path, rev.as_deref())).await
}

/// Explorateur : contenu du fichier `file` dans la révision `rev` (vide : HEAD).
#[tauri::command]
pub async fn file_at(
    path: String,
    rev: Option<String>,
    file: String,
) -> CmdResult<gitsune_core::explorer::RevFile> {
    blocking(move || gitsune_core::explorer::file_at(&path, rev.as_deref(), &file)).await
}

/// Commits de la branche courante qui modifient un fichier, par pages.
#[tauri::command]
pub async fn file_history(
    path: String,
    file: String,
    from: usize,
    limit: usize,
    follow: bool,
) -> CmdResult<FileHistoryPage> {
    blocking(move || gitsune_core::blame::file_history(&path, &file, from, limit, follow)).await
}

/// Versions successives d'une ligne, de la plus récente à sa création.
#[tauri::command]
pub async fn line_history(
    path: String,
    file: String,
    line: usize,
    rev: Option<String>,
) -> CmdResult<Vec<LineChange>> {
    blocking(move || gitsune_core::blame::line_history(&path, &file, line, rev.as_deref())).await
}

/// Pull request d'où vient un commit, chez l'hébergeur du remote principal (GitHub,
/// GitLab). `None` sans hébergeur pris en charge, sans compte ou sans PR.
#[tauri::command]
pub async fn commit_pull_request(
    state: State<'_, AppState>,
    path: String,
    sha: String,
    account_id: Option<String>,
) -> CmdResult<Option<providers::CommitPullRequest>> {
    let remotes = blocking(move || repo::open(&path).and_then(|r| repo::remotes(&r))).await?;
    let Some(remote) = repo::main_hosted(&remotes) else {
        return Ok(None);
    };
    let Some(hosted) = remote.hosted.clone() else {
        return Ok(None);
    };
    let Some(account) = credentials(&state, account_id).account(&remote.url) else {
        return Ok(None);
    };
    let (account, token) = account_and_token(&state, &account.id).await?;
    providers::commit_pull_request(&state.http, &account, &token, &hosted, &sha).await
}

#[tauri::command]
pub async fn pull_requests(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    filter: Option<providers::PrFilter>,
    light: Option<bool>,
) -> CmdResult<PullRequestList> {
    let remotes = blocking(move || repo::open(&path).and_then(|r| repo::remotes(&r))).await?;
    let Some(remote) = repo::main_hosted(&remotes) else {
        return Ok(PullRequestList {
            supported: false,
            hosted: None,
            account_id: None,
            items: Vec::new(),
            error: None,
        });
    };
    let hosted = remote.hosted.clone();
    let mut out = PullRequestList {
        supported: false,
        hosted: hosted.clone(),
        account_id: None,
        items: Vec::new(),
        error: None,
    };
    let Some(hosted) = hosted.filter(|h| providers::supports_pull_requests(h.provider)) else {
        return Ok(out);
    };
    let creds = credentials(&state, account_id);
    let Some(account) = creds.account(&remote.url) else {
        return Ok(out);
    };
    out.supported = true;
    out.account_id = Some(account.id.clone());
    match account_and_token(&state, &account.id).await {
        Ok((account, token)) => {
            match providers::pull_requests(
                &state.http,
                &account,
                &token,
                &hosted,
                filter.unwrap_or_default(),
                light.unwrap_or(false),
            )
            .await
            {
                Ok(items) => out.items = items,
                Err(e) => out.error = Some(e),
            }
        }
        Err(e) => out.error = Some(e),
    }
    Ok(out)
}

/* ── Revue de pull requests ──────────────────────────────────────────────── */

/// Hébergeur, compte et jeton pour relire une PR (remote principal, voir
/// `repo::main_hosted`) ; erreur si l'hébergeur ne le permet pas encore ou si aucun compte ne convient.
async fn review_session(
    state: &AppState,
    path: String,
    account_id: Option<String>,
) -> CmdResult<(HostedRepo, Account, String)> {
    let remotes = blocking(move || repo::open(&path).and_then(|r| repo::remotes(&r))).await?;
    let remote = repo::main_hosted(&remotes).ok_or_else(|| err!(NoRemote))?;
    let hosted = remote.hosted.clone().ok_or_else(|| err!(NoRemote))?;
    if !providers::supports_review(hosted.provider) {
        return Err(providers::unsupported(hosted.provider));
    }
    let account = credentials(state, account_id)
        .account(&remote.url)
        .ok_or_else(|| err!(AccountNotFound, hosted.host.clone()))?;
    let (account, token) = account_and_token(state, &account.id).await?;
    Ok((hosted, account, token))
}

/// Détail d'une PR pour la relire : fichiers et patchs, conversation, fils de discussion.
#[tauri::command]
pub async fn pr_detail(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
) -> CmdResult<providers::PrDetail> {
    let (hosted, account, token) = review_session(&state, path.clone(), account_id).await?;
    let mut detail = providers::pr_detail(&state.http, &account, &token, &hosted, number).await?;
    // Hébergeur sans patch (Azure DevOps) : diff calculé dans la copie, d'après les commits
    // de la PR ; absents (pas encore récupérés), la liste des fichiers reste sans diff.
    if let Some((target, head)) = detail.local_diff.take() {
        match blocking(move || gitsune_core::pr_diff::range_patches(&path, &target, &head)).await? {
            Some(files) => {
                detail.files = files
                    .into_iter()
                    .map(|f| providers::PrFile {
                        path: f.path,
                        previous_path: f.old_path,
                        status: f.status,
                        additions: f.additions,
                        deletions: f.deletions,
                        patch: f.patch,
                        viewed: None,
                    })
                    .collect();
            }
            None => detail.missing_commits = true,
        }
    }
    Ok(detail)
}

/// Diff complet d'un fichier d'une PR, calculé dans la copie (l'hébergeur ne le donne pas :
/// trop gros) ; `None` : fichier binaire. Aucun réseau.
#[tauri::command]
pub async fn pr_file_patch(
    path: String,
    base: String,
    head: String,
    file: String,
) -> CmdResult<Option<String>> {
    blocking(move || gitsune_core::pr_diff::range_file_patch(&path, &base, &head, &file)).await
}

/// Envoie une revue : décision (commenter, approuver, demander des changements), synthèse
/// et commentaires de ligne en attente, d'un seul bloc.
#[tauri::command]
pub async fn pr_submit_review(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
    review: providers::ReviewSubmission,
) -> CmdResult<()> {
    if review.event == providers::ReviewEvent::RequestChanges && review.body.trim().is_empty() {
        return Err(err!(EmptyComment));
    }
    let (hosted, account, token) = review_session(&state, path, account_id).await?;
    providers::submit_review(&state.http, &account, &token, &hosted, number, &review).await
}

/// Répond à un fil de discussion ; renvoie la réponse publiée.
#[tauri::command]
pub async fn pr_reply(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
    thread_id: String,
    body: String,
) -> CmdResult<providers::PrComment> {
    if body.trim().is_empty() {
        return Err(err!(EmptyComment));
    }
    let (hosted, account, token) = review_session(&state, path, account_id).await?;
    providers::reply_thread(
        &state.http,
        &account,
        &token,
        &hosted,
        number,
        &thread_id,
        &body,
    )
    .await
}

/// Résout (ou rouvre) un fil de discussion ; renvoie son nouvel état.
/// Marque un fichier d'une PR « vu » chez l'hébergeur (GitHub ; `pr_id` : identifiant
/// GraphQL de la PR).
#[tauri::command]
pub async fn pr_set_file_viewed(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    pr_id: String,
    file: String,
    viewed: bool,
) -> CmdResult<()> {
    let (hosted, account, token) = review_session(&state, path, account_id).await?;
    providers::set_file_viewed(
        &state.http,
        &account,
        &token,
        &hosted,
        &pr_id,
        &file,
        viewed,
    )
    .await
}

#[tauri::command]
pub async fn pr_resolve_thread(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
    thread_id: String,
    resolved: bool,
) -> CmdResult<bool> {
    let (hosted, account, token) = review_session(&state, path, account_id).await?;
    providers::resolve_thread(
        &state.http,
        &account,
        &token,
        &hosted,
        number,
        &thread_id,
        resolved,
    )
    .await
}

/// Commentaire général dans la conversation d'une PR.
#[tauri::command]
pub async fn pr_comment(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
    body: String,
) -> CmdResult<providers::PrEvent> {
    if body.trim().is_empty() {
        return Err(err!(EmptyComment));
    }
    let (hosted, account, token) = review_session(&state, path, account_id).await?;
    providers::comment_pr(&state.http, &account, &token, &hosted, number, &body).await
}

/* ── Agents cloud (Copilot, Claude Code) ─────────────────────────────────── */

/// Tâches de l'agent cloud de Copilot ; `supported` faux sans remote GitHub ni compte.
#[derive(serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AgentTaskList {
    pub supported: bool,
    pub hosted: Option<HostedRepo>,
    pub account_id: Option<String>,
    pub items: Vec<providers::AgentTask>,
    pub error: Option<Error>,
}

/// Remote GitHub du dépôt (le principal s'il est sur GitHub, sinon `origin`, sinon le
/// premier) et son compte.
async fn agent_target(
    state: &AppState,
    path: String,
    account_id: Option<String>,
) -> CmdResult<(Option<HostedRepo>, Option<Account>)> {
    let remotes = blocking(move || repo::open(&path).and_then(|r| repo::remotes(&r))).await?;
    let github = |r: &RemoteInfo| {
        r.hosted
            .as_ref()
            .is_some_and(|h| h.provider == ProviderKind::Github)
    };
    let Some(remote) = repo::main_hosted_by(&remotes, github) else {
        return Ok((None, None));
    };
    let account = credentials(state, account_id).account(&remote.url);
    Ok((remote.hosted.clone(), account))
}

async fn agent_session(
    state: &AppState,
    path: String,
    account_id: Option<String>,
) -> CmdResult<(HostedRepo, Account, String)> {
    let (hosted, account) = agent_target(state, path, account_id).await?;
    let hosted = hosted.ok_or_else(|| err!(NoRemote))?;
    let account = account.ok_or_else(|| err!(AccountNotFound, hosted.host.clone()))?;
    let (account, token) = account_and_token(state, &account.id).await?;
    Ok((hosted, account, token))
}

#[tauri::command]
pub async fn agent_tasks(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
) -> CmdResult<AgentTaskList> {
    let (hosted, account) = agent_target(&state, path, account_id).await?;
    let mut out = AgentTaskList {
        hosted: hosted.clone(),
        ..Default::default()
    };
    let (Some(hosted), Some(account)) = (hosted, account) else {
        return Ok(out);
    };
    out.supported = true;
    out.account_id = Some(account.id.clone());
    let result = match account_and_token(&state, &account.id).await {
        Ok((account, token)) => {
            providers::agent_tasks(&state.http, &account, &token, &hosted).await
        }
        Err(e) => Err(e),
    };
    match result {
        Ok(items) => out.items = items,
        Err(e) => out.error = Some(e),
    }
    Ok(out)
}

#[tauri::command]
pub async fn agent_task(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    id: String,
) -> CmdResult<providers::AgentTaskDetail> {
    let (hosted, account, token) = agent_session(&state, path, account_id).await?;
    providers::agent_task(&state.http, &account, &token, &hosted, &id).await
}

#[tauri::command]
pub async fn start_agent_task(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    task: providers::NewAgentTask,
) -> CmdResult<providers::AgentTask> {
    if task.prompt.trim().is_empty() {
        return Err(err!(EmptyMessage));
    }
    let (hosted, account, token) = agent_session(&state, path, account_id).await?;
    providers::start_agent_task(&state.http, &account, &token, &hosted, &task).await
}

/// Claude Code (CLI) : installée ou non, et sa version.
#[tauri::command]
pub async fn claude_status() -> CmdResult<bestiaire_ai::copilot::CopilotStatus> {
    Ok(
        tauri::async_runtime::spawn_blocking(crate::claude_cli::status)
            .await
            .unwrap_or_default(),
    )
}

/// Sessions Claude Code retrouvées dans les commits récents (pied `Claude-Session:`).
#[tauri::command]
pub async fn claude_sessions(
    path: String,
) -> CmdResult<Vec<gitsune_core::agent_sessions::AgentSessionTrace>> {
    blocking(move || {
        gitsune_core::agent_sessions::claude_sessions(
            &path,
            gitsune_core::agent_sessions::MAX_COMMITS,
        )
    })
    .await
}

/// Démarre une session cloud de Claude Code sur le dépôt, dans un terminal ; `done` : texte
/// affiché une fois la commande terminée.
#[tauri::command]
pub async fn start_claude_session(path: String, prompt: String, done: String) -> CmdResult<()> {
    if prompt.trim().is_empty() {
        return Err(err!(EmptyMessage));
    }
    tauri::async_runtime::spawn_blocking(move || {
        crate::claude_cli::start_cloud(&path, &prompt, &done)
    })
    .await
    .map_err(|e| err!(Task).detail(e.to_string()))?
}

/* ── Issues et projets ────────────────────────────────────────────────────── */

/// Hébergeur du remote principal (`repo::main_hosted`) et compte retenu
/// (choisi, sinon résolu d'après l'URL). Compte `None` : hébergeur sans issues, ou aucun
/// compte pour cet hôte.
async fn issue_target(
    state: &AppState,
    path: String,
    account_id: Option<String>,
) -> CmdResult<(Option<HostedRepo>, Option<Account>)> {
    let remotes = blocking(move || repo::open(&path).and_then(|r| repo::remotes(&r))).await?;
    let Some(remote) = repo::main_hosted(&remotes) else {
        return Ok((None, None));
    };
    let hosted = remote.hosted.clone();
    if !hosted
        .as_ref()
        .is_some_and(|h| providers::supports_issues(h.provider))
    {
        return Ok((hosted, None));
    }
    let account = credentials(state, account_id).account(&remote.url);
    Ok((hosted, account))
}

/// Hébergeur, compte et jeton pour une opération (erreur si l'un manque).
async fn issue_session(
    state: &AppState,
    path: String,
    account_id: Option<String>,
) -> CmdResult<(HostedRepo, Account, String)> {
    let (hosted, account) = issue_target(state, path, account_id).await?;
    let hosted = hosted.ok_or_else(|| err!(NoRemote))?;
    let account = match account {
        Some(account) => account,
        None if providers::supports_issues(hosted.provider) => {
            return Err(err!(AccountNotFound, hosted.host.clone()))
        }
        None => return Err(providers::unsupported(hosted.provider)),
    };
    let (account, token) = account_and_token(state, &account.id).await?;
    Ok((hosted, account, token))
}

/// Issues du dépôt ; `supported` faux sans hébergeur compatible ni compte.
#[tauri::command]
pub async fn issues(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    query: Option<IssueQuery>,
) -> CmdResult<IssueList> {
    let (hosted, account) = issue_target(&state, path, account_id).await?;
    let mut out = IssueList {
        hosted: hosted.clone(),
        ..Default::default()
    };
    let (Some(hosted), Some(account)) = (hosted, account) else {
        return Ok(out);
    };
    out.supported = true;
    out.account_id = Some(account.id.clone());
    let result = match account_and_token(&state, &account.id).await {
        Ok((account, token)) => {
            let query = query.unwrap_or_default();
            providers::issues(&state.http, &account, &token, &hosted, &query).await
        }
        Err(e) => Err(e),
    };
    match result {
        Ok((items, total, viewer)) => {
            out.items = items;
            out.total = total;
            out.viewer = viewer;
        }
        Err(e) => out.error = Some(e),
    }
    Ok(out)
}

#[tauri::command]
pub async fn issue_detail(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
) -> CmdResult<IssueDetail> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::issue_detail(&state.http, &account, &token, &hosted, number).await
}

/// Titres et états des issues citées par des commits (colonne « Issues » du graphe).
#[tauri::command]
pub async fn issue_titles(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    numbers: Vec<u64>,
) -> CmdResult<Vec<IssueTitle>> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::issue_titles(&state.http, &account, &token, &hosted, &numbers).await
}

/// Étiquettes du dépôt et personnes assignables (sélecteurs).
#[tauri::command]
pub async fn issue_meta(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
) -> CmdResult<IssueMeta> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::issue_meta(&state.http, &account, &token, &hosted).await
}

#[tauri::command]
pub async fn create_issue(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    issue: NewIssue,
) -> CmdResult<Issue> {
    if issue.title.trim().is_empty() {
        return Err(err!(NameRequired));
    }
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::create_issue(&state.http, &account, &token, &hosted, &issue).await
}

#[tauri::command]
pub async fn update_issue(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
    update: IssueUpdate,
) -> CmdResult<Issue> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::update_issue(&state.http, &account, &token, &hosted, number, &update).await
}

#[tauri::command]
pub async fn comment_issue(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
    body: String,
) -> CmdResult<IssueComment> {
    if body.trim().is_empty() {
        return Err(err!(EmptyMessage));
    }
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::comment_issue(&state.http, &account, &token, &hosted, number, &body).await
}

/// Projets liés au dépôt et ceux de son propriétaire.
#[tauri::command]
pub async fn projects(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
) -> CmdResult<ProjectList> {
    let (hosted, account) = issue_target(&state, path, account_id).await?;
    let mut out = ProjectList {
        hosted: hosted.clone(),
        ..Default::default()
    };
    let (Some(hosted), Some(account)) = (hosted, account) else {
        return Ok(out);
    };
    // Bitbucket : des issues, mais pas de tableaux.
    if !providers::supports_projects(hosted.provider) {
        return Ok(out);
    }
    out.supported = true;
    out.account_id = Some(account.id.clone());
    let result = match account_and_token(&state, &account.id).await {
        Ok((account, token)) => providers::projects(&state.http, &account, &token, &hosted).await,
        Err(e) => Err(e),
    };
    match result {
        Ok(items) => out.items = items,
        Err(e) => out.error = Some(e),
    }
    Ok(out)
}

#[tauri::command]
pub async fn project_board(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    project_id: String,
) -> CmdResult<ProjectBoard> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::project_board(&state.http, &account, &token, &hosted, &project_id).await
}

/// Change la colonne (option du champ « Status ») d'un élément de projet.
#[tauri::command]
pub async fn move_project_item(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    target: ProjectItemMove,
) -> CmdResult<()> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::move_project_item(&state.http, &account, &token, &hosted, &target).await
}

/// Ajoute une issue à un projet ; renvoie l'identifiant de l'élément créé.
#[tauri::command]
pub async fn add_to_project(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    project_id: String,
    content_id: String,
) -> CmdResult<String> {
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::add_to_project(
        &state.http,
        &account,
        &token,
        &hosted,
        &project_id,
        &content_id,
    )
    .await
}

/// Crée un projet lié au dépôt (GitHub).
#[tauri::command]
pub async fn create_project(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    title: String,
) -> CmdResult<ProjectSummary> {
    if title.trim().is_empty() {
        return Err(err!(NameRequired));
    }
    let (hosted, account, token) = issue_session(&state, path, account_id).await?;
    providers::create_project(&state.http, &account, &token, &hosted, &title).await
}

#[tauri::command]
pub async fn ssh_keys(
    imported: State<'_, crate::ssh_keys::ImportedKeys>,
) -> CmdResult<Vec<SshKey>> {
    let paths = imported.paths();
    blocking(move || ssh::list_keys_with(&paths)).await
}

/// Ajoute une clé existante d'un autre dossier (son `.pub`) ; une clé de ~/.ssh est déjà
/// listée et n'est pas retenue en plus.
#[tauri::command]
pub async fn import_ssh_key(
    imported: State<'_, crate::ssh_keys::ImportedKeys>,
    path: String,
) -> CmdResult<SshKey> {
    let mut key = blocking(move || ssh::read_public(Path::new(&path))).await?;
    let known = blocking(ssh::list_keys).await?;
    if !known.iter().any(|k| k.path == key.path) {
        let public = Path::new(&key.path).with_extension("pub");
        imported
            .add(&public)
            .map_err(|e| err!(CommandFailed, "ssh-keys.json").detail(e.to_string()))?;
        key.imported = true;
    }
    Ok(key)
}

/// Retire une clé ajoutée de la liste (ses fichiers restent en place).
#[tauri::command]
pub async fn forget_ssh_key(
    imported: State<'_, crate::ssh_keys::ImportedKeys>,
    path: String,
) -> CmdResult<()> {
    imported
        .remove(Path::new(&path))
        .map_err(|e| err!(CommandFailed, "ssh-keys.json").detail(e.to_string()))
}

/// Supprime une clé SSH (clé privée et `.pub`) : retirée de la liste des clés ajoutées, des
/// comptes qui l'utilisaient et du trousseau (phrase de passe). Rend les noms des comptes
/// qui l'utilisaient.
#[tauri::command]
pub async fn delete_ssh_key(
    state: State<'_, AppState>,
    imported: State<'_, crate::ssh_keys::ImportedKeys>,
    path: String,
) -> CmdResult<Vec<String>> {
    let file = std::path::PathBuf::from(&path);
    blocking(move || ssh::delete_key(&file)).await?;
    imported
        .remove(Path::new(&path))
        .map_err(|e| err!(CommandFailed, "ssh-keys.json").detail(e.to_string()))?;
    let accounts = state.accounts.forget_ssh_key(&path)?;
    log::info!("clé SSH supprimée : {path}");
    Ok(accounts.into_iter().map(|a| a.label).collect())
}

#[tauri::command]
pub async fn generate_ssh_key(
    state: State<'_, AppState>,
    name: String,
    comment: String,
    passphrase: String,
) -> CmdResult<SshKey> {
    let key = blocking({
        let passphrase = passphrase.clone();
        move || ssh::generate_key(&name, &comment, &passphrase)
    })
    .await?;
    if !passphrase.is_empty() {
        state
            .accounts
            .set_key_passphrase(Path::new(&key.path), &passphrase)?;
    }
    Ok(key)
}

#[tauri::command]
pub async fn upload_ssh_key(
    state: State<'_, AppState>,
    account_id: String,
    key_path: String,
    title: String,
) -> CmdResult<()> {
    let (account, token) = account_and_token(&state, &account_id).await?;
    let key = blocking(move || ssh::public_key_of(&key_path)).await?;
    providers::upload_ssh_key(&state.http, &account, &token, &title, &key).await
}

/// Contenu d'un fichier avant ou après une modification (comparaison d'images, vidéos).
#[tauri::command]
pub async fn file_blob(
    path: String,
    target: DiffTarget,
    side: FileSide,
) -> CmdResult<Option<FileBlob>> {
    blocking(move || gitsune_core::media::file_blob(&path, &target, side)).await
}

/* ── Avatars ──────────────────────────────────────────────────────────────── */

/// Avatars des auteurs chez l'hébergeur du dépôt (compte associé requis). Sans compte ni
/// hébergeur pris en charge : liste vide (l'interface se rabat sur Gravatar ou les initiales).
#[tauri::command]
pub async fn avatars(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    requests: Vec<providers::AvatarRequest>,
) -> CmdResult<Vec<providers::AvatarResult>> {
    let remotes = blocking(move || repo::open(&path).and_then(|r| repo::remotes(&r))).await?;
    let Some(remote) = repo::main_hosted(&remotes) else {
        return Ok(Vec::new());
    };
    let Some(hosted) = remote.hosted.clone() else {
        return Ok(Vec::new());
    };
    let creds = credentials(&state, account_id);
    let Some(account) = creds.account(&remote.url) else {
        return Ok(Vec::new());
    };
    let (account, token) = account_and_token(&state, &account.id).await?;
    providers::avatars(&state.http, &account, &token, &hosted, &requests).await
}

/* ── Accueil ──────────────────────────────────────────────────────────────── */

/// Résumés des dépôts ; sans `counts`, légers (fichiers modifiés non comptés, `null`) :
/// l'accueil les affiche aussitôt, puis complète par `change_count` dépôt par dépôt.
#[tauri::command]
pub async fn summaries(paths: Vec<String>, counts: bool) -> CmdResult<Vec<RepoSummary>> {
    blocking(move || Ok(stats::summaries_with(&paths, counts))).await
}

/// Fichiers modifiés d'un dépôt (`null` : illisible). Gardés en cache tant que l'index et
/// HEAD n'ont pas bougé ; au plus quelques statuts complets à la fois.
#[tauri::command]
pub async fn change_count(path: String) -> CmdResult<Option<usize>> {
    blocking(move || Ok(stats::change_count(&path))).await
}

#[tauri::command]
pub async fn activity(
    paths: Vec<String>,
    emails: Vec<String>,
    days: u32,
) -> CmdResult<ActivityStats> {
    blocking(move || Ok(stats::activity(&paths, &emails, days))).await
}

/// Statistiques d'un dépôt (auteurs, activité, fichiers…).
#[tauri::command]
pub async fn repo_stats(path: String, options: RepoStatsOptions) -> CmdResult<RepoStats> {
    blocking(move || gitsune_core::repo_stats::repo_stats(&path, &options)).await
}

/// Branches comparées à la branche de référence (avance, retard, activité propre).
#[tauri::command]
pub async fn branch_stats(
    path: String,
    options: BranchStatsOptions,
) -> CmdResult<BranchStatsReport> {
    blocking(move || gitsune_core::repo_stats::branch_stats(&path, &options)).await
}

/// Dépôts d'un espace de travail (parcours du disque, hors du fil principal).
#[tauri::command]
pub async fn scan_workspace(path: String) -> CmdResult<WorkspaceScan> {
    blocking(move || gitsune_core::workspace::scan(&path, gitsune_core::workspace::DEFAULT_DEPTH))
        .await
}

#[tauri::command]
pub async fn global_identity() -> CmdResult<Identity> {
    blocking(|| Ok(repo::global_identity())).await
}

/// Écrit l'identité globale (`~/.gitconfig`).
#[tauri::command]
pub async fn set_global_identity(identity: Identity) -> CmdResult<()> {
    blocking(move || gitsune_core::identity::set_global_identity(&identity)).await
}

#[tauri::command]
pub async fn repo_identity(path: String) -> CmdResult<RepoIdentity> {
    blocking(move || gitsune_core::identity::repo_identity(&path)).await
}

/// Identité propre au dépôt ; `None` : retour à l'identité globale.
#[tauri::command]
pub async fn set_repo_identity(path: String, identity: Option<Identity>) -> CmdResult<()> {
    blocking(move || gitsune_core::identity::set_repo_identity(&path, identity.as_ref())).await
}

/* ── Paramètres du dépôt ──────────────────────────────────────────────────── */

/// Paramètres propres au dépôt (`.git/config`), règles communes et de son espace de travail
/// (`workspaces` : dossiers des espaces connus de l'interface), valeurs héritées et modèle.
#[tauri::command]
pub async fn repo_settings(
    state: State<'_, AppState>,
    path: String,
    workspaces: Vec<String>,
) -> CmdResult<RepoSettingsInfo> {
    let files = rule_files(&state);
    blocking(move || gitsune_core::repo_settings::repo_settings(&path, &files, &workspaces)).await
}

#[tauri::command]
pub async fn set_repo_settings(
    state: State<'_, AppState>,
    path: String,
    settings: RepoSettings,
    workspaces: Vec<String>,
) -> CmdResult<RepoSettingsInfo> {
    let files = rule_files(&state);
    blocking(move || {
        gitsune_core::repo_settings::set_repo_settings(&path, &settings, &files, &workspaces)
    })
    .await
}

/// Le dépôt applique-t-il les règles communes et celles de son espace (`gitsune.inherit`) ?
#[tauri::command]
pub async fn set_repo_inherit(
    state: State<'_, AppState>,
    path: String,
    inherit: bool,
    workspaces: Vec<String>,
) -> CmdResult<RepoSettingsInfo> {
    let files = rule_files(&state);
    blocking(move || {
        gitsune_core::repo_settings::set_repo_inherit(&path, inherit, &files, &workspaces)
    })
    .await
}

/// Règles communes à tous les dépôts (`<config>/common.gitconfig`, inclus par `~/.gitconfig`).
#[tauri::command]
pub async fn common_rules(state: State<'_, AppState>) -> CmdResult<RepoSettings> {
    let files = rule_files(&state);
    blocking(move || gitsune_core::rules::common_rules(&files)).await
}

#[tauri::command]
pub async fn set_common_rules(
    state: State<'_, AppState>,
    rules: RepoSettings,
) -> CmdResult<RepoSettings> {
    let files = rule_files(&state);
    log::info!("règles communes modifiées");
    blocking(move || gitsune_core::rules::set_common_rules(&files, &rules)).await
}

/// Règles d'un espace de travail (fichier inclus par `includeIf`).
#[tauri::command]
pub async fn workspace_rules(state: State<'_, AppState>, root: String) -> CmdResult<RepoSettings> {
    let files = rule_files(&state);
    blocking(move || gitsune_core::rules::workspace_rules(&files, &root)).await
}

#[tauri::command]
pub async fn set_workspace_rules(
    state: State<'_, AppState>,
    root: String,
    rules: RepoSettings,
) -> CmdResult<RepoSettings> {
    let files = rule_files(&state);
    log::info!("règles de l'espace de travail {root} modifiées");
    blocking(move || gitsune_core::rules::set_workspace_rules(&files, &root, &rules)).await
}

/// Retire les règles d'un espace (fichier et entrée `includeIf`), quand on le supprime.
#[tauri::command]
pub async fn remove_workspace_rules(state: State<'_, AppState>, root: String) -> CmdResult<()> {
    let files = rule_files(&state);
    blocking(move || gitsune_core::rules::remove_workspace_rules(&files, &root)).await
}

/// Clés de signature trouvées (gpg, `~/.ssh`) ; `path` : pour le `gpg.program` du dépôt.
#[tauri::command]
pub async fn signing_keys(path: Option<String>) -> CmdResult<Vec<SigningKey>> {
    blocking(move || Ok(gitsune_core::signing::signing_keys(path.as_deref()))).await
}

/// Essaie de signer avec les réglages du dépôt (le programme peut demander la phrase de
/// passe par son propre dialogue : jamais par Gitsune).
#[tauri::command]
pub async fn test_signing(path: String) -> CmdResult<()> {
    blocking(move || gitsune_core::signing::test_signing(&path)).await
}

/* ── Sources partagées (hooks et skills d'équipe) ─────────────────────────── */

#[tauri::command]
pub async fn sources_info(state: State<'_, AppState>) -> CmdResult<SourcesInfo> {
    let store = state.sources.clone();
    blocking(move || Ok(store.info())).await
}

/// Ajoute une source (clone ou copie dans le cache de l'application).
#[tauri::command]
pub async fn add_source(state: State<'_, AppState>, input: NewSource) -> CmdResult<SourcesInfo> {
    let store = state.sources.clone();
    let creds = credentials(&state, input.account_id.clone());
    blocking(move || store.add(&input, &creds)).await
}

#[tauri::command]
pub async fn set_source_options(
    state: State<'_, AppState>,
    id: String,
    options: SourceOptions,
) -> CmdResult<SourcesInfo> {
    // Source qui ne sert plus aux hooks : ses hooks ne sont plus les hooks globaux.
    let no_hooks = options.scope.is_some_and(|scope| !scope.hooks());
    if no_hooks && state.global_hooks.get().source.as_deref() == Some(id.as_str()) {
        state.global_hooks.update(|g| {
            g.dir = None;
            g.source = None;
        })?;
    }
    let store = state.sources.clone();
    blocking(move || store.set_options(&id, &options)).await
}

/// Retire une source ; si ses hooks servaient de hooks globaux, plus de dossier global.
#[tauri::command]
pub async fn remove_source(state: State<'_, AppState>, id: String) -> CmdResult<SourcesInfo> {
    if state.global_hooks.get().source.as_deref() == Some(id.as_str()) {
        state.global_hooks.update(|g| {
            g.dir = None;
            g.source = None;
        })?;
    }
    let store = state.sources.clone();
    blocking(move || store.remove(&id)).await
}

/// Vérifie une source (ou toutes) ; applique d'office si sa politique est automatique.
#[tauri::command]
pub async fn check_sources(
    state: State<'_, AppState>,
    id: Option<String>,
) -> CmdResult<SourcesCheck> {
    let store = state.sources.clone();
    let accounts = state.accounts.clone();
    blocking(move || {
        let creds_for = |s: &sources::Source| -> Box<dyn gitsune_core::CredentialProvider> {
            Box::new(AppCredentials::new(accounts.clone(), s.account_id.clone()))
        };
        store.check(id.as_deref(), &creds_for)
    })
    .await
}

#[tauri::command]
pub async fn update_source(state: State<'_, AppState>, id: String) -> CmdResult<SourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.update(&id)).await
}

#[tauri::command]
pub async fn rollback_source(state: State<'_, AppState>, id: String) -> CmdResult<SourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.rollback(&id)).await
}

/// Branches d'une source Git (copie locale), pour choisir celle à suivre.
#[tauri::command]
pub async fn source_branches(state: State<'_, AppState>, id: String) -> CmdResult<Vec<String>> {
    let store = state.sources.clone();
    blocking(move || store.branches(&id)).await
}

/// Copie modifiée sur place d'une skill : la garder (`keep`) ou la remplacer.
#[tauri::command]
pub async fn resolve_source_skill(
    state: State<'_, AppState>,
    id: String,
    skill: String,
    target: SkillTarget,
    keep: bool,
) -> CmdResult<SourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.resolve(&id, &skill, target, keep)).await
}

#[tauri::command(async)]
pub fn set_sources_check_hours(state: State<'_, AppState>, hours: u32) -> CmdResult<SourcesInfo> {
    state.sources.set_check_hours(hours)
}

/// Hooks globaux fournis par une source (`None` : plus de source). Le dossier global
/// pointe vers la copie locale : mettre la source à jour met les hooks à jour.
#[tauri::command(async)]
pub fn use_source_hooks(
    state: State<'_, AppState>,
    id: Option<String>,
) -> CmdResult<GlobalHooksInfo> {
    let global = match id {
        Some(id) => {
            let dir = state.sources.hooks_dir(&id)?;
            // Code exécuté à chaque commit de tous les dépôts : ses mises à jour sont
            // proposées, jamais appliquées d'office (une source ajoutée sans hooks était en
            // « automatique »). L'utilisateur peut y revenir dans ses options.
            if state.sources.source(&id)?.policy == sources::UpdatePolicy::Auto {
                state.sources.set_options(
                    &id,
                    &sources::SourceOptions {
                        policy: Some(sources::UpdatePolicy::Prompt),
                        ..Default::default()
                    },
                )?;
            }
            state.global_hooks.update(|g| {
                g.dir = Some(dir.to_string_lossy().into_owned());
                g.source = Some(id);
            })?
        }
        None => state.global_hooks.update(|g| {
            if g.source.is_some() {
                g.dir = None;
                g.source = None;
            }
        })?,
    };
    Ok(hooks::global_hooks_info(&global))
}

/// Skills déployées dans les dossiers de l'utilisateur (valables dans tous les dépôts).
#[tauri::command(async)]
pub fn global_skills(state: State<'_, AppState>) -> CmdResult<Vec<sources::GlobalSkill>> {
    Ok(state.sources.global_skills())
}

/* ── Registre des dépôts ──────────────────────────────────────────────────── */

/* ── Transfert des réglages (export et import, voir src/lib/settingsTransfer.ts) ── */

/// Remotes, branche et paramètres propres de chaque dépôt, lus en parallèle.
#[tauri::command]
pub async fn repo_snapshots(
    paths: Vec<String>,
) -> CmdResult<Vec<gitsune_core::transfer::RepoSnapshot>> {
    blocking(move || Ok(gitsune_core::transfer::snapshots(&paths))).await
}

/// Exporte les réglages : emplacement choisi dans le dialogue natif d'enregistrement
/// (`None` : annulé) ; l'interface ne donne jamais de chemin.
#[tauri::command]
pub async fn save_settings_file(
    app: AppHandle,
    content: String,
    file_name: String,
    title: String,
    filter: String,
) -> CmdResult<Option<String>> {
    blocking(move || {
        crate::programs::save_settings_file(&app, &content, &file_name, &title, &filter)
    })
    .await
}

/// Fichier de réglages à importer, choisi dans le dialogue natif d'ouverture.
#[derive(serde::Serialize)]
pub struct SettingsFile {
    pub path: String,
    pub content: String,
}

#[tauri::command]
pub async fn open_settings_file(
    app: AppHandle,
    title: String,
    filter: String,
) -> CmdResult<Option<SettingsFile>> {
    blocking(move || {
        Ok(crate::programs::open_settings_file(&app, &title, &filter)?
            .map(|(path, content)| SettingsFile { path, content }))
    })
    .await
}

/// Programmes approuvés (affichage dans les Réglages).
#[tauri::command]
pub fn programs(state: State<'_, AppState>) -> crate::programs::Programs {
    state.programs.get()
}

/// Environnement d'affichage (session Bureau à distance, taille du texte du système…).
/// Hors du fil de l'interface : sous Linux, la taille du texte est lue par `gsettings`.
#[tauri::command]
pub async fn display_info() -> CmdResult<crate::display::DisplayInfo> {
    blocking(|| Ok(crate::display::display_info())).await
}

/// Taille de l'interface (Réglages › Apparence) : zoom de la vue web qui appelle, comme
/// Ctrl+ dans un navigateur (tout grandit, mises en page et listes comprises).
#[tauri::command]
pub fn set_ui_zoom(webview: tauri::Webview, scale: f64) -> CmdResult<()> {
    let scale = crate::display::normalize_scale(Some(scale));
    webview.set_zoom(scale).map_err(|e| err!(Task).detail(e))
}

/// Nouvelle commande du terminal : confirmée dans un dialogue natif (`false` : refusée).
#[tauri::command]
pub async fn set_terminal_command(
    app: AppHandle,
    state: State<'_, AppState>,
    command: String,
) -> CmdResult<bool> {
    let store = state.programs.clone();
    blocking(move || store.set_terminal(&app, &command)).await
}

/// Nouvel outil de fusion : confirmé dans un dialogue natif (`false` : refusé).
#[tauri::command]
pub async fn set_merge_tool(
    app: AppHandle,
    state: State<'_, AppState>,
    tool: Option<gitsune_core::merge_tool::MergeTool>,
) -> CmdResult<bool> {
    let store = state.programs.clone();
    blocking(move || store.set_merge_tool(&app, tool)).await
}

/// Ouvre un fichier ou un dossier avec le système ; jamais un exécutable.
#[tauri::command]
pub async fn open_path(path: String) -> CmdResult<()> {
    blocking(move || crate::programs::open_path(&path)).await
}

/// Montre un fichier dans le gestionnaire de fichiers.
#[tauri::command]
pub async fn reveal_path(path: String) -> CmdResult<()> {
    blocking(move || crate::programs::reveal_path(&path)).await
}

/// Registre des dépôts (`None` : pas encore créé).
#[tauri::command]
pub async fn registry_load(
    state: State<'_, AppState>,
) -> CmdResult<Option<gitsune_core::registry::Registry>> {
    let file = state.registry.clone();
    blocking(move || gitsune_core::registry::load(&file)).await
}

/// Enregistre le registre (identifiants attribués, copie dans chaque dépôt modifié).
#[tauri::command]
pub async fn registry_save(
    state: State<'_, AppState>,
    registry: gitsune_core::registry::Registry,
) -> CmdResult<()> {
    let file = state.registry.clone();
    blocking(move || gitsune_core::registry::save(&file, registry).map(|_| ())).await
}

/// Dépôts déplacés ou à rétablir parmi `paths` (reconnus à leur identifiant).
#[tauri::command]
pub async fn registry_relink(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> CmdResult<Vec<gitsune_core::registry::Relink>> {
    let file = state.registry.clone();
    blocking(move || gitsune_core::registry::relink(&file, &paths)).await
}

/* ── Serveur MCP ─────────────────────────────────────────────────────────── */

/// Serveur MCP : activé ou non, et commande qui le lance (à donner aux assistants).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInfo {
    pub enabled: bool,
    /// Outils d'écriture activés (confirmés dans Gitsune).
    pub write_tools: bool,
    pub command: String,
    pub args: Vec<String>,
    pub tools: Vec<String>,
    pub write_tool_names: Vec<String>,
}

#[tauri::command]
pub async fn mcp_info(state: State<'_, AppState>) -> CmdResult<McpInfo> {
    // AppImage : l'exécutable est dans un dossier monté le temps du lancement ; c'est le
    // fichier .AppImage lui-même qu'il faut lancer.
    let command = std::env::var("APPIMAGE")
        .ok()
        .filter(|p| !p.is_empty())
        .or_else(|| {
            std::env::current_exe()
                .ok()
                .map(|p| p.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| "gitsune".into());
    let settings = gitsune_core::mcp::settings(&state.mcp_settings);
    Ok(McpInfo {
        enabled: settings.enabled,
        write_tools: settings.write_tools,
        command,
        args: vec!["--mcp".into()],
        tools: gitsune_core::mcp::tool_names().into_iter().collect(),
        write_tool_names: gitsune_core::mcp::write_tool_names().into_iter().collect(),
    })
}

/// Réglages du serveur MCP (`mcp.json`, lu par `gitsune --mcp`) ; le pont des outils
/// d'écriture est publié ou retiré en conséquence.
#[tauri::command]
pub async fn set_mcp_settings(
    state: State<'_, AppState>,
    enabled: bool,
    write_tools: bool,
) -> CmdResult<()> {
    let file = state.mcp_settings.clone();
    blocking(move || {
        gitsune_core::mcp::save_settings(
            &file,
            gitsune_core::mcp::McpSettings {
                enabled,
                write_tools,
            },
        )
    })
    .await?;
    if let Some(bridge) = &state.mcp_bridge {
        bridge.publish(enabled && write_tools && !crate::kit::ai_policy().disabled);
    }
    Ok(())
}

/// Réponse de l'interface à une demande d'un outil MCP d'écriture : faite ou non, et ce que
/// l'utilisateur a vu.
#[tauri::command]
pub async fn mcp_reply(
    state: State<'_, AppState>,
    id: String,
    ok: bool,
    message: String,
) -> CmdResult<()> {
    if let Some(bridge) = &state.mcp_bridge {
        bridge.answer(&id, gitsune_core::mcp_bridge::BridgeReply { ok, message });
    }
    Ok(())
}

/* ── Skills personnelles (~/.claude/skills, ~/.copilot/skills, ~/.agents/skills) ── */

#[tauri::command]
pub async fn personal_skills(
    state: State<'_, AppState>,
) -> CmdResult<Vec<gitsune_core::personal_skills::PersonalSkill>> {
    let store = state.sources.clone();
    blocking(move || Ok(gitsune_core::personal_skills::list_skills(&store))).await
}

#[tauri::command]
pub async fn read_personal_skill(
    state: State<'_, AppState>,
    target: sources::SkillTarget,
    name: String,
) -> CmdResult<String> {
    let store = state.sources.clone();
    blocking(move || gitsune_core::personal_skills::read_skill(&store, target, &name)).await
}

#[tauri::command]
pub async fn write_personal_skill(
    state: State<'_, AppState>,
    target: sources::SkillTarget,
    name: String,
    content: String,
) -> CmdResult<()> {
    let store = state.sources.clone();
    blocking(move || gitsune_core::personal_skills::write_skill(&store, target, &name, &content))
        .await
}

#[tauri::command]
pub async fn delete_personal_skill(
    state: State<'_, AppState>,
    target: sources::SkillTarget,
    name: String,
) -> CmdResult<()> {
    let store = state.sources.clone();
    blocking(move || gitsune_core::personal_skills::delete_skill(&store, target, &name)).await
}

/* ── Sources partagées dans un dépôt (skills, hooks, blocs d'instructions) ── */

/// Éléments de sources déployés dans le dépôt, et ce que les sources proposent.
#[tauri::command]
pub async fn repo_sources(
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<repo_sources::RepoSourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.repo_sources(&path)).await
}

#[tauri::command]
pub async fn deploy_to_repo(
    state: State<'_, AppState>,
    path: String,
    input: repo_sources::RepoDeployInput,
) -> CmdResult<repo_sources::RepoSourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.deploy_to_repo(&path, &input)).await
}

/// Applique les mises à jour (`keys` absent : toutes) ; `force` réécrit même un élément
/// modifié dans le dépôt (« Prendre la nouvelle version »).
#[tauri::command]
pub async fn update_repo_deployments(
    state: State<'_, AppState>,
    path: String,
    keys: Option<Vec<repo_sources::RepoDeploymentKey>>,
    force: bool,
) -> CmdResult<repo_sources::RepoUpdateReport> {
    let store = state.sources.clone();
    blocking(move || store.update_repo(&path, keys.as_deref(), force)).await
}

#[tauri::command]
pub async fn resolve_repo_deployment(
    state: State<'_, AppState>,
    path: String,
    key: repo_sources::RepoDeploymentKey,
    keep: bool,
) -> CmdResult<repo_sources::RepoSourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.resolve_repo(&path, &key, keep)).await
}

#[tauri::command]
pub async fn ignore_repo_source_version(
    state: State<'_, AppState>,
    path: String,
    source_id: String,
) -> CmdResult<repo_sources::RepoSourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.ignore_repo_version(&path, &source_id)).await
}

#[tauri::command]
pub async fn remove_repo_deployment(
    state: State<'_, AppState>,
    path: String,
    key: repo_sources::RepoDeploymentKey,
) -> CmdResult<repo_sources::RepoSourcesInfo> {
    let store = state.sources.clone();
    blocking(move || store.remove_from_repo(&path, &key)).await
}

/// Fichiers d'un élément en conflit : contenu actuel et nouvelle version.
#[tauri::command]
pub async fn repo_deployment_conflict(
    state: State<'_, AppState>,
    path: String,
    key: repo_sources::RepoDeploymentKey,
) -> CmdResult<Vec<repo_sources::SourceConflictFile>> {
    let store = state.sources.clone();
    blocking(move || store.repo_conflict(&path, &key)).await
}

/// Après une mise à jour de source : copies locales rafraîchies, mises à jour à proposer.
#[tauri::command]
pub async fn refresh_repos_sources(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> CmdResult<Vec<repo_sources::RepoSourcesSummary>> {
    let store = state.sources.clone();
    blocking(move || Ok(store.refresh_repos(&paths))).await
}

/* ── Règles de déploiement par espace de travail (vue « Déploiements ») ────── */

#[tauri::command]
pub async fn deploy_rules(
    state: State<'_, AppState>,
) -> CmdResult<Vec<gitsune_core::deploy_rules::DeployRule>> {
    let store = state.sources.clone();
    blocking(move || Ok(store.deploy_rules())).await
}

/// Enregistre la règle d'une source pour un espace (une règle vide est retirée).
#[tauri::command]
pub async fn set_deploy_rule(
    state: State<'_, AppState>,
    rule: gitsune_core::deploy_rules::DeployRule,
) -> CmdResult<Vec<gitsune_core::deploy_rules::DeployRule>> {
    let store = state.sources.clone();
    blocking(move || store.set_deploy_rule(rule)).await
}

/// Ce que les règles changeraient dans chaque dépôt (lecture seule).
#[tauri::command]
pub async fn deploy_plan(
    state: State<'_, AppState>,
    source_id: String,
    requests: Vec<gitsune_core::deploy_rules::PlanRequest>,
) -> CmdResult<Vec<gitsune_core::deploy_rules::RepoPlan>> {
    let store = state.sources.clone();
    blocking(move || Ok(store.deploy_plan(&source_id, &requests))).await
}

#[tauri::command]
pub async fn apply_deploy_plan(
    state: State<'_, AppState>,
    plans: Vec<gitsune_core::deploy_rules::RepoPlan>,
) -> CmdResult<Vec<gitsune_core::deploy_rules::RepoApplyResult>> {
    let store = state.sources.clone();
    blocking(move || store.apply_deploy_plan(&plans)).await
}

/* ── Terminal ─────────────────────────────────────────────────────────────── */

/// Ouvre un terminal dans le dossier du dépôt (`admin` : élevé, Windows seulement) :
/// celui du profil `profile` (détecté par le moteur), sinon le terminal par défaut.
#[tauri::command]
pub async fn open_terminal(
    state: State<'_, AppState>,
    path: String,
    admin: bool,
    profile: Option<String>,
) -> CmdResult<()> {
    // Commande approuvée côté moteur (confirmation native), jamais fournie par l'interface.
    let command = state.programs.get().terminal.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        crate::terminal::open(&path, admin, &command, profile.as_deref())
    })
    .await
    .map_err(|e| err!(CommandFailed, "terminal").detail(e.to_string()))?
}

/// Terminaux et shells installés (détectés une fois : vswhere, PATH…).
#[tauri::command]
pub async fn terminal_profiles() -> CmdResult<Vec<crate::terminal::TerminalProfile>> {
    blocking(|| Ok(crate::terminal::profiles())).await
}

/// Scripts du dépôt : package.json et fichiers de script, à la racine ou aussi dans les
/// sous-dossiers (`scan` : options du dépôt).
#[tauri::command]
pub async fn repo_scripts(
    path: String,
    scan: crate::scripts::Scan,
) -> CmdResult<crate::scripts::RepoScripts> {
    blocking(move || {
        crate::scripts::scan(
            std::path::Path::new(&path),
            scan,
            crate::terminal::current_os(),
        )
    })
    .await
}

/// Exécute le script `name` du package.json du dossier `dir` du dépôt (vide : la racine)
/// dans un terminal ouvert dans ce dossier (`profile` : profil, sinon le shell par défaut ;
/// `admin` : élevé, invite UAC ou `sudo`). Le moteur relit le fichier ; un script nouveau ou
/// changé est d'abord autorisé dans un dialogue natif (`false` : refusé).
#[tauri::command]
pub async fn run_package_script(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    dir: String,
    name: String,
    profile: Option<String>,
    admin: bool,
) -> CmdResult<bool> {
    let store = state.programs.clone();
    blocking(move || {
        let repo = std::path::Path::new(&path);
        let package =
            crate::scripts::read(repo, &dir)?.ok_or_else(|| err!(PathNotFound, "package.json"))?;
        // Autorisé avec `pre…` et `post…`, que le gestionnaire de paquets lance avec lui.
        let command = crate::scripts::approved_command(&package.scripts, &name)
            .ok_or_else(|| err!(CommandFailed, name.clone()))?;
        if !store.allow_package_script(&app, &path, &package.dir, &name, &command)? {
            return Ok(false);
        }
        let folder = crate::scripts::resolve(repo, &dir)?;
        crate::terminal::run_in(
            &folder.to_string_lossy(),
            profile.as_deref(),
            admin,
            |shell| crate::scripts::run_line(package.manager, &name, shell),
        )?;
        log::info!("script « {name} » lancé");
        Ok(true)
    })
    .await
}

/* ── README ───────────────────────────────────────────────────────────────── */

/// README du dépôt (ordre de GitHub : `.github`, racine, `docs`), ou le Markdown `file`
/// qu'il cite ; `None` : pas de README.
#[tauri::command]
pub async fn readme(
    path: String,
    file: Option<String>,
) -> CmdResult<Option<gitsune_core::readme::ReadmeFile>> {
    blocking(move || match file {
        Some(file) => gitsune_core::readme::read_markdown(&path, &file).map(Some),
        None => gitsune_core::readme::find_readme(&path),
    })
    .await
}

/// Image du dépôt citée par un README, en adresse `data:` (5 Mo au plus, images seulement).
#[tauri::command]
pub async fn repo_image(path: String, file: String) -> CmdResult<String> {
    use base64::Engine;
    blocking(move || {
        let (mime, bytes) = gitsune_core::readme::read_image(&path, &file)?;
        Ok(format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ))
    })
    .await
}

/// Commande copiée d'un README, au plus (un bloc de README, pas un script entier).
const README_COMMAND_MAX: usize = 8_000;

/// Exécute une commande tirée du README `readme` dans un terminal ouvert à la racine du dépôt
/// (`profile` : profil, sinon le shell par défaut). Elle vient du dépôt : un dialogue natif
/// montre d'abord le texte exact à exécuter, à chaque fois (`false` : refusé).
#[tauri::command]
pub async fn run_readme_command(
    app: AppHandle,
    path: String,
    readme: String,
    command: String,
    profile: Option<String>,
) -> CmdResult<bool> {
    blocking(move || {
        let command = command.trim().to_string();
        if command.is_empty() || command.len() > README_COMMAND_MAX || command.contains('\0') {
            return Err(err!(CommandFailed, readme.clone()));
        }
        let accepted = crate::programs::ask(
            &app,
            "Exécuter une commande du README",
            &format!(
                "Gitsune va exécuter dans un terminal, à la racine du dépôt :\n{path}\n\ncette commande tirée de {readme} :\n\n{command}\n\nElle vient du dépôt : ne l'autorisez que si vous la comprenez et faites confiance à son auteur."
            ),
        );
        if !accepted {
            return Ok(false);
        }
        crate::terminal::run_in(&path, profile.as_deref(), false, |_| Ok(command.clone()))?;
        log::info!("commande du README « {readme} » lancée dans {path}");
        Ok(true)
    })
    .await
}

/// Exécute le fichier de script `file` (chemin relatif au dépôt) par son interpréteur, dans
/// un terminal ouvert dans son dossier (`profile` : profil, sinon le shell par défaut ;
/// `admin` : élevé, invite UAC ou `sudo`). Le moteur relit le fichier ; un fichier nouveau
/// ou changé est d'abord autorisé dans un dialogue natif qui en montre le début (`false` :
/// refusé).
#[tauri::command]
pub async fn run_script_file(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    file: String,
    profile: Option<String>,
    admin: bool,
) -> CmdResult<bool> {
    let store = state.programs.clone();
    blocking(move || {
        let os = crate::terminal::current_os();
        let full = crate::scripts::resolve(std::path::Path::new(&path), &file)?;
        let name = full
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let kind =
            crate::scripts::kind_of(&name, os).ok_or_else(|| err!(CommandFailed, file.clone()))?;
        let meta = std::fs::metadata(&full)?;
        if !meta.is_file() || meta.len() > crate::scripts::SCRIPT_MAX {
            return Err(err!(CommandFailed, file.clone()));
        }
        let content = String::from_utf8_lossy(&std::fs::read(&full)?).into_owned();
        let shown = file.trim_matches('/').to_string();
        if !store.allow_script_file(&app, &path, &shown, &content)? {
            return Ok(false);
        }
        let folder = full
            .parent()
            .ok_or_else(|| err!(PathNotFound, file.clone()))?
            .to_string_lossy()
            .into_owned();
        crate::terminal::run_in(&folder, profile.as_deref(), admin, |shell| {
            crate::scripts::file_line(os, kind, &full.to_string_lossy(), &shown, shell)
        })?;
        log::info!("fichier de script « {shown} » lancé");
        Ok(true)
    })
    .await
}

/// Ajoute ou modifie une commande personnalisée : un script nouveau ou changé est confirmé
/// dans un dialogue natif (`false` : refusé).
#[tauri::command]
pub async fn set_custom_command(
    app: AppHandle,
    state: State<'_, AppState>,
    command: crate::programs::CustomCommand,
) -> CmdResult<bool> {
    let store = state.programs.clone();
    blocking(move || store.set_command(&app, command)).await
}

/// Retire une commande personnalisée.
#[tauri::command]
pub async fn delete_custom_command(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let store = state.programs.clone();
    blocking(move || store.delete_command(&id)).await
}

/// Exécute la commande personnalisée `id` (approuvée) dans un terminal, dans le dépôt
/// (élevé si la commande le demande : invite UAC ou `sudo`).
#[tauri::command]
pub async fn run_custom_command(
    state: State<'_, AppState>,
    path: String,
    id: String,
) -> CmdResult<()> {
    let command = state
        .programs
        .command(&id)
        .ok_or_else(|| err!(ProgramNotApproved, id.clone()))?;
    // Commande d'un autre dépôt : jamais lancée ici.
    if command.repo.as_deref().is_some_and(|r| r != path) {
        return Err(err!(ProgramNotApproved, command.name));
    }
    blocking(move || {
        crate::terminal::run_in(&path, command.profile.as_deref(), command.admin, |_| {
            Ok(command.script.clone())
        })?;
        log::info!("commande « {} » lancée", command.name);
        Ok(())
    })
    .await
}

/* ── Sécurité (GitHub Advanced Security, SARIF) ─────────────────────────────── */

/// Hébergeur GitHub, compte et jeton du dépôt pour la vue Sécurité (erreur `unsupported…`
/// pour un autre hébergeur : GitHub Advanced Security n'existe que chez GitHub).
async fn security_session(
    state: &AppState,
    path: String,
    account_id: Option<String>,
) -> CmdResult<(HostedRepo, Account, String)> {
    let (hosted, account, token) = issue_session(state, path, account_id).await?;
    if hosted.provider != ProviderKind::Github {
        return Err(providers::unsupported(hosted.provider));
    }
    Ok((hosted, account, token))
}

/// Alertes code scanning de `reference` (`refs/heads/…`, `refs/pull/42/merge`), sinon de la
/// branche par défaut : ouvertes, ou corrigées sur cette référence (`alert_state`).
#[tauri::command]
pub async fn code_scanning_alerts(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    reference: Option<String>,
    alert_state: Option<providers::github_security::CodeAlertState>,
) -> CmdResult<bestiaire_connectors::github::CodeScanningAlertList> {
    let (hosted, account, token) = security_session(&state, path, account_id).await?;
    providers::github_security::code_scanning_alerts(
        &account,
        &token,
        &hosted,
        reference.as_deref(),
        alert_state.unwrap_or_default(),
    )
    .await
}

/// Dependency review : dépendances ajoutées ou retirées de la branche `base` à `head`.
#[tauri::command]
pub async fn dependency_review(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    base: String,
    head: String,
) -> CmdResult<bestiaire_connectors::github::DependencyReview> {
    let (hosted, account, token) = security_session(&state, path, account_id).await?;
    providers::github_security::dependency_review(&account, &token, &hosted, &base, &head).await
}

/// Artefacts de GitHub Actions encore téléchargeables de la branche `branch`.
#[tauri::command]
pub async fn branch_artifacts(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    branch: String,
) -> CmdResult<bestiaire_connectors::github::ArtifactList> {
    let (hosted, account, token) = security_session(&state, path, account_id).await?;
    providers::github_security::branch_artifacts(&account, &token, &hosted, &branch).await
}

/// Rapport des fichiers SARIF de l'artefact `id` (nommé `name`).
#[tauri::command]
pub async fn artifact_sarif(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    id: u64,
    name: String,
) -> CmdResult<bestiaire_analysis::sarif::SarifReport> {
    let (hosted, account, token) = security_session(&state, path, account_id).await?;
    providers::github_security::artifact_sarif(&account, &token, &hosted, id, name).await
}

/// Détail d'une alerte code scanning (aide de la règle comprise).
#[tauri::command]
pub async fn code_scanning_alert(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    number: u64,
) -> CmdResult<bestiaire_connectors::github::CodeScanningAlert> {
    let (hosted, account, token) = security_session(&state, path, account_id).await?;
    providers::github_security::code_scanning_alert(&account, &token, &hosted, number).await
}

/// Alertes ouvertes Dependabot ou secret scanning (`kind`).
#[tauri::command]
pub async fn security_alerts(
    state: State<'_, AppState>,
    path: String,
    account_id: Option<String>,
    kind: bestiaire_connectors::github::AlertKind,
) -> CmdResult<bestiaire_connectors::github::SecurityAlertList> {
    let (hosted, account, token) = security_session(&state, path, account_id).await?;
    providers::github_security::security_alerts(&account, &token, &hosted, kind).await
}

/// État public de l'hébergeur `source` (page de statut, sans compte).
#[tauri::command]
pub async fn host_status(
    source: bestiaire_connectors::status::StatusSource,
) -> CmdResult<bestiaire_connectors::status::HostStatus> {
    providers::host_status::host_status(source).await
}

/// Rapport d'un fichier SARIF (`.sarif` ou `.json`).
#[tauri::command]
pub async fn read_sarif(file: String) -> CmdResult<bestiaire_analysis::sarif::SarifReport> {
    blocking(move || crate::sarif::read_report(std::path::Path::new(&file))).await
}

/* ── Aides IA ─────────────────────────────────────────────────────────────── */
//
// Transport, clés et Copilot CLI : service `bestiaire_ai::Ai` du kit (`kit::ai`) ; ces
// commandes ne font que transmettre, et construire la consigne (`crate::ai`).

/// Événement des aides IA : morceau de texte reçu pour la demande `op_id`.
pub const AI: &str = "gitsune://ai";

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AiChunk {
    op_id: String,
    text: String,
}

/// Fournisseurs configurés : clés présentes (sans jamais renvoyer les clés elles-mêmes).
#[tauri::command]
pub async fn ai_status(state: State<'_, AppState>) -> CmdResult<bestiaire_ai::KeyStatus> {
    let ai = state.ai.clone();
    blocking(move || ai.key_status().map_err(crate::kit::ai_error)).await
}

/// Enregistre la clé d'API d'un fournisseur dans le trousseau (vide ou `None` : la
/// supprime).
#[tauri::command]
pub async fn set_ai_key(
    state: State<'_, AppState>,
    provider: bestiaire_ai::Provider,
    key: Option<String>,
) -> CmdResult<()> {
    let ai = state.ai.clone();
    blocking(move || {
        ai.set_key(provider, key.as_deref())
            .map_err(crate::kit::ai_error)
    })
    .await
}

/// Vérifie la clé saisie (`key`) ou, à défaut, celle du trousseau.
#[tauri::command]
pub async fn ai_check(
    state: State<'_, AppState>,
    provider: bestiaire_ai::Provider,
    key: Option<String>,
) -> CmdResult<()> {
    state
        .ai
        .check(provider, key)
        .await
        .map_err(crate::kit::ai_error)
}

/// Modèles du serveur local `endpoint`, ou d'un point d'accès compatible OpenAI
/// (`provider`, avec la clé saisie `key` ou, à défaut, celle du trousseau) : sert aussi à
/// vérifier qu'il répond (et que la clé est acceptée).
#[tauri::command]
pub async fn ai_local_models(
    state: State<'_, AppState>,
    endpoint: String,
    provider: Option<bestiaire_ai::Provider>,
    key: Option<String>,
) -> CmdResult<Vec<String>> {
    let provider = match provider {
        Some(bestiaire_ai::Provider::Compatible) => bestiaire_ai::Provider::Compatible,
        _ => bestiaire_ai::Provider::Local,
    };
    let target = bestiaire_ai::Target::new(provider, "").endpoint(endpoint);
    state
        .ai
        .models(&target, key)
        .await
        .map_err(crate::kit::ai_error)
}

/// Envoie une demande au modèle avec la clé du trousseau : le texte part en flux vers
/// l'interface (`gitsune://ai`), la demande s'annule par `ai_cancel`.
async fn ai_stream(
    app: &AppHandle,
    state: &AppState,
    target: &bestiaire_ai::Target,
    prompt: &bestiaire_ai::Prompt,
    op_id: String,
) -> CmdResult<bestiaire_ai::AiText> {
    let emit = {
        let app = app.clone();
        let op_id = op_id.clone();
        move |text: &str| {
            let _ = app.emit(
                AI,
                AiChunk {
                    op_id: op_id.clone(),
                    text: text.to_string(),
                },
            );
        }
    };
    state
        .ai
        .complete(&op_id, target, prompt, emit)
        .await
        .map_err(crate::kit::ai_error)
}

/// Réponse portant sur un diff, et les fichiers de ce diff résumés faute de place.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAnswer {
    #[serde(flatten)]
    pub text: bestiaire_ai::AiText,
    pub truncated: Vec<String>,
}

/// Rédige un message de commit pour les changements indexés ; le texte arrive en flux
/// (`gitsune://ai`), la demande s'annule par `ai_cancel`.
#[tauri::command]
pub async fn ai_commit_message(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::CommitMessageRequest,
    op_id: String,
) -> CmdResult<AiAnswer> {
    let path = request.path.clone();
    let budget = request.target.provider.input_budget();
    let (patch, recent) = blocking(move || {
        let patch = gitsune_core::assist::staged_patch(&path, budget)?;
        let recent = gitsune_core::assist::recent_subjects(&path, 10)?;
        Ok((patch, recent))
    })
    .await?;
    if patch.files == 0 {
        return Err(err!(NothingToCommit));
    }
    let prompt = crate::ai::commit_message_prompt(&request, &recent, &patch);
    let text = ai_stream(&app, &state, &request.target, &prompt, op_id).await?;
    Ok(AiAnswer {
        text,
        truncated: patch.truncated,
    })
}

/// Explique un commit (message et diff) ; le texte arrive en flux (`gitsune://ai`).
#[tauri::command]
pub async fn ai_explain_commit(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::RepoRequest,
    op_id: String,
) -> CmdResult<AiAnswer> {
    let path = request.path.clone();
    let budget = request.target.provider.input_budget();
    let id = request.commit.clone().unwrap_or_else(|| "HEAD".into());
    let commit = blocking(move || gitsune_core::assist::commit_patch(&path, &id, budget)).await?;
    let prompt = crate::ai::explain_commit_prompt(&request, &commit);
    let text = ai_stream(&app, &state, &request.target, &prompt, op_id).await?;
    Ok(AiAnswer {
        text,
        truncated: commit.patch.truncated,
    })
}

/// Explique une branche (commits propres, diff depuis l'ancêtre commun avec sa base) ; le
/// texte arrive en flux (`gitsune://ai`).
#[tauri::command]
pub async fn ai_explain_branch(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::RepoRequest,
    op_id: String,
) -> CmdResult<AiAnswer> {
    let path = request.path.clone();
    let budget = request.target.provider.input_budget();
    let branch = request.branch.clone().unwrap_or_else(|| "HEAD".into());
    let base = request.base.clone();
    let context = blocking(move || {
        gitsune_core::assist::branch_context(&path, &branch, base.as_deref(), budget)
    })
    .await?;
    let prompt = crate::ai::explain_branch_prompt(&request, &context);
    let text = ai_stream(&app, &state, &request.target, &prompt, op_id).await?;
    Ok(AiAnswer {
        text,
        truncated: context.patch.truncated,
    })
}

/// Relit le diff indexé avant le commit ; le texte arrive en flux (`gitsune://ai`).
#[tauri::command]
pub async fn ai_review(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::RepoRequest,
    op_id: String,
) -> CmdResult<AiAnswer> {
    let path = request.path.clone();
    let budget = request.target.provider.input_budget();
    let patch = blocking(move || gitsune_core::assist::staged_patch(&path, budget)).await?;
    if patch.files == 0 {
        return Err(err!(NothingToCommit));
    }
    let prompt = crate::ai::review_prompt(&request, &patch);
    let text = ai_stream(&app, &state, &request.target, &prompt, op_id).await?;
    Ok(AiAnswer {
        text,
        truncated: patch.truncated,
    })
}

/// Relit une pull request : remarques localisées et synthèse, en JSON (voir
/// `pr_review_prompt`) ; le texte arrive en flux (`gitsune://ai`). Rien n'est publié.
#[tauri::command]
pub async fn ai_review_pr(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::PrReviewRequest,
    op_id: String,
) -> CmdResult<AiAnswer> {
    if request.files.is_empty() {
        return Err(err!(NothingToCommit));
    }
    let (prompt, truncated) = crate::ai::pr_review_prompt(&request);
    let text = ai_stream(&app, &state, &request.target, &prompt, op_id).await?;
    Ok(AiAnswer { text, truncated })
}

/// Propositions de résolution des conflits d'un fichier, et nombre de conflits omis faute
/// de place.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConflicts {
    #[serde(flatten)]
    pub text: bestiaire_ai::AiText,
    pub omitted: usize,
}

/// Propose une résolution pour chaque conflit d'un fichier (rien n'est écrit : l'interface
/// les présente comme un choix de plus) ; le texte arrive en flux (`gitsune://ai`).
#[tauri::command]
pub async fn ai_resolve_conflicts(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::ConflictsRequest,
    op_id: String,
) -> CmdResult<AiConflicts> {
    let (prompt, omitted) = crate::ai::conflicts_prompt(&request);
    let text = ai_stream(&app, &state, &request.target, &prompt, op_id).await?;
    Ok(AiConflicts { text, omitted })
}

/// Script d'un hook global écrit (ou modifié) par l'IA d'après une description ; le texte
/// arrive aussi par l'événement [`AI`]. Rien n'est enregistré : l'interface le propose.
#[tauri::command]
pub async fn ai_hook_script(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::HookScriptRequest,
    op_id: String,
) -> CmdResult<bestiaire_ai::AiText> {
    let prompt = crate::ai::hook_script_prompt(&request);
    ai_stream(&app, &state, &request.target, &prompt, op_id).await
}

/// Rédige (ou modifie) un fichier d'assistant (skill, instructions…) ; le texte arrive en
/// flux (`gitsune://ai`). Rien n'est enregistré : l'interface le propose dans l'éditeur.
#[tauri::command]
pub async fn ai_assistant_file(
    app: AppHandle,
    state: State<'_, AppState>,
    request: crate::ai::AssistantFileRequest,
    op_id: String,
) -> CmdResult<bestiaire_ai::AiText> {
    let prompt = crate::ai::assistant_file_prompt(&request);
    ai_stream(&app, &state, &request.target, &prompt, op_id).await
}

/// GitHub Copilot CLI : installée ou non, sa version et sa connexion.
#[tauri::command]
pub async fn copilot_status() -> CmdResult<bestiaire_ai::copilot::CopilotStatus> {
    tauri::async_runtime::spawn_blocking(bestiaire_ai::copilot::status)
        .await
        .map_err(|e| err!(Task).detail(e.to_string()))
}

/// Événement : code à saisir sur GitHub pour connecter Copilot CLI.
const COPILOT_CODE: &str = "gitsune://copilot-code";

/// Connecte GitHub Copilot CLI au compte GitHub par code : le code affiché par la CLI est
/// transmis à l'interface (événement `COPILOT_CODE`), qui le montre avec la page où le saisir.
#[tauri::command]
pub async fn copilot_login(app: AppHandle) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        bestiaire_ai::copilot::login(|code| {
            let _ = app.emit(COPILOT_CODE, code);
        })
        .map_err(crate::kit::ai_error)
    })
    .await
    .map_err(|e| err!(Task).detail(e.to_string()))?
}

/// Annule la connexion de Copilot CLI en cours.
#[tauri::command]
pub fn copilot_login_cancel() {
    bestiaire_ai::copilot::cancel_login();
}

/// Interrompt une demande IA en cours (le texte déjà reçu est gardé).
#[tauri::command]
pub fn ai_cancel(state: State<'_, AppState>, op_id: String) {
    state.ai.cancel(&op_id);
}

/* Assistant : agents de code locaux (Copilot CLI, Claude Code), voir assistant.rs */

/// Agents pris en charge : installés ou non, version.
#[tauri::command]
pub async fn assistant_agents() -> CmdResult<Vec<bestiaire_agents::AgentStatus>> {
    blocking(|| {
        Ok(vec![
            bestiaire_agents::status(bestiaire_agents::AgentKind::Copilot),
            bestiaire_agents::status(bestiaire_agents::AgentKind::Claude),
        ])
    })
    .await
}

/// Fils de l'assistant d'un dépôt, les plus récents d'abord.
#[tauri::command]
pub async fn assistant_threads(
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<Vec<crate::assistant::AssistantThread>> {
    let assistant = state.assistant.clone();
    blocking(move || Ok(assistant.threads(&path))).await
}

/// Historique d'un fil.
#[tauri::command]
pub async fn assistant_transcript(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
) -> CmdResult<Vec<crate::assistant::ThreadEntry>> {
    let assistant = state.assistant.clone();
    blocking(move || assistant.transcript(&path, &thread_id)).await
}

/// Nouveau fil : worktree (si `isolate`), puis première demande à l'agent.
#[tauri::command]
pub async fn assistant_start(
    state: State<'_, AppState>,
    path: String,
    agent: bestiaire_agents::AgentKind,
    prompt: String,
    skills: Vec<crate::assistant::SkillRef>,
    isolate: bool,
    permission_mode: Option<crate::assistant::PermissionMode>,
) -> CmdResult<crate::assistant::AssistantThread> {
    // Règle du poste vérifiée avant tout : ni worktree ni agent si elle l'interdit.
    crate::kit::check_agents(crate::kit::ai_policy())?;
    let assistant = state.assistant.clone();
    let (repo, text) = (path.clone(), prompt.clone());
    let mode = permission_mode.unwrap_or_default();
    let thread = blocking(move || assistant.create(&repo, agent, &text, isolate, mode)).await?;
    state.assistant.send(&path, &thread.id, &prompt, &skills)
}

/// Demande suivante sur un fil (l'agent est relancé au besoin, sa session reprise).
#[tauri::command]
pub async fn assistant_send(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
    prompt: String,
    skills: Vec<crate::assistant::SkillRef>,
) -> CmdResult<crate::assistant::AssistantThread> {
    crate::kit::check_agents(crate::kit::ai_policy())?;
    state.assistant.send(&path, &thread_id, &prompt, &skills)
}

/// Règle du poste pour l'IA (`GITSUNE_AI`) : l'interface masque ce qu'elle interdit, le moteur
/// le refuse de toute façon.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPolicy {
    /// Toutes les fonctions IA coupées.
    pub disabled: bool,
    /// Modèle local seulement (ni agents de code, ni services en ligne).
    pub local_only: bool,
    pub variable: &'static str,
}

#[tauri::command]
pub fn ai_policy() -> AiPolicy {
    let policy = crate::kit::ai_policy();
    AiPolicy {
        disabled: policy.disabled,
        local_only: policy.local_only,
        variable: crate::kit::AI_POLICY_VARIABLE,
    }
}

/// Réponse à une demande d'autorisation de l'agent.
#[tauri::command]
pub async fn assistant_permission(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
    request_id: String,
    option_id: String,
) -> CmdResult<()> {
    state
        .assistant
        .respond(&path, &thread_id, &request_id, &option_id)
}

/// Mode d'autorisation d'un fil : les demandes qu'il couvre sont acceptées d'office, y
/// compris celles déjà en attente.
#[tauri::command]
pub async fn assistant_permission_mode(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
    mode: crate::assistant::PermissionMode,
) -> CmdResult<crate::assistant::AssistantThread> {
    state.assistant.set_permission_mode(&path, &thread_id, mode)
}

/// Interrompt le tour en cours d'un fil.
#[tauri::command]
pub async fn assistant_cancel(state: State<'_, AppState>, thread_id: String) -> CmdResult<()> {
    state.assistant.cancel(&thread_id);
    Ok(())
}

/// Arrête l'agent d'un fil.
#[tauri::command]
pub async fn assistant_stop(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
) -> CmdResult<()> {
    state.assistant.stop(&path, &thread_id);
    Ok(())
}

/// Supprime un fil (et son worktree si demandé).
#[tauri::command]
pub async fn assistant_delete(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
    remove_worktree: bool,
    discard: bool,
) -> CmdResult<()> {
    let assistant = state.assistant.clone();
    blocking(move || assistant.delete(&path, &thread_id, remove_worktree, discard)).await
}

/// Travail laissé par l'agent dans le worktree d'un fil (fichiers modifiés, commits).
#[tauri::command]
pub async fn assistant_work(
    state: State<'_, AppState>,
    path: String,
    thread_id: String,
) -> CmdResult<crate::assistant::AssistantWork> {
    let assistant = state.assistant.clone();
    blocking(move || assistant.work(&path, &thread_id)).await
}
