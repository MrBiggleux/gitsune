import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { homeDir, join } from '@tauri-apps/api/path';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { EngineError } from '../../i18n/errors';
import {
  type ArtifactList,
  type CodeScanningAlert,
  type CodeScanningAlertList,
  type DependencyReview,
  type HostStatus,
  type ReadmeFile,
  type SarifReport,
  type SecurityAlertList,
  type StashOutcome,
  DEFAULT_DIFF_OPTIONS,
  type AiChunk,
  type AssistantUpdate,
  type McpRequest,
  type CopilotDeviceCode,
  type DisplayInfo,
  type LogLevel,
  type RepoScripts,
  type RevFile,
  type RebaseTodo,
  type InteractiveResult,
  type RevTree,
  type TreeFiles,
  type ProgressEvent,
  type RepoChange,
  type TerminalProfile,
} from '../types';
import type { Backend } from './index';

/**
 * Moteur Rust, par les commandes Tauri (`src-tauri/src/commands.rs`). Tauri convertit les
 * noms d'arguments camelCase en snake_case côté Rust. Chaque échec de commande, et la
 * durée des opérations qui modifient un dépôt, sont notés dans le journal de l'application
 * (`commandLog`).
 */
const call =
  <T>(command: string) =>
  async (args?: Record<string, unknown>) => {
    const started = performance.now();
    try {
      const result = await invoke<T>(command, args);
      if (LOGGED_OPERATIONS.has(command)) logCommand('info', command, args, started, 'réussi');
      return result;
    } catch (error) {
      logCommand('error', command, args, started, describeForLog(error));
      throw error;
    }
  };

/** Opérations Git dont le résumé (durée, résultat) est noté même en cas de succès. */
const LOGGED_OPERATIONS = new Set([
  'clone',
  'fetch',
  'pull',
  'push',
  'lfs_pull',
  'merge',
  'rebase',
  'cherry_pick',
  'revert',
  'reset',
  'checkout',
  'checkout_commit',
  'commit',
  'continue_operation',
  'abort_operation',
  'skip_rebase_step',
  'stash_save',
  'stash_apply',
]);

// Garde locale plutôt que `isEngineError` (i18n/errors) : ce module est chargé par un
// `await import` depuis lib/backend/index.ts ; s'il dépendait du code commun de
// l'application, qui attend ce chargement, les deux s'attendraient et l'interface ne
// démarrerait pas (page blanche dans l'application de bureau). `scripts/check-bundle.mjs`
// le vérifie à chaque build.
const isEngineError = (error: unknown): error is EngineError =>
  typeof error === 'object' && error !== null && typeof (error as EngineError).code === 'string';

/** Erreur du moteur pour le journal : code, sujet et détail (nettoyés côté Rust). */
function describeForLog(error: unknown) {
  if (isEngineError(error)) {
    return [error.code, error.subject && `(${error.subject})`, error.detail && `: ${error.detail}`]
      .filter(Boolean)
      .join(' ');
  }
  return error instanceof Error ? error.message : String(error);
}

function logCommand(
  level: LogLevel,
  command: string,
  args: Record<string, unknown> | undefined,
  started: number,
  outcome: string,
) {
  if (command === 'log_frontend') return;
  const path = typeof args?.path === 'string' ? ` [${args.path}]` : '';
  const ms = Math.round(performance.now() - started);
  void invoke('log_frontend', {
    level,
    message: `commande ${command}${path} : ${outcome} (${ms} ms)`,
  }).catch(() => undefined);
}

export const tauriBackend: Backend = {
  kind: 'tauri',

  async pickFolder(title) {
    const result = await open({ directory: true, multiple: false, title });
    return typeof result === 'string' ? result : null;
  },
  async pickSarifFile(title) {
    const result = await open({
      multiple: false,
      directory: false,
      title,
      filters: [{ name: 'SARIF', extensions: ['sarif', 'json'] }],
    });
    return typeof result === 'string' ? result : null;
  },
  codeScanningAlerts: (path, accountId, reference, state) =>
    call<CodeScanningAlertList>('code_scanning_alerts')({
      path,
      accountId: accountId ?? null,
      reference,
      alertState: state ?? null,
    }),
  codeScanningAlert: (path, accountId, number) =>
    call<CodeScanningAlert>('code_scanning_alert')({ path, accountId: accountId ?? null, number }),
  securityAlerts: (path, accountId, kind) =>
    call<SecurityAlertList>('security_alerts')({ path, accountId: accountId ?? null, kind }),
  readSarif: (file) => call<SarifReport>('read_sarif')({ file }),
  hostStatus: (source) => call<HostStatus>('host_status')({ source }),
  dependencyReview: (path, accountId, base, head) =>
    call<DependencyReview>('dependency_review')({
      path,
      accountId: accountId ?? null,
      base,
      head,
    }),
  branchArtifacts: (path, accountId, branch) =>
    call<ArtifactList>('branch_artifacts')({ path, accountId: accountId ?? null, branch }),
  artifactSarif: (path, accountId, id, name) =>
    call<SarifReport>('artifact_sarif')({ path, accountId: accountId ?? null, id, name }),
  openPath: (path) => call<void>('open_path')({ path }),
  revealPath: (path) => call<void>('reveal_path')({ path }),
  openTerminal: (path, admin, profile) =>
    call<void>('open_terminal')({ path, admin, profile: profile ?? null }),
  terminalProfiles: call<TerminalProfile[]>('terminal_profiles'),
  repoScripts: (path, scan) => call<RepoScripts>('repo_scripts')({ path, scan }),
  treeEntries: (path, rev, dir) => call<RevTree>('tree_entries')({ path, rev, dir }),
  treeFiles: (path, rev) => call<TreeFiles>('tree_files')({ path, rev }),
  fileAt: (path, rev, file) => call<RevFile>('file_at')({ path, rev, file }),
  runPackageScript: (path, dir, name, profile, admin) =>
    call<boolean>('run_package_script')({ path, dir, name, profile, admin }),
  runScriptFile: (path, file, profile, admin) =>
    call<boolean>('run_script_file')({ path, file, profile, admin }),
  readme: (path, file) => call<ReadmeFile | null>('readme')({ path, file: file ?? null }),
  repoImage: (path, file) => call<string>('repo_image')({ path, file }),
  runReadmeCommand: (path, readme, command, profile) =>
    call<boolean>('run_readme_command')({ path, readme, command, profile }),
  setCustomCommand: (command) => call<boolean>('set_custom_command')({ command }),
  deleteCustomCommand: (id) => call<void>('delete_custom_command')({ id }),
  runCustomCommand: (path, id) => call<void>('run_custom_command')({ path, id }),
  programs: () => call<never>('programs')(),
  displayInfo: () => call<DisplayInfo>('display_info')(),
  setUiZoom: (scale) => call<void>('set_ui_zoom')({ scale }),
  setTerminalCommand: (command) => call<boolean>('set_terminal_command')({ command }),
  setMergeTool: (tool) => call<boolean>('set_merge_tool')({ tool }),
  openUrl: (url) => openUrl(url),
  defaultCloneDir: () => call<string>('default_clone_dir')(),
  takeLinks: () => call<string[]>('take_links')(),
  onLinks(listener) {
    const unlisten = listen('gitsune://links', () => listener());
    return () => void unlisten.then((f) => f());
  },
  onFileDrop(listener) {
    // `over` (position du pointeur) n'est pas relayé : l'interface n'en a pas besoin.
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === 'enter') listener({ kind: 'enter', count: payload.paths.length });
      else if (payload.type === 'leave') listener({ kind: 'leave' });
      else if (payload.type === 'drop') listener({ kind: 'drop', paths: payload.paths });
    });
    return () => void unlisten.then((f) => f());
  },
  setLinkHandlers: (enabled) => call<void>('set_link_handlers')({ enabled }),
  setJumpList: (list) => call<void>('set_jump_list')({ list }),
  readClipboard: () => call<string | null>('read_clipboard')(),
  writeClipboard: (text) => call<void>('write_clipboard')({ text }),
  async pickPublicKey(title) {
    const defaultPath = await homeDir()
      .then((home) => join(home, '.ssh'))
      .catch(() => undefined);
    const result = await open({
      multiple: false,
      title,
      defaultPath,
      filters: [{ name: 'Clé publique SSH', extensions: ['pub'] }],
    });
    return typeof result === 'string' ? result : null;
  },
  logFrontend: (level, message) => invoke<void>('log_frontend', { level, message }),
  logDir: () => call<string | null>('log_dir')(),

  openRepo: (path, options) => call<never>('open_repo')({ path, counts: options?.counts ?? true }),
  initRepo: (path) => call<never>('init_repo')({ path }),
  refs: (path) => call<never>('refs')({ path }),
  log: (path, options) => call<never>('log')({ path, options }),
  commitDetail: (path, id, options) =>
    call<never>('commit_detail')({ path, id, lineStats: options?.lineStats ?? true }),
  diff: (path, target, options = DEFAULT_DIFF_OPTIONS) =>
    call<never>('diff')({ path, target, options }),
  fileBlob: (path, target, side) => call<never>('file_blob')({ path, target, side }),
  status: (path, options) => call<never>('status')({ path, lineStats: options?.lineStats ?? true }),
  watch: (path) => call<void>('watch')({ path }),
  unwatch: (path) => call<void>('unwatch')({ path }),

  stage: (path, files) => call<void>('stage')({ path, files }),
  unstage: (path, files) => call<void>('unstage')({ path, files }),
  discard: (path, files) => call<void>('discard')({ path, files }),
  stageHunk: (path, file, hunk, staged, options = DEFAULT_DIFF_OPTIONS) =>
    call<void>('stage_hunk')({ path, file, hunk, staged, options }),
  discardHunk: (path, file, hunk, options = DEFAULT_DIFF_OPTIONS) =>
    call<void>('discard_hunk')({ path, file, hunk, options }),
  stageLines: (path, file, staged, lines, options = DEFAULT_DIFF_OPTIONS) =>
    call<void>('stage_lines')({ path, file, staged, lines, options }),
  discardLines: (path, file, lines, options = DEFAULT_DIFF_OPTIONS) =>
    call<void>('discard_lines')({ path, file, lines, options }),
  myWork: (paths, emails) => call<never>('my_work')({ paths, emails }),
  myPullRequests: () => call<never>('my_pull_requests')(),
  worktrees: (path) => call<never>('worktrees')({ path }),
  addWorktree: (path, worktree) => call<never>('add_worktree')({ path, worktree }),
  removeWorktree: (path, name, force) => call<void>('remove_worktree')({ path, name, force }),
  lockWorktree: (path, name, locked, reason) =>
    call<void>('lock_worktree')({ path, name, locked, reason }),
  pruneWorktrees: (path) => call<never>('prune_worktrees')({ path }),
  blame: (path, file, rev) => call<never>('blame')({ path, file, rev }),
  fileHistory: (path, file, from, limit, follow) =>
    call<never>('file_history')({ path, file, from, limit, follow }),
  lineHistory: (path, file, line, rev) => call<never>('line_history')({ path, file, line, rev }),
  commitPullRequest: (path, sha, accountId) =>
    call<never>('commit_pull_request')({ path, sha, accountId }),
  commit: (path, message, amend, noVerify) =>
    call<string>('commit')({ path, message, amend, noVerify: noVerify ?? false }),
  hooksInfo: (path) => call<never>('hooks_info')({ path }),
  linkHooks: (path, folder) => call<void>('link_hooks')({ path, folder }),
  copyHooks: (path, folder, overwrite) => call<never>('copy_hooks')({ path, folder, overwrite }),
  unsetHooksPath: (path) => call<void>('unset_hooks_path')({ path }),
  removeHook: (path, name) => call<void>('remove_hook')({ path, name }),
  trustRepository: (path) => call<void>('trust_repository')({ path }),
  globalHooksInfo: () => call<never>('global_hooks_info')({}),
  setGlobalHooksDir: (dir) => call<never>('set_global_hooks_dir')({ dir }),
  defaultGlobalHooksDir: () => call<never>('default_global_hooks_dir')({}),
  setGlobalHookEnabled: (name, enabled) =>
    call<never>('set_global_hook_enabled')({ name, enabled }),
  readGlobalHook: (name) => call<never>('read_global_hook')({ name }),
  writeGlobalHook: (name, content) => call<never>('write_global_hook')({ name, content }),
  deleteGlobalHook: (name) => call<never>('delete_global_hook')({ name }),
  setUseGlobalHooks: (path, enabled) => call<void>('set_use_global_hooks')({ path, enabled }),
  useSourceHooks: (id) => call<never>('use_source_hooks')({ id }),
  sourcesInfo: () => call<never>('sources_info')({}),
  addSource: (input) => call<never>('add_source')({ input }),
  setSourceOptions: (id, options) => call<never>('set_source_options')({ id, options }),
  removeSource: (id) => call<never>('remove_source')({ id }),
  checkSources: (id) => call<never>('check_sources')({ id }),
  updateSource: (id) => call<never>('update_source')({ id }),
  rollbackSource: (id) => call<never>('rollback_source')({ id }),
  sourceBranches: (id) => call<never>('source_branches')({ id }),
  resolveSourceSkill: (id, skill, target, keep) =>
    call<never>('resolve_source_skill')({ id, skill, target, keep }),
  setSourcesCheckHours: (hours) => call<never>('set_sources_check_hours')({ hours }),
  globalSkills: () => call<never>('global_skills')({}),
  repoSources: (path) => call<never>('repo_sources')({ path }),
  deployToRepo: (path, input) => call<never>('deploy_to_repo')({ path, input }),
  updateRepoDeployments: (path, keys, force) =>
    call<never>('update_repo_deployments')({ path, keys, force }),
  resolveRepoDeployment: (path, key, keep) =>
    call<never>('resolve_repo_deployment')({ path, key, keep }),
  ignoreRepoSourceVersion: (path, sourceId) =>
    call<never>('ignore_repo_source_version')({ path, sourceId }),
  removeRepoDeployment: (path, key) => call<never>('remove_repo_deployment')({ path, key }),
  repoDeploymentConflict: (path, key) => call<never>('repo_deployment_conflict')({ path, key }),
  refreshReposSources: (paths) => call<never>('refresh_repos_sources')({ paths }),
  deployRules: () => call<never>('deploy_rules')(),
  setDeployRule: (rule) => call<never>('set_deploy_rule')({ rule }),
  deployPlan: (sourceId, requests) => call<never>('deploy_plan')({ sourceId, requests }),
  applyDeployPlan: (plans) => call<never>('apply_deploy_plan')({ plans }),
  setHookEnabled: (path, name, enabled) => call<void>('set_hook_enabled')({ path, name, enabled }),
  headMessage: (path) => call<string>('head_message')({ path }),

  checkout: (path, ref) => call<void>('checkout')({ path, reference: ref }),
  checkoutCommit: (path, id) => call<void>('checkout_commit')({ path, id }),
  createBranch: (path, name, from, checkout) =>
    call<void>('create_branch')({ path, name, from, checkout }),
  deleteBranch: (path, name, force) => call<void>('delete_branch')({ path, name, force }),
  renameBranch: (path, from, to) => call<void>('rename_branch')({ path, from, to }),
  setUpstream: (path, branch, upstream) => call<void>('set_upstream')({ path, branch, upstream }),
  mergeStates: (path, branches, into) => call<never>('merge_states')({ path, branches, into }),
  merge: (path, ref, options) => call<never>('merge')({ path, reference: ref, options }),
  interactiveRebaseTodo: (path, from) =>
    call<RebaseTodo>('interactive_rebase_todo')({ path, from }),
  interactiveRebase: (path, base, head, steps, noVerify) =>
    call<InteractiveResult>('interactive_rebase')({ path, base, head, steps, noVerify }),
  rebase: (path, onto, noVerify) =>
    call<never>('rebase')({ path, onto, noVerify: noVerify ?? false }),
  cherryPick: (path, id) => call<never>('cherry_pick')({ path, id }),
  revert: (path, id) => call<never>('revert')({ path, id }),
  reset: (path, id, mode) => call<void>('reset')({ path, id, mode }),
  createTag: (path, name, target, message) =>
    call<void>('create_tag')({ path, name, target, message }),
  deleteTag: (path, name) => call<void>('delete_tag')({ path, name }),

  continueOperation: (path, message, noVerify) =>
    call<never>('continue_operation')({ path, message, noVerify: noVerify ?? false }),
  abortOperation: (path) => call<void>('abort_operation')({ path }),
  skipRebaseStep: (path) => call<never>('skip_rebase_step')({ path }),
  conflicts: (path) => call<never>('conflicts')({ path }),
  resolveConflict: (path, file, content) => call<void>('resolve_conflict')({ path, file, content }),
  resolveWith: (path, file, side) => call<void>('resolve_with')({ path, file, side }),
  mergeTools: () => call<never>('merge_tools')(),
  runMergeTool: (path, file) => call<never>('run_merge_tool')({ path, file }),

  stashes: (path) => call<never>('stashes')({ path }),
  stashSave: (path, message, includeUntracked, keep = false) =>
    call<StashOutcome>('stash_save')({ path, message, includeUntracked, keep }),
  stashApply: (path, index, pop) => call<never>('stash_apply')({ path, index, pop }),
  stashDrop: (path, index) => call<void>('stash_drop')({ path, index }),
  brokenRefs: (path) => call<never>('broken_refs')({ path }),
  removeBrokenRefs: (path, names) => call<never>('remove_broken_refs')({ path, names }),

  addRemote: (path, name, url) => call<void>('add_remote')({ path, name, url }),
  verifyRemote: (path, url, accountId) =>
    call<never>('verify_remote')({ path, url, accountId: accountId ?? null }),
  removeRemote: (path, name) => call<void>('remove_remote')({ path, name }),
  updateRemote: (path, name, newName, url, pushUrl) =>
    call<void>('update_remote')({ path, name, newName, url, pushUrl }),
  setPrimaryRemote: (path, name) => call<void>('set_primary_remote')({ path, name }),
  aiFiles: (path) => call<never>('ai_files')({ path }),
  jiraSetToken: (siteId, baseUrl, token) =>
    call<void>('jira_set_token')({ siteId, baseUrl, token }),
  jiraHasToken: (siteId) => call<boolean>('jira_has_token')({ siteId }),
  jiraTest: (site) => call<never>('jira_test')({ site }),
  jiraIssues: (site, keys) => call<never>('jira_issues')({ site, keys }),
  jiraMyIssues: (site) => call<never>('jira_my_issues')({ site }),
  compare: (path, from, to, mode) => call<never>('compare')({ path, from, to, mode }),
  comparePatch: (path, from, to, mode, files) =>
    call<string>('compare_patch')({ path, from, to, mode, files }),
  saveComparePatch: (path, from, to, mode, files, fileName, title) =>
    call<never>('save_compare_patch')({ path, from, to, mode, files, fileName, title }),
  checkoutFiles: (path, rev, files) => call<void>('checkout_files')({ path, rev, files }),
  trackedFilesWith: (path, suffix) => call<string[]>('tracked_files_with')({ path, suffix }),
  readRepoFile: (path, rel) => call<string>('read_repo_file')({ path, rel }),
  writeRepoFile: (path, rel, content) => call<void>('write_repo_file')({ path, rel, content }),
  deleteRepoFile: (path, rel) => call<void>('delete_repo_file')({ path, rel }),
  readIgnore: (path, target) => call<string>('read_ignore')({ path, target }),
  writeIgnore: (path, target, content) => call<void>('write_ignore')({ path, target, content }),
  appendIgnore: (path, target, rules) => call<number>('append_ignore')({ path, target, rules }),
  ignorePreview: (path, rules) => call<never>('ignore_preview')({ path, rules }),
  readAttributes: (path, target) => call<string>('read_attributes')({ path, target }),
  writeAttributes: (path, target, content) =>
    call<void>('write_attributes')({ path, target, content }),
  attributesPreview: (path, content, probe) =>
    call<never>('attributes_preview')({ path, content, probe }),
  renormalize: (path) => call<number>('renormalize')({ path }),
  untrack: (path, files) => call<void>('untrack')({ path, files }),
  fetch: (path, options, opId) => call<void>('fetch')({ path, options, opId }),
  pull: (path, options, opId) => call<never>('pull')({ path, options, opId }),
  push: (path, options, opId) => call<void>('push')({ path, options, opId }),
  deleteRemoteTag: (path, remote, tag, accountId) =>
    call<boolean>('delete_remote_tag')({ path, remote, tag, accountId }),
  deleteRemoteBranch: (path, remote, branch, accountId) =>
    call<void>('delete_remote_branch')({ path, remote, branch, accountId }),
  clone: (options, opId) => call<string>('clone')({ options, opId }),
  submodules: (path) => call<never>('submodules')({ path }),
  submoduleUpdate: (path, names, accountId, submoduleAccounts, opId) =>
    call<void>('submodule_update')({ path, names, accountId, submoduleAccounts, opId }),
  submoduleAdd: (path, url, subPath, branch, accountId, opId) =>
    call<void>('submodule_add')({ path, url, subPath, branch, accountId, opId }),
  submoduleRemove: (path, name) => call<void>('submodule_remove')({ path, name }),
  submoduleSync: (path) => call<void>('submodule_sync')({ path }),
  onProgress(listener) {
    const unlisten = listen<ProgressEvent>('gitsune://progress', (e) => listener(e.payload));
    return () => void unlisten.then((f) => f());
  },
  aiStatus: () => call<never>('ai_status')(),
  setAiKey: (provider, key) => call<void>('set_ai_key')({ provider, key }),
  aiCheck: (provider, key) => call<void>('ai_check')({ provider, key }),
  aiLocalModels: (endpoint, provider, key) =>
    call<never>('ai_local_models')({ endpoint, provider: provider ?? null, key: key ?? null }),
  copilotStatus: () => call<never>('copilot_status')(),
  async copilotLogin(onCode) {
    // Écoute posée avant de lancer la connexion : le code arrive pendant la commande.
    const unlisten = await listen<CopilotDeviceCode>('gitsune://copilot-code', (e) =>
      onCode(e.payload),
    );
    try {
      await call<void>('copilot_login')();
    } finally {
      unlisten();
    }
  },
  copilotLoginCancel: () => call<void>('copilot_login_cancel')(),
  aiCommitMessage: (request, opId) => call<never>('ai_commit_message')({ request, opId }),
  aiHookScript: (request, opId) => call<never>('ai_hook_script')({ request, opId }),
  aiAssistantFile: (request, opId) => call<never>('ai_assistant_file')({ request, opId }),
  repoSnapshots: (paths) => call<never>('repo_snapshots')({ paths }),
  homeDir: () => homeDir(),
  // Dialogues ouverts par le moteur : l'interface ne choisit jamais le chemin écrit ou lu.
  saveSettingsFile: (content, fileName, title) =>
    call<never>('save_settings_file')({
      content,
      fileName,
      title: title ?? '',
      filter: 'Réglages de Gitsune',
    }),
  openSettingsFile: (title) =>
    call<never>('open_settings_file')({ title: title ?? '', filter: 'Réglages de Gitsune' }),
  registryLoad: () => call<never>('registry_load')(),
  registrySave: (registry) => call<void>('registry_save')({ registry }),
  registryRelink: (paths) => call<never>('registry_relink')({ paths }),
  agentTasks: (path, accountId) => call<never>('agent_tasks')({ path, accountId }),
  agentTask: (path, accountId, id) => call<never>('agent_task')({ path, accountId, id }),
  startAgentTask: (path, accountId, task) =>
    call<never>('start_agent_task')({ path, accountId, task }),
  claudeStatus: () => call<never>('claude_status')(),
  claudeSessions: (path) => call<never>('claude_sessions')({ path }),
  startClaudeSession: (path, prompt, done) =>
    call<void>('start_claude_session')({ path, prompt, done }),
  mcpInfo: () => call<never>('mcp_info')(),
  setMcpSettings: (enabled, writeTools) => call<void>('set_mcp_settings')({ enabled, writeTools }),
  onMcpRequest(listener) {
    const unlisten = listen<McpRequest>('gitsune://mcp-request', (e) => listener(e.payload));
    return () => void unlisten.then((f) => f());
  },
  mcpReply: (id, ok, message) => call<void>('mcp_reply')({ id, ok, message }),
  personalSkills: () => call<never>('personal_skills')(),
  readPersonalSkill: (target, name) => call<never>('read_personal_skill')({ target, name }),
  writePersonalSkill: (target, name, content) =>
    call<void>('write_personal_skill')({ target, name, content }),
  deletePersonalSkill: (target, name) => call<void>('delete_personal_skill')({ target, name }),
  aiExplainCommit: (request, opId) => call<never>('ai_explain_commit')({ request, opId }),
  aiReview: (request, opId) => call<never>('ai_review')({ request, opId }),
  aiReviewPr: (request, opId) => call<never>('ai_review_pr')({ request, opId }),
  aiExplainBranch: (request, opId) => call<never>('ai_explain_branch')({ request, opId }),
  aiResolveConflicts: (request, opId) => call<never>('ai_resolve_conflicts')({ request, opId }),
  aiCancel: (opId) => call<void>('ai_cancel')({ opId }),
  assistantAgents: () => call<never>('assistant_agents')(),
  aiPolicy: () => call<never>('ai_policy')(),
  assistantThreads: (path) => call<never>('assistant_threads')({ path }),
  assistantTranscript: (path, threadId) => call<never>('assistant_transcript')({ path, threadId }),
  assistantStart: (path, agent, prompt, skills, isolate, permissionMode) =>
    call<never>('assistant_start')({ path, agent, prompt, skills, isolate, permissionMode }),
  assistantPermissionMode: (path, threadId, mode) =>
    call<never>('assistant_permission_mode')({ path, threadId, mode }),
  assistantSend: (path, threadId, prompt, skills) =>
    call<never>('assistant_send')({ path, threadId, prompt, skills }),
  assistantPermission: (path, threadId, requestId, optionId) =>
    call<void>('assistant_permission')({ path, threadId, requestId, optionId }),
  assistantCancel: (threadId) => call<void>('assistant_cancel')({ threadId }),
  assistantStop: (path, threadId) => call<void>('assistant_stop')({ path, threadId }),
  assistantDelete: (path, threadId, removeWorktree, discard) =>
    call<void>('assistant_delete')({ path, threadId, removeWorktree, discard }),
  assistantWork: (path, threadId) => call<never>('assistant_work')({ path, threadId }),
  onAssistant(listener) {
    const unlisten = listen<AssistantUpdate>('gitsune://assistant', (e) => listener(e.payload));
    return () => void unlisten.then((f) => f());
  },
  onAiChunk(listener) {
    const unlisten = listen<AiChunk>('gitsune://ai', (e) => listener(e.payload));
    return () => void unlisten.then((f) => f());
  },
  onRepoChanged(listener) {
    const unlisten = listen<RepoChange>('gitsune://repo-changed', (e) => listener(e.payload));
    return () => void unlisten.then((f) => f());
  },

  flowConfig: (path) => call<never>('flow_config')({ path }),
  flowInit: (path, config) => call<never>('flow_init')({ path, config }),
  flowDisable: (path) => call<void>('flow_disable')({ path }),
  flowStart: (path, kind, name) => call<string>('flow_start')({ path, kind, name }),
  flowFinish: (path, kind, name, options) =>
    call<never>('flow_finish')({ path, kind, name, options }),
  lfsInfo: (path) => call<never>('lfs_info')({ path }),
  externalGitInfo: () => call<never>('external_git_info')({}),
  lfsStatus: (path) => call<never>('lfs_status')({ path }),
  lfsInstall: (path) => call<void>('lfs_install')({ path }),
  lfsPrune: (path) => call<number>('lfs_prune')({ path }),
  lfsConvert: (path) => call<number>('lfs_convert')({ path }),
  lfsTrack: (path, pattern) => call<never>('lfs_track')({ path, pattern }),
  lfsUntrack: (path, pattern) => call<never>('lfs_untrack')({ path, pattern }),
  lfsPull: (path, accountId) => call<void>('lfs_pull')({ path, accountId }),

  accounts: () => call<never>('accounts')(),
  saveAccount: (input) => call<never>('save_account')({ input }),
  deleteAccount: (id) => call<void>('delete_account')({ id }),
  setDefaultAccount: (id, isDefault) => call<void>('set_default_account')({ id, isDefault }),
  checkAccount: (id) => call<never>('check_account')({ id }),
  checkAccountInput: (input) => call<never>('check_account_input')({ input }),
  checkUpdate: (prerelease, language) => call<never>('check_update')({ prerelease, language }),
  downloadUpdate: (version, opId) => call<void>('download_update')({ version, opId }),
  installUpdate: () => call<void>('install_update')(),
  entraStart: (organization) => call<never>('entra_start')({ organization }),
  entraWait: (flowId, organization) => call<never>('entra_wait')({ flowId, organization }),
  entraCancel: (flowId) => call<void>('entra_cancel')({ flowId }),
  githubDeviceAvailable: () => call<boolean>('github_device_available')({}),
  githubDeviceStart: (host) => call<never>('github_device_start')({ host }),
  githubDeviceWait: (flowId) => call<never>('github_device_wait')({ flowId }),
  githubDeviceCancel: (flowId) => call<void>('github_device_cancel')({ flowId }),
  remoteRepos: (accountId, all) => call<never>('remote_repos')({ accountId, all: !!all }),
  setAccountRepoFilter: (id, filter) => call<never>('set_account_repo_filter')({ id, filter }),
  findClone: (paths, target) => call<never>('find_clone')({ paths, target }),
  orgOwners: (accountId) => call<never>('org_owners')({ accountId }),
  orgRepos: (accountId, owner) => call<never>('org_repos')({ accountId, owner }),
  orgPullRequests: (accountId, owner, repos) =>
    call<never>('org_pull_requests')({ accountId, owner, repos }),
  pullRequests: (path, accountId, filter = 'open', options) =>
    call<never>('pull_requests')({ path, accountId, filter, light: options?.light ?? false }),
  prDetail: (path, number, accountId) => call<never>('pr_detail')({ path, accountId, number }),
  prSubmitReview: (path, number, review, accountId) =>
    call<void>('pr_submit_review')({ path, accountId, number, review }),
  prReply: (path, number, threadId, body, accountId) =>
    call<never>('pr_reply')({ path, accountId, number, threadId, body }),
  prFilePatch: (path, base, head, file) =>
    call<string | null>('pr_file_patch')({ path, base, head, file }),
  prSetFileViewed: (path, prId, file, viewed, accountId) =>
    call<void>('pr_set_file_viewed')({ path, prId, file, viewed, accountId }),
  prResolveThread: (path, number, threadId, resolved, accountId) =>
    call<boolean>('pr_resolve_thread')({ path, accountId, number, threadId, resolved }),
  prComment: (path, number, body, accountId) =>
    call<never>('pr_comment')({ path, accountId, number, body }),
  issues: (path, accountId, query) => call<never>('issues')({ path, accountId, query }),
  issueDetail: (path, number, accountId) =>
    call<never>('issue_detail')({ path, accountId, number }),
  issueMeta: (path, accountId) => call<never>('issue_meta')({ path, accountId }),
  issueTitles: (path, numbers, accountId) =>
    call<never>('issue_titles')({ path, numbers, accountId }),
  createIssue: (path, issue, accountId) => call<never>('create_issue')({ path, accountId, issue }),
  updateIssue: (path, number, update, accountId) =>
    call<never>('update_issue')({ path, accountId, number, update }),
  commentIssue: (path, number, body, accountId) =>
    call<never>('comment_issue')({ path, accountId, number, body }),
  projects: (path, accountId) => call<never>('projects')({ path, accountId }),
  projectBoard: (path, projectId, accountId) =>
    call<never>('project_board')({ path, accountId, projectId }),
  moveProjectItem: (path, target, accountId) =>
    call<void>('move_project_item')({ path, accountId, target }),
  addToProject: (path, projectId, contentId, accountId) =>
    call<string>('add_to_project')({ path, accountId, projectId, contentId }),
  createProject: (path, title, accountId) =>
    call<never>('create_project')({ path, accountId, title }),
  sshKeys: () => call<never>('ssh_keys')(),
  generateSshKey: (name, comment, passphrase) =>
    call<never>('generate_ssh_key')({ name, comment, passphrase }),
  uploadSshKey: (accountId, keyPath, title) =>
    call<void>('upload_ssh_key')({ accountId, keyPath, title }),
  importSshKey: (path) => call<never>('import_ssh_key')({ path }),
  forgetSshKey: (path) => call<void>('forget_ssh_key')({ path }),
  deleteSshKey: (path) => call<never>('delete_ssh_key')({ path }),

  avatars: (path, requests, accountId) => call<never>('avatars')({ path, requests, accountId }),
  scanWorkspace: (path) => call<never>('scan_workspace')({ path }),
  summaries: (paths, counts = true) => call<never>('summaries')({ paths, counts }),
  changeCount: (path) => call<number | null>('change_count')({ path }),
  activity: (paths, emails, days) => call<never>('activity')({ paths, emails, days }),
  repoStats: (path, options) => call<never>('repo_stats')({ path, options }),
  branchStats: (path, options) => call<never>('branch_stats')({ path, options }),
  globalIdentity: () => call<never>('global_identity')(),
  setGlobalIdentity: (identity) => call<void>('set_global_identity')({ identity }),
  repoIdentity: (path) => call<never>('repo_identity')({ path }),
  setRepoIdentity: (path, identity) => call<void>('set_repo_identity')({ path, identity }),
  repoSettings: (path, workspaces) => call<never>('repo_settings')({ path, workspaces }),
  setRepoSettings: (path, settings, workspaces) =>
    call<never>('set_repo_settings')({ path, settings, workspaces }),
  setRepoInherit: (path, inherit, workspaces) =>
    call<never>('set_repo_inherit')({ path, inherit, workspaces }),
  commonRules: () => call<never>('common_rules')(),
  setCommonRules: (rules) => call<never>('set_common_rules')({ rules }),
  workspaceRules: (root) => call<never>('workspace_rules')({ root }),
  setWorkspaceRules: (root, rules) => call<never>('set_workspace_rules')({ root, rules }),
  removeWorkspaceRules: (root) => call<void>('remove_workspace_rules')({ root }),
  signingKeys: (path) => call<never>('signing_keys')({ path }),
  testSigning: (path) => call<void>('test_signing')({ path }),
};
