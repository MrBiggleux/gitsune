/**
 * Molette verticale → défilement horizontal (barre d'onglets). Une souris n'a qu'une
 * molette verticale ; un trackpad (ou Maj + molette) défile déjà en horizontal tout seul.
 */

/** Champs utiles d'un `WheelEvent`. */
type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>;

/** Hauteur d'une « ligne » de molette (`deltaMode` 1, Firefox, certains pilotes). */
const LINE = 40;

/**
 * Décalage horizontal (px) à appliquer pour ce mouvement de molette, ou 0 s'il est déjà
 * horizontal (trackpad, Maj + molette sous Windows) : on laisse alors faire le navigateur.
 */
export function wheelToHorizontal(e: Wheel, pageWidth: number): number {
  if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return 0;
  const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? pageWidth : 1;
  return e.deltaY * unit;
}

/**
 * Cran de molette de souris (gros pas, souvent 100 px ou plus) plutôt que glissement fin
 * d'un trackpad : le premier défile en douceur, le second suit le doigt.
 */
export const isWheelNotch = (e: Wheel) => e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50;
