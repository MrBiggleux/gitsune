import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { WorktreeInfo } from '../lib/types';
import { useRepos } from './repos';

interface WorktreesState {
  /** Copies de travail par chemin de dépôt (absent : pas encore lues). */
  lists: Record<string, WorktreeInfo[]>;
  load: (path: string) => Promise<void>;
}

const same = (a: WorktreeInfo[] | undefined, b: WorktreeInfo[]) =>
  !!a && JSON.stringify(a) === JSON.stringify(b);

/**
 * Worktrees de chaque dépôt affiché (copie principale comprise). Lecture légère côté moteur
 * (aucun statut de fichiers) ; le store n'est réécrit que si la liste a changé.
 */
export const useWorktrees = create<WorktreesState>()((set, get) => ({
  lists: {},
  async load(path) {
    try {
      const list = await backend.worktrees(path);
      if (!same(get().lists[path], list)) set((s) => ({ lists: { ...s.lists, [path]: list } }));
    } catch {
      // Dépôt fermé ou illisible : la liste reste telle quelle.
    }
  },
}));

/** Worktree (autre que la copie ouverte) qui a extrait cette branche locale. */
export const useBranchWorktree = (path: string, branch: string) =>
  useWorktrees((s) => s.lists[path]?.find((w) => !w.current && w.branch === branch)?.path);

// Relecture quand les références d'un dépôt affiché changent (branche créée, extraite,
// supprimée) : pas à chaque enregistrement de fichier, qui ne touche pas aux worktrees.
useRepos.subscribe((state, previous) => {
  const { lists, load } = useWorktrees.getState();
  for (const path of Object.keys(lists)) {
    const repo = state.repos[path];
    const before = previous.repos[path];
    if (repo && (repo.refs !== before?.refs || repo.info?.head !== before?.info?.head))
      void load(path);
  }
});
