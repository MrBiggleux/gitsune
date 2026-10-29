import type { DiffLine } from './types';

/** Ligne du côte à côte : ancienne version à gauche, nouvelle à droite (`null` : vide). */
export interface DiffPair {
  left: DiffLine | null;
  right: DiffLine | null;
}

/**
 * Côte à côte : chaque bloc de suppressions aligné avec les ajouts qui le suivent ; une
 * ligne de contexte (ou méta) est la même des deux côtés.
 */
export function pairDiffLines(lines: DiffLine[]): DiffPair[] {
  const pairs: DiffPair[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.kind === 'context' || line.kind === 'meta') {
      pairs.push({ left: line, right: line });
      i++;
      continue;
    }
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (lines[i]?.kind === 'del') dels.push(lines[i++]);
    while (lines[i]?.kind === 'add') adds.push(lines[i++]);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++)
      pairs.push({ left: dels[k] ?? null, right: adds[k] ?? null });
  }
  return pairs;
}
