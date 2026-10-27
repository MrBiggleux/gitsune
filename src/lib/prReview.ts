/**
 * Revue de pull requests côté interface : lecture des patchs de l'hébergeur (blocs au
 * format des diffs locaux, pour réutiliser la coloration), repérage des lignes
 * commentables et lecture de la réponse de l'IA.
 */
import type { useT } from '../i18n';
import type { DiffLine, DiffSide, Hunk, PrThread } from './types';

type Translate = ReturnType<typeof useT>;

/** Patch unifié (sans en-têtes de fichier, tel que GitHub le donne) → blocs numérotés. */
export function parsePatch(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  let current: Hunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  for (const text of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(text);
    if (header) {
      oldNo = Number(header[1]);
      newNo = Number(header[3]);
      current = {
        header: text,
        oldStart: oldNo,
        oldLines: header[2] === undefined ? 1 : Number(header[2]),
        newStart: newNo,
        newLines: header[4] === undefined ? 1 : Number(header[4]),
        lines: [],
      };
      hunks.push(current);
      continue;
    }
    if (!current) continue;
    let line: DiffLine;
    if (text.startsWith('+'))
      line = { kind: 'add', oldNo: null, newNo: newNo++, text: text.slice(1) };
    else if (text.startsWith('-'))
      line = { kind: 'del', oldNo: oldNo++, newNo: null, text: text.slice(1) };
    else if (text.startsWith('\\')) line = { kind: 'meta', oldNo: null, newNo: null, text };
    else line = { kind: 'context', oldNo: oldNo++, newNo: newNo++, text: text.slice(1) };
    current.lines.push(line);
  }
  return hunks;
}

/** Ligne de contexte issue d'une paire « aux espaces près » → ligne ajoutée d'origine. */
export const pairedFrom = new WeakMap<DiffLine, DiffLine>();

/** Au-delà (lignes supprimées × ajoutées d'un bloc), le bloc est laissé tel quel. */
const MAX_WHITESPACE_PAIRS = 250_000;

/**
 * Blocs sans les changements d'espaces (comme `git diff -w`, que l'API des hébergeurs ne
 * propose pas) : dans chaque suite de lignes supprimées et ajoutées, celles qui ne diffèrent
 * que par leurs espaces (plus longue sous-suite commune) redeviennent une ligne de contexte
 * (texte nouveau, deux numéros) ; un bloc sans autre changement disparaît. `keep` : lignes
 * à laisser telles quelles (fil de discussion, commentaire, remarque).
 */
export function ignoreWhitespace(hunks: Hunk[], keep?: (line: DiffLine) => boolean): Hunk[] {
  const bare = (text: string) => text.replace(/\s+/g, '');
  const pairable = (line: DiffLine) => !keep?.(line);
  const out: Hunk[] = [];
  for (const hunk of hunks) {
    const lines: DiffLine[] = [];
    let i = 0;
    while (i < hunk.lines.length) {
      if (hunk.lines[i].kind !== 'del' && hunk.lines[i].kind !== 'add') {
        lines.push(hunk.lines[i++]);
        continue;
      }
      const block: DiffLine[] = [];
      while (
        i < hunk.lines.length &&
        (hunk.lines[i].kind === 'del' || hunk.lines[i].kind === 'add')
      )
        block.push(hunk.lines[i++]);
      lines.push(...pairWhitespace(block, bare, pairable));
    }
    if (lines.some((l) => l.kind === 'add' || l.kind === 'del')) out.push({ ...hunk, lines });
  }
  return out;
}

/** Suite de lignes modifiées, ses paires « mêmes lignes aux espaces près » en contexte. */
function pairWhitespace(
  block: DiffLine[],
  bare: (text: string) => string,
  pairable: (line: DiffLine) => boolean,
): DiffLine[] {
  const dels = block.filter((l) => l.kind === 'del');
  const adds = block.filter((l) => l.kind === 'add');
  if (!dels.length || !adds.length || dels.length * adds.length > MAX_WHITESPACE_PAIRS)
    return block;
  const a = dels.map((l) => (pairable(l) ? bare(l.text) : null));
  const b = adds.map((l) => (pairable(l) ? bare(l.text) : null));
  // Plus longue sous-suite commune (programmation dynamique, de la fin vers le début).
  const width = b.length + 1;
  const lcs = new Uint32Array((a.length + 1) * width);
  for (let x = a.length - 1; x >= 0; x--)
    for (let y = b.length - 1; y >= 0; y--)
      lcs[x * width + y] =
        a[x] !== null && a[x] === b[y]
          ? lcs[(x + 1) * width + y + 1] + 1
          : Math.max(lcs[(x + 1) * width + y], lcs[x * width + y + 1]);
  if (!lcs[0]) return block;
  const out: DiffLine[] = [];
  let pendingDels: DiffLine[] = [];
  let pendingAdds: DiffLine[] = [];
  const flush = () => {
    out.push(...pendingDels, ...pendingAdds);
    pendingDels = [];
    pendingAdds = [];
  };
  let x = 0;
  let y = 0;
  while (x < a.length && y < b.length) {
    if (a[x] !== null && a[x] === b[y]) {
      flush();
      const line: DiffLine = {
        kind: 'context',
        oldNo: dels[x].oldNo,
        newNo: adds[y].newNo,
        text: adds[y].text,
      };
      pairedFrom.set(line, adds[y]);
      out.push(line);
      x++;
      y++;
    } else if (lcs[(x + 1) * width + y] >= lcs[x * width + y + 1]) pendingDels.push(dels[x++]);
    else pendingAdds.push(adds[y++]);
  }
  pendingDels.push(...dels.slice(x));
  pendingAdds.push(...adds.slice(y));
  flush();
  return out;
}

/** Ligne visée par un commentaire : côté, numéro, et numéro de l'autre côté (contexte). */
export interface LineTarget {
  side: DiffSide;
  line: number;
  other: number | null;
}

/** Côté et numéro qu'un commentaire viserait sur cette ligne (`null` : non commentable). */
export function lineTarget(line: DiffLine): LineTarget | null {
  if (line.kind === 'del' && line.oldNo !== null)
    return { side: 'left', line: line.oldNo, other: null };
  if ((line.kind === 'add' || line.kind === 'context') && line.newNo !== null)
    return { side: 'right', line: line.newNo, other: line.kind === 'context' ? line.oldNo : null };
  return null;
}

/** Clé d'une ligne d'un fichier, d'un côté : `chemin|right|12`. */
export const lineKey = (path: string, side: DiffSide, line: number) => `${path}|${side}|${line}`;

/** Fils de discussion rangés par ligne (les obsolètes, sans ligne, à part). */
export function threadsByLine(threads: PrThread[]) {
  const byLine = new Map<string, PrThread[]>();
  const outdated: PrThread[] = [];
  for (const thread of threads) {
    if (thread.line === null) {
      outdated.push(thread);
      continue;
    }
    const key = lineKey(thread.path, thread.side, thread.line);
    byLine.set(key, [...(byLine.get(key) ?? []), thread]);
  }
  return { byLine, outdated };
}

export type FindingSeverity = 'blocking' | 'warning' | 'suggestion';

/** Remarque de l'IA, localisée (ou générale si sa ligne n'est pas dans le diff). */
export interface AiFinding {
  id: string;
  path: string | null;
  line: number | null;
  side: DiffSide;
  severity: FindingSeverity;
  body: string;
}

export interface AiReview {
  summary: string;
  findings: AiFinding[];
}

const SEVERITIES: FindingSeverity[] = ['blocking', 'warning', 'suggestion'];

/**
 * Réponse de l'IA (`{ summary, findings[] }`), tolérante : bloc ```json, texte autour,
 * champs manquants. `null` si aucun objet JSON n'y figure.
 */
export function parseAiReview(text: string): AiReview | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as { summary?: unknown; findings?: unknown };
  const findings = (Array.isArray(data.findings) ? data.findings : [])
    .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
    .map((f, i): AiFinding | null => {
      const body = typeof f.body === 'string' ? f.body.trim() : '';
      if (!body) return null;
      const severity = SEVERITIES.includes(f.severity as FindingSeverity)
        ? (f.severity as FindingSeverity)
        : 'suggestion';
      const line = Number(f.line);
      return {
        id: `ai-${i}`,
        path: typeof f.path === 'string' && f.path ? f.path : null,
        line: Number.isInteger(line) && line > 0 ? line : null,
        side: f.side === 'left' ? 'left' : 'right',
        severity,
        body,
      };
    })
    .filter((f): f is AiFinding => !!f)
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
  return { summary: typeof data.summary === 'string' ? data.summary.trim() : '', findings };
}

/**
 * Numéro de l'autre côté pour une ligne de contexte d'un fichier (`null` : ligne ajoutée ou
 * supprimée, ou absente du diff) : une remarque de l'IA ne donne que son côté et son numéro.
 */
export function otherLineOf(
  files: { path: string; patch: string | null }[],
  path: string,
  side: DiffSide,
  line: number,
): number | null {
  const patch = files.find((f) => f.path === path)?.patch;
  if (!patch || side === 'left') return null;
  for (const hunk of parsePatch(patch))
    for (const l of hunk.lines) if (l.newNo === line) return l.kind === 'context' ? l.oldNo : null;
  return null;
}

/** Lignes commentables des patchs (`chemin|côté|ligne`) : les remarques hors diff sont générales. */
export function commentableLines(files: { path: string; patch: string | null }[]): Set<string> {
  const keys = new Set<string>();
  for (const file of files) {
    if (!file.patch) continue;
    for (const hunk of parsePatch(file.patch))
      for (const line of hunk.lines) {
        const target = lineTarget(line);
        if (target) keys.add(lineKey(file.path, target.side, target.line));
      }
  }
  return keys;
}

/** Ligne (ou plage) d'un fil, telle qu'affichée : « L12 », « L12–14 », « ancienne L7 ». */
export function lineLabel(
  t: Translate,
  line: number | null,
  startLine?: number | null,
  side: 'left' | 'right' = 'right',
) {
  if (line === null) return t('review.thread.outdatedLine');
  const range = startLine && startLine < line ? `${startLine}–${line}` : `${line}`;
  return t(side === 'left' ? 'review.lineOld' : 'review.line', { line: range });
}
