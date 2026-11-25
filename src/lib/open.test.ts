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
    readme: async () => ({ path: 'README.md', content: '# App', truncated: false }),
    onProgress: () => () => undefined,
  },
}));

const { openRepo, openRepoView } = await import('./open');
const { useRepos } = await import('../store/repos');
const { useTabs } = await import('../store/tabs');

const appear = (path: string) =>
  useRepos.setState((s) => ({
    repos: { ...s.repos, [path]: { view: { kind: 'graph' } } as never },
  }));
const tick = () => new Promise((r) => setTimeout(r, 0));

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

  it('nouvel onglet : README affiché ; onglet déjà ouvert : vue gardée', async () => {
    useRepos.setState({ repos: {} });
    useTabs.setState({ tabs: [] });
    await openRepo('D:/dev/app');
    appear('D:/dev/app');
    await tick();
    expect(useRepos.getState().repos['D:/dev/app'].view).toEqual({ kind: 'readme', file: null });
    useRepos.getState().setView('D:/dev/app', { kind: 'graph' });
    await openRepo('D:/dev/app');
    await tick();
    expect(useRepos.getState().repos['D:/dev/app'].view).toEqual({ kind: 'graph' });
  });
});
