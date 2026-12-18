import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateInfo } from '../lib/types';

const engine = vi.hoisted(() => ({
  checkUpdate: vi.fn(),
  downloadUpdate: vi.fn(),
  installUpdate: vi.fn(),
  onProgress: vi.fn(() => () => undefined),
}));
vi.mock('../lib/backend', () => ({ backend: engine }));

const { useUpdates } = await import('./updates');
const { useOperations } = await import('./operations');

const info: UpdateInfo = {
  current: '0.11.0',
  version: '0.12.0',
  date: '2026-12-19',
  notes: '',
  prerelease: false,
  file: { name: 'Gitsune_0.12.0_aarch64.app.tar.gz', size: 10 },
  pageUrl: 'https://github.com/MrBiggleux/gitsune/releases/tag/v0.12.0',
};

describe('mise à jour de Gitsune', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOperations.setState({ running: {} });
    useUpdates.setState({ info, phase: 'idle', progress: null, error: null });
  });

  it('télécharge sans installer, puis installe à la demande', async () => {
    await useUpdates.getState().install();
    expect(engine.installUpdate).not.toHaveBeenCalled();
    await useUpdates.getState().download();
    expect(engine.downloadUpdate).toHaveBeenCalledWith('0.12.0', expect.any(String));
    expect(useUpdates.getState().phase).toBe('ready');
    expect(engine.installUpdate).not.toHaveBeenCalled();
    await useUpdates.getState().install();
    expect(engine.installUpdate).toHaveBeenCalledOnce();
  });

  it('garde une recherche de côté tant qu’un paquet attend', async () => {
    useUpdates.setState({ phase: 'ready' });
    await useUpdates.getState().check();
    expect(engine.checkUpdate).not.toHaveBeenCalled();
  });

  it('signature refusée : rien de prêt, erreur montrée', async () => {
    engine.downloadUpdate.mockRejectedValueOnce({ code: 'updateSignature' });
    await useUpdates.getState().download();
    expect(useUpdates.getState()).toMatchObject({
      phase: 'idle',
      error: { code: 'updateSignature' },
    });
  });

  it('installation annulée : la version téléchargée reste prête', async () => {
    useUpdates.setState({ phase: 'ready' });
    engine.installUpdate.mockRejectedValueOnce({ code: 'updateCancelled' });
    await useUpdates.getState().install();
    expect(useUpdates.getState()).toMatchObject({
      phase: 'ready',
      error: { code: 'updateCancelled' },
    });
  });

  it('attend la fin d’une opération, pas d’une tâche de fond', async () => {
    const operation = (background: boolean) => ({
      kind: 'pull' as const,
      background,
      since: 0,
      done: Promise.resolve(),
    });
    useUpdates.setState({ phase: 'ready' });
    useOperations.setState({ running: { '/a': operation(false) } });
    await useUpdates.getState().install();
    expect(engine.installUpdate).not.toHaveBeenCalled();
    expect(useUpdates.getState().phase).toBe('ready');
    useOperations.setState({ running: { '/a': operation(true) } });
    await useUpdates.getState().install();
    expect(engine.installUpdate).toHaveBeenCalledOnce();
  });
});
