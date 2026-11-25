/**
 * Nettoyage des branches locales : celles qu'on peut supprimer sans rien perdre (fusionnées
 * dans la branche principale) et celles dont la branche distante a été supprimée (souvent
 * après la fusion de leur pull request). Fonctions pures, testées dans `pruneBranches.test.ts`.
 */
import type { MergeState, RefInfo } from './types';

export interface PruneCandidate {
  name: string;
  /** Branche suivie supprimée sur le serveur. */
  gone: boolean;
  /** État de fusion dans la branche principale (`null` : pas encore calculé). */
  merge: MergeState | null;
}

/** Fusionnée dans la branche principale (directement, par squash ou par rebase). */
export const isMerged = (c: PruneCandidate) => !!c.merge && c.merge.status !== 'not-merged';

/**
 * Branches locales à examiner : toutes sauf la courante et les branches principales
 * (`mains`, noms locaux).
 */
export function pruneScope(refs: RefInfo[], mains: ReadonlySet<string>) {
  return refs.filter((r) => r.kind === 'local' && !r.isHead && !mains.has(r.shorthand));
}

/**
 * Candidates au nettoyage, les fusionnées d'abord puis par nom : fusionnées dans la branche
 * principale, ou branche distante supprimée. Les autres (travail en cours, encore sur le
 * serveur) ne sont pas proposées.
 */
export function pruneCandidates(
  scope: RefInfo[],
  states: ReadonlyMap<string, MergeState>,
): PruneCandidate[] {
  return scope
    .map((r) => ({
      name: r.shorthand,
      gone: !!r.upstreamGone,
      merge: states.get(r.shorthand) ?? null,
    }))
    .filter((c) => c.gone || isMerged(c))
    .sort((a, b) => Number(isMerged(b)) - Number(isMerged(a)) || a.name.localeCompare(b.name));
}

/** Cochées d'office : seulement celles dont tout le travail est dans la branche principale. */
export const preselected = (candidates: PruneCandidate[]) =>
  new Set(candidates.filter(isMerged).map((c) => c.name));
