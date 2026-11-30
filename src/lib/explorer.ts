/**
 * Explorateur de dépôt : arbre d'une révision mis à plat pour une liste virtualisée, et
 * recherche par nom dans tous ses fichiers. Logique pure, testée seule
 * (`explorer.test.ts`) ; la vue est `components/repo/ExplorerView.tsx`.
 */
import type { TreeEntry } from './types';

/** Ligne de l'arbre : une entrée et sa profondeur, ou un dossier en cours de lecture. */
export type TreeRow =
  | { kind: 'entry'; entry: TreeEntry; depth: number; open: boolean }
  | { kind: 'loading'; dir: string; depth: number }
  | { kind: 'error'; dir: string; depth: number; message: string };

/** Contenu lu d'un dossier : ses entrées, ou l'erreur de lecture (`undefined` : en cours). */
export type DirState = TreeEntry[] | { error: string } | undefined;

/**
 * Lignes visibles : la racine, puis le contenu de chaque dossier ouvert sous lui. Un dossier
 * ouvert pas encore lu montre une ligne d'attente.
 */
export function flattenTree(dirs: Map<string, DirState>, open: ReadonlySet<string>): TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (dir: string, depth: number) => {
    const state = dirs.get(dir);
    if (state === undefined) {
      rows.push({ kind: 'loading', dir, depth });
      return;
    }
    if (!Array.isArray(state)) {
      rows.push({ kind: 'error', dir, depth, message: state.error });
      return;
    }
    for (const entry of state) {
      const isOpen = entry.kind === 'dir' && open.has(entry.path);
      rows.push({ kind: 'entry', entry, depth, open: isOpen });
      if (isOpen) walk(entry.path, depth + 1);
    }
  };
  walk('', 0);
  return rows;
}

/** Dossiers parents d'un chemin (`a/b/c.txt` → `a`, `a/b`), pour l'ouvrir dans l'arbre. */
export function parentDirs(file: string): string[] {
  const parts = file.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

/**
 * Fichiers dont le chemin contient tous les mots de `query` (sans tenir compte de la
 * casse), les correspondances dans le nom du fichier d'abord, puis les chemins courts.
 * `limit` : au plus autant de résultats.
 */
export function searchFiles(files: readonly string[], query: string, limit = 500): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found: { file: string; score: number }[] = [];
  for (const file of files) {
    const lower = file.toLowerCase();
    if (!words.every((w) => lower.includes(w))) continue;
    const name = lower.slice(lower.lastIndexOf('/') + 1);
    // Mots trouvés dans le nom : le meilleur indice qu'on cherche ce fichier.
    const inName = words.filter((w) => name.includes(w)).length;
    found.push({ file, score: inName * 1000 - file.length });
  }
  found.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return found.slice(0, limit).map((f) => f.file);
}
