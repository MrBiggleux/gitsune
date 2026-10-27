import { describe, expect, it } from 'vitest';
import { diffReviews, pendingReviews, reviewKey } from './reviewWatch';
import type { MyPullRequests, OrgPullRequest } from './types';

const pr = (repo: string, number: number): OrgPullRequest =>
  ({ repo, number, title: `PR ${number}` }) as OrgPullRequest;

const account = (
  accountId: string,
  reviews: OrgPullRequest[],
  error: MyPullRequests['error'] = null,
): MyPullRequests => ({
  accountId,
  provider: 'github',
  authored: [],
  reviewRequested: reviews,
  error,
});

describe('relectures en attente', () => {
  it('compte les relectures de tous les comptes', () => {
    expect(
      pendingReviews([account('a', [pr('x/y', 1)]), account('b', [pr('z/w', 2)])]),
    ).toHaveLength(2);
    expect(pendingReviews(null)).toEqual([]);
  });

  it('signale seulement les nouvelles relectures', () => {
    const seen = [reviewKey('a', pr('x/y', 1))];
    const { fresh, next } = diffReviews([account('a', [pr('x/y', 1), pr('x/y', 2)])], seen);
    expect(fresh.map((f) => f.pr.number)).toEqual([2]);
    expect(next).toEqual(['a|x/y#1', 'a|x/y#2']);
  });

  it('oublie les relectures terminées, garde celles d’un compte en échec', () => {
    const seen = ['a|x/y#1', 'b|z/w#3'];
    const { fresh, next } = diffReviews(
      [account('a', []), account('b', [], { code: 'network' })],
      seen,
    );
    expect(fresh).toEqual([]);
    expect(next).toEqual(['b|z/w#3']);
  });
});
