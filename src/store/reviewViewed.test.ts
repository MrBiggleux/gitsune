import { describe, expect, it } from 'vitest';
import type { PrFile } from '../lib/types';
import { fileFingerprint, viewedStates } from './reviewViewed';

const file = (path: string, patch: string | null, viewed?: PrFile['viewed']): PrFile =>
  ({
    path,
    previousPath: null,
    status: 'modified',
    additions: 1,
    deletions: 0,
    patch,
    viewed,
  }) as PrFile;

describe('état « vu » des fichiers', () => {
  it("préfère l'état de l'hébergeur", () => {
    const states = viewedStates([file('a.ts', '@@', 'dismissed')], { 'a.ts': 'x' });
    expect(states.get('a.ts')).toBe('dismissed');
  });

  it('mémorisé ici : vu tant que le diff ne change pas', () => {
    const before = file('a.ts', '@@ -1 +1 @@\n-a\n+b');
    const local = { 'a.ts': fileFingerprint(before) };
    expect(viewedStates([before, file('b.ts', null)], local)).toEqual(
      new Map([
        ['a.ts', 'viewed'],
        ['b.ts', 'unviewed'],
      ]),
    );
    const after = file('a.ts', '@@ -1 +1 @@\n-a\n+c');
    expect(viewedStates([after], local).get('a.ts')).toBe('dismissed');
  });
});
