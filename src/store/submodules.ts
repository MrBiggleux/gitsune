import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { SubmoduleInfo } from '../lib/types';
import { useRepos } from './repos';

interface SubmodulesState {
  /** Sous-modules par chemin de dépôt (absent : pas encore chargés). */
  lists: Record<string, SubmoduleInfo[]>;
  load: (path: string) => Promise<void>;
}

export const useSubmodules = create<SubmodulesState>()((set) => ({
  lists: {},
  async load(path) {
    try {
      const list = await backend.submodules(path);
      set((s) => ({ lists: { ...s.lists, [path]: list } }));
    } catch {
      // Dépôt fermé ou illisible : la liste reste telle quelle.
    }
  },
}));

// Rechargement à chaque rafraîchissement d'un dépôt déjà affiché (après un commit, un
// checkout, une modification de fichiers…), sans toucher au store des dépôts : on suit
// simplement le remplacement de son objet `info`.
useRepos.subscribe((state, previous) => {
  const { lists, load } = useSubmodules.getState();
  for (const path of Object.keys(lists)) {
    const info = state.repos[path]?.info;
    if (info && info !== previous.repos[path]?.info) void load(path);
  }
});
