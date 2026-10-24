import { describe, expect, it } from 'vitest';
import { isWheelNotch, wheelToHorizontal } from './wheel';

const wheel = (deltaY: number, deltaX = 0, deltaMode = 0) => ({ deltaX, deltaY, deltaMode });

describe('molette sur la barre d’onglets', () => {
  it('molette verticale : défilement horizontal, dans le même sens', () => {
    expect(wheelToHorizontal(wheel(100), 800)).toBe(100);
    expect(wheelToHorizontal(wheel(-100), 800)).toBe(-100);
  });

  it('unités lignes et pages converties en pixels', () => {
    expect(wheelToHorizontal(wheel(3, 0, 1), 800)).toBe(120);
    expect(wheelToHorizontal(wheel(1, 0, 2), 800)).toBe(800);
  });

  it('mouvement déjà horizontal (trackpad, Maj + molette) : laissé au navigateur', () => {
    expect(wheelToHorizontal(wheel(2, 30), 800)).toBe(0);
    expect(wheelToHorizontal(wheel(0, 100), 800)).toBe(0);
  });

  it('cran de souris ou glissement de trackpad', () => {
    expect(isWheelNotch(wheel(100))).toBe(true);
    expect(isWheelNotch(wheel(3, 0, 1))).toBe(true);
    expect(isWheelNotch(wheel(4))).toBe(false);
  });
});
