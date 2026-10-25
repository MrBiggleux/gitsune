import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import type { HookFolder, HooksInfo } from '../lib/types';
import { attempt, notify } from './toasts';
import { confirm } from './ui';

interface HooksState {
  /** Hooks par dépôt (chemin → état lu dans le moteur). */
  infos: Record<string, HooksInfo>;
  /** Dépôts pour lesquels la suggestion d'activer les hooks ne doit plus s'afficher. */
  neverAsk: Record<string, true>;
  /** Suggestion écartée pour cette session (« Plus tard »). */
  later: Record<string, true>;
  load: (path: string) => Promise<HooksInfo | undefined>;
  dismiss: (path: string, forever: boolean) => void;
}

export const useHooks = create<HooksState>()(
  persist(
    (set) => ({
      infos: {},
      neverAsk: {},
      later: {},
      async load(path) {
        const info = await backend.hooksInfo(path).catch(() => undefined);
        if (info) set((s) => ({ infos: { ...s.infos, [path]: info } }));
        return info;
      },
      dismiss: (path, forever) =>
        set((s) =>
          forever
            ? { neverAsk: { ...s.neverAsk, [path]: true } }
            : { later: { ...s.later, [path]: true } },
        ),
    }),
    {
      name: 'gitsune.hooks',
      version: 1,
      partialize: ({ neverAsk }) => ({ neverAsk }),
    },
  ),
);

/** Dossier fourni par le dépôt qui n'est ni lié ni copié : à suggérer. */
export function suggestedFolder(info: HooksInfo | undefined): HookFolder | null {
  if (!info || info.hooksPath || !info.candidates.length) return null;
  const installed = new Set(info.installed.map((h) => h.name));
  const folder = info.candidates[0];
  return folder.hooks.some((h) => installed.has(h)) ? null : folder;
}

const reload = (path: string) => useHooks.getState().load(path);

/** Après un clone (option cochée) : lie le premier dossier de hooks fourni par le dépôt. */
export async function linkProvidedHooks(path: string) {
  const folder = (await reload(path))?.candidates[0];
  if (folder) await hooksActions.link(path, folder.path);
}

/** Opérations sur les hooks : notification, puis relecture de l'état. */
export const hooksActions = {
  async link(path: string, folder: string) {
    const ok = await attempt(t('hooks.failed'), () =>
      backend.linkHooks(path, folder).then(() => true),
    );
    await reload(path);
    if (ok) notify.success(t('hooks.linked'), folder);
    return !!ok;
  },

  /** Copie dans .git/hooks ; des hooks différents déjà présents demandent confirmation. */
  async copy(path: string, folder: string) {
    const done = (hooks: string[]) =>
      notify.success(t('hooks.copied', { count: hooks.length }), hooks.join(', '));
    try {
      done(await backend.copyHooks(path, folder, false));
    } catch (error) {
      if (!isEngineError(error) || error.code !== 'hookExists') {
        notify.error(t('hooks.failed'), error);
        return;
      }
      confirm({
        title: t('hooks.overwriteTitle'),
        message: t('hooks.overwriteMessage', { names: error.subject ?? '' }),
        confirm: t('hooks.overwrite'),
        danger: true,
        onConfirm: async () => {
          const hooks = await attempt(t('hooks.failed'), () =>
            backend.copyHooks(path, folder, true),
          );
          if (hooks) done(hooks);
          await reload(path);
        },
      });
    }
    await reload(path);
  },

  unset(path: string) {
    confirm({
      title: t('hooks.unsetTitle'),
      message: t('hooks.unsetMessage'),
      confirm: t('hooks.unset'),
      danger: true,
      onConfirm: async () => {
        const ok = await attempt(t('hooks.failed'), () =>
          backend.unsetHooksPath(path).then(() => true),
        );
        if (ok) notify.info(t('hooks.unlinked'));
        await reload(path);
      },
    });
  },

  async setUseGlobal(path: string, enabled: boolean) {
    await attempt(t('hooks.failed'), () => backend.setUseGlobalHooks(path, enabled));
    await reload(path);
  },

  async setEnabled(path: string, name: string, enabled: boolean) {
    await attempt(t('hooks.failed'), () => backend.setHookEnabled(path, name, enabled));
    await reload(path);
  },

  remove(path: string, name: string) {
    confirm({
      title: t('hooks.removeTitle', { name }),
      message: t('hooks.removeMessage'),
      confirm: t('common.delete'),
      danger: true,
      onConfirm: async () => {
        const ok = await attempt(t('hooks.failed'), () =>
          backend.removeHook(path, name).then(() => true),
        );
        if (ok) notify.info(t('hooks.removed'), name);
        await reload(path);
      },
    });
  },
};
