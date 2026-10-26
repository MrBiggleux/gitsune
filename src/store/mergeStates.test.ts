import { describe, expect, it, vi } from 'vitest';
import type { MergeState } from '../lib/types';

vi.mock('../lib/backend', () => ({ backend: { onProgress: () => () => undefined } }));

const { cacheKey, isMergedState, staleBranches } = await import('./mergeStates');

const state = (status: MergeState['status']): MergeState => ({
  status,
  unmergedCommits: status === 'not-merged' ? 2 : 0,
  matchingCommit: null,
});

describe('états de fusion', () => {
  it('ne recalcule que les branches dont la pointe ou la branche principale a bougé', () => {
    const cached = {
      a: { key: cacheKey('a1', 'd1'), into: 'develop', state: state('squashed') },
      b: { key: cacheKey('b1', 'd1'), into: 'develop', state: state('not-merged') },
    };
    const branches = [
      { name: 'a', target: 'a1' },
      { name: 'b', target: 'b2' },
      { name: 'c', target: 'c1' },
    ];
    expect(staleBranches(cached, branches, 'd1').map((b) => b.name)).toEqual(['b', 'c']);
    // La branche principale a avancé : la branche déjà fusionnée (même pointe) le reste,
    // les autres sont revues.
    expect(staleBranches(cached, branches, 'd2').map((b) => b.name)).toEqual(['b', 'c']);
    const moved = [{ name: 'a', target: 'a2' }];
    expect(staleBranches(cached, moved, 'd2').map((b) => b.name)).toEqual(['a']);
    expect(staleBranches(undefined, branches, 'd1')).toHaveLength(3);
  });

  it('considère fusionnée une branche squashée, rebasée ou dont la PR est fusionnée', () => {
    expect(isMergedState(state('merged'), undefined)).toBe(true);
    expect(isMergedState(state('squashed'), undefined)).toBe(true);
    expect(isMergedState(state('rebased'), undefined)).toBe(true);
    expect(isMergedState(state('not-merged'), undefined)).toBe(false);
    expect(isMergedState(state('not-merged'), { number: 12 })).toBe(true);
    expect(isMergedState(undefined, undefined)).toBe(false);
  });
});
