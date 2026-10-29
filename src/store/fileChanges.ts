import { create } from 'zustand';
import type { RepoChange } from '../lib/types';

/** Fichiers suivis un à un par dépôt, au-delà desquels on repart d'un « tout a changé ». */
const MAX_TRACKED = 2000;

interface Versions {
  /** Dernier changement de tous les fichiers (liste trop longue, index modifié). */
  all: number;
  /** Dernier changement de chaque fichier signalé par la surveillance. */
  files: Record<string, number>;
}

interface FileChangesState {
  repos: Record<string, Versions>;
  /** Changement signalé par la surveillance du dépôt. */
  note: (change: RepoChange) => void;
  forget: (path: string) => void;
}

let tick = 0;

/**
 * Version des fichiers de la copie de travail : le diff affiché d'un fichier est relu quand
 * il change dans un éditeur, même si la liste des fichiers modifiés (l'état du dépôt) reste
 * la même.
 */
export const useFileChanges = create<FileChangesState>()((set) => ({
  repos: {},
  note(change) {
    if (!change.worktree && !change.index) return;
    tick += 1;
    set((s) => {
      const previous = s.repos[change.path] ?? { all: 0, files: {} };
      let next: Versions;
      // Index modifié (git add ailleurs) : le diff indexé de n'importe quel fichier a pu changer.
      if (!change.files || change.index) next = { all: tick, files: {} };
      else {
        const files = { ...previous.files };
        for (const file of change.files) files[file] = tick;
        next =
          Object.keys(files).length > MAX_TRACKED
            ? { all: tick, files: {} }
            : { all: previous.all, files };
      }
      return { repos: { ...s.repos, [change.path]: next } };
    });
  },
  forget(path) {
    set((s) => {
      if (!s.repos[path]) return s;
      const repos = { ...s.repos };
      delete repos[path];
      return { repos };
    });
  },
}));

/**
 * Version d'un fichier d'un dépôt (astuce React : le sélecteur renvoie un nombre, le
 * composant ne se redessine que lorsque ce fichier-là change).
 */
export const useFileVersion = (repo: string, file: string | null) =>
  useFileChanges((s) => {
    const versions = s.repos[repo];
    if (!versions || !file) return 0;
    return Math.max(versions.all, versions.files[file] ?? 0);
  });
