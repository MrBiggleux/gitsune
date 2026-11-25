import { describe, expect, it, vi } from 'vitest';

// Moteur factice : la racine lue par libgit2 (barres obliques), pas le chemin demandé.
vi.mock('./backend', () => ({
  backend: {
    openRepo: async () => ({
      path: 'D:/dev/app',
      name: 'app',
      head: {
        branch: 'main',
        commit: null,
        detached: false,
        unborn: true,
        upstream: null,
        ahead: 0,
        behind: 0,
      },
      state: 'clean',
      remotes: [],
      changes: 0,
      conflicts: 0,
    }),
    onProgress: () => () => undefined,
  },
}));

const { openRepoView } = await import('./open');
const { useRepos } = await import('../store/repos');

describe('ouverture d’un dépôt sur une vue', () => {
  it('vue posée sous la racine du moteur, pas sous le chemin demandé (Windows)', async () => {
    await openRepoView('D:\\dev\\app', { kind: 'readme', file: null });
    // Le dépôt apparaît dans le store sous sa racine quand son onglet le charge.
    useRepos.setState((s) => ({
      repos: { ...s.repos, 'D:/dev/app': { view: { kind: 'graph' } } as never },
    }));
    expect(useRepos.getState().repos['D:/dev/app'].view).toEqual({ kind: 'readme', file: null });
    expect(useRepos.getState().repos['D:\\dev\\app']).toBeUndefined();
  });
});
