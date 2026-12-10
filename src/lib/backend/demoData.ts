/*
 * Données du moteur de démonstration (voir demo.ts) : générateur pseudo-aléatoire à graine,
 * historiques de dépôts crédibles, différences, conflits, dépôts distants et PR fictifs.
 * Tout est déterministe : mêmes données à chaque chargement (seules les dates suivent
 * « maintenant »).
 */
import { DEMO_ORG, demoOrgRepos } from './demoOrg';
import type {
  Account,
  ChangeStatus,
  CheckRun,
  CheckState,
  CommitSummary,
  ConflictFile,
  DiffLine,
  FileChange,
  FlowConfig,
  HostedRepo,
  Hunk,
  PullRequest,
  RemoteRepo,
  RepoState,
  Reviewer,
  ReviewState,
  Signature,
  SshKey,
} from '../types';

/* ── Hasard déterministe ───────────────────────────────────────────────────── */

export type Rng = () => number;

/** FNV-1a 32 bits : graine dérivée d'un texte. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32 : petit générateur rapide, suffisant pour des données de démonstration. */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (rng: Rng, min: number, max: number) =>
  min + Math.floor(rng() * (max - min + 1));
export const pick = <T>(rng: Rng, items: readonly T[]): T =>
  items[Math.floor(rng() * items.length)];

export function hexId(rng: Rng, length = 40) {
  let id = '';
  for (let i = 0; i < length; i++) id += Math.floor(rng() * 16).toString(16);
  return id;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function base64Noise(rng: Rng, length: number) {
  let out = '';
  for (let i = 0; i < length; i++) out += B64[Math.floor(rng() * 64)];
  return out;
}

/* ── Modèle interne ────────────────────────────────────────────────────────── */

export interface DemoCommit extends Omit<CommitSummary, 'issues'> {
  message: string;
  files: FileChange[];
  /** Ordre de création : un parent a toujours un rang inférieur à ses enfants. */
  seq: number;
  stash?: boolean;
  /** Commit signé (en-tête `gpgsig`). */
  signed?: boolean;
  /** Différences exactes (commits créés depuis l'interface) ; sinon générées à la volée. */
  hunks?: Record<string, Hunk[]>;
}

export interface WorkHunk {
  hunk: Hunk;
  staged: boolean;
}

/** Fichier modifié dans la copie de travail ; un fichier binaire a un seul bloc vide. */
export interface WorkFile {
  path: string;
  oldPath: string | null;
  status: ChangeStatus;
  binary: boolean;
  hunks: WorkHunk[];
}

export interface StashEntry {
  commit: DemoCommit;
  files: WorkFile[];
}

export interface Operation {
  kind: Exclude<RepoState, 'clean'>;
  /** Commit fusionné / rejoué. */
  theirs: string | null;
  oursLabel: string;
  theirsLabel: string;
  files: ConflictFile[];
  /** Fichiers résolus → contenu retenu (`null` : supprimé). */
  resolved: Map<string, string | null>;
  message: string;
  /** Fichiers apportés par l'opération sans conflit (retirés si on l'annule). */
  paths: string[];
  /** Rebase : branche à déplacer et cible. */
  rebase?: { branch: string | null; onto: string };
}

export interface DemoRepo {
  path: string;
  name: string;
  commits: Map<string, DemoCommit>;
  seq: number;
  branches: Map<string, string>;
  /** Branche locale → branche suivie (`origin/main`). */
  upstreams: Map<string, string>;
  remoteBranches: Map<string, string>;
  tags: Map<string, { target: string; message: string | null }>;
  /** `branch` null : HEAD détachée sur `commit`. */
  head: { branch: string | null; commit: string | null };
  remotes: { name: string; url: string; pushUrl?: string | null }[];
  /** Remote principal choisi (`gitsune.primaryRemote`). */
  primaryRemote?: string;
  work: WorkFile[];
  stashes: StashEntry[];
  op: Operation | null;
  flow: FlowConfig;
  lfs: string[];
  /** Commits que le prochain fetch ramènera (ref distante → commit). */
  incoming: { ref: string; commit: DemoCommit }[];
}

export const DEMO_ROOT = '/home/demo/projets';
export const ME: Omit<Signature, 'time'> = {
  name: 'MrBiggleux',
  email: '25501848+MrBiggleux@users.noreply.github.com',
};

export const DEFAULT_FLOW: FlowConfig = {
  enabled: false,
  master: 'main',
  develop: 'develop',
  prefixes: {
    feature: 'feature/',
    release: 'release/',
    hotfix: 'hotfix/',
    bugfix: 'bugfix/',
    support: 'support/',
  },
  versionTag: 'v',
  keepBranches: false,
  tag: true,
};

export function emptyRepo(path: string): DemoRepo {
  return {
    path,
    name: path.split('/').filter(Boolean).pop() ?? path,
    commits: new Map(),
    seq: 0,
    branches: new Map(),
    upstreams: new Map(),
    remoteBranches: new Map(),
    tags: new Map(),
    head: { branch: 'main', commit: null },
    remotes: [],
    work: [],
    stashes: [],
    op: null,
    flow: structuredClone(DEFAULT_FLOW),
    lfs: [],
    incoming: [],
  };
}

/* ── Hébergeurs ────────────────────────────────────────────────────────────── */

/** Dépôt hébergé d'après l'URL d'un remote (même logique que le moteur Rust). */
export function parseHosted(url: string): HostedRepo | null {
  let host: string;
  let path: string;
  const scp = /^[\w.-]+@([\w.-]+):(.+)$/.exec(url);
  if (scp) {
    host = scp[1];
    path = scp[2];
  } else {
    try {
      const u = new URL(url);
      host = u.hostname;
      path = u.pathname;
    } catch {
      return null;
    }
  }
  const parts = path
    .replace(/\.git$/, '')
    .split('/')
    .filter(Boolean);
  if (host === 'dev.azure.com' || host === 'ssh.dev.azure.com') {
    // https : org/projet/_git/dépôt ; ssh : v3/org/projet/dépôt
    const clean = parts.filter((p) => p !== '_git' && p !== 'v3');
    if (clean.length < 3) return null;
    const [owner, project, name] = clean;
    return {
      provider: 'azure',
      host: 'dev.azure.com',
      owner,
      name,
      project,
      webUrl: `https://dev.azure.com/${owner}/${project}/_git/${name}`,
    };
  }
  if (parts.length < 2) return null;
  const name = parts[parts.length - 1];
  const owner = parts.slice(0, -1).join('/');
  const provider =
    host === 'github.com'
      ? 'github'
      : host === 'gitlab.com'
        ? 'gitlab'
        : host === 'bitbucket.org'
          ? 'bitbucket'
          : 'generic';
  return { provider, host, owner, name, project: null, webUrl: `https://${host}/${owner}/${name}` };
}

/* ── Lignes de code plausibles ─────────────────────────────────────────────── */

const IDENTS = [
  'rows',
  'lanes',
  'commit',
  'branch',
  'selection',
  'theme',
  'tabs',
  'repo',
  'diff',
  'status',
  'account',
  'remote',
  'hunks',
  'refs',
];
const TYPES = ['GraphRow', 'RepoInfo', 'FileDiff', 'TabGroup', 'Account', 'CommitSummary'];
const COMMENTS = [
  'garde la sélection quand la liste change',
  'évite un rendu inutile',
  'les voies ne glissent jamais',
  'cas du dépôt vide',
  'le thème est appliqué avant l’affichage',
  'TODO : gérer les sous-modules',
  'astuce : mémoïser le calcul',
  'compatibilité Windows (CRLF)',
];
const CSS_PROPS = ['color', 'background', 'border-color', 'box-shadow', 'outline-color'];
const CSS_VARS = ['accent', 'text-muted', 'bg-elev', 'border', 'bg-hover', 'accent-soft'];
const PROSE = [
  'Gitsune affiche le graphe des commits avec une couleur par branche.',
  'Les onglets peuvent être regroupés, nommés et colorés.',
  'Les jetons sont rangés dans le trousseau du système.',
  'Voir docs/ARCHITECTURE.md pour le détail des modules.',
  '- Résolution de conflits à trois volets',
  '- Multi-comptes : GitHub, Azure DevOps, GitLab',
  '## Installation',
  '```sh',
  'npm install && npm run app',
  'Les thèmes Darcula et One Dark sont inclus.',
];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function codeLine(rng: Rng, path: string): string {
  const ext = path.split('.').pop() ?? '';
  const a = pick(rng, IDENTS);
  const b = pick(rng, IDENTS);
  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'js':
      return pick(rng, [
        `  const ${a} = useMemo(() => compute${cap(a)}(${b}), [${b}]);`,
        `  if (!${a}) return null;`,
        `  ${a}.forEach((item) => register(item));`,
        `export function load${cap(a)}(${b}: ${pick(rng, TYPES)}) {`,
        `    <div className="${a}-panel">`,
        `  return ${a}.filter(Boolean);`,
        `import { ${pick(rng, TYPES)} } from '../lib/types';`,
        `  // ${pick(rng, COMMENTS)}`,
        `  set${cap(a)}((prev) => ({ ...prev, ${b} }));`,
        '}',
        '',
      ]);
    case 'rs':
      return pick(rng, [
        `    let ${a} = repo.${b}()?;`,
        `    if ${a}.is_empty() {`,
        '        return Ok(Vec::new());',
        `pub fn ${a}_${b}(repo: &Repository) -> Result<${pick(rng, TYPES)}> {`,
        '    }',
        `    // ${pick(rng, COMMENTS)}`,
        `    ${a}.push(${b}.clone());`,
        `    Ok(${a})`,
        '',
      ]);
    case 'css':
      return pick(rng, [
        `  ${pick(rng, CSS_PROPS)}: var(--${pick(rng, CSS_VARS)});`,
        `.${a}-${b} {`,
        '}',
        `  transition: ${pick(rng, CSS_PROPS)} 160ms var(--ease);`,
        '  border-radius: var(--radius);',
      ]);
    case 'json':
      return `  "${a}": "${b}",`;
    case 'toml':
      return pick(rng, [`${a} = "${b}"`, `[${a}]`, `${a} = { version = "${int(rng, 1, 9)}" }`]);
    case 'md':
      return pick(rng, PROSE);
    default:
      return pick(rng, [
        `alias ${a.slice(0, 2)}='git ${b}'`,
        `export ${a.toUpperCase()}="$HOME/.${b}"`,
        `# ${pick(rng, COMMENTS)}`,
        `set -g ${a} on`,
        '',
      ]);
  }
}

/**
 * Blocs de différences avec exactement `additions` ajouts et `deletions` suppressions,
 * numéros de lignes cohérents et trois lignes de contexte autour de chaque bloc.
 */
export function makeHunks(
  seed: string,
  path: string,
  status: ChangeStatus,
  additions: number,
  deletions: number,
): Hunk[] {
  const rng = makeRng(hashString(seed + path));
  const line = () => codeLine(rng, path);
  if (status === 'added' || status === 'untracked' || status === 'deleted') {
    const add = status !== 'deleted';
    const count = add ? additions : deletions;
    const lines: DiffLine[] = Array.from({ length: count }, (_, i) => ({
      kind: add ? 'add' : 'del',
      oldNo: add ? null : i + 1,
      newNo: add ? i + 1 : null,
      text: line(),
    }));
    return [
      {
        header: add ? `@@ -0,0 +1,${count} @@` : `@@ -1,${count} +0,0 @@`,
        oldStart: add ? 0 : 1,
        oldLines: add ? 0 : count,
        newStart: add ? 1 : 0,
        newLines: add ? count : 0,
        lines,
      },
    ];
  }
  const changes = Math.max(1, additions + deletions);
  const count = Math.min(3, Math.max(1, Math.ceil(changes / 14)));
  const hunks: Hunk[] = [];
  let oldCursor = int(rng, 4, 30);
  let offset = 0;
  let addLeft = additions;
  let delLeft = deletions;
  for (let h = 0; h < count; h++) {
    const last = h === count - 1;
    const adds = last ? addLeft : Math.min(addLeft, Math.round(additions / count));
    const dels = last ? delLeft : Math.min(delLeft, Math.round(deletions / count));
    addLeft -= adds;
    delLeft -= dels;
    if (!adds && !dels && !last) continue;
    const oldStart = oldCursor;
    const newStart = oldCursor + offset;
    let o = oldStart;
    let n = newStart;
    const lines: DiffLine[] = [];
    const context = () => lines.push({ kind: 'context', oldNo: o++, newNo: n++, text: line() });
    for (let i = 0; i < 3; i++) context();
    for (let i = 0; i < dels; i++)
      lines.push({ kind: 'del', oldNo: o++, newNo: null, text: line() });
    for (let i = 0; i < adds; i++)
      lines.push({ kind: 'add', oldNo: null, newNo: n++, text: line() });
    for (let i = 0; i < 3; i++) context();
    const oldLines = o - oldStart;
    const newLines = n - newStart;
    const fn = path.endsWith('.rs')
      ? ' pub fn open_repo'
      : path.endsWith('.tsx')
        ? ' export function'
        : '';
    hunks.push({
      header: `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@${fn}`,
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines,
    });
    offset += adds - dels;
    oldCursor = o + int(rng, 12, 60);
  }
  return hunks;
}

export const isBinaryPath = (path: string) =>
  /\.(png|jpe?g|gif|ico|icns|psd|pdf|woff2?)$/i.test(path);

/** Bloc vide d'un fichier binaire. */
export const binaryHunk = (): Hunk => ({
  header: '',
  oldStart: 0,
  oldLines: 0,
  newStart: 0,
  newLines: 0,
  lines: [],
});

export function workFile(
  seed: string,
  path: string,
  status: ChangeStatus,
  additions: number,
  deletions: number,
  staged: boolean | boolean[],
): WorkFile {
  const binary = isBinaryPath(path);
  const hunks = binary ? [binaryHunk()] : makeHunks(seed, path, status, additions, deletions);
  return {
    path,
    oldPath: null,
    status,
    binary,
    hunks: hunks.map((hunk, i) => ({
      hunk,
      staged: Array.isArray(staged) ? (staged[i] ?? false) : staged,
    })),
  };
}

/* ── Auteurs et messages ───────────────────────────────────────────────────── */

interface Author {
  name: string;
  email: string;
  weight: number;
}

const GITSUNE_AUTHORS: Author[] = [
  { ...ME, weight: 55 },
  { name: 'Camille Rousseau', email: 'camille.rousseau@example.com', weight: 12 },
  { name: 'Léa Martin', email: 'lea.martin@example.org', weight: 10 },
  { name: 'Julien Dupont', email: 'julien.dupont@example.net', weight: 8 },
  { name: 'Nadia Benali', email: 'nadia.benali@example.com', weight: 8 },
];
const DEPENDABOT: Author = {
  name: 'dependabot[bot]',
  email: '49699333+dependabot[bot]@users.noreply.github.com',
  weight: 0,
};
const CONTOSO_AUTHORS: Author[] = [
  { ...ME, weight: 40 },
  { name: 'Thomas Girard', email: 't.girard@contoso.example', weight: 30 },
  { name: 'Inès Morel', email: 'i.morel@contoso.example', weight: 30 },
];

function pickAuthor(rng: Rng, authors: Author[]): Author {
  const total = authors.reduce((s, a) => s + a.weight, 0);
  let r = rng() * total;
  for (const a of authors) {
    r -= a.weight;
    if (r < 0) return a;
  }
  return authors[0];
}

const FEAT = [
  'ajoute le squelette du composant',
  'gère le redimensionnement',
  'add keyboard shortcuts',
  'prend en compte le thème clair',
  'support large repositories',
  'affiche un état vide soigné',
  'add context menu actions',
  'mémorise l’état entre les sessions',
  'animate transitions',
  'ajoute les infobulles',
  'handle engine errors gracefully',
  'ajoute la recherche incrémentale',
  'affiche la progression des opérations',
  'add drag and drop',
];
const FIX = [
  'corrige le défilement sous Windows',
  'fix off-by-one in line numbers',
  'évite un rendu en double',
  'fix race condition on refresh',
  'corrige les couleurs en thème clair',
  'gère les chemins avec espaces',
];
const REFACTOR = [
  'extrait la logique dans un hook',
  'simplify state updates',
  'renomme les types partagés',
  'split component into smaller parts',
];
const TEST = ['ajoute des tests unitaires', 'cover edge cases', 'teste le dépôt vide'];
const DEVELOP_DIRECT = [
  'docs: complète le README',
  'ci: met en cache cargo',
  'chore: formate le code (prettier)',
  'docs(architecture): décrit le moteur',
  'build: active LTO en release',
  'fix: corrige une faute dans les libellés',
  'style: harmonise les espacements',
  'perf: réduit les allocations du log',
];
const DEPS = [
  'chore(deps): bump vite from 8.3.2 to 8.3.4',
  'chore(deps): bump git2 from 0.20.1 to 0.20.2',
  'chore(deps): bump motion from 14.3.0 to 14.4.0',
  'chore(deps): bump tauri from 2.11.0 to 2.12.0',
];
const BODIES = [
  'Le calcul se fait désormais une seule fois par page de commits.',
  'Fixes the regression introduced by the previous refactor.',
  'Les cas limites (dépôt vide, HEAD détachée) sont couverts par des tests.',
  'Suit la même convention que Loggy pour les variables CSS.',
  'Co-authored-by: Camille Rousseau <camille.rousseau@example.com>',
];

/** Thème d'une branche de fonctionnalité → fichiers qu'elle touche. */
const SCOPES: [string, ...string[]][] = [
  ['graphe', 'src/components/CommitGraph.tsx', 'src/lib/graph.ts', 'src/lib/graph.test.ts'],
  ['onglets', 'src/components/TabStrip.tsx', 'src/store/tabs.ts'],
  ['themes', 'src/styles/themes.css', 'src/lib/themes.ts'],
  [
    'conflits',
    'src/components/ConflictView.tsx',
    'src/lib/conflict.ts',
    'crates/gitsune-core/src/conflicts.rs',
  ],
  ['comptes', 'src-tauri/src/accounts.rs', 'src/components/AccountsDialog.tsx'],
  ['ssh', 'crates/gitsune-core/src/ssh.rs', 'src/components/SshKeys.tsx'],
  [
    'pull-requests',
    'src/components/PullRequests.tsx',
    'src-tauri/src/providers/github.rs',
    'src-tauri/src/providers/azure.rs',
  ],
  ['git-flow', 'crates/gitsune-core/src/flow.rs', 'src/components/FlowMenu.tsx'],
  ['lfs', 'crates/gitsune-core/src/lfs.rs', 'docs/lfs.md'],
  ['stash', 'crates/gitsune-core/src/stash.rs', 'src/components/Sidebar.tsx'],
  [
    'accueil',
    'src/components/Home.tsx',
    'src/components/ActivityHeatmap.tsx',
    'docs/captures/accueil.png',
  ],
  ['diff', 'src/components/DiffView.tsx', 'crates/gitsune-core/src/diff.rs'],
  ['clone', 'src/components/CloneDialog.tsx', 'crates/gitsune-core/src/remote.rs'],
  ['log', 'crates/gitsune-core/src/repo.rs', 'src/store/repo.ts'],
  ['raccourcis', 'src/lib/shortcuts.ts', 'src/components/HelpDialog.tsx'],
  ['reglages', 'src/components/SettingsDrawer.tsx', 'src/store/settings.ts'],
  ['push', 'crates/gitsune-core/src/remote.rs', 'src/components/Toolbar.tsx'],
  ['statut', 'src/components/WorkingTree.tsx', 'crates/gitsune-core/src/status.rs'],
];
const ROOT_FILES = [
  'README.md',
  'docs/ARCHITECTURE.md',
  'package.json',
  'Cargo.toml',
  'src/App.tsx',
];

/* ── Construction d'historiques ────────────────────────────────────────────── */

/** Écrit des commits dans un dépôt ; les dates sont réparties à la fin (`finish`). */
export class HistoryBuilder {
  readonly rng: Rng;
  private seen = new Set<string>();

  constructor(
    readonly repo: DemoRepo,
    seed: string,
    private authors: Author[],
  ) {
    this.rng = makeRng(hashString(seed));
  }

  tip(branch: string): string {
    const id = this.repo.branches.get(branch);
    if (!id) throw new Error(`branche inconnue : ${branch}`);
    return id;
  }

  /** Statistiques plausibles pour des fichiers (ajouté la première fois qu'on le voit). */
  changes(paths: string[]): FileChange[] {
    return [...new Set(paths)].map((path) => {
      const binary = isBinaryPath(path);
      const added = !this.seen.has(path);
      this.seen.add(path);
      const additions = binary
        ? 0
        : added
          ? int(this.rng, 8, 90)
          : Math.floor(this.rng() ** 2 * 50) + 1;
      const deletions = binary || added ? 0 : Math.floor(this.rng() ** 2 * 25);
      return {
        path,
        oldPath: null,
        status: added ? 'added' : 'modified',
        additions,
        deletions,
        binary,
      };
    });
  }

  /** Commit sur `branch` (créée si besoin depuis `parents`). */
  commit(
    branch: string,
    summary: string,
    files: FileChange[],
    options: { author?: Author; parents?: string[]; body?: string } = {},
  ): DemoCommit {
    const parents = options.parents ?? (this.repo.branches.has(branch) ? [this.tip(branch)] : []);
    const author = options.author ?? pickAuthor(this.rng, this.authors);
    const body = options.body ?? (this.rng() < 0.25 ? pick(this.rng, BODIES) : '');
    const seq = ++this.repo.seq;
    const sig = { name: author.name, email: author.email, time: seq };
    const commit: DemoCommit = {
      id: hexId(this.rng),
      parents,
      author: sig,
      committer: { ...sig },
      summary,
      message: body ? `${summary}\n\n${body}\n` : `${summary}\n`,
      files,
      seq,
    };
    this.repo.commits.set(commit.id, commit);
    this.repo.branches.set(branch, commit.id);
    return commit;
  }

  /** Fusion `--no-ff` de `from` dans `into` ; fichiers : ceux de la branche fusionnée. */
  merge(into: string, from: string, message?: string, author: Author = { ...ME, weight: 1 }) {
    const theirs = this.tip(from);
    const base = new Set(ancestors(this.repo, [this.tip(into)]));
    const files = new Map<string, FileChange>();
    for (const id of ancestors(this.repo, [theirs])) {
      if (base.has(id)) continue;
      for (const f of this.repo.commits.get(id)?.files ?? []) {
        const prev = files.get(f.path);
        files.set(f.path, {
          ...f,
          status: prev?.status === 'added' || f.status === 'added' ? 'added' : 'modified',
          additions: (prev?.additions ?? 0) + f.additions,
          deletions: (prev?.deletions ?? 0) + f.deletions,
        });
      }
    }
    return this.commit(
      into,
      message ?? `Merge branch '${from}' into ${into}`,
      [...files.values()],
      {
        author,
        parents: [this.tip(into), theirs],
        body: '',
      },
    );
  }

  /**
   * Répartit les dates du plus ancien (`spanDays` avant maintenant) au plus récent, par
   * rafales : surtout de petits écarts, parfois quelques jours, rarement des vacances.
   */
  finish(spanDays: number, endOffsetHours = 2) {
    const now = Math.floor(Date.now() / 1000) - endOffsetHours * 3600;
    const start = now - spanDays * 86400;
    const max = this.repo.seq;
    const gaps = Array.from({ length: max + 1 }, () => {
      const r = this.rng();
      return r < 0.7
        ? 0.05 + this.rng() * 0.5
        : r < 0.95
          ? 1 + this.rng() * 2
          : 5 + this.rng() * 10;
    });
    const cumulative: number[] = [];
    gaps.reduce((sum, gap, i) => (cumulative[i] = sum + gap), 0);
    const total = cumulative[max];
    for (const c of this.repo.commits.values()) {
      let time = Math.floor(start + (cumulative[c.seq] / total) * (now - start));
      // Les commits sont plutôt faits en journée.
      const hour = new Date(time * 1000).getHours();
      if (hour < 8) time += (9 - hour) * 3600;
      else if (hour >= 22) time -= (hour - 20) * 3600;
      c.author.time = Math.min(now, time);
      c.committer.time = c.author.time + (c.parents.length > 1 ? 0 : int(this.rng, 0, 600));
    }
  }
}

/** Commits atteignables depuis `starts` (parcours en profondeur). */
export function ancestors(repo: DemoRepo, starts: (string | null | undefined)[]): Set<string> {
  const seen = new Set<string>();
  const stack = starts.filter((s): s is string => !!s);
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    const commit = repo.commits.get(id);
    if (!commit) continue;
    seen.add(id);
    stack.push(...commit.parents);
  }
  return seen;
}

/* ── Dépôts de démonstration ───────────────────────────────────────────────── */

/**
 * Des messages de commit citent des issues de la démo : « (#12) » à la fin du titre, ou
 * « Fixes #12 » en pied de message. Le choix dépend de l'identifiant du commit (pas du
 * tirage aléatoire : l'historique reste le même).
 */
export function mentionIssues(
  repo: DemoRepo,
  numbers: number[],
  ref: (n: number) => string = (n) => `#${n}`,
  every = 4,
) {
  for (const c of repo.commits.values()) {
    if (c.stash || c.parents.length !== 1 || c.author.email === DEPENDABOT.email) continue;
    if (!/^(feat|fix|refactor|perf|test)\b/.test(c.summary)) continue;
    const h = hashString(c.id);
    if (h % every) continue;
    const n = numbers[(h >>> 3) % numbers.length];
    if ((h >>> 8) % 2) {
      c.summary = `${c.summary} (${ref(n)})`;
      c.message = c.message.replace(/^[^\n]*/, c.summary);
    } else {
      const other = numbers[(h >>> 12) % numbers.length];
      const refs = (h >>> 16) % 4 === 0 && other !== n ? `\nRefs ${ref(other)}` : '';
      c.message = `${c.message.trimEnd()}\n\nFixes ${ref(n)}${refs}\n`;
    }
  }
  return repo;
}

function featureMessage(rng: Rng, scope: string) {
  const r = rng();
  if (r < 0.55) return `feat(${scope}): ${pick(rng, FEAT)}`;
  if (r < 0.75) return `fix(${scope}): ${pick(rng, FIX)}`;
  if (r < 0.88) return `refactor(${scope}): ${pick(rng, REFACTOR)}`;
  return `test(${scope}): ${pick(rng, TEST)}`;
}

/** Gitsune lui-même : Git Flow complet, ~300 commits sur dix mois. */
export function buildGitsune(): DemoRepo {
  const repo = emptyRepo(`${DEMO_ROOT}/gitsune`);
  repo.remotes = [{ name: 'origin', url: 'https://github.com/MrBiggleux/gitsune.git' }];
  repo.flow = { ...structuredClone(DEFAULT_FLOW), enabled: true };
  repo.lfs = ['*.png', '*.psd'];
  const b = new HistoryBuilder(repo, 'gitsune', GITSUNE_AUTHORS);
  const rng = b.rng;
  const me = { ...ME, weight: 1 };

  b.commit(
    'main',
    'chore: initialise le projet Tauri + React',
    b.changes(['package.json', 'Cargo.toml', 'README.md', 'src/App.tsx', 'src/main.tsx']),
    { author: me },
  );
  b.commit(
    'main',
    'feat: fenêtre principale et barre de titre',
    b.changes(['src/App.tsx', 'src/styles/app.css']),
    { author: me },
  );
  b.commit('main', 'docs: ajoute la licence MIT', b.changes(['LICENSE', 'README.md']), {
    author: me,
  });
  b.commit('main', 'ci: lint, tests et build', b.changes(['.github/workflows/ci.yml']), {
    author: me,
  });
  repo.branches.set('develop', b.tip('main'));
  b.commit(
    'develop',
    'feat(core): ouvre un dépôt avec libgit2',
    b.changes(['crates/gitsune-core/src/repo.rs', 'crates/gitsune-core/Cargo.toml']),
    { author: me },
  );

  type Active = { branch: string; commits: number };
  const active: Active[] = [];
  const used = new Map<string, number>();
  let minor = 1;
  let merged = 0;
  let releases = 0;
  const startFeature = () => {
    const [scope] = pick(rng, SCOPES);
    const n = (used.get(scope) ?? 0) + 1;
    used.set(scope, n);
    const branch = `feature/${scope}${n > 1 ? `-${n}` : ''}`;
    if (active.some((a) => a.branch === branch)) return;
    repo.branches.set(branch, b.tip('develop'));
    active.push({ branch, commits: 0 });
  };
  const scopeOf = (branch: string) =>
    SCOPES.find(([s]) => branch.replace('feature/', '').replace(/-\d+$/, '') === s) ?? SCOPES[0];

  while (repo.seq < 270) {
    const r = rng();
    if (active.length < 2 || (active.length < 3 && r < 0.12)) {
      startFeature();
    } else if (r < 0.58) {
      const a = pick(rng, active);
      const [scope, ...files] = scopeOf(a.branch);
      const touched = files.filter(() => rng() < 0.6);
      if (!touched.length) touched.push(pick(rng, files));
      if (rng() < 0.15) touched.push(pick(rng, ROOT_FILES));
      b.commit(a.branch, featureMessage(rng, scope), b.changes(touched));
      a.commits++;
    } else if (r < 0.68) {
      const deps = rng() < 0.35;
      const msg = deps ? pick(rng, DEPS) : pick(rng, DEVELOP_DIRECT);
      const files = deps
        ? ['package.json', 'package-lock.json', 'Cargo.lock'].slice(0, int(rng, 1, 3))
        : [pick(rng, ROOT_FILES)];
      b.commit('develop', msg, b.changes(files), deps ? { author: DEPENDABOT, body: '' } : {});
    } else if (r < 0.9) {
      const ready = active.filter((a) => a.commits >= 2);
      if (!ready.length) continue;
      const a = pick(rng, ready);
      b.merge('develop', a.branch);
      repo.branches.delete(a.branch);
      active.splice(active.indexOf(a), 1);
      merged++;
    } else if (r < 0.94 && releases > 0) {
      const version = `0.${minor - 1}.${int(rng, 1, 2)}`;
      const branch = `hotfix/${version}`;
      if (repo.tags.has(`v${version}`)) continue;
      repo.branches.set(branch, b.tip('main'));
      b.commit(branch, `fix: ${pick(rng, FIX)}`, b.changes([pick(rng, SCOPES).slice(1)[0]]), {
        author: me,
      });
      b.commit(
        branch,
        `chore(release): ${version}`,
        b.changes(['package.json', 'Cargo.toml', 'CHANGELOG.md']),
        { author: me, body: '' },
      );
      b.merge('main', branch, `Merge branch '${branch}'`);
      repo.tags.set(`v${version}`, { target: b.tip('main'), message: `Gitsune ${version}` });
      b.merge('develop', branch);
      repo.branches.delete(branch);
    }
    if (merged >= 4) {
      merged = 0;
      const version = `0.${minor}.0`;
      const branch = `release/${version}`;
      repo.branches.set(branch, b.tip('develop'));
      b.commit(
        branch,
        `chore(release): ${version}`,
        b.changes(['package.json', 'Cargo.toml', 'CHANGELOG.md']),
        { author: me, body: '' },
      );
      if (rng() < 0.5)
        b.commit(branch, `fix: ${pick(rng, FIX)}`, b.changes(['src/App.tsx']), { author: me });
      b.merge('main', branch, `Merge branch '${branch}'`);
      repo.tags.set(`v${version}`, { target: b.tip('main'), message: `Gitsune ${version}` });
      b.merge('develop', branch);
      repo.branches.delete(branch);
      minor++;
      releases++;
    }
  }
  // Fin de l'historique : on termine les branches en cours, puis l'état « vivant ».
  for (const a of active.splice(0)) {
    if (a.commits) {
      b.merge('develop', a.branch);
      // Fusionnées, mais jamais supprimées sur le serveur : à nettoyer (option « Branches
      // distantes fusionnées »).
      repo.remoteBranches.set(`origin/${a.branch}`, b.tip(a.branch));
    }
    repo.branches.delete(a.branch);
  }

  const featureCommit = (branch: string, scope: string, author?: Author) => {
    const [, ...files] = SCOPES.find(([s]) => s === scope) ?? SCOPES[0];
    b.commit(
      branch,
      featureMessage(rng, scope),
      b.changes(files.slice(0, int(rng, 1, files.length))),
      author ? { author } : {},
    );
  };
  // Branche suivie, avec un commit non poussé.
  repo.branches.set('feature/onglets-groupes', b.tip('develop'));
  for (let i = 0; i < 3; i++) featureCommit('feature/onglets-groupes', 'onglets', me);
  repo.remoteBranches.set('origin/feature/onglets-groupes', b.tip('feature/onglets-groupes'));
  repo.upstreams.set('feature/onglets-groupes', 'origin/feature/onglets-groupes');
  featureCommit('feature/onglets-groupes', 'onglets', me);
  // Branche seulement distante (d'une collègue).
  const lea = GITSUNE_AUTHORS[2];
  repo.branches.set('feature/pr-checks', b.tip('develop'));
  for (let i = 0; i < 4; i++) featureCommit('feature/pr-checks', 'pull-requests', lea);
  repo.remoteBranches.set('origin/feature/pr-checks', b.tip('feature/pr-checks'));
  repo.branches.delete('feature/pr-checks');
  // Branche locale jamais poussée.
  repo.branches.set('feature/palette-commandes', b.tip('develop'));
  b.commit(
    'feature/palette-commandes',
    'feat(palette): palette de commandes (Ctrl+K)',
    b.changes(['src/components/CommandPalette.tsx', 'src/lib/shortcuts.ts']),
    { author: me },
  );
  b.commit(
    'feature/palette-commandes',
    'feat(palette): recherche floue des actions',
    b.changes(['src/components/CommandPalette.tsx']),
    { author: me },
  );
  // Branche pour essayer la résolution de conflits.
  repo.branches.set('experiment/conflict-demo', b.tip('develop'));
  b.commit(
    'experiment/conflict-demo',
    'refactor(graphe): autre calcul des voies (conflit volontaire)',
    b.changes(['src/lib/graph.ts']),
    { author: me },
  );
  // Elle suivait une branche distante supprimée depuis sur le serveur.
  repo.upstreams.set('experiment/conflict-demo', 'origin/experiment/conflict-demo');
  // Branche dont la pull request a été fusionnée par squash dans develop, puis supprimée
  // sur le serveur : un seul commit sur develop reprend ses deux commits.
  repo.branches.set('feature/raccourcis-graphe', b.tip('develop'));
  const squashed = [
    b.commit(
      'feature/raccourcis-graphe',
      'feat(graphe): raccourcis de navigation',
      b.changes(['src/hooks/useShortcuts.ts']),
      { author: me },
    ),
    b.commit(
      'feature/raccourcis-graphe',
      'docs(graphe): raccourcis dans l’aide',
      b.changes(['docs/RACCOURCIS.md']),
      { author: me },
    ),
  ];
  b.commit(
    'develop',
    'feat(graphe): raccourcis de navigation (#41)',
    squashed.flatMap((c) => c.files),
    { author: me },
  );
  repo.upstreams.set('feature/raccourcis-graphe', 'origin/feature/raccourcis-graphe');

  // Version en préparation, suivie (protégée par les paramètres du dépôt de démo).
  const release = `release/0.${minor}.0`;
  repo.branches.set(release, b.tip('develop'));
  b.commit(
    release,
    `chore(release): 0.${minor}.0`,
    b.changes(['package.json', 'Cargo.toml', 'CHANGELOG.md']),
    { author: me, body: '' },
  );
  repo.remoteBranches.set(`origin/${release}`, b.tip(release));
  repo.upstreams.set(release, `origin/${release}`);
  // Mises à jour proposées par Dependabot (branches distantes) : masquées dans la barre
  // latérale et le graphe par les paramètres du dépôt de démo (`dependabot/*`).
  for (const [branch, summary, files] of [
    [
      'dependabot/npm_and_yarn/vite-6.0.7',
      'build(deps-dev): bump vite from 6.0.6 to 6.0.7',
      ['package.json', 'package-lock.json'],
    ],
    [
      'dependabot/cargo/serde-1.0.217',
      'build(deps): bump serde from 1.0.216 to 1.0.217',
      ['Cargo.lock'],
    ],
    [
      'dependabot/github_actions/actions/cache-4.2.0',
      'ci(deps): bump actions/cache from 4.1.2 to 4.2.0',
      ['.github/workflows/ci.yml'],
    ],
  ] as const) {
    repo.branches.set(branch, b.tip('develop'));
    b.commit(branch, summary, b.changes([...files]), { author: DEPENDABOT, body: '' });
    repo.remoteBranches.set(`origin/${branch}`, b.tip(branch));
    repo.branches.delete(branch);
  }

  // develop : 1 commit distant à récupérer, 2 commits locaux à pousser.
  const base = b.tip('develop');
  const remote = b.commit(
    'develop',
    'fix(push): message clair quand le remote refuse',
    b.changes(['crates/gitsune-core/src/remote.rs']),
    { author: GITSUNE_AUTHORS[1] },
  );
  repo.remoteBranches.set('origin/develop', remote.id);
  repo.branches.set('develop', base);
  // Les deux derniers commits sont signés (clé SSH : paramètres du dépôt de démo).
  b.commit(
    'develop',
    'feat(graphe): survol des voies et mise en évidence (#62)',
    b.changes(['src/components/CommitGraph.tsx', 'src/lib/graph.ts']),
    { author: me },
  ).signed = true;
  b.commit(
    'develop',
    'style(themes): ajuste les couleurs des branches',
    b.changes(['src/styles/themes.css']),
    { author: me },
  ).signed = true;
  repo.remoteBranches.set('origin/main', b.tip('main'));
  repo.upstreams.set('develop', 'origin/develop');
  repo.upstreams.set('main', 'origin/main');
  repo.head = { branch: 'develop', commit: null };

  // Remises.
  const stash = (branch: string, message: string, files: WorkFile[]) => {
    const seq = ++repo.seq;
    const tip = b.tip(branch);
    const sig = { ...ME, time: seq };
    const commit: DemoCommit = {
      id: hexId(rng),
      parents: [tip],
      author: sig,
      committer: { ...sig },
      summary: message,
      message: `${message}\n`,
      files: files.map((f) => fileChangeOf(f, 'all')),
      seq,
      stash: true,
    };
    repo.commits.set(commit.id, commit);
    repo.stashes.unshift({ commit, files });
  };
  stash('feature/onglets-groupes', 'On feature/onglets-groupes: brouillon des couleurs', [
    workFile('stash1', 'src/components/TabStrip.tsx', 'modified', 12, 4, false),
  ]);
  stash('develop', 'WIP on develop: essai animation des onglets', [
    workFile('stash0', 'src/styles/app.css', 'modified', 18, 2, false),
    workFile('stash0', 'src/components/TabStrip.tsx', 'modified', 6, 6, false),
    // Fichier non suivi, mis de côté avec `-u`.
    workFile('stash0', 'src/styles/tabs-anim.css', 'added', 24, 0, false),
  ]);

  b.finish(300);
  // Issues citées (colonne « Issues » du graphe) : quelques pieds de message explicites,
  // puis des mentions réparties dans l'historique (#47 et #48 sont des pull requests).
  const addBody = (summary: string, body: string) => {
    for (const c of repo.commits.values())
      if (c.summary === summary) c.message = `${c.message.trimEnd()}\n\n${body}\n`;
  };
  addBody(
    'fix(push): message clair quand le remote refuse',
    'Le jeton expiré est signalé tel quel.\n\nFixes #60',
  );
  addBody(
    'feat(graphe): survol des voies et mise en évidence (#62)',
    'Voir aussi MrBiggleux/loggy#3 pour le même calcul (repris de #27).\n\nRefs #57, #50',
  );
  // Corps en Markdown (rendu dans les détails du commit).
  addBody(
    'feat(palette): palette de commandes (Ctrl+K)',
    [
      'Une seule entrée pour tout faire au clavier :',
      '',
      '- **actions** du dépôt et de l’application ;',
      '- branches, tags et *fichiers modifiés* ;',
      '- commandes récentes en tête (`recent.ts`).',
      '',
      '> Recherche approximative : « ckout » trouve « Checkout ».',
      '',
      'Closes #59',
    ].join('\n'),
  );
  // Tickets d'un suivi externe (règle de liens « Jira » du mode démo : GSN-123).
  addBody(
    'fix(push): message clair quand le remote refuse',
    'Ticket support : GSN-87 (voir aussi https://jira.example.com/browse/GSN-90).',
  );
  mentionIssues(repo, [104, 117, 126], (n) => `GSN-${n}`, 9);
  mentionIssues(repo, [39, 40, 41, 43, 44, 46, 54, 55, 56, 58, 61, 47, 48]);
  // Les remises sont récentes.
  const now = Math.floor(Date.now() / 1000);
  repo.stashes.forEach((s, i) => {
    s.commit.author.time = now - (i + 1) * 26 * 3600;
    s.commit.committer.time = s.commit.author.time;
  });

  // Copie de travail : un fichier en partie indexé, un binaire indexé, des modifications.
  repo.work = [
    workFile('w', 'src/components/CommitGraph.tsx', 'modified', 14, 5, [true, false]),
    workFile('w', 'docs/captures/graphe.png', 'added', 0, 0, true),
    workFile('w', 'public/logo.png', 'modified', 0, 0, false),
    workFile('w', 'src/styles/app.css', 'modified', 22, 9, false),
    workFile('w', 'src/lib/graph.ts', 'modified', 3, 1, false),
    workFile('w', 'notes/todo.md', 'untracked', 9, 0, false),
  ];

  // Le prochain fetch ramène un commit de Léa sur sa branche.
  const seq = ++repo.seq;
  const t = now - 1800;
  const incoming: DemoCommit = {
    id: hexId(rng),
    parents: [repo.remoteBranches.get('origin/feature/pr-checks')!],
    author: { name: lea.name, email: lea.email, time: t },
    committer: { name: lea.name, email: lea.email, time: t },
    summary: 'feat(pull-requests): affiche les checks en attente',
    message: 'feat(pull-requests): affiche les checks en attente\n',
    files: [
      {
        path: 'src/components/PullRequests.tsx',
        oldPath: null,
        status: 'modified',
        additions: 27,
        deletions: 6,
        binary: false,
      },
    ],
    seq,
  };
  repo.incoming = [{ ref: 'origin/feature/pr-checks', commit: incoming }];
  return repo;
}

/** Statistiques d'un fichier de la copie de travail (côté indexé, non indexé, ou tout). */
export function fileChangeOf(file: WorkFile, side: 'staged' | 'unstaged' | 'all'): FileChange {
  const hunks = file.hunks.filter((h) => side === 'all' || h.staged === (side === 'staged'));
  let additions = 0;
  let deletions = 0;
  for (const { hunk } of hunks) {
    for (const l of hunk.lines) {
      if (l.kind === 'add') additions++;
      else if (l.kind === 'del') deletions++;
    }
  }
  const status: ChangeStatus =
    file.status === 'untracked' && side !== 'unstaged' ? 'added' : file.status;
  return {
    path: file.path,
    oldPath: file.oldPath,
    status,
    additions,
    deletions,
    binary: file.binary,
  };
}

/* ── notylus-web : fusion en cours, avec conflits ──────────────────────────── */

type Segment = string[] | { ours: string[]; theirs: string[]; base: string[] };

/** Fichier en conflit à partir de segments communs / divergents. */
export function conflictFile(
  path: string,
  oursLabel: string,
  theirsLabel: string,
  segments: Segment[],
  diff3: boolean,
): ConflictFile {
  const pickSide = (side: 'ours' | 'theirs' | 'base') =>
    segments.flatMap((s) => (Array.isArray(s) ? s : s[side]));
  const current = segments.flatMap((s) =>
    Array.isArray(s)
      ? s
      : [
          `<<<<<<< ${oursLabel}`,
          ...s.ours,
          ...(diff3 ? [`||||||| base`, ...s.base] : []),
          '=======',
          ...s.theirs,
          `>>>>>>> ${theirsLabel}`,
        ],
  );
  const text = (lines: string[]) => lines.join('\n') + '\n';
  return {
    path,
    base: text(pickSide('base')),
    ours: text(pickSide('ours')),
    theirs: text(pickSide('theirs')),
    current: text(current),
    binary: false,
    oursLabel,
    theirsLabel,
  };
}

const NOTYLUS_FILES = [
  'src/editor/Editor.tsx',
  'src/editor/Toolbar.tsx',
  'src/editor/extensions.ts',
  'src/i18n/fr.json',
  'src/i18n/en.json',
  'src/export/pdf.ts',
  'src/sync/client.ts',
  'package.json',
  'README.md',
  'azure-pipelines.yml',
];

export function notylusConflicts(theirsLabel: string): ConflictFile[] {
  return [
    conflictFile(
      'src/editor/Toolbar.tsx',
      'HEAD',
      theirsLabel,
      [
        [
          "import { Bold, Italic, Strikethrough, Table, Underline } from 'lucide-react';",
          "import { ToolbarButton } from './ToolbarButton';",
          '',
          'export function Toolbar({ editor }: ToolbarProps) {',
          '  return (',
          '    <div className="toolbar">',
          '      <ToolbarButton icon={Bold} onClick={() => editor.toggleBold()} />',
          '      <ToolbarButton icon={Italic} onClick={() => editor.toggleItalic()} />',
        ],
        {
          base: [],
          ours: [
            '      <ToolbarButton icon={Underline} onClick={() => editor.toggleUnderline()} />',
            '      <ToolbarButton icon={Strikethrough} onClick={() => editor.toggleStrike()} />',
          ],
          theirs: [
            '      <span className="toolbar-separator" />',
            '      <ToolbarButton icon={Table} onClick={() => editor.insertTable({ rows: 3, cols: 3 })} />',
          ],
        },
        // Conflit d'espaces seulement (indentation) : repérable avec « Ignorer les espaces ».
        {
          base: ['    </div>'],
          ours: ['    </div>'],
          theirs: ['\t\t</div>  '],
        },
        ['  );', '}'],
      ],
      false,
    ),
    conflictFile(
      'src/i18n/fr.json',
      'HEAD',
      theirsLabel,
      [
        ['{', '  "editor.bold": "Gras",', '  "editor.italic": "Italique",'],
        {
          base: ['  "editor.underline": "Souligner",'],
          ours: ['  "editor.underline": "Souligné",', '  "editor.strike": "Barré",'],
          theirs: [
            '  "editor.underline": "Soulignement",',
            '  "editor.table": "Insérer un tableau",',
          ],
        },
        ['  "export.pdf": "Exporter en PDF",'],
        {
          base: ['  "export.title": "Exporter"'],
          ours: ['  "export.title": "Exporter le document"'],
          theirs: ['  "export.title": "Exporter",', '  "table.addRow": "Ajouter une ligne"'],
        },
        ['}'],
      ],
      true,
    ),
  ];
}

export function buildNotylus(): DemoRepo {
  const repo = emptyRepo(`${DEMO_ROOT}/notylus-web`);
  repo.remotes = [
    { name: 'origin', url: 'https://contoso@dev.azure.com/contoso/Notylus/_git/notylus-web' },
  ];
  const b = new HistoryBuilder(repo, 'notylus-web', CONTOSO_AUTHORS);
  const rng = b.rng;
  b.commit(
    'main',
    'chore: initial commit',
    b.changes(['package.json', 'README.md', 'azure-pipelines.yml']),
  );
  while (repo.seq < 60) {
    if (rng() < 0.7) {
      b.commit(
        'main',
        `${pick(rng, ['feat', 'fix', 'refactor', 'chore'])}(editor): ${pick(rng, [...FEAT, ...FIX])}`,
        b.changes([pick(rng, NOTYLUS_FILES), pick(rng, NOTYLUS_FILES)]),
      );
    } else {
      const branch = `feature/${pick(rng, ['export-pdf', 'sync', 'recherche', 'images', 'raccourcis'])}-${repo.seq}`;
      repo.branches.set(branch, b.tip('main'));
      for (let i = int(rng, 2, 4); i > 0; i--)
        b.commit(branch, `feat: ${pick(rng, FEAT)}`, b.changes([pick(rng, NOTYLUS_FILES)]));
      b.merge(
        'main',
        branch,
        `Merged PR ${int(rng, 40, 110)}: ${branch.replace('feature/', '')}`,
        CONTOSO_AUTHORS[1],
      );
      repo.branches.delete(branch);
    }
  }
  const theirs = 'feature/editeur-tables';
  repo.branches.set(theirs, b.tip('main'));
  b.commit(
    theirs,
    'feat(editor): extension de tableaux',
    b.changes(['src/editor/tables.ts', 'src/editor/extensions.ts']),
    { author: CONTOSO_AUTHORS[2] },
  );
  b.commit(
    theirs,
    'feat(editor): bouton « Insérer un tableau »',
    b.changes(['src/editor/Toolbar.tsx']),
    { author: CONTOSO_AUTHORS[2] },
  );
  b.commit(
    theirs,
    'feat(i18n): libellés des tableaux',
    b.changes(['src/i18n/fr.json', 'src/i18n/en.json']),
    { author: CONTOSO_AUTHORS[2] },
  );
  b.commit(theirs, 'chore: dépendance @tiptap/extension-table', b.changes(['package.json']), {
    author: CONTOSO_AUTHORS[2],
  });
  b.commit(
    'main',
    'feat(editor): souligné et barré',
    b.changes(['src/editor/Toolbar.tsx', 'src/i18n/fr.json']),
    { author: { ...ME, weight: 1 } },
  );
  b.commit(
    'main',
    'fix(export): titre du document exporté',
    b.changes(['src/i18n/fr.json', 'src/export/pdf.ts']),
    { author: CONTOSO_AUTHORS[1] },
  );
  repo.remoteBranches.set('origin/main', b.tip('main'));
  repo.remoteBranches.set(`origin/${theirs}`, b.tip(theirs));
  repo.upstreams.set('main', 'origin/main');
  repo.upstreams.set(theirs, `origin/${theirs}`);
  b.finish(120, 5);
  mentionIssues(
    repo,
    [1205, 1206, 1207, 1208, 1209, 1210, 1211, 1212, 1213, 1214],
    (n) => `AB#${n}`,
    3,
  );
  repo.head = { branch: 'main', commit: null };
  repo.op = {
    kind: 'merge',
    theirs: b.tip(theirs),
    oursLabel: 'HEAD',
    theirsLabel: theirs,
    files: notylusConflicts(theirs),
    resolved: new Map(),
    message: `Merge branch '${theirs}'`,
    paths: ['src/editor/tables.ts', 'package.json', 'src/editor/extensions.ts'],
  };
  // Fichiers fusionnés sans conflit, déjà indexés.
  repo.work = [
    workFile('merge', 'src/editor/tables.ts', 'added', 64, 0, true),
    workFile('merge', 'package.json', 'modified', 1, 0, true),
    workFile('merge', 'src/editor/extensions.ts', 'modified', 4, 1, true),
  ];
  return repo;
}

export function buildDotfiles(): DemoRepo {
  const repo = emptyRepo(`${DEMO_ROOT}/dotfiles`);
  repo.remotes = [{ name: 'origin', url: 'https://gitea.example.org/mrbiggleux/dotfiles.git' }];
  const b = new HistoryBuilder(repo, 'dotfiles', [{ ...ME, weight: 1 }]);
  const files = [
    '.zshrc',
    '.gitconfig',
    '.config/nvim/init.lua',
    'install.sh',
    'README.md',
    '.tmux.conf',
  ];
  const msgs = [
    'zsh : alias git (GSN-12)',
    'nvim : thème One Dark',
    'tmux : préfixe Ctrl+A GSN-18',
    'install : liens symboliques [GSN-21]',
    'gitconfig : rebase par défaut au pull',
    'nvim : LSP Rust et TypeScript (GSN-31, GSN-32)',
    'README : instructions',
  ];
  b.commit('main', 'Premier commit', b.changes(files));
  for (let i = 0; i < 24; i++) b.commit('main', pick(b.rng, msgs), b.changes([pick(b.rng, files)]));
  repo.remoteBranches.set('origin/main', b.tip('main'));
  repo.upstreams.set('main', 'origin/main');
  b.finish(280, 30);
  return repo;
}

/** Petit dépôt linéaire (dossier ouvert ou cloné). */
export function buildSmall(path: string, remoteUrl: string | null, count = 6): DemoRepo {
  const repo = emptyRepo(path);
  const b = new HistoryBuilder(repo, path, GITSUNE_AUTHORS);
  b.commit('main', 'chore: initial commit', b.changes(['README.md', '.gitignore']));
  for (let i = 1; i < count; i++) {
    const [scope, ...files] = pick(b.rng, SCOPES);
    b.commit('main', featureMessage(b.rng, scope), b.changes([pick(b.rng, files)]));
  }
  if (remoteUrl) {
    repo.remotes = [{ name: 'origin', url: remoteUrl }];
    repo.remoteBranches.set('origin/main', b.tip('main'));
    repo.upstreams.set('main', 'origin/main');
  }
  b.finish(int(b.rng, 30, 200), int(b.rng, 1, 48));
  return repo;
}

/** Conflit générique (fusion d'une branche « conflict », rebase…). */
export function syntheticConflict(oursLabel: string, theirsLabel: string): ConflictFile[] {
  return [
    conflictFile(
      'src/lib/graph.ts',
      oursLabel,
      theirsLabel,
      [
        [
          'export function layoutGraph(commits: GraphInput[]): Graph {',
          '  const lanes: (string | null)[] = [];',
        ],
        {
          base: ['  let nextColor = 0;'],
          ours: ['  const colors: number[] = [];', '  let nextColor = 0;'],
          theirs: ['  const palette = new Map<string, number>();', '  let colorIndex = 1;'],
        },
        ['  const rows: GraphRow[] = [];', '  return { rows, width: lanes.length };', '}'],
      ],
      true,
    ),
  ];
}

/* ── Comptes, dépôts distants, PR, clés SSH ────────────────────────────────── */

export function initialAccounts(): Account[] {
  return [
    {
      id: 'acc-perso',
      provider: 'github',
      label: 'Perso',
      host: 'github.com',
      username: 'MrBiggleux',
      email: ME.email,
      organization: null,
      sshKeyPath: '/home/demo/.ssh/id_ed25519',
      avatarUrl: null,
      hasToken: true,
      hasSshPassphrase: true,
      isDefault: false,
    },
    {
      id: 'acc-travail',
      provider: 'github',
      label: 'Travail',
      host: 'github.com',
      username: 's.fournier-contoso',
      email: 's.fournier@contoso.example',
      organization: null,
      sshKeyPath: '/home/demo/.ssh/id_ed25519_work',
      avatarUrl: null,
      hasToken: true,
      hasSshPassphrase: false,
      isDefault: false,
    },
    {
      id: 'acc-gitlab',
      provider: 'gitlab',
      label: 'GitLab',
      host: 'gitlab.com',
      username: 'MrBiggleux',
      email: ME.email,
      organization: null,
      sshKeyPath: null,
      avatarUrl: null,
      hasToken: true,
      hasSshPassphrase: false,
      isDefault: false,
    },
    {
      id: 'acc-bitbucket',
      provider: 'bitbucket',
      label: 'Bitbucket',
      host: 'bitbucket.org',
      username: 'mrbiggleux',
      email: ME.email,
      organization: null,
      sshKeyPath: null,
      avatarUrl: null,
      hasToken: true,
      hasSshPassphrase: false,
      isDefault: false,
    },
    {
      id: 'acc-contoso',
      provider: 'azure',
      label: 'Contoso',
      host: 'dev.azure.com',
      username: 's.fournier@contoso.example',
      email: 's.fournier@contoso.example',
      organization: 'contoso',
      auth: 'entra',
      sshKeyPath: null,
      avatarUrl: null,
      hasToken: true,
      hasSshPassphrase: false,
      isDefault: false,
    },
    {
      id: 'acc-tfs',
      provider: 'azure',
      label: 'Serveur interne',
      host: 'devops.contoso.local',
      username: 'CONTOSO\\sfournier',
      email: 's.fournier@contoso.example',
      organization: 'tfs/DefaultCollection',
      auth: 'windows',
      sshKeyPath: null,
      avatarUrl: null,
      hasToken: true,
      hasSshPassphrase: false,
      isDefault: false,
    },
  ];
}

type RepoSeed = [
  name: string,
  description: string,
  language: string | null,
  priv: boolean,
  fork?: boolean,
];

const PERSO_REPOS: RepoSeed[] = [
  [
    'gitsune',
    'Client Git de bureau élégant, multi-comptes et multi-hébergeurs',
    'TypeScript',
    true,
  ],
  [
    'loggy',
    'Lecteur de logs rapide et multiplateforme, avec suivi en temps réel',
    'TypeScript',
    true,
  ],
  ['notylus', 'Notes, documents et carnets manuscrits, en local', 'TypeScript', true],
  ['aura', 'Expérimentations audio en Rust', 'Rust', true],
  ['atrium', 'Portail d’accueil pour mes outils', 'TypeScript', true],
  ['memopass', 'Gestionnaire de mots de passe hors ligne', 'C#', true],
  ['pix-manager', 'Tri et renommage de photos par date', 'C#', true],
  ['chronos', 'Suivi du temps passé par projet', 'C#', true],
  ['home-energy-hub', 'Tableau de bord de consommation électrique', 'Python', true],
  ['dev-homepage', 'Page d’accueil de développeur', 'HTML', false],
  ['sql-schema-comparer', 'Comparaison de schémas SQL Server', 'C#', true],
  ['react-playground', 'Bac à sable pour apprendre React', 'TypeScript', false, true],
];
const TRAVAIL_REPOS: [owner: string, ...seed: RepoSeed][] = [
  ['contoso', 'portail-client', 'Portail client (Angular 20)', 'TypeScript', true],
  ['contoso', 'api-facturation', 'API de facturation (.NET 9)', 'C#', true],
  ['contoso', 'design-system', 'Composants et jetons de design partagés', 'TypeScript', true],
  ['contoso', 'infra-terraform', 'Infrastructure Azure en Terraform', 'HCL', true],
  ['contoso', 'legacy-intranet', 'Intranet historique (AngularJS)', 'JavaScript', true],
  ['contoso', 'mobile-app', 'Application mobile terrain', 'Kotlin', true],
  ['contoso', 'docs-internes', 'Documentation interne des équipes', null, true],
  ['s.fournier-contoso', 'dotnet-playground', 'Essais .NET (fork)', 'C#', false, true],
];
const AZURE_REPOS: [project: string, name: string, description: string][] = [
  ['Notylus', 'notylus-web', 'Interface web de Notylus'],
  ['Notylus', 'notylus-api', 'API de synchronisation'],
  ['Facturation', 'facturation-batch', 'Traitements de nuit'],
  ['Facturation', 'facturation-ui', 'Écrans de facturation'],
  ['Plateforme', 'pipelines-templates', 'Modèles de pipelines YAML'],
  ['Plateforme', 'infra-aks', 'Cluster AKS et chartes Helm'],
  ['Intranet', 'intranet-mvc', 'Back-office ASP.NET MVC'],
  ['Intranet', 'intranet-front', 'Front de l’intranet'],
];

export function remoteReposFor(account: Account): RemoteRepo[] {
  const now = Math.floor(Date.now() / 1000);
  const rng = makeRng(hashString(account.id));
  const ago = (i: number) => now - (i * 4 + int(rng, 0, 3)) * 86400 - int(rng, 0, 80000);
  const github = (
    owner: string,
    [name, description, language, priv, fork]: RepoSeed,
    i: number,
  ): RemoteRepo => ({
    accountId: account.id,
    provider: account.provider,
    fullName: `${owner}/${name}`,
    name,
    owner,
    description,
    httpsUrl: `https://${account.host}/${owner}/${name}.git`,
    sshUrl: `git@${account.host}:${owner}/${name}.git`,
    webUrl: `https://${account.host}/${owner}/${name}`,
    private: priv,
    fork: !!fork,
    defaultBranch: 'main',
    language,
    updatedAt: ago(i),
  });
  if (account.id === 'acc-perso') return PERSO_REPOS.map((r, i) => github('MrBiggleux', r, i));
  if (account.id === 'acc-travail') {
    // Plus les 1 300 dépôts de l'organisation commune (filtre du compte, liste virtualisée).
    const team = TRAVAIL_REPOS.map(([owner, ...r], i) => github(owner, r, i));
    const known = new Set(team.map((r) => r.name));
    const org = (demoOrgRepos(DEMO_ORG)?.repos ?? [])
      .filter((r) => !known.has(r.name))
      .map((r, i) =>
        github(DEMO_ORG, [r.name, '', null, r.private], team.length + Math.floor(i / 20)),
      );
    return [...team, ...org];
  }
  if (account.provider === 'azure') {
    const org = account.organization ?? 'contoso';
    return AZURE_REPOS.map(([project, name, description], i) => ({
      accountId: account.id,
      provider: 'azure',
      fullName: `${project}/${name}`,
      name,
      owner: project,
      description,
      httpsUrl: `https://${org}@dev.azure.com/${org}/${project}/_git/${name}`,
      sshUrl: `git@ssh.dev.azure.com:v3/${org}/${project}/${name}`,
      webUrl: `https://dev.azure.com/${org}/${project}/_git/${name}`,
      private: true,
      fork: false,
      defaultBranch: 'main',
      language: null,
      updatedAt: ago(i),
    }));
  }
  // Compte ajouté depuis l'interface : quelques dépôts génériques.
  return ['outils', 'site-perso', 'scripts', 'notes', 'sandbox'].map((name, i) =>
    github(
      account.username,
      [
        name,
        `Dépôt ${name} de ${account.username}`,
        pick(rng, ['TypeScript', 'Rust', 'C#', null]),
        rng() < 0.5,
      ],
      i,
    ),
  );
}

const reviewer = (name: string, state: ReviewState): Reviewer => ({ name, avatarUrl: null, state });
const run = (name: string, state: CheckState, url: string | null = null): CheckRun => ({
  name,
  state,
  url,
});

export function pullRequestsFor(hosted: HostedRepo): PullRequest[] {
  const now = Math.floor(Date.now() / 1000);
  const h = 3600;
  if (hosted.provider === 'github') {
    const base = `https://github.com/${hosted.owner}/${hosted.name}/pull/`;
    const ci = (state: CheckState, rust: CheckState = state) => [
      run('CI / Interface (lint, types, tests, build)', state, `${base}checks`),
      run('CI / Moteur Rust (fmt, clippy, tests)', rust, `${base}checks`),
      run('CI / Moteur sur windows-latest', state, `${base}checks`),
    ];
    const pr = (
      p: Omit<PullRequest, 'id' | 'url' | 'targetBranch' | 'state' | 'authorAvatar'> & {
        targetBranch?: string;
      },
    ): PullRequest => ({
      ...p,
      id: `PR_${p.number}`,
      url: `${base}${p.number}`,
      targetBranch: p.targetBranch ?? 'develop',
      state: 'open',
      authorAvatar: null,
    });
    return [
      pr({
        number: 50,
        title: 'perf(log): pagination et virtualisation du graphe',
        author: 'MrBiggleux',
        sourceBranch: 'feature/log-pagination',
        draft: false,
        review: 'approved',
        reviewers: [reviewer('camille-rousseau', 'approved'), reviewer('lea-martin', 'commented')],
        checks: 'pending',
        checkRuns: [
          ...ci('success'),
          run('CI / Moteur sur macos-latest', 'pending'),
          run('CodeQL', 'success'),
          run('Analyse des dépendances', 'neutral'),
          run('Bundle Windows', 'pending'),
          run('Bundle macOS', 'pending'),
          run('Bundle Linux', 'success'),
          run('Lighthouse', 'neutral'),
          run('Couverture', 'success'),
          run('Titre de PR', 'success'),
        ],
        comments: 7,
        additions: 412,
        deletions: 138,
        createdAt: now - 30 * h,
        updatedAt: now - 20 * 60,
      }),
      // Pile de trois PR (chacune vise la branche de la précédente).
      pr({
        number: 51,
        title: 'refactor(moteur): isoler la résolution des identifiants',
        author: 'MrBiggleux',
        sourceBranch: 'feature/stack-credentials',
        draft: false,
        review: 'approved',
        reviewers: [reviewer('camille-rousseau', 'approved')],
        checks: 'success',
        checkRuns: ci('success'),
        comments: 3,
        additions: 184,
        deletions: 96,
        createdAt: now - 28 * h,
        updatedAt: now - 2 * h,
      }),
      pr({
        number: 52,
        title: 'feat(accounts): jeton par compte dans le trousseau',
        author: 'MrBiggleux',
        sourceBranch: 'feature/stack-keyring',
        targetBranch: 'feature/stack-credentials',
        draft: false,
        review: 'approved',
        reviewers: [reviewer('lea-martin', 'approved')],
        checks: 'pending',
        checkRuns: ci('success', 'pending'),
        comments: 1,
        additions: 142,
        deletions: 18,
        createdAt: now - 26 * h,
        updatedAt: now - 70 * 60,
      }),
      pr({
        number: 53,
        title: 'feat(ssh): clé SSH dédiée à chaque compte',
        author: 'MrBiggleux',
        sourceBranch: 'feature/stack-ssh',
        targetBranch: 'feature/stack-keyring',
        draft: false,
        review: 'review-required',
        reviewers: [reviewer('julien-dupont', 'review-required')],
        checks: 'success',
        checkRuns: ci('success'),
        comments: 0,
        additions: 97,
        deletions: 11,
        createdAt: now - 20 * h,
        updatedAt: now - 30 * 60,
      }),
      pr({
        number: 49,
        title: 'docs: guide des raccourcis clavier',
        author: 'nadia-benali',
        sourceBranch: 'docs/raccourcis',
        draft: false,
        review: 'commented',
        reviewers: [reviewer('MrBiggleux', 'commented')],
        checks: 'success',
        checkRuns: ci('success'),
        comments: 2,
        additions: 86,
        deletions: 3,
        createdAt: now - 52 * h,
        updatedAt: now - 5 * h,
      }),
      pr({
        number: 48,
        title: 'feat(accounts): connexion GitHub par device flow',
        author: 'MrBiggleux',
        sourceBranch: 'feature/device-flow',
        draft: true,
        review: 'none',
        reviewers: [],
        checks: 'none',
        checkRuns: [],
        comments: 0,
        additions: 233,
        deletions: 12,
        createdAt: now - 70 * h,
        updatedAt: now - 26 * h,
      }),
      pr({
        number: 47,
        title: 'fix(push): force-with-lease sur les branches suivies',
        author: 'julien-dupont',
        sourceBranch: 'fix/force-with-lease',
        draft: false,
        review: 'review-required',
        reviewers: [reviewer('MrBiggleux', 'review-required')],
        checks: 'pending',
        checkRuns: [
          run('CI / Interface (lint, types, tests, build)', 'success'),
          run('CI / Moteur Rust (fmt, clippy, tests)', 'pending'),
          run('CI / Moteur sur windows-latest', 'pending'),
        ],
        comments: 1,
        additions: 41,
        deletions: 9,
        createdAt: now - 6 * h,
        updatedAt: now - 40 * 60,
      }),
      pr({
        number: 45,
        title: 'feat(conflicts): assistant de résolution à trois volets',
        author: 'lea-martin',
        sourceBranch: 'feature/pr-checks',
        draft: false,
        review: 'changes-requested',
        reviewers: [
          reviewer('MrBiggleux', 'changes-requested'),
          reviewer('camille-rousseau', 'approved'),
        ],
        checks: 'failure',
        checkRuns: ci('success', 'failure'),
        comments: 12,
        additions: 655,
        deletions: 201,
        createdAt: now - 6 * 24 * h,
        updatedAt: now - 3 * h,
      }),
      pr({
        number: 42,
        title: 'feat(graph): couleurs de branches et voies compactes',
        author: 'camille-rousseau',
        sourceBranch: 'feature/onglets-groupes',
        draft: false,
        review: 'approved',
        reviewers: [reviewer('MrBiggleux', 'approved'), reviewer('julien-dupont', 'approved')],
        checks: 'success',
        checkRuns: ci('success'),
        comments: 4,
        additions: 198,
        deletions: 77,
        createdAt: now - 9 * 24 * h,
        updatedAt: now - 9 * h,
      }),
    ];
  }
  if (hosted.provider === 'azure') {
    const base = `${hosted.webUrl}/pullrequest/`;
    return [
      {
        id: '118',
        number: 118,
        title: 'Éditeur : insertion de tableaux',
        author: 'Inès Morel',
        authorAvatar: null,
        sourceBranch: 'feature/editeur-tables',
        targetBranch: 'main',
        url: `${base}118`,
        draft: false,
        state: 'open',
        review: 'review-required',
        reviewers: [
          reviewer('Thomas Girard', 'review-required'),
          reviewer('MrBiggleux', 'commented'),
        ],
        checks: 'pending',
        checkRuns: [run('Build notylus-web (CI)', 'success'), run('Couverture de code', 'pending')],
        comments: 3,
        additions: null,
        deletions: null,
        createdAt: now - 3 * 24 * h,
        updatedAt: now - 2 * h,
      },
      {
        id: '121',
        number: 121,
        title: 'Correctif : export PDF des images',
        author: 'Thomas Girard',
        authorAvatar: null,
        sourceBranch: 'fix/export-images',
        targetBranch: 'main',
        url: `${base}121`,
        draft: false,
        state: 'open',
        review: 'approved',
        reviewers: [reviewer('MrBiggleux', 'approved'), reviewer('Inès Morel', 'approved')],
        checks: 'success',
        checkRuns: [run('Build notylus-web (CI)', 'success')],
        comments: 1,
        additions: null,
        deletions: null,
        createdAt: now - 26 * h,
        updatedAt: now - 7 * h,
      },
    ];
  }
  if (hosted.provider === 'gitlab') {
    const base = `${hosted.webUrl}/-/merge_requests/`;
    const pipeline = (state: CheckState) => [run('Pipeline (lint, aperçus)', state)];
    return [
      {
        id: 'MR_9',
        number: 9,
        title: 'fix(nord): contraste des commentaires',
        author: 'julien.dupont',
        authorAvatar: null,
        sourceBranch: 'fix/nord-commentaires',
        targetBranch: 'main',
        url: `${base}9`,
        draft: false,
        state: 'open',
        review: 'review-required',
        reviewers: [reviewer('MrBiggleux', 'review-required')],
        checks: 'success',
        checkRuns: pipeline('success'),
        comments: 3,
        additions: 14,
        deletions: 6,
        createdAt: now - 2 * 24 * h,
        updatedAt: now - 4 * h,
      },
      {
        id: 'MR_8',
        number: 8,
        title: 'feat(export): thèmes VS Code',
        author: 'camille.rousseau',
        authorAvatar: null,
        sourceBranch: 'feature/export-vscode',
        targetBranch: 'main',
        url: `${base}8`,
        draft: true,
        state: 'open',
        review: 'none',
        reviewers: [],
        checks: 'pending',
        checkRuns: pipeline('pending'),
        comments: 0,
        additions: 128,
        deletions: 2,
        createdAt: now - 5 * 24 * h,
        updatedAt: now - 30 * h,
      },
    ];
  }
  return [];
}

export function sshKey(rng: Rng, path: string, comment: string): SshKey {
  return {
    path,
    publicKey: `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI${base64Noise(rng, 43)} ${comment}`,
    kind: 'ed25519',
    comment,
    fingerprint: `SHA256:${base64Noise(rng, 43)}`,
  };
}

export function initialSshKeys(): SshKey[] {
  const rng = makeRng(hashString('ssh'));
  return [
    sshKey(rng, '/home/demo/.ssh/id_ed25519', ME.email),
    sshKey(rng, '/home/demo/.ssh/id_ed25519_work', 's.fournier@contoso.example'),
  ];
}
