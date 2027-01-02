import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import type { JiraSiteSettings } from '../lib/jira';

/**
 * Sites Jira configurés (Réglages › Liens et tickets) : adresse, authentification, projets
 * et portée. Aucun secret ici : le jeton va au trousseau du système (`jiraSetToken`).
 */
interface JiraState {
  sites: JiraSiteSettings[];
  add: (site: JiraSiteSettings) => void;
  update: (id: string, patch: Partial<JiraSiteSettings>) => void;
  /** Retire le site et son jeton. */
  remove: (id: string) => Promise<void>;
}

export const newJiraSiteId = () =>
  `jira${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const useJira = create<JiraState>()(
  persist(
    (set) => ({
      sites: [],
      add: (site) => set((s) => ({ sites: [...s.sites, site] })),
      update: (id, patch) =>
        set((s) => ({
          sites: s.sites.map((site) => (site.id === id ? { ...site, ...patch } : site)),
        })),
      async remove(id) {
        await backend.jiraSetToken(id, '', null).catch(() => undefined);
        set((s) => ({ sites: s.sites.filter((site) => site.id !== id) }));
      },
    }),
    { name: 'gitsune.jira', version: 1 },
  ),
);
