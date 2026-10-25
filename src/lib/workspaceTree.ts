/**
 * Arborescence des dépôts d'un espace de travail : dossiers et dépôts, les dossiers à un
 * seul sous-dossier étant fusionnés (« travail/contoso » sur une ligne).
 */
import type { WorkspaceRepo } from './types';

export interface WsDir {
  kind: 'dir';
  name: string;
  /** Chemin relatif à la racine. */
  path: string;
  children: WsNode[];
  /** Dépôts contenus (récursivement). */
  repos: WorkspaceRepo[];
}

export interface WsRepo {
  kind: 'repo';
  name: string;
  repo: WorkspaceRepo;
}

export type WsNode = WsDir | WsRepo;

export function buildWorkspaceTree(repos: WorkspaceRepo[]): WsNode[] {
  const root: WsDir = { kind: 'dir', name: '', path: '', children: [], repos: [] };
  for (const repo of repos) {
    const parts = repo.relative ? repo.relative.split('/') : [];
    let dir = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/');
      let next = dir.children.find((c): c is WsDir => c.kind === 'dir' && c.path === path);
      if (!next) {
        next = { kind: 'dir', name: parts[i], path, children: [], repos: [] };
        dir.children.push(next);
      }
      next.repos.push(repo);
      dir = next;
    }
    dir.children.push({ kind: 'repo', name: parts[parts.length - 1] ?? '', repo });
  }
  return compact(root).children;
}

function compact(dir: WsDir): WsDir {
  dir.children = dir.children.map((child) => {
    if (child.kind === 'repo') return child;
    let node = compact(child);
    while (node.children.length === 1 && node.children[0].kind === 'dir') {
      const only = node.children[0];
      node = { ...only, name: `${node.name}/${only.name}` };
    }
    return node;
  });
  dir.children.sort(
    (a, b) =>
      Number(a.kind === 'repo') - Number(b.kind === 'repo') ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
  return dir;
}

/** Garde les dépôts dont le chemin relatif contient `query` (et leurs dossiers). */
/** Dépôts dont le chemin relatif, ou le nom donné à leur onglet (`aliases`), contient `query`. */
export function filterWorkspaceRepos(
  repos: WorkspaceRepo[],
  query: string,
  aliases: Record<string, string> = {},
) {
  const q = query.trim().toLowerCase();
  if (!q) return repos;
  return repos.filter(
    (r) => r.relative.toLowerCase().includes(q) || !!aliases[r.path]?.toLowerCase().includes(q),
  );
}

export interface WsRow {
  node: WsNode;
  depth: number;
}

/** Lignes visibles (dossiers repliés : `collapsed` contient leur chemin relatif). */
export function visibleWorkspaceRows(
  nodes: WsNode[],
  collapsed: ReadonlySet<string>,
  depth = 0,
): WsRow[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.kind === 'dir' && !collapsed.has(node.path)
      ? visibleWorkspaceRows(node.children, collapsed, depth + 1)
      : []),
  ]);
}
