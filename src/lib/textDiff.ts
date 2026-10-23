/**
 * Diff ligne à ligne de deux textes (plus longue sous-séquence commune), pour comparer un
 * fichier modifié dans le dépôt et la nouvelle version d'une source partagée. Prévu pour des
 * fichiers d'instructions ou de skills (quelques centaines de lignes) : au-delà de
 * `MAX_LINES` de chaque côté, on renvoie un remplacement en bloc plutôt qu'un calcul coûteux.
 */

export type TextDiffKind = 'same' | 'removed' | 'added';

export interface TextDiffLine {
  kind: TextDiffKind;
  text: string;
  /** Numéro de ligne dans l'ancien (local) et le nouveau texte. */
  oldNo: number | null;
  newNo: number | null;
}

const MAX_LINES = 2000;

const splitLines = (text: string) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

export function diffLines(oldText: string, newText: string): TextDiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const out: TextDiffLine[] = [];
  if (a.length > MAX_LINES || b.length > MAX_LINES) {
    a.forEach((text, i) => out.push({ kind: 'removed', text, oldNo: i + 1, newNo: null }));
    b.forEach((text, i) => out.push({ kind: 'added', text, oldNo: null, newNo: i + 1 }));
    return out;
  }
  // Table des plus longues sous-séquences communes (suffixes), puis parcours.
  const n = a.length;
  const m = b.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push({ kind: 'same', text: a[i], oldNo: i + 1, newNo: j + 1 });
      i++;
      j++;
    } else if (i < n && (j >= m || lcs[i + 1][j] >= lcs[i][j + 1])) {
      // Suppressions avant ajouts, comme un diff habituel.
      out.push({ kind: 'removed', text: a[i], oldNo: i + 1, newNo: null });
      i++;
    } else {
      out.push({ kind: 'added', text: b[j], oldNo: null, newNo: j + 1 });
      j++;
    }
  }
  return out;
}
