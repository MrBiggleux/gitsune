import { describe, expect, it } from 'vitest';
import { findMatches, markPieces, marksByLine } from './diffSearch';
import { revealWhitespace } from './highlight/tokens';

const lines = ['let total = 0;', 'total += price;', 'return Total;'];

describe('recherche dans un diff', () => {
  it('toutes les correspondances, sans distinction de casse par défaut', () => {
    const found = findMatches(lines, (l) => l, 'total', false);
    expect(found.map((m) => [m.line, m.start])).toEqual([
      ['let total = 0;', 4],
      ['total += price;', 0],
      ['return Total;', 7],
    ]);
    expect(findMatches(lines, (l) => l, 'Total', true)).toHaveLength(1);
    expect(findMatches(lines, (l) => l, '', false)).toEqual([]);
    expect(findMatches(['aaaa'], (l) => l, 'aa', false)).toHaveLength(2);
    expect(findMatches(lines, (l) => l, 't', false, 3)).toHaveLength(3);
  });

  it('surlignage à travers les jetons colorés', () => {
    const tokens = [
      { text: 'let ', cls: 'kw' },
      { text: 'total', cls: '' },
      { text: ' = 0;', cls: '' },
    ];
    const marks = marksByLine(findMatches(['let total = 0;'], (l) => l, 't to', false));
    const pieces = markPieces(tokens, marks.get('let total = 0;')!, 0);
    expect(pieces.map((p) => [p.text, p.cls, p.mark, p.current])).toEqual([
      ['le', 'kw', false, false],
      ['t ', 'kw', true, true],
      ['to', '', true, true],
      ['tal', '', false, false],
      [' = 0;', '', false, false],
    ]);
  });

  it('symboles invisibles : un caractère chacun, jamais coupés', () => {
    const text = '\tx = 1';
    const tokens = revealWhitespace([{ text, cls: '' }]);
    const [match] = findMatches([text], (l) => l, 'x =', false);
    const pieces = markPieces(tokens, [match], null);
    expect(pieces.filter((p) => p.mark).map((p) => p.text)).toEqual(['x', '·', '=']);
    expect(pieces.map((p) => p.text).join('')).toBe(tokens.map((t) => t.text).join(''));
  });
});
