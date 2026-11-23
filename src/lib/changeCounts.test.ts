import { describe, expect, it, vi } from 'vitest';
import type { RepoSummary } from './types';

/** Moteur simulé : chaque compte attend que le test le libère. */
const pending: { path: string; resolve: (n: number | null) => void }[] = [];
vi.mock('./backend', () => ({
  backend: {
    changeCount: (path: string) =>
      new Promise<number | null>((resolve) => pending.push({ path, resolve })),
  },
}));

const { countChanges, mergeSummaries, withChanges } = await import('./changeCounts');

const summary = (path: string, changes: number | null): RepoSummary => ({
  path,
  name: path,
  exists: true,
  problem: null,
  branch: 'main',
  changes,
  ahead: 0,
  behind: 0,
  lastCommit: null,
  hosted: null,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('fichiers modifiés comptés dépôt par dépôt', () => {
  it('au plus `limit` à la fois, chaque compte transmis dès qu’il arrive', async () => {
    const found: [string, number | null][] = [];
    const done = countChanges(['a', 'b', 'c'], (p, n) => found.push([p, n]), { limit: 2 });
    await flush();
    expect(pending.map((p) => p.path)).toEqual(['a', 'b']);
    // Le second finit avant le premier : il est transmis sans l'attendre.
    pending[1].resolve(3);
    await flush();
    expect(found).toEqual([['b', 3]]);
    expect(pending.map((p) => p.path)).toEqual(['a', 'b', 'c']);
    pending[0].resolve(0);
    pending[2].resolve(null);
    await done;
    expect(found).toEqual([
      ['b', 3],
      ['a', 0],
      ['c', null],
    ]);
    pending.length = 0;
  });

  it('s’arrête quand l’appelant n’en veut plus', async () => {
    let stopped = false;
    const found: string[] = [];
    const done = countChanges(['a', 'b'], (p) => found.push(p), {
      limit: 1,
      stopped: () => stopped,
    });
    await flush();
    stopped = true;
    pending[0].resolve(1);
    await done;
    expect(found).toEqual([]);
    expect(pending).toHaveLength(1);
    pending.length = 0;
  });

  it('résumés légers fusionnés sans perdre le compte déjà connu', () => {
    const known = { a: summary('a', 4) };
    const merged = mergeSummaries(known, [summary('a', null), summary('b', null)]);
    expect(merged.a.changes).toBe(4);
    expect(merged.b.changes).toBeNull();
    const counted = withChanges(merged, 'b', 2);
    expect(counted.b.changes).toBe(2);
    // Rien de nouveau : même objet (pas de rendu pour rien).
    expect(withChanges(counted, 'b', 2)).toBe(counted);
    expect(withChanges(counted, 'absent', 1)).toBe(counted);
  });
});
