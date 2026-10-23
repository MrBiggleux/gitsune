import { create } from 'zustand';
import type { HelpTopicId } from '../help/types';
import { useOnboarding } from './onboarding';

interface HelpState {
  open: boolean;
  /** Sujet affiché (gardé d'une ouverture à l'autre). */
  topic: HelpTopicId;
  /**
   * Ouverte d'elle-même après une mise à jour, sur les notes de version : le pied propose
   * « Fermer » et « Fermer et ne plus montrer ».
   */
  whatsNew: boolean;
  /** Ouvre l'aide, sur un sujet donné ou sur le dernier consulté. */
  show: (topic?: HelpTopicId) => void;
  /** Nouveautés de la version installée (au démarrage, après une mise à jour). */
  showWhatsNew: () => void;
  setTopic: (topic: HelpTopicId) => void;
  /**
   * Ferme l'aide. Après les nouveautés (Échap, croix, clic à côté compris), la version est
   * notée comme vue ; `dontShowAgain` : plus de nouveautés aux mises à jour suivantes.
   */
  close: (dontShowAgain?: boolean) => void;
}

/** Aide intégrée : ouverte par F1, la barre d'onglets, la palette, les Réglages ou au démarrage. */
export const useHelp = create<HelpState>()((set, get) => ({
  open: false,
  topic: 'start',
  whatsNew: false,
  // Déjà ouverte sur les nouveautés : elle le reste (fermer notera la version comme vue).
  show: (topic) => set((s) => ({ open: true, topic: topic ?? s.topic })),
  showWhatsNew: () => set({ open: true, topic: 'releases', whatsNew: true }),
  setTopic: (topic) => set({ topic }),
  close(dontShowAgain = false) {
    if (!get().open) return;
    if (get().whatsNew) useOnboarding.getState().markSeen(dontShowAgain);
    set({ open: false, whatsNew: false });
  },
}));

/** Au démarrage : les nouveautés après une mise à jour (voir `useOnboarding().greet`). */
export function greetAfterUpdate() {
  if (useOnboarding.getState().greet()) useHelp.getState().showWhatsNew();
}
