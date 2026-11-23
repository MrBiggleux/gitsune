import { backend } from './backend';
import type { RepoSummary } from './types';

/**
 * Fichiers modifiés des dépôts `paths`, comptés par le moteur (un statut complet chacun,
 * parfois plusieurs secondes sur un gros dépôt sous Windows), `limit` à la fois : `found`
 * reçoit chaque compte dès qu'il arrive, sans attendre le plus lent. `stopped` : l'appelant
 * n'en veut plus (composant démonté, nouveau chargement).
 */
export async function countChanges(
  paths: string[],
  found: (path: string, changes: number | null) => void,
  { limit = 4, stopped = () => false }: { limit?: number; stopped?: () => boolean } = {},
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < paths.length && !stopped()) {
      const path = paths[next++];
      const changes = await backend.changeCount(path).catch(() => null);
      if (!stopped()) found(path, changes);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, paths.length) }, worker));
}

/**
 * Résumés légers fusionnés dans ceux déjà connus : le compte des fichiers modifiés d'avant
 * reste affiché tant que le nouveau n'est pas arrivé (pas de badge qui clignote à chaque
 * rechargement).
 */
export function mergeSummaries(
  known: Record<string, RepoSummary>,
  list: RepoSummary[],
): Record<string, RepoSummary> {
  const next = { ...known };
  for (const s of list)
    next[s.path] = { ...s, changes: s.changes ?? known[s.path]?.changes ?? null };
  return next;
}

/** `summaries` avec le compte `changes` du dépôt `path` (inchangé si le dépôt n'y est pas). */
export function withChanges(
  summaries: Record<string, RepoSummary>,
  path: string,
  changes: number | null,
): Record<string, RepoSummary> {
  const known = summaries[path];
  if (!known || known.changes === changes) return summaries;
  return { ...summaries, [path]: { ...known, changes } };
}
