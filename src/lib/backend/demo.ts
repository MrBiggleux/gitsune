/*
 * Moteur de démonstration : trois dépôts simulés en mémoire (gitsune, notylus-web en pleine
 * fusion, dotfiles), des comptes, des PR et des opérations réseau factices. Il permet de
 * développer et de montrer toute l'interface dans un navigateur (`npm run dev`), sans Tauri.
 *
 * L'état interne n'est jamais exposé : chaque méthode renvoie une copie (structuredClone),
 * pour que React voie de nouveaux objets et que l'interface ne puisse rien modifier par
 * erreur.
 */
import type {
  McpRequest,
  RepoChange,
  PackageScripts,
  RepoScripts,
  TreeEntry,
  ScriptFile,
  ScriptScan,
  TerminalProfile,
  JiraIssue,
  BrokenRef,
  AgentTaskDetail,
  GlobalHooksInfo,
  Registry,
  MergeState,
  IgnoreTarget,
  AttributesTarget,
  HookFolder,
  Account,
  AccountInput,
  Programs,
  HostedRepo,
  PullRequest,
  AppError,
  ChangeStatus,
  CommitDetail,
  CommitSummary,
  IssueTitle,
  FileChange,
  FlowConfig,
  FlowKind,
  Identity,
  BlameHunk,
  DiffOptions,
  FileCommit,
  Hunk,
  LineRef,
  MyPullRequests,
  RepoWork,
  BranchWork,
  Issue,
  ProjectSummary,
  MergeOutcome,
  ProgressEvent,
  AiChunk,
  AiService,
  PersonalSkill,
  SkillTarget,
  RebaseOutcome,
  RefInfo,
  RemoteInfo,
  RepoInfo,
  RepoSettings,
  RepoSettingsInfo,
  RepoSnapshot,
  RepoSummary,
  SigningKey,
  SshKey,
  SubmoduleInfo,
  WorkingStatus,
} from '../types';
import { issueMentions } from '../issueMentions';
import {
  effectiveRules,
  emptyRules,
  isEmptyRules,
  rootName,
  rulesOnly,
  workspaceOf,
} from '../ruleLevels';
import { DEFAULT_DIFF_OPTIONS } from '../types';
import { coveredHunks, originsOfLines, rehunk, splitHunk } from './demoHunks';
import {
  addDemoItem,
  commentDemoIssue,
  createDemoIssue,
  createDemoProject,
  demoIssueDetail,
  demoIssueStore,
  demoProjectBoard,
  listDemoIssues,
  moveDemoItem,
  updateDemoIssue,
} from './demoIssues';
import {
  commentDemo,
  demoAiPrReview,
  demoPrDetail,
  demoReviewOf,
  demoThread,
  replyDemo,
  resolveDemo,
  setDemoViewed,
  demoFilePatch,
  submitDemoReview,
} from './demoReview';
import {
  DEMO_ORG,
  DEMO_VIEWER,
  demoGroupOwners,
  demoOrgOwners,
  demoOrgPullRequests,
  demoOrgRepos,
  type DemoOrgHost,
} from './demoOrg';
import { matchesRepo, parseRepoPattern } from '../repoPattern';
import {
  demoAiFiles,
  demoDeleteRepoFile,
  demoReadRepoFile,
  demoSeedRepoFile,
  demoWriteRepoFile,
} from './demoAi';
import {
  demoDeployToRepo,
  demoIgnoreRepoVersion,
  demoRefreshRepos,
  demoRemoveFromRepo,
  demoRepoConflict,
  demoRepoSources,
  demoDeployRules,
  demoSetDeployRule,
  demoDeployPlan,
  demoApplyDeployPlan,
  demoMarkCloned,
  demoResolveRepo,
  demoUpdateRepo,
  type RepoEffects,
} from './demoRepoSources';
import {
  demoAddSource,
  demoCheckSources,
  demoGlobalSkills,
  demoRemoveSource,
  demoResolveSourceSkill,
  demoRollbackSource,
  demoSourceBranches,
  demoSetSourceOptions,
  demoSetSourcesCheckHours,
  demoSourceHooks,
  demoSourcesInfo,
  demoUpdateSource,
} from './demoSources';
import { fakeCommitId, initialSubmodules } from './demoSubmodules';
import {
  DEMO_DEPENDABOT,
  DEMO_SARIF,
  demoArtifacts,
  demoCodeScanning,
  demoCodeScanningAlert,
  demoDependencyReview,
} from './demoSecurity';
import { demoAssistant } from './demoAssistant';
import { demoHostStatus } from './demoHostStatus';
import { DEMO_LOGO, demoReadme } from './demoReadme';
import type { Backend } from './index';
import {
  ancestors,
  buildDotfiles,
  buildGitsune,
  buildNotylus,
  buildSmall,
  mentionIssues,
  DEFAULT_FLOW,
  DEMO_ROOT,
  emptyRepo,
  fileChangeOf,
  hashString,
  hexId,
  initialAccounts,
  initialSshKeys,
  makeHunks,
  makeRng,
  ME,
  parseHosted,
  pullRequestsFor,
  remoteReposFor,
  sshKey,
  syntheticConflict,
  workFile,
  type DemoCommit,
  type DemoRepo,
  type WorkFile,
} from './demoData';
import { demoBranchStats, demoStats } from './demoStats';
import { globRegex, ignoreMatcher, previewIgnore } from '../gitignore';
import { previewAttributes } from '../gitattributes';
import { refMatches } from '../branchPatterns';
import { KNOWN_HOOKS } from '../hooks';

/** Réglages de la simulation (les tests mettent les latences à zéro). */
export const demoTuning = { latency: 1 };

/** Compte de démo dont le jeton n'a pas `write:public_key` (ajout de clé SSH refusé). */
const DEMO_NO_KEY_SCOPE = 'acc-travail';

/** Sites Jira de la démo dont le jeton est « enregistré » (aucun secret réel). */
const demoJiraTokens = new Set<string>();
const DEMO_JIRA_STATUSES = [
  { name: 'À faire', category: 'new' },
  { name: 'En cours', category: 'indeterminate' },
  { name: 'En revue', category: 'indeterminate' },
  { name: 'Terminé', category: 'done' },
];
const DEMO_JIRA_SUMMARIES = [
  'Liens symboliques des fichiers de configuration',
  'Installer les dépendances sans droits administrateur',
  'Thème sombre du terminal',
  'Raccourcis clavier communs à toutes les machines',
  'Sauvegarde automatique des réglages',
  'Script d’installation sous Windows',
];

/** SVG suivis des dépôts de démo (icône d'un dépôt prise dans le dépôt). */
const DEMO_SVGS = ['docs/logo.svg', 'public/icone.svg'];
const DEMO_SVG_LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#e8590c"/><path d="M7 24 11 8l5 7 5-7 4 16z" fill="#fff"/><circle cx="12.5" cy="17" r="1.6" fill="#e8590c"/><circle cx="19.5" cy="17" r="1.6" fill="#e8590c"/></svg>';

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms * demoTuning.latency));
const runtimeRng = makeRng(hashString('gitsune-demo-runtime'));
/** Latence d'une lecture locale. */
const read = () => sleep(30 + Math.floor(runtimeRng() * 90));
/** Latence d'une écriture locale. */
const write = () => sleep(60 + Math.floor(runtimeRng() * 140));
const now = () => Math.floor(Date.now() / 1000);
const copy = <T>(value: T): T => structuredClone(value);
/** Erreur structurée, comme celles du moteur Rust (traduite par l'interface). */
const fail = (code: string, subject?: string): never => {
  throw { code, subject } satisfies AppError;
};

/** Dépôts simulés de l'espace de travail de démonstration, rangés par dossier. */
const WORKSPACE_EXTRA = [
  'perso/aura',
  'perso/memopass',
  'perso/pix-manager',
  'travail/contoso/api',
  'travail/contoso/portail-web',
  'travail/contoso/infra/terraform',
  'travail/interne/outils-ci',
  'experiences/rust-playground',
];

/**
 * PR fermées de la démo : des PR plus anciennes, fusionnées pour la plupart, quelques-unes
 * abandonnées, dérivées des PR ouvertes (mêmes auteurs et vérifications).
 */
function closedFrom(open: PullRequest[]): PullRequest[] {
  const titles = [
    'feat(graphe): virtualisation des lignes',
    'fix(diff): numéros de lignes en côte à côte',
    'feat(onglets): groupes à la Chromium',
    'chore: essai d’un autre moteur de rendu',
    'feat(accueil): carte d’activité',
    'fix(push): message en cas de refus',
  ];
  const day = 86_400;
  return titles.map((title, i) => {
    const model = open[i % Math.max(1, open.length)];
    const number = 30 - i * 3;
    const merged = i !== 3 && i !== 5;
    return {
      ...model,
      id: `closed-${number}`,
      number,
      title,
      url: model ? model.url.replace(/\d+$/, String(number)) : '',
      sourceBranch: `feature/ancienne-${number}`,
      state: merged ? 'merged' : 'closed',
      draft: false,
      review: merged ? 'approved' : 'none',
      createdAt: model.createdAt - (i + 3) * 9 * day,
      updatedAt: model.updatedAt - (i + 2) * 6 * day,
    } as PullRequest;
  });
}

/** Image de démonstration : un petit graphe de commits, aux couleurs changées après. */
function demoImage(path: string, side: 'old' | 'new') {
  const hue = hashString(path) % 360;
  const colors =
    side === 'old'
      ? [`hsl(${hue} 70% 55%)`, `hsl(${(hue + 120) % 360} 60% 55%)`, '#888']
      : [`hsl(${(hue + 40) % 360} 80% 60%)`, `hsl(${(hue + 200) % 360} 70% 60%)`, '#f5b700'];
  const dots = [40, 100, 160, 220]
    .map((y, i) => `<circle cx="${i % 2 ? 150 : 90}" cy="${y}" r="16" fill="${colors[i % 3]}"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="260" viewBox="0 0 320 260"><rect width="320" height="260" rx="18" fill="#1d2130"/><path d="M90 40V220M90 70C90 100 150 80 150 100V220" stroke="${colors[0]}" stroke-width="6" fill="none"/>${dots}<text x="200" y="135" fill="#e3e6ee" font-family="sans-serif" font-size="22">${side === 'old' ? 'v1' : 'v2'}</text></svg>`;
}

/* ── État ──────────────────────────────────────────────────────────────────── */

const repos = new Map<string, DemoRepo>();
for (const repo of [
  buildGitsune(),
  buildNotylus(),
  buildDotfiles(),
  // Dépôts GitLab et Bitbucket (issues et tableaux de ces hébergeurs).
  mentionIssues(
    buildSmall(
      `${DEMO_ROOT}/kitsune-themes`,
      'https://gitlab.com/MrBiggleux/kitsune-themes.git',
      24,
    ),
    [6, 7, 8, 9, 10, 11, 12, 13, 14],
    undefined,
    3,
  ),
  mentionIssues(
    buildSmall(
      `${DEMO_ROOT}/kitsune-docs`,
      'https://bitbucket.org/mrbiggleux/kitsune-docs.git',
      18,
    ),
    [18, 19, 20, 21, 22, 23],
    undefined,
    3,
  ),
])
  repos.set(repo.path, repo);
/* ── Worktrees (démo) ─────────────────────────────────────────────────────── */

/** Worktree lié d'un dépôt de démo ; `missing` : dossier supprimé à la main. */
interface DemoWorktree {
  name: string;
  path: string;
  locked: boolean;
  reason: string | null;
  missing: boolean;
}
/** Dépôt principal → ses worktrees ; chemin d'un worktree → son dépôt principal. */
const demoWorktrees = new Map<string, DemoWorktree[]>();
const worktreeMain = new Map<string, string>();

/**
 * Copie de travail d'un worktree : commits, branches, tags, remotes et remises partagés avec
 * le dépôt principal (mêmes objets), HEAD et modifications à elle.
 */
function worktreeRepo(main: DemoRepo, path: string, branch: string): DemoRepo {
  const repo: DemoRepo = {
    ...main,
    path,
    name: path.split('/').pop() ?? path,
    head: { branch, commit: main.branches.get(branch) ?? null },
    work: [],
    op: null,
  };
  // Le compteur de création reste celui du dépôt principal (ordre des commits partagé).
  Object.defineProperty(repo, 'seq', {
    get: () => main.seq,
    set: (value: number) => (main.seq = value),
  });
  return repo;
}

function addDemoWorktree(
  main: DemoRepo,
  path: string,
  branch: string,
  extra?: Partial<DemoWorktree>,
) {
  const name = path
    .split('/')
    .pop()!
    .replace(/[^\w.-]+/g, '-');
  const list = demoWorktrees.get(main.path) ?? [];
  list.push({ name, path, locked: false, reason: null, missing: false, ...extra });
  demoWorktrees.set(main.path, list);
  if (!extra?.missing) {
    repos.set(path, worktreeRepo(main, path, branch));
    worktreeMain.set(path, main.path);
  }
  return name;
}

{
  // Gitsune : un worktree pour une fonction en cours, un autre créé par un agent (Claude
  // Code), et un dont le dossier a été supprimé à la main.
  const gitsune = repos.get(`${DEMO_ROOT}/gitsune`)!;
  addDemoWorktree(
    gitsune,
    `${DEMO_ROOT}/gitsune.worktrees/palette-commandes`,
    'feature/palette-commandes',
  );
  addDemoWorktree(
    gitsune,
    `${DEMO_ROOT}/gitsune/.claude/worktrees/conflict-demo`,
    'experiment/conflict-demo',
    {
      locked: true,
      reason: 'claude agent',
    },
  );
  addDemoWorktree(gitsune, `${DEMO_ROOT}/gitsune-ancien`, 'main', { missing: true });
}

let accounts: Account[] = initialAccounts();
let sshKeys: SshKey[] = initialSshKeys();
const progressListeners = new Set<(event: ProgressEvent) => void>();
const aiListeners = new Set<(chunk: AiChunk) => void>();
/** Démo : clés d'API « enregistrées » (rien n'est envoyé nulle part) et demandes annulées. */
const demoAiKeys = new Set<string>();
/** Démo : GitHub Copilot CLI présente, connectée après « Se connecter ». */
let demoCopilotLogged = false;
/** Démo : programmes « approuvés » (le moteur les garde et les fait confirmer). */
const demoPrograms: Programs = {
  terminal: null,
  mergeTool: null,
  commands: [
    {
      id: 'demo-build',
      name: 'Build avec Visual Studio',
      script: 'cargo clean -p whisper-rs-sys --release\nnpm run app:build',
      profile: 'vs-powershell:a1b2c3d4',
      repo: null,
      hidden: false,
      admin: false,
    },
  ],
};

/** Terminaux « installés » de la démo (comme sous Windows avec Visual Studio). */
const DEMO_PROFILES: TerminalProfile[] = [
  { id: 'wt', tool: 'windows-terminal', detail: null, shell: 'none' },
  { id: 'pwsh', tool: 'pwsh', detail: null, shell: 'powershell' },
  { id: 'powershell', tool: 'windows-powershell', detail: null, shell: 'powershell' },
  { id: 'cmd', tool: 'cmd', detail: null, shell: 'cmd' },
  { id: 'git-bash', tool: 'git-bash', detail: null, shell: 'none' },
  {
    id: 'vs-powershell:a1b2c3d4',
    tool: 'vs-powershell',
    detail: 'Visual Studio Professional 2026',
    shell: 'powershell',
  },
  {
    id: 'vs-cmd:a1b2c3d4',
    tool: 'vs-cmd',
    detail: 'Visual Studio Professional 2026',
    shell: 'cmd',
  },
];

/** Scripts d'un dépôt de la démo (d'après le nom de son dossier), selon `scan`. */
function demoScripts(path: string, scan: ScriptScan): RepoScripts {
  const all = DEMO_SCRIPTS[path.replace(/\/+$/, '').split('/').pop() ?? ''];
  const atRoot = (p: string) => scan.subfolders || !p.includes('/');
  return {
    packages: (all?.packages ?? []).filter((p) => scan.subfolders || !p.dir),
    files: scan.files ? (all?.files ?? []).filter((f) => atRoot(f.path)) : [],
    truncated: false,
  };
}

/** package.json et fichiers de script des dépôts de la démo. */
const DEMO_SCRIPTS: Record<string, { packages: PackageScripts[]; files: ScriptFile[] }> = {
  gitsune: {
    packages: [
      {
        dir: '',
        manager: 'npm',
        scripts: [
          { name: 'app:build', command: 'tauri build' },
          { name: 'build', command: 'tsc -b && vite build' },
          { name: 'dev', command: 'vite' },
          { name: 'lint', command: 'eslint .' },
          { name: 'test', command: 'vitest run' },
          { name: 'typecheck', command: 'tsc -b --noEmit' },
        ],
      },
      {
        dir: 'site',
        manager: 'npm',
        scripts: [
          { name: 'build', command: 'astro build' },
          { name: 'dev', command: 'astro dev' },
        ],
      },
    ],
    files: [
      { path: 'build.ps1', kind: 'powershell' },
      { path: 'scripts/check-bundle.mjs', kind: 'node' },
      { path: 'scripts/macos-signing.sh', kind: 'shell' },
      { path: 'scripts/publication.mjs', kind: 'node' },
      { path: 'src-tauri/icons/generate.py', kind: 'python' },
    ],
  },
  'notylus-web': {
    packages: [
      {
        dir: '',
        manager: 'pnpm',
        scripts: [
          { name: 'dev', command: 'next dev' },
          { name: 'build', command: 'next build' },
          { name: 'start', command: 'next start' },
        ],
      },
    ],
    files: [{ path: 'deploy.sh', kind: 'shell' }],
  },
};

/** Démo : notes de la version « publiée » dans les releases GitHub. */
const DEMO_UPDATE_NOTES = `### ✨ Nouveautés

* **pr:** relire dans Gitsune une pull request de l'organisation (clone proposé)
* **azure:** connexion Microsoft Entra ID et compte Windows
* **app:** mises à jour automatiques depuis le site Bestiaire

### 🐛 Corrections

* **moteur:** un pull qui écraserait des modifications locales est refusé`;

/** Démo : connexions Microsoft (et par code GitHub) en cours ou terminées (pas encore enregistrées). */
const demoEntraFlows = new Map<string, 'pending' | 'done'>();

/** Secret du compte après enregistrement (comme `AccountStore::save`). */
function demoHasToken(input: AccountInput, existing: Account | undefined) {
  if (input.auth === 'windows') return true;
  if (input.auth === 'entra') {
    if (input.entraFlow && demoEntraFlows.get(input.entraFlow) === 'done') {
      demoEntraFlows.delete(input.entraFlow);
      return true;
    }
    return existing?.auth === 'entra' && existing.hasToken;
  }
  // Connexion par code GitHub terminée : son jeton devient celui du compte.
  if (input.deviceFlow && demoEntraFlows.get(input.deviceFlow) === 'done') {
    demoEntraFlows.delete(input.deviceFlow);
    return true;
  }
  return input.token === undefined ? (existing?.hasToken ?? false) : input.token !== '';
}

/** Adresse des pull requests et nom du compte connecté, pour le panneau d'organisation. */
function demoOrgHost(account: Account): DemoOrgHost | undefined {
  if (account.provider === 'gitlab')
    return {
      viewer: account.username,
      url: (owner, repo, number) =>
        `https://${account.host}/${owner}/${repo}/-/merge_requests/${number}`,
    };
  if (account.provider === 'azure')
    return {
      viewer: 'Sylvain Fournier',
      displayNames: true,
      url: (owner, repo, number) =>
        `https://${account.host}/${account.organization ?? ''}/${owner}/_git/${repo}/pullrequest/${number}`,
    };
  return undefined;
}
let demoLoginCancelled = false;
/**
 * Références cassées de la démo : `kitsune-themes` a une branche distante qui désigne un
 * commit absent (fetch interrompu), pour montrer le bandeau de réparation.
 */
const demoBroken = new Map<string, BrokenRef[]>([
  [
    '/home/demo/projets/kitsune-themes',
    [
      {
        name: 'refs/remotes/origin/feature/contraste',
        kind: 'remote',
        target: '3f9c1e0b7a2d4c6e8f1a3b5c7d9e0f2a4b6c8d0e',
        current: false,
      },
    ],
  ],
]);
const AI_LABELS: Record<AiService, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
  copilot: 'GitHub Copilot',
  local: 'modèle local',
  compatible: "point d'accès compatible OpenAI",
};
/** Démo : serveurs locaux « démarrés » (LM Studio, Ollama) et leurs modèles téléchargés. */
const DEMO_LOCAL_MODELS: Record<string, string[]> = {
  '1234': ['google/gemma-3-12b', 'mistralai/devstral-small-2', 'qwen/qwen3-coder-30b'],
  '11434': ['gpt-oss:20b', 'llama3.2:3b', 'qwen3:8b'],
};
function demoLocalModels(endpoint: string | undefined): string[] {
  const url = endpoint?.trim() ?? '';
  const port = /^https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)\/v1\/?$/.exec(url)?.[1];
  return (port && DEMO_LOCAL_MODELS[port]) || fail('aiServerUnreachable', url);
}
/**
 * Démo : point d'accès compatible OpenAI (toute adresse http(s)) ; la clé saisie, sinon
 * celle « du trousseau », doit exister (une clé trop courte est refusée, comme `aiCheck`).
 */
function demoCompatibleModels(endpoint: string | undefined, key?: string | null): string[] {
  const url = endpoint?.trim() ?? '';
  if (!/^https?:\/\/\S+$/.test(url)) fail('aiServerUnreachable', url);
  const typed = key?.trim();
  if (!typed && !demoAiKeys.has('compatible')) fail('aiKeyMissing', AI_LABELS.compatible);
  if (typed && typed.length < 8) fail('aiKeyRejected', AI_LABELS.compatible);
  return ['mistral-large-latest', 'mistral-small-latest', 'open-mistral-nemo'];
}
/** Démo : fournisseur prêt (clé enregistrée, ou Copilot connecté), sinon l'erreur du moteur. */
function requireAi({
  provider,
  model,
  endpoint,
}: {
  provider: AiService;
  model: string;
  endpoint?: string;
}) {
  if (provider === 'local') {
    if (!demoLocalModels(endpoint).includes(model)) fail('aiModelMissing', model);
  } else if (provider === 'compatible') {
    if (!demoCompatibleModels(endpoint).includes(model)) fail('aiModelMissing', model);
  } else if (provider === 'copilot') {
    if (!demoCopilotLogged) fail('copilotLogin');
  } else if (!demoAiKeys.has(provider)) fail('aiKeyMissing', AI_LABELS[provider]);
}
const aiCancelled = new Set<string>();
/** Démo : tâches de l'agent cloud de Copilot, par dépôt (celui de Gitsune en a déjà). */
const demoAgents = new Map<string, AgentTaskDetail[]>();
function demoAgentTasks(path: string): AgentTaskDetail[] {
  const key = normalize(path);
  let tasks = demoAgents.get(key);
  if (!tasks) {
    const ago = (h: number) => Math.floor(Date.now() / 1000) - h * 3600;
    const session = (
      id: string,
      state: string,
      prompt: string,
      extra: Partial<AgentTaskDetail['sessions'][number]> = {},
    ) => ({
      id,
      name: null,
      state,
      prompt,
      model: 'claude-sonnet-4.6',
      headRef: null,
      baseRef: 'main',
      createdAt: ago(3),
      completedAt: null,
      error: null,
      usage: null,
      ...extra,
    });
    tasks = key.endsWith('/gitsune')
      ? [
          {
            id: '4103',
            name: 'Pagination des issues au-delà de 100 résultats',
            state: 'in_progress',
            htmlUrl: 'https://github.com/MrBiggleux/gitsune/copilot/tasks/4103',
            createdAt: ago(1),
            updatedAt: ago(0.1),
            sessionCount: 1,
            branch: 'copilot/issues-pagination',
            base: 'main',
            hasPull: false,
            sessions: [
              session('4103-1', 'in_progress', 'Pagine la liste des issues au-delà de 100.', {
                headRef: 'copilot/issues-pagination',
              }),
            ],
          },
          {
            id: '4087',
            name: 'Ajouter des tests au découpage des conflits diff3',
            state: 'completed',
            htmlUrl: 'https://github.com/MrBiggleux/gitsune/copilot/tasks/4087',
            createdAt: ago(26),
            updatedAt: ago(24),
            sessionCount: 2,
            branch: 'feature/onglets-groupes',
            base: 'main',
            hasPull: true,
            sessions: [
              session('4087-1', 'completed', 'Ajoute des tests à lib/conflict.ts (diff3).', {
                createdAt: ago(26),
                completedAt: ago(25),
                usage: [1, 'premium_requests'],
              }),
              session('4087-2', 'completed', 'Couvre aussi les conflits imbriqués.', {
                createdAt: ago(25),
                completedAt: ago(24),
                usage: [1, 'premium_requests'],
              }),
            ],
          },
          {
            id: '4052',
            name: 'Mettre à jour les dépendances Tauri',
            state: 'failed',
            htmlUrl: 'https://github.com/MrBiggleux/gitsune/copilot/tasks/4052',
            createdAt: ago(72),
            updatedAt: ago(71),
            sessionCount: 1,
            branch: null,
            base: 'main',
            hasPull: false,
            sessions: [
              session('4052-1', 'failed', 'Passe tauri et ses plugins à la dernière version.', {
                createdAt: ago(72),
                completedAt: ago(71),
                error: 'Les tests du moteur échouent sous Windows après la mise à jour.',
                usage: [1, 'premium_requests'],
              }),
            ],
          },
        ]
      : [];
    demoAgents.set(key, tasks);
  }
  return tasks;
}
/** Démo : registre des dépôts « enregistré » (en mémoire, le temps de la page). */
let demoRegistry: Registry | null = null;
/** Démo : serveur MCP activé dans les réglages. */
let demoMcp = false;
let demoMcpWrite = false;
const mcpListeners = new Set<(request: McpRequest) => void>();
/**
 * Démo : demande d'un outil MCP d'écriture simulée depuis la console (captures, essais),
 * comme si un assistant de code l'avait faite.
 */
(globalThis as { gitsuneDemoMcp?: (request: McpRequest) => void }).gitsuneDemoMcp = (request) =>
  mcpListeners.forEach((listener) => listener(request));
/**
 * Démo : tags présents sur le serveur, par dépôt (au départ, ceux du dépôt simulé ; un tag
 * créé ensuite n'y est qu'après « Push des tags »).
 */
const demoServerTags = new Map<string, Set<string>>();
function serverTags(path: string) {
  const key = normalize(path);
  let tags = demoServerTags.get(key);
  if (!tags) {
    tags = new Set(repoAt(path).tags.keys());
    demoServerTags.set(key, tags);
  }
  return tags;
}
const changeListeners = new Set<(change: RepoChange) => void>();

const normalize = (path: string) => (path.length > 1 ? path.replace(/\/+$/, '') : path);

/**
 * Écritures des sources partagées dans un dépôt simulé : les fichiers suivis ou nouveaux
 * apparaissent dans les modifications ; les fichiers locaux (exclus de Git) non.
 */
function repoEffects(path: string): RepoEffects {
  const repo = repoAt(path);
  const key = normalize(path);
  const touch = (file: string, status: FileChange['status'], lines: number) => {
    repo.work = repo.work.filter((f) => f.path !== file);
    repo.work.push(workFile(file, file, status, lines, status === 'deleted' ? lines : 1, false));
  };
  return {
    write(rel, content) {
      const state = demoWriteRepoFile(key, rel, content);
      if (state !== 'ignored')
        touch(rel, state === 'untracked' ? 'untracked' : 'modified', content.split('\n').length);
      changed(repo, [rel]);
    },
    writeLocal(rel, content) {
      demoSeedRepoFile(key, rel, content, 'ignored');
    },
    remove(rel) {
      const before = demoDeleteRepoFile(key, rel);
      repo.work = repo.work.filter((f) => f.path !== rel);
      if (before === 'tracked' || before === 'modified') touch(rel, 'deleted', 4);
      changed(repo, [rel]);
    },
  };
}

/** Démo : fichiers de la révision `tip` (ajoutés au fil des commits, sans les supprimés). */
function demoFilesAt(repo: DemoRepo, tip: string | null): Map<string, boolean> {
  const files = new Map<string, boolean>();
  if (!tip) return files;
  const history = [...ancestors(repo, [tip])]
    .map((id) => repo.commits.get(id)!)
    .filter((c) => !c.stash)
    .sort((a, b) => a.seq - b.seq);
  for (const c of history)
    for (const f of c.files) {
      if (f.directory) continue;
      if (f.oldPath && f.status === 'renamed') files.delete(f.oldPath);
      if (f.status === 'deleted') files.delete(f.path);
      else files.set(f.path, f.binary);
    }
  return files;
}

/** Démo : commit de la révision `rev` (`null` : HEAD). */
const demoTip = (repo: DemoRepo, rev: string | null) =>
  rev ? resolveRef(repo, rev).id : headCommit(repo);

function repoAt(path: string): DemoRepo {
  return repos.get(normalize(path)) ?? fail('notARepo', path);
}

/**
 * Prévient l'interface, comme le ferait la surveillance des fichiers : `files`, les fichiers
 * de la copie de travail touchés ; sans eux, tout a pu changer.
 */
function changed(repo: DemoRepo, files?: string[]) {
  const change: RepoChange = files
    ? { path: repo.path, worktree: true, index: false, head: false, refs: false, files, at: 0 }
    : { path: repo.path, worktree: true, index: true, head: true, refs: true, files: null, at: 0 };
  setTimeout(() => changeListeners.forEach((l) => l({ ...change, at: Date.now() })), 0);
}

/* ── Fichiers d'exclusion (démo) ─────────────────────────────────────────── */

const ignoreFiles = new Map<string, Record<IgnoreTarget, string>>();
const ignoreFilesOf = (repo: DemoRepo) => {
  let files = ignoreFiles.get(repo.path);
  if (!files) {
    files = { gitignore: 'node_modules/\ndist/\n.env\n', exclude: '' };
    ignoreFiles.set(repo.path, files);
  }
  return files;
};

/** Chemins du dépôt de démo : suivis (d'après les commits), non suivis, déjà ignorés. */
function ignoreCandidates(repo: DemoRepo) {
  const tracked = new Set<string>();
  for (const commit of repo.commits.values()) {
    for (const f of commit.files) if (f.status !== 'deleted') tracked.add(f.path);
  }
  const untracked = repo.work.filter((f) => f.status === 'untracked').map((f) => f.path);
  return [
    ...[...tracked].map((path) => ({ path, tracked: true })),
    ...untracked.filter((p) => !tracked.has(p)).map((path) => ({ path, tracked: false })),
    ...['node_modules/', 'dist/', '.env'].map((path) => ({ path, tracked: false })),
  ];
}

/**
 * Les fichiers non suivis désormais ignorés disparaissent des modifications ; un
 * .gitignore modifié y apparaît (l'exclusion locale, elle, n'est pas suivie).
 */
function applyIgnore(repo: DemoRepo, target: IgnoreTarget) {
  if (target === 'gitignore' && !repo.work.some((f) => f.path === '.gitignore')) {
    repo.work.push(workFile('gitignore', '.gitignore', 'modified', 2, 0, false));
  }
  const files = ignoreFilesOf(repo);
  const matches = ignoreMatcher(`${files.gitignore}\n${files.exclude}`);
  const ignored = (path: string) => {
    const parts = path.split('/');
    return parts.some((_, i) => matches(parts.slice(0, i + 1).join('/'), i < parts.length - 1));
  };
  repo.work = repo.work.filter((f) => f.status !== 'untracked' || !ignored(f.path));
  changed(repo);
}

/* ── Liens de clonage (démo) ─────────────────────────────────────────────── */

const demoLinks: string[] = [];

/* ── Git LFS (démo) ──────────────────────────────────────────────────────── */

const lfsStates = new Map<
  string,
  { installed: boolean; pulled: boolean; converted: boolean; pruned: boolean }
>();
const demoLfs = (repo: DemoRepo) => {
  let state = lfsStates.get(repo.path);
  if (!state) {
    state = { installed: false, pulled: false, converted: false, pruned: false };
    lfsStates.set(repo.path, state);
  }
  return state;
};

/* ── Attributs (démo) ────────────────────────────────────────────────────── */

const attributeFiles = new Map<string, Record<AttributesTarget, string>>();
const attributeFilesOf = (repo: DemoRepo) => {
  let files = attributeFiles.get(repo.path);
  if (!files) {
    files = {
      gitattributes:
        '# Fins de ligne normalisées (LF dans le dépôt)\n* text=auto\n*.sh text eol=lf\n\n# Binaires\n*.png binary\n*.ico binary\n\nsrc-tauri/icons/ binary\n',
      info: '',
    };
    attributeFiles.set(repo.path, files);
  }
  return files;
};

/* ── Références ────────────────────────────────────────────────────────────── */

function headCommit(repo: DemoRepo): string | null {
  return repo.head.branch ? (repo.branches.get(repo.head.branch) ?? null) : repo.head.commit;
}

function requireHead(repo: DemoRepo): string {
  return headCommit(repo) ?? fail('unbornHead');
}

/** Déplace HEAD (la branche courante, ou HEAD détachée). */
function moveHead(repo: DemoRepo, id: string) {
  if (repo.head.branch) repo.branches.set(repo.head.branch, id);
  else repo.head.commit = id;
}

type Resolved = { kind: 'local' | 'remote' | 'tag' | 'commit'; name: string; id: string };

/** Résout un nom de branche, de branche distante, de tag (court ou complet) ou un commit. */
function resolveRef(repo: DemoRepo, ref: string): Resolved {
  const strip = (prefix: string) => (ref.startsWith(prefix) ? ref.slice(prefix.length) : null);
  const local = strip('refs/heads/') ?? ref;
  if (repo.branches.has(local))
    return { kind: 'local', name: local, id: repo.branches.get(local)! };
  const remote = strip('refs/remotes/') ?? ref;
  if (repo.remoteBranches.has(remote)) {
    return { kind: 'remote', name: remote, id: repo.remoteBranches.get(remote)! };
  }
  const tag = strip('refs/tags/') ?? ref;
  if (repo.tags.has(tag)) return { kind: 'tag', name: tag, id: repo.tags.get(tag)!.target };
  if (ref === 'HEAD') return { kind: 'commit', name: ref, id: requireHead(repo) };
  if (/^[0-9a-f]{4,40}$/.test(ref)) {
    for (const id of repo.commits.keys()) {
      if (id.startsWith(ref)) return { kind: 'commit', name: id, id };
    }
  }
  return fail('refNotFound', ref);
}

/** Commit d'une révision de la démo, `stash@{n}` compris. */
function revCommit(repo: DemoRepo, rev: string): string {
  const stash = /^stash@\{(\d+)\}$/.exec(rev.trim());
  if (stash) {
    return repo.stashes[Number(stash[1])]?.commit.id ?? fail('refNotFound', rev);
  }
  return resolveRef(repo, rev.trim()).id;
}

/** Fichier d'une comparaison de la démo et le commit qui l'apporte (à l'envers : retiré). */
type DemoCompared = { change: FileChange; commit: string; reversed: boolean };

/**
 * Comparaison de la démo : les fichiers des commits de `to` absents de `from` (et, en
 * comparaison directe, ceux de `from` absents de `to`, à l'envers), le plus récent l'emportant.
 */
function demoCompare(repo: DemoRepo, fromId: string, toId: string, direct: boolean) {
  const inFrom = ancestors(repo, [fromId]);
  const inTo = ancestors(repo, [toId]);
  const bySeq = (ids: string[]) =>
    ids.sort((a, b) => repo.commits.get(a)!.seq - repo.commits.get(b)!.seq);
  const ahead = bySeq([...inTo].filter((id) => !inFrom.has(id)));
  const behind = bySeq([...inFrom].filter((id) => !inTo.has(id)));
  const files = new Map<string, DemoCompared>();
  const take = (ids: string[], reversed: boolean) => {
    for (const id of ids) {
      for (const f of repo.commits.get(id)!.files) {
        const status: ChangeStatus = !reversed
          ? f.status
          : f.status === 'added'
            ? 'deleted'
            : f.status === 'deleted'
              ? 'added'
              : f.status;
        const change = reversed
          ? { ...f, status, additions: f.deletions, deletions: f.additions }
          : { ...f, status };
        files.set(f.path, { change, commit: id, reversed });
      }
    }
  };
  if (direct) take(behind, true);
  take(ahead, false);
  return { files, ahead: ahead.length, behind: behind.length };
}

/**
 * État de fusion (démo) : comme le moteur, mais l'« empreinte » d'un commit est la liste de
 * ses fichiers avec leurs lignes ajoutées et supprimées ; un squash a l'empreinte cumulée.
 */
function demoMergeState(repo: DemoRepo, tip: string, into: string): MergeState {
  const inInto = ancestors(repo, [into]);
  if (inInto.has(tip)) return { status: 'merged', unmergedCommits: 0, matchingCommit: null };
  const inBranch = ancestors(repo, [tip]);
  const commitsOf = (ids: Iterable<string>) =>
    [...ids].map((id) => repo.commits.get(id)!).filter((c) => c && c.parents.length <= 1);
  const own = commitsOf([...inBranch].filter((id) => !inInto.has(id)));
  const arrived = commitsOf([...inInto].filter((id) => !inBranch.has(id)));
  const signature = (files: { path: string; additions: number; deletions: number }[]) => {
    const total = new Map<string, [number, number]>();
    for (const f of files) {
      const [a, d] = total.get(f.path) ?? [0, 0];
      total.set(f.path, [a + f.additions, d + f.deletions]);
    }
    return [...total]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([p, [a, d]]) => `${p}:${a}:${d}`)
      .join('|');
  };
  const squash = signature(own.flatMap((c) => c.files));
  const found = arrived.find((c) => signature(c.files) === squash);
  if (found) return { status: 'squashed', unmergedCommits: 0, matchingCommit: found.id };
  const present = new Set(arrived.map((c) => signature(c.files)));
  const missing = own.filter((c) => !present.has(signature(c.files))).length;
  return missing === 0 && own.length
    ? { status: 'rebased', unmergedCommits: 0, matchingCommit: null }
    : { status: 'not-merged', unmergedCommits: Math.max(missing, 1), matchingCommit: null };
}

function aheadBehind(repo: DemoRepo, local: string | null, upstream: string | null) {
  if (!local || !upstream) return { ahead: 0, behind: 0 };
  const a = ancestors(repo, [local]);
  const b = ancestors(repo, [upstream]);
  let ahead = 0;
  let behind = 0;
  for (const id of a) if (!b.has(id)) ahead++;
  for (const id of b) if (!a.has(id)) behind++;
  return { ahead, behind };
}

function upstreamOf(repo: DemoRepo, branch: string | null) {
  const upstream = branch ? repo.upstreams.get(branch) : undefined;
  return upstream && repo.remoteBranches.has(upstream) ? upstream : null;
}

/** Branche suivie configurée (même supprimée sur le serveur), comme le moteur l'affiche. */
function trackedOf(repo: DemoRepo, branch: string | null) {
  const configured = (branch && repo.upstreams.get(branch)) || null;
  return { configured, gone: !!configured && !repo.remoteBranches.has(configured) };
}

function remotesInfo(repo: DemoRepo): RemoteInfo[] {
  return repo.remotes.map((r) => ({
    name: r.name,
    url: r.url,
    pushUrl: r.pushUrl ?? null,
    hosted: parseHosted(r.url),
    primary: r.name === repo.primaryRemote,
  }));
}

/**
 * Remote principal pour l'hébergeur (démo), comme le moteur (`repo::main_hosted`) : celui
 * choisi s'il est hébergé, sinon `origin` hébergé, sinon le premier hébergé.
 */
function mainHostedRemote(repo: DemoRepo) {
  const hosted = repo.remotes.filter((r) => parseHosted(r.url));
  return (
    hosted.find((r) => r.name === repo.primaryRemote) ??
    hosted.find((r) => r.name === 'origin') ??
    hosted[0]
  );
}

function info(repo: DemoRepo): RepoInfo {
  const commit = headCommit(repo);
  const upstream = upstreamOf(repo, repo.head.branch);
  const { ahead, behind } = aheadBehind(
    repo,
    commit,
    upstream && repo.remoteBranches.get(upstream)!,
  );
  const conflicts = unresolved(repo).length;
  return {
    path: repo.path,
    name: repo.name,
    head: {
      branch: repo.head.branch,
      commit,
      detached: !repo.head.branch,
      unborn: !!repo.head.branch && !commit,
      upstream: trackedOf(repo, repo.head.branch).configured,
      upstreamGone: trackedOf(repo, repo.head.branch).gone,
      ahead,
      behind,
    },
    state: repo.op?.kind ?? 'clean',
    remotes: remotesInfo(repo),
    changes: repo.work.length,
    conflicts,
  };
}

function checkBranchName(name: string) {
  if (!name || /\s|\.\.|[~^:?*[\\]|^\/|\/$|\.lock$|^-/.test(name)) {
    fail('invalidRefName', name);
  }
}

function requireClean(repo: DemoRepo) {
  if (repo.op) fail('operationInProgress');
}

/**
 * Comme le moteur : refus d'aller sur `target` si un fichier modifié localement est touché
 * par les commits à intégrer (ceux de `target` absents de HEAD), sans rien modifier.
 */
function requireUntouched(repo: DemoRepo, target: string) {
  const head = headCommit(repo);
  const mine = head ? ancestors(repo, [head]) : new Set<string>();
  const touched = new Set<string>();
  for (const id of ancestors(repo, [target])) {
    if (mine.has(id)) continue;
    for (const f of repo.commits.get(id)?.files ?? []) touched.add(f.path);
  }
  const files = repo.work.map((f) => f.path).filter((p) => touched.has(p));
  if (files.length) fail('localChangesWouldBeOverwritten', [...new Set(files)].sort().join(', '));
}

/* ── Commits ───────────────────────────────────────────────────────────────── */

/* Identité Git : globale, et surcharges par dépôt (comme `.git/config`). */
let globalIdentity: Identity = { name: ME.name, email: ME.email };
const localIdentities = new Map<string, Identity>();
const cleanIdentity = (identity: Identity): Identity => ({
  name: identity.name?.trim() || null,
  email: identity.email?.trim() || null,
});
/** Identité qui s'applique : clé par clé, la surcharge du dépôt puis la globale. */
function effectiveIdentity(path: string): Identity {
  const local = localIdentities.get(path);
  return {
    name: local?.name ?? globalIdentity.name,
    email: local?.email ?? globalIdentity.email,
  };
}

/* Paramètres des dépôts (`.git/config` local) et règles communes / d'espace de travail */

/** Dépôt de démo « gitsune » : une branche protégée en plus, convention, signature SSH. */
const repoSettings = new Map<string, RepoSettings>([
  [
    `${DEMO_ROOT}/gitsune`,
    {
      ...emptyRules(),
      protectedBranches: ['hotfix/*'],
      convention: 'conventional',
      conventionScopes: ['core', 'graphe', 'onglets', 'themes', 'push', 'palette'],
      signing: {
        enabled: true,
        format: 'ssh',
        key: '/home/demo/.ssh/id_ed25519',
        program: null,
      },
    },
  ],
]);
const settingsOf = (path: string) => repoSettings.get(normalize(path)) ?? emptyRules();
/** Dépôts qui se passent des règles héritées (`gitsune.inherit = false`). */
const notInheriting = new Set<string>();
/** Règles communes simulées (`common.gitconfig`) : processus commun à tous les dépôts. */
let commonRules: RepoSettings = { ...emptyRules(), protectedBranches: ['main', 'release/*'] };
/** Règles des espaces de travail simulées (par dossier) : celui de la démo masque Dependabot. */
const workspaceRules = new Map<string, RepoSettings>([
  [DEMO_ROOT, { ...emptyRules(), hiddenBranches: ['dependabot/*'] }],
]);
/** Modèle de message simulé (`commit.template`). */
const DEMO_TEMPLATE = '\n\n# Pourquoi ce changement ?\n# Ticket : #\n';

function settingsInfo(path: string, workspaces: string[] = []): RepoSettingsInfo {
  const settings = settingsOf(path);
  const root = workspaceOf(normalize(path), workspaces.map(normalize));
  const workspace = root
    ? {
        root: workspaces.find((w) => normalize(w) === root) ?? root,
        name: rootName(root),
        settings: copy(workspaceRules.get(root) ?? emptyRules()),
      }
    : null;
  const inherit = !notInheriting.has(normalize(path));
  const parents = inherit ? [...(workspace ? [workspace.settings] : []), commonRules] : [];
  return {
    settings: copy(settings),
    inherited: {
      signingEnabled: false,
      signingFormat: 'openpgp',
      signingKey: null,
      signingProgram: null,
      prune: null,
      template: null,
    },
    templateText: settings.template ? DEMO_TEMPLATE : null,
    common: copy(commonRules),
    workspace,
    inherit,
    effective: copy(effectiveRules(settings, parents)),
  };
}

/** Signature simulée : `signingFailed` si la clé SSH choisie n'existe pas. */
function signs(path: string): boolean {
  const { signing } = settingsOf(path);
  if (!signing.enabled) return false;
  if (signing.format === 'ssh' && !sshKeys.some((k) => k.path === signing.key)) {
    throw {
      code: 'signingFailed',
      subject: signing.program ?? 'ssh-keygen',
      detail: `Couldn't load public key ${signing.key ?? ''}: No such file or directory`,
    } satisfies AppError;
  }
  return true;
}

function newCommit(
  repo: DemoRepo,
  summaryOrMessage: string,
  parents: string[],
  files: FileChange[],
  hunks?: Record<string, Hunk[]>,
  extra: Partial<DemoCommit> = {},
): DemoCommit {
  const message = summaryOrMessage.endsWith('\n') ? summaryOrMessage : `${summaryOrMessage}\n`;
  const time = now();
  // Comme Git : pas de commit sans nom ni adresse.
  const who = effectiveIdentity(repo.path);
  const me = { name: who.name ?? fail('noIdentity'), email: who.email ?? fail('noIdentity') };
  const commit: DemoCommit = {
    id: hexId(runtimeRng),
    parents,
    author: { ...me, time },
    committer: { ...me, time },
    summary: message.split('\n')[0],
    message,
    files,
    seq: ++repo.seq,
    hunks,
    // Signé si le dépôt le demande (comme le moteur ; pas les remises).
    signed: !extra.stash && signs(repo.path),
    ...extra,
  };
  repo.commits.set(commit.id, commit);
  return commit;
}

/** Fichiers modifiés par les commits de `theirs` absents de `ours` (pour les fusions). */
function filesBetween(repo: DemoRepo, ours: string | null, theirs: string): FileChange[] {
  const base = ancestors(repo, [ours]);
  const files = new Map<string, FileChange>();
  for (const id of ancestors(repo, [theirs])) {
    if (base.has(id)) continue;
    for (const f of repo.commits.get(id)?.files ?? []) {
      const prev = files.get(f.path);
      files.set(f.path, {
        ...f,
        additions: (prev?.additions ?? 0) + f.additions,
        deletions: (prev?.deletions ?? 0) + f.deletions,
      });
    }
  }
  return [...files.values()];
}

const summaryOf = (c: DemoCommit): CommitSummary => ({
  id: c.id,
  parents: [...c.parents],
  author: { ...c.author },
  committer: { ...c.committer },
  summary: c.summary,
  // Comme le moteur : mentions lues dans le message complet.
  issues: issueMentions(c.message),
});

/* ── Copie de travail ──────────────────────────────────────────────────────── */

/** Démo : message de commit plausible d'après les fichiers indexés (sans modèle). */
function demoCommitMessage(
  files: string[],
  convention: { types: string[]; scopes: string[] } | null,
): string {
  const docs = files.every((f) => /\.(md|txt)$/i.test(f));
  const type = convention?.types.includes(docs ? 'docs' : 'feat') ? (docs ? 'docs' : 'feat') : null;
  // Portée : le dossier du premier fichier, s'il fait partie des portées du dépôt.
  const dir = files[0].split('/').slice(-2, -1)[0] ?? '';
  const scopes = convention?.scopes ?? [];
  const scope = type && dir && (!scopes.length || scopes.includes(dir)) ? `(${dir})` : '';
  const what = files.length === 1 ? files[0].split('/').pop()! : `${files.length} fichiers`;
  const summary = `${type ? `${type}${scope}: ` : ''}mettre à jour ${what}`;
  const body = files.map((f) => `- ${f} : ajustements`).join('\n');
  return files.length > 1 ? `${summary}\n\n${body}` : summary;
}

/** Démo : script de hook « rédigé » pour une demande (refus avec message, en sh portable). */
function demoHookScript(hook: string, instruction: string): string {
  const what = instruction.trim().split('\n')[0];
  const check =
    hook === 'commit-msg'
      ? `if ! grep -qE '#[0-9]+|[A-Z]+-[0-9]+' "$1"; then
  echo "commit-msg : ${what}" >&2
  exit 1
fi`
      : `files=$(git diff --cached --name-only --diff-filter=ACM)
[ -z "$files" ] && exit 0

if echo "$files" | grep -qE '\\.(log|tmp)$'; then
  echo "${hook} : ${what}" >&2
  exit 1
fi`;
  return `#!/bin/sh
# ${hook} : ${what}
# (script de démonstration : le vrai est rédigé par Claude)

${check}

exit 0
`;
}

/** Démo : skills personnelles de l'utilisateur (`~/.claude/skills`, `~/.copilot/skills`). */
const demoSkills = new Map<string, string>([
  [
    'claude/revue-pr',
    `---
name: revue-pr
description: Relit une pull request selon les conventions de l'équipe. À utiliser quand on demande une revue de code ou de PR.
---

# Revue de pull request

1. Lire la description de la PR et les tickets liés.
2. Vérifier les tests ajoutés ou modifiés.
3. Signaler les problèmes par ordre de gravité, avec le fichier et la ligne.
`,
  ],
  [
    'copilot/notes-de-version',
    `---
name: notes-de-version
description: Rédige les notes de version à partir des commits depuis le dernier tag.
---

Regrouper les commits par type (fonctionnalités, corrections), en phrases courtes.
`,
  ],
]);
const skillKey = (target: SkillTarget, name: string) => `${target}/${name}`;
const HOME_DIRS: Record<SkillTarget, string> = {
  claude: '/home/demo/.claude/skills',
  copilot: '/home/demo/.copilot/skills',
  agents: '/home/demo/.agents/skills',
};

/** Démo : fichier d'assistant « rédigé » d'après la demande (skill ou instructions). */
function demoAssistantFile(kind: string, path: string, instruction: string): string {
  const what = instruction.trim().split('\n')[0];
  if (kind === 'skill') {
    const name = path.split('/').slice(-2, -1)[0] || 'ma-skill';
    return `---
name: ${name}
description: ${what.charAt(0).toUpperCase()}${what.slice(1)}. À utiliser quand la demande porte sur ce sujet.
---

# ${name}

1. Comprendre la demande et le contexte du dépôt.
2. ${what.charAt(0).toUpperCase()}${what.slice(1)}.
3. Résumer ce qui a été fait et ce qui reste à vérifier.

(Skill de démonstration : la vraie est rédigée par le modèle choisi.)
`;
  }
  return `# Instructions

- ${what.charAt(0).toUpperCase()}${what.slice(1)}.

(Texte de démonstration : le vrai est rédigé par le modèle choisi.)
`;
}

/** Démo : le texte arrive par morceaux, comme la réponse en flux du vrai service. */
async function demoStream(opId: string, full: string, delay = 45) {
  let text = '';
  for (const word of full.match(/\S+\s*/g) ?? []) {
    await sleep(delay);
    if (aiCancelled.delete(opId)) return { text, cancelled: true };
    text += word;
    aiListeners.forEach((l) => l({ opId, text: word }));
  }
  return { text, cancelled: false };
}

function unresolved(repo: DemoRepo) {
  return repo.op ? repo.op.files.filter((f) => !repo.op!.resolved.has(f.path)) : [];
}

function workingStatus(repo: DemoRepo): WorkingStatus {
  const staged: FileChange[] = [];
  const unstaged: FileChange[] = [];
  for (const file of repo.work) {
    if (file.hunks.some((h) => h.staged)) staged.push(fileChangeOf(file, 'staged'));
    if (file.hunks.some((h) => !h.staged)) unstaged.push(fileChangeOf(file, 'unstaged'));
  }
  const conflicted = unresolved(repo).map((f): FileChange => ({
    path: f.path,
    oldPath: null,
    status: 'conflicted',
    additions: 0,
    deletions: 0,
    binary: f.binary,
  }));
  return { staged, unstaged, conflicted };
}

function findWork(repo: DemoRepo, path: string) {
  return repo.work.find((f) => f.path === path) ?? fail('pathNotFound', path);
}

/** Retire les fichiers qui n'ont plus aucun bloc. */
const prune = (repo: DemoRepo) => {
  repo.work = repo.work.filter((f) => f.hunks.length > 0);
};

/**
 * Indexation d'une sélection de lignes (démo) : chaque bloc simulé concerné est séparé en
 * deux, les lignes choisies (passées à `onPicked`) et le reste, qui garde son côté.
 */
function splitLines(
  work: WorkFile,
  staged: boolean,
  lines: LineRef[],
  options: DiffOptions,
  onPicked: (picked: WorkFile['hunks'][number]) => void,
) {
  const side = work.hunks.filter((h) => h.staged === staged);
  const origins = originsOfLines(
    side.map((h) => h.hunk),
    options.contextLines,
    lines,
    hashString(work.path),
  );
  const byHunk = new Map<number, Set<number>>();
  for (const o of origins) {
    const kind = side[o.hunk].hunk.lines[o.line]?.kind;
    if (kind !== 'add' && kind !== 'del') continue;
    if (!byHunk.has(o.hunk)) byHunk.set(o.hunk, new Set());
    byHunk.get(o.hunk)!.add(o.line);
  }
  if (!byHunk.size) fail('noLinesSelected');
  for (const [index, ranks] of byHunk) {
    const original = side[index];
    const { picked, rest } = splitHunk(original.hunk, ranks);
    const at = work.hunks.indexOf(original);
    const parts = [
      ...(rest ? [{ hunk: rest, staged }] : []),
      ...(picked ? [{ hunk: picked, staged }] : []),
    ];
    work.hunks.splice(at, 1, ...parts);
    if (picked) onPicked(parts[parts.length - 1]);
  }
}

/** Ajoute un fichier à la copie de travail (remplace une éventuelle version précédente). */
function putWork(repo: DemoRepo, file: WorkFile) {
  repo.work = [...repo.work.filter((f) => f.path !== file.path), file];
}

/** Fichier résolu (conflit) → modification indexée. */
function resolvedWork(path: string, content: string | null): WorkFile {
  if (content === null) return workFile('resolved', path, 'deleted', 0, 12, true);
  const lines = content.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const hunk: Hunk = {
    header: `@@ -1,${lines.length} +1,${lines.length} @@`,
    oldStart: 1,
    oldLines: lines.length,
    newStart: 1,
    newLines: lines.length,
    lines: lines.map((text, i) => ({ kind: 'context', oldNo: i + 1, newNo: i + 1, text })),
  };
  return {
    path,
    oldPath: null,
    status: 'modified',
    binary: false,
    hunks: [{ hunk, staged: true }],
  };
}

/** Modifications produites par une remise à zéro douce ou mixte des commits retirés. */
function filesOfCommits(repo: DemoRepo, ids: string[], staged: boolean): WorkFile[] {
  const files = new Map<string, WorkFile>();
  for (const id of ids) {
    for (const f of repo.commits.get(id)?.files ?? []) {
      if (files.has(f.path)) continue;
      files.set(f.path, workFile(id, f.path, f.status, f.additions, f.deletions, staged));
    }
  }
  return [...files.values()];
}

/* ── Opérations à conflits ─────────────────────────────────────────────────── */

function enterConflict(
  repo: DemoRepo,
  kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert',
  theirs: string,
  theirsLabel: string,
  message: string,
  rebase?: { branch: string | null; onto: string },
): 'conflicts' {
  const oursLabel = kind === 'rebase' ? theirsLabel : 'HEAD';
  repo.op = {
    kind,
    theirs,
    oursLabel,
    theirsLabel: kind === 'rebase' ? (repo.head.branch ?? 'HEAD') : theirsLabel,
    files: syntheticConflict(
      oursLabel,
      kind === 'rebase' ? (repo.head.branch ?? 'HEAD') : theirsLabel,
    ),
    resolved: new Map(),
    message,
    paths: [],
    rebase,
  };
  changed(repo);
  return 'conflicts';
}

/** Fusionne `theirs` dans HEAD. */
function mergeInto(
  repo: DemoRepo,
  theirs: Resolved,
  noFastForward: boolean,
  message: string | undefined,
): MergeOutcome {
  const head = headCommit(repo);
  if (head && ancestors(repo, [head]).has(theirs.id)) return 'up-to-date';
  const label = theirs.kind === 'commit' ? theirs.id.slice(0, 7) : theirs.name;
  const defaultMessage = `Merge ${theirs.kind === 'remote' ? 'remote-tracking ' : ''}branch '${label}'${
    repo.head.branch && repo.head.branch !== 'main' ? ` into ${repo.head.branch}` : ''
  }`;
  requireUntouched(repo, theirs.id);
  if (theirs.name.includes('conflict')) {
    return enterConflict(repo, 'merge', theirs.id, label, message ?? defaultMessage);
  }
  if (!head || (!noFastForward && ancestors(repo, [theirs.id]).has(head))) {
    moveHead(repo, theirs.id);
    changed(repo);
    return 'fast-forward';
  }
  const commit = newCommit(
    repo,
    message ?? defaultMessage,
    [head, theirs.id],
    filesBetween(repo, head, theirs.id),
  );
  moveHead(repo, commit.id);
  changed(repo);
  return 'merged';
}

/** Rejoue les commits de HEAD absents de `onto` par-dessus `onto`. */
/** Démo : commits de HEAD à `base` exclu (premiers parents), du plus récent au plus ancien. */
function demoChain(repo: DemoRepo, head: string, base: string | null): DemoCommit[] {
  const out: DemoCommit[] = [];
  let id: string | undefined = head;
  while (id && id !== base) {
    if (out.length >= 300) fail('tooManyCommits', '300');
    const commit: DemoCommit = repo.commits.get(id)!;
    out.push(commit);
    id = commit.parents[0];
  }
  if (base && id !== base) fail('notInHistory', base.slice(0, 7));
  return out;
}

function rebaseOnto(repo: DemoRepo, onto: Resolved): RebaseOutcome {
  const head = requireHead(repo);
  const ontoSet = ancestors(repo, [onto.id]);
  if (ontoSet.has(head)) {
    if (head === onto.id) return 'up-to-date';
    moveHead(repo, onto.id);
    changed(repo);
    return 'done';
  }
  if (ancestors(repo, [head]).has(onto.id)) return 'up-to-date';
  if (onto.name.includes('conflict')) {
    return enterConflict(repo, 'rebase', onto.id, onto.name, '', {
      branch: repo.head.branch,
      onto: onto.id,
    });
  }
  const own = [...ancestors(repo, [head])]
    .filter((id) => !ontoSet.has(id))
    .map((id) => repo.commits.get(id)!)
    .filter((c) => c.parents.length < 2)
    .sort((a, b) => a.seq - b.seq);
  let tip = onto.id;
  for (const c of own) {
    tip = newCommit(repo, c.message, [tip], copy(c.files), c.hunks && copy(c.hunks), {
      author: { ...c.author },
    }).id;
  }
  moveHead(repo, tip);
  changed(repo);
  return 'done';
}

/** Termine l'opération en cours (tous les conflits résolus). */
function finishOperation(repo: DemoRepo, message: string | null): RebaseOutcome {
  const op = repo.op ?? fail('noOperation');
  if (unresolved(repo).length) {
    fail('conflicts');
  }
  const head = requireHead(repo);
  const staged = repo.work.filter((f) => f.hunks.some((h) => h.staged));
  const files = [
    ...staged.map((f) => fileChangeOf(f, 'staged')),
    ...[...op.resolved].map(([path, content]): FileChange => ({
      path,
      oldPath: null,
      status: content === null ? 'deleted' : 'modified',
      additions: int3(path),
      deletions: int3(path + 'd'),
      binary: false,
    })),
  ];
  const dedup = [...new Map(files.map((f) => [f.path, f])).values()];
  if (op.kind === 'merge') {
    const merged = filesBetween(repo, head, op.theirs!);
    const all = [...new Map([...merged, ...dedup].map((f) => [f.path, f])).values()];
    moveHead(repo, newCommit(repo, message || op.message, [head, op.theirs!], all).id);
  } else if (op.kind === 'rebase' && op.rebase) {
    // Les commits de la branche sont rejoués sur la cible, le conflit résolu en dernier.
    repo.op = null;
    rebaseOnto(repo, { kind: 'commit', name: op.rebase.onto, id: op.rebase.onto });
    const tip = requireHead(repo);
    moveHead(
      repo,
      newCommit(repo, message || 'fix: résolution du conflit de rebase', [tip], dedup).id,
    );
  } else {
    const source = op.theirs ? repo.commits.get(op.theirs) : undefined;
    moveHead(repo, newCommit(repo, message || source?.message || op.message, [head], dedup).id);
  }
  repo.op = null;
  repo.work = repo.work
    .map((f) => ({ ...f, hunks: f.hunks.filter((h) => !h.staged) }))
    .filter((f) => f.hunks.length);
  changed(repo);
  return 'done';
}

/** Petit nombre déterministe (statistiques des fichiers résolus). */
const int3 = (seed: string) => 1 + (hashString(seed) % 9);

/* ── Réseau simulé ─────────────────────────────────────────────────────────── */

function emit(event: ProgressEvent) {
  progressListeners.forEach((l) => l({ ...event }));
}

/** Transfert factice : phases successives, avec progression. */
async function transfer(opId: string, kind: 'fetch' | 'push' | 'clone', durationMs: number) {
  const objects = 200 + Math.floor(runtimeRng() * 2400);
  const phases: ProgressEvent['phase'][] =
    kind === 'push'
      ? ['counting', 'pushing']
      : kind === 'clone'
        ? ['counting', 'receiving', 'resolving', 'checkout']
        : ['counting', 'receiving', 'resolving'];
  const steps = 8;
  for (const phase of phases) {
    for (let i = 1; i <= steps; i++) {
      await sleep(durationMs / phases.length / steps);
      const current = Math.round((objects * i) / steps);
      emit({
        opId,
        phase,
        current,
        total: objects,
        bytes: phase === 'receiving' || phase === 'pushing' ? current * 1843 : 0,
      });
    }
  }
  emit({ opId, phase: 'done', current: objects, total: objects, bytes: objects * 1843 });
}

const networkDelay = () => 600 + Math.floor(runtimeRng() * 1900);

/** Sous-modules simulés, par dépôt (créés à la première lecture). */
const submoduleState = new Map<string, SubmoduleInfo[]>();
function submodulesOf(repo: DemoRepo): SubmoduleInfo[] {
  let list = submoduleState.get(repo.path);
  if (!list) submoduleState.set(repo.path, (list = initialSubmodules(repo.path)));
  return list;
}

function remoteNamed(repo: DemoRepo, name?: string) {
  if (!repo.remotes.length) fail('noRemote');
  return name
    ? (repo.remotes.find((r) => r.name === name) ?? fail('remoteNotFound', name))
    : (repo.remotes.find((r) => r.name === 'origin') ?? repo.remotes[0]);
}

/** Effet d'un fetch : les commits « en attente » côté serveur arrivent. */
function applyFetch(repo: DemoRepo, remote?: string) {
  const arriving = repo.incoming.filter((i) => !remote || i.ref.startsWith(`${remote}/`));
  for (const { ref, commit } of arriving) {
    repo.commits.set(commit.id, commit);
    repo.remoteBranches.set(ref, commit.id);
  }
  repo.incoming = repo.incoming.filter((i) => !arriving.includes(i));
}

function accountFor(hostedHost: string, accountId?: string) {
  // Comme le moteur : le compte choisi n'est retenu que s'il est du même hôte.
  const candidates = accounts.filter((a) => a.host === hostedHost);
  return (
    candidates.find((a) => a.id === accountId) ??
    candidates.find((a) => a.isDefault) ??
    candidates[0] ??
    null
  );
}

/** Hébergeurs dont le moteur gère les issues (Bitbucket : sans tableaux). */
const ISSUE_HOSTS = ['github', 'gitlab', 'azure', 'bitbucket'];

/**
 * Issues (démo) : hébergeur du remote principal et compte retenu, comme le moteur.
 * `account` nul : pas de compte pour cet hôte (l'interface propose d'en ajouter un).
 */
function issueTarget(path: string, accountId?: string) {
  const repo = repoAt(path);
  const remote = mainHostedRemote(repo);
  const hosted = remote ? parseHosted(remote.url) : null;
  const account =
    hosted && ISSUE_HOSTS.includes(hosted.provider) ? accountFor(hosted.host, accountId) : null;
  return { hosted, account };
}

/** Identité de la personne connectée chez l'hébergeur (UUID chez Bitbucket). */
const viewerOf = (store: ReturnType<typeof demoIssueStore>, account: Account) =>
  store.viewer ?? account.username;

/** Vue Sécurité (démo) : comme le moteur, GitHub seulement, avec un compte et un jeton. */
function securitySession(path: string, accountId?: string) {
  const { hosted, account } = issueTarget(path, accountId);
  if (!hosted) return fail('noRemote');
  if (hosted.provider !== 'github') return fail('unsupportedProvider', hosted.provider);
  if (!account) return fail('accountNotFound', hosted.host);
  if (!account.hasToken) return fail('missingToken', account.label);
  return { hosted, account };
}

/** Issues (démo) : compte et données, ou erreur structurée comme le moteur. */
function issueSession(path: string, accountId?: string) {
  const { hosted, account } = issueTarget(path, accountId);
  if (!hosted) return fail('noRemote');
  if (!ISSUE_HOSTS.includes(hosted.provider)) return fail('unsupportedProvider', hosted.provider);
  if (!account) return fail('accountNotFound', hosted.host);
  if (!account.hasToken) return fail('missingToken', account.label);
  return { hosted, account, store: demoIssueStore(hosted) };
}

/** Hébergeurs dont le moteur sait relire les PR (comme `supports_review`). */
const REVIEW_HOSTS = ['github', 'gitlab', 'azure'];

/** PR de démonstration d'un dépôt et compte qui relit. */
function demoPr(path: string, number: number, accountId?: string) {
  const repo = repoAt(path);
  const remote = mainHostedRemote(repo);
  const hosted = (remote && parseHosted(remote.url)) ?? fail('noRemote');
  if (!REVIEW_HOSTS.includes(hosted.provider)) fail('unsupportedProvider', hosted.provider);
  const account = accountFor(hosted.host, accountId) ?? fail('accountNotFound', hosted.host);
  const open = pullRequestsFor(hosted);
  // Dépôt de l'organisation de démonstration cloné pour relire une de ses PR (panneau de
  // l'organisation) : ses PR sont celles du panneau.
  const pr =
    [...open, ...closedFrom(open)].find((p) => p.number === number) ??
    demoOrgPullRequests(hosted.owner, [hosted.name], demoOrgHost(account)).items.find(
      (p) => p.number === number,
    ) ??
    fail('providerNotFound', hosted.host);
  // Azure désigne les personnes par leur nom affiché, pas par l'identifiant du compte.
  const viewer = hosted.provider === 'azure' ? 'MrBiggleux' : account.username;
  return { detail: demoPrDetail(repo.path, pr, viewer, hosted.provider), viewer };
}

/** Démo : le compte « Travail » n'a pas la portée des projets (montre l'erreur dédiée). */
const lacksProjectScope = (accountId: string) => accountId === 'acc-travail';

/* ── Git Flow ──────────────────────────────────────────────────────────────── */

function flowBase(flow: FlowConfig, kind: FlowKind) {
  return kind === 'feature' || kind === 'bugfix' ? flow.develop : flow.master;
}

/* ── Implémentation ────────────────────────────────────────────────────────── */

/* ── Hooks (démo) : le dépôt « gitsune » fournit .githooks/ ──────────────────── */

const demoHooks = new Map<
  string,
  { hooksPath: string | null; gitDir: string[]; disabled: string[]; useGlobal: boolean }
>();

/** Hooks globaux de la démo : dossier inventé, deux hooks. */
const DEMO_GLOBAL_HOOKS = ['commit-msg', 'post-checkout'];
const DEMO_HOOK_SCRIPTS: Record<string, string> = {
  'commit-msg': `#!/bin/sh
# Refuse un message de commit vide ou trop court.
# $1 : fichier contenant le message.
message=$(grep -v '^#' "$1" | tr -d '[:space:]')
if [ \${#message} -lt 8 ]; then
  echo "Message de commit trop court." >&2
  exit 1
fi
`,
  'post-checkout': `#!/bin/sh
# $1 : HEAD précédent, $2 : nouveau HEAD, $3 : 1 pour un changement de branche.
if [ "$3" = "1" ]; then
  echo "Branche : $(git branch --show-current)"
fi
`,
};
/** Contenu des hooks globaux de la démo (éditeur des réglages). */
const demoHookScripts = new Map<string, string>();
const resetDemoGlobalHooks = () => {
  demoHookScripts.clear();
  for (const [name, text] of Object.entries(DEMO_HOOK_SCRIPTS)) demoHookScripts.set(name, text);
  return [...DEMO_GLOBAL_HOOKS];
};
const demoGlobal = {
  dir: null as string | null,
  hooks: resetDemoGlobalHooks(),
  disabled: [] as string[],
  /** Source partagée qui fournit le dossier global. */
  source: null as string | null,
};
const globalInfo = (): GlobalHooksInfo => ({
  dir: demoGlobal.dir,
  source: demoGlobal.source,
  hooks: demoGlobal.dir
    ? [...demoGlobal.hooks].sort().map((name) => ({
        name,
        path: `${demoGlobal.dir}/${name}`,
        executable: true,
        source: 'global' as const,
        enabled: !demoGlobal.disabled.includes(name),
        overridesGlobal: false,
      }))
    : [],
});

const hooksOf = (path: string) => {
  let state = demoHooks.get(path);
  if (!state)
    demoHooks.set(path, (state = { hooksPath: null, gitDir: [], disabled: [], useGlobal: true }));
  return state;
};

/** Dossiers de hooks fournis par un dépôt de démo. */
const providedHooks = (path: string): HookFolder[] =>
  path.split('/').pop() === 'gitsune'
    ? [{ path: '.githooks', hooks: ['commit-msg', 'pre-commit', 'pre-push'] }]
    : [];

/** Dossier de hooks : fourni par le dépôt, ou dossier extérieur (absolu) inventé. */
const folderAt = (path: string, folder: string): HookFolder | null => {
  const relative = folder.startsWith(`${path}/`) ? folder.slice(path.length + 1) : folder;
  const provided = providedHooks(path).find((f) => f.path === relative);
  if (provided) return provided;
  return folder.startsWith('/') ? { path: folder, hooks: ['pre-commit', 'pre-push'] } : null;
};

export const demoBackend: Backend = {
  ...demoAssistant,
  // Règle du poste simulée (captures) : `localStorage['gitsune.demo.aiPolicy']` = off | local.
  async aiPolicy() {
    let value: string | null = null;
    try {
      value = localStorage.getItem('gitsune.demo.aiPolicy');
    } catch {
      // Stockage indisponible : aucune règle.
    }
    return { disabled: value === 'off', localOnly: value === 'local', variable: 'GITSUNE_AI' };
  },
  kind: 'demo',

  async pickFolder(title) {
    return window.prompt(title ?? 'Dossier (démo)', DEMO_ROOT);
  },
  async openTerminal(path, admin, profile) {
    // Démo : pas de terminal, juste une trace.
    console.info(
      `[démo] terminal${profile ? ` ${profile}` : ''}${admin ? ' (administrateur)' : ''} dans ${path}`,
    );
  },
  async terminalProfiles() {
    return copy(DEMO_PROFILES);
  },
  async repoScripts(path, scan) {
    return copy(demoScripts(path, scan));
  },
  async runPackageScript(path, dir, name, profile, admin) {
    // Démo : la confirmation native est acceptée d'office.
    const package_ = demoScripts(path, { subfolders: true, files: false }).packages.find(
      (p) => p.dir === dir,
    );
    if (!package_?.scripts.some((s) => s.name === name)) return fail('commandFailed', name);
    const where = dir ? `${path}/${dir}` : path;
    console.info(
      `[démo] ${package_.manager} run ${name} (${profile ?? 'défaut'}${admin ? ', administrateur' : ''}) dans ${where}`,
    );
    return true;
  },
  async runScriptFile(path, file, profile, admin) {
    const found = demoScripts(path, { subfolders: true, files: true }).files.find(
      (f) => f.path === file,
    );
    if (!found) return fail('commandFailed', file);
    console.info(
      `[démo] ${found.kind} ${file} (${profile ?? 'défaut'}${admin ? ', administrateur' : ''}) dans ${path}`,
    );
    return true;
  },
  async readme(path, file) {
    await sleep(80);
    repoAt(path);
    const found = demoReadme(file);
    return found ? copy(found) : file ? fail('pathNotFound', file) : null;
  },
  async repoImage(path, file) {
    await sleep(40);
    repoAt(path);
    return /\.(svg|png)$/i.test(file) ? DEMO_LOGO : fail('pathNotFound', file);
  },
  async runReadmeCommand(path, readme, command, profile) {
    // Le moteur montre un dialogue natif avec le texte exact : la démo le simule.
    if (!window.confirm(`[démo] Exécuter dans un terminal (${readme}) :\n\n${command}`))
      return false;
    console.info(`[démo] ${command} (${profile ?? 'défaut'}) dans ${path}`);
    return true;
  },
  async setCustomCommand(command) {
    if (!command.name.trim()) fail('nameRequired');
    const clean = {
      ...command,
      name: command.name.trim(),
      script: command.script.trimEnd(),
      profile: command.profile || null,
      repo: command.repo || null,
      hidden: command.hidden ?? false,
      admin: command.admin ?? false,
    };
    const index = demoPrograms.commands.findIndex((c) => c.id === command.id);
    if (index >= 0) demoPrograms.commands[index] = clean;
    else demoPrograms.commands.push(clean);
    return true;
  },
  async deleteCustomCommand(id) {
    demoPrograms.commands = demoPrograms.commands.filter((c) => c.id !== id);
  },
  async runCustomCommand(path, id) {
    const command = demoPrograms.commands.find((c) => c.id === id);
    if (!command) return fail('programNotApproved', id);
    const admin = command.admin ? ' (administrateur)' : '';
    console.info(`[démo] commande « ${command.name} »${admin} dans ${path} :\n${command.script}`);
  },
  async openPath(path) {
    // Comme le moteur : un exécutable n'est jamais ouvert.
    if (/\.(exe|bat|cmd|ps1|sh|lnk|app|desktop|msi|vbs|command)$/i.test(path))
      fail('executableFile', path);
    console.info('[démo] ouverture de', path);
  },
  async revealPath(path) {
    console.info('[démo] affichage dans le dossier de', path);
  },
  async programs() {
    return copy(demoPrograms);
  },
  async displayInfo() {
    // Démo : jamais à distance (l'affichage allégé suit alors le moteur WebGL du navigateur) ;
    // taille du texte « système » simulée par `?textScale=1.25` dans l'adresse.
    const scale = Number(new URLSearchParams(location.search).get('textScale'));
    return { remoteSession: false, textScale: scale > 0 ? scale : 1 };
  },
  async setUiZoom(scale) {
    // Démo (navigateur) : `zoom` CSS sur <html>, au plus près du zoom de la vue web.
    document.documentElement.style.zoom = scale === 1 ? '' : String(scale);
  },
  async setTerminalCommand(command) {
    // Démo : la confirmation native est acceptée d'office.
    demoPrograms.terminal = command.trim() || null;
    return true;
  },
  async setMergeTool(tool) {
    demoPrograms.mergeTool = tool?.path.trim() ? { path: tool.path, args: tool.args } : null;
    return true;
  },
  async openUrl(url) {
    window.open(url, '_blank', 'noopener');
  },
  async takeLinks() {
    return demoLinks.splice(0);
  },
  onLinks(listener) {
    // Démo : un lien s'envoie par `window.dispatchEvent(new CustomEvent('gitsune:link', …))`.
    const onLink = (e: Event) => {
      demoLinks.push(String((e as CustomEvent).detail));
      listener();
    };
    window.addEventListener('gitsune:link', onLink);
    return () => window.removeEventListener('gitsune:link', onLink);
  },
  onFileDrop(listener) {
    // Démo : glisser-déposer HTML5 du navigateur, qui ne donne que le nom des éléments ;
    // ils deviennent des dossiers de /home/demo/projets (« pas-un-depot… » : pas un dépôt).
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      if (depth++ === 0) listener({ kind: 'enter', count: e.dataTransfer!.items.length });
    };
    const over = (e: DragEvent) => {
      if (files(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (files(e) && depth > 0 && --depth === 0) listener({ kind: 'leave' });
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      const names = [...e.dataTransfer!.files].map((f) => f.name);
      listener({ kind: 'drop', paths: names.map((name) => `/home/demo/projets/${name}`) });
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  },
  async setLinkHandlers() {},
  async setJumpList() {},
  async writeClipboard(text) {
    await navigator.clipboard.writeText(text);
  },
  async readClipboard() {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return null;
    }
  },
  async defaultCloneDir() {
    return DEMO_ROOT;
  },
  // Mode démo : pas de fichiers de journal, la console du navigateur en tient lieu.
  async logFrontend(level, message) {
    console[level === 'info' ? 'info' : level](`[journal] ${message}`);
  },
  async logDir() {
    return null;
  },

  async openRepo(path) {
    await read();
    const key = normalize(path);
    if (key.includes('pas-un-depot')) fail('notARepo', path);
    if (!repos.has(key)) repos.set(key, buildSmall(key, null, 5));
    return copy(info(repos.get(key)!));
  },
  async initRepo(path) {
    await write();
    const key = normalize(path);
    if (!repos.has(key)) {
      repos.set(key, emptyRepo(key));
      // Nouveau dépôt : aucun déploiement de départ (les règles de son espace l'attendent).
      demoMarkCloned(key);
    }
    return copy(info(repos.get(key)!));
  },
  async refs(path) {
    await read();
    const repo = repoAt(path);
    const refs: RefInfo[] = [];
    for (const [name, target] of repo.branches) {
      const upstream = upstreamOf(repo, name);
      const tracked = trackedOf(repo, name);
      refs.push({
        name: `refs/heads/${name}`,
        shorthand: name,
        kind: 'local',
        target,
        isHead: repo.head.branch === name,
        upstream: tracked.configured,
        upstreamGone: tracked.gone,
        time: repo.commits.get(target)?.committer.time ?? null,
        ...aheadBehind(repo, target, upstream && repo.remoteBranches.get(upstream)!),
      });
    }
    for (const [name, target] of repo.remoteBranches) {
      refs.push({
        name: `refs/remotes/${name}`,
        shorthand: name,
        kind: 'remote',
        target,
        isHead: false,
        upstream: null,
        ahead: 0,
        behind: 0,
        time: repo.commits.get(target)?.committer.time ?? null,
      });
    }
    for (const [name, { target }] of repo.tags) {
      refs.push({
        name: `refs/tags/${name}`,
        shorthand: name,
        kind: 'tag',
        target,
        isHead: false,
        upstream: null,
        ahead: 0,
        behind: 0,
        time: repo.commits.get(target)?.committer.time ?? null,
      });
    }
    return copy(refs);
  },
  async log(path, { skip, limit, includeStashes, branch, hidden }) {
    await read();
    const repo = repoAt(path);
    // Branche seule (comme le moteur) : son historique, et les remises faites dessus.
    const tip = branch ? resolveRef(repo, branch).id : null;
    const history = tip ? ancestors(repo, [tip]) : null;
    const stashes = includeStashes
      ? repo.stashes.filter((s) => !history || history.has(s.commit.parents[0]))
      : [];
    const starts = [
      ...(tip
        ? [tip]
        : [
            headCommit(repo),
            // Branches masquées (paramètres du dépôt) : sommets non parcourus.
            ...[...repo.branches]
              .filter(([name]) => !refMatches(`refs/heads/${name}`, hidden))
              .map(([, id]) => id),
            ...[...repo.remoteBranches]
              .filter(([name]) => !refMatches(`refs/remotes/${name}`, hidden))
              .map(([, id]) => id),
            ...[...repo.tags.values()].map((t) => t.target),
          ]),
      ...stashes.map((s) => s.commit.id),
    ];
    // Les rangs de création respectent l'ordre topologique : tri décroissant = enfants d'abord.
    const all = [...ancestors(repo, starts)]
      .map((id) => repo.commits.get(id)!)
      .sort((a, b) => b.seq - a.seq);
    return {
      commits: all.slice(skip, skip + limit).map(summaryOf),
      hasMore: skip + limit < all.length,
    };
  },
  async commitDetail(path, id, options) {
    await read();
    const repo = repoAt(path);
    const c = repo.commits.get(resolveRef(repo, id).id)!;
    // Sans comptes de lignes (réglage par défaut) : comme le moteur, 0 partout.
    const stats = options?.lineStats ?? true;
    const files = copy(c.files).map((f) => (stats ? f : { ...f, additions: 0, deletions: 0 }));
    const detail: CommitDetail = {
      ...summaryOf(c),
      message: c.message,
      files,
      additions: files.reduce((s, f) => s + f.additions, 0),
      deletions: files.reduce((s, f) => s + f.deletions, 0),
      signed: !!c.signed,
    };
    return detail;
  },
  async diff(path, target, options = DEFAULT_DIFF_OPTIONS) {
    await read();
    const repo = repoAt(path);
    if (target.kind === 'commit') {
      const c = repo.commits.get(resolveRef(repo, target.id).id)!;
      const f = c.files.find((x) => x.path === target.path) ?? fail('fileNotInCommit', target.path);
      return copy({
        path: f.path,
        oldPath: f.oldPath,
        status: f.status,
        binary: f.binary,
        tooLarge: false,
        hunks: f.binary
          ? []
          : rehunk(
              c.hunks?.[f.path] ?? makeHunks(c.id, f.path, f.status, f.additions, f.deletions),
              options.contextLines,
              hashString(f.path),
            ),
      });
    }
    if (target.kind === 'range') {
      const entry =
        demoCompare(repo, target.from, target.to, true).files.get(target.path) ??
        fail('fileNotInCommit', target.path);
      const c = repo.commits.get(entry.commit)!;
      const f = entry.change;
      const hunks = f.binary
        ? []
        : rehunk(
            c.hunks?.[f.path] ?? makeHunks(c.id, f.path, f.status, f.deletions, f.additions),
            options.contextLines,
            hashString(f.path),
          );
      // Fichier pris à l'envers (comparaison directe, commit seulement dans `from`).
      const flip = (h: Hunk): Hunk => ({
        ...h,
        lines: h.lines.map((l) => ({
          ...l,
          kind: l.kind === 'add' ? 'del' : l.kind === 'del' ? 'add' : l.kind,
          oldNo: l.newNo,
          newNo: l.oldNo,
        })),
      });
      return copy({
        path: f.path,
        oldPath: f.oldPath,
        status: f.status,
        binary: f.binary,
        tooLarge: false,
        hunks: entry.reversed ? hunks.map(flip) : hunks,
      });
    }
    const conflict = unresolved(repo).find((f) => f.path === target.path);
    if (conflict) {
      const lines = conflict.current.split('\n').slice(0, -1);
      return copy({
        path: conflict.path,
        oldPath: null,
        status: 'conflicted' as ChangeStatus,
        binary: false,
        tooLarge: false,
        hunks: [
          {
            header: `@@ -1,${lines.length} +1,${lines.length} @@`,
            oldStart: 1,
            oldLines: lines.length,
            newStart: 1,
            newLines: lines.length,
            lines: lines.map((text, i) => ({
              kind: 'context' as const,
              oldNo: i + 1,
              newNo: i + 1,
              text,
            })),
          },
        ],
      });
    }
    const file = findWork(repo, target.path);
    const change = fileChangeOf(file, target.staged ? 'staged' : 'unstaged');
    return copy({
      path: file.path,
      oldPath: file.oldPath,
      status: change.status,
      binary: file.binary,
      tooLarge: false,
      hunks: file.binary
        ? []
        : rehunk(
            file.hunks.filter((h) => h.staged === target.staged).map((h) => h.hunk),
            options.contextLines,
            hashString(file.path),
          ),
    });
  },
  async fileBlob(path, target, side) {
    await read();
    const repo = repoAt(path);
    if (target.kind === 'range') {
      if (!/\.(png|jpe?g|gif|webp|svg)$/i.test(target.path)) return null;
      const status = demoCompare(repo, target.from, target.to, true).files.get(target.path)?.change
        .status;
      if (side === 'old' && status === 'added') return null;
      if (side === 'new' && status === 'deleted') return null;
      const svg = demoImage(target.path, side);
      return { data: btoa(svg), size: svg.length, mime: 'image/svg+xml' };
    }
    // Démo : une image dessinée à la volée, différente avant et après ; rien avant pour un
    // fichier ajouté, rien après pour un fichier supprimé.
    if (!/\.(png|jpe?g|gif|webp|svg)$/i.test(target.path)) return null;
    const status =
      target.kind === 'workdir'
        ? repo.work.find((f) => f.path === target.path)?.status
        : repo.commits
            .get(resolveRef(repo, target.id).id)
            ?.files.find((f) => f.path === target.path)?.status;
    if (side === 'old' && (status === 'added' || status === 'untracked')) return null;
    if (side === 'new' && status === 'deleted') return null;
    const svg = demoImage(target.path, side);
    return { data: btoa(svg), size: svg.length, mime: 'image/svg+xml' };
  },
  async status(path, options) {
    await read();
    const status = copy(workingStatus(repoAt(path)));
    if (options?.lineStats ?? true) return status;
    const bare = (files: FileChange[]) => files.map((f) => ({ ...f, additions: 0, deletions: 0 }));
    return {
      staged: bare(status.staged),
      unstaged: bare(status.unstaged),
      conflicted: status.conflicted,
    };
  },
  async watch() {},
  async unwatch() {},

  async stage(path, files) {
    await write();
    const repo = repoAt(path);
    for (const f of files) {
      if (repo.op && unresolved(repo).some((c) => c.path === f)) {
        // Indexer un fichier en conflit = le marquer résolu tel quel.
        const conflict = repo.op.files.find((c) => c.path === f)!;
        repo.op.resolved.set(f, conflict.current);
        putWork(repo, resolvedWork(f, conflict.current));
        continue;
      }
      findWork(repo, f).hunks.forEach((h) => (h.staged = true));
    }
    changed(repo);
  },
  async unstage(path, files) {
    await write();
    const repo = repoAt(path);
    for (const f of files) findWork(repo, f).hunks.forEach((h) => (h.staged = false));
    changed(repo);
  },
  async discard(path, files) {
    await write();
    const repo = repoAt(path);
    for (const f of files) {
      const file = findWork(repo, f);
      file.hunks = file.hunks.filter((h) => h.staged);
      if (file.status === 'untracked') file.hunks = [];
    }
    prune(repo);
    changed(repo);
  },
  async stageHunk(path, file, hunk, staged, options = DEFAULT_DIFF_OPTIONS) {
    await write();
    const repo = repoAt(path);
    const side = findWork(repo, file).hunks.filter((h) => h.staged === staged);
    const covered = coveredHunks(
      side.map((h) => h.hunk),
      options.contextLines,
      hunk,
      hashString(file),
    );
    if (!covered.length) fail('hunkNotFound', String(hunk));
    for (const i of covered) side[i].staged = !staged;
    changed(repo);
  },
  async stageLines(path, file, staged, lines, options = DEFAULT_DIFF_OPTIONS) {
    await write();
    const repo = repoAt(path);
    const work = findWork(repo, file);
    if (work.binary || work.status === 'deleted') fail('linesUnsupported', file);
    splitLines(work, staged, lines, options, (picked) => (picked.staged = !staged));
    changed(repo);
  },
  async discardLines(path, file, lines, options = DEFAULT_DIFF_OPTIONS) {
    await write();
    const repo = repoAt(path);
    const work = findWork(repo, file);
    if (work.binary || work.status === 'deleted') fail('linesUnsupported', file);
    splitLines(work, false, lines, options, (picked) => {
      work.hunks = work.hunks.filter((h) => h !== picked);
    });
    prune(repo);
    changed(repo);
  },
  async myWork(paths, emails) {
    await read();
    const mine = new Set((emails.length ? emails : [ME.email]).map((e) => e.toLowerCase()));
    return copy(
      paths.map((path): RepoWork => {
        const repo = repos.get(normalize(path));
        const name = path.split('/').pop() ?? path;
        if (!repo)
          return {
            path,
            name,
            missing: true,
            branch: null,
            hosted: null,
            branches: [],
            stashes: 0,
          };
        const main =
          repo.remoteBranches.get('origin/main') ?? repo.remoteBranches.get('origin/develop');
        const merged = main ? ancestors(repo, [main]) : new Set<string>();
        const origin = mainHostedRemote(repo);
        const branches = [...repo.branches]
          .flatMap(([branch, tip]): BranchWork[] => {
            const upstream = upstreamOf(repo, branch);
            const { ahead, behind } = aheadBehind(
              repo,
              tip,
              upstream ? repo.remoteBranches.get(upstream)! : null,
            );
            const commit = repo.commits.get(tip);
            const unpushed =
              !upstream &&
              !['main', 'master', 'develop'].includes(branch) &&
              !!commit &&
              mine.has(commit.author.email.toLowerCase()) &&
              !merged.has(tip);
            if (!(ahead > 0) && !unpushed) return [];
            return [
              {
                name: branch,
                upstream,
                gone: !upstream && !!trackedOf(repo, branch),
                ahead,
                behind,
                current: repo.head.branch === branch,
                lastCommit: commit
                  ? {
                      summary: commit.summary,
                      time: commit.author.time,
                      author: commit.author.name,
                    }
                  : null,
              },
            ];
          })
          .sort(
            (a, b) =>
              Number(b.current) - Number(a.current) ||
              (b.lastCommit?.time ?? 0) - (a.lastCommit?.time ?? 0),
          );
        return {
          path: repo.path,
          name: repo.name,
          missing: false,
          branch: repo.head.branch,
          hosted: origin ? parseHosted(origin.url) : null,
          branches,
          stashes: repo.stashes.length,
        };
      }),
    );
  },
  async myPullRequests() {
    await sleep(500 + Math.floor(runtimeRng() * 400));
    const out: MyPullRequests[] = [];
    for (const account of accounts.filter((a) => a.hasToken)) {
      const asOrg = (repo: string, items: PullRequest[]) => items.map((pr) => ({ ...pr, repo }));
      if (account.id === 'acc-perso') {
        // Dépôt gitsune : les PR de l'auteur, et celles où il est relecteur.
        const hosted = parseHosted('https://github.com/MrBiggleux/gitsune.git')!;
        const prs = pullRequestsFor(hosted);
        out.push({
          accountId: account.id,
          provider: account.provider,
          authored: asOrg(
            'MrBiggleux/gitsune',
            prs.filter((p) => p.author === account.username),
          ),
          reviewRequested: asOrg(
            'MrBiggleux/gitsune',
            prs.filter((p) => p.author !== account.username).slice(0, 2),
          ),
          error: null,
        });
      } else if (account.id === 'acc-travail') {
        // Organisation commune : les dépôts de l'équipe paie.
        const names = (demoOrgRepos(DEMO_ORG)?.repos ?? [])
          .filter((r) => r.name.startsWith('equipe-paie') && r.openPrs > 0)
          .map((r) => r.name);
        const items = demoOrgPullRequests(DEMO_ORG, names).items.map((p) => ({
          ...p,
          repo: `${DEMO_ORG}/${p.repo}`,
        }));
        out.push({
          accountId: account.id,
          provider: account.provider,
          authored: items.filter((p) => p.author === DEMO_VIEWER),
          reviewRequested: items.filter(
            (p) => p.author !== DEMO_VIEWER && p.reviewers.some((r) => r.name === DEMO_VIEWER),
          ),
          error: null,
        });
      }
    }
    return copy(out);
  },
  async worktrees(path) {
    await read();
    const here = normalize(path);
    repoAt(here);
    const main = repos.get(worktreeMain.get(here) ?? here)!;
    const entry = (repo: DemoRepo) => ({
      branch: repo.head.branch,
      head: repo.head.branch ? (repo.branches.get(repo.head.branch) ?? null) : repo.head.commit,
    });
    return copy([
      {
        name: '',
        path: main.path,
        ...entry(main),
        main: true,
        current: main.path === here,
        locked: false,
        lockReason: null,
        missing: false,
      },
      ...(demoWorktrees.get(main.path) ?? [])
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((w) => ({
          name: w.name,
          path: w.path,
          ...(w.missing ? { branch: null, head: null } : entry(repos.get(w.path)!)),
          main: false,
          current: w.path === here,
          locked: w.locked,
          lockReason: w.reason,
          missing: w.missing,
        })),
    ]);
  },
  async addWorktree(path, worktree) {
    await write();
    const here = normalize(path);
    repoAt(here);
    const main = repos.get(worktreeMain.get(here) ?? here)!;
    const target = normalize(worktree.path.trim());
    const branch = worktree.branch.trim();
    if (!branch) fail('nameRequired');
    if (repos.has(target)) fail('alreadyExists', target);
    if (worktree.base) {
      if (main.branches.has(branch)) fail('branchExists', branch);
      main.branches.set(branch, resolveRef(main, worktree.base).id);
      if (main.remoteBranches.has(worktree.base)) main.upstreams.set(branch, worktree.base);
    } else {
      if (!main.branches.has(branch)) fail('branchNotFound', branch);
      const holder = [main, ...(demoWorktrees.get(main.path) ?? []).map((w) => repos.get(w.path))]
        .filter((r) => r !== undefined)
        .find((r) => r.head.branch === branch);
      if (holder) fail('branchCheckedOut', `${branch} → ${holder.path}`);
    }
    const name = addDemoWorktree(main, target, branch);
    changed(main);
    return (await demoBackend.worktrees(target)).find((w) => w.name === name)!;
  },
  async removeWorktree(path, name, force) {
    await write();
    const here = normalize(path);
    const main = repos.get(worktreeMain.get(here) ?? here) ?? fail('notARepo', path);
    const list = demoWorktrees.get(main.path) ?? [];
    const wt = list.find((w) => w.name === name) ?? fail('notFound', name);
    if (wt.locked) fail('worktreeLocked', name);
    if (!force && !wt.missing && repos.get(wt.path)!.work.length) fail('worktreeHasChanges', name);
    demoWorktrees.set(
      main.path,
      list.filter((w) => w !== wt),
    );
    repos.delete(wt.path);
    worktreeMain.delete(wt.path);
    changed(main);
  },
  async lockWorktree(path, name, locked, reason) {
    await write();
    const here = normalize(path);
    const main = repos.get(worktreeMain.get(here) ?? here) ?? fail('notARepo', path);
    const wt =
      (demoWorktrees.get(main.path) ?? []).find((w) => w.name === name) ?? fail('notFound', name);
    wt.locked = locked;
    wt.reason = locked ? reason || null : null;
  },
  async pruneWorktrees(path) {
    await write();
    const here = normalize(path);
    const main = repos.get(worktreeMain.get(here) ?? here) ?? fail('notARepo', path);
    const list = demoWorktrees.get(main.path) ?? [];
    const kept = list.filter((w) => !w.missing || w.locked);
    demoWorktrees.set(main.path, kept);
    return list.length - kept.length;
  },
  async blame(path, file, rev) {
    await sleep(120 + Math.floor(runtimeRng() * 200));
    const repo = repoAt(path);
    const tip = rev ? resolveRef(repo, rev).id : headCommit(repo);
    // Contenu reconstitué : les blocs de chaque commit du fichier, du plus ancien au plus
    // récent, appliqués à leur place (puis ceux de la copie de travail, sans commit).
    const lines: { text: string; commit: string | null }[] = [];
    const apply = (hunks: Hunk[], commit: string | null) => {
      let shift = 0;
      for (const hunk of hunks) {
        let at = Math.min(Math.max(0, hunk.newStart - 1 + shift), lines.length);
        for (const line of hunk.lines) {
          if (line.kind === 'del') {
            if (at < lines.length) lines.splice(at, 1);
            shift--;
          } else if (line.kind === 'add') {
            lines.splice(at++, 0, { text: line.text, commit });
            shift++;
          } else if (line.kind === 'context') at = Math.min(at + 1, lines.length);
        }
      }
    };
    const history = tip
      ? [...ancestors(repo, [tip])]
          .map((id) => repo.commits.get(id)!)
          .filter((c) => !c.stash && c.files.some((f) => f.path === file && !f.binary))
          .sort((a, b) => a.seq - b.seq)
      : [];
    for (const c of history) {
      const f = c.files.find((x) => x.path === file)!;
      if (f.status === 'deleted') lines.length = 0;
      else
        apply(c.hunks?.[file] ?? makeHunks(c.id, file, f.status, f.additions, f.deletions), c.id);
    }
    const work = rev ? undefined : repo.work.find((w) => w.path === file);
    if (work?.binary)
      return { path: file, rev, lines: [], hunks: [], commits: [], binary: true, tooLarge: false };
    if (work)
      apply(
        work.hunks.map((h) => h.hunk),
        null,
      );
    if (!history.length && !work) fail('pathNotFound', file);
    const hunks: BlameHunk[] = [];
    lines.forEach((line, i) => {
      const last = hunks[hunks.length - 1];
      if (last && last.commit === line.commit) last.lines++;
      else
        hunks.push({
          commit: line.commit,
          start: i + 1,
          lines: 1,
          origPath: file,
          origStart: i + 1,
        });
    });
    const ids = new Set(hunks.map((h) => h.commit).filter((c) => c !== null));
    return copy({
      path: file,
      rev: rev ? tip : null,
      lines: lines.map((l) => l.text),
      hunks,
      commits: [...ids].map((id) => summaryOf(repo.commits.get(id)!)),
      binary: false,
      tooLarge: false,
    });
  },
  async treeEntries(path, rev, dir) {
    await sleep(40 + Math.floor(runtimeRng() * 80));
    const repo = repoAt(path);
    const tip = demoTip(repo, rev);
    const clean = dir.replace(/^\/+|\/+$/g, '');
    if (!tip) return { commit: null, dir: clean, entries: [] };
    const prefix = clean ? `${clean}/` : '';
    const entries = new Map<string, TreeEntry>();
    for (const [file, binary] of demoFilesAt(repo, tip)) {
      if (!file.startsWith(prefix)) continue;
      const rest = file.slice(prefix.length);
      const slash = rest.indexOf('/');
      const name = slash < 0 ? rest : rest.slice(0, slash);
      if (!entries.has(name))
        entries.set(name, {
          name,
          path: prefix + name,
          kind: slash < 0 ? 'file' : 'dir',
          size: slash < 0 ? (binary ? 40_000 : 400) + (hashString(file) % 9000) : null,
        });
    }
    if (clean && entries.size === 0) fail('pathNotFound', clean);
    const folder = (e: TreeEntry) => (e.kind === 'dir' ? 0 : 1);
    const sorted = [...entries.values()].sort(
      (a, b) => folder(a) - folder(b) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
    return copy({ commit: tip, dir: clean, entries: sorted });
  },
  async treeFiles(path, rev) {
    await sleep(120);
    const repo = repoAt(path);
    const tip = demoTip(repo, rev);
    return copy({ commit: tip, files: [...demoFilesAt(repo, tip).keys()], truncated: false });
  },
  async fileAt(path, rev, file) {
    const repo = repoAt(path);
    const tip = demoTip(repo, rev);
    const binary = demoFilesAt(repo, tip).get(file);
    if (!tip || binary === undefined) return fail('pathNotFound', file);
    const base = {
      path: file,
      commit: tip,
      kind: 'file' as const,
      tooLarge: false,
      media: null,
      target: null,
    };
    if (binary) {
      await sleep(60);
      return { ...base, size: 40_000 + (hashString(file) % 9000), lines: [], binary: true };
    }
    // Même contenu que le blame de cette version.
    const { lines } = await demoBackend.blame(path, file, tip);
    return copy({
      ...base,
      size: lines.reduce((n, l) => n + l.length + 1, 0),
      lines,
      binary: false,
    });
  },
  async fileHistory(path, file, from, limit, follow) {
    await read();
    const repo = repoAt(path);
    const head = headCommit(repo);
    const ordered = head
      ? [...ancestors(repo, [head])]
          .map((id) => repo.commits.get(id)!)
          .filter((c) => !c.stash)
          .sort((a, b) => b.seq - a.seq)
      : [];
    const entries: FileCommit[] = [];
    let current = file;
    let next: number | null = null;
    for (let rank = from; rank < ordered.length; rank++) {
      if (entries.length >= limit) {
        next = rank;
        break;
      }
      const c = ordered[rank];
      const f = c.files.find((x) => x.path === current);
      if (!f) continue;
      entries.push({ commit: summaryOf(c), path: current, oldPath: f.oldPath, status: f.status });
      if (follow && f.status === 'renamed' && f.oldPath) current = f.oldPath;
    }
    return copy({ entries, next, nextPath: current });
  },
  async lineHistory(path, file, line, rev) {
    // Démo : la ligne d'après le blame, puis les commits plus anciens du fichier, l'un
    // après l'autre, chacun avec une version un peu différente du texte.
    const blamed = await demoBackend.blame(path, file, rev);
    const text = blamed.lines[line - 1] ?? '';
    const hunk = blamed.hunks.find((h) => line >= h.start && line < h.start + h.lines);
    if (!hunk?.commit) return [];
    const history = await demoBackend.fileHistory(path, file, 0, 200, true);
    const at = history.entries.findIndex((e) => e.commit.id === hunk.commit);
    const chain = history.entries.slice(Math.max(0, at), Math.max(0, at) + 4);
    return copy(
      chain.map((e, i) => ({
        commit: e.commit,
        path: e.path,
        line: Math.max(1, line - i),
        text:
          i === 0 ? text : text.replace(/\d+/, (n) => String(Math.max(0, Number(n) - i))) || text,
        created: i === chain.length - 1,
      })),
    );
  },
  async commitPullRequest(path, sha) {
    await sleep(250);
    const repo = repoAt(path);
    const c = repo.commits.get(resolveRef(repo, sha).id);
    const remote = mainHostedRemote(repo);
    const hosted = remote ? parseHosted(remote.url) : null;
    if (!c || !hosted || !['github', 'gitlab'].includes(hosted.provider)) return null;
    // Démo : un commit sur deux vient d'une PR fusionnée (numéro tiré de son identifiant).
    const seed = hashString(c.id);
    if (seed % 2) return null;
    const number = 20 + (seed % 40);
    const url =
      hosted.provider === 'gitlab'
        ? `${hosted.webUrl}/-/merge_requests/${number}`
        : `${hosted.webUrl}/pull/${number}`;
    return { number, title: c.summary, url, state: 'merged' };
  },
  async discardHunk(path, file, hunk, options = DEFAULT_DIFF_OPTIONS) {
    await write();
    const repo = repoAt(path);
    const work = findWork(repo, file);
    const side = work.hunks.filter((h) => !h.staged);
    const covered = coveredHunks(
      side.map((h) => h.hunk),
      options.contextLines,
      hunk,
      hashString(file),
    );
    if (!covered.length) fail('hunkNotFound', String(hunk));
    const targets = new Set(covered.map((i) => side[i]));
    work.hunks = work.hunks.filter((h) => !targets.has(h));
    prune(repo);
    changed(repo);
  },
  async commit(path, message, amend) {
    await write();
    const repo = repoAt(path);
    if (!message.trim()) fail('emptyMessage');
    if (repo.op) fail('operationInProgress');
    const staged = repo.work.filter((f) => f.hunks.some((h) => h.staged));
    if (!staged.length && !amend) fail('nothingToCommit');
    const files = staged.map((f) => fileChangeOf(f, 'staged'));
    const hunks = Object.fromEntries(
      staged.map((f) => [
        f.path,
        f.binary ? [] : f.hunks.filter((h) => h.staged).map((h) => h.hunk),
      ]),
    );
    const head = headCommit(repo);
    let commit: DemoCommit;
    if (amend) {
      const old = repo.commits.get(head ?? '') ?? fail('unbornHead');
      const merged = [...new Map([...old.files, ...files].map((f) => [f.path, f])).values()];
      commit = newCommit(repo, message, [...old.parents], merged, { ...old.hunks, ...hunks });
    } else {
      commit = newCommit(repo, message, head ? [head] : [], files, hunks);
    }
    moveHead(repo, commit.id);
    // Ce qui reste d'un fichier ajouté (en partie validé) devient une modification.
    repo.work = repo.work
      .map((f): WorkFile => {
        const committed = f.hunks.some((h) => h.staged);
        const added = f.status === 'added' || f.status === 'untracked';
        return {
          ...f,
          status: committed && added ? 'modified' : f.status,
          hunks: f.hunks.filter((h) => !h.staged),
        };
      })
      .filter((f) => f.hunks.length);
    changed(repo);
    return commit.id;
  },
  async hooksInfo(path) {
    await read();
    repoAt(path);
    const state = hooksOf(path);
    const folder = state.hooksPath ? folderAt(path, state.hooksPath) : null;
    const dir = state.hooksPath
      ? state.hooksPath.startsWith('/')
        ? state.hooksPath
        : `${path}/${state.hooksPath}`
      : `${path}/.git/hooks`;
    const names = state.hooksPath ? (folder?.hooks ?? []) : state.gitDir;
    const globals = state.useGlobal ? globalInfo().hooks.filter((h) => h.enabled) : [];
    const own = names.map((name) => ({
      name,
      path: `${dir}/${name}`,
      executable: true,
      source: state.hooksPath ? ('hooks-path' as const) : ('git-dir' as const),
      enabled: !state.disabled.includes(name),
      overridesGlobal: globals.some((g) => g.name === name),
    }));
    const inherited = globals
      .filter((g) => !names.includes(g.name))
      .map((g) => ({ ...g, enabled: !state.disabled.includes(g.name) }));
    return {
      hooksPath: state.hooksPath,
      activeDir: dir,
      installed: [...own, ...inherited].sort((a, b) => a.name.localeCompare(b.name)),
      candidates: providedHooks(path),
      globalDir: demoGlobal.dir,
      useGlobal: state.useGlobal,
    };
  },
  async trustRepository() {
    await write();
  },
  async globalHooksInfo() {
    await read();
    return globalInfo();
  },
  async setGlobalHooksDir(dir) {
    await write();
    demoGlobal.dir = dir;
    demoGlobal.source = null;
    demoGlobal.hooks = resetDemoGlobalHooks();
    return globalInfo();
  },
  async defaultGlobalHooksDir() {
    await write();
    demoGlobal.dir = '/home/demo/.config/gitsune/hooks';
    demoGlobal.source = null;
    demoGlobal.hooks = resetDemoGlobalHooks();
    return globalInfo();
  },
  async useSourceHooks(id) {
    await write();
    if (id) {
      const { dir, hooks } = demoSourceHooks(id);
      Object.assign(demoGlobal, { dir, hooks, source: id });
    } else if (demoGlobal.source) {
      Object.assign(demoGlobal, { dir: null, hooks: resetDemoGlobalHooks(), source: null });
    }
    return globalInfo();
  },
  async sourcesInfo() {
    await read();
    return demoSourcesInfo();
  },
  async addSource(input) {
    // Clone ou copie simulés : un peu plus long qu'une écriture locale.
    await sleep(networkDelay());
    return demoAddSource(input);
  },
  async setSourceOptions(id, options) {
    await write();
    return demoSetSourceOptions(id, options);
  },
  async removeSource(id) {
    await write();
    if (demoGlobal.source === id)
      Object.assign(demoGlobal, { dir: null, hooks: resetDemoGlobalHooks(), source: null });
    return demoRemoveSource(id);
  },
  async checkSources(id) {
    await sleep(networkDelay());
    return demoCheckSources(id);
  },
  async updateSource(id) {
    await sleep(networkDelay());
    return demoUpdateSource(id);
  },
  async rollbackSource(id) {
    await write();
    return demoRollbackSource(id);
  },
  async sourceBranches(id) {
    await read();
    return demoSourceBranches(id);
  },
  async resolveSourceSkill(id, skill, target, keep) {
    await write();
    return demoResolveSourceSkill(id, skill, target, keep);
  },
  async setSourcesCheckHours(hours) {
    await write();
    return demoSetSourcesCheckHours(hours);
  },
  async globalSkills() {
    await read();
    return demoGlobalSkills();
  },
  async repoSources(path) {
    await read();
    repoAt(path);
    return demoRepoSources(normalize(path));
  },
  async deployToRepo(path, input) {
    await write();
    return demoDeployToRepo(normalize(path), input, repoEffects(path));
  },
  async updateRepoDeployments(path, keys, force) {
    await write();
    return demoUpdateRepo(normalize(path), keys, force, repoEffects(path));
  },
  async resolveRepoDeployment(path, key, keep) {
    await write();
    return demoResolveRepo(normalize(path), key, keep, repoEffects(path));
  },
  async ignoreRepoSourceVersion(path, sourceId) {
    await write();
    return demoIgnoreRepoVersion(normalize(path), sourceId);
  },
  async removeRepoDeployment(path, key) {
    await write();
    return demoRemoveFromRepo(normalize(path), key, repoEffects(path));
  },
  async repoDeploymentConflict(path, key) {
    await read();
    return demoRepoConflict(normalize(path), key);
  },
  async deployRules() {
    await read();
    return copy(demoDeployRules());
  },
  async setDeployRule(rule) {
    await write();
    return copy(demoSetDeployRule(copy(rule)));
  },
  async deployPlan(sourceId, requests) {
    await read();
    return copy(
      demoDeployPlan(
        sourceId,
        requests.map((r) => ({ ...r, path: normalize(r.path) })),
        (path) => repos.has(path),
      ),
    );
  },
  async applyDeployPlan(plans) {
    await write();
    return copy(demoApplyDeployPlan(plans, (path) => repoEffects(path)));
  },
  async refreshReposSources(paths) {
    await read();
    return demoRefreshRepos(paths.map(normalize), (path) => {
      try {
        return repoEffects(path);
      } catch {
        return null;
      }
    });
  },
  async setGlobalHookEnabled(name, enabled) {
    await write();
    demoGlobal.disabled = demoGlobal.disabled.filter((h) => h !== name);
    if (!enabled) demoGlobal.disabled.push(name);
    return globalInfo();
  },
  async readGlobalHook(name) {
    await read();
    if (!demoGlobal.dir || !demoGlobal.hooks.includes(name)) fail('notFound', name);
    return demoHookScripts.get(name) ?? `#!/bin/sh\n# Hook ${name} de la source.\nexit 0\n`;
  },
  async writeGlobalHook(name, content) {
    await write();
    if (demoGlobal.source) fail('sourceHooks', demoGlobal.source);
    if (!demoGlobal.dir || !KNOWN_HOOKS.includes(name)) fail('notFound', name);
    demoHookScripts.set(name, content.replace(/\r\n/g, '\n'));
    if (!demoGlobal.hooks.includes(name)) demoGlobal.hooks.push(name);
    return globalInfo();
  },
  async deleteGlobalHook(name) {
    await write();
    if (demoGlobal.source) fail('sourceHooks', demoGlobal.source);
    demoHookScripts.delete(name);
    demoGlobal.hooks = demoGlobal.hooks.filter((h) => h !== name);
    demoGlobal.disabled = demoGlobal.disabled.filter((h) => h !== name);
    return globalInfo();
  },
  async setUseGlobalHooks(path, enabled) {
    await write();
    hooksOf(path).useGlobal = enabled;
  },
  async linkHooks(path, folder) {
    await write();
    repoAt(path);
    if (!folderAt(path, folder)) fail('noHooks', folder);
    const prefix = `${path}/`;
    hooksOf(path).hooksPath = folder.startsWith(prefix) ? folder.slice(prefix.length) : folder;
  },
  async copyHooks(path, folder, overwrite) {
    await write();
    repoAt(path);
    const source = folderAt(path, folder) ?? fail('noHooks', folder);
    const state = hooksOf(path);
    const clash = source.hooks.filter((h) => state.gitDir.includes(h));
    if (clash.length && !overwrite) fail('hookExists', clash.join(', '));
    state.gitDir = [...new Set([...state.gitDir, ...source.hooks])].sort();
    state.hooksPath = null;
    return [...source.hooks];
  },
  async unsetHooksPath(path) {
    await write();
    hooksOf(path).hooksPath = null;
  },
  async setHookEnabled(path, name, enabled) {
    await write();
    const state = hooksOf(path);
    state.disabled = state.disabled.filter((h) => h !== name);
    if (!enabled) state.disabled.push(name);
  },
  async removeHook(path, name) {
    await write();
    const state = hooksOf(path);
    state.gitDir = state.gitDir.filter((h) => h !== name);
  },
  async headMessage(path) {
    await read();
    const repo = repoAt(path);
    return repo.commits.get(requireHead(repo))!.message;
  },

  async checkout(path, ref) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    const target = resolveRef(repo, ref);
    requireUntouched(repo, target.id);
    if (target.kind === 'local') {
      repo.head = { branch: target.name, commit: null };
    } else if (target.kind === 'remote') {
      // Branche distante : crée (ou reprend) la branche locale qui la suit.
      const local = target.name.split('/').slice(1).join('/');
      if (!repo.branches.has(local)) {
        repo.branches.set(local, target.id);
        repo.upstreams.set(local, target.name);
      }
      repo.head = { branch: local, commit: null };
    } else {
      repo.head = { branch: null, commit: target.id };
    }
    changed(repo);
  },
  async checkoutCommit(path, id) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    const target = resolveRef(repo, id).id;
    requireUntouched(repo, target);
    repo.head = { branch: null, commit: target };
    changed(repo);
  },
  async createBranch(path, name, from, checkout) {
    await write();
    const repo = repoAt(path);
    checkBranchName(name);
    if (repo.branches.has(name)) fail('branchExists', name);
    const target = resolveRef(repo, from);
    repo.branches.set(name, target.id);
    if (checkout) {
      requireClean(repo);
      requireUntouched(repo, target.id);
      repo.head = { branch: name, commit: null };
    }
    changed(repo);
  },
  async deleteBranch(path, name, force) {
    await write();
    const repo = repoAt(path);
    const branch = name.replace(/^refs\/heads\//, '');
    const target = repo.branches.get(branch) ?? fail('branchNotFound', branch);
    if (repo.head.branch === branch) fail('currentBranch', branch);
    const head = headCommit(repo);
    const upstream = upstreamOf(repo, branch);
    const merged =
      ancestors(repo, [head]).has(target) ||
      (!!upstream && ancestors(repo, [repo.remoteBranches.get(upstream)]).has(target));
    if (!merged && !force) {
      fail('notMerged', branch);
    }
    repo.branches.delete(branch);
    repo.upstreams.delete(branch);
    changed(repo);
  },
  async renameBranch(path, from, to) {
    await write();
    const repo = repoAt(path);
    checkBranchName(to);
    const target = repo.branches.get(from) ?? fail('branchNotFound', from);
    if (repo.branches.has(to)) fail('branchExists', to);
    repo.branches.delete(from);
    repo.branches.set(to, target);
    const upstream = repo.upstreams.get(from);
    repo.upstreams.delete(from);
    if (upstream) repo.upstreams.set(to, upstream);
    if (repo.head.branch === from) repo.head.branch = to;
    changed(repo);
  },
  async setUpstream(path, branch, upstream) {
    await write();
    const repo = repoAt(path);
    if (!repo.branches.has(branch)) fail('branchNotFound', branch);
    if (upstream === null) repo.upstreams.delete(branch);
    else {
      const remote = upstream.replace(/^refs\/remotes\//, '');
      if (!repo.remoteBranches.has(remote)) fail('refNotFound', remote);
      repo.upstreams.set(branch, remote);
    }
    changed(repo);
  },
  async mergeStates(path, branches, into) {
    await read();
    const repo = repoAt(path);
    const target = resolveRef(repo, into).id;
    return copy(
      branches.flatMap((branch) => {
        // Branche locale, ou distante (« origin/feature/… »).
        const tip = repo.branches.get(branch) ?? repo.remoteBranches.get(branch);
        return tip ? [{ branch, state: demoMergeState(repo, tip, target) }] : [];
      }),
    );
  },
  async merge(path, ref, options) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    return mergeInto(repo, resolveRef(repo, ref), options.noFastForward, options.message);
  },
  async rebase(path, onto) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    return rebaseOnto(repo, resolveRef(repo, onto));
  },
  async interactiveRebaseTodo(path, from) {
    await read();
    const repo = repoAt(path);
    const head = requireHead(repo);
    const upstream = upstreamOf(repo, repo.head.branch);
    const pushed = upstream ? ancestors(repo, [repo.remoteBranches.get(upstream)!]) : new Set();
    let chain: DemoCommit[];
    if (from) {
      const first = resolveRef(repo, from).id;
      chain = [];
      let id: string | undefined = head;
      while (id && chain.length < 300) {
        const commit: DemoCommit = repo.commits.get(id)!;
        chain.push(commit);
        if (id === first) break;
        id = commit.parents[0];
      }
      if (chain.at(-1)?.id !== first) fail('notInHistory', from.slice(0, 7));
      if (chain.some((c) => c.parents.length > 1)) fail('mergeCommit', 'Rebase interactif');
    } else {
      chain = [];
      for (const limit of [300, 10]) {
        let id: string | undefined = head;
        while (id && chain.length < limit) {
          const commit: DemoCommit = repo.commits.get(id)!;
          if (commit.parents.length > 1 || (limit === 300 && (!upstream || pushed.has(id)))) break;
          chain.push(commit);
          id = commit.parents[0];
        }
        if (chain.length) break;
      }
      if (!chain.length) fail('mergeCommit', 'Rebase interactif');
    }
    return copy({
      base: chain.at(-1)!.parents[0] ?? null,
      head,
      branch: repo.head.branch,
      commits: chain.reverse().map((c) => ({
        commit: summaryOf(c),
        message: c.message,
        pushed: pushed.has(c.id),
      })),
    });
  },
  async interactiveRebase(path, base, head, steps) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    if (requireHead(repo) !== head) fail('headMoved');
    const original = demoChain(repo, head, base).reverse();
    const ids = new Set(original.map((c) => c.id));
    if (steps.length !== ids.size || !steps.every((s) => ids.has(s.id))) fail('headMoved');
    // Comme le moteur : un commit déplacé avant un autre qui touche les mêmes fichiers ne
    // s'applique plus ; rien n'est modifié.
    const rank = new Map(original.map((c, i) => [c.id, i]));
    const kept = steps.filter((s) => s.action !== 'drop');
    for (let i = 0; i < kept.length; i++)
      for (const earlier of kept.slice(i + 1)) {
        if (rank.get(earlier.id)! > rank.get(kept[i].id)!) continue;
        const moved = repo.commits.get(kept[i].id)!;
        const files = moved.files
          .map((f) => f.path)
          .filter((p) => repo.commits.get(earlier.id)!.files.some((f) => f.path === p));
        if (files.length)
          return {
            outcome: 'conflict',
            head: null,
            rewritten: 0,
            conflict: { commit: summaryOf(moved), files },
          };
      }
    const groups: { source: DemoCommit; message: string | null; members: DemoCommit[] }[] = [];
    for (const step of steps) {
      if (step.action === 'drop') continue;
      const commit = repo.commits.get(step.id)!;
      if ((step.action === 'squash' || step.action === 'fixup') && groups.length)
        groups.at(-1)!.members.push(commit);
      else groups.push({ source: commit, message: step.message, members: [] });
    }
    let tip: string | null = base;
    let rewritten = 0;
    for (const { source, message: edited, members } of groups) {
      const message = edited ? `${edited.trim()}\n` : source.message;
      if (!members.length && message === source.message && (source.parents[0] ?? null) === tip) {
        tip = source.id;
        continue;
      }
      const files = [source, ...members].flatMap((c) => copy(c.files));
      tip = newCommit(
        repo,
        message,
        tip ? [tip] : [],
        [...new Map(files.map((f) => [f.path, f])).values()],
        undefined,
        { author: { ...source.author } },
      ).id;
      rewritten += 1 + members.length;
    }
    if (!tip) return fail('nothingToCommit');
    if (tip === head) return { outcome: 'unchanged', head, rewritten: 0, conflict: null };
    moveHead(repo, tip);
    changed(repo);
    return { outcome: 'done', head: tip, rewritten, conflict: null };
  },
  async cherryPick(path, id) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    const source = repo.commits.get(resolveRef(repo, id).id)!;
    if (source.summary.includes('conflict')) {
      return enterConflict(repo, 'cherry-pick', source.id, source.id.slice(0, 7), source.message);
    }
    const commit = newCommit(
      repo,
      source.message,
      [requireHead(repo)],
      copy(source.files),
      source.hunks && copy(source.hunks),
      {
        author: { ...source.author },
      },
    );
    moveHead(repo, commit.id);
    changed(repo);
    return 'merged';
  },
  async revert(path, id) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    const source = repo.commits.get(resolveRef(repo, id).id)!;
    const files = source.files.map((f) => ({
      ...f,
      status: (f.status === 'added'
        ? 'deleted'
        : f.status === 'deleted'
          ? 'added'
          : f.status) as ChangeStatus,
      additions: f.deletions,
      deletions: f.additions,
    }));
    const commit = newCommit(
      repo,
      `Revert "${source.summary}"\n\nThis reverts commit ${source.id}.\n`,
      [requireHead(repo)],
      files,
    );
    moveHead(repo, commit.id);
    changed(repo);
    return 'merged';
  },
  async reset(path, id, mode) {
    await write();
    const repo = repoAt(path);
    const head = requireHead(repo);
    const target = resolveRef(repo, id).id;
    const kept = ancestors(repo, [target]);
    const removed = [...ancestors(repo, [head])].filter((c) => !kept.has(c));
    moveHead(repo, target);
    if (mode === 'hard') {
      repo.work = repo.work.filter((f) => f.status === 'untracked');
      repo.op = null;
    } else {
      for (const f of filesOfCommits(repo, removed, mode === 'soft')) {
        if (!repo.work.some((w) => w.path === f.path)) repo.work.push(f);
      }
    }
    changed(repo);
  },
  async createTag(path, name, target, message) {
    await write();
    const repo = repoAt(path);
    if (!name || /\s/.test(name)) fail('invalidRefName', name);
    if (repo.tags.has(name)) fail('alreadyExists', name);
    serverTags(path);
    repo.tags.set(name, { target: resolveRef(repo, target).id, message: message || null });
    changed(repo);
  },
  async deleteTag(path, name) {
    await write();
    const repo = repoAt(path);
    serverTags(path);
    if (!repo.tags.delete(name.replace(/^refs\/tags\//, ''))) fail('refNotFound', name);
    changed(repo);
  },

  async continueOperation(path, message) {
    await write();
    return finishOperation(repoAt(path), message);
  },
  async abortOperation(path) {
    await write();
    const repo = repoAt(path);
    if (!repo.op) fail('noOperation');
    // Les fichiers apportés par l'opération disparaissent ; le reste de la copie est gardé.
    const brought = new Set([...repo.op!.paths, ...repo.op!.files.map((f) => f.path)]);
    repo.work = repo.work.filter((f) => !brought.has(f.path));
    repo.op = null;
    changed(repo);
  },
  async skipRebaseStep(path) {
    await write();
    const repo = repoAt(path);
    const op = repo.op;
    if (op?.kind !== 'rebase' || !op.rebase) fail('noOperation');
    repo.op = null;
    moveHead(repo, op!.rebase!.onto);
    changed(repo);
    return 'done';
  },
  async conflicts(path) {
    await read();
    return copy(unresolved(repoAt(path)));
  },
  async resolveConflict(path, file, content) {
    await write();
    const repo = repoAt(path);
    const op = repo.op ?? fail('noOperation');
    if (!op.files.some((f) => f.path === file)) fail('notConflicted', file);
    op.resolved.set(file, content);
    putWork(repo, resolvedWork(file, content));
    changed(repo);
  },
  async resolveWith(path, file, side) {
    await write();
    const repo = repoAt(path);
    const op = repo.op ?? fail('noOperation');
    const conflict = op.files.find((f) => f.path === file) ?? fail('notConflicted', file);
    const content = side === 'ours' ? conflict.ours : conflict.theirs;
    op.resolved.set(file, content);
    putWork(repo, resolvedWork(file, content));
    changed(repo);
  },
  async mergeTools() {
    await sleep(120);
    return [
      {
        id: 'winmerge',
        name: 'WinMerge',
        args: '-u -e -wl -wr -dl Local -dm Base -dr Remote -o "$MERGED" "$LOCAL" "$BASE" "$REMOTE"',
        path: 'C:\\Program Files\\WinMerge\\WinMergeU.exe',
      },
      {
        id: 'bc',
        name: 'Beyond Compare',
        args: '"$LOCAL" "$REMOTE" "$BASE" -mergeoutput="$MERGED"',
        path: null,
      },
      {
        id: 'araxis',
        name: 'Araxis Merge',
        args: '-wait -merge -3 -a1 "$BASE" "$LOCAL" "$REMOTE" "$MERGED"',
        path: null,
      },
      {
        id: 'kdiff3',
        name: 'KDiff3',
        args: '--auto --L1 Base --L2 Local --L3 Remote -o "$MERGED" "$BASE" "$LOCAL" "$REMOTE"',
        path: null,
      },
      {
        id: 'meld',
        name: 'Meld',
        args: '"$LOCAL" "$BASE" "$REMOTE" --output "$MERGED"',
        path: '/usr/bin/meld',
      },
      {
        id: 'vscode',
        name: 'Visual Studio Code',
        args: '--wait --merge "$REMOTE" "$LOCAL" "$BASE" "$MERGED"',
        path: null,
      },
    ];
  },
  async runMergeTool(path, file) {
    // Démo : l'« outil » garde les deux côtés, comme si l'utilisateur avait fusionné.
    await sleep(1500);
    if (!demoPrograms.mergeTool) fail('mergeToolNotSet');
    const repo = repoAt(path);
    const op = repo.op ?? fail('noOperation');
    const conflict = op.files.find((f) => f.path === file) ?? fail('notConflicted', file);
    const content = [
      ...new Set([...(conflict.ours ?? '').split('\n'), ...(conflict.theirs ?? '').split('\n')]),
    ].join('\n');
    return { changed: true, markers: false, content };
  },

  async stashes(path) {
    await read();
    return copy(
      repoAt(path).stashes.map((s, index) => ({
        index,
        id: s.commit.id,
        message: s.commit.summary,
        time: s.commit.author.time,
      })),
    );
  },
  async stashSave(path, message, includeUntracked, keep = false) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    const files = repo.work.filter((f) => includeUntracked || f.status !== 'untracked');
    if (!files.length) fail('nothingToStash');
    const head = requireHead(repo);
    const where = repo.head.branch ?? '(HEAD détachée)';
    const summary = message.trim()
      ? `On ${where}: ${message.trim()}`
      : `WIP on ${where}: ${head.slice(0, 7)} ${repo.commits.get(head)!.summary}`;
    const commit = newCommit(
      repo,
      summary,
      [head],
      files.map((f) => fileChangeOf(f, 'all')),
      undefined,
      {
        stash: true,
      },
    );
    repo.stashes.unshift({
      commit,
      files: copy(files).map((f) => ({
        ...f,
        hunks: f.hunks.map((h) => ({ ...h, staged: false })),
      })),
    });
    if (!keep) repo.work = repo.work.filter((f) => !files.includes(f));
    changed(repo);
    const untracked = files.filter((f) => f.status === 'untracked').length;
    return {
      id: commit.id,
      files: files.length - untracked,
      untracked,
      kept: keep,
      remaining: [],
      remainingCount: 0,
    };
  },
  async stashApply(path, index, pop) {
    await write();
    const repo = repoAt(path);
    const entry = repo.stashes[index] ?? fail('refNotFound', `stash@{${index}}`);
    for (const f of copy(entry.files)) putWork(repo, f);
    if (pop) repo.stashes.splice(index, 1);
    changed(repo);
    return 'merged';
  },
  async brokenRefs(path) {
    await read();
    return copy(demoBroken.get(path) ?? []);
  },
  async removeBrokenRefs(path, names) {
    await write();
    const broken = demoBroken.get(path) ?? [];
    const removed = broken.filter((b) => names.includes(b.name) && !b.current).map((b) => b.name);
    demoBroken.set(
      path,
      broken.filter((b) => !removed.includes(b.name)),
    );
    return removed;
  },
  async stashDrop(path, index) {
    await write();
    const repo = repoAt(path);
    if (!repo.stashes[index]) fail('refNotFound', `stash@{${index}}`);
    repo.stashes.splice(index, 1);
    changed(repo);
  },

  async addRemote(path, name, url) {
    await write();
    const repo = repoAt(path);
    if (!name || /\s/.test(name)) fail('invalidRefName', name);
    if (repo.remotes.some((r) => r.name === name)) fail('alreadyExists', name);
    repo.remotes.push({ name, url });
    changed(repo);
  },
  async verifyRemote(path, url, accountId) {
    await sleep(networkDelay());
    repoAt(path);
    const hosted = parseHosted(url.trim()) ?? fail('notFound', url);
    const ssh = !/^https?:/i.test(url.trim());
    // Démo : en HTTPS, un compte avec jeton pour l'hôte est nécessaire ; SSH passe par l'agent.
    const account = accountFor(hosted.host, accountId);
    if (!ssh && !account?.hasToken) fail('authFailed', hosted.host);
    // Branches du dépôt de démo qui a ce remote, sinon quelques-unes.
    const known = [...repos.values()].find((r) => r.remotes.some((x) => x.url === url.trim()));
    const branches = known ? [...known.branches.keys()].length : 3 + Math.floor(runtimeRng() * 8);
    return { branches, tags: known ? known.tags.size : 2, defaultBranch: 'main' };
  },
  async setPrimaryRemote(path, name) {
    await write();
    const repo = repoAt(path);
    if (name && !repo.remotes.some((r) => r.name === name)) fail('remoteNotFound', name);
    repo.primaryRemote = name ?? undefined;
    changed(repo);
  },
  async updateRemote(path, name, newName, url, pushUrl) {
    await write();
    const repo = repoAt(path);
    const remote = repo.remotes.find((r) => r.name === name) ?? fail('remoteNotFound', name);
    const next = newName.trim();
    if (next !== name) {
      if (!/^[\w.-]+$/.test(next)) fail('invalidRefName', next);
      if (repo.remotes.some((r) => r.name === next)) fail('remoteExists', next);
      // Branches de suivi et branches suivies changent de préfixe.
      for (const [ref, sha] of [...repo.remoteBranches]) {
        if (!ref.startsWith(`${name}/`)) continue;
        repo.remoteBranches.delete(ref);
        repo.remoteBranches.set(`${next}/${ref.slice(name.length + 1)}`, sha);
      }
      for (const [branch, upstream] of [...repo.upstreams]) {
        if (upstream.startsWith(`${name}/`)) {
          repo.upstreams.set(branch, `${next}/${upstream.slice(name.length + 1)}`);
        }
      }
      for (const item of repo.incoming) {
        if (item.ref.startsWith(`${name}/`))
          item.ref = `${next}/${item.ref.slice(name.length + 1)}`;
      }
      if (repo.primaryRemote === name) repo.primaryRemote = next;
      remote.name = next;
    }
    remote.url = url.trim();
    remote.pushUrl = pushUrl?.trim() || null;
    changed(repo);
  },
  async aiFiles(path) {
    await read();
    repoAt(path);
    return copy(demoAiFiles(normalize(path)));
  },
  async trackedFilesWith(path, suffix) {
    await read();
    repoAt(path);
    return DEMO_SVGS.filter((file) => file.toLowerCase().endsWith(suffix.toLowerCase()));
  },
  async readRepoFile(path, rel) {
    await read();
    repoAt(path);
    // Logos de la démo : ceux de l'application, servis par Vite.
    if (DEMO_SVGS.includes(rel)) return DEMO_SVG_LOGO;
    return demoReadRepoFile(normalize(path), rel);
  },
  async writeRepoFile(path, rel, content) {
    await write();
    const repo = repoAt(path);
    const state = demoWriteRepoFile(normalize(path), rel, content);
    // Le fichier apparaît dans les modifications (non suivi ou modifié), comme sur disque.
    const file = rel.replace(/\\/g, '/');
    if (state !== 'ignored' && !repo.work.some((f) => f.path === file)) {
      const status = state === 'untracked' ? 'untracked' : 'modified';
      repo.work.push(workFile(file, file, status, content.split('\n').length, 1, false));
    }
    changed(repo);
  },
  async deleteRepoFile(path, rel) {
    await write();
    const repo = repoAt(path);
    const file = rel.replace(/\\/g, '/');
    const before = demoDeleteRepoFile(normalize(path), rel);
    repo.work = repo.work.filter((f) => f.path !== file);
    if (before === 'tracked' || before === 'modified')
      repo.work.push(workFile(file, file, 'deleted', 0, 4, false));
    changed(repo);
  },
  async readIgnore(path, target) {
    await read();
    return ignoreFilesOf(repoAt(path))[target];
  },
  async writeIgnore(path, target, content) {
    await write();
    const repo = repoAt(path);
    ignoreFilesOf(repo)[target] = content;
    applyIgnore(repo, target);
  },
  async appendIgnore(path, target, rules) {
    await write();
    const repo = repoAt(path);
    const files = ignoreFilesOf(repo);
    const known = new Set(files[target].split('\n').map((l) => l.trim()));
    const fresh = rules.map((r) => r.trim()).filter((r) => r && !known.has(r) && known.add(r));
    if (!fresh.length) return 0;
    let text = files[target];
    if (text && !text.endsWith('\n')) text += '\n';
    if (text.trim() && !text.endsWith('\n\n')) text += '\n';
    files[target] = `${text}${fresh.join('\n')}\n`;
    applyIgnore(repo, target);
    return fresh.length;
  },
  async ignorePreview(path, rules) {
    await read();
    return previewIgnore(ignoreCandidates(repoAt(path)), rules);
  },
  async readAttributes(path, target) {
    await read();
    return attributeFilesOf(repoAt(path))[target];
  },
  async writeAttributes(path, target, content) {
    await write();
    const repo = repoAt(path);
    attributeFilesOf(repo)[target] = content;
    // Le fichier partagé apparaît dans les modifications ; le fichier local, non suivi, non.
    if (target === 'gitattributes' && !repo.work.some((f) => f.path === '.gitattributes')) {
      repo.work.push(workFile('gitattributes', '.gitattributes', 'modified', 1, 0, false));
    }
    changed(repo);
  },
  async attributesPreview(path, content, probe) {
    await read();
    const files = ignoreCandidates(repoAt(path))
      .filter((c) => c.tracked)
      .map((c) => c.path);
    return previewAttributes(files, content, probe);
  },
  async renormalize() {
    // Les fichiers du dépôt de démo sont déjà normalisés.
    await write();
    return 0;
  },
  async untrack(path, files) {
    await write();
    const repo = repoAt(path);
    for (const file of files) {
      const dir = file.endsWith('/') ? file : null;
      const targets = ignoreCandidates(repo)
        .filter((c) => c.tracked && (dir ? c.path.startsWith(dir) : c.path === file))
        .map((c) => c.path);
      for (const target of targets) {
        repo.work = repo.work.filter((f) => f.path !== target);
        repo.work.push(workFile(`untrack-${target}`, target, 'deleted', 0, 6, true));
      }
    }
    changed(repo);
  },
  async removeRemote(path, name) {
    await write();
    const repo = repoAt(path);
    if (!repo.remotes.some((r) => r.name === name)) fail('remoteNotFound', name);
    repo.remotes = repo.remotes.filter((r) => r.name !== name);
    if (repo.primaryRemote === name) repo.primaryRemote = undefined;
    for (const ref of [...repo.remoteBranches.keys()]) {
      if (ref.startsWith(`${name}/`)) repo.remoteBranches.delete(ref);
    }
    for (const [branch, upstream] of [...repo.upstreams]) {
      if (upstream.startsWith(`${name}/`)) repo.upstreams.delete(branch);
    }
    changed(repo);
  },
  async fetch(path, options, opId) {
    const repo = repoAt(path);
    if (options.remote) remoteNamed(repo, options.remote);
    else remoteNamed(repo);
    await transfer(opId, 'fetch', networkDelay());
    applyFetch(repo, options.remote);
    changed(repo);
  },
  async pull(path, options, opId) {
    const repo = repoAt(path);
    requireClean(repo);
    const branch = repo.head.branch ?? fail('detachedHead');
    remoteNamed(repo, options.remote);
    await transfer(opId, 'fetch', networkDelay());
    applyFetch(repo, options.fetchAll ? undefined : options.remote);
    const upstream = upstreamOf(repo, branch) ?? fail('noUpstream', branch);
    const target: Resolved = {
      kind: 'remote',
      name: upstream,
      id: repo.remoteBranches.get(upstream)!,
    };
    // `pull.ff=only` : avance rapide, ou erreur si les branches ont divergé.
    const head = headCommit(repo);
    if (options.ffOnly && head && head !== target.id) {
      if (ancestors(repo, [head]).has(target.id)) return 'up-to-date';
      if (!ancestors(repo, [target.id]).has(head)) fail('notFastForward', upstream);
    }
    if (options.rebase && !options.ffOnly) {
      const outcome = rebaseOnto(repo, target);
      return outcome === 'done' ? 'merged' : outcome;
    }
    return mergeInto(repo, target, false, undefined);
  },
  async push(path, options, opId) {
    const repo = repoAt(path);
    // Hook pre-push actif (dossier lié ou copié) : la démo le fait échouer, pour montrer
    // le « Push sans hooks ».
    const hooks = hooksOf(path);
    const active = hooks.hooksPath ? (folderAt(path, hooks.hooksPath)?.hooks ?? []) : hooks.gitDir;
    if (active.includes('pre-push') && !hooks.disabled.includes('pre-push') && !options.noVerify) {
      await sleep(500);
      throw {
        code: 'hookFailed',
        subject: 'pre-push',
        detail:
          'npm test\n\n  ✗ graph › calcule les voies (attendu 3, obtenu 2)\n\n1 test en échec',
      } satisfies AppError;
    }
    const branch = options.branch ?? repo.head.branch ?? fail('detachedHead');
    const tip = repo.branches.get(branch) ?? fail('branchNotFound', branch);
    const tracked = upstreamOf(repo, branch);
    const remote = remoteNamed(repo, options.remote ?? tracked?.split('/')[0]);
    const ref =
      tracked && tracked.startsWith(`${remote.name}/`) ? tracked : `${remote.name}/${branch}`;
    const current = repo.remoteBranches.get(ref);
    if (current && !ancestors(repo, [tip]).has(current) && !options.force) {
      fail('rejectedNonFastForward');
    }
    serverTags(path);
    await transfer(opId, 'push', networkDelay());
    repo.remoteBranches.set(ref, tip);
    if (options.tags) for (const tag of repo.tags.keys()) serverTags(path).add(tag);
    if (!repo.upstreams.has(branch)) repo.upstreams.set(branch, ref);
    changed(repo);
  },
  async deleteRemoteTag(path, remote, tag) {
    remoteNamed(repoAt(path), remote);
    const tags = serverTags(path);
    await sleep(networkDelay());
    return tags.delete(tag);
  },
  async deleteRemoteBranch(path, remote, branch) {
    const repo = repoAt(path);
    const ref = `${remote}/${branch}`;
    if (!repo.remoteBranches.has(ref)) fail('refNotFound', ref);
    await sleep(networkDelay());
    repo.remoteBranches.delete(ref);
    for (const [local, upstream] of [...repo.upstreams]) {
      if (upstream === ref) repo.upstreams.delete(local);
    }
    changed(repo);
  },
  async clone(options, opId) {
    const name =
      options.name?.trim() ||
      options.url
        .replace(/\.git$/, '')
        .split(/[/:]/)
        .filter(Boolean)
        .pop() ||
      fail('notFound', options.url);
    const path = normalize(`${normalize(options.parent)}/${name}`);
    if (repos.has(path)) fail('destinationExists', path);
    await transfer(opId, 'clone', networkDelay() + 800);
    const repo = buildSmall(path, options.url, 12 + (hashString(options.url) % 30));
    repos.set(path, repo);
    demoMarkCloned(path);
    return path;
  },

  async submodules(path) {
    await read();
    return copy(submodulesOf(repoAt(path)));
  },
  async submoduleUpdate(path, names, _accountId, _submoduleAccounts, opId) {
    const repo = repoAt(path);
    const list = submodulesOf(repo);
    await transfer(opId, 'fetch', networkDelay());
    for (const sub of list) {
      if (names && !names.includes(sub.name) && !names.includes(sub.path)) continue;
      sub.status = 'up-to-date';
      sub.workdirId = sub.indexId;
    }
    changed(repo);
  },
  async submoduleAdd(path, url, subPath, branch, _accountId, opId) {
    const repo = repoAt(path);
    const list = submodulesOf(repo);
    const rel = subPath.trim().replace(/^\/+|\/+$/g, '');
    if (!rel || !url.trim()) fail('nameRequired');
    if (list.some((s) => s.path === rel)) fail('destinationExists', rel);
    await transfer(opId, 'clone', networkDelay());
    const commit = fakeCommitId(url + rel);
    list.push({
      name: rel,
      path: rel,
      url: url.trim(),
      branch: branch?.trim() || null,
      headId: null,
      indexId: commit,
      workdirId: commit,
      status: 'up-to-date',
    });
    list.sort((a, b) => a.path.localeCompare(b.path));
    changed(repo);
  },
  async submoduleRemove(path, name) {
    await write();
    const repo = repoAt(path);
    const list = submodulesOf(repo);
    const index = list.findIndex((s) => s.name === name || s.path === name);
    if (index < 0) fail('notFound', name);
    list.splice(index, 1);
    changed(repo);
  },
  async submoduleSync(path) {
    await write();
    repoAt(path);
  },
  onProgress(listener) {
    progressListeners.add(listener);
    return () => void progressListeners.delete(listener);
  },
  async aiStatus() {
    await sleep(80);
    return {
      anthropicKey: demoAiKeys.has('anthropic'),
      openaiKey: demoAiKeys.has('openai'),
      geminiKey: demoAiKeys.has('gemini'),
      compatibleKey: demoAiKeys.has('compatible'),
    };
  },
  async setAiKey(provider, key) {
    await write();
    if (key?.trim()) demoAiKeys.add(provider);
    else demoAiKeys.delete(provider);
  },
  async aiCheck(provider, key) {
    await sleep(500);
    const typed = key?.trim();
    if (!typed && !demoAiKeys.has(provider)) fail('aiKeyMissing', AI_LABELS[provider]);
    // Démo : une clé saisie trop courte est refusée, comme le ferait le service.
    if (typed && typed.length < 8) fail('aiKeyRejected', AI_LABELS[provider]);
  },
  async aiLocalModels(endpoint, provider, key) {
    await sleep(300);
    return provider === 'compatible'
      ? demoCompatibleModels(endpoint, key)
      : demoLocalModels(endpoint);
  },
  async copilotStatus() {
    await sleep(150);
    return {
      installed: true,
      version: '1.0.103',
      auth: demoCopilotLogged
        ? { source: 'login' as const, login: 'MrBiggleux', detail: 'https://github.com' }
        : null,
    };
  },
  async copilotLogin(onCode) {
    demoLoginCancelled = false;
    await sleep(600);
    onCode({ code: 'D3M0-2026', url: 'https://github.com/login/device' });
    // Saisie du code « sur GitHub » : quelques secondes, ou jusqu'à l'annulation.
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      if (demoLoginCancelled) fail('commandFailed', 'copilot login');
    }
    demoCopilotLogged = true;
  },
  async copilotLoginCancel() {
    demoLoginCancelled = true;
  },
  async aiCommitMessage(request, opId) {
    const repo = repoAt(request.path);
    requireAi(request);
    const staged = repo.work.filter((f) => f.hunks.some((h) => h.staged)).map((f) => f.path);
    if (!staged.length) fail('nothingToCommit');
    return {
      ...(await demoStream(opId, demoCommitMessage(staged, request.convention))),
      truncated: [],
    };
  },
  async aiExplainCommit(request, opId) {
    requireAi(request);
    const repo = repoAt(request.path);
    const c = repo.commits.get(resolveRef(repo, request.commit ?? 'HEAD').id)!;
    const [subject] = c.message.split('\n');
    const files = c.files.map(
      (f) =>
        `- \`${f.path}\` : ${f.status === 'added' ? 'ajouté' : f.status === 'deleted' ? 'supprimé' : `+${f.additions} −${f.deletions}`}`,
    );
    const text = `Ce commit apporte « ${subject.replace(/^\w+(\([^)]*\))?!?:\s*/, '')} » (explication de démonstration : la vraie est rédigée par Claude d'après le diff).\n\n${files.join('\n')}\n\n**À vérifier** : rien de particulier dans ce commit de démonstration.`;
    return { ...(await demoStream(opId, text, 25)), truncated: [] };
  },
  async aiExplainBranch(request, opId) {
    requireAi(request);
    const branch = request.branch ?? 'HEAD';
    const base = request.base ? ` par rapport à \`${request.base}\`` : '';
    const text = `La branche \`${branch}\` regroupe des changements${base} autour d'un même sujet (explication de démonstration : la vraie est rédigée par le modèle choisi d'après les commits et le diff).\n\n### Principaux changements\n\n- Interface : nouveaux composants et styles.\n- Moteur : ajustements des calculs.\n\n### État\n\n- Quelques commits d'avance sur la base, dernière activité récente.\n\n**À vérifier avant la fusion** : les tests des parties modifiées.`;
    return { ...(await demoStream(opId, text, 20)), truncated: [] };
  },
  async aiReview(request, opId) {
    requireAi(request);
    const repo = repoAt(request.path);
    const staged = repo.work.filter((f) => f.hunks.some((h) => h.staged)).map((f) => f.path);
    if (!staged.length) fail('nothingToCommit');
    const text = [
      `- **À vérifier** — \`${staged[0]}:12\` : la valeur de retour n'est pas contrôlée ; une erreur passerait inaperçue.`,
      staged[1] &&
        `- **Suggestion** — \`${staged[1]}\` : vérifiez que ce fichier doit bien faire partie de ce commit.`,
      '',
      "_Revue de démonstration : la vraie est rédigée par Claude d'après le diff indexé._",
    ]
      .filter((l): l is string => typeof l === 'string')
      .join('\n');
    return { ...(await demoStream(opId, text, 25)), truncated: [] };
  },
  async aiReviewPr(request, opId) {
    requireAi(request);
    if (!request.files.length) fail('nothingToCommit');
    return { ...(await demoStream(opId, demoAiPrReview(request.files), 12)), truncated: [] };
  },
  async aiResolveConflicts(request, opId) {
    requireAi(request);
    // Démo : les deux côtés gardés (le nôtre d'abord), sans doublon de lignes.
    const text = request.conflicts
      .map((c) => {
        const lines = [...new Set([...c.ours.split('\n'), ...c.theirs.split('\n')])].join('\n');
        return `<conflict n="${c.index + 1}">\n<why>Les deux côtés ajoutent des lignes compatibles : elles sont toutes gardées (proposition de démonstration).</why>\n<result>\n${lines}\n</result>\n</conflict>`;
      })
      .join('\n');
    return { ...(await demoStream(opId, text, 15)), omitted: 0 };
  },
  async aiAssistantFile(request, opId) {
    requireAi(request);
    return demoStream(opId, demoAssistantFile(request.kind, request.path, request.instruction), 12);
  },
  async repoSnapshots(paths) {
    await read();
    return paths.map((path): RepoSnapshot => {
      const repo = repos.get(normalize(path));
      if (!repo)
        return { path, exists: false, remotes: [], branch: null, settings: null, inherit: true };
      const remotes = repo.remotes
        .map(({ name, url }) => ({ name, url }))
        .sort((a, b) => Number(a.name !== 'origin') - Number(b.name !== 'origin'));
      return {
        path,
        exists: true,
        remotes,
        branch: repo.head.branch,
        settings: copy(settingsOf(path)),
        inherit: !notInheriting.has(normalize(path)),
      };
    });
  },
  async homeDir() {
    return '/home/demo';
  },
  async jiraSetToken(siteId, token) {
    await write();
    if (token?.trim()) demoJiraTokens.add(siteId);
    else demoJiraTokens.delete(siteId);
  },
  async jiraHasToken(siteId) {
    await read();
    return demoJiraTokens.has(siteId);
  },
  async jiraTest(site) {
    await sleep(networkDelay());
    if (site.auth !== 'none' && !demoJiraTokens.has(site.id)) fail('missingToken', site.name);
    return {
      serverTitle: site.name || 'Jira',
      version: site.deployment === 'cloud' ? '1001.0.0' : '9.12.2',
      deploymentType: site.deployment === 'cloud' ? 'Cloud' : 'Server',
      user: site.auth === 'none' ? null : 'Mr Biggleux',
    };
  },
  async jiraMyIssues(site) {
    if (site.auth === 'none') return [];
    // Démo : quelques tickets en cours des projets du site (GSN par défaut), assignés.
    const issues = await this.jiraIssues(
      site,
      [12, 18, 31, 44, 57, 63, 72].map((n) => `GSN-${n}`),
    );
    // Comme la requête JQL : en cours seulement, du plus récemment modifié au plus ancien.
    return issues
      .filter((issue) => issue.status?.category !== 'done')
      .map((issue) => ({ ...issue, assignee: { name: 'Mr Biggleux', avatarUrl: null } }))
      .sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
  },
  async jiraIssues(site, keys) {
    await sleep(networkDelay());
    if (site.auth !== 'none' && !demoJiraTokens.has(site.id)) fail('missingToken', site.name);
    return keys.flatMap((raw) => {
      const key = raw.trim().toUpperCase();
      // Entier positif : sert d'indice dans les listes ci-dessous.
      const n = hashString(key) >>> 0;
      // Quelques clés introuvables (supprimées, ou d'un projet invisible pour ce compte).
      if (n % 11 === 0) return [];
      const status = DEMO_JIRA_STATUSES[n % DEMO_JIRA_STATUSES.length];
      const named = (name: string) => ({ name, iconUrl: null });
      const assignee = [null, 'Léa Martin', 'Karim Benali', 'Mr Biggleux'][(n >>> 5) % 4];
      // Même forme que le ticket du kit (`bestiaire_connectors::jira::JiraIssue`).
      const issue: JiraIssue = {
        key,
        siteId: site.id,
        siteName: site.name || site.baseUrl,
        url: `${site.baseUrl.replace(/\/$/, '')}/browse/${key}`,
        summary: DEMO_JIRA_SUMMARIES[n % DEMO_JIRA_SUMMARIES.length],
        status,
        issueType: named(['Bug', 'Story', 'Tâche'][n % 3]),
        priority: named(['High', 'Medium', 'Low'][(n >>> 3) % 3]),
        assignee: assignee ? { name: assignee, avatarUrl: null } : null,
        reporter: null,
        project: key.split('-')[0],
        created: null,
        updated: new Date(Date.now() - (n % 20) * 86_400_000).toISOString(),
        dueDate: null,
        resolution: null,
        labels: [],
        description: null,
      };
      return [issue];
    });
  },
  async compare(path, from, to, mode) {
    await read();
    const repo = repoAt(path);
    const fromId = revCommit(repo, from);
    const toId = revCommit(repo, to);
    const { files, ahead, behind } = demoCompare(repo, fromId, toId, mode === 'direct');
    // Point de divergence : le plus récent ancêtre commun.
    const inFrom = ancestors(repo, [fromId]);
    const base =
      mode === 'merge-base'
        ? ([...ancestors(repo, [toId])]
            .filter((id) => inFrom.has(id))
            .sort((a, b) => repo.commits.get(b)!.seq - repo.commits.get(a)!.seq)[0] ?? null)
        : null;
    const list = [...files.values()]
      .map((f) => f.change)
      .sort((a, b) => a.path.localeCompare(b.path));
    const rev = (asked: string, id: string) => ({
      rev: asked,
      id,
      summary: repo.commits.get(id)!.summary,
    });
    return copy({
      from: rev(from, fromId),
      to: rev(to, toId),
      base,
      files: list,
      additions: list.reduce((n, f) => n + f.additions, 0),
      deletions: list.reduce((n, f) => n + f.deletions, 0),
      ahead,
      behind,
    });
  },
  async comparePatch(path, from, to, mode, files) {
    await read();
    const repo = repoAt(path);
    const compared = demoCompare(
      repo,
      revCommit(repo, from),
      revCommit(repo, to),
      mode === 'direct',
    ).files;
    return files
      .map((file) => {
        const f = compared.get(file)?.change;
        if (!f) return '';
        const lines = makeHunks(file, file, f.status, f.additions, f.deletions)
          .map((h) =>
            [
              h.header,
              ...h.lines.map(
                (l) => `${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '}${l.text}`,
              ),
            ].join('\n'),
          )
          .join('\n');
        return `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${lines}\n`;
      })
      .join('');
  },
  async saveComparePatch(path, from, to, mode, files, fileName) {
    const patch = await this.comparePatch(path, from, to, mode, files);
    // Démo : téléchargement du navigateur à la place du dialogue d'enregistrement.
    const url = URL.createObjectURL(new Blob([patch], { type: 'text/x-diff' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return fileName;
  },
  async checkoutFiles(path, rev, files) {
    await write();
    const repo = repoAt(path);
    const target = revCommit(repo, rev);
    const head = requireHead(repo);
    // Démo : chaque fichier devient une modification indexée, comme après
    // `git checkout <rev> -- fichiers` (supprimé s'il n'existe pas dans `rev`).
    const compared = demoCompare(repo, head, target, true).files;
    for (const file of files) {
      const f = compared.get(file)?.change;
      if (!f) continue;
      repo.work = repo.work.filter((w) => w.path !== file);
      repo.work.push(workFile(`${target}:${file}`, file, f.status, f.additions, f.deletions, true));
    }
    changed(repo);
  },
  async saveSettingsFile(content, fileName) {
    // Démo : téléchargement du navigateur à la place du dialogue d'enregistrement.
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return fileName;
  },
  openSettingsFile() {
    // Démo : sélecteur de fichier du navigateur.
    return new Promise((resolve, reject) => {
      const input = Object.assign(document.createElement('input'), {
        type: 'file',
        accept: '.json,application/json',
      });
      input.addEventListener('cancel', () => resolve(null));
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        file.text().then((content) => resolve({ path: file.name, content }), reject);
      });
      input.click();
    });
  },
  async registryLoad() {
    await sleep(40);
    return demoRegistry && structuredClone(demoRegistry);
  },
  async registrySave(registry) {
    await sleep(40);
    demoRegistry = structuredClone(registry);
  },
  async registryRelink() {
    return [];
  },
  async mcpInfo() {
    await sleep(60);
    return {
      enabled: demoMcp,
      writeTools: demoMcpWrite,
      command: '/opt/Gitsune/gitsune',
      args: ['--mcp'],
      tools: [
        'list_branches',
        'list_labels',
        'list_repositories',
        'recent_commits',
        'repository_status',
      ],
      writeToolNames: [
        'checkout',
        'commit',
        'create_branch',
        'fetch',
        'open_repository',
        'pull',
        'push',
        'stash',
      ],
    };
  },
  async setMcpSettings(enabled, writeTools) {
    await write();
    demoMcp = enabled;
    demoMcpWrite = writeTools;
  },
  onMcpRequest(listener) {
    mcpListeners.add(listener);
    return () => void mcpListeners.delete(listener);
  },
  async mcpReply(id, ok, message) {
    console.info(`[démo] MCP ${id} : ${ok ? 'fait' : 'non fait'} — ${message}`);
  },
  async personalSkills() {
    await read();
    const own: PersonalSkill[] = [...demoSkills].map(([key, text]) => {
      const [target, name] = key.split('/') as [SkillTarget, string];
      return {
        name,
        target,
        path: `${HOME_DIRS[target]}/${name}/SKILL.md`,
        description: /^description:\s*(.*)$/m.exec(text)?.[1] ?? null,
        source: null,
        extraFiles: 0,
      };
    });
    const shared: PersonalSkill[] = demoGlobalSkills().flatMap((g) =>
      g.targets.map((target) => ({
        name: g.name,
        target,
        path: `${HOME_DIRS[target]}/${g.name}/SKILL.md`,
        description: null,
        source: g.source,
        extraFiles: 0,
      })),
    );
    return [...own, ...shared].sort(
      (a, b) => a.name.localeCompare(b.name) || a.target.localeCompare(b.target),
    );
  },
  async readPersonalSkill(target, name) {
    await read();
    const text = demoSkills.get(skillKey(target, name));
    if (text !== undefined) return text;
    if (demoGlobalSkills().some((g) => g.name === name && g.targets.includes(target)))
      return `---\nname: ${name}\ndescription: Skill partagée par l'équipe.\n---\n\nContenu fourni par la source.\n`;
    return fail('notFound', name);
  },
  async writePersonalSkill(target, name, content) {
    await write();
    if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/.test(name)) fail('invalidSkillName', name);
    const shared = demoGlobalSkills().find((g) => g.name === name && g.targets.includes(target));
    if (shared) fail('sourceSkill', shared.source);
    demoSkills.set(skillKey(target, name), content);
  },
  async deletePersonalSkill(target, name) {
    await write();
    const shared = demoGlobalSkills().find((g) => g.name === name && g.targets.includes(target));
    if (shared) fail('sourceSkill', shared.source);
    if (!demoSkills.delete(skillKey(target, name))) fail('notFound', name);
  },
  async aiHookScript(request, opId) {
    requireAi(request);
    return demoStream(opId, demoHookScript(request.hook, request.instruction), 12);
  },
  async aiCancel(opId) {
    aiCancelled.add(opId);
  },
  onAiChunk(listener) {
    aiListeners.add(listener);
    return () => void aiListeners.delete(listener);
  },
  onRepoChanged(listener) {
    changeListeners.add(listener);
    return () => void changeListeners.delete(listener);
  },

  async flowConfig(path) {
    await read();
    return copy(repoAt(path).flow);
  },
  async flowInit(path, config) {
    await write();
    const repo = repoAt(path);
    const master = repo.branches.get(config.master) ?? fail('branchNotFound', config.master);
    if (!repo.branches.has(config.develop)) repo.branches.set(config.develop, master);
    repo.flow = { ...copy(config), enabled: true };
    changed(repo);
    return copy(repo.flow);
  },
  async flowDisable(path) {
    await write();
    const repo = repoAt(path);
    repo.flow = { ...structuredClone(DEFAULT_FLOW), master: repo.flow.master };
    changed(repo);
  },
  async flowStart(path, kind, name) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    if (!repo.flow.enabled) fail('flowNotEnabled');
    const branch = `${repo.flow.prefixes[kind]}${name}`;
    checkBranchName(branch);
    if (repo.branches.has(branch)) fail('branchExists', branch);
    const base = flowBase(repo.flow, kind);
    repo.branches.set(branch, repo.branches.get(base) ?? fail('branchNotFound', base));
    repo.head = { branch, commit: null };
    changed(repo);
    return branch;
  },
  async flowFinish(path, kind, name, options) {
    await write();
    const repo = repoAt(path);
    requireClean(repo);
    const flow = repo.flow;
    if (!flow.enabled) fail('flowNotEnabled');
    const branch = `${flow.prefixes[kind]}${name}`;
    const tip = repo.branches.get(branch) ?? fail('branchNotFound', branch);
    const source: Resolved = { kind: 'local', name: branch, id: tip };
    const targets =
      kind === 'release' || kind === 'hotfix' ? [flow.master, flow.develop] : [flow.develop];
    for (const target of targets) {
      repo.head = { branch: target, commit: null };
      const outcome = mergeInto(
        repo,
        source,
        true,
        `Merge branch '${branch}'${target === flow.master ? '' : ` into ${target}`}`,
      );
      if (outcome === 'conflicts') return outcome;
      if (target === flow.master && options.tagMessage) {
        repo.tags.set(`${flow.versionTag}${name}`, {
          target: requireHead(repo),
          message: options.tagMessage,
        });
      }
    }
    repo.head = { branch: flow.develop, commit: null };
    if (!options.keepBranch) {
      repo.branches.delete(branch);
      repo.upstreams.delete(branch);
    }
    changed(repo);
    return 'merged';
  },
  async lfsInfo(path) {
    await read();
    const repo = repoAt(path);
    return {
      available: true,
      version: 'git-lfs/3.6.1',
      enabled: repo.lfs.length > 0,
      patterns: [...repo.lfs],
    };
  },
  async externalGitInfo() {
    return { available: true, path: '/usr/bin/git', version: '2.47.1' };
  },
  async lfsStatus(path) {
    await read();
    const repo = repoAt(path);
    const tracked = ignoreCandidates(repo)
      .filter((c) => c.tracked)
      .map((c) => c.path)
      .sort();
    const patterns = repo.lfs.map((pattern) => {
      const re = globRegex(pattern);
      // Le dépôt de démo n'a pas de gros fichiers : quelques-uns sont simulés par motif.
      const real = re ? tracked.filter((f) => re.test(f)).length : 0;
      return { pattern, files: real || 2 + (pattern.length % 6) };
    });
    const count = patterns.reduce((n, p) => n + p.files, 0);
    const state = demoLfs(repo);
    return {
      available: true,
      version: '3.6.1',
      installed: state.installed,
      patterns,
      files: count,
      size: count * 13_400_000,
      missing: state.pulled || !count ? 0 : 3,
      missingSamples:
        state.pulled || !count
          ? []
          : ['docs/captures/demo.mp4', 'design/maquette.psd', 'design/icones.psd'],
      unconverted: state.converted || !count ? 0 : 1,
      unconvertedSamples: state.converted || !count ? [] : ['design/ancien-logo.psd'],
      cacheSize: state.pruned ? 141_000_000 : 412_600_000,
      cacheObjects: state.pruned ? 11 : 37,
    };
  },
  async lfsInstall(path) {
    await write();
    demoLfs(repoAt(path)).installed = true;
  },
  async lfsPrune(path) {
    await sleep(networkDelay());
    const state = demoLfs(repoAt(path));
    if (state.pruned) return 0;
    state.pruned = true;
    return 412_600_000 - 141_000_000;
  },
  async lfsConvert(path) {
    await write();
    const repo = repoAt(path);
    const state = demoLfs(repo);
    if (state.converted) return 0;
    state.converted = true;
    putWork(repo, workFile('lfs-convert', 'design/ancien-logo.psd', 'modified', 0, 0, true));
    changed(repo);
    return 1;
  },
  async lfsTrack(path, pattern) {
    await write();
    const repo = repoAt(path);
    if (!pattern.trim()) fail('invalidPattern');
    if (!repo.lfs.includes(pattern)) {
      repo.lfs.push(pattern);
      putWork(repo, workFile(`lfs${repo.lfs.join()}`, '.gitattributes', 'modified', 1, 0, false));
    }
    changed(repo);
    return demoBackend.lfsInfo(path);
  },
  async lfsUntrack(path, pattern) {
    await write();
    const repo = repoAt(path);
    repo.lfs = repo.lfs.filter((p) => p !== pattern);
    putWork(repo, workFile(`lfs${repo.lfs.join()}`, '.gitattributes', 'modified', 0, 1, false));
    changed(repo);
    return demoBackend.lfsInfo(path);
  },
  async lfsPull(path, _accountId) {
    const repo = repoAt(path);
    if (!repo.lfs.length) fail('lfsUnavailable');
    await sleep(networkDelay());
    demoLfs(repo).pulled = true;
  },

  async accounts() {
    await read();
    return copy(accounts);
  },
  async saveAccount(input) {
    await write();
    if (input.auth === 'entra' && input.host.trim() !== 'dev.azure.com')
      fail('authModeUnsupported', 'Microsoft Entra ID');
    if (input.auth === 'windows' && input.host.trim() === 'dev.azure.com')
      fail('authModeUnsupported', 'Windows');
    const existing = input.id ? accounts.find((a) => a.id === input.id) : undefined;
    if (input.id && !existing) fail('accountNotFound', input.id);
    if (!input.label.trim()) fail('accountLabelRequired');
    const account: Account = {
      id: existing?.id ?? `acc-${hexId(runtimeRng, 8)}`,
      provider: input.provider,
      label: input.label.trim(),
      host: input.host.trim() || 'github.com',
      username: input.username.trim(),
      email: input.email,
      organization: input.organization,
      auth: input.auth ?? 'token',
      repoFilter: input.repoFilter?.trim() || null,
      sshKeyPath: input.sshKeyPath,
      avatarUrl: existing?.avatarUrl ?? null,
      hasToken: demoHasToken(input, existing),
      hasSshPassphrase:
        input.sshPassphrase === undefined
          ? (existing?.hasSshPassphrase ?? false)
          : input.sshPassphrase !== '',
      isDefault: existing?.isDefault ?? false,
    };
    accounts = existing
      ? accounts.map((a) => (a.id === account.id ? account : a))
      : [...accounts, account];
    return copy(account);
  },
  async setAccountRepoFilter(id, filter) {
    await write();
    const account = accounts.find((a) => a.id === id) ?? fail('accountNotFound', id);
    const next = { ...account, repoFilter: filter.trim() || null };
    accounts = accounts.map((a) => (a.id === id ? next : a));
    return copy(next);
  },
  async deleteAccount(id) {
    await write();
    accounts = accounts.filter((a) => a.id !== id);
  },
  async setDefaultAccount(id, isDefault) {
    await write();
    const host = (accounts.find((a) => a.id === id) ?? fail('accountNotFound', id)).host;
    accounts = accounts.map((a) =>
      a.host === host ? { ...a, isDefault: isDefault && a.id === id } : a,
    );
  },
  async checkAccount(id) {
    const account = accounts.find((a) => a.id === id) ?? fail('accountNotFound', id);
    return this.checkAccountInput({ ...account, token: undefined });
  },
  async checkAccountInput(input) {
    await sleep(600);
    const existing = input.id ? accounts.find((a) => a.id === input.id) : undefined;
    const token = input.token?.trim();
    const failed = (error: AppError) => ({
      ok: false,
      username: null,
      name: null,
      avatarUrl: null,
      email: null,
      error,
      missingScopes: [],
    });
    if (input.auth === 'windows') {
      // Démo : comme hors de Windows, le compte de la session n'est pas disponible.
      return failed({ code: 'windowsAuthUnsupported' });
    }
    const signedIn =
      (!!input.entraFlow && demoEntraFlows.get(input.entraFlow) === 'done') ||
      (!!input.deviceFlow && demoEntraFlows.get(input.deviceFlow) === 'done');
    if (!token && !existing?.hasToken && !signedIn) {
      return failed({ code: 'missingToken', subject: input.label || input.username });
    }
    // Démo : un jeton saisi trop court est refusé, comme le ferait l'hébergeur.
    if (token && token.length < 8) return failed({ code: 'authFailed', subject: input.host });
    if (input.provider === 'azure' && !input.organization?.trim()) {
      return failed({ code: 'azureOrganizationRequired' });
    }
    const username = existing?.username ?? (input.username.trim() || 'MrBiggleux');
    return {
      ok: true,
      username,
      name: existing?.label ?? 'MrBiggleux',
      avatarUrl: null,
      email: existing?.email ?? ME.email,
      error: null,
      // Démo : le compte « Travail » a un jeton sans la portée des clés SSH.
      missingScopes: existing?.id === DEMO_NO_KEY_SCOPE ? ['write:public_key'] : [],
    };
  },
  async remoteRepos(accountId, all) {
    await sleep(400 + Math.floor(runtimeRng() * 500));
    const account = accounts.find((a) => a.id === accountId) ?? fail('accountNotFound', accountId);
    if (!account.hasToken) fail('missingToken', account.label);
    // Filtre du compte appliqué par le moteur (comme src-tauri/src/repo_filter.rs).
    const pattern = parseRepoPattern(all ? '' : (account.repoFilter ?? ''));
    return copy(remoteReposFor(account).filter((r) => matchesRepo(pattern, r.name)));
  },
  async findClone(paths, target) {
    await sleep(150);
    const same = (h: HostedRepo | null) =>
      !!h &&
      h.provider === target.provider &&
      h.host.toLowerCase() === target.host.toLowerCase() &&
      h.owner.toLowerCase() === target.owner.toLowerCase() &&
      h.name.toLowerCase() === target.name.toLowerCase();
    return (
      paths.find((p) => {
        const repo = repos.get(normalize(p));
        return !!repo?.remotes.some((r) => same(parseHosted(r.url)));
      }) ?? null
    );
  },
  async orgOwners(accountId) {
    await sleep(300);
    const account = accounts.find((a) => a.id === accountId) ?? fail('accountNotFound', accountId);
    if (!account.hasToken) fail('missingToken', account.label);
    if (account.provider === 'github') return demoOrgOwners(account.username);
    if (account.provider === 'gitlab' || account.provider === 'azure')
      return demoGroupOwners(account.provider);
    return fail('unsupportedProvider', account.provider);
  },
  async orgRepos(accountId, owner) {
    // 13 pages de 100 dépôts : un peu plus long qu'une requête.
    await sleep(700 + Math.floor(runtimeRng() * 500));
    const account = accounts.find((a) => a.id === accountId) ?? fail('accountNotFound', accountId);
    const host = demoOrgHost(account);
    return (
      demoOrgRepos(owner, host?.viewer) ?? {
        owner,
        viewer: account.username,
        repos: [],
        truncated: false,
      }
    );
  },
  async orgPullRequests(accountId, owner, repos) {
    await sleep(400 + Math.min(1200, repos.length * 15));
    const account = accounts.find((a) => a.id === accountId) ?? fail('accountNotFound', accountId);
    return demoOrgPullRequests(owner, repos, demoOrgHost(account));
  },
  async checkUpdate(prerelease) {
    await sleep(700);
    // Démo : une version plus récente est toujours publiée (préversion en plus si demandé).
    const version = prerelease ? '0.6.0-beta.1' : '0.5.0';
    return {
      current: __APP_VERSION__,
      version,
      date: '2026-11-03',
      notes: DEMO_UPDATE_NOTES,
      prerelease,
      file: { name: `Gitsune_${version}_x64-setup.exe`, size: 43_120_512 },
      signed: true,
      installs: true,
      pageUrl: 'https://github.com/MrBiggleux/gitsune/releases',
    };
  },
  async downloadUpdate(_version, opId) {
    const total = 43_120_512;
    for (let i = 1; i <= 20; i++) {
      await sleep(120);
      const current = Math.round((total * i) / 20);
      progressListeners.forEach((l) =>
        l({ opId, phase: 'downloading', current, total, bytes: current }),
      );
    }
  },
  async installUpdate() {
    // Démo : rien n'est installé ; une vraie installation fermerait Gitsune.
    await sleep(400);
    return 'opened';
  },
  async entraStart(organization) {
    await sleep(500);
    if (!organization.trim()) fail('azureOrganizationRequired');
    const flowId = `flow-${hexId(runtimeRng, 8)}`;
    demoEntraFlows.set(flowId, 'pending');
    return {
      flowId,
      userCode: 'GTS4K7QXM',
      verificationUri: 'https://microsoft.com/devicelogin',
      expiresIn: 900,
    };
  },
  async entraWait(flowId, organization) {
    // Démo : la saisie du code dans le navigateur prend quelques secondes.
    for (let i = 0; i < 16; i++) {
      await sleep(250);
      if (!demoEntraFlows.has(flowId)) fail('signInExpired', 'Microsoft');
    }
    demoEntraFlows.set(flowId, 'done');
    return {
      ok: true,
      username: `s.fournier@${organization.trim() || 'contoso'}.example`,
      name: 'Sylvain Fournier',
      avatarUrl: null,
      email: `s.fournier@${organization.trim() || 'contoso'}.example`,
      error: null,
      missingScopes: [],
    };
  },
  async entraCancel(flowId) {
    demoEntraFlows.delete(flowId);
  },
  async githubDeviceAvailable() {
    return true;
  },
  async githubDeviceStart(host) {
    await sleep(500);
    if (host.trim() && host.trim() !== 'github.com') fail('authModeUnsupported', 'device');
    const flowId = `github-${hexId(runtimeRng, 8)}`;
    demoEntraFlows.set(flowId, 'pending');
    return {
      flowId,
      userCode: 'WDJB-MJHT',
      verificationUri: 'https://github.com/login/device',
      expiresIn: 900,
    };
  },
  async githubDeviceWait(flowId) {
    // Démo : la saisie du code sur github.com prend quelques secondes.
    for (let i = 0; i < 16; i++) {
      await sleep(250);
      if (!demoEntraFlows.has(flowId)) fail('superseded');
    }
    demoEntraFlows.set(flowId, 'done');
    return {
      ok: true,
      username: 'MrBiggleux',
      name: 'Sylvain Fournier',
      avatarUrl: null,
      email: null,
      error: null,
      missingScopes: [],
    };
  },
  async githubDeviceCancel(flowId) {
    demoEntraFlows.delete(flowId);
  },
  async pullRequests(path, accountId, filter = 'open') {
    await sleep(300 + Math.floor(runtimeRng() * 400));
    const repo = repoAt(path);
    const remote = mainHostedRemote(repo);
    const hosted = remote ? parseHosted(remote.url) : null;
    const none = (error: AppError | null) => ({
      supported: false,
      hosted,
      accountId: null,
      items: [],
      error,
    });
    if (!hosted) return none(null);
    if (
      hosted.provider !== 'github' &&
      hosted.provider !== 'azure' &&
      hosted.provider !== 'gitlab'
    ) {
      return none(null);
    }
    const account = accountFor(hosted.host, accountId);
    // Sans compte pour cet hôte : l'interface propose d'en ajouter un.
    if (!account) return none(null);
    const open = ['/gitsune', '/notylus-web', '/kitsune-themes'].some((name) =>
      repo.path.endsWith(name),
    )
      ? pullRequestsFor(hosted)
      : [];
    const closed = closedFrom(open);
    // Revues envoyées pendant la session : décision et relecteurs à jour.
    const items = (
      filter === 'open' ? open : filter === 'closed' ? closed : [...open, ...closed]
    ).map((pr) => ({ ...pr, ...demoReviewOf(repo.path, pr.number) }));
    return copy({ supported: true, hosted, accountId: account.id, items, error: null });
  },
  async prDetail(path, number, accountId) {
    await sleep(350 + Math.floor(runtimeRng() * 300));
    return copy(demoPr(path, number, accountId).detail);
  },
  async prSubmitReview(path, number, review, accountId) {
    await write();
    const { detail, viewer } = demoPr(path, number, accountId);
    const refused = submitDemoReview(detail, review, viewer);
    if (refused) fail(refused);
  },
  async prReply(path, _number, threadId, body, accountId) {
    await write();
    if (!body.trim()) fail('emptyComment');
    const found = demoThread(threadId) ?? fail('providerNotFound', 'github.com');
    const { viewer } = demoPr(path, found.detail.number, accountId);
    return copy(replyDemo(threadId, body, viewer)!);
  },
  async prFilePatch(_path, base, head, file) {
    await read();
    const patch = demoFilePatch(base, head, file);
    return patch === undefined ? fail('missingCommits') : patch;
  },
  async prSetFileViewed(_path, prId, file, viewed) {
    await write();
    if (!setDemoViewed(prId, file, viewed)) fail('providerNotFound', 'github.com');
  },
  async prResolveThread(_path, _number, threadId, resolved) {
    await write();
    return resolveDemo(threadId, resolved) ?? fail('providerNotFound', 'github.com');
  },
  async prComment(path, number, body, accountId) {
    await write();
    if (!body.trim()) fail('emptyComment');
    const { detail, viewer } = demoPr(path, number, accountId);
    return copy(commentDemo(detail, body, viewer));
  },
  async agentTasks(path, accountId) {
    await sleep(250 + Math.floor(runtimeRng() * 300));
    const repo = repoAt(path);
    const remote = mainHostedRemote(repo);
    const hosted = remote ? parseHosted(remote.url) : null;
    const account =
      hosted?.provider === 'github' ? accountFor(hosted.host, accountId ?? undefined) : null;
    if (!hosted || !account)
      return { supported: false, hosted, accountId: null, items: [], error: null };
    const items = demoAgentTasks(path).map(({ sessions: _sessions, ...task }) => task);
    return copy({ supported: true, hosted, accountId: account.id, items, error: null });
  },
  async agentTask(path, _accountId, id) {
    await sleep(200);
    const task = demoAgentTasks(path).find((t) => t.id === id) ?? fail('notFound', id);
    return copy(task);
  },
  async startAgentTask(path, _accountId, task) {
    await sleep(600);
    if (!task.prompt.trim()) fail('emptyMessage');
    const tasks = demoAgentTasks(path);
    const id = String(4200 + tasks.length);
    const created: AgentTaskDetail = {
      id,
      name: task.prompt.trim().split('\n')[0].slice(0, 80),
      state: 'queued',
      htmlUrl: `https://github.com/MrBiggleux/gitsune/copilot/tasks/${id}`,
      createdAt: now(),
      updatedAt: now(),
      sessionCount: 1,
      branch: null,
      base: task.baseRef ?? 'main',
      hasPull: false,
      sessions: [
        {
          id: `${id}-1`,
          name: null,
          state: 'queued',
          prompt: task.prompt,
          model: task.model || 'claude-sonnet-4.6',
          headRef: null,
          baseRef: task.baseRef ?? 'main',
          createdAt: now(),
          completedAt: null,
          error: null,
          usage: null,
        },
      ],
    };
    tasks.unshift(created);
    // Démo : la tâche démarre quelques secondes plus tard (vue rafraîchie toute seule).
    setTimeout(() => {
      created.state = 'in_progress';
      created.sessions[0].state = 'in_progress';
      created.branch = `copilot/${id}`;
      created.updatedAt = now();
    }, 4000);
    const { sessions: _sessions, ...summary } = created;
    return copy(summary);
  },
  async claudeStatus() {
    await sleep(120);
    return { installed: true, version: '2.1.310', auth: null };
  },
  async claudeSessions(path) {
    await sleep(150);
    if (!repoAt(path).path.endsWith('/gitsune')) return [];
    const ago = (h: number) => now() - h * 3600;
    return [
      {
        url: 'https://claude.ai/code/session_01JoL68mnMQcXwuahYL3VPsA',
        title: 'feat(onglets): fetch, pull, push et ouvertures dans le menu d’un onglet',
        commit: 'f643116a',
        time: ago(5),
        author: 'Claude',
        commits: 9,
        branches: ['origin/claude/jolly-turing-klsrc2'],
      },
      {
        url: 'https://claude.ai/code/session_01MKzjtDnEruy7T4RVQFkEdk',
        title: 'fix(espaces de travail): même chemin qu’à l’ouverture, étiquettes conservées',
        commit: '4fd9964b',
        time: ago(30),
        author: 'Claude',
        commits: 21,
        branches: [],
      },
    ];
  },
  async startClaudeSession(path, prompt) {
    await sleep(400);
    repoAt(path);
    if (!prompt.trim()) fail('emptyMessage');
  },
  async codeScanningAlerts(path, accountId, reference, state) {
    await sleep(250 + Math.floor(runtimeRng() * 300));
    securitySession(path, accountId);
    // Comme GitHub : 404 « no analysis found » pour une référence jamais analysée.
    const items = demoCodeScanning(reference, state) ?? fail('providerNotFound', reference ?? '');
    return copy({ items, truncated: false });
  },
  async codeScanningAlert(path, accountId, number) {
    await sleep(150);
    securitySession(path, accountId);
    return copy(demoCodeScanningAlert(number) ?? fail('providerNotFound', `#${number}`));
  },
  async securityAlerts(path, accountId, kind) {
    await sleep(200 + Math.floor(runtimeRng() * 250));
    securitySession(path, accountId);
    // Secret scanning : réservé aux administrateurs du dépôt (403 pour la démo).
    if (kind === 'secret-scanning') fail('forbidden', 'github.com');
    return copy({ items: DEMO_DEPENDABOT, truncated: false });
  },
  async dependencyReview(path, accountId) {
    await sleep(300 + Math.floor(runtimeRng() * 300));
    securitySession(path, accountId);
    return demoDependencyReview();
  },
  async branchArtifacts(path, accountId, branch) {
    await sleep(250);
    securitySession(path, accountId);
    return demoArtifacts(branch);
  },
  async artifactSarif(path, accountId, _id, name) {
    await sleep(600);
    securitySession(path, accountId);
    if (name !== 'codeql-sarif') fail('invalidSarif', name);
    return copy(DEMO_SARIF);
  },
  async hostStatus(source) {
    await sleep(200 + Math.floor(runtimeRng() * 200));
    return copy(demoHostStatus(source));
  },
  async pickSarifFile(title) {
    return window.prompt(title ?? 'Fichier SARIF (démo)', `${DEMO_ROOT}/rapports/codeql.sarif`);
  },
  async readSarif(file) {
    await sleep(120);
    if (!/\.(sarif|json)$/i.test(file)) fail('invalidSarif', file);
    return copy(DEMO_SARIF);
  },
  async issues(path, accountId, query) {
    await sleep(300 + Math.floor(runtimeRng() * 400));
    const { hosted, account } = issueTarget(path, accountId);
    const list = {
      supported: false,
      hosted,
      accountId: null as string | null,
      viewer: null as string | null,
      items: [] as Issue[],
      total: 0,
      error: null as AppError | null,
    };
    if (!hosted || !account) return copy(list);
    list.supported = true;
    list.accountId = account.id;
    if (!account.hasToken)
      return copy({ ...list, error: { code: 'missingToken', subject: account.label } });
    const store = demoIssueStore(hosted);
    const viewer = viewerOf(store, account);
    const items = listDemoIssues(
      store,
      query ?? { state: 'open', labels: [], assignedToMe: false, createdByMe: false, search: '' },
      viewer,
    );
    return copy({ ...list, viewer, items, total: items.length });
  },
  async issueDetail(path, number, accountId) {
    await sleep(250 + Math.floor(runtimeRng() * 300));
    const { store, account } = issueSession(path, accountId);
    const detail = demoIssueDetail(store, number) ?? fail('providerNotFound', 'github.com');
    if (lacksProjectScope(account.id)) {
      detail.projects = [];
      detail.projectsError = { code: 'missingScope', subject: 'read:project' };
    }
    return copy(detail);
  },
  async issueMeta(path, accountId) {
    await read();
    const { account, store } = issueSession(path, accountId);
    return copy({
      labels: store.labels,
      assignees: store.people,
      viewer: viewerOf(store, account),
      workItemTypes: store.kinds,
      singleAssignee: store.singleAssignee,
    });
  },
  async issueTitles(path, numbers, accountId) {
    await sleep(200 + Math.floor(runtimeRng() * 200));
    const { store, hosted } = issueSession(path, accountId);
    const wanted = new Set(numbers.slice(0, 50));
    const titles: IssueTitle[] = store.issues
      .filter((i) => wanted.has(i.number))
      .map((i) => ({
        number: i.number,
        title: i.title,
        state: i.state,
        pullRequest: false,
        url: i.url,
        workItemType: i.workItemType ?? null,
      }));
    // GitHub : issues et pull requests partagent la même numérotation.
    if (hosted.provider === 'github') {
      const prs = pullRequestsFor(hosted);
      for (const pr of [...prs, ...closedFrom(prs)])
        if (wanted.has(pr.number) && !titles.some((t) => t.number === pr.number))
          titles.push({
            number: pr.number,
            title: pr.title,
            state: pr.state,
            pullRequest: true,
            url: pr.url,
            workItemType: null,
          });
    }
    return copy(titles);
  },
  async createIssue(path, issue, accountId) {
    await sleep(500);
    const { store, account } = issueSession(path, accountId);
    if (!issue.title.trim()) fail('nameRequired');
    return copy(createDemoIssue(store, issue, viewerOf(store, account)));
  },
  async updateIssue(path, number, update, accountId) {
    await write();
    const { store } = issueSession(path, accountId);
    return copy(updateDemoIssue(store, number, update) ?? fail('providerNotFound', 'github.com'));
  },
  async commentIssue(path, number, body, accountId) {
    await write();
    const { store, account } = issueSession(path, accountId);
    if (!body.trim()) fail('emptyMessage');
    return copy(
      commentDemoIssue(store, number, body, viewerOf(store, account)) ??
        fail('providerNotFound', 'github.com'),
    );
  },
  async projects(path, accountId) {
    await sleep(300 + Math.floor(runtimeRng() * 300));
    const { hosted, account } = issueTarget(path, accountId);
    const list = {
      supported: false,
      hosted,
      accountId: null as string | null,
      items: [] as ProjectSummary[],
      error: null as AppError | null,
    };
    // Bitbucket : des issues, mais pas de tableaux (comme le moteur).
    if (!hosted || !account || hosted.provider === 'bitbucket') return copy(list);
    list.supported = true;
    list.accountId = account.id;
    if (lacksProjectScope(account.id)) {
      return copy({ ...list, error: { code: 'missingScope', subject: 'read:project' } });
    }
    const store = demoIssueStore(hosted);
    const items = store.projects.map((p) => ({
      ...p.summary,
      items: demoProjectBoard(store, p.summary.id)?.items.length ?? 0,
    }));
    return copy({ ...list, items });
  },
  async projectBoard(path, projectId, accountId) {
    await sleep(300 + Math.floor(runtimeRng() * 300));
    const { store } = issueSession(path, accountId);
    return copy(demoProjectBoard(store, projectId) ?? fail('providerNotFound', 'github.com'));
  },
  async moveProjectItem(path, target, accountId) {
    await write();
    const { store, account } = issueSession(path, accountId);
    if (lacksProjectScope(account.id)) fail('missingScope', 'project');
    if (!moveDemoItem(store, target)) fail('providerNotFound', 'github.com');
  },
  async addToProject(path, projectId, contentId, accountId) {
    await write();
    const { store, account } = issueSession(path, accountId);
    if (lacksProjectScope(account.id)) fail('missingScope', 'project');
    return addDemoItem(store, projectId, contentId) ?? fail('providerNotFound', 'github.com');
  },
  async createProject(path, title, accountId) {
    await write();
    const { store, account, hosted } = issueSession(path, accountId);
    if (hosted.provider !== 'github') fail('unsupportedProvider', hosted.provider);
    if (lacksProjectScope(account.id)) fail('missingScope', 'project');
    if (!title.trim()) fail('nameRequired');
    return copy(createDemoProject(store, hosted, title.trim()));
  },
  async sshKeys() {
    await read();
    return copy(sshKeys);
  },
  async generateSshKey(name, comment, passphrase) {
    await sleep(500);
    void passphrase;
    if (!/^[\w.-]+$/.test(name)) fail('invalidKeyName', name);
    const path = `/home/demo/.ssh/${name}`;
    if (sshKeys.some((k) => k.path === path)) fail('keyExists', path);
    const key = sshKey(makeRng(hashString(path)), path, comment);
    sshKeys = [...sshKeys, key];
    return copy(key);
  },
  async importSshKey(path) {
    await sleep(300);
    const pub = path.endsWith('.pub') ? path : `${path}.pub`;
    const keyPath = pub.slice(0, -4);
    const known = sshKeys.find((k) => k.path === keyPath);
    if (known) return copy(known);
    const name = keyPath.split('/').pop() ?? keyPath;
    const key: SshKey = {
      ...sshKey(makeRng(hashString(keyPath)), keyPath, `${name}@poste-travail`),
      imported: !keyPath.startsWith('/home/demo/.ssh/'),
    };
    sshKeys = [...sshKeys, key];
    return copy(key);
  },
  async forgetSshKey(path) {
    await sleep(100);
    sshKeys = sshKeys.filter((k) => !(k.imported && k.path === path));
  },
  async deleteSshKey(path) {
    await write();
    if (!sshKeys.some((k) => k.path === path)) fail('pathNotFound', `${path}.pub`);
    sshKeys = sshKeys.filter((k) => k.path !== path);
    const used = accounts.filter((a) => a.sshKeyPath === path);
    accounts = accounts.map((a) => (a.sshKeyPath === path ? { ...a, sshKeyPath: null } : a));
    return used.map((a) => a.label);
  },
  async pickPublicKey(title) {
    return window.prompt(title ?? 'Clé publique (démo)', '/home/demo/cles/id_ed25519_travail.pub');
  },
  async uploadSshKey(accountId, keyPath) {
    await sleep(800);
    const account = accounts.find((a) => a.id === accountId) ?? fail('accountNotFound', accountId);
    if (account.provider !== 'github') fail('unsupportedProvider', account.provider);
    if (!sshKeys.some((k) => k.path === keyPath)) fail('notFound', keyPath);
    if (account.id === DEMO_NO_KEY_SCOPE) fail('missingScope', 'write:public_key');
  },

  async avatars(path, requests) {
    await sleep(250);
    repoAt(path);
    // Démo : pas d'hébergeur réel ; les adresses noreply de GitHub sont résolues par
    // l'interface elle-même.
    return requests.map((r) => ({ email: r.email, url: null }));
  },
  async scanWorkspace(path) {
    await sleep(500 + Math.floor(runtimeRng() * 500));
    const root = normalize(path);
    if (root.includes('pas-un-depot')) fail('pathNotFound', path);
    // Dépôts simulés rangés en sous-dossiers, plus ceux de la démo déjà sous cette racine.
    const extra = root === DEMO_ROOT ? WORKSPACE_EXTRA : ['api', 'web/front', 'web/back'];
    for (const relative of extra) {
      const key = `${root}/${relative}`;
      if (!repos.has(key)) repos.set(key, buildSmall(key, null, 5));
    }
    const found = [...repos.keys()]
      .filter((key) => key.startsWith(`${root}/`))
      .map((key) => ({ path: key, relative: key.slice(root.length + 1) }))
      .sort((a, b) => a.relative.localeCompare(b.relative));
    return copy({ root: path, repos: found, truncated: false });
  },
  async summaries(paths, counts = true) {
    await read();
    return copy(
      paths.map((path): RepoSummary => {
        const repo = repos.get(normalize(path));
        if (!repo) {
          return {
            path,
            name: path.split('/').filter(Boolean).pop() ?? path,
            exists: false,
            // Démo : le répertoire d'un autre utilisateur (/home/<autre>/…) est illisible.
            problem: /^\/home\/(?!demo\/)[^/]+\//.test(path) ? 'denied' : 'missing',
            branch: null,
            changes: counts ? 0 : null,
            ahead: 0,
            behind: 0,
            lastCommit: null,
            hosted: null,
          };
        }
        const i = info(repo);
        const head = i.head.commit ? repo.commits.get(i.head.commit) : undefined;
        return {
          path: repo.path,
          name: repo.name,
          exists: true,
          problem: null,
          branch: i.head.branch,
          changes: counts ? i.changes : null,
          ahead: i.head.ahead,
          behind: i.head.behind,
          lastCommit: head
            ? { summary: head.summary, time: head.author.time, author: head.author.name }
            : null,
          hosted: i.remotes[0]?.hosted ?? null,
        };
      }),
    );
  },
  async changeCount(path) {
    await read();
    const repo = repos.get(normalize(path));
    // Démo : un statut complet prend un peu de temps, comme sur un vrai dépôt.
    await sleep(150 + Math.floor(runtimeRng() * 450));
    return repo ? info(repo).changes : null;
  },
  async activity(paths, emails, days) {
    await read();
    const wanted = new Set(emails.map((e) => e.toLowerCase()));
    const dateKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const counts = new Map<string, number>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      counts.set(dateKey(d), 0);
    }
    const perRepo: { path: string; name: string; count: number }[] = [];
    for (const path of paths) {
      const repo = repos.get(normalize(path));
      if (!repo) continue;
      let count = 0;
      for (const c of repo.commits.values()) {
        if (c.stash || (wanted.size && !wanted.has(c.author.email.toLowerCase()))) continue;
        const key = dateKey(new Date(c.author.time * 1000));
        if (!counts.has(key)) continue;
        counts.set(key, counts.get(key)! + 1);
        count++;
      }
      if (count) perRepo.push({ path: repo.path, name: repo.name, count });
    }
    const list = [...counts].map(([date, count]) => ({ date, count }));
    return {
      days: list,
      total: list.reduce((s, d) => s + d.count, 0),
      repos: perRepo.sort((a, b) => b.count - a.count),
    };
  },
  async repoStats(path, options) {
    await sleep(250 + Math.floor(runtimeRng() * 250));
    return demoStats(repoAt(path), options);
  },
  async branchStats(path, options) {
    await sleep(150 + Math.floor(runtimeRng() * 150));
    return demoBranchStats(repoAt(path), options);
  },
  async globalIdentity() {
    return { ...globalIdentity };
  },
  async setGlobalIdentity(identity) {
    await write();
    globalIdentity = cleanIdentity(identity);
  },
  async repoIdentity(path) {
    repoAt(path);
    const local = localIdentities.get(path) ?? { name: null, email: null };
    return {
      local: { ...local },
      global: { ...globalIdentity },
      effective: effectiveIdentity(path),
    };
  },
  async setRepoIdentity(path, identity) {
    await write();
    repoAt(path);
    const clean = identity && cleanIdentity(identity);
    if (clean && (clean.name || clean.email)) localIdentities.set(path, clean);
    else localIdentities.delete(path);
  },
  async repoSettings(path, workspaces) {
    await read();
    repoAt(path);
    return settingsInfo(path, workspaces);
  },
  async setRepoSettings(path, settings, workspaces) {
    await write();
    repoAt(path);
    repoSettings.set(normalize(path), copy(settings));
    return settingsInfo(path, workspaces);
  },
  async setRepoInherit(path, inherit, workspaces) {
    await write();
    repoAt(path);
    if (inherit) notInheriting.delete(normalize(path));
    else notInheriting.add(normalize(path));
    return settingsInfo(path, workspaces);
  },
  async commonRules() {
    await read();
    return copy(commonRules);
  },
  async setCommonRules(rules) {
    await write();
    commonRules = rulesOnly(rules);
    return copy(commonRules);
  },
  async workspaceRules(root) {
    await read();
    return copy(workspaceRules.get(normalize(root)) ?? emptyRules());
  },
  async setWorkspaceRules(root, rules) {
    await write();
    const clean = rulesOnly(rules);
    if (isEmptyRules(clean)) workspaceRules.delete(normalize(root));
    else workspaceRules.set(normalize(root), clean);
    return copy(clean);
  },
  async removeWorkspaceRules(root) {
    await write();
    workspaceRules.delete(normalize(root));
  },
  async signingKeys() {
    await sleep(120);
    const keys: SigningKey[] = [
      { format: 'openpgp', id: '3AA5C34371567BD2', label: `${ME.name} <${ME.email}>` },
      ...sshKeys.map((k): SigningKey => ({
        format: 'ssh',
        id: k.path,
        label: `${k.comment} · ${k.kind}`,
      })),
    ];
    return keys;
  },
  async testSigning(path) {
    await sleep(400);
    repoAt(path);
    const { signing } = settingsOf(path);
    // Essai même si la signature n'est pas activée (comme le moteur).
    if (signing.format === 'ssh' && !sshKeys.some((k) => k.path === signing.key)) {
      fail('signingFailed', signing.program ?? 'ssh-keygen');
    }
  },
};
