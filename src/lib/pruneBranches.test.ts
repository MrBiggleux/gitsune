import { describe, expect, it } from 'vitest';
import { preselected, pruneCandidates, pruneScope } from './pruneBranches';
import type { MergeState, RefInfo } from './types';

const ref = (shorthand: string, extra: Partial<RefInfo> = {}): RefInfo =>
  ({
    name: `refs/heads/${shorthand}`,
    shorthand,
    kind: 'local',
    target: shorthand,
    isHead: false,
    upstream: `origin/${shorthand}`,
    ahead: 0,
    behind: 0,
    ...extra,
  }) as RefInfo;

const state = (status: MergeState['status'], unmergedCommits = 0): MergeState => ({
  status,
  unmergedCommits,
  matchingCommit: null,
});

describe('nettoyage des branches locales', () => {
  const refs = [
    ref('develop'),
    ref('feature/courante', { isHead: true }),
    ref('feature/fusionnee'),
    ref('feature/squash', { upstreamGone: true }),
    ref('feature/abandonnee', { upstreamGone: true }),
    ref('feature/en-cours'),
    ref('origin/feature/x', { kind: 'remote' }),
  ];

  it('ni la branche courante, ni les branches principales, ni les distantes', () => {
    expect(pruneScope(refs, new Set(['develop'])).map((r) => r.shorthand)).toEqual([
      'feature/fusionnee',
      'feature/squash',
      'feature/abandonnee',
      'feature/en-cours',
    ]);
  });

  it('fusionnées d’abord, cochées d’office ; distante supprimée non fusionnée proposée seule', () => {
    const states = new Map([
      ['feature/fusionnee', state('merged')],
      ['feature/squash', state('squashed')],
      ['feature/abandonnee', state('not-merged', 3)],
      ['feature/en-cours', state('not-merged', 2)],
    ]);
    const candidates = pruneCandidates(pruneScope(refs, new Set(['develop'])), states);
    expect(candidates.map((c) => c.name)).toEqual([
      'feature/fusionnee',
      'feature/squash',
      'feature/abandonnee',
    ]);
    expect([...preselected(candidates)]).toEqual(['feature/fusionnee', 'feature/squash']);
    // États pas encore calculés : seules les branches sans distante sont proposées.
    expect(
      pruneCandidates(pruneScope(refs, new Set(['develop'])), new Map()).map((c) => c.name),
    ).toEqual(['feature/abandonnee', 'feature/squash']);
  });
});
