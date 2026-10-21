import { describe, expect, it } from 'vitest';
import type { RepoInfo } from '../lib/types';
import { ALL_BRANCHES, scopeBranch, scopeIncludesHead } from './graphScope';

const info = (branch: string | null) => ({ head: { branch } }) as unknown as RepoInfo;

describe('portée du graphe', () => {
  it('donne le point de départ de l’historique', () => {
    expect(scopeBranch(ALL_BRANCHES)).toBeNull();
    expect(scopeBranch({ kind: 'current' })).toBe('HEAD');
    expect(scopeBranch({ kind: 'branch', ref: 'refs/heads/x', label: 'x' })).toBe('refs/heads/x');
  });

  it('garde les modifications en cours seulement si HEAD est dans la portée', () => {
    expect(scopeIncludesHead(ALL_BRANCHES, info('main'))).toBe(true);
    expect(scopeIncludesHead({ kind: 'current' }, info(null))).toBe(true);
    const x = { kind: 'branch', ref: 'refs/heads/x', label: 'x' } as const;
    expect(scopeIncludesHead(x, info('x'))).toBe(true);
    expect(scopeIncludesHead(x, info('main'))).toBe(false);
    expect(
      scopeIncludesHead(
        { kind: 'branch', ref: 'refs/remotes/origin/x', label: 'origin/x' },
        info('x'),
      ),
    ).toBe(false);
  });
});
