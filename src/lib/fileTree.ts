/**
 * Arborescence des fichiers modifiés : dossiers et fichiers, les dossiers à un seul enfant
 * étant fusionnés (« src/components/repo » sur une ligne), comme dans les revues de code.
 */
import type { FileChange } from './types';

export interface DirNode {
  kind: 'dir';
  /** Nom affiché (éventuellement plusieurs segments : « src/lib »). */
  name: string;
  /** Chemin complet du dossier, sans « / » final. */
  path: string;
  children: TreeNode[];
  /** Fichiers contenus (récursivement). */
  files: FileChange[];
  additions: number;
  deletions: number;
}

export interface FileNode {
  kind: 'file';
  name: string;
  file: FileChange;
}

export type TreeNode = DirNode | FileNode;

export function buildFileTree(files: FileChange[]): TreeNode[] {
  const root: DirNode = {
    kind: 'dir',
    name: '',
    path: '',
    children: [],
    files: [],
    additions: 0,
    deletions: 0,
  };
  for (const file of files) {
    const parts = file.path.split('/');
    let dir = root;
    dir.files.push(file);
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/');
      let next = dir.children.find((c): c is DirNode => c.kind === 'dir' && c.path === path);
      if (!next) {
        next = {
          kind: 'dir',
          name: parts[i],
          path,
          children: [],
          files: [],
          additions: 0,
          deletions: 0,
        };
        dir.children.push(next);
      }
      next.files.push(file);
      dir = next;
    }
    dir.children.push({ kind: 'file', name: parts[parts.length - 1], file });
  }
  return finish(root).children;
}

function finish(dir: DirNode): DirNode {
  dir.additions = dir.files.reduce((s, f) => s + f.additions, 0);
  dir.deletions = dir.files.reduce((s, f) => s + f.deletions, 0);
  dir.children = dir.children.map((child) => {
    if (child.kind === 'file') return child;
    let node = finish(child);
    // Dossier qui ne contient qu'un dossier : fusionnés en une ligne.
    while (node.children.length === 1 && node.children[0].kind === 'dir') {
      const only = node.children[0];
      node = { ...only, name: `${node.name}/${only.name}` };
    }
    return node;
  });
  dir.children.sort(
    (a, b) =>
      Number(a.kind === 'file') - Number(b.kind === 'file') ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
  return dir;
}

export interface TreeRow {
  node: TreeNode;
  depth: number;
}

/** Lignes visibles de l'arbre (dossiers repliés : `collapsed` contient leur chemin). */
export function visibleRows(
  nodes: TreeNode[],
  collapsed: ReadonlySet<string>,
  depth = 0,
): TreeRow[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.kind === 'dir' && !collapsed.has(node.path)
      ? visibleRows(node.children, collapsed, depth + 1)
      : []),
  ]);
}
