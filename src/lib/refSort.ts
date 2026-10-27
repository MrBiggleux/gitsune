/**
 * Tri des tags : par version (les numéros comparés comme des nombres : 7.0.0.3 > 6.0.0 >
 * 5.2.1 > 3.0.0, pré-versions avant la version finale), par nom, ou par date d'ajout.
 */
import type { RefInfo } from './types';

export type TagSort = 'version' | 'name-asc' | 'name-desc' | 'date';

/** Partie version d'un nom de tag (« v1.2.3 », « release-1.2 », « 1.2.3-beta.1 »). */
const VERSION =
  /^(?:[a-z][a-z0-9_]*?[-_/]?)??v?(\d+(?:\.\d+)*)(?:-([0-9a-z.-]+))?(?:\+[0-9a-z.-]+)?$/i;

interface Parsed {
  numbers: number[];
  pre: string | null;
}

function parse(name: string): Parsed | null {
  const match = VERSION.exec(name.trim());
  if (!match) return null;
  return { numbers: match[1].split('.').map(Number), pre: match[2] ?? null };
}

/** Compare deux pré-versions (« beta.2 » < « beta.10 » < « rc.1 »). */
function comparePre(a: string, b: string) {
  const pa = a.split('.');
  const pb = b.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    const diff =
      !isNaN(nx) && !isNaN(ny) ? nx - ny : !isNaN(nx) ? -1 : !isNaN(ny) ? 1 : x.localeCompare(y);
    if (diff) return diff;
  }
  return 0;
}

/** Ordre croissant des versions ; les noms qui ne sont pas des versions viennent après. */
export function compareVersions(a: string, b: string) {
  return compareParsed(a, parse(a), b, parse(b));
}

/** Comme `compareVersions`, avec les versions déjà lues (tri : une lecture par nom). */
function compareParsed(
  a: string,
  va: ReturnType<typeof parse>,
  b: string,
  vb: ReturnType<typeof parse>,
) {
  if (!va || !vb) {
    if (va) return -1;
    if (vb) return 1;
    return naturalCompare(a, b);
  }
  for (let i = 0; i < Math.max(va.numbers.length, vb.numbers.length); i++) {
    const diff = (va.numbers[i] ?? 0) - (vb.numbers[i] ?? 0);
    if (diff) return diff;
  }
  // Même numéro : la pré-version (1.0.0-beta) précède la version finale (1.0.0).
  if (va.pre !== vb.pre) {
    if (va.pre === null) return 1;
    if (vb.pre === null) return -1;
    return comparePre(va.pre, vb.pre);
  }
  return naturalCompare(a, b);
}

/**
 * Tri « naturel » (les nombres comparés comme des nombres), insensible à la casse. Un seul
 * `Intl.Collator` : `localeCompare` avec options en recrée un à chaque comparaison (coûteux
 * pour trier des milliers de tags ou de branches).
 */
export const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  .compare;

export function sortTags(tags: RefInfo[], mode: TagSort): RefInfo[] {
  const list = tags.slice();
  switch (mode) {
    case 'version':
      // La plus récente en haut ; les tags qui ne sont pas des versions à la fin.
      // Chaque nom lu une fois (et non à chaque comparaison).
      return list
        .map((ref) => ({ ref, v: parse(ref.shorthand) }))
        .sort((a, b) => {
          if (!a.v !== !b.v) return a.v ? -1 : 1;
          return a.v
            ? compareParsed(b.ref.shorthand, b.v, a.ref.shorthand, a.v)
            : naturalCompare(a.ref.shorthand, b.ref.shorthand);
        })
        .map(({ ref }) => ref);
    case 'name-asc':
      return list.sort((a, b) => naturalCompare(a.shorthand, b.shorthand));
    case 'name-desc':
      return list.sort((a, b) => naturalCompare(b.shorthand, a.shorthand));
    case 'date':
      return list.sort(
        (a, b) => (b.time ?? 0) - (a.time ?? 0) || compareVersions(b.shorthand, a.shorthand),
      );
  }
}
