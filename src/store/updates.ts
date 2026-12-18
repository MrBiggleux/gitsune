import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { languageInfo, t } from '../i18n';
import { isEngineError, type EngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import type { UpdateInfo } from '../lib/types';
import { useOperations } from './operations';
import { useSettings } from './settings';
import { notify } from './toasts';

/** Première recherche automatique, un peu après le lancement (le temps de tout ouvrir). */
const FIRST_CHECK_DELAY = 20_000;
/** Puis une recherche toutes les 6 heures tant que Gitsune reste ouvert. */
const CHECK_INTERVAL = 6 * 3600_000;

/** `ready` : paquet téléchargé et vérifié, installé au redémarrage demandé. */
type Phase = 'idle' | 'downloading' | 'ready' | 'installing';

interface UpdatesState {
  /** Recherche automatique (au lancement, puis toutes les 6 heures). */
  auto: boolean;
  /** Proposer aussi les préversions (`0.6.0-beta.1`). */
  prerelease: boolean;
  /** Version ignorée : plus signalée (une plus récente le sera). */
  skipped: string | null;
  lastCheck: number;
  /** Version disponible ; `null` : à jour (ou pas encore cherché). */
  info: UpdateInfo | null;
  /** Une recherche a abouti (pour dire « Gitsune est à jour »). */
  checked: boolean;
  checking: boolean;
  phase: Phase;
  /** Avancement du téléchargement (0 à 1), `null` : inconnu. */
  progress: number | null;
  error: EngineError | null;
  check: () => Promise<void>;
  /** Télécharge et vérifie la version disponible, pendant qu'on continue à travailler. */
  download: () => Promise<void>;
  /** Installe la version téléchargée et redémarre Gitsune (refusé pendant une opération). */
  install: () => Promise<void>;
  skip: () => void;
  set: (patch: Partial<Pick<UpdatesState, 'auto' | 'prerelease'>>) => void;
}

const asError = (e: unknown): EngineError =>
  isEngineError(e) ? e : { code: 'unknown', detail: String(e) };

/**
 * Mises à jour de Gitsune, depuis les releases GitHub du dépôt (le moteur les lit, télécharge
 * le paquet, vérifie sa signature et l'installe sur place). Réglages et version ignorée
 * gardés d'une session à l'autre.
 */
export const useUpdates = create<UpdatesState>()(
  persist(
    (set, get) => ({
      auto: true,
      prerelease: false,
      skipped: null,
      lastCheck: 0,
      info: null,
      checked: false,
      checking: false,
      phase: 'idle',
      progress: null,
      error: null,

      async check() {
        if (get().checking || get().phase !== 'idle') return;
        set({ checking: true, error: null });
        try {
          const info = await backend.checkUpdate(
            get().prerelease,
            languageInfo(useSettings.getState().language).code,
          );
          set({ info, checked: true, lastCheck: Date.now() });
        } catch (e) {
          set({ error: asError(e) });
        } finally {
          set({ checking: false });
        }
      },

      async download() {
        const { info, phase } = get();
        if (!info || phase !== 'idle') return;
        const opId = `update-${Date.now().toString(36)}`;
        set({ phase: 'downloading', progress: 0, error: null });
        const stop = backend.onProgress((event) => {
          if (event.opId === opId && event.total > 0)
            set({ progress: Math.min(1, event.current / event.total) });
        });
        try {
          await backend.downloadUpdate(info.version, opId);
          set({ phase: 'ready', progress: 1 });
        } catch (e) {
          set({ phase: 'idle', progress: null, error: asError(e) });
        } finally {
          stop();
        }
      },

      async install() {
        if (get().phase !== 'ready') return;
        // Un pull, un commit ou un agent en plein travail ne doit pas être coupé.
        const running = Object.values(useOperations.getState().running).some(
          (operation) => operation && !operation.background,
        );
        if (running) {
          notify.info(t('updates.busyTitle'), t('updates.busyDetail'));
          return;
        }
        set({ phase: 'installing', error: null });
        try {
          // Ne revient qu'en cas d'échec : Gitsune redémarre sur la nouvelle version (sauf démo).
          await backend.installUpdate();
          set({ phase: 'idle', progress: null });
        } catch (e) {
          // Paquet gardé par le moteur : une nouvelle tentative reste possible.
          set({ phase: 'ready', error: asError(e) });
        }
      },

      skip() {
        const version = get().info?.version;
        if (version) set({ skipped: version });
      },

      set: (patch) => set(patch),
    }),
    {
      name: 'gitsune.updates',
      version: 1,
      partialize: ({ auto, prerelease, skipped, lastCheck }) => ({
        auto,
        prerelease,
        skipped,
        lastCheck,
      }),
    },
  ),
);

/** Mise à jour à signaler (pas ignorée), ou en cours d'installation. */
export const useUpdateToShow = () =>
  useUpdates((s) =>
    s.info && (s.info.version !== s.skipped || s.phase !== 'idle') ? s.info : null,
  );

let started = false;

/**
 * Recherches automatiques (une seule lecture d'un petit manifeste) : peu après le lancement,
 * puis toutes les 6 heures tant que Gitsune reste ouvert. Démarrées une fois par session.
 */
export function startUpdateChecks() {
  if (started) return;
  started = true;
  const run = () => {
    if (useUpdates.getState().auto) void useUpdates.getState().check();
  };
  setTimeout(run, FIRST_CHECK_DELAY);
  setInterval(run, CHECK_INTERVAL);
}
