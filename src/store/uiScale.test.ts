import { describe, expect, it } from 'vitest';
import { nextUiScale, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_STEPS } from './settings';

describe('taille de l’interface', () => {
  it('passe au palier suivant ou précédent, comme les navigateurs', () => {
    expect(nextUiScale(100, 1)).toBe(110);
    expect(nextUiScale(100, -1)).toBe(90);
    // Taille hors palier (glissière, système) : le palier le plus proche dans ce sens.
    expect(nextUiScale(115, 1)).toBe(125);
    expect(nextUiScale(115, -1)).toBe(110);
  });

  it('reste dans les bornes de la glissière', () => {
    expect(nextUiScale(UI_SCALE_MAX, 1)).toBe(UI_SCALE_MAX);
    expect(nextUiScale(UI_SCALE_MIN, -1)).toBe(UI_SCALE_MIN);
    expect(UI_SCALE_STEPS[0]).toBe(UI_SCALE_MIN);
    expect(UI_SCALE_STEPS.at(-1)).toBe(UI_SCALE_MAX);
  });
});
