/**
 * Transfert des réglages vers une autre machine : format du fichier exporté et fonctions
 * pures (lecture, réécriture des chemins, fusion), testées seules. La collecte et
 * l'application, qui touchent aux stores et au moteur, sont dans `settingsTransferIO.ts`.
 *
 * Le fichier n'emporte aucun secret : jetons, phrases de passe et clés d'API restent dans le
 * trousseau du système et se saisissent de nouveau après l'import.
 */
import type { RecentRepo } from '../store/recent';
import type { RepoLabel } from '../store/repoLabels';
import type { TabGroup } from '../store/tabGroups';
import type { GraphScope } from '../store/graphScope';
import type {
  ProviderKind,
  Registry,
  RepoSettings,
  SkillTarget,
  SourceChannel,
  SourceKind,
  UpdatePolicy,
} from './types';

export const TRANSFER_FORMAT = 'gitsune-settings';
export const TRANSFER_VERSION = 1;

/** Parties du fichier, choisies à l'export comme à l'import. */
export const TRANSFER_SECTIONS = [
  'preferences',
  'accounts',
  'workspace',
  'repoSettings',
  'hooks',
] as const;
export type TransferSection = (typeof TRANSFER_SECTIONS)[number];

export type Platform = 'windows' | 'macos' | 'linux';

/** Compte sans aucun secret (le jeton se saisit de nouveau sur la nouvelle machine). */
export interface ExportedAccount {
  id: string;
  provider: ProviderKind;
  label: string;
  host: string;
  username: string;
  email: string | null;
  organization: string | null;
  /** Filtre des noms de dépôts (absent des exports plus anciens). */
  repoFilter?: string | null;
  sshKeyPath: string | null;
  isDefault: boolean;
}

export interface ExportedRepo {
  path: string;
  /** `origin` d'abord : c'est lui qui sert à recloner. */
  remotes: { name: string; url: string }[];
  branch: string | null;
}

export interface ExportedRepoSettings {
  path: string;
  settings: RepoSettings;
  inherit: boolean;
}

export interface ExportedSource {
  kind: SourceKind;
  location: string;
  name: string;
  channel: SourceChannel;
  branch: string | null;
  policy: UpdatePolicy;
  accountId: string | null;
  targets: SkillTarget[];
  excluded: string[];
}

export interface SettingsFile {
  format: typeof TRANSFER_FORMAT;
  version: number;
  /** Date de l'export (ms). */
  exportedAt: number;
  appVersion: string;
  platform: Platform;
  /** Dossier personnel de la machine d'origine : base de la réécriture des chemins. */
  home: string | null;
  preferences?: {
    /** Réglages de l'application (Réglages › Apparence, Git, IA…). */
    settings: Record<string, unknown>;
    layout?: { sizes: Record<string, number>; hidden: Record<string, boolean> };
    /** Dépôts pour lesquels ne plus proposer les hooks fournis. */
    neverAskHooks: string[];
  };
  accounts?: {
    accounts: ExportedAccount[];
    /** Comptes choisis par dépôt (chemin → identifiants de `accounts`). */
    repoAccounts: Record<string, string[]>;
    /** Compte choisi pour un remote précis (chemin → remote → compte). */
    remoteAccounts?: Record<string, Record<string, string>>;
    /** Compte choisi pour un sous-module (chemin → sous-module → compte). */
    submoduleAccounts?: Record<string, Record<string, string>>;
  };
  workspace?: {
    /** Récents, noms d'onglet, étiquettes et espaces de travail (comme le registre). */
    registry: Registry;
    /** Onglets ouverts, dans l'ordre, et leurs groupes. */
    tabs: { path: string; group: string | null }[];
    groups: TabGroup[];
    graphScopes: Record<string, GraphScope>;
    repos: ExportedRepo[];
  };
  repoSettings?: {
    common: RepoSettings;
    workspaces: { root: string; settings: RepoSettings }[];
    repos: ExportedRepoSettings[];
  };
  hooks?: {
    /** Dossier des hooks globaux (`core.hooksPath`), `null` : aucun. */
    dir: string | null;
    /** Dossier fourni par une source partagée : son emplacement (sinon `null`). */
    fromSource: string | null;
    scripts: { name: string; content: string; enabled: boolean }[];
    sources: ExportedSource[];
  };
}

/** Fichier refusé : pas un export de Gitsune, ou d'une version plus récente. */
export class TransferError extends Error {
  constructor(readonly code: 'invalid' | 'newer') {
    super(code);
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lit un fichier exporté ; lève `TransferError` s'il n'est pas utilisable. */
export function parseSettingsFile(text: string): SettingsFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new TransferError('invalid');
  }
  if (!isObject(data) || data.format !== TRANSFER_FORMAT || typeof data.version !== 'number')
    throw new TransferError('invalid');
  if (data.version > TRANSFER_VERSION) throw new TransferError('newer');
  const file = data as unknown as SettingsFile;
  // Parties mal formées : ignorées plutôt que d'échouer au milieu de l'import.
  const valid: Record<TransferSection, (v: Record<string, unknown>) => boolean> = {
    preferences: (v) => isObject(v.settings),
    accounts: (v) => Array.isArray(v.accounts),
    workspace: (v) => isObject(v.registry) && Array.isArray(v.repos),
    repoSettings: (v) => Array.isArray(v.repos) && Array.isArray(v.workspaces),
    hooks: (v) => Array.isArray(v.scripts) && Array.isArray(v.sources),
  };
  for (const section of TRANSFER_SECTIONS) {
    const value: unknown = file[section];
    if (value !== undefined && !(isObject(value) && valid[section](value))) delete file[section];
  }
  return file;
}

/** Parties présentes dans un fichier. */
export const sectionsOf = (file: SettingsFile) =>
  TRANSFER_SECTIONS.filter((section) => file[section] !== undefined);

/** Nombre d'éléments de chaque partie (aperçu avant l'import). */
export function sectionCounts(file: SettingsFile): Partial<Record<TransferSection, number>> {
  return {
    ...(file.preferences && { preferences: Object.keys(file.preferences.settings).length }),
    ...(file.accounts && { accounts: file.accounts.accounts.length }),
    ...(file.workspace && { workspace: file.workspace.repos.length }),
    ...(file.repoSettings && {
      repoSettings: file.repoSettings.repos.length + file.repoSettings.workspaces.length + 1,
    }),
    ...(file.hooks && { hooks: file.hooks.scripts.length + file.hooks.sources.length }),
  };
}

/** Élément d'un import qui lance un programme ou du code, ou qui envoie des données. */
export interface RunnableItem {
  section: TransferSection;
  kind:
    | 'hook'
    | 'hooksDir'
    | 'source'
    | 'terminal'
    | 'mergeTool'
    | 'aiUrl'
    | 'aiCompatibleUrl'
    | 'signing';
  /** Nom (hook, source, dépôt) ou vide. */
  name: string;
  /** Commande, chemin, URL ou contenu du script. */
  detail: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

/**
 * Ce que l'import ferait exécuter ou envoyer, à montrer avant de l'appliquer : un fichier
 * de réglages reçu d'un collègue peut installer des hooks (lancés à chaque commit), des
 * sources partagées, des programmes (terminal, outil de fusion, signature), une adresse
 * d'IA locale qui recevrait les diffs, ou un point d'accès compatible OpenAI qui recevrait
 * aussi la clé du trousseau.
 */
export function runnableItems(file: SettingsFile, platform: Platform): RunnableItem[] {
  const out: RunnableItem[] = [];
  const settings = file.preferences ? preferencesToApply(file, platform).settings : {};
  const terminal = settings.terminalCommand;
  if (typeof terminal === 'string' && terminal.trim())
    out.push({ section: 'preferences', kind: 'terminal', name: '', detail: terminal });
  const tool = settings.mergeTool as { name?: unknown; path?: unknown } | null | undefined;
  if (tool && typeof tool.path === 'string' && tool.path)
    out.push({
      section: 'preferences',
      kind: 'mergeTool',
      name: typeof tool.name === 'string' ? tool.name : '',
      detail: tool.path,
    });
  const ai = settings.aiLocalUrl;
  if (typeof ai === 'string' && ai.trim()) {
    if (!LOCAL_HOSTS.has(hostOf(ai)))
      out.push({ section: 'preferences', kind: 'aiUrl', name: '', detail: ai });
  }
  const compatible = settings.aiCompatibleUrl;
  if (typeof compatible === 'string' && compatible.trim()) {
    if (!LOCAL_HOSTS.has(hostOf(compatible)))
      out.push({ section: 'preferences', kind: 'aiCompatibleUrl', name: '', detail: compatible });
  }
  if (file.repoSettings) {
    const { common, workspaces, repos } = file.repoSettings;
    const all = [
      { name: '', settings: common },
      ...workspaces.map((w) => ({ name: w.root, settings: w.settings })),
      ...repos.map((r) => ({ name: r.path, settings: r.settings })),
    ];
    for (const { name, settings } of all)
      if (settings.signing?.program)
        out.push({
          section: 'repoSettings',
          kind: 'signing',
          name,
          detail: settings.signing.program,
        });
  }
  if (file.hooks) {
    const h = file.hooks;
    for (const source of h.sources)
      out.push({ section: 'hooks', kind: 'source', name: source.name, detail: source.location });
    if (!h.fromSource && h.dir && h.scripts.length)
      out.push({ section: 'hooks', kind: 'hooksDir', name: '', detail: h.dir });
    if (!h.fromSource)
      for (const script of h.scripts)
        out.push({ section: 'hooks', kind: 'hook', name: script.name, detail: script.content });
  }
  return out;
}

/* ── Chemins ────────────────────────────────────────────────────────────────── */

/** Dossier d'origine → dossier de destination (le plus long préfixe l'emporte). */
export interface PathMapping {
  from: string;
  to: string;
}

const windowsLike = (path: string) => /^[A-Za-z]:/.test(path) || path.startsWith('\\\\');
/** Barres obliques, sans la dernière : `C:\Dev\` → `C:/Dev`. */
const slashes = (path: string) => path.replace(/\\/g, '/').replace(/(.)\/+$/, '$1');

/** `path` est `root` ou se trouve dessous (casse ignorée pour un chemin Windows). */
export function isUnder(path: string, root: string): boolean {
  const ci = windowsLike(root) || windowsLike(path);
  const p = ci ? slashes(path).toLowerCase() : slashes(path);
  const r = ci ? slashes(root).toLowerCase() : slashes(root);
  return !!r && (p === r || p.startsWith(r.endsWith('/') ? r : `${r}/`));
}

/**
 * Chemin réécrit d'après les correspondances (celle du plus long dossier d'origine), avec
 * les séparateurs de la destination ; inchangé si aucune ne s'applique.
 */
export function remapPath(path: string, mappings: PathMapping[]): string {
  let best: PathMapping | null = null;
  for (const m of mappings) {
    if (!m.from.trim() || !m.to.trim() || !isUnder(path, m.from)) continue;
    if (!best || slashes(m.from).length > slashes(best.from).length) best = m;
  }
  if (!best) return path;
  const rest = slashes(path).slice(slashes(best.from).replace(/\/$/, '').length);
  const to = best.to.replace(/[\\/]+$/, '');
  const backslash = best.to.includes('\\') || windowsLike(best.to);
  return to + (backslash ? rest.replace(/\//g, '\\') : rest) || (backslash ? '\\' : '/');
}

/** Dossier parent et dernier élément d'un chemin, quels que soient ses séparateurs. */
export function splitPath(path: string): { parent: string; name: string } {
  const clean = path.replace(/[\\/]+$/, '');
  const i = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'));
  return i < 0
    ? { parent: '', name: clean }
    : { parent: clean.slice(0, i) || clean.slice(0, 1), name: clean.slice(i + 1) };
}

const joinPath = (parent: string, name: string) => {
  const sep = parent.includes('\\') || windowsLike(parent) ? '\\' : '/';
  return parent.replace(/[\\/]+$/, '') + sep + name;
};

/** Chemins des dépôts connus du fichier (espace de travail, paramètres, comptes). */
export function repoPaths(file: SettingsFile): string[] {
  return [
    ...new Set([
      ...(file.workspace?.registry.repos.map((r) => r.path) ?? []),
      ...(file.workspace?.repos.map((r) => r.path) ?? []),
      ...(file.repoSettings?.repos.map((r) => r.path) ?? []),
    ]),
  ];
}

/**
 * Dossiers à faire correspondre, proposés à l'import : le dossier personnel, puis les
 * espaces de travail et les dossiers des dépôts qui n'y sont pas (sans doublon emboîté),
 * avec une destination par défaut : même place sous le nouveau dossier personnel, ou même
 * nom sous celui-ci pour un dossier hors du dossier personnel d'un autre système.
 */
export function defaultMappings(
  file: SettingsFile,
  home: string,
  platform: Platform,
): PathMapping[] {
  const homeMapping: PathMapping[] = file.home ? [{ from: file.home, to: home }] : [];
  const workspaces = file.workspace?.registry.workspaces ?? [];
  const loose = repoPaths(file)
    .filter((path) => !workspaces.some((w) => isUnder(path, w)))
    .map((path) => splitPath(path).parent)
    .filter(Boolean);
  const roots: string[] = [];
  for (const root of [...workspaces, ...loose].sort((a, b) => a.length - b.length)) {
    if (!roots.some((r) => isUnder(root, r))) roots.push(root);
  }
  const target = (root: string) => {
    if (file.home && isUnder(root, file.home)) return remapPath(root, homeMapping);
    // Lecteur Windows (`D:`) : un dossier `D` sous le dossier personnel.
    const name = splitPath(root).name.replace(/:$/, '');
    return file.platform === platform ? root : joinPath(home, name);
  };
  return [...homeMapping, ...roots.map((root) => ({ from: root, to: target(root) }))];
}

/** Copie du fichier dont tous les chemins sont réécrits. */
export function remapFile(file: SettingsFile, mappings: PathMapping[]): SettingsFile {
  const map = (path: string) => remapPath(path, mappings);
  const mapOptional = (path: string | null) => (path ? map(path) : path);
  const mapKeys = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).map(([k, v]) => [map(k), v]));
  const mapRules = (s: RepoSettings): RepoSettings => ({
    ...s,
    template: mapOptional(s.template),
    signing: { ...s.signing, key: mapOptional(s.signing.key) },
  });
  const out: SettingsFile = structuredClone(file);
  if (out.preferences) {
    const settings = out.preferences.settings;
    if (typeof settings.cloneDir === 'string' && settings.cloneDir)
      settings.cloneDir = map(settings.cloneDir);
    const tool = settings.mergeTool as { path?: unknown } | null | undefined;
    if (tool && typeof tool.path === 'string') tool.path = map(tool.path);
    out.preferences.neverAskHooks = out.preferences.neverAskHooks.map(map);
  }
  if (out.accounts) {
    out.accounts.accounts = out.accounts.accounts.map((a) => ({
      ...a,
      sshKeyPath: mapOptional(a.sshKeyPath),
    }));
    out.accounts.repoAccounts = mapKeys(out.accounts.repoAccounts);
    if (out.accounts.remoteAccounts)
      out.accounts.remoteAccounts = mapKeys(out.accounts.remoteAccounts);
    if (out.accounts.submoduleAccounts)
      out.accounts.submoduleAccounts = mapKeys(out.accounts.submoduleAccounts);
  }
  if (out.workspace) {
    const w = out.workspace;
    w.registry = {
      ...w.registry,
      repos: w.registry.repos.map((r) => ({ ...r, path: map(r.path) })),
      workspaces: w.registry.workspaces.map(map),
    };
    w.tabs = w.tabs.map((tab) => ({ ...tab, path: map(tab.path) }));
    w.graphScopes = mapKeys(w.graphScopes);
    w.repos = w.repos.map((r) => ({ ...r, path: map(r.path) }));
  }
  if (out.repoSettings) {
    const r = out.repoSettings;
    r.common = mapRules(r.common);
    r.workspaces = r.workspaces.map((w) => ({ root: map(w.root), settings: mapRules(w.settings) }));
    r.repos = r.repos.map((repo) => ({
      ...repo,
      path: map(repo.path),
      settings: mapRules(repo.settings),
    }));
  }
  if (out.hooks) {
    out.hooks.dir = mapOptional(out.hooks.dir);
    out.hooks.sources = out.hooks.sources.map((s) =>
      s.kind === 'folder' ? { ...s, location: map(s.location) } : s,
    );
  }
  return out;
}

/** Réglages propres à un système (programmes) : laissés de côté d'un système à l'autre. */
export const MACHINE_SETTINGS = [
  'mergeTool',
  'terminalCommand',
  'terminalProfile',
  'scriptProfiles',
] as const;
export type MachineSetting = (typeof MACHINE_SETTINGS)[number];

/** Réglages de l'application à appliquer (sans ceux d'un autre système). */
export function preferencesToApply(
  file: SettingsFile,
  platform: Platform,
): { settings: Record<string, unknown>; skipped: string[] } {
  const settings = { ...(file.preferences?.settings ?? {}) };
  const skipped: string[] = [];
  if (file.platform !== platform) {
    for (const key of MACHINE_SETTINGS) {
      const value = settings[key];
      const empty =
        value === undefined ||
        value === null ||
        value === '' ||
        (typeof value === 'object' && Object.keys(value).length === 0);
      if (!empty) skipped.push(key);
      delete settings[key];
    }
  }
  return { settings, skipped };
}

/* ── Fusion avec ce qui existe déjà ─────────────────────────────────────────── */

/** Récents réunis : la date la plus récente et le plus d'ouvertures de chaque côté. */
export function mergeRecents(current: RecentRepo[], imported: RecentRepo[]): RecentRepo[] {
  const byPath = new Map(current.map((r) => [r.path, r]));
  for (const r of imported) {
    const old = byPath.get(r.path);
    byPath.set(
      r.path,
      old
        ? {
            ...old,
            lastOpened: Math.max(old.lastOpened, r.lastOpened),
            opens: Math.max(old.opens, r.opens),
            pinned: old.pinned || r.pinned,
          }
        : r,
    );
  }
  return [...byPath.values()].sort((a, b) => b.lastOpened - a.lastOpened);
}

/**
 * Étiquettes réunies par nom (une étiquette importée qui existe déjà garde l'identifiant
 * local) et dépôts étiquetés ; renvoie aussi la correspondance des identifiants.
 */
export function mergeLabels(
  current: { labels: RepoLabel[]; assignments: Record<string, string[]> },
  imported: { labels: RepoLabel[]; assignments: Record<string, string[]> },
  newId: () => string,
): { labels: RepoLabel[]; assignments: Record<string, string[]>; ids: Map<string, string> } {
  const labels = [...current.labels];
  const ids = new Map<string, string>();
  for (const label of imported.labels) {
    const same = labels.find((l) => l.name.toLowerCase() === label.name.toLowerCase());
    if (same) ids.set(label.id, same.id);
    else {
      const id = labels.some((l) => l.id === label.id) ? newId() : label.id;
      labels.push({ ...label, id });
      ids.set(label.id, id);
    }
  }
  const assignments = { ...current.assignments };
  for (const [path, labelIds] of Object.entries(imported.assignments)) {
    const mapped = labelIds.flatMap((id) => (ids.has(id) ? [ids.get(id)!] : []));
    assignments[path] = [...new Set([...(assignments[path] ?? []), ...mapped])];
  }
  return { labels, assignments, ids };
}

/** Dépôt à recloner : absent de la machine, mais connu par son remote. */
export interface MissingRepo {
  path: string;
  url: string;
  branch: string | null;
  settings: ExportedRepoSettings | null;
}

/** Dépôts du fichier absents (`exists` : chemins trouvés) et recloniables. */
export function missingRepos(file: SettingsFile, exists: Set<string>): MissingRepo[] {
  const settings = new Map((file.repoSettings?.repos ?? []).map((r) => [r.path, r]));
  return (file.workspace?.repos ?? []).flatMap((repo) => {
    const url = repo.remotes[0]?.url;
    if (exists.has(repo.path) || !url) return [];
    return [
      { path: repo.path, url, branch: repo.branch, settings: settings.get(repo.path) ?? null },
    ];
  });
}

/** Nom du fichier proposé à l'export : `gitsune-reglages-2026-10-26.json`. */
export const exportFileName = (date = new Date()) =>
  `gitsune-reglages-${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}.json`;
