import { describe, expect, it } from 'vitest';
import { flattenTree, parentDirs, searchFiles, type DirState } from './explorer';
import type { TreeEntry } from './types';

const dir = (path: string): TreeEntry => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path,
  kind: 'dir',
  size: null,
});
const file = (path: string): TreeEntry => ({ ...dir(path), kind: 'file', size: 10 });

describe('explorateur', () => {
  it('arbre mis à plat : dossiers ouverts dépliés, attente et erreur', () => {
    const dirs = new Map<string, DirState>([
      ['', [dir('src'), dir('docs'), file('README.md')]],
      ['src', [dir('src/lib'), file('src/main.ts')]],
      ['docs', { error: 'illisible' }],
    ]);
    const rows = flattenTree(dirs, new Set(['src', 'src/lib', 'docs']));
    expect(
      rows.map((r) =>
        r.kind === 'entry'
          ? `${r.depth}:${r.entry.path}${r.open ? '/' : ''}`
          : `${r.depth}:${r.kind}`,
      ),
    ).toEqual([
      '0:src/',
      '1:src/lib/',
      '2:loading',
      '1:src/main.ts',
      '0:docs/',
      '1:error',
      '0:README.md',
    ]);
    // Dossier fermé : son contenu, même lu, n'apparaît pas.
    expect(flattenTree(dirs, new Set())).toHaveLength(3);
    // Racine pas encore lue.
    expect(flattenTree(new Map(), new Set())).toEqual([{ kind: 'loading', dir: '', depth: 0 }]);
  });

  it('dossiers parents d’un fichier', () => {
    expect(parentDirs('a/b/c.txt')).toEqual(['a', 'a/b']);
    expect(parentDirs('c.txt')).toEqual([]);
  });

  it('recherche : tous les mots, le nom du fichier d’abord, puis les chemins courts', () => {
    const files = [
      'src/components/repo/ExplorerView.tsx',
      'docs/explorer/guide.md',
      'src/lib/explorer.ts',
      'README.md',
    ];
    expect(searchFiles(files, 'explorer')).toEqual([
      'src/lib/explorer.ts',
      'src/components/repo/ExplorerView.tsx',
      'docs/explorer/guide.md',
    ]);
    expect(searchFiles(files, 'SRC view')).toEqual(['src/components/repo/ExplorerView.tsx']);
    expect(searchFiles(files, '   ')).toEqual([]);
    expect(searchFiles(files, 'e', 2)).toHaveLength(2);
  });
});
