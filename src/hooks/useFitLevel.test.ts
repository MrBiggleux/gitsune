import { describe, expect, it } from 'vitest';
import { nextFitLevel } from './useFitLevel';

/** Barre simulée : largeur demandée par niveau (libellés, icônes, puis menu « ⋯ »…). */
const WIDTHS = [1300, 900, 860, 820];

/** Niveau atteint pour une largeur, en enchaînant les vérifications jusqu'à stabilité. */
function settle(start: number, available: number, needs: Map<number, number>) {
  let level = start;
  for (let i = 0; i < 10; i++) {
    const next = nextFitLevel(level, available, WIDTHS[level], needs, WIDTHS.length - 1);
    if (next === level) return level;
    level = next;
  }
  throw new Error('pas de stabilité');
}

describe('niveau de compactage d’une barre', () => {
  it('compacte juste assez pour tenir, puis revient quand la place revient', () => {
    const needs = new Map<number, number>();
    expect(settle(0, 1400, needs)).toBe(0);
    expect(settle(0, 1000, needs)).toBe(1);
    expect(settle(1, 840, needs)).toBe(3);
    // Plus de place : niveau par niveau, d'après les largeurs notées.
    expect(settle(3, 880, needs)).toBe(2);
    expect(settle(2, 1350, needs)).toBe(0);
  });

  it('jamais au-delà du dernier niveau, même si ça déborde encore', () => {
    expect(settle(0, 500, new Map())).toBe(WIDTHS.length - 1);
  });

  it('largeur d’un niveau inconnue : il est essayé une fois, sans boucler', () => {
    const needs = new Map<number, number>();
    // Arrivé directement au niveau 2 (jamais mesuré au-dessus) avec juste assez de place.
    expect(settle(2, 865, needs)).toBe(2);
    expect(needs.get(1)).toBe(900);
  });
});
