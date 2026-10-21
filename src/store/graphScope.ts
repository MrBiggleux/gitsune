import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { RefInfo, RepoInfo } from '../lib/types';

/**
 * Portée du graphe des commits : toutes les branches, la branche courante (suit HEAD,
 * même après un checkout) ou une branche choisie (son historique seulement).
 */
export type GraphScope =
  { kind: 'all' } | { kind: 'current' } | { kind: 'branch'; ref: string; label: string };

export const ALL_BRANCHES: GraphScope = { kind: 'all' };

interface GraphScopeState {
  /** Portée choisie par dépôt (chemin) ; absente : toutes les branches. */
  scopes: Record<string, GraphScope>;
  set: (path: string, scope: GraphScope) => void;
}

/** Mémorisé par dépôt : chaque dépôt rouvre le graphe tel qu'on l'a laissé. */
export const useGraphScope = create<GraphScopeState>()(
  persist(
    (set) => ({
      scopes: {},
      set: (path, scope) =>
        set((s) => {
          const scopes = { ...s.scopes };
          if (scope.kind === 'all') delete scopes[path];
          else scopes[path] = scope;
          return { scopes };
        }),
    }),
    { name: 'gitsune.graphScope', version: 1 },
  ),
);

export const scopeOf = (path: string): GraphScope =>
  useGraphScope.getState().scopes[path] ?? ALL_BRANCHES;

/** Point de départ de l'historique transmis au moteur (`null` : toutes les branches). */
export function scopeBranch(scope: GraphScope): string | null {
  return scope.kind === 'all' ? null : scope.kind === 'current' ? 'HEAD' : scope.ref;
}

/** La branche courante est-elle dans la portée (ligne des modifications en cours) ? */
export function scopeIncludesHead(scope: GraphScope, info: RepoInfo | null | undefined) {
  if (scope.kind !== 'branch') return true;
  return !!info?.head.branch && scope.ref === `refs/heads/${info.head.branch}`;
}

/** Portée sur une branche de la liste des références. */
export const branchScope = (ref: RefInfo): GraphScope => ({
  kind: 'branch',
  ref: ref.name,
  label: ref.shorthand,
});
