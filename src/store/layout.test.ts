import { describe, expect, it } from 'vitest';
import { BELOW_DIFF_MIN, PANELS, belowColumnMax, clampSize } from './layout';

describe('panneau des détails en bas', () => {
  it('une colonne s’élargit en laissant au diff sa largeur minimale', () => {
    // Largeur du panneau pas encore connue : pas de borne.
    expect(belowColumnMax(0)).toBeUndefined();
    expect(belowColumnMax(1200)).toBe(1200 - BELOW_DIFF_MIN);
    // Avec la zone de commit à côté (modifications en cours).
    expect(belowColumnMax(1200, 360)).toBe(1200 - BELOW_DIFF_MIN - 360);
    // Panneau trop étroit : jamais sous la largeur minimale d'une colonne.
    expect(belowColumnMax(400, 360)).toBe(PANELS.bottomFiles.min);
  });

  it('hauteur du panneau bornée', () => {
    expect(clampSize('detailsBottom', 20)).toBe(PANELS.detailsBottom.min);
    expect(clampSize('detailsBottom', 420.4)).toBe(420);
  });
});
