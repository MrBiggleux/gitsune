import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { FileViewed, PrFile } from '../lib/types';

/** PR mémorisées au plus (les plus anciennes sont oubliées). */
const MAX_PRS = 200;

interface ViewedPr {
  /** Dernière modification (ms) : sert à oublier les PR les plus anciennes. */
  at: number;
  /** Fichiers vus, avec l'empreinte de leur diff au moment où ils l'ont été. */
  files: Record<string, string>;
}

interface ReviewViewedState {
  /** Par PR (`chemin#numéro`). */
  prs: Record<string, ViewedPr>;
  set: (key: string, file: PrFile, viewed: boolean) => void;
}

/**
 * Empreinte du diff d'un fichier (FNV-1a) : un fichier vu puis modifié par un nouveau push
 * redevient à revoir (« modifié depuis »), comme sur GitHub.
 */
export function fileFingerprint(file: PrFile): string {
  // Patch calculé à la demande (trop gros pour l'hébergeur) : même empreinte qu'avant.
  const patch = file.localPatch ? null : file.patch;
  const text = `${file.status}\0${file.previousPath ?? ''}\0${
    patch ?? `${file.additions}:${file.deletions}`
  }`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Fichiers « vus » des revues dont l'hébergeur ne garde pas l'état (GitLab, Azure DevOps) :
 * mémorisés sur ce poste, pour reprendre une revue en plusieurs fois.
 */
export const useReviewViewed = create<ReviewViewedState>()(
  persist(
    (set) => ({
      prs: {},
      set: (key, file, viewed) =>
        set((s) => {
          const files = { ...s.prs[key]?.files };
          if (viewed) files[file.path] = fileFingerprint(file);
          else delete files[file.path];
          const prs = { ...s.prs, [key]: { at: Date.now(), files } };
          if (!Object.keys(files).length) delete prs[key];
          const keys = Object.keys(prs);
          if (keys.length > MAX_PRS)
            keys
              .sort((a, b) => prs[a].at - prs[b].at)
              .slice(0, keys.length - MAX_PRS)
              .forEach((k) => delete prs[k]);
          return { prs };
        }),
    }),
    { name: 'gitsune.reviewViewed', version: 1 },
  ),
);

/** État « vu » de chaque fichier : celui de l'hébergeur, sinon celui mémorisé ici. */
export function viewedStates(
  files: PrFile[],
  local: Record<string, string> | undefined,
): Map<string, FileViewed> {
  const map = new Map<string, FileViewed>();
  for (const file of files) {
    if (file.viewed) map.set(file.path, file.viewed);
    else {
      const print = local?.[file.path];
      map.set(
        file.path,
        !print ? 'unviewed' : print === fileFingerprint(file) ? 'viewed' : 'dismissed',
      );
    }
  }
  return map;
}
