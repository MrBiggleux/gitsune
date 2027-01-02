import type {
  AgentKind,
  JumpList,
  AgentStatus,
  AiPolicy,
  AssistantEntry,
  AssistantPermissionMode,
  AssistantThread,
  AssistantUpdate,
  AssistantWork,
  SkillRef,
  RepoChange,
  AgentSessionTrace,
  AgentTask,
  AgentTaskDetail,
  AgentTaskList,
  AiChunk,
  McpInfo,
  McpRequest,
  NewAgentTask,
  Registry,
  RegistryRelink,
  AiAnswer,
  AiAssistantFileRequest,
  AiCommitMessageRequest,
  AiConflicts,
  AiConflictsRequest,
  AiHookScriptRequest,
  AiKeyHolder,
  AiKeyedService,
  AiRepoRequest,
  AiStatus,
  BrokenRef,
  CopilotDeviceCode,
  OrgPullRequests,
  OrgRepos,
  CopilotStatus,
  AiText,
  BranchMergeState,
  GlobalSkill,
  MergeToolConfig,
  MergeToolInfo,
  MergeToolResult,
  NewSource,
  PersonalSkill,
  SkillTarget,
  SourceOptions,
  SourcesCheck,
  SourcesInfo,
  GlobalHooksInfo,
  Account,
  IgnorePreview,
  AttributesPreview,
  AttributesTarget,
  AiFiles,
  IgnoreTarget,
  AccountCheck,
  Programs,
  CustomCommand,
  RepoScripts,
  RevFile,
  RebaseTodo,
  TodoStep,
  InteractiveResult,
  RevTree,
  TreeFiles,
  ScriptScan,
  TerminalProfile,
  DisplayInfo,
  UpdateInfo,
  HostedRepo,
  DeviceCode,
  AccountInput,
  ActivityStats,
  AvatarRequest,
  AvatarResult,
  CloneOptions,
  CommitDetail,
  CommitPage,
  ConflictFile,
  CommitPullRequest,
  DiffOptions,
  FileBlame,
  FileHistoryPage,
  LineChange,
  LineRef,
  MyPullRequests,
  NewWorktree,
  RepoWork,
  WorktreeInfo,
  DiffTarget,
  FetchOptions,
  FileBlob,
  FileDiff,
  FileSide,
  FlowConfig,
  CompareMode,
  Comparison,
  JiraIssue,
  JiraSite,
  JiraTest,
  FlowFinishOptions,
  FlowKind,
  Identity,
  Issue,
  IssueComment,
  IssueDetail,
  IssueList,
  IssueMeta,
  IssueQuery,
  IssueTitle,
  IssueUpdate,
  NewIssue,
  ProjectBoard,
  ProjectItemMove,
  ProjectList,
  ProjectSummary,
  ExternalGitInfo,
  LfsInfo,
  LfsStatus,
  LogOptions,
  MergeOptions,
  MergeOutcome,
  PrFilter,
  FileDropEvent,
  ProgressEvent,
  PullOptions,
  PullRequestList,
  PushOptions,
  RebaseOutcome,
  RefInfo,
  RemoteRepo,
  RepoIdentity,
  RepoSettings,
  RepoSettingsInfo,
  RepoSnapshot,
  RemoteCheck,
  SigningKey,
  HooksInfo,
  RepoInfo,
  RepoStats,
  RepoStatsOptions,
  BranchStatsOptions,
  BranchStatsReport,
  RepoSummary,
  ResetMode,
  SshKey,
  StashInfo,
  StashOutcome,
  SubmoduleInfo,
  WorkingStatus,
  WorkspaceScan,
  LogLevel,
  RepoDeployInput,
  RepoDeploymentKey,
  RepoSourcesInfo,
  RepoSourcesSummary,
  DeployRule,
  PlanRequest,
  RepoPlan,
  RepoApplyResult,
  RepoUpdateReport,
  SourceConflictFile,
  AiPrReviewRequest,
  PrComment,
  PrDetail,
  PrEvent,
  ReviewSubmission,
  ArtifactList,
  CodeAlertState,
  CodeScanningAlert,
  CodeScanningAlertList,
  DependencyReview,
  HostStatus,
  ReadmeFile,
  SarifReport,
  StatusSource,
  SecurityAlertList,
} from '../types';

/**
 * Contrat entre l'interface et le moteur. Deux implémentations :
 * - `tauri` : le vrai moteur Rust (libgit2 embarqué), dans l'application de bureau ;
 * - `demo`  : un dépôt simulé en mémoire, pour développer l'interface dans un navigateur.
 *
 * Chaque méthode correspond à une commande Tauri du même nom en snake_case
 * (`src-tauri/src/commands.rs`) ; les arguments sont passés en camelCase.
 * Les opérations réseau prennent un `opId` : leur progression arrive par `onProgress`.
 */
export interface Backend {
  readonly kind: 'tauri' | 'demo';

  /* Fichiers et système */
  pickFolder(title?: string): Promise<string | null>;
  /**
   * Ouvre un fichier ou un dossier avec le système ; un exécutable est refusé
   * (`executableFile`) : le montrer alors avec `revealPath`.
   */
  openPath(path: string): Promise<void>;
  /** Montre un fichier dans le gestionnaire de fichiers, sans l'ouvrir. */
  revealPath(path: string): Promise<void>;
  /**
   * Ouvre un terminal dans le dossier `path` ; `admin` : élevé (Windows) ; `profile` : un
   * des `terminalProfiles` (sinon le terminal par défaut : la commande approuvée côté moteur
   * par `setTerminalCommand`, jamais passée ici).
   */
  openTerminal(path: string, admin: boolean, profile?: string | null): Promise<void>;
  /** Terminaux et shells installés (PowerShell, Visual Studio, Git Bash…). */
  terminalProfiles(): Promise<TerminalProfile[]>;
  /**
   * Scripts du dépôt : package.json et fichiers de script, à la racine ou aussi dans les
   * sous-dossiers (`scan`).
   */
  repoScripts(path: string, scan: ScriptScan): Promise<RepoScripts>;
  /**
   * Exécute le script `name` du package.json du dossier `dir` (relatif au dépôt, vide : la
   * racine) dans un terminal ouvert dans ce dossier (`profile` : sinon le shell par défaut ;
   * `admin` : élevé, invite UAC ou `sudo`). Le moteur relit le fichier ; un script nouveau ou
   * changé est autorisé dans une confirmation native (`false` : refusé).
   */
  runPackageScript(
    path: string,
    dir: string,
    name: string,
    profile: string | null,
    admin: boolean,
  ): Promise<boolean>;
  /**
   * Exécute le fichier de script `file` (relatif au dépôt) par son interpréteur, dans un
   * terminal ouvert dans son dossier (`admin` : élevé, invite UAC ou `sudo`). Un fichier
   * nouveau ou changé est autorisé dans une confirmation native qui en montre le début
   * (`false` : refusé).
   */
  runScriptFile(
    path: string,
    file: string,
    profile: string | null,
    admin: boolean,
  ): Promise<boolean>;
  /** README du dépôt (`.github`, racine, `docs`), ou le Markdown `file` qu'il cite. */
  readme(path: string, file?: string | null): Promise<ReadmeFile | null>;
  /** Image du dépôt citée par un README, en adresse `data:` (5 Mo au plus). */
  repoImage(path: string, file: string): Promise<string>;
  /**
   * Exécute une commande tirée du README `readme` dans un terminal à la racine du dépôt,
   * après un dialogue natif qui en montre le texte exact (`false` : refusée).
   */
  runReadmeCommand(
    path: string,
    readme: string,
    command: string,
    profile: string | null,
  ): Promise<boolean>;
  /** Ajoute ou modifie une commande personnalisée (script confirmé nativement ; `false` : refusé). */
  setCustomCommand(command: CustomCommand): Promise<boolean>;
  deleteCustomCommand(id: string): Promise<void>;
  /**
   * Exécute une commande personnalisée dans un terminal, dans le dépôt `path` (élevé si elle
   * le demande : `admin`).
   */
  runCustomCommand(path: string, id: string): Promise<void>;
  /** Programmes approuvés côté moteur : terminal, outil de fusion, commandes personnalisées. */
  programs(): Promise<Programs>;
  /**
   * Environnement d'affichage vu du moteur : session Bureau à distance (Windows), pour
   * l'affichage allégé automatique (voir lib/renderMode.ts).
   */
  displayInfo(): Promise<DisplayInfo>;
  /** Taille de l'interface : zoom de la vue web de cette fenêtre (1 : 100 %). */
  setUiZoom(scale: number): Promise<void>;
  /**
   * Fait approuver une commande du terminal (vide : celui du système) dans une confirmation
   * native ; `false` : refusée.
   */
  setTerminalCommand(command: string): Promise<boolean>;
  /** Fait approuver l'outil de fusion (`null` : aucun) ; `false` : refusé. */
  setMergeTool(tool: MergeToolConfig | null): Promise<boolean>;
  openUrl(url: string): Promise<void>;
  /** Dossier où cloner par défaut (~/source ou ~/Projects s'il existe, sinon ~). */
  defaultCloneDir(): Promise<string>;
  /* Liens de clonage (x-github-client:, git-client:, git:…) et presse-papier */
  /** Liens reçus depuis le dernier appel (au lancement ou pendant l'exécution). */
  takeLinks(): Promise<string[]>;
  /** Prévient qu'un lien est arrivé (le prendre avec `takeLinks`). */
  onLinks(listener: () => void): () => void;
  /** Glisser-déposer de dossiers sur la fenêtre (dépôt de fichiers natif de Tauri). */
  onFileDrop(listener: (event: FileDropEvent) => void): () => void;
  /** Associe (ou dissocie) les protocoles de clonage à Gitsune (Windows, Linux). */
  setLinkHandlers(enabled: boolean): Promise<void>;
  /**
   * Jump List de Windows (clic droit sur l'icône de la barre des tâches), `null` pour la
   * vider. Sans effet ailleurs.
   */
  setJumpList(list: JumpList | null): Promise<void>;
  /** Texte du presse-papier, ou `null`. */
  readClipboard(): Promise<string | null>;
  /** Copie un texte dans le presse-papier du système. */
  writeClipboard(text: string): Promise<void>;
  /** Écrit une entrée dans le journal de l'application (nettoyée, débit limité). */
  logFrontend(level: LogLevel, message: string): Promise<void>;
  /** Dossier des fichiers du journal (`null` : mode démo). */
  logDir(): Promise<string | null>;

  /* Dépôt */
  /**
   * Informations du dépôt. `counts: false` : nombre de fichiers modifiés et en conflit non
   * calculés (0) ; ce calcul parcourt toute la copie de travail, l'interface le déduit de
   * `status` quand elle le charge aussi.
   */
  openRepo(path: string, options?: { counts?: boolean }): Promise<RepoInfo>;
  initRepo(path: string): Promise<RepoInfo>;
  refs(path: string): Promise<RefInfo[]>;
  log(path: string, options: LogOptions): Promise<CommitPage>;
  /** `lineStats: false` : lignes ajoutées et supprimées non comptées (0), bien plus rapide. */
  commitDetail(path: string, id: string, options?: { lineStats?: boolean }): Promise<CommitDetail>;
  /** `options` : défaut DEFAULT_DIFF_OPTIONS (3 lignes de contexte). */
  diff(path: string, target: DiffTarget, options?: DiffOptions): Promise<FileDiff>;
  /** `lineStats: false` : lignes ajoutées et supprimées par fichier non comptées (0). */
  status(path: string, options?: { lineStats?: boolean }): Promise<WorkingStatus>;
  /** Contenu avant (`old`) ou après (`new`) d'un fichier, pour comparer images et vidéos. */
  fileBlob(path: string, target: DiffTarget, side: FileSide): Promise<FileBlob | null>;
  /** Surveille le dossier : `onRepoChanged` est appelé après chaque modification. */
  watch(path: string): Promise<void>;
  unwatch(path: string): Promise<void>;

  /* Index et commits */
  stage(path: string, files: string[]): Promise<void>;
  unstage(path: string, files: string[]): Promise<void>;
  /** Abandonne les modifications (fichiers non suivis : supprimés). */
  discard(path: string, files: string[]): Promise<void>;
  /** Indexe (ou désindexe si `staged`) un seul bloc d'un fichier. */
  stageHunk(
    path: string,
    file: string,
    hunk: number,
    staged: boolean,
    options?: DiffOptions,
  ): Promise<void>;
  discardHunk(path: string, file: string, hunk: number, options?: DiffOptions): Promise<void>;
  /** Indexe (ou désindexe si `staged`) seulement des lignes choisies du diff affiché. */
  stageLines(
    path: string,
    file: string,
    staged: boolean,
    lines: LineRef[],
    options?: DiffOptions,
  ): Promise<void>;
  /** Abandonne seulement des lignes choisies des modifications non indexées. */
  discardLines(path: string, file: string, lines: LineRef[], options?: DiffOptions): Promise<void>;
  /** « Mon travail » : branches à pousser et remises des dépôts donnés (sans réseau). */
  myWork(paths: string[], emails: string[]): Promise<RepoWork[]>;
  /** « Mon travail » : vos PR ouvertes et celles à relire, pour chaque compte. */
  myPullRequests(): Promise<MyPullRequests[]>;
  /** Copie principale puis worktrees liés du dépôt. */
  worktrees(path: string): Promise<WorktreeInfo[]>;
  addWorktree(path: string, worktree: NewWorktree): Promise<WorktreeInfo>;
  /** Supprime un worktree (dossier et entrée) ; `force` : même avec des modifications. */
  removeWorktree(path: string, name: string, force: boolean): Promise<void>;
  lockWorktree(path: string, name: string, locked: boolean, reason: string | null): Promise<void>;
  /** Nettoie les worktrees dont le dossier a disparu ; renvoie leur nombre. */
  pruneWorktrees(path: string): Promise<number>;
  /**
   * Explorateur : entrées du dossier `dir` (vide : la racine) dans la révision `rev`
   * (branche, tag, commit ; `null` : HEAD), dossiers d'abord.
   */
  treeEntries(path: string, rev: string | null, dir: string): Promise<RevTree>;
  /** Explorateur : tous les fichiers de la révision `rev` (recherche par nom). */
  treeFiles(path: string, rev: string | null): Promise<TreeFiles>;
  /** Explorateur : contenu du fichier `file` dans la révision `rev` (`null` : HEAD). */
  fileAt(path: string, rev: string | null, file: string): Promise<RevFile>;
  /** Blame d'un fichier : copie de travail (`rev` nul) ou version d'un commit. */
  blame(path: string, file: string, rev: string | null): Promise<FileBlame>;
  /**
   * Commits de la branche courante qui modifient `file`, à partir du rang `from` ;
   * `follow` suit les renommages (la page suivante porte sur `nextPath`).
   */
  fileHistory(
    path: string,
    file: string,
    from: number,
    limit: number,
    follow: boolean,
  ): Promise<FileHistoryPage>;
  /** Versions successives d'une ligne (à partir de 1), de la plus récente à sa création. */
  lineHistory(path: string, file: string, line: number, rev: string | null): Promise<LineChange[]>;
  /** Pull request d'où vient un commit (GitHub, GitLab), ou `null`. */
  commitPullRequest(
    path: string,
    sha: string,
    accountId: string | null,
  ): Promise<CommitPullRequest | null>;
  /** Commit ; les hooks pre-commit, commit-msg et post-commit s'exécutent sauf `noVerify`. */
  commit(path: string, message: string, amend: boolean, noVerify?: boolean): Promise<string>;
  /** Hooks actifs et dossiers de hooks fournis par le dépôt. */
  hooksInfo(path: string): Promise<HooksInfo>;
  /** Fait pointer `core.hooksPath` sur un dossier (relatif s'il est dans le dépôt). */
  linkHooks(path: string, folder: string): Promise<void>;
  /** Copie les hooks d'un dossier dans `.git/hooks` ; renvoie les hooks copiés. */
  copyHooks(path: string, folder: string, overwrite: boolean): Promise<string[]>;
  /** Retire `core.hooksPath` du dépôt. */
  unsetHooksPath(path: string): Promise<void>;
  /** Supprime un hook de `.git/hooks`. */
  removeHook(path: string, name: string): Promise<void>;
  /** Active ou désactive un hook dans Gitsune (le fichier n'est pas modifié). */
  setHookEnabled(path: string, name: string, enabled: boolean): Promise<void>;
  /** Ajoute le dépôt aux dossiers de confiance de Git (`safe.directory`, global). */
  trustRepository(path: string): Promise<void>;
  /** Hooks globaux de Gitsune (dossier et hooks trouvés). */
  globalHooksInfo(): Promise<GlobalHooksInfo>;
  /** Dossier des hooks globaux (`null` : aucun). */
  setGlobalHooksDir(dir: string | null): Promise<GlobalHooksInfo>;
  /** Crée le dossier proposé par défaut et en fait le dossier global. */
  defaultGlobalHooksDir(): Promise<GlobalHooksInfo>;
  setGlobalHookEnabled(name: string, enabled: boolean): Promise<GlobalHooksInfo>;
  /** Contenu d'un hook du dossier global (éditeur des réglages). */
  readGlobalHook(name: string): Promise<string>;
  /** Écrit (ou crée) un hook du dossier global, rendu exécutable. */
  writeGlobalHook(name: string, content: string): Promise<GlobalHooksInfo>;
  /** Supprime un hook du dossier global. */
  deleteGlobalHook(name: string): Promise<GlobalHooksInfo>;
  /** Hooks globaux fournis par une source partagée (`null` : plus de source). */
  useSourceHooks(id: string | null): Promise<GlobalHooksInfo>;
  /* Sources partagées (hooks et skills d'équipe) */
  sourcesInfo(): Promise<SourcesInfo>;
  /** Ajoute une source et l'installe (clone ou copie dans le cache de l'application). */
  addSource(input: NewSource): Promise<SourcesInfo>;
  setSourceOptions(id: string, options: SourceOptions): Promise<SourcesInfo>;
  /** Retire une source et ce que Gitsune a déployé pour elle. */
  removeSource(id: string): Promise<SourcesInfo>;
  /** Vérifie une source (ou toutes) ; applique d'office selon sa politique. */
  checkSources(id: string | null): Promise<SourcesCheck>;
  updateSource(id: string): Promise<SourcesInfo>;
  rollbackSource(id: string): Promise<SourcesInfo>;
  /** Branches d'une source Git (copie locale) : la branche par défaut d'abord. */
  sourceBranches(id: string): Promise<string[]>;
  /** Copie modifiée sur place : la garder (`keep`) ou la remplacer par celle de la source. */
  resolveSourceSkill(
    id: string,
    skill: string,
    target: SkillTarget,
    keep: boolean,
  ): Promise<SourcesInfo>;
  setSourcesCheckHours(hours: number): Promise<SourcesInfo>;
  /** Skills déployées dans les dossiers de l'utilisateur (tous les dépôts). */
  globalSkills(): Promise<GlobalSkill[]>;
  /* Sources partagées dans un dépôt (skills, hooks, blocs d'instructions) */
  repoSources(path: string): Promise<RepoSourcesInfo>;
  deployToRepo(path: string, input: RepoDeployInput): Promise<RepoSourcesInfo>;
  /** Applique les mises à jour (`keys` : `null` = toutes) ; `force` : même si modifié. */
  updateRepoDeployments(
    path: string,
    keys: RepoDeploymentKey[] | null,
    force: boolean,
  ): Promise<RepoUpdateReport>;
  /** Conflit : garder le contenu du dépôt (`keep`) ou prendre la nouvelle version. */
  resolveRepoDeployment(
    path: string,
    key: RepoDeploymentKey,
    keep: boolean,
  ): Promise<RepoSourcesInfo>;
  /** « Ignorer cette version » d'une source dans ce dépôt. */
  ignoreRepoSourceVersion(path: string, sourceId: string): Promise<RepoSourcesInfo>;
  removeRepoDeployment(path: string, key: RepoDeploymentKey): Promise<RepoSourcesInfo>;
  repoDeploymentConflict(path: string, key: RepoDeploymentKey): Promise<SourceConflictFile[]>;
  /** Après une mise à jour de source : copies locales rafraîchies, mises à jour à proposer. */
  refreshReposSources(paths: string[]): Promise<RepoSourcesSummary[]>;
  /* Règles de déploiement par espace de travail (vue « Déploiements ») */
  deployRules(): Promise<DeployRule[]>;
  /** Enregistre la règle d'une source pour un espace (une règle vide est retirée). */
  setDeployRule(rule: DeployRule): Promise<DeployRule[]>;
  /** Ce que les règles changeraient dans chaque dépôt (lecture seule). */
  deployPlan(sourceId: string, requests: PlanRequest[]): Promise<RepoPlan[]>;
  applyDeployPlan(plans: RepoPlan[]): Promise<RepoApplyResult[]>;
  /** Le dépôt utilise (ou non) les hooks globaux. */
  setUseGlobalHooks(path: string, enabled: boolean): Promise<void>;
  /** Message du dernier commit (pour « Modifier le dernier commit »). */
  headMessage(path: string): Promise<string>;

  /* Branches et historique */
  checkout(path: string, ref: string): Promise<void>;
  checkoutCommit(path: string, id: string): Promise<void>;
  createBranch(path: string, name: string, from: string, checkout: boolean): Promise<void>;
  deleteBranch(path: string, name: string, force: boolean): Promise<void>;
  renameBranch(path: string, from: string, to: string): Promise<void>;
  setUpstream(path: string, branch: string, upstream: string | null): Promise<void>;
  /** Branches déjà fusionnées dans `into` (classique, squash, rebase) ; illisibles ignorées. */
  mergeStates(path: string, branches: string[], into: string): Promise<BranchMergeState[]>;
  merge(path: string, ref: string, options: MergeOptions): Promise<MergeOutcome>;
  /** `noVerify` : comme `--no-verify`, le hook `pre-rebase` est sauté. */
  rebase(path: string, onto: string, noVerify?: boolean): Promise<RebaseOutcome>;
  /**
   * Rebase interactif : commits réécrivables, de `from` (compris) à HEAD ; `null` : ceux qui
   * ne sont pas encore poussés, sinon les derniers.
   */
  interactiveRebaseTodo(path: string, from: string | null): Promise<RebaseTodo>;
  /**
   * Rebase interactif : réécrit les commits de `base` (exclu) à `head` selon `steps`, en
   * mémoire puis d'un coup ; un conflit ne modifie rien. `noVerify` : hooks sautés.
   */
  interactiveRebase(
    path: string,
    base: string | null,
    head: string,
    steps: TodoStep[],
    noVerify?: boolean,
  ): Promise<InteractiveResult>;
  cherryPick(path: string, id: string): Promise<MergeOutcome>;
  revert(path: string, id: string): Promise<MergeOutcome>;
  reset(path: string, id: string, mode: ResetMode): Promise<void>;
  createTag(path: string, name: string, target: string, message: string | null): Promise<void>;
  deleteTag(path: string, name: string): Promise<void>;

  /* Opération en cours (fusion, rebase…) */
  /** Termine l'opération en cours ; `noVerify` : hooks pre-commit et commit-msg sautés. */
  continueOperation(
    path: string,
    message: string | null,
    noVerify?: boolean,
  ): Promise<RebaseOutcome>;
  abortOperation(path: string): Promise<void>;
  skipRebaseStep(path: string): Promise<RebaseOutcome>;
  conflicts(path: string): Promise<ConflictFile[]>;
  /** Écrit le contenu résolu et marque le fichier comme résolu (indexé). */
  resolveConflict(path: string, file: string, content: string): Promise<void>;
  resolveWith(path: string, file: string, side: 'ours' | 'theirs'): Promise<void>;
  /** Outils de fusion externes connus, avec ceux trouvés sur ce poste. */
  mergeTools(): Promise<MergeToolInfo[]>;
  /** Ouvre un fichier en conflit dans l'outil de fusion et attend sa fermeture. */
  /** Lance l'outil de fusion approuvé (`setMergeTool`) sur un fichier en conflit. */
  runMergeTool(path: string, file: string): Promise<MergeToolResult>;

  /* Remises */
  stashes(path: string): Promise<StashInfo[]>;
  /**
   * Met les modifications en cours dans un stash (`keep` : elles restent aussi dans la copie
   * de travail). Le moteur vérifie ce qu'il contient : vide, il est retiré (`stashEmpty`) ;
   * sinon seuls les fichiers qu'il contient sont remis comme au dernier commit.
   */
  stashSave(
    path: string,
    message: string,
    includeUntracked: boolean,
    keep?: boolean,
  ): Promise<StashOutcome>;
  stashApply(path: string, index: number, pop: boolean): Promise<MergeOutcome>;
  stashDrop(path: string, index: number): Promise<void>;
  /** Références qui désignent un objet absent de la copie (rapide, sans réseau). */
  brokenRefs(path: string): Promise<BrokenRef[]>;
  /** Retire des références cassées (jamais la branche courante) ; renvoie celles retirées. */
  removeBrokenRefs(path: string, names: string[]): Promise<string[]>;

  /* Remotes et réseau */
  addRemote(path: string, name: string, url: string): Promise<void>;
  /** Vérifie l'accès à `url` avec ce compte (connexion et identification, rien de récupéré). */
  verifyRemote(path: string, url: string, accountId?: string): Promise<RemoteCheck>;
  removeRemote(path: string, name: string): Promise<void>;
  /** Renomme un remote et change ses URL (`pushUrl` vide ou `null` : la même que `url`). */
  updateRemote(
    path: string,
    name: string,
    newName: string,
    url: string,
    pushUrl: string | null,
  ): Promise<void>;
  /**
   * Choisit le remote principal (pull requests, issues, liens et état de l'hébergeur) ;
   * `null` : règle par défaut (`origin`, sinon le premier remote hébergé).
   */
  setPrimaryRemote(path: string, name: string | null): Promise<void>;
  /* Fichiers d'exclusion (.gitignore), sans commit */
  /** Fichiers des assistants IA du dépôt (instructions, skills, prompts, agents, réglages). */
  aiFiles(path: string): Promise<AiFiles>;
  /**
   * Jeton d'un site Jira, enregistré dans le trousseau (`null` : retiré) et lié à l'adresse `baseUrl` : le moteur ne
   * l'envoie qu'à cette origine.
   */
  jiraSetToken(siteId: string, baseUrl: string, token: string | null): Promise<void>;
  jiraHasToken(siteId: string): Promise<boolean>;
  /** Vérifie l'adresse et les identifiants d'un site Jira. */
  jiraTest(site: JiraSite): Promise<JiraTest>;
  /** Tickets d'un site Jira, par lots (`key in (…)`) ; les clés introuvables sont omises. */
  jiraIssues(site: JiraSite, keys: string[]): Promise<JiraIssue[]>;
  /** Tickets assignés au compte connecté et pas encore terminés (« Mon travail »). */
  jiraMyIssues(site: JiraSite): Promise<JiraIssue[]>;
  /** Compare deux révisions (branches, tags, commits, `stash@{n}`…). */
  compare(path: string, from: string, to: string, mode: CompareMode): Promise<Comparison>;
  /** Patch unifié des fichiers `files` d'une comparaison (`git apply`). */
  comparePatch(
    path: string,
    from: string,
    to: string,
    mode: CompareMode,
    files: string[],
  ): Promise<string>;
  /** Même patch, enregistré là où l'utilisateur le choisit (`null` : annulé). */
  saveComparePatch(
    path: string,
    from: string,
    to: string,
    mode: CompareMode,
    files: string[],
    fileName: string,
    title: string,
  ): Promise<string | null>;
  /** Fichiers remis dans l'état de `rev` (index et copie de travail ; absents : supprimés). */
  checkoutFiles(path: string, rev: string, files: string[]): Promise<void>;
  /** Fichiers suivis dont le nom finit par `suffix` (`.svg` : icône du dépôt), 500 au plus. */
  trackedFilesWith(path: string, suffix: string): Promise<string[]>;
  /** Fichier texte du dépôt, par chemin relatif (vide s'il n'existe pas). */
  readRepoFile(path: string, rel: string): Promise<string>;
  /** Écrit un fichier du dépôt (dossiers créés au besoin), sans commit. */
  writeRepoFile(path: string, rel: string, content: string): Promise<void>;
  /** Supprime un fichier du dépôt (et ses dossiers devenus vides), sans commit. */
  deleteRepoFile(path: string, rel: string): Promise<void>;
  readIgnore(path: string, target: IgnoreTarget): Promise<string>;
  writeIgnore(path: string, target: IgnoreTarget, content: string): Promise<void>;
  /** Ajoute des règles (sans doublon) ; renvoie le nombre de règles ajoutées. */
  appendIgnore(path: string, target: IgnoreTarget, rules: string[]): Promise<number>;
  /** Éléments du dépôt que ces règles ignoreraient (évaluées à part des règles en place). */
  ignorePreview(path: string, rules: string): Promise<IgnorePreview>;
  /* Attributs (.gitattributes), sans commit */
  readAttributes(path: string, target: AttributesTarget): Promise<string>;
  writeAttributes(path: string, target: AttributesTarget, content: string): Promise<void>;
  /** Fichiers suivis concernés par chaque règle d'un brouillon, et règles du chemin testé. */
  attributesPreview(
    path: string,
    content: string,
    probe: string | null,
  ): Promise<AttributesPreview>;
  /** `git add --renormalize .` : renvoie le nombre de fichiers dont l'index a changé. */
  renormalize(path: string): Promise<number>;
  /** Retire des fichiers de l'index (`git rm --cached`) ; `dossier/` : tout le dossier. */
  untrack(path: string, files: string[]): Promise<void>;
  fetch(path: string, options: FetchOptions, opId: string): Promise<void>;
  pull(path: string, options: PullOptions, opId: string): Promise<MergeOutcome>;
  push(path: string, options: PushOptions, opId: string): Promise<void>;
  /** Supprime un tag sur le serveur ; `false` s'il n'y était pas (jamais poussé). */
  deleteRemoteTag(path: string, remote: string, tag: string, accountId?: string): Promise<boolean>;
  deleteRemoteBranch(
    path: string,
    remote: string,
    branch: string,
    accountId?: string,
  ): Promise<void>;
  clone(options: CloneOptions, opId: string): Promise<string>;
  onProgress(listener: (event: ProgressEvent) => void): () => void;
  onRepoChanged(listener: (change: RepoChange) => void): () => void;

  /* Sous-modules */
  submodules(path: string): Promise<SubmoduleInfo[]>;
  /**
   * Init + récupération + extraction du commit enregistré, récursivement (tous si `names`
   * absent). `submoduleAccounts` : compte de chaque sous-module (nom → compte) ; les autres
   * suivent `accountId`, sinon le compte retenu d'après leur hôte.
   */
  submoduleUpdate(
    path: string,
    names: string[] | null,
    accountId: string | undefined,
    submoduleAccounts: Record<string, string>,
    opId: string,
  ): Promise<void>;
  /** Clone `url` dans `subPath` et le déclare comme sous-module (indexé, prêt à commiter). */
  submoduleAdd(
    path: string,
    url: string,
    subPath: string,
    branch: string | null,
    accountId: string | undefined,
    opId: string,
  ): Promise<void>;
  /** Comme `git submodule deinit` + `git rm` : changements indexés. */
  submoduleRemove(path: string, name: string): Promise<void>;
  /** Recopie les URL de .gitmodules dans la configuration locale. */
  submoduleSync(path: string): Promise<void>;

  /* Git Flow et LFS */
  flowConfig(path: string): Promise<FlowConfig>;
  flowInit(path: string, config: FlowConfig): Promise<FlowConfig>;
  /** Retire la configuration `gitflow.*` du dépôt (les branches restent). */
  flowDisable(path: string): Promise<void>;
  flowStart(path: string, kind: FlowKind, name: string): Promise<string>;
  flowFinish(
    path: string,
    kind: FlowKind,
    name: string,
    options: FlowFinishOptions,
  ): Promise<MergeOutcome>;
  lfsInfo(path: string): Promise<LfsInfo>;
  /** Git externe (système ou embarqué) utilisable pour les transferts. */
  externalGitInfo(): Promise<ExternalGitInfo>;
  /** État détaillé : motifs et fichiers, pointeurs, contenus manquants, cache local. */
  lfsStatus(path: string): Promise<LfsStatus>;
  /** `git lfs install --local`. */
  lfsInstall(path: string): Promise<void>;
  /** `git lfs prune` : renvoie les octets libérés dans le cache local. */
  lfsPrune(path: string): Promise<number>;
  /** Indexe par LFS les fichiers couverts par un motif mais indexés en entier. */
  lfsConvert(path: string): Promise<number>;
  lfsTrack(path: string, pattern: string): Promise<LfsInfo>;
  lfsUntrack(path: string, pattern: string): Promise<LfsInfo>;
  /** `git lfs install` + `git lfs pull` (binaire Git LFS requis). */
  lfsPull(path: string, accountId?: string): Promise<void>;

  /* Comptes, secrets, hébergeurs */
  accounts(): Promise<Account[]>;
  saveAccount(input: AccountInput): Promise<Account>;
  deleteAccount(id: string): Promise<void>;
  /** Compte par défaut de son hôte (les autres comptes de cet hôte ne le sont plus). */
  setDefaultAccount(id: string, isDefault: boolean): Promise<void>;
  checkAccount(id: string): Promise<AccountCheck>;
  /** Vérifie un compte avant de l'enregistrer (jeton saisi, sinon celui du trousseau). */
  checkAccountInput(input: AccountInput): Promise<AccountCheck>;
  /** Version plus récente de Gitsune (`null` : à jour) ; préversions si `prerelease`. */
  /** `language` : langue des notes de version (`fr`, `en`, `sr`). */
  checkUpdate(prerelease: boolean, language: string): Promise<UpdateInfo | null>;
  /** Télécharge le paquet de `version` et vérifie sa signature ; rien n’est installé. */
  downloadUpdate(version: string, opId: string): Promise<void>;
  /** Installe le paquet téléchargé et redémarre (ne revient qu’en cas d’échec). */
  installUpdate(): Promise<void>;
  /** Connexion Microsoft Entra ID (Azure DevOps) : code à saisir dans le navigateur. */
  entraStart(organization: string): Promise<DeviceCode>;
  /** Attend la saisie du code, puis vérifie le compte dans l'organisation. */
  entraWait(flowId: string, organization: string): Promise<AccountCheck>;
  entraCancel(flowId: string): Promise<void>;
  /** Connexion par code GitHub proposée (application OAuth de Gitsune configurée) ? */
  githubDeviceAvailable(): Promise<boolean>;
  /** Connexion par code GitHub (github.com) : code à saisir sur github.com/login/device. */
  githubDeviceStart(host: string): Promise<DeviceCode>;
  /** Attend la saisie du code, puis vérifie le compte ; le jeton reste dans le moteur. */
  githubDeviceWait(flowId: string): Promise<AccountCheck>;
  githubDeviceCancel(flowId: string): Promise<void>;
  /** Dépôts d'un compte, limités à son filtre de noms sauf `all`. */
  remoteRepos(accountId: string, all?: boolean): Promise<RemoteRepo[]>;
  /** Filtre des noms de dépôts d'un compte ; renvoie le compte modifié. */
  setAccountRepoFilter(id: string, filter: string): Promise<Account>;
  /**
   * Organisations d'un compte GitHub (puis le compte lui-même), groupes GitLab ou projets
   * Azure DevOps.
   */
  orgOwners(accountId: string): Promise<string[]>;
  /**
   * Clone local de `target` parmi `paths` (dans cet ordre), d'après les remotes : où relire
   * une pull request de l'organisation ; `null` s'il n'est pas cloné.
   */
  findClone(paths: string[], target: HostedRepo): Promise<string | null>;
  /** Dépôts d'une organisation, avec leur nombre de pull requests ouvertes. */
  orgRepos(accountId: string, owner: string): Promise<OrgRepos>;
  /** Pull requests ouvertes des dépôts choisis (requêtes groupées). */
  orgPullRequests(accountId: string, owner: string, repos: string[]): Promise<OrgPullRequests>;
  /**
   * `filter` : ouvertes par défaut. `light` : sans approbations ni vérifications (aucune
   * requête par PR), pour qui ne lit que la branche et l'état.
   */
  pullRequests(
    path: string,
    accountId?: string,
    filter?: PrFilter,
    options?: { light?: boolean },
  ): Promise<PullRequestList>;
  /* Revue d'une PR (GitHub) */
  /** Détail pour relire : fichiers et patchs, conversation, fils de discussion. */
  prDetail(path: string, number: number, accountId?: string): Promise<PrDetail>;
  /** Envoie une revue (décision, synthèse, commentaires de ligne) d'un seul bloc. */
  prSubmitReview(
    path: string,
    number: number,
    review: ReviewSubmission,
    accountId?: string,
  ): Promise<void>;
  /** Répond à un fil de discussion ; renvoie la réponse publiée. */
  prReply(
    path: string,
    number: number,
    threadId: string,
    body: string,
    accountId?: string,
  ): Promise<PrComment>;
  /**
   * Diff complet d'un fichier d'une PR que l'hébergeur ne donne pas (trop gros), calculé dans
   * la copie entre `base` et `head` ; `null` : fichier binaire. Erreur `missingCommits` si
   * les commits ne sont pas dans la copie (un fetch les apporte).
   */
  prFilePatch(path: string, base: string, head: string, file: string): Promise<string | null>;
  /** Marque un fichier « vu » (ou plus) chez l'hébergeur (GitHub ; `prId` : son id GraphQL). */
  prSetFileViewed(
    path: string,
    prId: string,
    file: string,
    viewed: boolean,
    accountId?: string,
  ): Promise<void>;
  /** Résout ou rouvre un fil ; renvoie son nouvel état. */
  prResolveThread(
    path: string,
    number: number,
    threadId: string,
    resolved: boolean,
    accountId?: string,
  ): Promise<boolean>;
  /** Commentaire général dans la conversation. */
  prComment(path: string, number: number, body: string, accountId?: string): Promise<PrEvent>;

  /* Issues et projets (GitHub Issues, Projects v2 ; `supported: false` ailleurs) */
  /** Issues du remote principal (50 plus récemment modifiées). */
  issues(path: string, accountId?: string, query?: IssueQuery): Promise<IssueList>;

  /* Sécurité : GitHub Advanced Security (lecture), fichiers SARIF */
  /**
   * Alertes code scanning ouvertes de `reference` (`refs/heads/ma-branche`,
   * `refs/pull/42/merge`), sinon de la branche par défaut. Erreurs : `forbidden` (GitHub
   * Advanced Security inactif, portée `security_events` absente, droits insuffisants),
   * `providerNotFound` (aucune analyse pour cette référence).
   */
  codeScanningAlerts(
    path: string,
    accountId: string | undefined,
    reference: string | null,
    /** Ouvertes (par défaut), ou corrigées sur `reference`. */
    state?: CodeAlertState,
  ): Promise<CodeScanningAlertList>;
  /** Détail d'une alerte code scanning (aide de la règle comprise). */
  codeScanningAlert(
    path: string,
    accountId: string | undefined,
    number: number,
  ): Promise<CodeScanningAlert>;
  /** Alertes ouvertes Dependabot (branche par défaut) ou secret scanning (tout le dépôt). */
  securityAlerts(
    path: string,
    accountId: string | undefined,
    kind: 'dependabot' | 'secret-scanning',
  ): Promise<SecurityAlertList>;
  /** Dependency review : dépendances ajoutées ou retirées de la branche `base` à `head`. */
  dependencyReview(
    path: string,
    accountId: string | undefined,
    base: string,
    head: string,
  ): Promise<DependencyReview>;
  /** Artefacts de GitHub Actions encore téléchargeables de `branch`, les plus récents d'abord. */
  branchArtifacts(
    path: string,
    accountId: string | undefined,
    branch: string,
  ): Promise<ArtifactList>;
  /** Rapport des fichiers SARIF d'un artefact (archive téléchargée puis lue par le moteur). */
  artifactSarif(
    path: string,
    accountId: string | undefined,
    id: number,
    name: string,
  ): Promise<SarifReport>;
  /** État public d'un hébergeur (page de statut, sans compte ni jeton). */
  hostStatus(source: StatusSource): Promise<HostStatus>;
  /** Fichier SARIF choisi dans un dialogue du système (`null` : annulé). */
  pickSarifFile(title?: string): Promise<string | null>;
  /** Rapport d'un fichier SARIF (`.sarif` ou `.json`) : règles citées et résultats. */
  readSarif(file: string): Promise<SarifReport>;
  /** Détail : texte, commentaires, PR liées, projets. */
  issueDetail(path: string, number: number, accountId?: string): Promise<IssueDetail>;
  /** Étiquettes du dépôt et personnes assignables. */
  issueMeta(path: string, accountId?: string): Promise<IssueMeta>;
  /** Titres et états des numéros cités par des commits (50 au plus ; inconnus absents). */
  issueTitles(path: string, numbers: number[], accountId?: string): Promise<IssueTitle[]>;
  createIssue(path: string, issue: NewIssue, accountId?: string): Promise<Issue>;
  updateIssue(
    path: string,
    number: number,
    update: IssueUpdate,
    accountId?: string,
  ): Promise<Issue>;
  commentIssue(
    path: string,
    number: number,
    body: string,
    accountId?: string,
  ): Promise<IssueComment>;
  /** Projets liés au dépôt, puis ceux de son propriétaire (portée `read:project`). */
  projects(path: string, accountId?: string): Promise<ProjectList>;
  projectBoard(path: string, projectId: string, accountId?: string): Promise<ProjectBoard>;
  /** Change la colonne d'un élément (portée `project`). */
  moveProjectItem(path: string, target: ProjectItemMove, accountId?: string): Promise<void>;
  /** Ajoute une issue à un projet ; renvoie l'identifiant de l'élément créé. */
  addToProject(
    path: string,
    projectId: string,
    contentId: string,
    accountId?: string,
  ): Promise<string>;
  /** Crée un projet lié au dépôt (GitHub, portée `project`). */
  createProject(path: string, title: string, accountId?: string): Promise<ProjectSummary>;
  sshKeys(): Promise<SshKey[]>;
  /** Crée une clé ed25519 dans ~/.ssh ; la phrase de passe est gardée dans le trousseau. */
  generateSshKey(name: string, comment: string, passphrase: string): Promise<SshKey>;
  /* Skills personnelles (dossiers de l'utilisateur, tous les dépôts). */
  /* Transfert des réglages vers une autre machine (voir lib/settingsTransfer.ts). */
  /** Remotes, branche et paramètres propres des dépôts (lus en parallèle). */
  repoSnapshots(paths: string[]): Promise<RepoSnapshot[]>;
  /** Dossier personnel de l'utilisateur (réécriture des chemins d'une autre machine). */
  homeDir(): Promise<string>;
  /**
   * Enregistre `content` où l'utilisateur le choisit (dialogue natif ouvert par le moteur) ;
   * `null` : dialogue annulé.
   */
  saveSettingsFile(content: string, fileName: string, title?: string): Promise<string | null>;
  /** Fichier de réglages choisi par l'utilisateur ; `null` : dialogue annulé. */
  openSettingsFile(title?: string): Promise<{ path: string; content: string } | null>;
  /** Registre des dépôts (`null` : pas encore créé). */
  registryLoad(): Promise<Registry | null>;
  /** Enregistre le registre (et la copie de chaque dépôt, `.git/gitsune/repo.json`). */
  registrySave(registry: Registry): Promise<void>;
  /** Dépôts de `paths` déplacés ou à rétablir, reconnus à leur identifiant. */
  registryRelink(paths: string[]): Promise<RegistryRelink[]>;
  /* Agents cloud : Copilot (API « agent tasks » de GitHub), Claude Code (CLI). */
  /** Tâches de l'agent cloud de Copilot sur le dépôt. */
  agentTasks(path: string, accountId: string | null): Promise<AgentTaskList>;
  /** Une tâche et ses sessions. */
  agentTask(path: string, accountId: string | null, id: string): Promise<AgentTaskDetail>;
  /** Confie une tâche à l'agent cloud de Copilot. */
  startAgentTask(path: string, accountId: string | null, task: NewAgentTask): Promise<AgentTask>;
  /** Claude Code (CLI `claude`) : installée ou non, et sa version. */
  claudeStatus(): Promise<CopilotStatus>;
  /** Sessions Claude Code retrouvées dans les commits récents. */
  claudeSessions(path: string): Promise<AgentSessionTrace[]>;
  /**
   * Démarre une session cloud de Claude Code sur le dépôt, dans un terminal
   * (`claude --cloud`) ; `done` : texte affiché une fois la commande terminée.
   */
  startClaudeSession(path: string, prompt: string, done: string): Promise<void>;
  /** Serveur MCP : état, commande qui le lance et outils. */
  mcpInfo(): Promise<McpInfo>;
  /** Active ou désactive le serveur MCP (`<config>/mcp.json`, lu à son lancement). */
  setMcpSettings(enabled: boolean, writeTools: boolean): Promise<void>;
  /** Demandes des outils MCP d'écriture, à faire confirmer puis exécuter. */
  onMcpRequest(listener: (request: McpRequest) => void): () => void;
  /** Réponse à une demande : faite ou non, et ce que l'utilisateur a vu. */
  mcpReply(id: string, ok: boolean, message: string): Promise<void>;
  personalSkills(): Promise<PersonalSkill[]>;
  readPersonalSkill(target: SkillTarget, name: string): Promise<string>;
  /** Écrit `SKILL.md` (crée le dossier d'une nouvelle skill). */
  writePersonalSkill(target: SkillTarget, name: string, content: string): Promise<void>;
  /** Supprime le dossier de la skill. */
  deletePersonalSkill(target: SkillTarget, name: string): Promise<void>;
  /** GitHub : ajoute la clé publique au compte. */
  uploadSshKey(accountId: string, keyPath: string, title: string): Promise<void>;

  /* Aides IA (Claude) : la clé d'API reste dans le trousseau. */
  aiStatus(): Promise<AiStatus>;
  /** Enregistre la clé d'API d'un fournisseur (`null` ou vide : la supprime). */
  setAiKey(provider: AiKeyHolder, key: string | null): Promise<void>;
  /** Vérifie la clé saisie, ou à défaut celle enregistrée. */
  aiCheck(provider: AiKeyedService, key: string | null): Promise<void>;
  /**
   * Modèles proposés par le serveur local `endpoint` (LM Studio, Ollama…), ou par un point
   * d'accès compatible OpenAI (`provider`, avec la clé saisie `key` ou à défaut celle du
   * trousseau) ; sert aussi de test de connexion (et de la clé).
   */
  aiLocalModels(endpoint: string, provider?: 'compatible', key?: string | null): Promise<string[]>;
  /** GitHub Copilot CLI : présente ou non, et sa version (sans requête facturée). */
  copilotStatus(): Promise<CopilotStatus>;
  /**
   * Connecte GitHub Copilot CLI au compte GitHub par code (`copilot login --device-code`) :
   * `onCode` reçoit le code à saisir sur GitHub ; la promesse se résout une fois l'accès
   * autorisé.
   */
  copilotLogin(onCode: (code: CopilotDeviceCode) => void): Promise<void>;
  /** Annule la connexion en cours (la promesse de `copilotLogin` échoue). */
  copilotLoginCancel(): Promise<void>;
  /** Message de commit pour le diff indexé ; le texte arrive aussi par `onAiChunk`. */
  aiCommitMessage(request: AiCommitMessageRequest, opId: string): Promise<AiAnswer>;
  /** Explication d'un commit (`request.commit`), en Markdown. */
  aiExplainCommit(request: AiRepoRequest, opId: string): Promise<AiAnswer>;
  /** Explication d'une branche (`request.branch`, comparée à `request.base`), en Markdown. */
  aiExplainBranch(request: AiRepoRequest, opId: string): Promise<AiAnswer>;
  /** Revue du diff indexé avant le commit, en Markdown. */
  aiReview(request: AiRepoRequest, opId: string): Promise<AiAnswer>;
  /** Revue d'une PR : JSON `{ summary, findings[] }` en flux ; rien n'est publié. */
  aiReviewPr(request: AiPrReviewRequest, opId: string): Promise<AiAnswer>;
  /** Propositions de résolution des conflits d'un fichier (voir `parseAiResolutions`). */
  aiResolveConflicts(request: AiConflictsRequest, opId: string): Promise<AiConflicts>;
  /** Fichier d'assistant (skill, instructions…) écrit par l'IA, rien n'est enregistré. */
  aiAssistantFile(request: AiAssistantFileRequest, opId: string): Promise<AiText>;
  /** Script d'un hook (rien n'est enregistré) ; le texte arrive aussi par `onAiChunk`. */
  aiHookScript(request: AiHookScriptRequest, opId: string): Promise<AiText>;
  /** Interrompt une demande en cours (le texte reçu est gardé). */
  aiCancel(opId: string): Promise<void>;
  /* Assistant : agents de code locaux (Copilot CLI, Claude Code), fils par dépôt. */
  /** Agents pris en charge : installés ou non, version. */
  assistantAgents(): Promise<AgentStatus[]>;
  /** Règle du poste pour l'IA (`GITSUNE_AI`). */
  aiPolicy(): Promise<AiPolicy>;
  /** Fils d'un dépôt, les plus récents d'abord. */
  assistantThreads(path: string): Promise<AssistantThread[]>;
  /** Historique d'un fil. */
  assistantTranscript(path: string, threadId: string): Promise<AssistantEntry[]>;
  /**
   * Nouveau fil : worktree (branche `assistant/<id>`) si `isolate`, puis première demande ;
   * la suite arrive par `onAssistant`. `permissionMode` : demandes acceptées d'office.
   */
  assistantStart(
    path: string,
    agent: AgentKind,
    prompt: string,
    skills: SkillRef[],
    isolate: boolean,
    permissionMode: AssistantPermissionMode,
  ): Promise<AssistantThread>;
  /**
   * Mode d'autorisation d'un fil ; les demandes en attente qu'il couvre reçoivent aussitôt
   * leur réponse.
   */
  assistantPermissionMode(
    path: string,
    threadId: string,
    mode: AssistantPermissionMode,
  ): Promise<AssistantThread>;
  /** Demande suivante (l'agent est relancé au besoin, sa session reprise). */
  assistantSend(
    path: string,
    threadId: string,
    prompt: string,
    skills: SkillRef[],
  ): Promise<AssistantThread>;
  /** Réponse à une demande d'autorisation (`optionId` : l'un de ses choix). */
  assistantPermission(
    path: string,
    threadId: string,
    requestId: string,
    optionId: string,
  ): Promise<void>;
  /** Interrompt le tour en cours. */
  assistantCancel(threadId: string): Promise<void>;
  /** Arrête l'agent d'un fil (repris au prochain message). */
  assistantStop(path: string, threadId: string): Promise<void>;
  /**
   * Supprime un fil, et son worktree si demandé ; sa branche aussi si rien n'y a été commité,
   * ou dans tous les cas avec `discard` (travail abandonné).
   */
  assistantDelete(
    path: string,
    threadId: string,
    removeWorktree: boolean,
    discard: boolean,
  ): Promise<void>;
  /** Travail laissé dans le worktree d'un fil : fichiers modifiés, commits. */
  assistantWork(path: string, threadId: string): Promise<AssistantWork>;
  onAssistant(listener: (update: AssistantUpdate) => void): () => void;
  onAiChunk(listener: (chunk: AiChunk) => void): () => void;
  /** Ajoute une clé existante (son `.pub`) d'un autre dossier : l'emplacement est retenu. */
  importSshKey(path: string): Promise<SshKey>;
  /** Retire une clé ajoutée de la liste (ses fichiers restent en place). */
  forgetSshKey(path: string): Promise<void>;
  /**
   * Supprime une clé (clé privée et `.pub`), sa phrase de passe et son association aux
   * comptes ; rend les noms des comptes qui l'utilisaient.
   */
  deleteSshKey(path: string): Promise<string[]>;
  /** Choisit un fichier de clé publique (`.pub`), en partant de ~/.ssh. */
  pickPublicKey(title?: string): Promise<string | null>;

  /* Avatars */
  /** Avatars des auteurs chez l'hébergeur du dépôt (GitHub, GitLab ; vide sans compte). */
  avatars(path: string, requests: AvatarRequest[], accountId?: string): Promise<AvatarResult[]>;

  /* Espaces de travail */
  /** Dépôts sous un dossier (sans descendre dans les dépôts, node_modules, dossiers cachés…). */
  scanWorkspace(path: string): Promise<WorkspaceScan>;

  /* Accueil */
  /**
   * Résumés des dépôts ; sans `counts`, légers et rapides (fichiers modifiés à `null`, un
   * statut complet pouvant prendre plusieurs secondes par dépôt) : à compléter par
   * `changeCount`.
   */
  summaries(paths: string[], counts?: boolean): Promise<RepoSummary[]>;
  /** Fichiers modifiés d'un dépôt (`null` : illisible). */
  changeCount(path: string): Promise<number | null>;
  activity(paths: string[], emails: string[], days: number): Promise<ActivityStats>;
  /** Statistiques d'un dépôt : auteurs, activité, fichiers les plus modifiés… */
  repoStats(path: string, options: RepoStatsOptions): Promise<RepoStats>;
  /** Branches comparées à la branche de référence (avance, retard, activité propre). */
  branchStats(path: string, options: BranchStatsOptions): Promise<BranchStatsReport>;
  /** Identité de la configuration globale (et système). */
  globalIdentity(): Promise<Identity>;
  /** Écrit l'identité globale (`~/.gitconfig`) ; valeur vide : clé retirée. */
  setGlobalIdentity(identity: Identity): Promise<void>;
  /** Identité du dépôt : surcharge locale, globale et effective. */
  repoIdentity(path: string): Promise<RepoIdentity>;
  /** Identité propre au dépôt (`.git/config`) ; `null` : retour à l'identité globale. */
  setRepoIdentity(path: string, identity: Identity | null): Promise<void>;
  /**
   * Paramètres du dépôt (`.git/config`), règles communes et de son espace de travail
   * (`workspaces` : dossiers des espaces connus), valeurs héritées et modèle de message.
   */
  repoSettings(path: string, workspaces: string[]): Promise<RepoSettingsInfo>;
  /** Enregistre les paramètres du dépôt ; valeur vide ou `null` : clé retirée. */
  setRepoSettings(
    path: string,
    settings: RepoSettings,
    workspaces: string[],
  ): Promise<RepoSettingsInfo>;
  /** Appliquer (ou non) les règles communes et de l'espace de travail (`gitsune.inherit`). */
  setRepoInherit(path: string, inherit: boolean, workspaces: string[]): Promise<RepoSettingsInfo>;
  /** Règles communes à tous les dépôts (fichier de Gitsune inclus par `~/.gitconfig`). */
  commonRules(): Promise<RepoSettings>;
  /** Enregistre les règles communes (seules les clés hiérarchiques sont écrites). */
  setCommonRules(rules: RepoSettings): Promise<RepoSettings>;
  /** Règles d'un espace de travail (fichier inclus par Git avec `includeIf`). */
  workspaceRules(root: string): Promise<RepoSettings>;
  /** Enregistre les règles d'un espace ; plus aucune règle : fichier et `includeIf` retirés. */
  setWorkspaceRules(root: string, rules: RepoSettings): Promise<RepoSettings>;
  /** Retire les règles d'un espace (quand on le supprime de la liste). */
  removeWorkspaceRules(root: string): Promise<void>;
  /** Clés de signature trouvées (gpg, `~/.ssh`). */
  signingKeys(path: string | null): Promise<SigningKey[]>;
  /** Essaie de signer avec les réglages du dépôt (erreur `signingFailed` sinon). */
  testSigning(path: string): Promise<void>;
}

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Moteur actif (astuce React : un module partagé plutôt qu'un contexte, qui ne change pas). */
export const backend: Backend = isTauri
  ? (await import('./tauri')).tauriBackend
  : (await import('./demo')).demoBackend;
