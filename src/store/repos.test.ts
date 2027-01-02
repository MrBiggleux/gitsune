import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommitSummary, RepoChange, RepoInfo, WorkingStatus } from '../lib/types';

// Moteur factice : chaque appel est noté, l'état de la copie de travail se libère à la main.
const calls: { cmd: string; args: unknown[] }[] = [];
let releaseStatus: ((s: WorkingStatus) => void)[] = [];

const commit = (id: string, parents: string[] = []): CommitSummary => ({
  id,
  parents,
  author: { name: 'A', email: 'a@example.com', time: 0 },
  committer: { name: 'A', email: 'a@example.com', time: 0 },
  summary: id,
  issues: [],
});
const info: RepoInfo = {
  path: '/depot',
  name: 'depot',
  head: {
    branch: 'main',
    commit: 'c2',
    detached: false,
    unborn: false,
    upstream: null,
    ahead: 0,
    behind: 0,
  },
  state: 'clean',
  remotes: [],
  changes: 0,
  conflicts: 0,
};
const file = (path: string) => ({
  path,
  oldPath: null,
  status: 'modified' as const,
  additions: 1,
  deletions: 0,
  binary: false,
});

vi.mock('../lib/backend', () => ({
  backend: {
    openRepo: async (...args: unknown[]) => (calls.push({ cmd: 'openRepo', args }), info),
    refs: async (...args: unknown[]) => (calls.push({ cmd: 'refs', args }), []),
    stashes: async () => [],
    log: async (...args: unknown[]) => {
      calls.push({ cmd: 'log', args });
      return { commits: [commit('c2', ['c1']), commit('c1')], hasMore: false };
    },
    status: (...args: unknown[]) => {
      calls.push({ cmd: 'status', args });
      return new Promise<WorkingStatus>((resolve) => releaseStatus.push(resolve));
    },
    commitDetail: async (...args: unknown[]) => {
      calls.push({ cmd: 'commitDetail', args });
      return { ...commit('c2', ['c1']), message: 'c2', files: [], additions: 0, deletions: 0 };
    },
    onProgress: () => () => undefined,
    flowConfig: async () => null,
    lfsInfo: async () => null,
  },
}));

const { useRepos } = await import('./repos');
const { useSettings } = await import('./settings');

const tick = () => new Promise((r) => setTimeout(r, 0));
const count = (cmd: string) => calls.filter((c) => c.cmd === cmd).length;
const status = (paths: string[]): WorkingStatus => ({
  staged: [],
  unstaged: paths.map(file),
  conflicted: [],
});

describe('chargement d’un dépôt', () => {
  beforeEach(() => {
    calls.length = 0;
    releaseStatus = [];
    useRepos.getState().forget('/depot');
  });

  it('affiche l’historique sans attendre l’état, puis en déduit les modifications', async () => {
    const load = useRepos.getState().load('/depot');
    await tick();
    await tick();
    let repo = useRepos.getState().repos['/depot'];
    // Historique là, état encore en cours : pas de comptage complet demandé au moteur.
    expect(repo.commits.map((c) => c.id)).toEqual(['c2', 'c1']);
    expect(repo.status).toBeNull();
    expect(calls.find((c) => c.cmd === 'openRepo')?.args[1]).toEqual({ counts: false });
    releaseStatus[0](status(['a.txt', 'b.txt']));
    await load;
    repo = useRepos.getState().repos['/depot'];
    expect(repo.info?.changes).toBe(2);
    expect(repo.selection).toEqual({ kind: 'wip' });
  });

  it('regroupe les rafraîchissements demandés pendant qu’un autre tourne', async () => {
    const load = useRepos.getState().load('/depot');
    await tick();
    releaseStatus[0](status([]));
    await load;
    const before = count('status');
    const refreshes = [1, 2, 3, 4, 5].map(() => useRepos.getState().refresh('/depot'));
    await tick();
    // Un seul en cours…
    expect(count('status') - before).toBe(1);
    releaseStatus[1](status(['a.txt']));
    await tick();
    await tick();
    // … puis un seul reporté pour les quatre autres demandes.
    expect(count('status') - before).toBe(2);
    releaseStatus[2](status(['a.txt']));
    await Promise.all(refreshes);
    expect(count('status') - before).toBe(2);
  });

  it('ne relit que l’état après une opération sur la copie de travail', async () => {
    const load = useRepos.getState().load('/depot');
    await tick();
    releaseStatus[0](status([]));
    await load;
    const before = { refs: count('refs'), open: count('openRepo'), log: count('log') };
    const refresh = useRepos.getState().refreshStatus('/depot');
    await tick();
    releaseStatus[1](status(['a.txt']));
    await refresh;
    // Fichier indexé : ni références, ni informations du dépôt, ni historique relus.
    expect(count('refs')).toBe(before.refs);
    expect(count('openRepo')).toBe(before.open);
    expect(count('log')).toBe(before.log);
    expect(useRepos.getState().repos['/depot'].info?.changes).toBe(1);
  });

  it('ne demande les comptes de lignes que si le réglage est activé', async () => {
    useSettings.getState().set({ lineCounts: false });
    const load = useRepos.getState().load('/depot');
    await tick();
    releaseStatus[0](status([]));
    await load;
    await tick();
    expect(calls.find((c) => c.cmd === 'status')?.args[1]).toEqual({ lineStats: false });
    expect(calls.find((c) => c.cmd === 'commitDetail')?.args[2]).toEqual({ lineStats: false });
    // Activé : l'état et le détail affiché sont relus avec les comptes.
    useSettings.getState().set({ lineCounts: true });
    await tick();
    releaseStatus[1]?.(status([]));
    await tick();
    await tick();
    expect(calls.filter((c) => c.cmd === 'status').at(-1)?.args[1]).toEqual({ lineStats: true });
    expect(calls.filter((c) => c.cmd === 'commitDetail').at(-1)?.args[2]).toEqual({
      lineStats: true,
    });
  });

  describe('changements signalés par la surveillance', () => {
    const change = (patch: Partial<RepoChange>): RepoChange => ({
      path: '/depot',
      worktree: false,
      index: false,
      head: false,
      refs: false,
      files: [],
      at: Date.now(),
      ...patch,
    });
    // Écart minimal entre deux rechargements dus à la surveillance (lib/repoChange.ts).
    const gap = () => new Promise((r) => setTimeout(r, 450));
    const loaded = async () => {
      const load = useRepos.getState().load('/depot');
      await tick();
      releaseStatus[0](status([]));
      await load;
      calls.length = 0;
    };

    it('fichier enregistré : l’état seul, sans les références', async () => {
      await loaded();
      useRepos.getState().changed(change({ worktree: true, files: ['a.txt'] }));
      await gap();
      expect(count('status')).toBe(1);
      expect(count('openRepo') + count('refs') + count('log')).toBe(0);
      releaseStatus[1](status(['a.txt']));
      await tick();
      await tick();
      expect(useRepos.getState().repos['/depot'].info?.changes).toBe(1);
    });

    it('fetch : les références seules, sans l’état', async () => {
      await loaded();
      useRepos.getState().changed(change({ refs: true }));
      await gap();
      await tick();
      expect(count('openRepo')).toBe(1);
      expect(count('refs')).toBe(1);
      expect(count('status')).toBe(0);
    });

    it('déjà couvert par le rechargement d’une opération : rien', async () => {
      await loaded();
      const refresh = useRepos.getState().refresh('/depot');
      await tick();
      releaseStatus[1](status([]));
      await refresh;
      calls.length = 0;
      // Écritures de l'opération signalées après coup (antérieures au rechargement).
      useRepos.getState().changed(change({ index: true, head: true, at: Date.now() - 1000 }));
      await gap();
      expect(calls).toEqual([]);
    });
  });
});
