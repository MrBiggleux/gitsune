import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  APP_VERSION,
  compareVersions,
  RELEASES,
  releasesSince,
  startupNotice,
  type Release,
} from '../lib/releaseNotes';

const STORAGE_KEY = 'gitsune.onboarding';

/**
 * Installation d'avant les notes de version : des réglages, des onglets ou des dépôts récents
 * sont déjà enregistrés. Lu au chargement du module, avant que l'application n'écrive quoi
 * que ce soit (les clés du mode démo ne comptent pas).
 */
const knownUser = (() => {
  try {
    return Object.keys(localStorage).some(
      (key) =>
        key.startsWith('gitsune.') && key !== STORAGE_KEY && !key.startsWith('gitsune.demo.'),
    );
  } catch {
    return false;
  }
})();

/**
 * Navigateur piloté (Playwright, tests) : pas de nouveautés par-dessus l'interface, sauf avec
 * `?notes` dans l'adresse (captures d'écran des notes de version en mode démo :
 * `http://localhost:1420/?notes`, avec un `gitsune.onboarding` plus ancien).
 */
const automated = () => {
  if (typeof navigator === 'undefined' || !navigator.webdriver) return false;
  try {
    return !new URLSearchParams(location.search).has('notes');
  } catch {
    return true;
  }
};

interface OnboardingState {
  /**
   * Dernière version dont les nouveautés ont été vues (`null` : jamais). Notée à la
   * fermeture des nouveautés, pas à leur ouverture : si l'application s'arrête avant, elles
   * reviennent au prochain démarrage.
   */
  seenVersion: string | null;
  /** « Afficher les nouveautés après une mise à jour » (faux : « Fermer et ne plus montrer »). */
  releaseNotes: boolean;
  /** Version vue avant cette mise à jour : ses successeurs sont marqués « Nouveau ». */
  previousVersion: string | null;
  setReleaseNotes: (on: boolean) => void;
  /**
   * Au démarrage : vrai s'il faut montrer les nouveautés (mise à jour, une fois par
   * version). Sinon, la version installée est notée (nouvelle installation, nouveautés
   * désactivées) : réactiver le réglage ne montrera que les mises à jour suivantes.
   */
  greet: (releases?: Release[]) => boolean;
  /**
   * Nouveautés lues : la version installée est notée (elles reviendront à la prochaine
   * mise à jour) ; `dontShowAgain` désactive aussi les suivantes.
   */
  markSeen: (dontShowAgain?: boolean) => void;
}

export const useOnboarding = create<OnboardingState>()(
  persist(
    (set, get) => ({
      seenVersion: null,
      releaseNotes: true,
      previousVersion: null,
      setReleaseNotes: (releaseNotes) => set({ releaseNotes }),
      greet(releases = RELEASES) {
        if (automated()) return false;
        const { seenVersion: seen, releaseNotes: enabled } = get();
        const notice = startupNotice({
          seen,
          current: APP_VERSION,
          knownUser,
          enabled,
          hasNotes: releasesSince(releases, seen, APP_VERSION).length > 0,
        });
        if (notice === 'releases') {
          set({ previousVersion: seen });
          return true;
        }
        if (seen === null || compareVersions(APP_VERSION, seen) > 0)
          set({ seenVersion: APP_VERSION });
        return false;
      },
      markSeen: (dontShowAgain = false) =>
        set({ seenVersion: APP_VERSION, ...(dontShowAgain && { releaseNotes: false }) }),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      partialize: (s) => ({ seenVersion: s.seenVersion, releaseNotes: s.releaseNotes }),
    },
  ),
);
