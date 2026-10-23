import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Dépôt récemment ouvert (accueil, palette de commandes). */
export interface RecentRepo {
  path: string;
  name: string;
  lastOpened: number;
  pinned: boolean;
  /** Ouvertures, pour classer les dépôts les plus utilisés. */
  opens: number;
}

const MAX_RECENT = 40;

interface RecentState {
  repos: RecentRepo[];
  touch: (path: string, name: string) => void;
  remove: (path: string) => void;
  togglePin: (path: string) => void;
}

/** Récents : épinglés d'abord, puis du plus récent au plus ancien. */
export const sortRecent = (repos: RecentRepo[]) =>
  repos.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastOpened - a.lastOpened);

export const useRecent = create<RecentState>()(
  persist(
    (set) => ({
      repos: [],
      touch: (path, name) =>
        set((s) => {
          const old = s.repos.find((r) => r.path === path);
          const entry: RecentRepo = {
            path,
            name,
            lastOpened: Date.now(),
            pinned: old?.pinned ?? false,
            opens: (old?.opens ?? 0) + 1,
          };
          const rest = s.repos.filter((r) => r.path !== path);
          const kept = sortRecent(rest).slice(0, MAX_RECENT - 1);
          return { repos: [entry, ...kept] };
        }),
      remove: (path) => set((s) => ({ repos: s.repos.filter((r) => r.path !== path) })),
      togglePin: (path) =>
        set((s) => ({
          repos: s.repos.map((r) => (r.path === path ? { ...r, pinned: !r.pinned } : r)),
        })),
    }),
    { name: 'gitsune.recent', version: 1 },
  ),
);

/** Nom d'un dépôt d'après son chemin (dernier segment). */
export const repoName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
