/**
 * Branche « principale » d'un dépôt, celle où arrivent les pull requests : `develop` de
 * git flow s'il est configuré, sinon la première trouvée parmi develop, main, master,
 * trunk (locale, sinon distante : le checkout crée alors la branche locale qui la suit).
 */
import type { RefInfo } from './types';

/** Branches principales usuelles, par ordre de préférence (après celle de git flow). */
export const MAIN_NAMES = ['develop', 'main', 'master', 'trunk'];

/** Branches principales disponibles, dans l'ordre de préférence, sans `exclude`. */
export function mainBranches(
  refs: RefInfo[] | undefined,
  flowDevelop: string | null | undefined,
  exclude?: string | null,
): RefInfo[] {
  const names = [...new Set([flowDevelop, ...MAIN_NAMES].filter(Boolean) as string[])];
  const out: RefInfo[] = [];
  for (const name of names) {
    if (name === exclude) continue;
    const ref =
      refs?.find((r) => r.kind === 'local' && r.shorthand === name) ??
      refs?.find((r) => r.kind === 'remote' && r.shorthand === `origin/${name}`) ??
      refs?.find((r) => r.kind === 'remote' && r.shorthand.endsWith(`/${name}`));
    if (ref) out.push(ref);
  }
  return out;
}

/** Nom de branche locale d'une référence (`origin/develop` → `develop`). */
export const branchLabel = (ref: RefInfo) =>
  ref.kind === 'remote' ? ref.shorthand.slice(ref.shorthand.indexOf('/') + 1) : ref.shorthand;
