import { beforeEach, describe, expect, it, vi } from 'vitest';
import { demoHostStatus } from '../lib/backend/demoHostStatus';
import type { RepoInfo } from '../lib/types';

const calls: string[] = [];
let fail = false;
vi.mock('../lib/backend', () => ({
  backend: {
    hostStatus: async (source: 'github') => {
      calls.push(source);
      if (fail) throw { code: 'network' };
      return demoHostStatus(source);
    },
    onProgress: () => () => undefined,
  },
}));

const { healthKey, incidentHint, loadHostStatus, useHostStatus } = await import('./hostStatus');
const { useRepos } = await import('./repos');

const repo = (host: string) =>
  ({
    info: {
      remotes: [
        {
          name: 'origin',
          hosted: { provider: 'github', host, owner: 'o', name: 'r', project: null, webUrl: '' },
        },
      ],
    } as unknown as RepoInfo,
  }) as never;

describe('état des hébergeurs', () => {
  beforeEach(() => {
    calls.length = 0;
    fail = false;
    useHostStatus.setState({ entries: {} });
  });

  it('lu une fois, puis gardé 5 minutes ; relu sur demande', async () => {
    await loadHostStatus('github');
    await loadHostStatus('github');
    expect(calls).toEqual(['github']);
    await loadHostStatus('github', true);
    expect(calls).toEqual(['github', 'github']);
    expect(useHostStatus.getState().entries.github?.data?.health).toBe('major-outage');
  });

  it('une lecture en échec garde le dernier état connu', async () => {
    await loadHostStatus('github');
    fail = true;
    await loadHostStatus('github', true);
    const entry = useHostStatus.getState().entries.github!;
    expect(entry.error).toBeTruthy();
    expect(entry.data?.summary).toBe('Partial System Outage');
  });

  it('échec réseau pendant un incident : l’hébergeur du dépôt le signale', async () => {
    useRepos.setState({ repos: { '/a': repo('github.com'), '/b': repo('git.interne') } });
    expect(incidentHint('/a')).toBeNull();
    await loadHostStatus('github');
    expect(incidentHint('/a')).toContain('Partial System Outage');
    // Serveur auto-hébergé : pas de page de statut, rien à dire.
    expect(incidentHint('/b')).toBeNull();
    expect(healthKey('partial-outage')).toBe('partialOutage');
  });
});
