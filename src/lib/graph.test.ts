import { describe, expect, it } from 'vitest';
import { layoutGraph, type GraphInput } from './graph';

const c = (id: string, ...parents: string[]): GraphInput => ({ id, parents });

describe('layoutGraph', () => {
  it('historique linéaire : une seule voie', () => {
    const { rows, width } = layoutGraph([c('c', 'b'), c('b', 'a'), c('a')]);
    expect(width).toBe(1);
    expect(rows.map((r) => r.col)).toEqual([0, 0, 0]);
    expect(rows[0].hasChild).toBe(false);
    expect(rows[1].hasChild).toBe(true);
    expect(rows[2].lines).toEqual([{ kind: 'in', from: 0, to: 0, color: 0 }]);
  });

  it('fusion : la branche fusionnée ouvre une voie qui se referme sur la base', () => {
    // m fusionne f dans main ; f et b partent de a.
    const { rows, width } = layoutGraph([c('m', 'b', 'f'), c('f', 'a'), c('b', 'a'), c('a')]);
    expect(width).toBe(2);
    expect(rows[0].merge).toBe(true);
    expect(rows[0].lines.filter((l) => l.kind === 'out').map((l) => l.to)).toEqual([0, 1]);
    expect(rows[1].col).toBe(1);
    // b est sur la voie principale, traversée par f.
    expect(rows[2].col).toBe(0);
    expect(rows[2].lines).toContainEqual(expect.objectContaining({ kind: 'pass', from: 1 }));
    // a reçoit les deux voies.
    expect(rows[3].lines.filter((l) => l.kind === 'in').map((l) => l.from)).toEqual([0, 1]);
  });

  it('deux têtes de branche : chacune sa voie et sa couleur', () => {
    const { rows } = layoutGraph([c('x', 'a'), c('y', 'a'), c('a')]);
    expect(rows[0].col).toBe(0);
    expect(rows[1].col).toBe(1);
    expect(rows[1].hasChild).toBe(false);
    expect(rows[0].color).not.toBe(rows[1].color);
    expect(rows[2].col).toBe(0);
  });

  it('réutilise une voie libérée', () => {
    const { rows } = layoutGraph([
      c('m2', 'm1', 'g'),
      c('g', 'm0'),
      c('m1', 'm0'),
      c('m0', 'r'),
      c('h', 'r'),
      c('r'),
    ]);
    // La voie principale reste à gauche ; après la fermeture de celle de g sur m0, la tête
    // h reprend la voie 1.
    expect(rows.map((r) => r.col)).toEqual([0, 1, 0, 0, 1, 0]);
  });

  it('premier parent déjà attendu : les deux voies se rejoignent sur lui, à gauche', () => {
    const { rows } = layoutGraph([c('a2', 'a1'), c('b1', 'a1'), c('a1')]);
    expect(rows[1].col).toBe(1);
    expect(rows[2].col).toBe(0);
    expect(rows[2].lines.filter((l) => l.kind === 'in').map((l) => l.from)).toEqual([0, 1]);
  });

  it('second parent déjà attendu : la fusion se raccorde à sa voie', () => {
    const { rows, width } = layoutGraph([c('f2', 'f1'), c('m', 'b', 'f1'), c('f1', 'b'), c('b')]);
    expect(rows[1].lines).toContainEqual(expect.objectContaining({ kind: 'out', from: 1, to: 0 }));
    expect(width).toBe(2);
  });
});
