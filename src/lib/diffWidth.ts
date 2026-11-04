/**
 * Largeur d'une ligne de code en colonnes de la police à chasse fixe, pour donner à toutes
 * les lignes d'un diff (virtualisé : chaque ligne ne connaît que la sienne) la largeur de
 * la plus longue quand le retour à la ligne est désactivé (CSS : `--cols` × `1ch`).
 */

/** Taquets de tabulation du navigateur (`tab-size` par défaut). */
const TAB_SIZE = 8;

/** Caractère affiché sur deux colonnes (idéogrammes, hangûl, pleine chasse, émojis). */
function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

/** Colonnes occupées par `text` (tabulations jusqu'au taquet suivant). */
export function textColumns(text: string): number {
  let columns = 0;
  for (const char of text) {
    if (char === '\t') columns += TAB_SIZE - (columns % TAB_SIZE);
    else columns += isWide(char.codePointAt(0)!) ? 2 : 1;
  }
  return columns;
}

/** Colonnes de la plus longue ligne, plus une (marque de fin de ligne des invisibles). */
export function maxColumns(texts: Iterable<string>): number {
  let max = 0;
  for (const text of texts) max = Math.max(max, textColumns(text));
  return max + 1;
}
