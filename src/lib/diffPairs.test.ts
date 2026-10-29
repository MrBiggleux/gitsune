import { describe, expect, it } from 'vitest';
import { pairDiffLines } from './diffPairs';
import type { DiffLine } from './types';

const line = (kind: DiffLine['kind'], text: string): DiffLine =>
  ({ kind, text, oldNo: null, newNo: null }) as DiffLine;

describe('côte à côte', () => {
  it('aligne suppressions et ajouts, contexte des deux côtés', () => {
    const lines = [
      line('context', 'a'),
      line('del', 'b'),
      line('del', 'c'),
      line('add', 'B'),
      line('context', 'd'),
      line('add', 'E'),
    ];
    const text = (l: DiffLine | null) => l?.text ?? '·';
    expect(pairDiffLines(lines).map((p) => `${text(p.left)}|${text(p.right)}`)).toEqual([
      'a|a',
      'b|B',
      'c|·',
      'd|d',
      '·|E',
    ]);
  });
});
