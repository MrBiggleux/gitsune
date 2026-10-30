import { describe, expect, it } from 'vitest';
import type { RecentRepo } from './recent';
import { fromRegistry, moveRecent, toRegistry, type RegistrySource } from './registry';

const recent = (path: string, lastOpened: number, extra: Partial<RecentRepo> = {}): RecentRepo => ({
  path,
  name: path.split('/').pop()!,
  lastOpened,
  opens: 1,
  pinned: false,
  ...extra,
});

describe('registre des dépôts', () => {
  const source: RegistrySource = {
    recents: [recent('/r/a', 20, { pinned: true, opens: 3 }), recent('/r/b', 10)],
    aliases: { '/r/a': 'Backend', '/r/c': 'Outils' },
    labels: [{ id: 'l1', name: 'Client X', color: 'blue' }],
    assignments: { '/r/b': ['l1'] },
    icons: { '/r/b': { name: 'rocket', color: 'purple' } },
    workspaces: ['/w'],
  };

  it('stores → registre → stores', () => {
    const registry = toRegistry(source, 42);
    expect(registry.updatedAt).toBe(42);
    expect(registry.repos.map((r) => r.path)).toEqual(['/r/a', '/r/b', '/r/c']);
    expect(registry.repos[0]).toEqual({
      path: '/r/a',
      name: 'Backend',
      recent: { lastOpened: 20, opens: 3, pinned: true },
    });
    // Dépôt seulement renommé : ni récent ni étiquettes.
    expect(registry.repos[2]).toEqual({ path: '/r/c', name: 'Outils' });
    const back = fromRegistry(registry);
    expect(back.recents).toEqual(source.recents);
    expect(back.aliases).toEqual(source.aliases);
    expect(back.assignments).toEqual(source.assignments);
    expect(back.labels).toEqual(source.labels);
    expect(registry.repos[1].icon).toEqual({ name: 'rocket', color: 'purple' });
    expect(back.icons).toEqual(source.icons);
    expect(back.workspaces).toEqual(['/w']);
  });

  it('couleur inconnue ramenée au gris', () => {
    const registry = {
      ...toRegistry(source, 1),
      labels: [{ id: 'x', name: 'X', color: 'fuchsia' }],
    };
    expect(fromRegistry(registry).labels[0].color).toBe('grey');
  });

  it('dépôt déplacé : récent fusionné sous le nouveau chemin', () => {
    const moved = moveRecent(
      [recent('/old', 5, { pinned: true, opens: 2 }), recent('/new', 9), recent('/x', 1)],
      '/old',
      '/new',
    );
    expect(moved.map((r) => r.path)).toEqual(['/new', '/x']);
    expect(moved[0]).toMatchObject({ lastOpened: 9, opens: 3, pinned: true });
  });
});
