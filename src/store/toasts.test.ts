import { beforeEach, describe, expect, it, vi } from 'vitest';

const logged: { level: string; message: string }[] = [];
vi.mock('../lib/backend', () => ({
  backend: {
    onProgress: () => () => undefined,
    logFrontend: async (level: string, message: string) => void logged.push({ level, message }),
  },
}));

const { notify, withProgress } = await import('./toasts');
const { useNotifications } = await import('./notifications');

describe('historique des notifications', () => {
  beforeEach(() => {
    useNotifications.getState().clear();
    logged.length = 0;
  });

  it('note les notifications avec leur dépôt, et les erreurs au journal', () => {
    notify.success('Commit créé', undefined, { path: '/depots/a' });
    notify.flash('Copié');
    notify.error('Échec du checkout', { code: 'dirtyWorktree' }, { path: '/depots/a' });
    const items = useNotifications.getState().items;
    expect(items.map((n) => [n.kind, n.title, n.repo])).toEqual([
      ['error', 'Échec du checkout', '/depots/a'],
      ['success', 'Commit créé', '/depots/a'],
    ]);
    expect(items[0].code).toBe('dirtyWorktree');
    expect(logged).toHaveLength(1);
    expect(logged[0].message).toContain('Échec du checkout [/depots/a]');
  });

  it('note le résultat d’une opération avec progression, et l’étape en échec', async () => {
    await withProgress(
      'Pull…',
      'Branche à jour',
      () =>
        Promise.reject({
          code: 'transportInterrupted',
          subject: 'github.com',
          detail: 'early EOF',
        }),
      { path: '/depots/b', describe: () => 'Récupération (fetch) : coupure' },
    );
    const [entry] = useNotifications.getState().items;
    expect(entry).toMatchObject({
      kind: 'error',
      repo: '/depots/b',
      code: 'transportInterrupted',
      detail: 'Récupération (fetch) : coupure',
    });
    expect(logged[0].level).toBe('error');
  });
});
