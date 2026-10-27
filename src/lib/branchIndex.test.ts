import { describe, expect, it } from 'vitest';
import { branchIndex, branchRefsOf } from './branchIndex';
import type { RefInfo } from './types';

const ref = (kind: RefInfo['kind'], shorthand: string) =>
  ({ kind, shorthand, name: shorthand, target: 'x' }) as unknown as RefInfo;

describe('index des branches', () => {
  it('trouve la branche locale et la distante d’une PR', () => {
    const refs = [
      ref('local', 'main'),
      ref('remote', 'origin/feature/x'),
      ref('remote', 'upstream/feature/x'),
      ref('local', 'feature/x'),
      ref('tag', 'v1'),
    ];
    const found = branchRefsOf(refs, 'feature/x');
    expect(found.local?.shorthand).toBe('feature/x');
    expect(found.remote?.shorthand).toBe('origin/feature/x');
    expect(branchRefsOf(refs, 'main').remote).toBeNull();
    expect(branchRefsOf(refs, 'absente')).toEqual({ local: null, remote: null });
    expect(branchRefsOf(undefined, 'main').local).toBeNull();
    // Même liste : même index, calculé une fois.
    expect(branchIndex(refs)).toBe(branchIndex(refs));
  });
});
