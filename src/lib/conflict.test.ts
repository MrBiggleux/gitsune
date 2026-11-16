import { describe, expect, it } from 'vitest';
import {
  buildResolution,
  changedLines,
  hasConflictMarkers,
  parseConflicts,
  unresolvedCount,
  whitespaceOnly,
  type ConflictChunk,
} from './conflict';

const text = [
  'début',
  '<<<<<<< HEAD',
  'nous',
  '=======',
  'eux',
  '>>>>>>> feature/x',
  'milieu',
  '<<<<<<< HEAD',
  'a',
  '||||||| base',
  'o',
  '=======',
  'b',
  '>>>>>>> feature/x',
  'fin',
  '',
].join('\n');

describe('parseConflicts', () => {
  it('découpe blocs communs et conflits (diff3 compris)', () => {
    const parsed = parseConflicts(text);
    expect(parsed.count).toBe(2);
    expect(parsed.chunks.map((c) => c.kind)).toEqual([
      'common',
      'conflict',
      'common',
      'conflict',
      'common',
    ]);
    const [, first, , second] = parsed.chunks;
    expect(first).toMatchObject({ ours: ['nous'], theirs: ['eux'], base: null, oursLabel: 'HEAD' });
    expect(second).toMatchObject({ ours: ['a'], theirs: ['b'], base: ['o'] });
    expect(second.kind === 'conflict' && second.theirsLabel).toBe('feature/x');
  });

  it('reconstruit selon les choix, en gardant la fin de ligne', () => {
    const parsed = parseConflicts(text);
    expect(buildResolution(parsed, ['ours', 'theirs-ours'])).toBe(
      'début\nnous\nmilieu\nb\na\nfin\n',
    );
    expect(buildResolution(parsed, ['theirs', 'base'])).toBe('début\neux\nmilieu\no\nfin\n');
  });

  it('conserve les marqueurs des conflits non résolus', () => {
    const parsed = parseConflicts(text);
    expect(unresolvedCount(parsed, ['ours'])).toBe(1);
    const out = buildResolution(parsed, ['ours']);
    expect(out).toContain('<<<<<<< HEAD\na\n|||||||\no\n=======\nb\n>>>>>>> feature/x');
  });

  it('texte saisi à la main prioritaire', () => {
    const parsed = parseConflicts(text);
    expect(buildResolution(parsed, ['ours', 'ours'], [undefined, 'x\ny'])).toBe(
      'début\nnous\nmilieu\nx\ny\nfin\n',
    );
    expect(unresolvedCount(parsed, [], ['z', 'z'])).toBe(0);
  });

  it('CRLF et marqueurs incomplets', () => {
    const parsed = parseConflicts('a\r\n<<<<<<< HEAD\r\nb\r\n');
    expect(parsed.count).toBe(0);
    expect(parsed.eol).toBe('\r\n');
    expect(buildResolution(parsed, [])).toBe('a\r\n<<<<<<< HEAD\r\nb\r\n');
  });

  it('fins de ligne mêlées : tous les marqueurs reconnus, fin de ligne majoritaire', () => {
    // Fichier CRLF dont les marqueurs ont été écrits en LF (outil externe, autre système).
    const mixed = 'a\r\n<<<<<<< HEAD\nnous\r\n=======\neux\r\n>>>>>>> feature/x\nz\r\n';
    const parsed = parseConflicts(mixed);
    expect(parsed.count).toBe(1);
    expect(parsed.eol).toBe('\r\n');
    expect(buildResolution(parsed, ['theirs'])).toBe('a\r\neux\r\nz\r\n');
    // L'inverse : fichier LF, marqueurs CRLF.
    const other = parseConflicts('a\n<<<<<<< HEAD\r\nnous\n=======\r\neux\n>>>>>>> x\r\nz\n');
    expect(other.count).toBe(1);
    expect(buildResolution(other, ['ours'])).toBe('a\nnous\nz\n');
    // Marqueur suivi d'une tabulation, ou sans libellé.
    expect(parseConflicts('<<<<<<<\tHEAD\na\n=======\nb\n>>>>>>>\n').count).toBe(1);
  });

  it('un début de conflit sans fin ne masque pas le suivant', () => {
    const parsed = parseConflicts(
      '<<<<<<< HEAD\norphelin\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x\n',
    );
    expect(parsed.count).toBe(1);
    expect(buildResolution(parsed, ['ours'])).toBe('<<<<<<< HEAD\norphelin\na\n');
  });

  it('signale les marqueurs restants', () => {
    expect(hasConflictMarkers('a\n<<<<<<< HEAD\r\nb\n')).toBe(true);
    expect(hasConflictMarkers('a\n>>>>>>> feature\n')).toBe(true);
    expect(hasConflictMarkers('a\n=======\nb\n')).toBe(false);
    expect(hasConflictMarkers(' <<<<<<< pas en tête\n<<<<<<<<< trop long\n')).toBe(false);
    const parsed = parseConflicts(text);
    expect(hasConflictMarkers(buildResolution(parsed, ['ours']))).toBe(true);
    expect(hasConflictMarkers(buildResolution(parsed, ['ours', 'theirs']))).toBe(false);
  });
});

const chunk = (ours: string[], theirs: string[]): ConflictChunk => ({
  kind: 'conflict',
  index: 0,
  ours,
  theirs,
  base: null,
  oursLabel: 'HEAD',
  theirsLabel: 'feature',
});

describe('espaces ignorés', () => {
  it('repère les conflits qui ne diffèrent que par des espaces', () => {
    expect(
      whitespaceOnly(chunk(['  if (x) {', '\treturn 1;  '], ['if (x) {', '', 'return 1;'])),
    ).toBe(true);
    expect(whitespaceOnly(chunk(['return 1;'], ['return 2;']))).toBe(false);
    expect(whitespaceOnly(chunk(['a b'], ['ab']))).toBe(true);
  });

  it('marque les lignes propres à chaque côté', () => {
    const ours = ['a', '  b', 'c'];
    const theirs = ['a', 'b', 'd'];
    expect(changedLines(ours, theirs, false)).toEqual({
      a: [false, true, true],
      b: [false, true, true],
    });
    expect(changedLines(ours, theirs, true)).toEqual({
      a: [false, false, true],
      b: [false, false, true],
    });
    expect(changedLines([], ['x'], true)).toEqual({ a: [], b: [true] });
  });
});
