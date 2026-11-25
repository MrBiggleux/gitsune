import { describe, expect, it, vi } from 'vitest';
import { exclusive, isBusy, useOperations } from './operations';
import { useToasts } from './toasts';

const deferred = () => {
  let resolve = () => {};
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe('opérations exclusives par dépôt', () => {
  it('refuse une deuxième opération pendant la première, avec un message', async () => {
    const gate = deferred();
    const first = exclusive('/a', 'pull', () => gate.promise.then(() => 'fait'));
    expect(isBusy('/a')).toBe(true);
    const second = vi.fn(async () => 'non');
    expect(await exclusive('/a', 'pull', second)).toBeUndefined();
    expect(second).not.toHaveBeenCalled();
    expect(useToasts.getState().toasts.at(-1)?.kind).toBe('info');
    // Un autre dépôt n'est pas touché.
    expect(await exclusive('/b', 'push', async () => 1)).toBe(1);
    gate.resolve();
    expect(await first).toBe('fait');
    expect(isBusy('/a')).toBe(false);
    expect(useOperations.getState().running['/a']).toBeUndefined();
  });

  it('attend une tâche de fond puis passe ; une tâche de fond cède sans message', async () => {
    const gate = deferred();
    const order: string[] = [];
    const fetch = exclusive(
      '/c',
      'fetch',
      () => gate.promise.then(() => void order.push('fetch')),
      true,
    );
    const count = useToasts.getState().toasts.length;
    expect(await exclusive('/c', 'fetch', async () => 'x', true)).toBeUndefined();
    expect(useToasts.getState().toasts.length).toBe(count);
    const pull = exclusive('/c', 'pull', async () => void order.push('pull'));
    gate.resolve();
    await Promise.all([fetch, pull]);
    expect(order).toEqual(['fetch', 'pull']);
  });

  it('libère le dépôt après un échec', async () => {
    await expect(exclusive('/d', 'stash', () => Promise.reject(new Error('non')))).rejects.toThrow(
      'non',
    );
    expect(isBusy('/d')).toBe(false);
  });
});
