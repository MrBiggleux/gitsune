import { create } from 'zustand';
import { t } from '../i18n';
import { describeError } from '../i18n/errors';
import { backend } from '../lib/backend';
import { formatBytes } from '../lib/format';

export type ToastKind = 'info' | 'success' | 'error' | 'progress';

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  detail?: string;
  /** Progression 0–1 (opérations réseau), `null` : indéterminée. */
  progress?: number | null;
}

interface ToastsState {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id'>, ms?: number) => string;
  update: (id: string, patch: Partial<Toast>, ms?: number) => void;
  dismiss: (id: string) => void;
}

let counter = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useToasts = create<ToastsState>()((set, get) => ({
  toasts: [],
  push(toast, ms) {
    const id = `t${++counter}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }));
    if (ms)
      timers.set(
        id,
        setTimeout(() => get().dismiss(id), ms),
      );
    return id;
  },
  update(id, patch, ms) {
    set((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
    clearTimeout(timers.get(id));
    if (ms)
      timers.set(
        id,
        setTimeout(() => get().dismiss(id), ms),
      );
  },
  dismiss(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

/** Message d'une erreur du moteur (erreur structurée côté Tauri, `Error` côté démo), traduit. */
export const errorText = (error: unknown) => describeError(error, t);

export const notify = {
  info: (title: string, detail?: string) =>
    useToasts.getState().push({ kind: 'info', title, detail }, 3500),
  success: (title: string, detail?: string) =>
    useToasts.getState().push({ kind: 'success', title, detail }, 3000),
  error: (title: string, error?: unknown) =>
    useToasts
      .getState()
      .push(
        { kind: 'error', title, detail: error === undefined ? undefined : errorText(error) },
        8000,
      ),
};

/**
 * Lance une action et signale son échec. Renvoie le résultat, ou `undefined` en cas
 * d'erreur (déjà affichée).
 */
export async function attempt<T>(title: string, action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    notify.error(title, error);
    return undefined;
  }
}

const progressToasts = new Map<string, string>();
backend.onProgress((event) => {
  const toastId = progressToasts.get(event.opId);
  if (!toastId) return;
  const ratio = event.total > 0 ? Math.min(1, event.current / event.total) : null;
  const size = event.bytes > 0 ? ` · ${formatBytes(event.bytes)}` : '';
  useToasts
    .getState()
    .update(toastId, { progress: ratio, detail: `${t(`common.progress.${event.phase}`)}${size}` });
});

/**
 * Opération réseau avec une notification de progression, remplacée à la fin par le
 * succès (`done`) ou l'erreur.
 */
export async function withProgress<T>(
  title: string,
  done: string | ((result: T) => string),
  action: (opId: string) => Promise<T>,
): Promise<T | undefined> {
  const opId = `op${Date.now().toString(36)}${++counter}`;
  const store = useToasts.getState();
  const toastId = store.push({ kind: 'progress', title, progress: null });
  progressToasts.set(opId, toastId);
  try {
    const result = await action(opId);
    store.update(
      toastId,
      {
        kind: 'success',
        title: typeof done === 'function' ? done(result) : done,
        detail: undefined,
        progress: undefined,
      },
      2500,
    );
    return result;
  } catch (error) {
    store.update(
      toastId,
      {
        kind: 'error',
        title: t('common.progress.failed', { title }),
        detail: errorText(error),
        progress: undefined,
      },
      9000,
    );
    return undefined;
  } finally {
    progressToasts.delete(opId);
  }
}
