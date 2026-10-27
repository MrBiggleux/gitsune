import { describe, expect, it } from 'vitest';
import { sameValue } from './equal';

describe('égalité de valeur', () => {
  it('compare objets, tableaux et valeurs simples', () => {
    expect(sameValue({ a: [1, { b: 'x' }], c: null }, { c: null, a: [1, { b: 'x' }] })).toBe(true);
    expect(sameValue({ a: [1, 2] }, { a: [1, 2, 3] })).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameValue({ a: 1, b: 2 }, { a: 1, c: 2 })).toBe(false);
    expect(sameValue([], {})).toBe(false);
    expect(sameValue(null, {})).toBe(false);
    expect(sameValue(Number.NaN, Number.NaN)).toBe(true);
    expect(sameValue('a', 'a')).toBe(true);
  });

  it('état de milliers de fichiers comparé sans sérialisation', () => {
    const file = (i: number) => ({ path: `src/f${i}.ts`, status: 'modified', additions: i });
    const status = () => ({
      staged: [],
      unstaged: Array.from({ length: 5000 }, (_, i) => file(i)),
    });
    const a = status();
    const b = status();
    expect(sameValue(a, b)).toBe(true);
    b.unstaged[4999].additions = 0;
    expect(sameValue(a, b)).toBe(false);
  });
});
