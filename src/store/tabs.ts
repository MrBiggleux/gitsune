import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { repoName } from './recent';
import {
  moveGroup,
  moveTab,
  shiftTab,
  nearestOutside,
  nextColor,
  pruneGroups,
  type TabGroup,
  type TabGroupColor,
} from './tabGroups';

/** Onglet d'un dépôt ouvert. L'accueil n'est pas un onglet : `activeId` vaut alors `null`. */
export interface RepoTab {
  id: number;
  path: string;
  groupId?: string;
}

interface TabsState {
  tabs: RepoTab[];
  groups: TabGroup[];
  activeId: number | null;
  nextId: number;
  /** Noms d'onglet choisis par l'utilisateur, par chemin de dépôt (survivent à la fermeture). */
  aliases: Record<string, string>;
  /** Onglet dont le nom est en cours d'édition (non persisté). */
  renamingId: number | null;
  /** Renomme l'onglet d'un dépôt (`null` ou vide : nom du dossier). */
  setAlias: (path: string, name: string | null) => void;
  startRename: (id: number | null) => void;
  /** Ouvre un dépôt (ou active son onglet s'il est déjà ouvert). */
  open: (path: string) => void;
  close: (id: number) => void;
  closeOthers: (id: number) => void;
  activate: (id: number | null) => void;
  /** Onglet suivant / précédent (Ctrl+Tab), accueil compris. */
  cycle: (step: 1 | -1) => void;
  move: (id: number, beforeId: number | null, groupId: string | null) => void;
  moveGroup: (groupId: string, beforeId: number | null) => void;
  /** Décale un onglet d'un cran vers la gauche (-1) ou la droite (1). */
  shift: (id: number, delta: -1 | 1) => void;
  /** Crée un groupe avec ces onglets ; renvoie son identifiant. */
  createGroup: (tabIds: number[], name?: string) => string;
  updateGroup: (groupId: string, patch: Partial<Omit<TabGroup, 'id'>>) => void;
  ungroup: (groupId: string) => void;
  closeGroup: (groupId: string) => void;
  toggleGroup: (groupId: string) => void;
}

const hiddenIn = (groups: TabGroup[]) => (t: RepoTab) =>
  !!t.groupId && !!groups.find((g) => g.id === t.groupId)?.collapsed;

export const useTabs = create<TabsState>()(
  persist(
    (set, get) => ({
      tabs: [],
      groups: [],
      activeId: null,
      nextId: 1,
      aliases: {},
      renamingId: null,

      setAlias(path, name) {
        set((s) => {
          const aliases = { ...s.aliases };
          const trimmed = name?.trim();
          if (trimmed && trimmed !== repoName(path)) aliases[path] = trimmed;
          else delete aliases[path];
          return { aliases, renamingId: null };
        });
      },
      startRename: (id) => set({ renamingId: id }),

      open(path) {
        const existing = get().tabs.find((t) => t.path === path);
        if (existing) {
          // Un onglet dans un groupe replié : on déplie le groupe.
          set((s) => ({
            activeId: existing.id,
            groups: s.groups.map((g) =>
              g.id === existing.groupId ? { ...g, collapsed: false } : g,
            ),
          }));
          return;
        }
        set((s) => {
          const tab: RepoTab = { id: s.nextId, path };
          // Nouvel onglet juste après l'onglet actif (hors groupe), sinon à la fin.
          const active = s.tabs.findIndex((t) => t.id === s.activeId);
          const tabs = s.tabs.slice();
          tabs.splice(active < 0 ? tabs.length : active + 1, 0, tab);
          const neighbour = tabs[active];
          const after = tabs[active + 2];
          if (neighbour?.groupId && neighbour.groupId === after?.groupId) {
            tab.groupId = neighbour.groupId;
          }
          return { tabs, activeId: tab.id, nextId: s.nextId + 1 };
        });
      },

      close(id) {
        set((s) => {
          const index = s.tabs.findIndex((t) => t.id === id);
          if (index < 0) return s;
          const tabs = s.tabs.filter((t) => t.id !== id);
          let activeId = s.activeId;
          if (activeId === id) {
            const hidden = hiddenIn(s.groups);
            const candidates = [...tabs.slice(index), ...tabs.slice(0, index).reverse()];
            activeId = candidates.find((t) => !hidden(t))?.id ?? null;
          }
          return { tabs, activeId, groups: pruneGroups(s.groups, tabs) };
        });
      },

      closeOthers(id) {
        set((s) => {
          const tabs = s.tabs.filter((t) => t.id === id);
          return { tabs, activeId: id, groups: pruneGroups(s.groups, tabs) };
        });
      },

      activate: (activeId) => set({ activeId }),

      cycle(step) {
        const { tabs, groups, activeId } = get();
        const hidden = hiddenIn(groups);
        const order: (number | null)[] = [null, ...tabs.filter((t) => !hidden(t)).map((t) => t.id)];
        const index = order.indexOf(activeId);
        set({ activeId: order[(index + step + order.length) % order.length] });
      },

      move: (id, beforeId, groupId) =>
        set((s) => {
          const tabs = moveTab(s.tabs, id, beforeId, groupId);
          return { tabs, groups: pruneGroups(s.groups, tabs) };
        }),

      moveGroup: (groupId, beforeId) =>
        set((s) => ({ tabs: moveGroup(s.tabs, groupId, beforeId) })),

      shift: (id, delta) =>
        set((s) => {
          const tabs = shiftTab(s.tabs, id, delta);
          return { tabs, groups: pruneGroups(s.groups, tabs) };
        }),

      createGroup(tabIds, name = '') {
        const id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        set((s) => {
          const color: TabGroupColor = nextColor(s.groups);
          // Les onglets du groupe se regroupent à la place du premier.
          const inGroup = (t: RepoTab) => tabIds.includes(t.id);
          const first = s.tabs.findIndex(inGroup);
          if (first < 0) return s;
          const members = s.tabs.filter(inGroup).map((t) => ({ ...t, groupId: id }));
          const tabs = [
            ...s.tabs.slice(0, first),
            ...members,
            ...s.tabs.slice(first).filter((t) => !inGroup(t)),
          ];
          return {
            tabs,
            groups: pruneGroups([...s.groups, { id, name, color, collapsed: false }], tabs),
          };
        });
        return id;
      },

      updateGroup: (groupId, patch) =>
        set((s) => ({ groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) })),

      ungroup: (groupId) =>
        set((s) => ({
          tabs: s.tabs.map((t) => {
            if (t.groupId !== groupId) return t;
            const copy = { ...t };
            delete copy.groupId;
            return copy;
          }),
          groups: s.groups.filter((g) => g.id !== groupId),
        })),

      closeGroup: (groupId) =>
        set((s) => {
          const tabs = s.tabs.filter((t) => t.groupId !== groupId);
          const closedActive = !tabs.some((t) => t.id === s.activeId);
          return {
            tabs,
            groups: s.groups.filter((g) => g.id !== groupId),
            activeId: closedActive ? (tabs[0]?.id ?? null) : s.activeId,
          };
        }),

      toggleGroup: (groupId) =>
        set((s) => {
          const groups = s.groups.map((g) =>
            g.id === groupId ? { ...g, collapsed: !g.collapsed } : g,
          );
          const active = s.tabs.find((t) => t.id === s.activeId);
          const collapsing = groups.find((g) => g.id === groupId)?.collapsed;
          // Replier le groupe de l'onglet actif : on active l'onglet visible le plus proche.
          const activeId =
            collapsing && active?.groupId === groupId
              ? nearestOutside(s.tabs, groupId, hiddenIn(groups))
              : s.activeId;
          return { groups, activeId };
        }),
    }),
    {
      name: 'gitsune.tabs',
      version: 1,
      partialize: ({ tabs, groups, activeId, nextId, aliases }) => ({
        tabs,
        groups,
        activeId,
        nextId,
        aliases,
      }),
    },
  ),
);

/**
 * Nom affiché pour un dépôt : celui choisi en renommant son onglet (partout : accueil,
 * espaces de travail, palette, notifications…), sinon `fallback` ou le nom du dossier.
 */
export function useTabName(path: string, fallback?: string): string {
  return useTabs((s) => s.aliases[path]) ?? (fallback || repoName(path));
}

/** Même nom hors d'un composant (textes ponctuels : infobulles, notifications…). */
export const displayName = (path: string, fallback?: string) =>
  useTabs.getState().aliases[path] ?? (fallback || repoName(path));
