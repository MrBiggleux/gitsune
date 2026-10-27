/**
 * Démo : recalcule les blocs d'un diff simulé avec un autre nombre de lignes de contexte.
 * Les blocs simulés n'ont que 3 lignes de contexte : les lignes manquantes du fichier sont
 * inventées (de façon déterministe), puis les blocs sont reformés comme le ferait Git.
 */
import type { DiffLine, Hunk } from '../types';

/** Lignes inventées entre les blocs et après le dernier. */
const TRAILING = 12;

function filler(seed: number, n: number) {
  const words = ['config', 'options', 'state', 'result', 'value', 'items', 'index', 'path'];
  const word = words[(seed + n) % words.length];
  const forms = [
    () => `  const ${word}${n % 7} = ${word}.get(${n % 5});`,
    () => `  // ${word} : étape ${n % 9}`,
    () => '',
    () => `  if (!${word}) return null;`,
    () => `  ${word}.push(${n});`,
  ];
  return forms[(seed * 3 + n) % forms.length]();
}

/**
 * Toutes les lignes du fichier (contexte inventé compris), dans l'ordre, avec pour chacune
 * le bloc d'origine (-1 : ligne inventée).
 */
function fullFile(hunks: Hunk[], seed: number) {
  const lines: DiffLine[] = [];
  const origins: number[] = [];
  /** Rang de la ligne dans son bloc d'origine (-1 : ligne inventée). */
  const ranks: number[] = [];
  let oldNo = 1;
  let newNo = 1;
  const fill = (untilOld: number) => {
    while (oldNo < untilOld) {
      lines.push({ kind: 'context', oldNo, newNo, text: filler(seed, oldNo) });
      origins.push(-1);
      ranks.push(-1);
      oldNo++;
      newNo++;
    }
  };
  hunks.forEach((hunk, index) => {
    fill(hunk.oldLines === 0 ? hunk.oldStart + 1 : hunk.oldStart);
    hunk.lines.forEach((line, rank) => {
      lines.push({ ...line });
      origins.push(index);
      ranks.push(rank);
      if (line.kind !== 'add') oldNo++;
      if (line.kind !== 'del') newNo++;
    });
  });
  fill(oldNo + TRAILING);
  return { lines, origins, ranks };
}

/** Plages [début, fin] de lignes autour des modifications, fusionnées quand elles se touchent. */
function rangesOf(lines: DiffLine[], context: number) {
  const ranges: [number, number][] = [];
  lines.forEach((line, i) => {
    if (line.kind !== 'add' && line.kind !== 'del') return;
    const start = Math.max(0, i - context);
    const end = Math.min(lines.length - 1, i + context);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else ranges.push([start, end]);
  });
  return ranges;
}

const untouched = (hunks: Hunk[]) =>
  hunks.length === 1 && hunks[0].lines.every((l) => l.kind !== 'context');

/** Blocs d'origine couverts par le bloc `index` reformé (indexation d'un bloc). */
export function coveredHunks(hunks: Hunk[], context: number, index: number, seed = 0): number[] {
  if (untouched(hunks)) return index === 0 ? [0] : [];
  const { lines, origins } = fullFile(hunks, seed);
  const range = rangesOf(lines, context)[index];
  if (!range) return [];
  const set = new Set(origins.slice(range[0], range[1] + 1).filter((o) => o >= 0));
  return [...set];
}

/** Reforme les blocs avec `context` lignes de contexte (très grand : fichier entier). */
export function rehunk(hunks: Hunk[], context: number, seed = 0): Hunk[] {
  if (!hunks.length) return hunks;
  // Fichier ajouté ou supprimé : un seul bloc, rien à reformer.
  if (untouched(hunks)) return hunks;
  const { lines } = fullFile(hunks, seed);
  return rangesOf(lines, context).map(([start, end]) => {
    const slice = lines.slice(start, end + 1);
    const first = slice[0];
    const oldStart = first.oldNo ?? slice.find((l) => l.oldNo !== null)?.oldNo ?? 0;
    const newStart = first.newNo ?? slice.find((l) => l.newNo !== null)?.newNo ?? 0;
    const oldLines = slice.filter((l) => l.kind !== 'add').length;
    const newLines = slice.filter((l) => l.kind !== 'del').length;
    return {
      header: `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines: slice,
    };
  });
}

/**
 * Ligne d'origine (bloc simulé, rang dans ce bloc) de chaque ligne choisie d'un diff
 * reformé avec `context` lignes de contexte ; les lignes inventées sont écartées.
 */
export function originsOfLines(
  hunks: Hunk[],
  context: number,
  picked: { hunk: number; line: number }[],
  seed = 0,
): { hunk: number; line: number }[] {
  if (untouched(hunks)) return picked.filter((p) => p.hunk === 0);
  const { lines, origins, ranks } = fullFile(hunks, seed);
  const ranges = rangesOf(lines, context);
  return picked.flatMap((p) => {
    const range = ranges[p.hunk];
    const at = range ? range[0] + p.line : -1;
    if (!range || at > range[1] || origins[at] < 0) return [];
    return [{ hunk: origins[at], line: ranks[at] }];
  });
}

/** Bloc dont les lignes sont renumérotées à partir de ses débuts, ou `null` sans modification. */
function hunkOf(lines: DiffLine[], oldStart: number, newStart: number): Hunk | null {
  if (!lines.some((l) => l.kind === 'add' || l.kind === 'del')) return null;
  let oldNo = oldStart;
  let newNo = newStart;
  const out = lines.map((l) => {
    const line = {
      ...l,
      oldNo: l.kind === 'add' ? null : oldNo,
      newNo: l.kind === 'del' ? null : newNo,
    };
    if (l.kind !== 'add') oldNo++;
    if (l.kind !== 'del') newNo++;
    return line;
  });
  const oldLines = out.filter((l) => l.kind !== 'add').length;
  const newLines = out.filter((l) => l.kind !== 'del').length;
  return {
    header: `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
    oldStart,
    oldLines,
    newStart,
    newLines,
    lines: out,
  };
}

/**
 * Sépare un bloc simulé en deux : les modifications choisies (`picked`, rangs de lignes) et
 * le reste, tel qu'il se lit une fois les premières appliquées (indexation d'une ligne).
 */
export function splitHunk(hunk: Hunk, picked: ReadonlySet<number>) {
  const chosen: DiffLine[] = [];
  const rest: DiffLine[] = [];
  hunk.lines.forEach((line, i) => {
    const sel = picked.has(i);
    if (line.kind === 'add') {
      if (sel) chosen.push(line);
      rest.push(sel ? { ...line, kind: 'context' } : line);
    } else if (line.kind === 'del') {
      chosen.push(sel ? line : { ...line, kind: 'context' });
      if (!sel) rest.push(line);
    } else {
      chosen.push(line);
      rest.push(line);
    }
  });
  return {
    picked: hunkOf(chosen, hunk.oldStart, hunk.oldStart),
    rest: hunkOf(rest, hunk.oldStart, hunk.newStart),
  };
}
