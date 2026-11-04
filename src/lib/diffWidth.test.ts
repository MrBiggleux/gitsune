import { describe, expect, it } from 'vitest';
import { maxColumns, textColumns } from './diffWidth';

describe('largeur des lignes d’un diff', () => {
  it('compte les colonnes : tabulations aux taquets, caractères larges', () => {
    expect(textColumns('')).toBe(0);
    expect(textColumns('abc')).toBe(3);
    expect(textColumns('\tx')).toBe(9);
    expect(textColumns('ab\tx')).toBe(9);
    expect(textColumns('été')).toBe(3);
    expect(textColumns('漢字')).toBe(4);
    expect(textColumns('ok 🚀')).toBe(5);
  });

  it('la plus longue ligne, avec la place de la marque de fin', () => {
    expect(maxColumns(['a', 'abcd', 'ab'])).toBe(5);
    expect(maxColumns([])).toBe(1);
  });
});
