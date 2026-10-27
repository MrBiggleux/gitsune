import type { Token } from './highlight';

/**
 * Recherche dans un diff (Ctrl+F) : les listes de lignes sont virtualisées, la recherche
 * du navigateur ne voit que les lignes affichées. Ici, toutes les lignes sont parcourues,
 * et les correspondances surlignées dans le texte coloré.
 */

/** Correspondances au plus (au-delà, le compteur l'indique). */
export const MAX_MATCHES = 10_000;

/** Portion surlignée d'une ligne (indices dans son texte). */
export interface Mark {
  start: number;
  end: number;
}

/** Correspondance : la ligne qui la contient et sa position dans le texte. */
export interface Match<L> extends Mark {
  line: L;
}

/**
 * Correspondances de `query` dans les lignes, dans l'ordre (une ligne peut en avoir
 * plusieurs). Sans distinction de casse sauf `caseSensitive`.
 */
export function findMatches<L>(
  lines: Iterable<L>,
  textOf: (line: L) => string,
  query: string,
  caseSensitive: boolean,
  max = MAX_MATCHES,
): Match<L>[] {
  if (!query) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const out: Match<L>[] = [];
  for (const line of lines) {
    const raw = textOf(line);
    const text = caseSensitive ? raw : raw.toLowerCase();
    let from = 0;
    for (;;) {
      const at = text.indexOf(needle, from);
      if (at < 0) break;
      out.push({ line, start: at, end: at + needle.length });
      if (out.length >= max) return out;
      from = at + needle.length;
    }
  }
  return out;
}

/** Texte d'une ligne de diff (fonction stable, pour `useDiffSearch`). */
export const lineText = (line: { text: string }) => line.text;

/** Portions surlignées par ligne (astuce React : tableaux stables tant que la recherche ne change pas). */
export function marksByLine<L>(matches: Match<L>[]): Map<L, Mark[]> {
  const map = new Map<L, Mark[]>();
  for (const { line, start, end } of matches) {
    const marks = map.get(line);
    if (marks) marks.push({ start, end });
    else map.set(line, [{ start, end }]);
  }
  return map;
}

/** Morceau de texte à afficher : coloré (`cls`), surligné (`mark`), courant (`current`). */
export interface Piece {
  text: string;
  cls: string;
  mark: boolean;
  current: boolean;
}

/** Symbole invisible (`revealWhitespace`) : un seul caractère du texte (espace, tabulation). */
const isWs = (token: Token) => token.cls === 'ws' || token.cls.startsWith('ws ');

/**
 * Découpe les jetons colorés d'une ligne aux limites des portions surlignées. Les jetons
 * couvrent le texte de la ligne dans l'ordre ; un symbole invisible (« · », « →   »)
 * compte pour le caractère qu'il remplace, et n'est jamais coupé.
 */
export function markPieces(tokens: Token[], marks: Mark[], current: number | null): Piece[] {
  const pieces: Piece[] = [];
  const push = (text: string, cls: string, mark: number | null) =>
    text &&
    pieces.push({ text, cls, mark: mark !== null, current: mark !== null && mark === current });
  let offset = 0;
  for (const token of tokens) {
    if (isWs(token)) {
      const i = marks.findIndex((m) => m.start <= offset && offset < m.end);
      push(token.text, token.cls, i < 0 ? null : i);
      offset += 1;
      continue;
    }
    const end = offset + token.text.length;
    let cursor = offset;
    for (let i = 0; i < marks.length && cursor < end; i++) {
      const mark = marks[i];
      if (mark.end <= cursor || mark.start >= end) continue;
      const from = Math.max(mark.start, cursor);
      const to = Math.min(mark.end, end);
      push(token.text.slice(cursor - offset, from - offset), token.cls, null);
      push(token.text.slice(from - offset, to - offset), token.cls, i);
      cursor = to;
    }
    push(token.text.slice(cursor - offset), token.cls, null);
    offset = end;
  }
  return pieces;
}
