import { describe, expect, it } from 'vitest';
import {
  ignoreWhitespace,
  commentableLines,
  lineTarget,
  otherLineOf,
  parseAiReview,
  parsePatch,
  threadsByLine,
} from './prReview';
import type { PrThread } from './types';

const PATCH = `@@ -10,4 +10,5 @@ fn main() {
 contexte
-ancien
+nouveau
+ajout
 fin
\\ No newline at end of file
@@ -40 +41,2 @@
+seul`;

describe('revue de PR', () => {
  it('lit un patch en blocs numérotés', () => {
    const hunks = parsePatch(PATCH);
    expect(hunks).toHaveLength(2);
    const [first, second] = hunks;
    expect(first.oldStart).toBe(10);
    expect(first.lines.map((l) => [l.kind, l.oldNo, l.newNo])).toEqual([
      ['context', 10, 10],
      ['del', 11, null],
      ['add', null, 11],
      ['add', null, 12],
      ['context', 12, 13],
      ['meta', null, null],
    ]);
    expect(first.lines[1].text).toBe('ancien');
    // Bloc d'une seule ligne (« -40 » sans longueur).
    expect(second.oldLines).toBe(1);
    expect(second.lines[0]).toMatchObject({ kind: 'add', newNo: 41, text: 'seul' });
  });

  it('ignore les changements d’espaces comme git diff -w', () => {
    const patch = [
      '@@ -1,5 +1,5 @@',
      ' a',
      '-if (x) {',
      '-  y();',
      '+if (x)  {',
      '+    y();',
      '+  z();',
      ' }',
      '@@ -20,2 +20,2 @@',
      '-\tfin',
      '+  fin',
    ].join('\n');
    const hunks = ignoreWhitespace(parsePatch(patch));
    // Le second bloc ne change que des espaces : il disparaît.
    expect(hunks).toHaveLength(1);
    expect(hunks[0].lines.map((l) => [l.kind, l.oldNo, l.newNo, l.text])).toEqual([
      ['context', 1, 1, 'a'],
      ['context', 2, 2, 'if (x)  {'],
      ['context', 3, 3, '    y();'],
      ['add', null, 4, '  z();'],
      ['context', 4, 5, '}'],
    ]);
    // Une ligne qui porte un fil reste telle quelle.
    const kept = ignoreWhitespace(parsePatch(patch), (l) => l.kind === 'del' && l.oldNo === 3);
    expect(kept[0].lines.filter((l) => l.kind !== 'context').map((l) => [l.kind, l.text])).toEqual([
      ['del', '  y();'],
      ['add', '    y();'],
      ['add', '  z();'],
    ]);
  });

  it('vise le bon côté et repère les lignes commentables', () => {
    const [hunk] = parsePatch(PATCH);
    expect(lineTarget(hunk.lines[0])).toEqual({ side: 'right', line: 10, other: 10 });
    expect(lineTarget(hunk.lines[1])).toEqual({ side: 'left', line: 11, other: null });
    expect(lineTarget(hunk.lines[2])).toEqual({ side: 'right', line: 11, other: null });
    expect(lineTarget(hunk.lines[5])).toBeNull();
    const keys = commentableLines([
      { path: 'a.rs', patch: PATCH },
      { path: 'image.png', patch: null },
    ]);
    expect(keys.has('a.rs|left|11')).toBe(true);
    expect(keys.has('a.rs|right|41')).toBe(true);
    expect(keys.has('a.rs|right|99')).toBe(false);
    const files = [{ path: 'a.rs', patch: PATCH }];
    expect(otherLineOf(files, 'a.rs', 'right', 13)).toBe(12);
    expect(otherLineOf(files, 'a.rs', 'right', 11)).toBeNull();
    expect(otherLineOf(files, 'a.rs', 'left', 11)).toBeNull();
  });

  it('range les fils par ligne', () => {
    const thread = (id: string, line: number | null, side: 'left' | 'right' = 'right') =>
      ({ id, path: 'a.rs', line, side }) as PrThread;
    const { byLine, outdated } = threadsByLine([
      thread('1', 12),
      thread('2', 12),
      thread('3', 11, 'left'),
      thread('4', null),
    ]);
    expect(byLine.get('a.rs|right|12')?.map((t) => t.id)).toEqual(['1', '2']);
    expect(byLine.get('a.rs|left|11')?.map((t) => t.id)).toEqual(['3']);
    expect(outdated.map((t) => t.id)).toEqual(['4']);
  });

  it('lit la réponse de l’IA, même entourée de texte', () => {
    const review = parseAiReview(`Voici :
\`\`\`json
{"summary": " Bien. ", "findings": [
  {"path": "a.rs", "line": 12, "side": "right", "severity": "suggestion", "body": "Renommer."},
  {"path": "a.rs", "line": "11", "side": "left", "severity": "blocking", "body": "Bug."},
  {"path": "", "line": 0, "severity": "inconnue", "body": "Générale."},
  {"path": "a.rs", "line": 3, "body": "  "}
]}
\`\`\``);
    expect(review?.summary).toBe('Bien.');
    expect(review?.findings.map((f) => [f.severity, f.path, f.line, f.side])).toEqual([
      ['blocking', 'a.rs', 11, 'left'],
      ['suggestion', 'a.rs', 12, 'right'],
      ['suggestion', null, null, 'right'],
    ]);
    expect(parseAiReview('pas de JSON')).toBeNull();
    expect(parseAiReview('{ cassé')).toBeNull();
  });
});
