/*
 * Types échangés entre l'interface et le moteur Rust (`crates/gitsune-core`,
 * `src-tauri`). Côté Rust, les mêmes structures sont sérialisées en camelCase : garder les
 * deux côtés alignés.
 */

import type {
  AgentKind,
  AiChunk,
  AiKeyedService,
  AiKeyHolder,
  AiKeyStatus,
  AiProvider,
  AiText,
  CopilotAuth,
  CopilotStatus,
  DeviceCode as CopilotCode,
  ThreadEntry,
} from '@bestiaire/ai';
import type { Deployment, JiraIssue } from '@bestiaire/connectors';

/* Sécurité (vue Sécurité) : types du kit du Bestiaire, sans traduction (alertes GitHub
   Advanced Security de `bestiaire-connectors`, rapport SARIF de `bestiaire-analysis`). */
export type {
  AlertKind,
  AlertSeverity,
  Artifact,
  ArtifactList,
  CodeScanningAlert,
  CodeScanningAlertList,
  DependencyChange,
  DependencyReview,
  DependencyVulnerability,
  SecurityAlert,
  SecurityAlertList,
} from '@bestiaire/connectors';

/** README d'un dépôt (ou Markdown qu'il cite), coupé au-delà d'1 Mo. */
export interface ReadmeFile {
  /** Chemin relatif au dépôt (`README.md`, `docs/guide.md`). */
  path: string;
  content: string;
  truncated: boolean;
}

/* État public des hébergeurs (pages de statut) : types du kit du Bestiaire. */
export type {
  HostHealth,
  HostStatus,
  ServiceStatus,
  StatusIncident,
  StatusSource,
} from '@bestiaire/connectors';

/** État des alertes code scanning lues : ouvertes, ou corrigées sur la référence. */
export type CodeAlertState = 'open' | 'fixed';
export type { Finding, Flow, Place, SarifReport, SarifRule, Severity } from '@bestiaire/analysis';

/** Erreur structurée du moteur : `code` traduit côté interface (i18n, namespace `errors`). */
export interface AppError {
  code: string;
  subject?: string;
  detail?: string;
}

/** Horodatages : secondes Unix. */
export type UnixTime = number;

export interface Signature {
  name: string;
  email: string;
  time: UnixTime;
}

/** Opération en cours dans le dépôt (fichiers de `.git` : MERGE_HEAD, rebase-merge…). */
export type RepoState =
  'clean' | 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'bisect' | 'apply-mailbox';

export interface HeadInfo {
  /** Branche courante (nom court) ; `null` si HEAD est détachée. */
  branch: string | null;
  /** Commit pointé (`null` : dépôt vide). */
  commit: string | null;
  detached: boolean;
  /** Dépôt sans commit : la branche existe dans HEAD mais pas encore dans les refs. */
  unborn: boolean;
  /** Branche suivie (`origin/main`). */
  upstream: string | null;
  /** Branche suivie configurée mais supprimée sur le serveur. */
  upstreamGone?: boolean;
  ahead: number;
  behind: number;
}

export interface RemoteInfo {
  name: string;
  url: string;
  /** URL d'envoi propre au remote (`remote.<nom>.pushurl`), sinon la même que `url`. */
  pushUrl: string | null;
  /** Dépôt hébergé reconnu d'après l'URL (GitHub, Azure DevOps, GitLab…). */
  hosted: HostedRepo | null;
  /**
   * Remote principal choisi par l'utilisateur (`gitsune.primaryRemote`) : pull requests,
   * issues, liens et état de l'hébergeur passent par lui (voir `mainRemote`).
   */
  primary: boolean;
}

export interface RepoInfo {
  path: string;
  name: string;
  head: HeadInfo;
  state: RepoState;
  remotes: RemoteInfo[];
  /** Nombre de fichiers modifiés (indexés ou non), pour les badges. */
  changes: number;
  conflicts: number;
}

export type RefKind = 'local' | 'remote' | 'tag';

/** Façon dont une branche a été fusionnée dans une autre (voir crates/gitsune-core/src/merged.rs). */
export type MergeStatus = 'merged' | 'squashed' | 'rebased' | 'not-merged';

export interface MergeState {
  status: MergeStatus;
  /** Commits de la branche dont les modifications sont introuvables (non fusionnée). */
  unmergedCommits: number;
  /** Commit de la branche principale qui apporte le squash, s'il est identifié. */
  matchingCommit: string | null;
}

export interface BranchMergeState {
  branch: string;
  state: MergeState;
}

export interface RefInfo {
  /** Nom complet (`refs/heads/main`). */
  name: string;
  /** Nom court (`main`, `origin/main`, `v1.0`). */
  shorthand: string;
  kind: RefKind;
  /** Commit visé (tags annotés : le commit, pas l'objet tag). */
  target: string;
  isHead: boolean;
  /** Branches locales : branche suivie et écart avec elle. */
  upstream: string | null;
  /** Branche suivie configurée mais supprimée sur le serveur (élaguée au fetch). */
  upstreamGone?: boolean;
  ahead: number;
  behind: number;
  /** Date : tags annotés, date du tag ; sinon, date du commit visé. */
  time: UnixTime | null;
}

export interface CommitSummary {
  id: string;
  parents: string[];
  author: Signature;
  committer: Signature;
  /** Première ligne du message. */
  summary: string;
  /** Issues citées dans le message complet (titre et corps). */
  issues: IssueMention[];
}

/** Forme d'une mention : `#12` (ou URL d'issue), `GH-12`, `AB#123` (Azure Boards). */
export type IssueMentionKind = 'hash' | 'github' | 'azure';

export interface IssueMention {
  number: number;
  /** `owner/depot` quand la mention vise un autre dépôt (forme qualifiée ou URL). */
  repo: string | null;
  kind: IssueMentionKind;
  /** Précédée d'un mot-clé de fermeture (`Fixes`, `Closes`, `Resolves`…). */
  closes: boolean;
}

export interface CommitPage {
  commits: CommitSummary[];
  hasMore: boolean;
}

export interface LogOptions {
  skip: number;
  limit: number;
  /** Inclure les remises (stash) dans le graphe. */
  includeStashes?: boolean;
  /**
   * Historique d'une seule branche (`refs/heads/x`, `refs/remotes/origin/x`…) : ses
   * commits et leurs ancêtres ; les remises faites ailleurs sont écartées.
   */
  branch?: string | null;
  /**
   * Motifs des branches masquées (paramètres du dépôt) : leurs commits ne sont pas
   * parcourus (`*` : tout, `/` compris ; `?` : un caractère). Absent : toutes les branches.
   */
  hidden?: string[];
}

export type ChangeStatus =
  | 'added'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'typechange'
  | 'untracked'
  | 'conflicted';

export interface FileChange {
  path: string;
  oldPath: string | null;
  status: ChangeStatus;
  additions: number;
  deletions: number;
  binary: boolean;
  /**
   * Dossier non suivi montré d'un bloc (trop de fichiers pour les lister un à un, comme
   * `git status`) : `path` est le dossier. L'indexer ou l'abandonner vaut pour son contenu.
   */
  directory?: boolean;
}

export interface CommitDetail extends CommitSummary {
  message: string;
  files: FileChange[];
  additions: number;
  deletions: number;
  /** Commit signé (OpenPGP, SSH ou X.509), sans vérification de la signature. */
  signed?: boolean;
}

/**
 * Changement signalé par la surveillance d'un dépôt ouvert : ce qui a changé, pour ne relire
 * que le nécessaire (état seul après l'enregistrement d'un fichier, références seules après
 * un fetch).
 */
export interface RepoChange {
  path: string;
  /** Fichiers de la copie de travail (`.gitignore` compris). */
  worktree: boolean;
  /** Index (`git add`, commit…). */
  index: boolean;
  /** HEAD, branches locales, opération en cours (fusion, rebase…) : tout est relu. */
  head: boolean;
  /** Branches distantes, tags, remises, `FETCH_HEAD`. */
  refs: boolean;
  /** Fichiers modifiés de la copie de travail (relatifs) ; `null` : trop nombreux. */
  files: string[] | null;
  /** Date du dernier événement du lot (ms) : un rechargement commencé après l'a vu. */
  at: number;
}

export interface WorkingStatus {
  staged: FileChange[];
  unstaged: FileChange[];
  conflicted: FileChange[];
}

export type DiffLineKind = 'context' | 'add' | 'del' | 'meta';

export interface DiffLine {
  kind: DiffLineKind;
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

/** Copie de travail d'un dépôt : la principale ou un worktree lié. */
export interface WorktreeInfo {
  /** Nom interne (`.git/worktrees/<nom>`) ; vide pour la copie principale. */
  name: string;
  path: string;
  /** Branche extraite ; `null` : HEAD détachée ou worktree introuvable. */
  branch: string | null;
  head: string | null;
  main: boolean;
  /** Copie ouverte (celle du chemin demandé). */
  current: boolean;
  locked: boolean;
  lockReason: string | null;
  /** Dossier introuvable : à nettoyer. */
  missing: boolean;
}

/** Nouveau worktree : dossier à créer, branche à y extraire (créée si `base` est donné). */
export interface NewWorktree {
  path: string;
  branch: string;
  /** Départ d'une nouvelle branche (commit, branche, `origin/…` suivie) ; `null` : existante. */
  base: string | null;
}

/** Suite de lignes venues du même commit (blame). */
export interface BlameHunk {
  /** `null` : lignes pas encore commitées (copie de travail). */
  commit: string | null;
  /** Première ligne (à partir de 1) dans la version affichée. */
  start: number;
  lines: number;
  /** Chemin et première ligne dans ce commit (renommé depuis, peut-être). */
  origPath: string;
  origStart: number;
}

export interface FileBlame {
  path: string;
  /** Version annotée : un commit, ou `null` pour la copie de travail. */
  rev: string | null;
  lines: string[];
  hunks: BlameHunk[];
  /** Commits cités par les blocs, une fois chacun. */
  commits: CommitSummary[];
  binary: boolean;
  tooLarge: boolean;
}

/* ── Explorateur de dépôt ─────────────────────────────────────────────────── */

/** Sorte d'entrée d'un arbre Git. */
export type EntryKind = 'dir' | 'file' | 'symlink' | 'submodule';

/** Entrée d'un dossier de l'arbre d'une révision. */
export interface TreeEntry {
  name: string;
  /** Chemin relatif au dépôt, avec des `/`. */
  path: string;
  kind: EntryKind;
  /** Taille d'un fichier en octets (`null` : dossier, sous-module). */
  size: number | null;
}

/** Un dossier de l'arbre d'une révision (`crates/gitsune-core/src/explorer.rs`). */
export interface RevTree {
  /** Commit lu (`null` : dépôt sans commit). */
  commit: string | null;
  /** Dossier lu (vide : la racine). */
  dir: string;
  /** Dossiers d'abord, puis fichiers, par nom. */
  entries: TreeEntry[];
}

/** Tous les fichiers d'une révision (recherche par nom). */
export interface TreeFiles {
  commit: string | null;
  files: string[];
  /** Arbre immense : liste partielle. */
  truncated: boolean;
}

/** Contenu d'un fichier dans une révision. */
export interface RevFile {
  path: string;
  commit: string;
  kind: EntryKind;
  size: number;
  /** Lignes du texte (vide : binaire, trop grand, lien ou sous-module). */
  lines: string[];
  binary: boolean;
  tooLarge: boolean;
  /** Image ou vidéo affichable. */
  media: FileBlob | null;
  /** Cible d'un lien symbolique, ou commit d'un sous-module. */
  target: string | null;
}

/** Commit qui modifie un fichier (historique du fichier). */
export interface FileCommit {
  commit: CommitSummary;
  /** Chemin du fichier dans ce commit. */
  path: string;
  /** Chemin avant ce commit quand il le renomme. */
  oldPath: string | null;
  status: ChangeStatus;
}

export interface FileHistoryPage {
  entries: FileCommit[];
  /** Où reprendre (rang dans l'historique) ; `null` : tout a été parcouru. */
  next: number | null;
  /** Chemin à suivre pour la page suivante (renommage rencontré). */
  nextPath: string;
}

/** Version d'une ligne : le commit qui l'a écrite ainsi, et son texte à ce moment. */
export interface LineChange {
  commit: CommitSummary;
  /** Chemin du fichier et numéro de la ligne (à partir de 1) dans ce commit. */
  path: string;
  line: number;
  text: string;
  /** La ligne apparaît dans ce commit. */
  created: boolean;
}

/** Pull request d'où vient un commit. */
export interface CommitPullRequest {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'merged' | 'closed';
}

/** Ligne d'un diff affiché : rang du bloc, puis rang de la ligne dans ce bloc. */
export interface LineRef {
  hunk: number;
  line: number;
}

export interface Hunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  oldPath: string | null;
  status: ChangeStatus;
  binary: boolean;
  /** Fichier trop gros pour être affiché. */
  tooLarge: boolean;
  hunks: Hunk[];
}

/** Présentation d'un diff (les blocs dépendent de ces options : indexation comprise). */
export interface DiffOptions {
  /** Lignes de contexte autour des modifications (très grand : fichier entier). */
  contextLines: number;
  ignoreWhitespace: boolean;
}

/** Contexte « fichier entier ». */
export const WHOLE_FILE_CONTEXT = 100_000;
export const DEFAULT_DIFF_OPTIONS: DiffOptions = { contextLines: 3, ignoreWhitespace: false };

/** Ce que l'on compare. */
export type DiffTarget =
  | { kind: 'commit'; id: string; path: string }
  | { kind: 'workdir'; path: string; staged: boolean }
  /** Fichier d'une comparaison : du commit `from` au commit `to` (identifiants). */
  | { kind: 'range'; from: string; to: string; path: string; oldPath?: string | null };

/**
 * Comparaison de deux révisions : directe (arbre contre arbre, `git diff a b`) ou depuis
 * leur point de divergence (`git diff a...b` : ce que `b` apporte).
 */
export type CompareMode = 'direct' | 'merge-base';

export interface ComparedRev {
  /** Ce qui a été demandé (`main`, `v1.2`, `stash@{0}`, `abc1234`…). */
  rev: string;
  id: string;
  summary: string;
}

export interface Comparison {
  from: ComparedRev;
  to: ComparedRev;
  /** Point de divergence (mode `merge-base`) : le commit d'où part le diff. */
  base: string | null;
  files: FileChange[];
  additions: number;
  deletions: number;
  /** Commits de `to` absents de `from`, et inversement. */
  ahead: number;
  behind: number;
}

/* ── Jira (connecteur facultatif, kit du Bestiaire) ─────────────────────────── */

/** Cloud (`*.atlassian.net`) ou auto-hébergé (Server / Data Center), choisi par l'utilisateur. */
export type JiraDeployment = Deployment;
/** Aucune (lecture anonyme), e-mail ou identifiant + jeton, ou jeton d'accès personnel. */
export type JiraAuthKind = 'none' | 'basic' | 'bearer';

/** Site Jira tel que le moteur le reçoit (le jeton reste dans le trousseau). */
export interface JiraSite {
  id: string;
  name: string;
  baseUrl: string;
  deployment: JiraDeployment;
  auth: JiraAuthKind;
  /** Adresse e-mail (Cloud) ou identifiant (auto-hébergé) de l'authentification `basic`. */
  username: string;
  /**
   * Serveur du réseau local (Data Center interne) : le client du kit refuse sinon les
   * adresses locales et privées.
   */
  localNetwork?: boolean;
}

/** Ticket (`bestiaire-connectors`), test d'un site : types du kit. */
export type { JiraIssue };
export type { JiraTestResult as JiraTest } from '@bestiaire/connectors';

export interface StashInfo {
  index: number;
  id: string;
  message: string;
  time: UnixTime;
}

/** Stash créé : ce qu'il contient et ce qui est resté dans la copie de travail. */
export interface StashOutcome {
  id: string;
  /** Fichiers suivis pris (modifiés, indexés, ajoutés, supprimés). */
  files: number;
  /** Fichiers non suivis pris. */
  untracked: number;
  /** Modifications laissées aussi dans la copie de travail (option « conserver »). */
  kept: boolean;
  /** Sans « conserver » : fichiers encore modifiés après le stash (les premiers). */
  remaining: string[];
  remainingCount: number;
}

export type MergeOutcome = 'up-to-date' | 'fast-forward' | 'merged' | 'conflicts';
export type RebaseOutcome = 'up-to-date' | 'done' | 'conflicts';

/* ── Rebase interactif (`crates/gitsune-core/src/interactive.rs`) ───────────── */

/**
 * Que faire d'un commit : le garder, le renommer, le fondre dans le commit gardé précédent
 * (messages réunis, ou le sien seul pour fixup), le supprimer.
 */
export type TodoAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop';

/** Un commit à réécrire. */
export interface TodoCommit {
  commit: CommitSummary;
  /** Message complet. */
  message: string;
  /** Déjà sur la branche suivie : le réécrire demandera un push forcé. */
  pushed: boolean;
}

/** Ce qu'un rebase interactif peut réécrire. */
export interface RebaseTodo {
  /** Commit sur lequel les commits sont rejoués (`null` : depuis le premier commit). */
  base: string | null;
  /** HEAD à la préparation (l'exécution refuse si la branche a bougé). */
  head: string;
  /** Branche courante (`null` : HEAD détachée). */
  branch: string | null;
  /** Du plus ancien au plus récent. */
  commits: TodoCommit[];
}

/** Étape demandée au moteur, dans l'ordre voulu (du plus ancien au plus récent). */
export interface TodoStep {
  id: string;
  action: TodoAction;
  /** Nouveau message du commit gardé (reword, ou message d'un groupe squash). */
  message: string | null;
}

/** Résultat : branche réécrite, rien à changer, ou conflit (rien n'est alors modifié). */
export interface InteractiveResult {
  outcome: 'done' | 'unchanged' | 'conflict';
  head: string | null;
  /** Commits réécrits. */
  rewritten: number;
  conflict: { commit: CommitSummary; files: string[] } | null;
}

export interface MergeOptions {
  /** Toujours créer un commit de fusion (`--no-ff`). */
  noFastForward: boolean;
  /** Message du commit de fusion (défaut : « Merge branch 'x' »). */
  message?: string;
  /** Comme `--no-verify` : `pre-merge-commit` et `commit-msg` sont sautés. */
  noVerify?: boolean;
}

export type ResetMode = 'soft' | 'mixed' | 'hard';

/**
 * Moteur des transferts (clonage, fetch, partie fetch du pull) : libgit2 embarqué, ou le Git
 * externe (système ou distribution embarquée), plus rapide sur un gros dépôt.
 */
export type GitEngine = 'embedded' | 'external';

/** Git externe disponible pour les transferts (Réglages › Git). */
export interface ExternalGitInfo {
  available: boolean;
  path: string | null;
  version: string | null;
}

export interface PullOptions {
  remote?: string;
  engine?: GitEngine;
  /** Rebaser plutôt que fusionner. */
  rebase: boolean;
  /** Avance rapide seulement (`pull.ff=only`) : erreur `notFastForward` sinon. */
  ffOnly?: boolean;
  accountId?: string;
  /** Compte de chaque remote (nom → compte) : prime sur `accountId`. */
  remoteAccounts?: Record<string, string>;
  /** Comme `--no-verify` : hooks de fusion ou `pre-rebase` sautés. */
  noVerify?: boolean;
  /** Récupérer tous les remotes (élagués si `prune`), pas seulement celui de la branche. */
  fetchAll?: boolean;
  prune?: boolean;
}

export interface PushOptions {
  remote?: string;
  /** Branche locale à pousser (défaut : la branche courante). */
  branch?: string;
  /** Forcer (avec vérification de l'état distant connu, comme `--force-with-lease`). */
  force: boolean;
  /** Pousser aussi les tags. */
  tags: boolean;
  accountId?: string;
  /** Compte de chaque remote (nom → compte) : prime sur `accountId`. */
  remoteAccounts?: Record<string, string>;
  /** Comme `git push --no-verify` : le hook `pre-push` ne s'exécute pas. */
  noVerify?: boolean;
}

export interface FetchOptions {
  /** Défaut : tous les remotes. */
  remote?: string;
  engine?: GitEngine;
  prune: boolean;
  accountId?: string;
  /** Compte de chaque remote (nom → compte) : prime sur `accountId`. */
  remoteAccounts?: Record<string, string>;
}

/** Accès à un remote vérifié (`verifyRemote`) : ce qu'il annonce. */
export interface RemoteCheck {
  branches: number;
  tags: number;
  defaultBranch: string | null;
}

export interface CloneOptions {
  url: string;
  engine?: GitEngine;
  /** Dossier parent ; le dépôt est cloné dans `parent/<nom>`. */
  parent: string;
  /** Nom du dossier (défaut : déduit de l'URL). */
  name?: string;
  accountId?: string;
  /** Initialiser et récupérer aussi les sous-modules (récursivement). */
  submodules?: boolean;
  /** Branche à extraire après le clonage (défaut : celle du remote). */
  branch?: string;
}

/** État d'un sous-module dans la copie de travail. */
export type SubmoduleStatus = 'uninitialized' | 'up-to-date' | 'modified' | 'dirty' | 'missing';

export interface SubmoduleInfo {
  name: string;
  /** Chemin relatif au dépôt principal (séparateur « / »). */
  path: string;
  url: string | null;
  branch: string | null;
  /** Commit enregistré dans HEAD du dépôt principal. */
  headId: string | null;
  /** Commit enregistré dans l'index du dépôt principal. */
  indexId: string | null;
  /** Commit extrait dans le sous-module. */
  workdirId: string | null;
  status: SubmoduleStatus;
}

/** Progression d'une opération réseau (évènement `gitsune://progress`). */
/** Niveau d'une entrée du journal de l'application (fichiers, côté moteur). */
export type LogLevel = 'error' | 'warn' | 'info';

/**
 * Fichiers ou dossiers glissés sur la fenêtre : entrée (nombre d'éléments, leurs chemins
 * ne sont connus qu'au dépôt), sortie sans dépôt, dépôt (chemins absolus).
 */
export type FileDropEvent =
  { kind: 'enter'; count: number } | { kind: 'leave' } | { kind: 'drop'; paths: string[] };

export interface ProgressEvent {
  opId: string;
  phase: 'counting' | 'receiving' | 'resolving' | 'checkout' | 'pushing' | 'downloading' | 'done';
  current: number;
  total: number;
  bytes: number;
}

/*
 * Aides IA : types du contrat de `bestiaire-ai` (kit du Bestiaire), sérialisés tels quels
 * par les commandes de Gitsune.
 */

/**
 * Fournisseur d'IA : Claude, OpenAI, Gemini (clé d'API), GitHub Copilot (sa CLI), modèle
 * local (serveur compatible OpenAI : LM Studio, Ollama…, sans clé) ou point d'accès
 * compatible OpenAI avec sa clé (Azure OpenAI, Mistral, OpenRouter…).
 */
export type AiService = AiProvider;
export type { AiChunk, AiKeyedService, AiKeyHolder, AiText, CopilotAuth, CopilotStatus };

/** Aides IA : clés enregistrées (les clés elles-mêmes ne quittent jamais le moteur). */
export type AiStatus = AiKeyStatus;

/** Code à saisir sur GitHub pour connecter Copilot CLI (flux « device code »). */
export type CopilotDeviceCode = CopilotCode;

/** Message de commit à rédiger : dépôt, modèle, langue à défaut d'historique, convention. */
export interface AiCommitMessageRequest {
  provider: AiService;
  path: string;
  model: string;
  /** Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI. */
  endpoint?: string;
  /** Langue de l'interface, en toutes lettres et en anglais (« French »). */
  language: string;
  convention: { types: string[]; scopes: string[] } | null;
  maxSummary: number;
}

/** Réponse portant sur un diff ; `truncated` : fichiers seulement résumés (diff trop long). */
export interface AiAnswer extends AiText {
  truncated: string[];
}

/** Aide portant sur un dépôt : explication d'un commit (`commit`), revue du diff indexé. */
export interface AiRepoRequest {
  provider: AiService;
  path: string;
  model: string;
  /** Adresse du serveur, pour un modèle local ou un point d'accès compatible OpenAI. */
  endpoint?: string;
  /** Langue de la réponse (« French »). */
  language: string;
  commit?: string;
  /** Branche à expliquer, et sa base de comparaison (branche principale…). */
  branch?: string;
  base?: string;
}

/** Un conflit d'un fichier, avec quelques lignes de contexte de chaque côté. */
export interface AiConflictPart {
  /** Rang du conflit dans le fichier (0, 1…). */
  index: number;
  before: string;
  ours: string;
  theirs: string;
  base: string | null;
  after: string;
}

/** Résolution des conflits d'un fichier à proposer. */
export interface AiConflictsRequest {
  provider: AiService;
  model: string;
  /** Adresse du serveur, pour un modèle local (`http://localhost:1234/v1`). */
  endpoint?: string;
  language: string;
  file: string;
  oursLabel: string;
  theirsLabel: string;
  conflicts: AiConflictPart[];
}

/** Propositions reçues ; `omitted` : conflits non envoyés faute de place. */
export interface AiConflicts extends AiText {
  omitted: number;
}

/** Script de hook à écrire ou modifier : ce qu'il doit faire, d'après le script actuel. */
export interface AiHookScriptRequest {
  provider: AiService;
  model: string;
  /** Adresse du serveur, pour un modèle local (`http://localhost:1234/v1`). */
  endpoint?: string;
  /** Langue des commentaires et des messages du script (« French »). */
  language: string;
  hook: string;
  /** Paramètres du hook, tels que l'aide les décrit. */
  params: string;
  script: string;
  instruction: string;
}

/** Fichier lu par les assistants (skill, instructions…) à écrire ou modifier par l'IA. */
export interface AiAssistantFileRequest {
  provider: AiService;
  model: string;
  /** Adresse du serveur, pour un modèle local (`http://localhost:1234/v1`). */
  endpoint?: string;
  language: string;
  kind: 'skill' | 'instructions' | 'prompt' | 'agent';
  /** Chemin ou nom du fichier, pour le contexte. */
  path: string;
  /** Assistants qui le lisent (« Claude Code »…). */
  tools: string[];
  content: string;
  instruction: string;
}

/** Skill personnelle (`~/.claude/skills/<nom>`, `~/.copilot/skills/<nom>`). */
/**
 * Registre des dépôts (`<config>/repositories.json`, moteur `registry.rs`) : récents, nom
 * donné à l'onglet, étiquettes et espaces de travail, lisible par d'autres programmes.
 */
export interface Registry {
  version: number;
  /** Dernière modification (ms) : la copie la plus récente l'emporte au lancement. */
  updatedAt: number;
  repos: RegistryRepo[];
  labels: { id: string; name: string; color: string }[];
  workspaces: string[];
}

export interface RegistryRepo {
  /** Identifiant stable (attribué par le moteur ; l'interface n'en a pas besoin). */
  id?: string;
  path: string;
  /** Nom donné à l'onglet. */
  name?: string;
  /** Identifiants d'étiquettes. */
  labels?: string[];
  recent?: { lastOpened: number; opens: number; pinned: boolean };
  /** Icône choisie (paramètres du dépôt). */
  icon?: RepoIcon;
}

/** Icône d'un dépôt : nom dans le catalogue de l'interface, couleur des groupes d'onglets. */
export interface RepoIcon {
  name: string;
  color: string;
  /** SVG pris dans le dépôt : chemin relatif et copie (data URL). */
  file?: string;
  data?: string;
}

/* ── Agents cloud ──────────────────────────────────────────────────────────── */

/** État d'une tâche ou session de l'agent cloud de Copilot. */
export type AgentState =
  | 'queued'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'idle'
  | 'waiting_for_user'
  | 'timed_out'
  | 'cancelled';

/** Tâche confiée à l'agent cloud de Copilot (API « agent tasks » de GitHub). */
export interface AgentTask {
  id: string;
  name: string;
  state: AgentState | string;
  htmlUrl: string | null;
  createdAt: UnixTime;
  updatedAt: UnixTime;
  sessionCount: number;
  /** Branche produite et sa base. */
  branch: string | null;
  base: string | null;
  hasPull: boolean;
}

export interface AgentSession {
  id: string;
  name: string | null;
  state: AgentState | string;
  prompt: string | null;
  model: string | null;
  headRef: string | null;
  baseRef: string | null;
  createdAt: UnixTime;
  completedAt: UnixTime | null;
  error: string | null;
  /** Consommation : quantité et unité (`premium_requests`, `ai_credits`). */
  usage: [number, string] | null;
}

export interface AgentTaskDetail extends AgentTask {
  sessions: AgentSession[];
}

/** Tâches du dépôt ; `supported` faux sans remote GitHub ni compte. */
export interface AgentTaskList {
  supported: boolean;
  hosted: HostedRepo | null;
  accountId: string | null;
  items: AgentTask[];
  error: AppError | null;
}

export interface NewAgentTask {
  prompt: string;
  baseRef?: string | null;
  model?: string | null;
  customAgent?: string | null;
  createPullRequest: boolean;
}

/** Session Claude Code retrouvée dans les commits (pied `Claude-Session:`). */
export interface AgentSessionTrace {
  url: string;
  title: string;
  commit: string;
  time: UnixTime;
  author: string;
  commits: number;
  branches: string[];
}

/** Serveur MCP de Gitsune : activé ou non, commande qui le lance, outils proposés. */
export interface McpInfo {
  enabled: boolean;
  /** Outils d'écriture activés (confirmés dans Gitsune). */
  writeTools: boolean;
  command: string;
  args: string[];
  tools: string[];
  writeToolNames: string[];
}

/** Outil MCP d'écriture (`gitsune_core::mcp`), demandé par un assistant de code. */
export type McpWriteTool =
  'create_branch' | 'checkout' | 'commit' | 'stash' | 'fetch' | 'pull' | 'push' | 'open_repository';

/**
 * Demande d'un outil MCP d'écriture, reçue par le pont (`src-tauri/src/mcp_bridge.rs`) :
 * dépôt déjà résolu parmi ceux connus de Gitsune, arguments vérifiés par le serveur.
 */
export interface McpRequest {
  id: string;
  tool: McpWriteTool;
  repository: string;
  arguments: {
    name?: string;
    from?: string | null;
    checkout?: boolean;
    branch?: string | null;
    message?: string;
    stageAll?: boolean;
    includeUntracked?: boolean;
  };
  /** Assistant qui la fait (`clientInfo` de MCP : « Claude Code », « Visual Studio Code »…). */
  client: string | null;
}

/** Dépôt reconnu à son identifiant : déplacé (`from`) ou à rétablir (registre perdu). */
export interface RegistryRelink {
  path: string;
  from: string | null;
  name: string | null;
  labels: { name: string; color: string }[];
  icon: RepoIcon | null;
}

export interface PersonalSkill {
  name: string;
  target: SkillTarget;
  /** Chemin de `SKILL.md`. */
  path: string;
  description: string | null;
  /** Source partagée qui l'a déployée : lecture seule ici. */
  source: string | null;
  extraFiles: number;
}

/** Outil de fusion externe connu (WinMerge…) : arguments par défaut, chemin trouvé. */
export interface MergeToolInfo {
  id: string;
  name: string;
  args: string;
  path: string | null;
}

/** Outil de fusion choisi : programme, et arguments (`$BASE`, `$LOCAL`, `$REMOTE`, `$MERGED`). */
export interface MergeToolConfig {
  path: string;
  args: string;
}

/** Programmes approuvés côté moteur (confirmation native) : seuls ceux-là sont lancés. */
export interface Programs {
  /** Commande du terminal (`null` : celui du système). */
  terminal: string | null;
  mergeTool: MergeToolConfig | null;
  /** Commandes personnalisées (scripts lancés dans un terminal). */
  commands: CustomCommand[];
}

/** Shell d'un profil de terminal : comment y exécuter un script (`none` : pas de script). */
export type ShellKind = 'powershell' | 'cmd' | 'posix' | 'none';

/** Sorte de terminal (libellé traduit : `run.tools.*`). */
export type TerminalTool =
  | 'windows-terminal'
  | 'pwsh'
  | 'windows-powershell'
  | 'cmd'
  | 'git-bash'
  | 'wsl'
  | 'vs-powershell'
  | 'vs-cmd'
  | 'mac-terminal'
  | 'iterm'
  | 'linux';

/** Terminal ou shell installé, détecté par le moteur (`src-tauri/src/terminal.rs`). */
export interface TerminalProfile {
  /** Identifiant stable (`pwsh`, `vs-powershell:<instance>`, `linux:konsole`…). */
  id: string;
  tool: TerminalTool;
  /** Précision : édition de Visual Studio, programme du terminal Linux. */
  detail: string | null;
  shell: ShellKind;
}

/** Gestionnaire de paquets d'un projet JavaScript. */
export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

/** Scripts d'un package.json du dépôt (lus par le moteur). */
export interface PackageScripts {
  /** Dossier du package.json, relatif au dépôt, avec des `/` (vide : la racine). */
  dir: string;
  manager: PackageManager;
  scripts: { name: string; command: string }[];
}

/** Interpréteur d'un fichier de script (`.ps1`, `.cmd`/`.bat`, `.sh`, `.mjs`…, `.py`). */
export type ScriptKind = 'powershell' | 'batch' | 'shell' | 'node' | 'python';

/** Fichier de script du dépôt, exécuté dans son dossier. */
export interface ScriptFile {
  /** Chemin relatif au dépôt, avec des `/`. */
  path: string;
  kind: ScriptKind;
}

/** Ce qu'un dépôt propose d'exécuter (lu par le moteur selon `ScriptScan`). */
export interface RepoScripts {
  /** package.json qui ont des scripts, la racine d'abord. */
  packages: PackageScripts[];
  /** Fichiers de script, ceux de la racine d'abord. */
  files: ScriptFile[];
  /** Dépôt trop grand : parcours arrêté, liste partielle. */
  truncated: boolean;
}

/** Où chercher les scripts d'un dépôt (ses paramètres › Commandes). */
export interface ScriptScan {
  /** Aussi dans les sous-dossiers (sinon : la racine seule). */
  subfolders: boolean;
  /** Fichiers de script (.ps1, .sh, .mjs…) en plus des package.json. */
  files: boolean;
}

/** Options d'un script trouvé dans un dépôt (ses paramètres › Commandes). */
export interface ScriptOptions {
  /** Masqué du menu Commandes et de la palette. */
  hidden?: boolean;
  /** Exécuté en administrateur (invite UAC sous Windows, `sudo` ailleurs). */
  admin?: boolean;
  /**
   * Profil où l'exécuter (PowerShell de Visual Studio…), choisi pour ce script ; absent :
   * choix automatique d'après le type de fichier (`scriptRunnerFor`).
   */
  profile?: string;
}

/** Commande personnalisée : script exécuté dans un terminal, dans le dossier du dépôt. */
export interface CustomCommand {
  id: string;
  name: string;
  /** Script (plusieurs lignes), pour le shell du profil. */
  script: string;
  /** Profil du terminal (`null` : shell par défaut des scripts). */
  profile: string | null;
  /** Dépôt où la commande est proposée (`null` : tous). */
  repo: string | null;
  /** Masquée du menu Commandes et de la palette (toujours dans les paramètres). */
  hidden?: boolean;
  /**
   * Exécutée en administrateur (invite UAC sous Windows, `sudo` ailleurs) ; l'activer fait
   * confirmer la commande à nouveau par le moteur.
   */
  admin?: boolean;
}

/** Environnement d'affichage vu du moteur (`src-tauri/src/display.rs`). */
export interface DisplayInfo {
  /** Session Windows ouverte à distance (Bureau à distance, RDP). */
  remoteSession: boolean;
  /** Taille du texte demandée au système (1 : normale, 1,25 : 125 %…). */
  textScale: number;
}

/** Fichier après le passage de l'outil de fusion. */
export interface MergeToolResult {
  changed: boolean;
  /** Il reste des marqueurs de conflit. */
  markers: boolean;
  /** Texte du fichier (`null` : binaire). */
  content: string | null;
}

/** Fichier en conflit : les trois versions et le contenu actuel (avec marqueurs). */
export interface ConflictFile {
  path: string;
  base: string | null;
  ours: string | null;
  theirs: string | null;
  current: string;
  binary: boolean;
  /** Libellés des deux côtés (« HEAD » / « feature/x »), pour l'interface. */
  oursLabel: string;
  theirsLabel: string;
}

export type FlowKind = 'feature' | 'release' | 'hotfix' | 'bugfix' | 'support';

/** Git Flow, compatible avec `git flow` (AVH) : mêmes clés de configuration. */
export interface FlowConfig {
  enabled: boolean;
  master: string;
  develop: string;
  prefixes: Record<FlowKind, string>;
  versionTag: string;
  /** Garder les branches terminées (`gitflow.<type>.finish.keep`). */
  keepBranches: boolean;
  /** Taguer les releases et hotfixes terminés (inverse de `gitflow.<type>.finish.notag`). */
  tag: boolean;
}

export interface FlowFinishOptions {
  /** Message du tag (release, hotfix) ; vide : pas de tag. */
  tagMessage?: string;
  keepBranch: boolean;
}

export interface LfsInfo {
  /** Git LFS est utilisable (binaire embarqué ou installé). */
  available: boolean;
  version: string | null;
  /** Le dépôt utilise LFS (motifs `filter=lfs` dans .gitattributes). */
  enabled: boolean;
  patterns: string[];
}

/** Motif suivi par LFS et nombre de fichiers suivis qu'il concerne. */
export interface LfsPatternFiles {
  pattern: string;
  files: number;
}

/** État détaillé de Git LFS dans un dépôt (paramètres du dépôt › LFS). */
export interface LfsStatus {
  available: boolean;
  version: string | null;
  /** Filtres LFS configurés (`git lfs install`, pour ce dépôt ou globalement). */
  installed: boolean;
  patterns: LfsPatternFiles[];
  /** Fichiers suivis enregistrés comme pointeurs LFS, et taille totale de leurs objets. */
  files: number;
  size: number;
  /** Pointeurs dont le contenu n'est pas téléchargé (la copie de travail est le pointeur). */
  missing: number;
  missingSamples: string[];
  /** Fichiers couverts par un motif LFS mais indexés en entier (hors LFS). */
  unconverted: number;
  unconvertedSamples: string[];
  /** Cache local `.git/lfs/objects`. */
  cacheSize: number;
  cacheObjects: number;
}

/* ── Comptes et hébergeurs ─────────────────────────────────────────────────── */

export type ProviderKind = 'github' | 'azure' | 'gitlab' | 'bitbucket' | 'generic';

/** Dépôt hébergé, déduit de l'URL d'un remote. */
export interface HostedRepo {
  provider: ProviderKind;
  host: string;
  owner: string;
  name: string;
  /** Azure DevOps : projet. */
  project: string | null;
  webUrl: string;
}

export interface Account {
  id: string;
  provider: ProviderKind;
  /** Libellé choisi (« Perso », « Travail »). */
  label: string;
  /** Hôte (github.com, dev.azure.com, gitlab.example.com…). */
  host: string;
  username: string;
  /** Adresse utilisée pour signer les commits avec ce compte (optionnel). */
  email: string | null;
  /**
   * Azure DevOps : organisation (dev.azure.com) ou chemin de la collection sur un Azure
   * DevOps Server (`tfs/DefaultCollection`).
   */
  organization: string | null;
  /** Façon de s'authentifier (jeton par défaut). */
  auth?: AccountAuth;
  /**
   * Filtre des noms de dépôts (`equipe-*  !*-legacy`, `lib/repoPattern.ts`) : dépôts
   * proposés au clone, pull requests de l'organisation.
   */
  repoFilter?: string | null;
  /** Clé SSH propre au compte (sinon : agent SSH puis clés usuelles de ~/.ssh). */
  sshKeyPath: string | null;
  avatarUrl: string | null;
  /** Un jeton est rangé dans le trousseau du système. */
  hasToken: boolean;
  hasSshPassphrase: boolean;
  /**
   * Compte par défaut de son hôte : utilisé quand aucun compte n'est choisi pour le dépôt et
   * qu'aucun ne correspond à son propriétaire (au plus un par hôte).
   */
  isDefault: boolean;
}

/**
 * Authentification d'un compte : jeton (PAT), connexion Microsoft Entra ID (Azure DevOps
 * Services, SSO) ou compte Windows de la session (Azure DevOps Server, Kerberos / NTLM).
 */
export type AccountAuth = 'token' | 'entra' | 'windows';

/** Code de connexion Microsoft à saisir dans le navigateur. */
export interface DeviceCode {
  flowId: string;
  userCode: string;
  verificationUri: string;
  /** Validité du code (secondes). */
  expiresIn: number;
}

export interface AccountInput {
  id?: string;
  provider: ProviderKind;
  label: string;
  host: string;
  username: string;
  email: string | null;
  organization: string | null;
  auth?: AccountAuth;
  /** Connexion Microsoft terminée à enregistrer (son jeton reste dans le moteur). */
  entraFlow?: string | null;
  /** Connexion par code GitHub terminée à enregistrer (son jeton reste dans le moteur). */
  deviceFlow?: string | null;
  repoFilter?: string | null;
  sshKeyPath: string | null;
  /** `undefined` : inchangé ; chaîne vide : supprimé. */
  token?: string;
  sshPassphrase?: string;
}

export interface AccountCheck {
  ok: boolean;
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
  /** Adresse publique du compte (préremplit l'adresse des commits). */
  email: string | null;
  error: AppError | null;
  /**
   * Portées utiles à Gitsune absentes du jeton (jeton classique GitHub ; vide si on ne peut
   * pas le savoir, jeton à granularité fine compris).
   */
  missingScopes: string[];
}

export interface RemoteRepo {
  accountId: string;
  provider: ProviderKind;
  fullName: string;
  name: string;
  owner: string;
  description: string | null;
  httpsUrl: string;
  sshUrl: string | null;
  webUrl: string;
  private: boolean;
  fork: boolean;
  defaultBranch: string | null;
  language: string | null;
  updatedAt: UnixTime | null;
}

export type ReviewState =
  'approved' | 'changes-requested' | 'review-required' | 'commented' | 'none';
export type CheckState = 'success' | 'failure' | 'pending' | 'neutral' | 'none';

export interface CheckRun {
  name: string;
  state: CheckState;
  url: string | null;
}

export interface Reviewer {
  name: string;
  avatarUrl: string | null;
  state: ReviewState;
}

export interface PullRequest {
  id: string;
  number: number;
  title: string;
  author: string;
  authorAvatar: string | null;
  sourceBranch: string;
  targetBranch: string;
  url: string;
  draft: boolean;
  state: 'open' | 'merged' | 'closed';
  review: ReviewState;
  reviewers: Reviewer[];
  checks: CheckState;
  checkRuns: CheckRun[];
  comments: number;
  additions: number | null;
  deletions: number | null;
  createdAt: UnixTime;
  updatedAt: UnixTime;
}

/** Référence qui désigne un objet absent de la copie (dépôt abîmé, fetch interrompu). */
export interface BrokenRef {
  /** Nom complet (`refs/remotes/origin/feature`). */
  name: string;
  kind: 'remote' | 'local' | 'tag' | 'other';
  /** Objet absent. */
  target: string;
  /** Branche courante : ne peut pas être retirée. */
  current: boolean;
}

/** Dépôt d'une organisation (archivés exclus), pour le panneau de ses pull requests. */
export interface OrgRepo {
  name: string;
  private: boolean;
  /** Pull requests ouvertes : les dépôts sans PR ne sont pas interrogés. */
  openPrs: number;
  pushedAt: UnixTime;
}

export interface OrgRepos {
  owner: string;
  /** Compte connecté (filtre « à relire par moi »). */
  viewer: string;
  repos: OrgRepo[];
  truncated: boolean;
}

/** Pull request ouverte d'une organisation, avec son dépôt. */
export interface OrgPullRequest extends PullRequest {
  repo: string;
}

export interface OrgPullRequests {
  items: OrgPullRequest[];
  /** Dépôts illisibles (droits, dépôt renommé…) et l'erreur. */
  failed: { repo: string; error: AppError }[];
}

/** PR à lister : ouvertes, fermées (fusionnées ou abandonnées) ou toutes. */
export type PrFilter = 'open' | 'closed' | 'all';

/** « Mon travail » : vos pull requests et celles à relire, pour un compte. */
export interface MyPullRequests {
  accountId: string;
  provider: ProviderKind;
  /** Vos pull requests ouvertes (`repo` : `propriétaire/dépôt`). */
  authored: OrgPullRequest[];
  reviewRequested: OrgPullRequest[];
  /** Lecture en échec pour ce compte. */
  error: AppError | null;
}

/** Branche locale qui attend quelque chose de vous (« Mon travail »). */
export interface BranchWork {
  name: string;
  /** Branche suivie ; `null` : jamais poussée. */
  upstream: string | null;
  /** Branche suivie supprimée sur le serveur. */
  gone: boolean;
  ahead: number;
  behind: number;
  current: boolean;
  lastCommit: { summary: string; time: UnixTime; author: string } | null;
}

/** Travail en attente dans un dépôt (« Mon travail »). */
export interface RepoWork {
  path: string;
  name: string;
  /** Dépôt illisible : rien d'autre n'est rempli. */
  missing: boolean;
  branch: string | null;
  hosted: HostedRepo | null;
  branches: BranchWork[];
  stashes: number;
}

export interface PullRequestList {
  /** L'hébergeur du remote sait lister ses PR (et un compte y est associé). */
  supported: boolean;
  hosted: HostedRepo | null;
  accountId: string | null;
  items: PullRequest[];
  error: AppError | null;
}

/* ── Revue de pull requests ──────────────────────────────────────────────── */

/** Côté du diff : ancienne version (ligne supprimée) ou nouvelle. */
export type DiffSide = 'left' | 'right';

/** Fichier modifié par une PR ; `patch` absent : binaire ou trop gros pour l'hébergeur. */
export interface PrFile {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  patch: string | null;
  /**
   * État « vu » chez l'hébergeur (GitHub) ; absent : non suivi par l'hébergeur, Gitsune le
   * garde sur la machine (`store/reviewViewed.ts`).
   */
  viewed?: FileViewed | null;
  /**
   * Diff que l'hébergeur ne donne pas (trop gros), demandé à la copie locale (interface
   * seulement) : `loaded` (dans `patch`) ou `binary` (pas de diff possible).
   */
  localPatch?: 'loaded' | 'binary';
}

/** Fichier vu par le relecteur, ou modifié depuis (`dismissed`, comme GitHub). */
export type FileViewed = 'viewed' | 'unviewed' | 'dismissed';

export interface PrComment {
  id: string;
  author: string;
  authorAvatar: string | null;
  body: string;
  createdAt: UnixTime;
  url: string | null;
}

/** Fil de discussion d'une ligne (ou d'une plage) ; `line` nulle : fil obsolète. */
export interface PrThread {
  id: string;
  path: string;
  line: number | null;
  startLine: number | null;
  originalLine: number | null;
  side: DiffSide;
  outdated: boolean;
  resolved: boolean;
  canResolve: boolean;
  canReply: boolean;
  comments: PrComment[];
}

/** Événement de la conversation : commentaire général, ou revue avec sa décision. */
export interface PrEvent {
  id: string;
  kind: 'comment' | 'review';
  author: string;
  authorAvatar: string | null;
  body: string;
  state: ReviewState | null;
  createdAt: UnixTime;
  url: string | null;
}

/** Actions de revue offertes par l'hébergeur (les autres sont masquées). */
export interface ReviewFeatures {
  lineComments: boolean;
  approve: boolean;
  requestChanges: boolean;
  resolveThreads: boolean;
  /** L'état « vu » des fichiers est tenu par l'hébergeur (GitHub), sinon par Gitsune. */
  viewedSync?: boolean;
}

export interface PrDetail {
  id: string;
  number: number;
  title: string;
  body: string;
  url: string;
  author: string;
  authorAvatar: string | null;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  sourceBranch: string;
  targetBranch: string;
  /** Commit relu : les commentaires de ligne s'y rattachent. */
  headSha: string;
  /** Commit de la branche visée d'où part le diff (vide si inconnu). */
  baseSha?: string;
  viewer: string;
  viewerIsAuthor: boolean;
  review: ReviewState;
  reviewers: Reviewer[];
  files: PrFile[];
  /** Fichiers ou fils incomplets (très grosse PR). */
  truncated: boolean;
  /** Diff calculé localement (Azure DevOps) sans les commits de la PR : un fetch les apporte. */
  missingCommits: boolean;
  events: PrEvent[];
  threads: PrThread[];
  features: ReviewFeatures;
}

/** Commentaire de ligne d'une revue en attente (`startLine` : début d'une plage). */
export interface NewReviewComment {
  path: string;
  line: number;
  startLine?: number | null;
  side: DiffSide;
  /** Même ligne de l'autre côté, pour une ligne de contexte (exigée par GitLab). */
  otherLine?: number | null;
  body: string;
}

export type ReviewEvent = 'comment' | 'approve' | 'request-changes';

/** Revue envoyée d'un bloc : décision, synthèse et commentaires en attente. */
export interface ReviewSubmission {
  event: ReviewEvent;
  body: string;
  commitId: string;
  comments: NewReviewComment[];
}

/** Revue d'une PR par l'IA : titre, description et patchs des fichiers. */
export interface AiPrReviewRequest {
  provider: AiService;
  model: string;
  endpoint?: string;
  language: string;
  title: string;
  description: string;
  files: { path: string; patch: string | null; additions: number; deletions: number }[];
}

/* ── Issues et projets (GitHub, GitLab, Azure Boards, Bitbucket) ──────────── */

export interface IssueUser {
  /** Identifiant chez l'hébergeur : login, adresse (Azure), UUID (Bitbucket). */
  login: string;
  avatarUrl: string | null;
  /** Nom affiché quand il diffère de l'identifiant (Azure, Bitbucket, GitLab). */
  name?: string | null;
}

export interface IssueLabel {
  name: string;
  /**
   * Couleur de l'hébergeur en hexadécimal sans `#` (donnée : affichée telle quelle) ; vide
   * quand l'hébergeur n'en a pas (tags Azure, composantes Bitbucket).
   */
  color: string;
  description: string | null;
}

export type IssueState = 'open' | 'closed';
export type IssueStateReason = 'completed' | 'not-planned' | 'reopened' | 'duplicate';

export interface Issue {
  /** Identifiant global (nœud GraphQL chez GitHub) : sert à l'ajout à un projet. */
  id: string;
  number: number;
  title: string;
  state: IssueState;
  stateReason: IssueStateReason | null;
  author: IssueUser | null;
  labels: IssueLabel[];
  assignees: IssueUser[];
  comments: number;
  milestone: string | null;
  url: string;
  createdAt: UnixTime;
  updatedAt: UnixTime;
  closedAt: UnixTime | null;
  /** Type d'élément : `Bug`, `User Story`… (Azure), `bug`, `task`… (Bitbucket). */
  workItemType?: string | null;
  /** État nommé par l'hébergeur quand il est plus fin qu'ouverte/fermée (`Active`, `on hold`…). */
  stateName?: string | null;
}

export interface IssueComment {
  id: string;
  author: IssueUser | null;
  body: string;
  url: string;
  createdAt: UnixTime;
}

export interface LinkedPullRequest {
  number: number;
  title: string;
  url: string;
  state: 'open' | 'merged' | 'closed';
}

/** Place d'une issue dans un projet (colonne : nom de l'option « Status »). */
export interface IssueProjectItem {
  itemId: string;
  projectId: string;
  projectNumber: number;
  projectTitle: string;
  projectUrl: string;
  status: string | null;
}

export interface IssueDetail {
  issue: Issue;
  body: string;
  comments: IssueComment[];
  linkedPullRequests: LinkedPullRequest[];
  projects: IssueProjectItem[];
  /** Projets illisibles (portée `read:project` absente…) : le reste du détail est là. */
  projectsError: AppError | null;
}

/** Issues à lister : état, étiquettes (toutes requises), filtres « moi », texte libre. */
export interface IssueQuery {
  state: PrFilter;
  labels: string[];
  assignedToMe: boolean;
  createdByMe: boolean;
  search: string;
}

export interface IssueList {
  /** L'hébergeur du remote gère les issues et un compte y est associé. */
  supported: boolean;
  hosted: HostedRepo | null;
  accountId: string | null;
  /** Identifiant du compte chez l'hébergeur. */
  viewer: string | null;
  items: Issue[];
  /** Nombre total de résultats (la liste est limitée aux 50 plus récents). */
  total: number;
  error: AppError | null;
}

export interface IssueMeta {
  labels: IssueLabel[];
  assignees: IssueUser[];
  viewer: string | null;
  /** Types d'élément proposés à la création (Azure, Bitbucket) ; vide : pas de choix. */
  workItemTypes?: string[];
  /** Une seule personne assignée à la fois (Azure, Bitbucket). */
  singleAssignee?: boolean;
}

/** Titre et état d'une issue (ou d'une pull request) citée par un commit. */
export interface IssueTitle {
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged';
  /** Le numéro désigne une pull request (GitHub : même numérotation que les issues). */
  pullRequest: boolean;
  url: string;
  workItemType: string | null;
}

export interface NewIssue {
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
  /** Type d'élément (voir `IssueMeta.workItemTypes`). */
  workItemType?: string | null;
}

/** Modification d'une issue : seuls les champs présents changent. */
export interface IssueUpdate {
  title?: string;
  body?: string;
  state?: IssueState;
  stateReason?: IssueStateReason;
  labels?: string[];
  assignees?: string[];
}

export interface ProjectSummary {
  id: string;
  number: number;
  title: string;
  url: string;
  owner: string;
  description: string | null;
  closed: boolean;
  /** Projet lié au dépôt (sinon : un projet de son propriétaire). */
  linked: boolean;
  items: number;
}

export interface ProjectList {
  supported: boolean;
  hosted: HostedRepo | null;
  accountId: string | null;
  items: ProjectSummary[];
  error: AppError | null;
}

export type ProjectFieldKind = 'single-select' | 'iteration' | 'other';

export interface ProjectOption {
  id: string;
  name: string;
  /**
   * Couleur nommée de GitHub (`gray`, `blue`, `green`…), traduite en variable du thème, ou
   * couleur d'étiquette en hexadécimal (listes GitLab).
   */
  color: string | null;
  description: string | null;
}

export interface ProjectField {
  id: string;
  name: string;
  kind: ProjectFieldKind;
  options: ProjectOption[];
}

export type ProjectItemKind = 'issue' | 'pull-request' | 'draft-issue' | 'redacted';

export interface ProjectItem {
  id: string;
  kind: ProjectItemKind;
  contentId: string | null;
  number: number | null;
  title: string;
  url: string | null;
  /** « open », « closed », « merged », « draft » (PR brouillon) ; `null` : brouillon d'issue. */
  state: 'open' | 'closed' | 'merged' | 'draft' | null;
  /** `owner/nom` du dépôt du contenu. */
  repository: string | null;
  labels: IssueLabel[];
  assignees: IssueUser[];
  /** Option du champ des colonnes ; `null` : sans statut. */
  status: string | null;
  /** Itération (jalon chez GitLab). */
  iteration: string | null;
  /** Type d'élément (Azure). */
  workItemType?: string | null;
}

export interface ProjectBoard {
  project: ProjectSummary;
  /** Champ des colonnes : « Status », sinon le premier champ à choix unique. */
  statusField: ProjectField | null;
  fields: ProjectField[];
  items: ProjectItem[];
  /** Le projet a plus d'éléments que ceux chargés (500). */
  truncated: boolean;
}

/** Déplacement d'un élément vers une option d'un champ à choix unique (`null` : aucune). */
export interface ProjectItemMove {
  projectId: string;
  itemId: string;
  fieldId: string;
  optionId: string | null;
}

export interface SshKey {
  path: string;
  publicKey: string;
  kind: string;
  comment: string;
  fingerprint: string;
  /** Clé ajoutée depuis un autre dossier que ~/.ssh (son emplacement est retenu). */
  imported?: boolean;
}

/* ── Accueil ───────────────────────────────────────────────────────────────── */

/**
 * Dépôt illisible : dossier disparu, droits insuffisants (répertoire d'un autre utilisateur…),
 * ou autre propriétaire refusé par Git (on peut l'ouvrir pour lui faire confiance).
 */
export type RepoProblem = 'missing' | 'denied' | 'not-owner';

export interface RepoSummary {
  path: string;
  name: string;
  exists: boolean;
  /** Pourquoi le dépôt n'a pas pu être lu (`exists` faux). */
  problem: RepoProblem | null;
  branch: string | null;
  /** Fichiers modifiés ; `null` : pas encore comptés (résumé léger, voir `changeCount`). */
  changes: number | null;
  ahead: number;
  behind: number;
  lastCommit: { summary: string; time: UnixTime; author: string } | null;
  hosted: HostedRepo | null;
}

export interface DayCount {
  /** AAAA-MM-JJ, heure locale. */
  date: string;
  count: number;
}

export interface ActivityStats {
  days: DayCount[];
  total: number;
  /** Dépôts les plus actifs sur la période. */
  repos: { path: string; name: string; count: number }[];
}

/* ── Espaces de travail ────────────────────────────────────────────────────── */

/** Dépôt trouvé dans un espace de travail. */
export interface WorkspaceRepo {
  path: string;
  /** Chemin relatif à la racine, séparé par « / » (vide : la racine est un dépôt). */
  relative: string;
}

export interface WorkspaceScan {
  root: string;
  repos: WorkspaceRepo[];
  /** Parcours interrompu : trop de dépôts (racine trop large). */
  truncated: boolean;
}

/* ── Avatars ───────────────────────────────────────────────────────────────── */

/** Avatar demandé à l'hébergeur : l'adresse d'un auteur et un de ses commits. */
export interface AvatarRequest {
  email: string;
  sha: string;
}

export interface AvatarResult {
  email: string;
  /** `null` : aucun compte de l'hébergeur ne correspond à cette adresse. */
  url: string | null;
}

/* ── Fichiers médias ──────────────────────────────────────────────────────── */

/** Côté d'une comparaison : avant ou après la modification. */
export type FileSide = 'old' | 'new';

/** Contenu binaire d'un fichier (images, vidéos), encodé en base64. */
export interface FileBlob {
  /** `null` : fichier trop volumineux pour être transmis. */
  data: string | null;
  size: number;
  mime: string | null;
}

/* ── Identité Git ─────────────────────────────────────────────────────────── */

/** Auteur des commits (`user.name`, `user.email`) ; `null` : non défini. */
export interface Identity {
  name: string | null;
  email: string | null;
}

/** Identité d'un dépôt : surcharge locale, configuration globale et celle qui s'applique. */
/* Hooks Git */

/** Dossier des hooks actifs : `.git/hooks` ou celui de `core.hooksPath`. */
/** Origine d'un hook : `.git/hooks`, `core.hooksPath`, ou hooks globaux de Gitsune. */
export type HookSource = 'git-dir' | 'hooks-path' | 'global';

export interface HookEntry {
  name: string;
  path: string;
  /** Exécutable (toujours vrai sous Windows, où Git passe par `sh`). */
  executable: boolean;
  source: HookSource;
  /** Désactivé dans Gitsune (`gitsune.disabledHooks`) : Gitsune ne le lance pas. */
  enabled: boolean;
  /** Hook du dépôt qui remplace un hook global du même nom. */
  overridesGlobal: boolean;
}

/** Dossier de hooks fourni par le dépôt (`.githooks/`, `.husky/`…) ou choisi ailleurs. */
export interface HookFolder {
  /** Relatif à la racine du dépôt s'il s'y trouve, sinon absolu. */
  path: string;
  hooks: string[];
}

export interface HooksInfo {
  /** `core.hooksPath` tel qu'écrit dans la configuration. */
  hooksPath: string | null;
  /** Dossier effectivement utilisé par Git. */
  activeDir: string;
  installed: HookEntry[];
  /** Dossiers de hooks trouvés dans le dépôt. */
  candidates: HookFolder[];
  /** Dossier des hooks globaux de Gitsune (s'il est défini). */
  globalDir: string | null;
  /** Le dépôt utilise les hooks globaux (vrai par défaut). */
  useGlobal: boolean;
}

/** Hooks globaux de Gitsune : appliqués à tous les dépôts, sauf ceux du même nom du dépôt. */
export interface GlobalHooksInfo {
  dir: string | null;
  /** Source partagée qui fournit le dossier (identifiant), le cas échéant. */
  source?: string | null;
  hooks: HookEntry[];
}

/* ── Sources partagées (voir crates/gitsune-core/src/sources.rs) ──────────── */

export type SourceKind = 'git' | 'folder';
/** Dernier tag `vX.Y.Z` (« stable »), ou tête d'une branche (« continu »). */
export type SourceChannel = 'stable' | 'continuous';
export type UpdatePolicy = 'auto' | 'prompt';
/**
 * Dossier de skills de l'utilisateur (valable dans tous les dépôts) : celui de Claude Code
 * (`~/.claude/skills`), de GitHub Copilot (`~/.copilot/skills`), ou le dossier commun à
 * plusieurs assistants (`~/.agents/skills`).
 */
export type SkillTarget = 'claude' | 'copilot' | 'agents';
/** Ressources utilisées d'une source : dépôt commun, ou dépôt dédié aux hooks / aux skills. */
export type SourceScope = 'all' | 'hooks' | 'skills';
export type DeployMode = 'link' | 'junction' | 'copy';
export type DeploymentStatus = 'ok' | 'modified' | 'kept' | 'foreign' | 'orphan' | 'failed';
export type SourceStatus =
  'up-to-date' | 'update-available' | 'error' | 'conflict' | 'not-installed';

export interface ChangeEntry {
  id: string;
  summary: string;
  author: string;
  time: UnixTime;
}

export interface Source {
  id: string;
  name: string;
  kind: SourceKind;
  /** URL du dépôt Git, ou chemin du dossier. */
  location: string;
  channel: SourceChannel;
  branch: string | null;
  policy: UpdatePolicy;
  /** Politique automatique : ajouts appliqués sans validation. */
  autoAccept: AutoAccept;
  accountId: string | null;
  current: string | null;
  currentLabel: string | null;
  previous: string | null;
  previousLabel: string | null;
  available: string | null;
  availableLabel: string | null;
  changelog: ChangeEntry[];
  lastCheck: UnixTime | null;
  lastError: AppError | null;
  targets: SkillTarget[];
  excluded: string[];
  /** Ressources utilisées (le reste du contenu est ignoré). */
  scope: SourceScope;
  /**
   * Skills cherchées aussi dans les sous-dossiers des dossiers de skills (`<thème>/<nom>/
   * SKILL.md`), pas seulement à leur premier niveau.
   */
  recursive: boolean;
  /**
   * Mise à jour automatique retenue : ce que la version disponible ajoute (hooks, skills,
   * outils autorisés, exécutables), à valider avant de l'appliquer.
   */
  review?: string[];
}

/**
 * Mise à jour automatique : ajouts appliqués sans validation (puis signalés). Les nouveaux
 * hooks sont toujours retenus.
 */
export interface AutoAccept {
  /** Nouvelles skills. */
  skills: boolean;
  /** Outils autorisés (`allowed-tools`) d'une skill modifiés. */
  tools: boolean;
  /** Nouveaux fichiers exécutables fournis avec les skills. */
  executables: boolean;
}

export interface SourceSkill {
  /** Nom du dossier de la skill, qui donne le dossier déployé (unique par source). */
  dir: string;
  /** Chemin du dossier depuis la racine de la source (`skills/<dir>`, `.github/skills/<dir>`…). */
  path: string;
  name: string;
  description: string | null;
  files: number;
}

export interface SourceContent {
  pack: { name: string | null; description: string | null; version: string | null } | null;
  hooks: string[];
  skills: SourceSkill[];
  instructions: number;
  /** Fragments d'instructions (`instructions/<nom>.md`), à déployer en blocs gérés. */
  instructionItems: SourceInstruction[];
}

export interface SourceInstruction {
  name: string;
  /** Chemin du fichier depuis la racine de la source. */
  path: string;
  title: string;
  description: string | null;
  applyTo: string | null;
}

export interface DeploymentView {
  skill: string;
  target: SkillTarget;
  path: string;
  mode: DeployMode | null;
  status: DeploymentStatus;
  detail: string | null;
}

export interface SourceView extends Source {
  status: SourceStatus;
  content: SourceContent;
  deployments: DeploymentView[];
  hooksDir: string | null;
  canRollback: boolean;
}

export interface SourcesInfo {
  sources: SourceView[];
  checkHours: number;
  claudeDir: string;
  copilotDir: string;
  agentsDir: string;
}

export interface SourceCheck {
  id: string;
  name: string;
  available: string | null;
  applied: string | null;
  changes: number;
  error: AppError | null;
  /** Mise à jour automatique retenue : ce qu'elle ajoute, à valider. */
  review?: string[];
  /** Mise à jour appliquée d'office : ce qu'elle a ajouté (accepté par les réglages). */
  added?: string[];
}

export interface SourcesCheck {
  info: SourcesInfo;
  results: SourceCheck[];
}

export interface NewSource {
  kind?: SourceKind | null;
  location: string;
  name?: string | null;
  channel: SourceChannel;
  branch?: string | null;
  /** Absente : « proposer » si la source fournit des hooks, sinon « automatique ». */
  policy?: UpdatePolicy | null;
  accountId?: string | null;
  /** Absente : hooks et skills. */
  scope?: SourceScope;
  /** Skills des sous-dossiers comprises (absente : premier niveau seulement). */
  recursive?: boolean;
}

/** Réglages d'une source : seuls les champs présents changent. */
export interface SourceOptions {
  name?: string;
  channel?: SourceChannel;
  /** Chaîne vide : branche par défaut. */
  branch?: string;
  policy?: UpdatePolicy;
  autoAccept?: AutoAccept;
  accountId?: string;
  targets?: SkillTarget[];
  excluded?: string[];
  scope?: SourceScope;
  recursive?: boolean;
}

/** Skill déployée dans les dossiers de l'utilisateur (valable dans tous les dépôts). */
export interface GlobalSkill {
  name: string;
  source: string;
  targets: SkillTarget[];
}

/* Sources partagées déployées dans un dépôt (voir crates/gitsune-core/src/repo_sources.rs) */

export type RepoItemKind = 'skill' | 'hooks' | 'instruction';
/**
 * Destination dans le dépôt : skills Claude / Copilot, hooks, bloc géré dans un fichier
 * d'instructions, ou fichier d'instructions Copilot entier.
 */
export type RepoTarget =
  | 'claude'
  | 'copilot'
  | 'hooks'
  | 'agents-md'
  | 'claude-md'
  | 'claude-local-md'
  | 'copilot-instructions'
  | 'copilot-file';
/** `local` : non commité (exclu de Git) ; `shared` : fichiers commités pour l'équipe. */
export type RepoMode = 'local' | 'shared';

export interface RepoDeploymentKey {
  sourceId: string;
  kind: RepoItemKind;
  item: string;
  target: RepoTarget;
}

export interface RepoDeployment extends RepoDeploymentKey {
  sourceName: string;
  mode: RepoMode;
  /** Chemin dans le dépôt ; hooks locaux : valeur de `core.hooksPath`. */
  path: string;
  link: DeployMode | null;
  version: string | null;
  versionLabel: string | null;
  /** Empreinte de chaque fichier écrit (bloc géré : une seule entrée, sa clé). */
  files: Record<string, string>;
  ignored: string | null;
  /** Posé par une règle de déploiement (vue « Déploiements ») ; absent : à la main. */
  byRule?: boolean;
}

export type RepoDeploymentStatus =
  'up-to-date' | 'update-available' | 'modified' | 'missing' | 'orphan' | 'source-missing';

export interface RepoDeploymentView extends RepoDeployment {
  status: RepoDeploymentStatus;
  /** Une version plus récente de la source existe (même si l'élément est modifié). */
  update: boolean;
  availableLabel: string | null;
  /** La version disponible a été ignorée (« Ignorer cette version »). */
  versionIgnored: boolean;
  /** Fichiers modifiés dans le dépôt depuis le déploiement. */
  modified: string[];
  detail: string | null;
}

export interface RepoSourceItem {
  kind: RepoItemKind;
  item: string;
  title: string;
  description: string | null;
}

export interface RepoSourceOffer {
  sourceId: string;
  sourceName: string;
  versionLabel: string | null;
  items: RepoSourceItem[];
}

export interface RepoSourcesInfo {
  deployments: RepoDeploymentView[];
  offers: RepoSourceOffer[];
}

export interface RepoDeployInput extends RepoDeploymentKey {
  mode: RepoMode;
}

export interface RepoUpdateReport {
  applied: RepoDeploymentKey[];
  conflicts: RepoDeploymentKey[];
}

/** Fichier en conflit : contenu actuel dans le dépôt et nouvelle version de la source. */
export interface SourceConflictFile {
  path: string;
  local: string;
  incoming: string;
}

/* Règles de déploiement par espace de travail (crates/gitsune-core/src/deploy_rules.rs) */

/** Élément d'une source choisi par une règle. */
export interface RuleItem {
  kind: RepoItemKind;
  item: string;
}

/** Exception d'un dépôt à la règle de son espace. */
export interface RepoException {
  excluded: boolean;
  add: RuleItem[];
  remove: RuleItem[];
}

/**
 * Règle d'une source pour un espace de travail (`root`), ou pour un dépôt hors espace
 * (`root` : chemin du dépôt).
 */
export interface DeployRule {
  sourceId: string;
  root: string;
  items: RuleItem[];
  /** `claude` et / ou `copilot`. */
  skillTargets: RepoTarget[];
  instructionTarget: RepoTarget;
  mode: RepoMode;
  /** Exceptions, par chemin de dépôt. */
  repos: Record<string, RepoException>;
}

/** Dépôt soumis au plan, avec ce que les règles y veulent. */
export interface PlanRequest {
  path: string;
  wanted: RepoDeployInput[];
}

/** Élément qu'une règle ne veut plus, laissé en place car modifié dans le dépôt. */
export interface PlanKept extends RepoDeploymentKey {
  files: string[];
}

export interface RepoPlan {
  path: string;
  add: RepoDeployInput[];
  remove: RepoDeploymentKey[];
  kept: PlanKept[];
  /** Éléments voulus déjà présents. */
  unchanged: number;
  error: AppError | null;
}

export interface RepoApplyResult {
  path: string;
  added: number;
  removed: number;
  failures: { item: string; error: AppError }[];
}

export interface RepoSourcesSummary {
  path: string;
  sources: string[];
  /** Mises à jour partagées à proposer (non ignorées). */
  pending: number;
  conflicts: number;
  /** Copies locales rafraîchies d'office. */
  refreshed: number;
}

export interface RepoIdentity {
  local: Identity;
  global: Identity;
  effective: Identity;
}

/* Paramètres d'un dépôt (`.git/config`) */

export type PullStrategy = 'merge' | 'rebase' | 'ff-only';
export type SigningFormat = 'openpgp' | 'ssh' | 'x509';
export type CommitConvention = 'none' | 'conventional';
/** `last` : la dernière choisie (écrit pour ne pas hériter d'un niveau supérieur). */
export type DefaultGraphScope = 'all' | 'current' | 'last';

/** Signature des commits écrite dans le dépôt (`null` : configuration globale). */
export interface SigningSettings {
  /** `commit.gpgsign`. */
  enabled: boolean | null;
  /** `gpg.format`. */
  format: SigningFormat | null;
  /** `user.signingkey` : identifiant OpenPGP ou chemin d'une clé SSH. */
  key: string | null;
  /** `gpg.program`, `gpg.ssh.program` ou `gpg.x509.program`, selon le format. */
  program: string | null;
}

/**
 * Paramètres propres à un dépôt : clés de Git (`pull.rebase`, `fetch.prune`,
 * `commit.gpgsign`, `commit.template`…) et clés `gitsune.*`. Le même type décrit les règles
 * communes et celles d'un espace de travail : seules les clés hiérarchiques y comptent
 * (voir `lib/ruleLevels.ts`).
 */
export interface RepoSettings {
  /** Branche principale (sinon devinée : Git Flow, develop, main, master, trunk). */
  mainBranch: string | null;
  /** Motifs des branches protégées (`main`, `release/*`…). */
  protectedBranches: string[];
  /** `null` : réglage global de Gitsune. */
  pull: PullStrategy | null;
  /** `fetch.prune` ; `null` : configuration globale, sinon activé. */
  prune: boolean | null;
  /** Minutes entre deux récupérations ; `0` : désactivée ; `null` : réglage global. */
  autoFetch: number | null;
  signing: SigningSettings;
  /** Langues du correcteur (vide : celles des réglages). */
  spellLanguages: string[];
  /** `null` : non définie à ce niveau (héritée). */
  convention: CommitConvention | null;
  /** Types proposés (vide : types par défaut). */
  conventionTypes: string[];
  /** Portées proposées (facultatives). */
  conventionScopes: string[];
  /** Refuser un message non conforme (désactivé par défaut). */
  blockNonConforming: boolean;
  /** Longueur conseillée de la première ligne (72 par défaut). */
  maxSummary: number | null;
  /** `commit.template` : fichier modèle du message. */
  template: string | null;
  /** Motifs des branches masquées (barre latérale et graphe). */
  hiddenBranches: string[];
  /** Portée du graphe à l'ouverture (`null` : héritée, sinon la dernière choisie). */
  defaultScope: DefaultGraphScope | null;
}

/** Ce qu'un export des réglages retient d'un dépôt (`crates/gitsune-core/src/transfer.rs`). */
export interface RepoSnapshot {
  path: string;
  /** Faux : dossier absent ou qui n'est plus un dépôt. */
  exists: boolean;
  /** `origin` d'abord. */
  remotes: { name: string; url: string }[];
  branch: string | null;
  /** Niveau du dépôt seulement (`.git/config`). */
  settings: RepoSettings | null;
  inherit: boolean;
}

/** Règles d'un espace de travail qui contient le dépôt. */
export interface WorkspaceLevel {
  root: string;
  name: string;
  settings: RepoSettings;
}

/** Valeurs de la configuration globale, appliquées sans réglage dans le dépôt. */
export interface InheritedSettings {
  signingEnabled: boolean;
  signingFormat: SigningFormat;
  signingKey: string | null;
  signingProgram: string | null;
  prune: boolean | null;
  template: string | null;
}

export interface RepoSettingsInfo {
  /** Niveau du dépôt (`.git/config`), celui que l'on modifie. */
  settings: RepoSettings;
  inherited: InheritedSettings;
  /** Contenu du modèle de message qui s'applique (`commit.template`), s'il est lisible. */
  templateText: string | null;
  /** Règles communes (fichier de Gitsune inclus par `~/.gitconfig`). */
  common: RepoSettings;
  /** Espace de travail qui contient le dépôt (le plus précis), et ses règles. */
  workspace: WorkspaceLevel | null;
  /** `gitsune.inherit` : faux, seules les règles du dépôt s'appliquent. */
  inherit: boolean;
  /** Ce qui s'applique (dépôt, puis espace, puis commun) : à lire partout hors édition. */
  effective: RepoSettings;
}

/** Clé de signature trouvée sur la machine (gpg, `~/.ssh`). */
export interface SigningKey {
  format: SigningFormat;
  /** Valeur de `user.signingkey`. */
  id: string;
  label: string;
}

/* Statistiques d'un dépôt */

export interface RepoStatsOptions {
  /** Commits dont la date d'auteur est postérieure ; `null` : tout l'historique. */
  since: UnixTime | null;
  /** Toutes les branches (locales, distantes, tags) plutôt que la branche courante. */
  allBranches: boolean;
  /** Branche analysée (nom court, locale ou distante) ; `null` : HEAD. Ignorée avec `allBranches`. */
  branch?: string | null;
}

export interface AuthorStats {
  name: string;
  email: string;
  /** Dernier commit de l'auteur (pour demander son avatar à l'hébergeur). */
  commit: string;
  commits: number;
  additions: number;
  deletions: number;
  first: UnixTime;
  last: UnixTime;
}

export interface FileStats {
  path: string;
  commits: number;
  additions: number;
  deletions: number;
}

export interface ExtensionStats {
  /** Extension en minuscules, ou nom du fichier s'il n'en a pas (`Dockerfile`). */
  extension: string;
  additions: number;
  deletions: number;
}

export interface RepoStats {
  commits: number;
  merges: number;
  first: UnixTime | null;
  last: UnixTime | null;
  activeDays: number;
  additions: number;
  deletions: number;
  /** Commits dont les lignes ont été comptées (hors fusions, les plus récents). */
  lineCommits: number;
  /** Des commits plus anciens n'ont pas été comptés en lignes. */
  truncated: boolean;
  /** Par nombre de commits décroissant. */
  authors: AuthorStats[];
  /** Commits par jour (fuseau de l'auteur), jours actifs seulement. */
  days: DayCount[];
  /** [jour de la semaine, lundi = 0][heure] → commits (fuseau de l'auteur). */
  punchCard: number[][];
  files: FileStats[];
  extensions: ExtensionStats[];
  elapsedMs: number;
}

/* Statistiques par branche */

export interface BranchStatsOptions {
  /** Début de la période ; `null` : tout l'historique. */
  since: UnixTime | null;
  /** Ajoute les branches distantes sans branche locale du même nom. */
  remotes: boolean;
}

export interface BranchStats {
  /** Nom court (`develop`, `origin/feature/x`). */
  name: string;
  kind: RefKind;
  current: boolean;
  /** Branche de référence de la comparaison. */
  isBase: boolean;
  /** Dernier commit, sa date (auteur) et son auteur. */
  commit: string;
  last: UnixTime;
  authorName: string;
  authorEmail: string;
  /** Commits absents de la base / commits de la base absents de la branche. */
  ahead: number;
  behind: number;
  /** Commits propres à la branche dans la période (la base : tous ses commits). */
  commits: number;
  /** Auteurs distincts de ces commits. */
  authors: number;
  /** Ces commits par semaine, de la plus ancienne à la plus récente. */
  weeks: number[];
}

export interface BranchStatsReport {
  /** Branche de référence (cible de `origin/HEAD`, sinon main, master, develop…). */
  base: string | null;
  /** Par date du dernier commit, la plus récente d'abord. */
  branches: BranchStats[];
  /** Des branches ou des commits n'ont pas été comptés (limites atteintes). */
  truncated: boolean;
  elapsedMs: number;
}

/* ── Fichiers d'exclusion (.gitignore) ─────────────────────────────────────── */

/** `.gitignore` à la racine (partagé) ou `.git/info/exclude` (local, non partagé). */
export type IgnoreTarget = 'gitignore' | 'exclude';

/** Élément que des règles ignoreraient : fichier, ou dossier entier (`path` finit par `/`). */
export interface IgnoreEntry {
  path: string;
  isDir: boolean;
  /** Suivi par Git : il le restera tant qu'il n'est pas retiré de l'index. */
  tracked: boolean;
  /** Fichiers concernés (un dossier déjà ignoré compte pour 1). */
  files: number;
}

export interface IgnorePreview {
  /** Dossiers d'abord, puis fichiers, par ordre alphabétique. */
  entries: IgnoreEntry[];
  total: number;
  tracked: number;
  truncated: boolean;
}

/* ── Attributs (.gitattributes) ──────────────────────────────────────────── */

/** `.gitattributes` à la racine (partagé) ou `.git/info/attributes` (local, prioritaire). */
export type AttributesTarget = 'gitattributes' | 'info';

/** Fichiers suivis qu'une règle concerne. */
export interface AttributesRuleMatch {
  /** Ligne de la règle (à partir de 1). */
  line: number;
  files: number;
  /** Premiers fichiers concernés, par ordre alphabétique. */
  samples: string[];
}

export interface AttributesPreview {
  /** Règles (lignes avec un motif) dans l'ordre du fichier, y compris sans fichier. */
  rules: AttributesRuleMatch[];
  /** Fichiers suivis examinés. */
  files: number;
  /** Lignes des règles qui concernent le chemin testé, dans l'ordre du fichier. */
  probe: number[];
}

/* ── Assistants IA (instructions, skills, prompts) ─────────────────────────── */

/** Nature d'un fichier lu par un assistant IA. */
export type AiKind = 'instructions' | 'skill' | 'prompt' | 'agent' | 'settings';
export type AiTool = 'claude' | 'copilot' | 'codex' | 'cursor' | 'gemini' | 'windsurf';
export type AiFileState = 'tracked' | 'modified' | 'added' | 'untracked' | 'ignored';

/** Fichier d'assistant IA trouvé dans le dépôt (voir crates/gitsune-core/src/ai.rs). */
export interface AiFile {
  /** Chemin relatif à la racine, séparé par `/`. */
  path: string;
  kind: AiKind;
  tools: AiTool[];
  /** En-tête YAML : `name` (dossier de la skill à défaut). */
  name: string | null;
  description: string | null;
  /** Fichiers visés (`applyTo` de Copilot, `globs` de Cursor). */
  applyTo: string | null;
  /** Dossier couvert par des instructions imbriquées (`docs/AGENTS.md` : `docs`). */
  scope: string | null;
  size: number;
  state: AiFileState;
  /** Propre à ce poste (CLAUDE.local.md, settings.local.json) : pas à partager. */
  local: boolean;
  /** Autres fichiers du dossier d'une skill. */
  extraFiles: number;
}

export interface AiFiles {
  files: AiFile[];
  /** La recherche des instructions imbriquées non suivies s'est arrêtée à sa limite. */
  truncated: boolean;
  elapsedMs: number;
}

/** Version de Gitsune plus récente publiée sur le site des téléchargements (Bestiaire). */
export interface UpdateInfo {
  current: string;
  version: string;
  date: string | null;
  /** Notes de version (Markdown). */
  notes: string;
  prerelease: boolean;
  /** Installateur pour ce système ; `null` : rien à télécharger ici (page du site). */
  file: { name: string; size: number } | null;
  /** L'installateur sera vérifié par signature (en plus de son empreinte SHA-256). */
  signed: boolean;
  /** Installation sur place puis redémarrage (Windows, AppImage) ; sinon fichier ouvert. */
  installs: boolean;
  pageUrl: string;
}

/** Issue de l'installation : redémarrage, ou fichier ouvert par le système. */
export type InstallOutcome = 'restarting' | 'opened';

/* Assistant : agents de code locaux (voir src-tauri/src/assistant.rs, `bestiaire-agents`) */

export type {
  AgentEvent,
  AgentErrorCode,
  AgentKind,
  AgentStatus,
  AgentToolCall,
  PermissionKind,
  PermissionOption,
  PlanEntry,
  ThreadItem,
  ToolKind,
  ToolStatus,
} from '@bestiaire/ai';

/**
 * Mode d'autorisation d'un fil : ce que Gitsune accepte de lui-même quand l'agent demande à
 * agir. `ask` : rien ; `edits` : lectures, recherches et modifications de fichiers (pas les
 * commandes, suppressions ni accès au réseau) ; `all` : tout.
 */
export type AssistantPermissionMode = 'ask' | 'edits' | 'all';

/** Fil de discussion de l'assistant (un par conversation, dans un worktree de préférence). */
export interface AssistantThread {
  id: string;
  agent: AgentKind;
  /** Première ligne de la première demande. */
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Dossier où l'agent travaille (le worktree, ou le dépôt). */
  cwd: string;
  worktree: string | null;
  branch: string | null;
  /** Commit de départ du worktree. */
  base: string | null;
  /** Session de l'agent, reprise au message suivant. */
  sessionId: string | null;
  /** Coût cumulé annoncé par l'agent (Claude Code), en dollars. */
  costUsd: number;
  /** Demandes d'autorisation acceptées d'office. */
  permissionMode: AssistantPermissionMode;
  /** Processus de l'agent lancé. */
  live: boolean;
  /** Tour en cours. */
  busy: boolean;
}

/**
 * Entrée enregistrée d'un fil (`ThreadEntry` du kit), avec les skills d'une demande,
 * `masked` quand des secrets y ont été masqués avant l'envoi, et `auto` pour une réponse
 * donnée par Gitsune d'après le mode d'autorisation du fil.
 */
export type AssistantEntry = ThreadEntry & { skills?: string[]; masked?: boolean; auto?: boolean };

/** Règle du poste pour l'IA (`GITSUNE_AI`, posée par l'administrateur). */
export interface AiPolicy {
  /** Toutes les fonctions IA coupées. */
  disabled: boolean;
  /** Modèle local seulement : ni assistant (agents de code), ni services en ligne. */
  localOnly: boolean;
  variable: string;
}

/** Travail laissé par l'agent dans le worktree d'un fil (actions de fin de tâche). */
export interface AssistantWork {
  /** Worktree encore là. */
  exists: boolean;
  /** Fichiers modifiés non commités. */
  changes: number;
  /** Commits de la branche depuis son départ. */
  commits: number;
}

/** Skill jointe à une demande : l'agent lit son `SKILL.md`. */
export interface SkillRef {
  name: string;
  path: string;
}

/** Entrée (ou nouvel état) d'un fil, reçue du moteur (`gitsune://assistant`). */
export interface AssistantUpdate {
  repo: string;
  thread: AssistantThread;
  entry: AssistantEntry | null;
}

/** Entrée de la Jump List de Windows : titre, lien `gitsune://` lancé, info-bulle. */
export interface JumpListItem {
  title: string;
  link: string;
  description: string;
}

/** Jump List (`jumplist.rs`) : catégories dans l'ordre d'affichage, puis les tâches. */
export interface JumpList {
  categories: { title: string; items: JumpListItem[] }[];
  tasks: JumpListItem[];
}
