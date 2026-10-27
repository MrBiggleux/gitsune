import { memo, type ReactNode } from 'react';
import { markPieces, type Mark } from '../../lib/diffSearch';
import type { Token } from '../../lib/highlight';

/**
 * Éléments communs aux vues de code (différences, résolution de conflits) : bascules des
 * options d'affichage et ligne de code colorée.
 */

/** Bascule d'option (espaces ignorés, symboles invisibles, coloration…). */
export function Toggle({
  on,
  onChange,
  icon,
  label,
  tip,
  iconOnly,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  icon: ReactNode;
  label: string;
  tip?: string;
  iconOnly?: boolean;
}) {
  return (
    <button
      type="button"
      className={`diff-toggle${on ? ' on' : ''}${iconOnly ? ' icon-only' : ''}`}
      aria-pressed={on}
      aria-label={label}
      data-tip={tip ?? label}
      onClick={() => onChange(!on)}
    >
      {icon}
      {!iconOnly && <span className="opt-label">{label}</span>}
    </button>
  );
}

/**
 * Texte d'une ligne, coloré (astuce React : `memo` évite de redessiner les lignes
 * inchangées), avec les correspondances de la recherche surlignées (`marks`, et `current` :
 * celle où l'on se trouve).
 */
export const Code = memo(function Code({
  tokens,
  fallback,
  eol,
  marks,
  current = null,
}: {
  tokens?: Token[];
  fallback: string;
  eol: boolean;
  marks?: Mark[];
  current?: number | null;
}) {
  if (marks?.length) {
    const pieces = markPieces(tokens ?? [{ text: fallback, cls: '' }], marks, current);
    return (
      <span className="code">
        {pieces.map((piece, i) =>
          piece.mark ? (
            <mark
              key={i}
              className={`diff-match${piece.current ? ' current' : ''}${piece.cls ? ` ${piece.cls}` : ''}`}
            >
              {piece.text}
            </mark>
          ) : piece.cls ? (
            <span key={i} className={piece.cls}>
              {piece.text}
            </span>
          ) : (
            piece.text
          ),
        )}
        {eol && <span className="eol">¬</span>}
      </span>
    );
  }
  return (
    <span className="code">
      {tokens
        ? tokens.map((token, i) =>
            token.cls ? (
              <span key={i} className={token.cls}>
                {token.text}
              </span>
            ) : (
              token.text
            ),
          )
        : fallback}
      {eol && <span className="eol">¬</span>}
    </span>
  );
});
