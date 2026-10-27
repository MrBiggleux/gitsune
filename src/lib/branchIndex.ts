import type { RefInfo } from './types';

/** Branche locale et branche distante d'un nom de branche (`feature/x`). */
export interface BranchRefs {
  local: RefInfo | null;
  remote: RefInfo | null;
}

const NONE: BranchRefs = { local: null, remote: null };
const cache = new WeakMap<RefInfo[], Map<string, BranchRefs>>();

/**
 * Index des branches par nom, calculé une fois par liste de références (le store garde la
 * même liste tant qu'elle ne change pas) : chaque carte de PR y trouve sa branche sans
 * parcourir des milliers de références. Branche distante : `origin/feature/x` pour
 * `feature/x` (premier remote trouvé, comme `find` dans l'ordre de la liste).
 */
export function branchIndex(refs: RefInfo[]): Map<string, BranchRefs> {
  let index = cache.get(refs);
  if (index) return index;
  const built = new Map<string, BranchRefs>();
  const entry = (name: string) => {
    let found = built.get(name);
    if (!found) built.set(name, (found = { local: null, remote: null }));
    return found;
  };
  for (const ref of refs) {
    if (ref.kind === 'local') {
      const found = entry(ref.shorthand);
      found.local ??= ref;
    } else if (ref.kind === 'remote') {
      for (let i = ref.shorthand.indexOf('/'); i >= 0; i = ref.shorthand.indexOf('/', i + 1)) {
        const found = entry(ref.shorthand.slice(i + 1));
        found.remote ??= ref;
      }
    }
  }
  index = built;
  cache.set(refs, index);
  return index;
}

export const branchRefsOf = (refs: RefInfo[] | undefined, branch: string): BranchRefs =>
  (refs && branchIndex(refs).get(branch)) || NONE;
