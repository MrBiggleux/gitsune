/**
 * Registre des dépôts : copie durable, dans un fichier du moteur
 * (`<config>/repositories.json`), de ce que l'interface sait des dépôts — récents, nom donné
 * à l'onglet, étiquettes, icône — et des espaces de travail. Les stores gardent ces données en
 * mémoire (et dans le stockage de la fenêtre, pour un affichage immédiat au lancement) ;
 * le registre fait foi quand il est plus récent (stockage effacé, réinstallation), et les
 * autres programmes (serveur MCP) le lisent.
 *
 * Chaque dépôt y a un identifiant, recopié dans son `.git/gitsune/repo.json` : un dépôt
 * déplacé est reconnu et retrouve son nom et ses étiquettes (`relinkRepos`).
 */
import { backend } from '../lib/backend';
import type { Registry, RegistryRelink } from '../lib/types';
import { repoName, useRecent, type RecentRepo } from './recent';
import { useRepoIcons, type RepoIconChoice } from './repoIcons';
import { nextLabelColor, useRepoLabels, type RepoLabel } from './repoLabels';
import { TAB_GROUP_COLORS, type TabGroupColor } from './tabGroups';
import { useTabs } from './tabs';
import { useWorkspaces } from './workspaces';

/** Date de la dernière copie enregistrée, gardée avec les stores (stockage de la fenêtre). */
const SAVED_AT = 'gitsune.registryAt';
/** Délai avant l'écriture : une rafale de changements ne fait qu'une écriture. */
const SAVE_DELAY = 1000;

/* ── Fonctions pures (testées seules) ──────────────────────────────────────── */

/** Contenu des stores, tel que le registre l'enregistre. */
export interface RegistrySource {
  recents: RecentRepo[];
  aliases: Record<string, string>;
  labels: RepoLabel[];
  assignments: Record<string, string[]>;
  icons: Record<string, RepoIconChoice>;
  workspaces: string[];
}

/** Registre construit à partir des stores (sans identifiants : le moteur les garde). */
export function toRegistry(source: RegistrySource, updatedAt: number): Registry {
  const { recents, aliases, labels, assignments, icons, workspaces } = source;
  const paths = [
    ...new Set([
      ...recents.map((r) => r.path),
      ...Object.keys(aliases),
      ...Object.keys(assignments),
      ...Object.keys(icons),
    ]),
  ];
  return {
    version: 1,
    updatedAt,
    repos: paths.map((path) => {
      const recent = recents.find((r) => r.path === path);
      return {
        path,
        ...(aliases[path] && { name: aliases[path] }),
        ...(assignments[path]?.length && { labels: assignments[path] }),
        ...(icons[path] && { icon: { ...icons[path] } }),
        ...(recent && {
          recent: { lastOpened: recent.lastOpened, opens: recent.opens, pinned: recent.pinned },
        }),
      };
    }),
    labels: labels.map(({ id, name, color }) => ({ id, name, color })),
    workspaces,
  };
}

const asColor = (color: string): TabGroupColor =>
  (TAB_GROUP_COLORS as readonly string[]).includes(color) ? (color as TabGroupColor) : 'grey';

/** Contenu des stores d'après le registre (inverse de `toRegistry`). */
export function fromRegistry(registry: Registry): RegistrySource {
  const recents = registry.repos
    .flatMap((r) =>
      r.recent ? [{ path: r.path, name: repoName(r.path), ...r.recent } satisfies RecentRepo] : [],
    )
    .sort((a, b) => b.lastOpened - a.lastOpened);
  return {
    recents,
    aliases: Object.fromEntries(registry.repos.flatMap((r) => (r.name ? [[r.path, r.name]] : []))),
    labels: registry.labels.map((l) => ({ ...l, color: asColor(l.color) })),
    assignments: Object.fromEntries(
      registry.repos.flatMap((r) => (r.labels?.length ? [[r.path, r.labels]] : [])),
    ),
    icons: Object.fromEntries(
      registry.repos.flatMap((r) =>
        r.icon ? [[r.path, { ...r.icon, color: asColor(r.icon.color) }]] : [],
      ),
    ),
    workspaces: registry.workspaces,
  };
}

/** Récents après le déplacement d'un dépôt (fusionnés si le nouveau chemin y est déjà). */
export function moveRecent(recents: RecentRepo[], from: string, to: string): RecentRepo[] {
  const old = recents.find((r) => r.path === from);
  if (!old) return recents;
  const current = recents.find((r) => r.path === to);
  const merged: RecentRepo = {
    path: to,
    name: current?.name ?? repoName(to),
    lastOpened: Math.max(old.lastOpened, current?.lastOpened ?? 0),
    opens: old.opens + (current?.opens ?? 0),
    pinned: old.pinned || !!current?.pinned,
  };
  return [merged, ...recents.filter((r) => r.path !== from && r.path !== to)];
}

/* ── Lecture et écriture ───────────────────────────────────────────────────── */

/** Contenu actuel des stores (aussi pour l'export des réglages). */
export const registrySource = (): RegistrySource => ({
  recents: useRecent.getState().repos,
  aliases: useTabs.getState().aliases,
  labels: useRepoLabels.getState().labels,
  assignments: useRepoLabels.getState().assignments,
  icons: useRepoIcons.getState().icons,
  workspaces: useWorkspaces.getState().workspaces.map((w) => w.path),
});

/** Contenu comparé (sans la date) : n'écrire que ce qui a changé. */
const signature = (registry: Registry) => JSON.stringify({ ...registry, updatedAt: 0 });

let lastSaved = '';
let applying = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function readSavedAt() {
  try {
    return Number(localStorage.getItem(SAVED_AT)) || 0;
  } catch {
    return 0;
  }
}

async function save() {
  const registry = toRegistry(registrySource(), Date.now());
  const sig = signature(registry);
  if (sig === lastSaved) return;
  lastSaved = sig;
  try {
    await backend.registrySave(registry);
    localStorage.setItem(SAVED_AT, String(registry.updatedAt));
  } catch (error) {
    // Écriture impossible (disque, droits) : les stores gardent tout, nouvel essai au
    // prochain changement.
    lastSaved = '';
    console.warn('Registre des dépôts non enregistré', error);
  }
}

const scheduleSave = () => {
  if (applying) return;
  clearTimeout(timer);
  timer = setTimeout(() => void save(), SAVE_DELAY);
};

/** Remplace le contenu des stores par celui du registre. */
function apply(registry: Registry) {
  const next = fromRegistry(registry);
  applying = true;
  try {
    const recentByPath = new Map(useRecent.getState().repos.map((r) => [r.path, r]));
    useRecent.setState({
      // Nom affiché des récents : celui que le moteur avait donné, s'il est connu.
      repos: next.recents.map((r) => ({ ...r, name: recentByPath.get(r.path)?.name ?? r.name })),
    });
    useTabs.setState({ aliases: next.aliases });
    useRepoLabels.setState({ labels: next.labels, assignments: next.assignments });
    useRepoIcons.setState({ icons: next.icons });
    const before = useWorkspaces.getState().workspaces;
    if (before.map((w) => w.path).join('\n') !== next.workspaces.join('\n')) {
      useWorkspaces.setState({
        workspaces: next.workspaces.map((path) => ({
          path,
          collapsed: before.find((w) => w.path === path)?.collapsed ?? false,
        })),
      });
      void useWorkspaces.getState().scan();
    }
  } finally {
    applying = false;
  }
  lastSaved = signature(toRegistry(registrySource(), 0));
}

/**
 * Au lancement : le registre s'il est plus récent que les stores (sinon, ou s'il n'existe
 * pas encore, les stores y sont écrits), puis écriture différée à chaque changement et
 * rattachement des dépôts nouvellement vus (déplacés, ou registre perdu).
 */
export async function initRegistry() {
  const registry = await backend.registryLoad().catch((error: unknown) => {
    console.warn('Registre des dépôts illisible', error);
    return null;
  });
  if (registry && registry.updatedAt > readSavedAt()) apply(registry);
  else void save();

  useRecent.subscribe((state, prev) => {
    scheduleSave();
    const known = new Set(prev.repos.map((r) => r.path));
    const added = state.repos.filter((r) => !known.has(r.path)).map((r) => r.path);
    if (added.length && !applying) void relinkRepos(added);
  });
  useTabs.subscribe((state, prev) => {
    if (state.aliases !== prev.aliases) scheduleSave();
  });
  useRepoLabels.subscribe((state, prev) => {
    if (state.labels !== prev.labels || state.assignments !== prev.assignments) scheduleSave();
  });
  useRepoIcons.subscribe((state, prev) => {
    if (state.icons !== prev.icons) scheduleSave();
  });
  useWorkspaces.subscribe((state, prev) => {
    if (state.workspaces !== prev.workspaces) scheduleSave();
    // Dépôts trouvés par un nouveau parcours : déplacés ou à rétablir ?
    if (state.scans !== prev.scans) {
      const found = Object.entries(state.scans).flatMap(([root, s]) =>
        s.scan && s.scan !== prev.scans[root]?.scan ? s.scan.repos.map((r) => r.path) : [],
      );
      if (found.length) void relinkRepos(found);
    }
  });
}

/** Nom, étiquettes et icône rétablis ou déplacés, d'après ce que le moteur a reconnu. */
export function applyRelinks(found: RegistryRelink[]) {
  for (const r of found) {
    if (r.from) {
      const from = r.from;
      useRecent.setState((s) => ({ repos: moveRecent(s.repos, from, r.path) }));
      const alias = useTabs.getState().aliases[from];
      if (alias) {
        useTabs.getState().setAlias(r.path, alias);
        useTabs.getState().setAlias(from, null);
      }
      useRepoLabels.getState().move([[from, r.path]]);
      const icon = useRepoIcons.getState().icons[from];
      if (icon) {
        useRepoIcons.getState().set(r.path, icon);
        useRepoIcons.getState().set(from, null);
      }
      continue;
    }
    // Registre perdu : nom, étiquettes et icône notés dans le dépôt.
    if (r.name && !useTabs.getState().aliases[r.path]) useTabs.getState().setAlias(r.path, r.name);
    if (r.icon && !useRepoIcons.getState().icons[r.path]) {
      useRepoIcons.getState().set(r.path, { ...r.icon, color: asColor(r.icon.color) });
    }
    for (const copy of r.labels) {
      const labels = useRepoLabels.getState();
      const existing = labels.labels.find((l) => l.name === copy.name);
      if (!existing) {
        const color = TAB_GROUP_COLORS.includes(copy.color as TabGroupColor)
          ? (copy.color as TabGroupColor)
          : nextLabelColor(labels.labels);
        labels.create(copy.name, color, r.path);
      } else if (!(labels.assignments[r.path] ?? []).includes(existing.id)) {
        labels.toggle(r.path, existing.id);
      }
    }
  }
}

/** Rattache les dépôts de `paths` déplacés ou à rétablir (rien si tout est connu). */
export async function relinkRepos(paths: string[]) {
  const found = await backend.registryRelink(paths).catch(() => []);
  if (found.length) applyRelinks(found);
}
