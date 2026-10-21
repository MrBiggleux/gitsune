import { describe, expect, it } from 'vitest';
import { buildResolution, parseConflicts, unresolvedCount } from './conflict';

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
});
