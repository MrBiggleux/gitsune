import { describe, expect, it, vi } from 'vitest';
import type { RepoInfo } from '../lib/types';

vi.mock('../lib/backend', () => ({ backend: { onProgress: () => () => undefined } }));

const { useRepos } = await import('./repos');
const { useTabStatus } = await import('./tabStatus');

const info = (behind: number): RepoInfo => ({
  path: '/depot',
  name: 'depot',
  head: {
    branch: 'main',
    commit: 'c1',
    detached: false,
    unborn: false,
    upstream: 'origin/main',
    ahead: 0,
    behind,
  },
  state: 'clean',
  remotes: [],
  changes: 0,
  conflicts: 0,
});

describe('badges des onglets', () => {
  it('reprennent l’état du dépôt chargé après une opération (pull)', () => {
    // Relecture d'arrière-plan : 3 commits à tirer.
    useTabStatus.getState().set('/depot', info(3));
    // L'onglet devient actif, le pull met à jour les infos du dépôt chargé.
    useRepos.setState((s) => ({
      repos: { ...s.repos, '/depot': { ...s.repos['/depot'], path: '/depot', info: info(0) } },
    }));
    // En quittant l'onglet, le badge ne revient pas à l'ancien état.
    expect(useTabStatus.getState().infos['/depot'].head.behind).toBe(0);
  });
});
