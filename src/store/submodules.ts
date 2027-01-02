import { create } from 'zustand';
import { backend } from '../lib/backend';
import { sameValue } from '../lib/equal';
import type { SubmoduleInfo } from '../lib/types';
import { useRepos } from './repos';

interface SubmodulesState {
  /** Sous-modules par chemin de dépôt (absent : pas encore chargés). */
  lists: Record<string, SubmoduleInfo[]>;
  load: (path: string) => Promise<void>;
}

// Lecture en cours par dépôt, et lecture redemandée entre-temps : l'état de chaque
// sous-module coûte (son dépôt est ouvert, sa copie de travail comparée), et chaque fichier
// enregistré en redemandait une ; une rafale n'en lance plus qu'une après celle en cours.
const running = new Map<string, Promise<void>>();
const again = new Set<string>();

export const useSubmodules = create<SubmodulesState>()((set) => {
  const read = async (path: string) => {
    try {
      const list = await backend.submodules(path);
      // Liste inchangée : même objet, la section des sous-modules n'est pas redessinée.
      set((s) => (sameValue(s.lists[path], list) ? s : { lists: { ...s.lists, [path]: list } }));
    } catch {
      // Dépôt fermé ou illisible : la liste reste telle quelle.
    }
  };
  return {
    lists: {},
    load(path) {
      const current = running.get(path);
      if (current) {
        again.add(path);
        return current;
      }
      const run = (async () => {
        do {
          again.delete(path);
          await read(path);
        } while (again.has(path));
      })().finally(() => running.delete(path));
      running.set(path, run);
      return run;
    },
  };
});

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
