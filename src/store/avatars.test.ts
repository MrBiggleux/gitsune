import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/backend', () => ({ backend: { onProgress: () => () => undefined } }));

const { prunedHosted } = await import('./avatars');

describe('cache des avatars', () => {
  it('ne garde que les réponses valables, les plus récentes, en nombre borné', () => {
    const now = Date.now();
    const day = 86_400_000;
    const hosted: Record<string, { url: string | null; at: number }> = {
      'trouve@x.fr': { url: 'https://a/1', at: now - 3 * day },
      'perime@x.fr': { url: 'https://a/2', at: now - 8 * day },
      'absent@x.fr': { url: null, at: now - 2 * day },
      'recent@x.fr': { url: null, at: now - 1000 },
    };
    expect(Object.keys(prunedHosted(hosted))).toEqual(['recent@x.fr', 'trouve@x.fr']);
    const many = Object.fromEntries(
      Array.from({ length: 6000 }, (_, i) => [`a${i}@x.fr`, { url: 'u', at: now - i }]),
    );
    const kept = prunedHosted(many);
    expect(Object.keys(kept)).toHaveLength(5000);
    expect(kept['a0@x.fr']).toBeDefined();
    expect(kept['a5999@x.fr']).toBeUndefined();
  });
});
