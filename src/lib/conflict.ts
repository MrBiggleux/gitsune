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

const marker = (line: string, char: string) =>
  line.startsWith(char.repeat(7)) && (line.length === 7 || line[7] === ' ');

export function parseConflicts(text: string): ParsedConflicts {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const trailingEol = text.endsWith(eol);
  const lines = text.split(eol);
  if (trailingEol) lines.pop();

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
