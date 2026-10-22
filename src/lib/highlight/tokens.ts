/**
 * Jetons d'une ligne de code, sans Prism : le type commun, le texte brut et les symboles
 * invisibles. Séparé de la coloration pour que les vues l'utilisent sans charger Prism
 * (chargé à la demande, voir `lazy.ts`).
 */

export interface Token {
  text: string;
  /** Classe `syn-*` (vide : texte simple). */
  cls: string;
}

/** Lignes sans coloration (un jeton par ligne). */
export function plainLines(lines: string[]): Token[][] {
  return lines.map((text) => [{ text, cls: '' }]);
}

/**
 * Symboles invisibles : espaces « · », tabulations « → ». Les espaces de fin de ligne sont
 * marqués à part (souvent involontaires).
 */
export function revealWhitespace(tokens: Token[]): Token[] {
  const out: Token[] = [];
  const lastVisible = tokens.reduce((pos, t, i) => (/\S/.test(t.text) ? i : pos), -1);
  tokens.forEach((token, index) => {
    const trailingStart =
      index > lastVisible
        ? 0
        : index === lastVisible
          ? token.text.replace(/\s+$/, '').length
          : token.text.length;
    let buffer = '';
    const flush = () => {
      if (buffer) out.push({ text: buffer, cls: token.cls });
      buffer = '';
    };
    [...token.text].forEach((ch, i) => {
      if (ch === ' ' || ch === '\t') {
        flush();
        const trailing = i >= trailingStart;
        out.push({
          text: ch === ' ' ? '·' : '→   ',
          cls: trailing ? 'ws ws-trailing' : 'ws',
        });
      } else buffer += ch;
    });
    flush();
  });
  return out;
}
