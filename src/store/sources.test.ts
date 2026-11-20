import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourcesCheck } from '../lib/types';

const notified: string[] = [];
let result: SourcesCheck;

vi.mock('../lib/backend', () => ({
  backend: {
    onProgress: () => () => undefined,
    checkSources: async () => structuredClone(result),
    sourcesInfo: async () => structuredClone(result.info),
  },
}));
vi.mock('./toasts', () => ({
  attempt: async <T>(_: string, action: () => Promise<T>) => action(),
  notify: {
    info: (title: string) => notified.push(`info:${title}`),
    success: (title: string) => notified.push(`success:${title}`),
    error: (title: string) => notified.push(`error:${title}`),
  },
}));

const { useSources } = await import('./sources');

const check = (available: string | null, applied: string | null = null): SourcesCheck => ({
  info: { sources: [], checkHours: 6, claudeDir: '', copilotDir: '', agentsDir: '' },
  results: [{ id: 's1', name: 'equipe', available, applied, changes: 2, error: null }],
});

describe('vérifications des sources partagées', () => {
  beforeEach(() => {
    notified.length = 0;
    useSources.setState({ announced: [], checking: false });
  });

  it('annoncent une version disponible une seule fois en arrière-plan', async () => {
    result = check('v1.4.0');
    await useSources.getState().check(null, true);
    await useSources.getState().check(null, true);
    expect(notified.filter((n) => n.startsWith('info:'))).toHaveLength(1);
    // Nouvelle version : nouvelle annonce.
    result = check('v1.5.0');
    await useSources.getState().check(null, true);
    expect(notified.filter((n) => n.startsWith('info:'))).toHaveLength(2);
  });

  it('signalent une mise à jour appliquée d’office', async () => {
    result = check(null, 'v2.0.0');
    await useSources.getState().check('s1', true);
    expect(notified).toEqual([expect.stringMatching(/^success:/)]);
  });

  it('disent « à jour » seulement à la demande', async () => {
    result = check(null);
    await useSources.getState().check(null, true);
    expect(notified).toEqual([]);
    await useSources.getState().check(null);
    expect(notified).toEqual([expect.stringMatching(/^info:/)]);
  });
});
