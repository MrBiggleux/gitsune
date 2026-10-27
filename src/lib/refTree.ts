/**
 * Arbre des branches de la barre latérale (dossiers d'après les « / » des noms) et ses lignes
 * visibles, à plat : la barre latérale ne monte que les lignes affichées, par tranches.
 * Fonctions pures, testées à part (`refTree.test.ts`).
 */
import type { RefInfo } from './types';

export interface TreeNode {
  name: string;
  /** Clé unique dans l'arbre (chemin du dossier ou de la branche). */
  key: string;
  ref?: RefInfo;
  children: TreeNode[];
  /** Dossier ouvert par défaut (vrai sauf indication contraire). */
  defaultOpen?: boolean;
  /** Dossier d'un remote (barre latérale : icône et menu du remote). */
  remote?: string;
}

/** Même arbre, clés préfixées (branches de même nom sous deux remotes). */
export function prefixKeys(nodes: TreeNode[], prefix: string): TreeNode[] {
  return nodes.map((n) => ({
    ...n,
    key: `${prefix}${n.key}`,
    children: prefixKeys(n.children, prefix),
  }));
}

const collator = new Intl.Collator();

/** Arbre des branches d'après les « / » de leur nom (feature/x, feature/y → dossier feature). */
export function buildTree(refs: RefInfo[], strip = 0): TreeNode[] {
  const root: TreeNode = { name: '', key: '', children: [] };
  // Dossiers par nœud et par nom : pas de recherche linéaire dans les enfants (des milliers
  // de branches à plat).
  const folders = new Map<TreeNode, Map<string, TreeNode>>();
  for (const ref of refs) {
    const parts = ref.shorthand.split('/').slice(strip);
    let node = root;
    parts.forEach((part, i) => {
      const leaf = i === parts.length - 1;
      if (leaf) {
        node.children.push({ name: part, key: parts.join('/'), children: [], ref });
        return;
      }
      let byName = folders.get(node);
      if (!byName) folders.set(node, (byName = new Map()));
      let child = byName.get(part);
      if (!child) {
        child = { name: part, key: parts.slice(0, i + 1).join('/'), children: [] };
        byName.set(part, child);
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => Number(!!a.ref) - Number(!!b.ref) || collator.compare(a.name, b.name))
      .map((n) => ({ ...n, children: sort(n.children) }));
  return sort(root.children);
}

/** Ligne affichée : un dossier (ouvert ou non) ou une référence, à sa profondeur. */
export interface TreeRow {
  node: TreeNode;
  depth: number;
  /** Dossier : ouvert. */
  open: boolean;
}

/**
 * Lignes visibles de l'arbre, dans l'ordre d'affichage. `toggled` : dossiers dont l'état a
 * été inversé par rapport à leur état par défaut ; `forced` (filtre en cours) : tout ouvert.
 */
export function visibleRows(
  nodes: TreeNode[],
  toggled: ReadonlySet<string>,
  forced: boolean,
  depth = 0,
  out: TreeRow[] = [],
): TreeRow[] {
  for (const node of nodes) {
    if (node.ref) {
      out.push({ node, depth, open: false });
      continue;
    }
    const open = forced || (node.defaultOpen ?? true) !== toggled.has(node.key);
    out.push({ node, depth, open });
    if (open) visibleRows(node.children, toggled, forced, depth + 1, out);
  }
  return out;
}
