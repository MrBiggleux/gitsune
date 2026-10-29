import { describe, expect, it } from 'vitest';
import { buildTree, visibleRows } from './refTree';
import type { RefInfo } from './types';

const ref = (shorthand: string) => ({ shorthand, name: shorthand, kind: 'local' }) as RefInfo;

describe('arbre des branches', () => {
  const tree = buildTree(['main', 'feature/b', 'feature/a', 'fix/x/y'].map(ref));
  const lines = (rows: ReturnType<typeof visibleRows>) =>
    rows.map((r) => `${'  '.repeat(r.depth)}${r.node.name}${r.node.ref ? '' : r.open ? '/' : '+'}`);

  it('dossiers d’abord, triés, ouverts par défaut', () => {
    expect(lines(visibleRows(tree, new Set(), false))).toEqual([
      'feature/',
      '  a',
      '  b',
      'fix/',
      '  x/',
      '    y',
      'main',
    ]);
  });

  it('dossier replié : ses lignes disparaissent, sauf pendant un filtre', () => {
    const toggled = new Set(['feature', 'fix/x']);
    expect(lines(visibleRows(tree, toggled, false))).toEqual(['feature+', 'fix/', '  x+', 'main']);
    expect(visibleRows(tree, toggled, true)).toHaveLength(7);
  });

  it('dossier fermé par défaut : ouvert quand on l’inverse', () => {
    const remotes = [{ name: 'upstream', key: 'upstream', children: tree, defaultOpen: false }];
    expect(lines(visibleRows(remotes, new Set(), false))).toEqual(['upstream+']);
    expect(visibleRows(remotes, new Set(['upstream']), false)).toHaveLength(8);
  });

  it('des milliers de branches : lignes calculées vite', () => {
    const many = buildTree(Array.from({ length: 20_000 }, (_, i) => ref(`team${i % 50}/b${i}`)));
    const start = performance.now();
    expect(visibleRows(many, new Set(), true)).toHaveLength(20_050);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
