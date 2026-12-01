import { create } from 'zustand';

/** Brouillons de message de commit, par dépôt (gardés en changeant d'onglet). */
export const commitDrafts = new Map<string, { summary: string; body: string }>();

/**
 * Co-auteur IA choisi, par dépôt (`lib/coAuthors.ts`) : gardé d'un commit à l'autre pendant
 * la session (un travail avec un assistant compte souvent plusieurs commits), jamais
 * enregistré (au redémarrage, aucun co-auteur n'est ajouté sans qu'on le choisisse).
 */
export const commitCoAuthors = new Map<string, string>();

interface CommitPrefillState {
  /** Message proposé de l'extérieur (lien `gitsune://commit-message`), par dépôt. */
  messages: Record<string, string>;
  set: (path: string, message: string) => void;
  /** Retire le message une fois repris par la zone de commit. */
  take: (path: string) => void;
}

/**
 * Messages à reprendre par la zone de commit (`CommitBox`) : elle le fait à son affichage,
 * ou tout de suite si elle est déjà affichée. Rien n'est commité.
 */
export const useCommitPrefill = create<CommitPrefillState>()((set) => ({
  messages: {},
  set: (path, message) => set((s) => ({ messages: { ...s.messages, [path]: message } })),
  take: (path) =>
    set((s) => {
      if (!(path in s.messages)) return s;
      const messages = { ...s.messages };
      delete messages[path];
      return { messages };
    }),
}));
