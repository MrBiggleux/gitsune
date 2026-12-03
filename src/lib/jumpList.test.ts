import { describe, expect, it } from 'vitest';
import { parseGitsuneLink } from './gitsuneLinks';
import { buildJumpList } from './jumpList';
import type { RecentRepo } from '../store/recent';

const repo = (path: string, lastOpened: number, pinned = false): RecentRepo => ({
  path,
  name: path.split('\\').pop()!,
  lastOpened,
  pinned,
  opens: 1,
});

describe('Jump List', () => {
  it('épinglés, récents, espaces de travail, puis les tâches', () => {
    const list = buildJumpList(
      [repo('C:\\src\\a', 1), repo('C:\\src\\b', 3, true), repo('C:\\src\\c', 2)],
      [{ path: 'D:\\travail', collapsed: true }],
    );
    expect(list.categories.map((c) => c.items.map((i) => i.title))).toEqual([
      ['b'],
      ['c', 'a'],
      ['travail'],
    ]);
    expect(list.categories[0].items[0]).toEqual({
      title: 'b',
      link: `gitsune://open?repo=${encodeURIComponent('C:\\src\\b')}`,
      description: 'C:\\src\\b',
    });
    // Chaque lien est relu par Gitsune comme ceux des autres applications.
    const links = [...list.categories.flatMap((c) => c.items), ...list.tasks].map((i) =>
      parseGitsuneLink(i.link),
    );
    expect(links.every((l) => l && 'link' in l)).toBe(true);
    expect(list.tasks.map((task) => parseGitsuneLink(task.link))).toEqual(
      ['open-folder', 'clone', 'init', 'my-work'].map((command) => ({
        link: { action: 'command', command },
      })),
    );
    expect(list.tasks.every((task) => task.title.length > 0)).toBe(true);
  });

  it('sans dépôt ni espace : les tâches seules, et au plus dix entrées par catégorie', () => {
    expect(buildJumpList([], []).categories).toEqual([]);
    const many = Array.from({ length: 15 }, (_, i) => repo(`C:\\src\\r${i}`, i));
    expect(buildJumpList(many, []).categories[0].items).toHaveLength(10);
  });
});
