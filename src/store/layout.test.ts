import { describe, expect, it } from 'vitest';
import { BELOW_DIFF_MIN, PANELS, belowColumnMax, belowColumns, clampSize } from './layout';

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

  it('colonnes réduites pour laisser au diff sa largeur, jamais sous leur minimum', () => {
    const files = { width: 380, min: 240 };
    const commit = { width: 360, min: 260 };
    // Assez de place : largeurs choisies.
    expect(belowColumns(1600, [files, commit])).toEqual([380, 360]);
    expect(belowColumns(0, [files, commit])).toEqual([380, 360]);
    // 1000 px : il manque 60 px au diff, pris selon l'excédent de chaque colonne (140 et 100).
    expect(belowColumns(1000, [files, commit])).toEqual([345, 335]);
    // Arrondi par défaut : le diff garde toujours au moins sa largeur.
    const [a, b] = belowColumns(1030, [files, commit]);
    expect(1030 - a - b).toBeGreaterThanOrEqual(BELOW_DIFF_MIN);
    // Très étroit : chacune à son minimum.
    expect(belowColumns(600, [files, commit])).toEqual([240, 260]);
    expect(belowColumns(500, [files])).toEqual([240]);
  });

  it('hauteur du panneau bornée', () => {
    expect(clampSize('detailsBottom', 20)).toBe(PANELS.detailsBottom.min);
    expect(clampSize('detailsBottom', 420.4)).toBe(420);
  });
});
