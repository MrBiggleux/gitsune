import { useEffect } from 'react';
import { create } from 'zustand';
import { statusSourceOf } from '@bestiaire/connectors';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { HostHealth, HostStatus, StatusSource } from '../lib/types';
import { useRepos } from './repos';

/**
 * État public des hébergeurs (GitHub, Bitbucket, Azure DevOps, GitLab.com), lu sur leur page
 * de statut, sans compte : une lecture toutes les 5 minutes au plus par hébergeur, partagée
 * par tous les onglets, seulement quand un dépôt de cet hébergeur est affiché et la fenêtre
 * visible. Jamais bloquant : sans réponse, la pastille reste grise.
 */
export interface HostStatusEntry {
  data: HostStatus | null;
  error: unknown;
  loading: boolean;
  /** Fin de la dernière lecture (ms), réussie ou non. */
  at: number;
}

interface HostStatusState {
  entries: Partial<Record<StatusSource, HostStatusEntry>>;
}

export const useHostStatus = create<HostStatusState>()(() => ({ entries: {} }));

/** Durée pendant laquelle un état lu n'est pas relu. */
export const STATUS_FRESH_MS = 5 * 60_000;
/** Vérification de fraîcheur (la lecture elle-même reste espacée de `STATUS_FRESH_MS`). */
const CHECK_MS = 60_000;

const setEntry = (source: StatusSource, entry: HostStatusEntry) =>
  useHostStatus.setState((s) => ({ entries: { ...s.entries, [source]: entry } }));

/** Lit l'état de `source` s'il est périmé (ou toujours avec `force`). */
export async function loadHostStatus(source: StatusSource, force = false) {
  const current = useHostStatus.getState().entries[source];
  if (current?.loading) return;
  if (!force && current && Date.now() - current.at < STATUS_FRESH_MS) return;
  setEntry(source, {
    data: current?.data ?? null,
    error: null,
    loading: true,
    at: current?.at ?? 0,
  });
  try {
    const data = await backend.hostStatus(source);
    setEntry(source, { data, error: null, loading: false, at: Date.now() });
  } catch (error) {
    // Dernier état connu gardé (une coupure passagère n'efface pas un incident en cours).
    setEntry(source, { data: current?.data ?? null, error, loading: false, at: Date.now() });
  }
}

/**
 * Garde l'état de `source` à jour tant que le composant est affiché : lu à l'affichage,
 * puis revérifié chaque minute (relu au-delà de 5 minutes), fenêtre visible seulement.
 */
export function useHostStatusPolling(source: StatusSource | null) {
  useEffect(() => {
    if (!source) return;
    const check = () => {
      if (document.visibilityState === 'visible') void loadHostStatus(source);
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [source]);
}

/** Page de statut du remote principal d'un dépôt (origin d'abord), ou `null`. */
export function statusSourceOfRepo(path: string): StatusSource | null {
  const remotes = useRepos.getState().repos[path]?.info?.remotes ?? [];
  const main = remotes.find((r) => r.name === 'origin') ?? remotes[0];
  return main?.hosted ? statusSourceOf(main.hosted.host) : null;
}

/** Nom de l'hébergeur d'une source. */
export const SOURCE_NAMES: Record<StatusSource, string> = {
  github: 'GitHub',
  bitbucket: 'Bitbucket',
  'azure-devops': 'Azure DevOps',
  gitlab: 'GitLab',
};

/** Clé de traduction d'une santé (`partial-outage` → `partialOutage`). */
export const healthKey = (health: HostHealth) =>
  health.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()) as
    'operational' | 'maintenance' | 'degraded' | 'partialOutage' | 'majorOutage';

/**
 * Phrase à ajouter à un échec réseau (fetch, pull, push) quand l'hébergeur du dépôt signale
 * un problème, d'après le dernier état lu (aucune requête de plus) ; `null` sinon.
 */
export function incidentHint(path: string): string | null {
  const source = statusSourceOfRepo(path);
  const status = source ? useHostStatus.getState().entries[source]?.data : null;
  if (!source || !status || status.health === 'operational') return null;
  return t('hostStatus.failureHint', {
    host: SOURCE_NAMES[source],
    state: status.summary ?? t(`hostStatus.health.${healthKey(status.health)}`),
  });
}
