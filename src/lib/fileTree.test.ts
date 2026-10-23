import { describe, expect, it } from 'vitest';
import { buildFileTree, visibleRows, type DirNode } from './fileTree';
import type { FileChange } from './types';

const f = (path: string, additions = 1, deletions = 0): FileChange => ({
  path,
  oldPath: null,
  status: 'modified',
  additions,
  deletions,
  binary: false,
});

describe('buildFileTree', () => {
  const files = [
    f('src/components/repo/Graph.tsx', 5, 2),
    f('src/components/repo/Diff.tsx', 1, 1),
    f('src/lib/graph.ts', 3),
    f('README.md'),
  ];

  it('dossiers d’abord, fusion des dossiers à un seul enfant', () => {
    const tree = buildFileTree(files);
    expect(tree.map((n) => n.name)).toEqual(['src', 'README.md']);
    const src = tree[0] as DirNode;
    expect(src.children.map((n) => n.name)).toEqual(['components/repo', 'lib']);
    expect((src.children[0] as DirNode).path).toBe('src/components/repo');
    expect((src.children[0] as DirNode).children.map((n) => n.name)).toEqual([
      'Diff.tsx',
      'Graph.tsx',
    ]);
  });

  it('totaux par dossier', () => {
    const src = buildFileTree(files)[0] as DirNode;
    expect(src.files).toHaveLength(3);
    expect([src.additions, src.deletions]).toEqual([9, 3]);
  });

  it('lignes visibles selon les dossiers repliés', () => {
    const tree = buildFileTree(files);
    expect(visibleRows(tree, new Set())).toHaveLength(7);
    const rows = visibleRows(tree, new Set(['src/components/repo']));
    expect(rows.map((r) => `${r.depth}:${r.node.name}`)).toEqual([
      '0:src',
      '1:components/repo',
      '1:lib',
      '2:graph.ts',
      '0:README.md',
    ]);
  });
});
