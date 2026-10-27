import { describe, expect, it } from 'vitest';
import { isCovered, mergeNeeds, needOf, watchDelay } from './repoChange';
import type { RepoChange } from './types';

const change = (patch: Partial<RepoChange>): RepoChange => ({
  path: '/d',
  worktree: false,
  index: false,
  head: false,
  refs: false,
  files: [],
  at: 1000,
  ...patch,
});

describe('changements signalés par la surveillance', () => {
  it('ne relit que ce qui a pu changer', () => {
    expect(needOf(change({ worktree: true }))).toEqual({ status: true, refs: false });
    expect(needOf(change({ index: true }))).toEqual({ status: true, refs: false });
    expect(needOf(change({ refs: true }))).toEqual({ status: false, refs: true });
    expect(needOf(change({ head: true }))).toEqual({ status: true, refs: true });
    expect(mergeNeeds({ status: true, refs: false }, { status: false, refs: true })).toEqual({
      status: true,
      refs: true,
    });
  });

  it('ignore un changement déjà couvert par un rechargement plus récent', () => {
    const need = { status: true, refs: false };
    expect(isCovered(undefined, need, 1000)).toBe(false);
    expect(isCovered({ status: 1200, refs: 0 }, need, 1000)).toBe(true);
    expect(isCovered({ status: 900, refs: 0 }, need, 1000)).toBe(false);
    // Références à relire, mais seul l'état l'a été depuis.
    expect(isCovered({ status: 1200, refs: 0 }, { status: true, refs: true }, 1000)).toBe(false);
  });

  it('espace les rechargements selon leur coût', () => {
    expect(watchDelay(undefined, 5000)).toBe(0);
    // Rechargement court : 400 ms d'écart au moins.
    expect(watchDelay({ end: 5000, duration: 50 }, 5100)).toBe(300);
    // Rechargement de 2 s : 2 s d'écart.
    expect(watchDelay({ end: 5000, duration: 2000 }, 5500)).toBe(1500);
    // Borné à 10 s, et rien à attendre une fois l'écart passé.
    expect(watchDelay({ end: 0, duration: 60_000 }, 0)).toBe(10_000);
    expect(watchDelay({ end: 5000, duration: 50 }, 9000)).toBe(0);
  });
});
