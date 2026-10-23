import { describe, expect, it } from 'vitest';
import { appendNotification, notificationText, type AppNotification } from './notifications';

describe('centre de notifications', () => {
  it('ajoute en tête, réunit les répétitions et borne l’historique', () => {
    let list: AppNotification[] = [];
    const error = { kind: 'error' as const, title: 'Échec du pull', code: 'network', repo: '/d' };
    list = appendNotification(list, error, 'a', 1);
    list = appendNotification(list, error, 'b', 2);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'a', at: 2, count: 2, read: false });
    // Même message, autre dépôt : une nouvelle entrée.
    list = appendNotification(list, { ...error, repo: '/autre' }, 'c', 3);
    expect(list.map((n) => n.id)).toEqual(['c', 'a']);
    list = appendNotification(list, { kind: 'info', title: 'x' }, 'd', 4, 2);
    expect(list.map((n) => n.id)).toEqual(['d', 'c']);
  });

  it('donne le texte complet à copier', () => {
    expect(notificationText({ title: 'Échec', detail: 'early EOF' })).toBe('Échec\nearly EOF');
    expect(notificationText({ title: 'Fait' })).toBe('Fait');
  });
});
