/**
 * Transfert des réglages : collecte (export) et application (import), à travers les stores
 * et le moteur. Le format et les fonctions pures sont dans `settingsTransfer.ts`.
 *
 * L'import réunit plutôt qu'il ne remplace : comptes reconnus par hôte et identifiant,
 * récents, étiquettes et espaces ajoutés à ceux de la machine ; les préférences, les règles
 * et les paramètres des dépôts importés remplacent ceux qui existent.
 */
import { t } from '../i18n';
import { useAccounts, sameHost } from '../store/accounts';
import { useGraphScope } from '../store/graphScope';
import { useHooks } from '../store/hooks';
import { useLayout } from '../store/layout';
import { repoName, useRecent } from '../store/recent';
import { useRepoIcons } from '../store/repoIcons';
import { fromRegistry, registrySource, toRegistry } from '../store/registry';
import { useRepoLabels } from '../store/repoLabels';
import { useSettings } from '../store/settings';
import { useTabs, type RepoTab } from '../store/tabs';
import type { TabGroup } from '../store/tabGroups';
import { errorText, withProgress } from '../store/toasts';
import { useWorkspaces, workspaceRepos } from '../store/workspaces';
import { backend } from './backend';
import { isWindows } from './platform';
import { isEmptyRules } from './ruleLevels';
import {
  mergeLabels,
  mergeRecents,
  missingRepos,
  preferencesToApply,
  splitPath,
  TRANSFER_FORMAT,
  TRANSFER_VERSION,
  type MissingRepo,
  type Platform,
  type SettingsFile,
  type TransferSection,
} from './settingsTransfer';
import { isMac } from './shortcuts';
import { APP_VERSION } from './releaseNotes';

export const currentPlatform = (): Platform => (isWindows ? 'windows' : isMac ? 'macos' : 'linux');

const workspaceRoots = () => useWorkspaces.getState().workspaces.map((w) => w.path);

/* ── Export ─────────────────────────────────────────────────────────────────── */

/** Réglages de l'application, sans les fonctions du store. */
function preferences() {
  const settings = Object.fromEntries(
    Object.entries(useSettings.getState()).filter(([, v]) => typeof v !== 'function'),
  );
  const { sizes, hidden } = useLayout.getState();
  return {
    settings,
    layout: { sizes, hidden },
    neverAskHooks: Object.keys(useHooks.getState().neverAsk),
  };
}

/** Contenu du fichier d'export pour les parties choisies. */
export async function collectSettings(sections: TransferSection[]): Promise<SettingsFile> {
  const wanted = new Set(sections);
  const home = await backend.homeDir().catch(() => null);
  const file: SettingsFile = {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    exportedAt: Date.now(),
    appVersion: APP_VERSION,
    platform: currentPlatform(),
    home,
  };
  if (wanted.has('preferences')) file.preferences = preferences();

  if (wanted.has('accounts')) {
    const accounts = await backend.accounts();
    file.accounts = {
      accounts: accounts.map((a) => ({
        id: a.id,
        provider: a.provider,
        label: a.label,
        host: a.host,
        username: a.username,
        email: a.email,
        organization: a.organization,
        repoFilter: a.repoFilter ?? null,
        sshKeyPath: a.sshKeyPath,
        isDefault: a.isDefault,
      })),
      repoAccounts: useAccounts.getState().repoAccounts,
      remoteAccounts: useAccounts.getState().remoteAccounts,
      submoduleAccounts: useAccounts.getState().submoduleAccounts,
    };
  }

  // Dépôts connus : un seul passage dans le moteur pour leurs remotes et leurs paramètres.
  const registry = toRegistry(registrySource(), Date.now());
  const { tabs, groups } = useTabs.getState();
  // Récents, onglets et dépôts trouvés dans les espaces de travail (même jamais ouverts).
  const paths = [
    ...new Set([
      ...registry.repos.map((r) => r.path),
      ...tabs.map((t) => t.path),
      ...workspaceRepos(useWorkspaces.getState()).map((r) => r.path),
    ]),
  ];
  const snapshots =
    wanted.has('workspace') || wanted.has('repoSettings')
      ? (await backend.repoSnapshots(paths)).filter((s) => s.exists)
      : [];

  if (wanted.has('workspace')) {
    file.workspace = {
      registry: { ...registry, repos: registry.repos.map(({ id: _id, ...repo }) => repo) },
      tabs: tabs.map((tab) => ({ path: tab.path, group: tab.groupId ?? null })),
      groups,
      graphScopes: useGraphScope.getState().scopes,
      repos: snapshots.map(({ path, remotes, branch }) => ({ path, remotes, branch })),
    };
  }

  if (wanted.has('repoSettings')) {
    const roots = workspaceRoots();
    const [common, ...workspaces] = await Promise.all([
      backend.commonRules(),
      ...roots.map((root) => backend.workspaceRules(root)),
    ]);
    file.repoSettings = {
      common,
      workspaces: roots
        .map((root, i) => ({ root, settings: workspaces[i] }))
        .filter((w) => !isEmptyRules(w.settings)),
      repos: snapshots.flatMap(({ path, settings, inherit }) =>
        settings && (!isEmptyRules(settings) || !inherit) ? [{ path, settings, inherit }] : [],
      ),
    };
  }

  if (wanted.has('hooks')) {
    const [hooks, sources] = await Promise.all([backend.globalHooksInfo(), backend.sourcesInfo()]);
    const fromSource = hooks.source
      ? (sources.sources.find((s) => s.id === hooks.source)?.location ?? null)
      : null;
    // Hooks d'une source : la source les rapporte ; sinon leurs scripts voyagent avec.
    const scripts = fromSource
      ? []
      : await Promise.all(
          hooks.hooks.map(async (h) => ({
            name: h.name,
            content: await backend.readGlobalHook(h.name),
            enabled: h.enabled,
          })),
        );
    file.hooks = {
      dir: hooks.dir,
      fromSource,
      scripts,
      sources: sources.sources.map((s) => ({
        kind: s.kind,
        location: s.location,
        name: s.name,
        channel: s.channel,
        branch: s.branch,
        policy: s.policy,
        accountId: s.accountId,
        targets: s.targets,
        excluded: s.excluded,
      })),
    };
  }
  return file;
}

/* ── Import ─────────────────────────────────────────────────────────────────── */

export interface ImportReport {
  /** Comptes créés (libellés) : leur jeton est à saisir dans Réglages › Comptes. */
  accountsAdded: string[];
  /** Comptes déjà présents sur la machine (même hôte, même identifiant). */
  accountsKept: number;
  /** Réglages d'un autre système laissés de côté. */
  skippedSettings: string[];
  repoSettingsApplied: number;
  sourcesAdded: number;
  hooksWritten: number;
  /** Dépôts absents de la machine, à recloner. */
  missing: MissingRepo[];
  errors: { section: TransferSection; message: string }[];
}

/** Ajoute les onglets des dépôts présents (`exists`) qui ne sont pas déjà ouverts. */
export function restoreTabs(file: SettingsFile, exists: (path: string) => boolean) {
  const w = file.workspace;
  if (!w) return;
  useTabs.setState((s) => {
    const open = new Set(s.tabs.map((tab) => tab.path));
    const added = w.tabs.filter((tab) => exists(tab.path) && !open.has(tab.path));
    if (!added.length) return s;
    // Groupes reconnus par nom et couleur ; les autres sont recréés.
    const groups: TabGroup[] = [...s.groups];
    const groupIds = new Map<string, string>();
    for (const group of w.groups) {
      if (!added.some((tab) => tab.group === group.id)) continue;
      const same = groups.find((g) => g.name === group.name && g.color === group.color);
      const id = same?.id ?? `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      if (!same) groups.push({ ...group, id });
      groupIds.set(group.id, id);
    }
    let nextId = s.nextId;
    const tabs: RepoTab[] = [
      ...s.tabs,
      ...added.map((tab) => ({
        id: nextId++,
        path: tab.path,
        ...(tab.group && groupIds.has(tab.group) && { groupId: groupIds.get(tab.group) }),
      })),
    ];
    // Les onglets d'un même groupe restent côte à côte, à la place du premier (tri stable).
    const first = new Map<string, number>();
    tabs.forEach((tab, i) => {
      if (tab.groupId && !first.has(tab.groupId)) first.set(tab.groupId, i);
    });
    const rank = new Map(tabs.map((tab, i) => [tab, tab.groupId ? first.get(tab.groupId)! : i]));
    tabs.sort((a, b) => rank.get(a)! - rank.get(b)!);
    return { tabs, groups, nextId };
  });
}

async function importAccounts(file: SettingsFile, report: ImportReport) {
  const exported = file.accounts;
  if (!exported) return new Map<string, string>();
  const existing = await backend.accounts();
  const ids = new Map<string, string>();
  for (const a of exported.accounts) {
    const same = existing.find(
      (e) =>
        e.provider === a.provider &&
        sameHost(e.host, a.host) &&
        e.username.toLowerCase() === a.username.toLowerCase(),
    );
    if (same) {
      ids.set(a.id, same.id);
      report.accountsKept++;
      continue;
    }
    const created = await backend.saveAccount({
      provider: a.provider,
      label: a.label,
      host: a.host,
      username: a.username,
      email: a.email,
      organization: a.organization,
      repoFilter: a.repoFilter ?? null,
      sshKeyPath: a.sshKeyPath,
    });
    ids.set(a.id, created.id);
    existing.push(created);
    report.accountsAdded.push(created.label);
    if (a.isDefault && !existing.some((e) => e.isDefault && sameHost(e.host, a.host)))
      await backend.setDefaultAccount(created.id, true);
  }
  const repoAccounts = Object.fromEntries(
    Object.entries(exported.repoAccounts).map(([path, list]) => [
      path,
      list.flatMap((id) => (ids.has(id) ? [ids.get(id)!] : [])),
    ]),
  );
  // Choix par remote ou par sous-module (chemin → nom → compte), avec les comptes recréés.
  const remap = (byPath: Record<string, Record<string, string>> | undefined) =>
    Object.fromEntries(
      Object.entries(byPath ?? {}).map(([path, byName]) => [
        path,
        Object.fromEntries(
          Object.entries(byName).flatMap(([name, id]) =>
            ids.has(id) ? [[name, ids.get(id)!]] : [],
          ),
        ),
      ]),
    );
  const remoteAccounts = remap(exported.remoteAccounts);
  const submoduleAccounts = remap(exported.submoduleAccounts);
  useAccounts.setState((s) => ({
    repoAccounts: { ...s.repoAccounts, ...repoAccounts },
    remoteAccounts: { ...s.remoteAccounts, ...remoteAccounts },
    submoduleAccounts: { ...s.submoduleAccounts, ...submoduleAccounts },
  }));
  await useAccounts.getState().load();
  return ids;
}

function importPreferences(file: SettingsFile, report: ImportReport) {
  const prefs = file.preferences;
  if (!prefs) return;
  const { settings, skipped } = preferencesToApply(file, currentPlatform());
  report.skippedSettings = skipped;
  // Seules les clés connues de cette version : un export plus récent peut en avoir d'autres.
  const known = useSettings.getState() as unknown as Record<string, unknown>;
  useSettings
    .getState()
    .set(
      Object.fromEntries(
        Object.entries(settings).filter(([k]) => k in known && typeof known[k] !== 'function'),
      ),
    );
  if (prefs.layout)
    useLayout.setState((s) => ({
      sizes: { ...s.sizes, ...prefs.layout!.sizes },
      hidden: { ...s.hidden, ...prefs.layout!.hidden },
    }));
  useHooks.setState((s) => ({
    neverAsk: {
      ...s.neverAsk,
      ...Object.fromEntries(prefs.neverAskHooks.map((p) => [p, true as const])),
    },
  }));
}

function importWorkspace(file: SettingsFile) {
  const w = file.workspace;
  if (!w) return;
  const imported = fromRegistry(w.registry);
  useRecent.setState((s) => ({
    repos: mergeRecents(
      s.repos,
      imported.recents.map((r) => ({ ...r, name: repoName(r.path) })),
    ),
  }));
  useTabs.setState((s) => ({ aliases: { ...s.aliases, ...imported.aliases } }));
  useRepoIcons.setState((s) => ({ icons: { ...s.icons, ...imported.icons } }));
  const labels = useRepoLabels.getState();
  const merged = mergeLabels(
    labels,
    imported,
    () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  );
  useRepoLabels.setState({ labels: merged.labels, assignments: merged.assignments });
  useGraphScope.setState((s) => ({ scopes: { ...s.scopes, ...w.graphScopes } }));
  const known = new Set(workspaceRoots());
  const added = imported.workspaces.filter((root) => !known.has(root));
  if (added.length) {
    useWorkspaces.setState((s) => ({
      workspaces: [...s.workspaces, ...added.map((path) => ({ path, collapsed: false }))],
    }));
    void useWorkspaces.getState().scan();
  }
}

async function importRepoSettings(file: SettingsFile, exists: Set<string>, report: ImportReport) {
  const r = file.repoSettings;
  if (!r) return;
  await backend.setCommonRules(r.common);
  for (const w of r.workspaces) await backend.setWorkspaceRules(w.root, w.settings);
  const roots = workspaceRoots();
  for (const repo of r.repos) {
    if (!exists.has(repo.path)) continue;
    await applyRepoSettings(repo.path, repo.settings, repo.inherit, roots);
    report.repoSettingsApplied++;
  }
}

async function applyRepoSettings(
  path: string,
  settings: NonNullable<SettingsFile['repoSettings']>['repos'][number]['settings'],
  inherit: boolean,
  roots: string[],
) {
  await backend.setRepoSettings(path, settings, roots);
  if (!inherit) await backend.setRepoInherit(path, false, roots);
}

async function importHooks(
  file: SettingsFile,
  accounts: Map<string, string>,
  report: ImportReport,
) {
  const h = file.hooks;
  if (!h) return;
  const info = await backend.sourcesInfo();
  const sourceIds = new Map(info.sources.map((s) => [s.location, s.id]));
  for (const source of h.sources) {
    if (sourceIds.has(source.location)) continue;
    try {
      const after = await backend.addSource({
        kind: source.kind,
        location: source.location,
        name: source.name,
        channel: source.channel,
        branch: source.branch,
        // Mises à jour toujours proposées : une source reçue dans un fichier ne s'actualise
        // jamais d'office (l'utilisateur peut passer en automatique ensuite).
        policy: 'prompt',
        accountId: source.accountId ? (accounts.get(source.accountId) ?? null) : null,
      });
      const added = after.sources.find((s) => s.location === source.location);
      if (added) {
        sourceIds.set(source.location, added.id);
        await backend.setSourceOptions(added.id, {
          targets: source.targets,
          excluded: source.excluded,
        });
      }
      report.sourcesAdded++;
    } catch (error) {
      report.errors.push({ section: 'hooks', message: `${source.name} : ${errorText(error)}` });
    }
  }
  if (h.fromSource) {
    const id = sourceIds.get(h.fromSource);
    if (id) await backend.useSourceHooks(id);
    return;
  }
  if (!h.scripts.length) return;
  // Dossier d'origine s'il existe ici (réécrit), sinon celui de Gitsune.
  const current = await backend.globalHooksInfo();
  if (!current.dir) {
    if (h.dir) await backend.setGlobalHooksDir(h.dir).catch(() => backend.defaultGlobalHooksDir());
    else await backend.defaultGlobalHooksDir();
  }
  for (const script of h.scripts) {
    await backend.writeGlobalHook(script.name, script.content);
    if (!script.enabled) await backend.setGlobalHookEnabled(script.name, false);
    report.hooksWritten++;
  }
}

/**
 * Applique les parties choisies d'un fichier dont les chemins sont déjà réécrits ; une
 * partie en échec n'empêche pas les suivantes (erreurs dans le rapport).
 */
export async function applySettings(
  file: SettingsFile,
  sections: TransferSection[],
): Promise<ImportReport> {
  const wanted = new Set(sections);
  const part = <K extends TransferSection>(section: K) =>
    wanted.has(section) ? file[section] : undefined;
  const scoped: SettingsFile = {
    ...file,
    preferences: part('preferences'),
    accounts: part('accounts'),
    workspace: part('workspace'),
    repoSettings: part('repoSettings'),
    hooks: part('hooks'),
  };
  const report: ImportReport = {
    accountsAdded: [],
    accountsKept: 0,
    skippedSettings: [],
    repoSettingsApplied: 0,
    sourcesAdded: 0,
    hooksWritten: 0,
    missing: [],
    errors: [],
  };
  const step = async <T>(section: TransferSection, run: () => Promise<T> | T) => {
    try {
      return await run();
    } catch (error) {
      report.errors.push({ section, message: errorText(error) });
      return undefined;
    }
  };

  const accounts = (await step('accounts', () => importAccounts(scoped, report))) ?? new Map();
  await step('preferences', () => importPreferences(scoped, report));
  await step('workspace', () => importWorkspace(scoped));
  const paths = [
    ...new Set([
      ...(scoped.workspace?.repos.map((r) => r.path) ?? []),
      ...(scoped.workspace?.tabs.map((tab) => tab.path) ?? []),
      ...(scoped.repoSettings?.repos.map((r) => r.path) ?? []),
    ]),
  ];
  const found = await step('workspace', () => backend.repoSnapshots(paths));
  const exists = new Set((found ?? []).filter((s) => s.exists).map((s) => s.path));
  await step('repoSettings', () => importRepoSettings(scoped, exists, report));
  await step('hooks', () => importHooks(scoped, accounts, report));
  restoreTabs(scoped, (path) => exists.has(path));
  report.missing = missingRepos(scoped, exists);
  return report;
}

/**
 * Reclone les dépôts absents, l'un après l'autre (progression dans les notifications),
 * puis leur rend leurs paramètres et leurs onglets. Renvoie les dépôts clonés.
 */
export async function cloneMissing(file: SettingsFile, repos: MissingRepo[]): Promise<string[]> {
  const cloned: string[] = [];
  for (const repo of repos) {
    const { parent, name } = splitPath(repo.path);
    const path = await withProgress(
      t('dialogs.clone.progress', { name }),
      t('dialogs.clone.done', { name }),
      (opId) =>
        backend.clone(
          {
            url: repo.url,
            parent,
            name,
            branch: repo.branch ?? undefined,
            engine: useSettings.getState().gitEngine,
          },
          opId,
        ),
    );
    if (!path) continue;
    cloned.push(path);
    if (repo.settings) {
      await applyRepoSettings(
        path,
        repo.settings.settings,
        repo.settings.inherit,
        workspaceRoots(),
      ).catch(() => undefined);
    }
  }
  if (cloned.length) {
    const done = new Set(cloned);
    restoreTabs(file, (path) => done.has(path));
    void useWorkspaces.getState().scan();
  }
  return cloned;
}
