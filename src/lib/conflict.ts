/**
 * Marqueurs de conflit dans un fichier (`<<<<<<<`, `|||||||` en style diff3, `=======`,
 * `>>>>>>>`) : découpage en blocs communs et en conflits, puis reconstruction du fichier à
 * partir des choix faits pour chaque conflit.
 */

export type ConflictChoice = 'ours' | 'theirs' | 'ours-theirs' | 'theirs-ours' | 'base' | 'none';

export interface CommonChunk {
  kind: 'common';
  lines: string[];
}

export interface ConflictChunk {
  kind: 'conflict';
  /** Rang du conflit dans le fichier (0, 1…). */
  index: number;
  ours: string[];
  theirs: string[];
  /** Version d'origine (style diff3 uniquement). */
  base: string[] | null;
  oursLabel: string;
  theirsLabel: string;
}

export type Chunk = CommonChunk | ConflictChunk;

export interface ParsedConflicts {
  chunks: Chunk[];
  count: number;
  /** Fin de ligne du fichier, conservée à la reconstruction. */
  eol: '\n' | '\r\n';
  /** Le fichier se termine par une fin de ligne. */
  trailingEol: boolean;
}

/** Ligne de marqueur (`<<<<<<<`, `|||||||`, `=======`, `>>>>>>>`), suivie d'un libellé ou non. */
const marker = (line: string, char: string) =>
  line.startsWith(char.repeat(7)) && (line.length === 7 || line[7] === ' ' || line[7] === '\t');

/**
 * Le texte contient encore un début ou une fin de conflit (`<<<<<<<` ou `>>>>>>>` en tête de
 * ligne) : un résultat ainsi marqué comme résolu laisserait les marqueurs dans le fichier.
 */
export const hasConflictMarkers = (text: string) =>
  text.split('\n').some((raw) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    return marker(line, '<') || marker(line, '>');
  });

export function parseConflicts(text: string): ParsedConflicts {
  // Fins de ligne lues ligne par ligne : un fichier aux fins de ligne mêlées (CRLF sous
  // Windows, LF des marqueurs écrits par un outil, ou l'inverse) garde tous ses marqueurs
  // reconnus ; il est réécrit avec sa fin de ligne majoritaire.
  const raw = text.split('\n');
  const trailingEol = raw.length > 1 && raw[raw.length - 1] === '';
  if (trailingEol) raw.pop();
  let crlf = 0;
  const lines = raw.map((line) => {
    if (!line.endsWith('\r')) return line;
    crlf++;
    return line.slice(0, -1);
  });
  const eol: '\n' | '\r\n' = crlf > 0 && crlf >= lines.length - crlf ? '\r\n' : '\n';

  const chunks: Chunk[] = [];
  let common: string[] = [];
  let count = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!marker(line, '<')) {
      common.push(line);
      i++;
      continue;
    }
    // Cherche la fin du conflit ; marqueurs incomplets : le texte reste tel quel.
    const ours: string[] = [];
    const theirs: string[] = [];
    let base: string[] | null = null;
    let section: 'ours' | 'base' | 'theirs' = 'ours';
    let end = -1;
    let theirsLabel = '';
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (section === 'ours' && marker(l, '|')) {
        section = 'base';
        base = [];
      } else if (section !== 'theirs' && marker(l, '=')) {
        section = 'theirs';
      } else if (section === 'theirs' && marker(l, '>')) {
        end = j;
        theirsLabel = l.slice(8).trim();
        break;
      } else if (marker(l, '<')) {
        // Un nouveau début avant la fin : le premier était incomplet (ou imbriqué, ce que
        // Git ne produit pas) ; il reste tel quel et la lecture reprend ici.
        break;
      } else if (section === 'ours') ours.push(l);
      else if (section === 'base') base!.push(l);
      else theirs.push(l);
    }
    if (end < 0) {
      common.push(line);
      i++;
      continue;
    }
    if (common.length) chunks.push({ kind: 'common', lines: common });
    common = [];
    chunks.push({
      kind: 'conflict',
      index: count++,
      ours,
      theirs,
      base,
      oursLabel: line.slice(8).trim(),
      theirsLabel,
    });
    i = end + 1;
  }
  if (common.length) chunks.push({ kind: 'common', lines: common });
  return { chunks, count, eol, trailingEol };
}

/** Lignes retenues pour un conflit selon le choix (`none` : marqueurs conservés). */
export function resolveChunk(chunk: ConflictChunk, choice: ConflictChoice): string[] {
  switch (choice) {
    case 'ours':
      return chunk.ours;
    case 'theirs':
      return chunk.theirs;
    case 'ours-theirs':
      return [...chunk.ours, ...chunk.theirs];
    case 'theirs-ours':
      return [...chunk.theirs, ...chunk.ours];
    case 'base':
      return chunk.base ?? [];
    case 'none':
      return [
        `<<<<<<< ${chunk.oursLabel}`.trimEnd(),
        ...chunk.ours,
        ...(chunk.base ? ['|||||||', ...chunk.base] : []),
        '=======',
        ...chunk.theirs,
        `>>>>>>> ${chunk.theirsLabel}`.trimEnd(),
      ];
  }
}

/**
 * Reconstruit le fichier. `choices[i]` : choix du conflit `i` ; `custom[i]` : texte saisi
 * à la main pour ce conflit (prioritaire).
 */
export function buildResolution(
  parsed: ParsedConflicts,
  choices: ConflictChoice[],
  custom: (string | undefined)[] = [],
): string {
  const lines = parsed.chunks.flatMap((chunk) => {
    if (chunk.kind === 'common') return chunk.lines;
    const text = custom[chunk.index];
    if (text !== undefined) return text === '' ? [] : text.split(/\r?\n/);
    return resolveChunk(chunk, choices[chunk.index] ?? 'none');
  });
  const body = lines.join(parsed.eol);
  return parsed.trailingEol && lines.length ? body + parsed.eol : body;
}

/** Nombre de conflits encore sans choix. */
export const unresolvedCount = (
  parsed: ParsedConflicts,
  choices: ConflictChoice[],
  custom: (string | undefined)[] = [],
) =>
  parsed.chunks.filter(
    (c) =>
      c.kind === 'conflict' &&
      custom[c.index] === undefined &&
      (choices[c.index] ?? 'none') === 'none',
  ).length;

/* ── Espaces ignorés ─────────────────────────────────────────────────────── */

/** Ligne sans ses espaces ni tabulations (comparaison façon `git diff -w`). */
export const withoutWhitespace = (line: string) => line.replace(/\s+/g, '');

/**
 * Les deux côtés d'un conflit ne diffèrent que par des espaces : indentation, espaces de
 * fin de ligne, lignes vides. Garder l'un ou l'autre ne change rien au code.
 */
export function whitespaceOnly(chunk: ConflictChunk): boolean {
  const significant = (lines: string[]) => lines.map(withoutWhitespace).filter(Boolean);
  const ours = significant(chunk.ours);
  const theirs = significant(chunk.theirs);
  return ours.length === theirs.length && ours.every((line, i) => line === theirs[i]);
}

/** Au-delà (lignes d'un côté × lignes de l'autre), toutes les lignes sont marquées. */
const MAX_COMPARE = 1_000_000;

/**
 * Lignes propres à chaque côté d'un conflit (absentes de l'autre côté), d'après la plus
 * longue sous-suite commune : ce sont elles qui sont mises en évidence. Avec
 * `ignoreWhitespace`, deux lignes qui ne diffèrent que par des espaces sont identiques.
 */
export function changedLines(
  a: string[],
  b: string[],
  ignoreWhitespace: boolean,
): { a: boolean[]; b: boolean[] } {
  if (a.length * b.length > MAX_COMPARE) {
    return { a: a.map(() => true), b: b.map(() => true) };
  }
  const key = ignoreWhitespace ? withoutWhitespace : (line: string) => line;
  const ka = a.map(key);
  const kb = b.map(key);
  // Table de la plus longue sous-suite commune, remplie depuis la fin.
  const width = kb.length + 1;
  const lcs = new Uint32Array((ka.length + 1) * width);
  for (let i = ka.length - 1; i >= 0; i--) {
    for (let j = kb.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        ka[i] === kb[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }
  const changedA = a.map(() => true);
  const changedB = b.map(() => true);
  let i = 0;
  let j = 0;
  while (i < ka.length && j < kb.length) {
    if (ka[i] === kb[j]) {
      changedA[i++] = false;
      changedB[j++] = false;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) i++;
    else j++;
  }
  return { a: changedA, b: changedB };
}
