import { useEffect } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { SourceCheck, SourcesInfo } from '../lib/types';
import { attempt, notify } from './toasts';

/**
 * Sources partagées (hooks et skills d'équipe) : état affiché dans les paramètres,
 * vérifications en arrière-plan et notifications des mises à jour.
 */
interface SourcesState {
  info: SourcesInfo | null;
  /** Vérification en cours (une seule à la fois : le moteur les sérialise aussi). */
  checking: boolean;
  /** Mises à jour déjà signalées (`id:version`), pour ne pas les annoncer à chaque contrôle. */
  announced: string[];
  load: () => Promise<void>;
  set: (info: SourcesInfo) => void;
  /** Vérifie une source (ou toutes) ; `silent` : contrôle d'arrière-plan, sans erreur affichée. */
  check: (id: string | null, silent?: boolean) => Promise<void>;
}

export const useSources = create<SourcesState>()(
  persist(
    (set, get) => ({
      info: null,
      checking: false,
      announced: [],
      async load() {
        const info = await backend.sourcesInfo().catch(() => null);
        if (info) set({ info });
      },
      set: (info) => set({ info }),
      async check(id, silent = false) {
        if (get().checking) return;
        set({ checking: true });
        try {
          const result = silent
            ? await backend.checkSources(id).catch(() => null)
            : await attempt(t('sources.failed.action'), () => backend.checkSources(id));
          if (!result) return;
          set({ info: result.info });
          announce(result.results, silent);
          if (!silent && result.results.every((r) => !r.available && !r.applied && !r.error))
            notify.info(t('sources.notify.upToDate'));
        } finally {
          set({ checking: false });
        }
      },
    }),
    {
      name: 'gitsune.sources',
      version: 1,
      partialize: ({ announced }) => ({ announced }),
    },
  ),
);

/** Notifications d'une vérification : mises à jour proposées ou appliquées, erreurs. */
function announce(results: SourceCheck[], silent: boolean) {
  const { announced } = useSources.getState();
  const seen = new Set(announced);
  for (const r of results) {
    if (r.applied) {
      // Ajouts acceptés par les réglages de la source : listés (gardés dans la cloche).
      notify.success(
        t('sources.notify.applied', { name: r.name, version: r.applied }),
        r.added?.length ? r.added.map((line) => `• ${line}`).join('\n') : undefined,
      );
    } else if (r.available) {
      const key = `${r.id}:${r.available}`;
      // Contrôle d'arrière-plan : chaque version n'est annoncée qu'une fois.
      if (silent && seen.has(key)) continue;
      seen.add(key);
      const source = useSources.getState().info?.sources.find((s) => s.id === r.id);
      const detail = source?.changelog
        .slice(0, 5)
        .map((c) => `• ${c.summary}`)
        .join('\n');
      // Mise à jour automatique retenue (droits élargis) : signalée comme telle.
      if (r.review?.length) {
        notify.error(
          t('sources.notify.review', { name: r.name, version: r.available }),
          r.review.map((line) => `• ${line}`).join('\n'),
        );
      } else {
        notify.info(
          t('sources.notify.available', { name: r.name, version: r.available }),
          detail || undefined,
        );
      }
    } else if (r.error && !silent) {
      notify.error(t('sources.failed.check', { name: r.name }), r.error);
    }
  }
  useSources.setState({ announced: [...seen].slice(-100) });
}

/** Premier contrôle après le démarrage : l'interface d'abord, le réseau ensuite. */
const STARTUP_DELAY = 15_000;

/**
 * Contrôles d'arrière-plan des sources : peu après le démarrage, puis à l'intervalle
 * choisi (en heures ; 0 : au démarrage seulement). À monter une fois (App).
 */
export function useSourcesSchedule() {
  const hours = useSources((s) => s.info?.checkHours);
  useEffect(() => {
    void useSources.getState().load();
  }, []);
  useEffect(() => {
    if (hours === undefined) return;
    const run = () => {
      // Sans source, rien à vérifier (ni réseau, ni notification).
      if (useSources.getState().info?.sources.length) void useSources.getState().check(null, true);
    };
    const first = setTimeout(run, STARTUP_DELAY);
    const every = hours > 0 ? setInterval(run, hours * 3_600_000) : undefined;
    return () => {
      clearTimeout(first);
      if (every) clearInterval(every);
    };
  }, [hours]);
}
