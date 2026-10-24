import { create } from 'zustand';
import { t } from '../i18n';
import { describeError, isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import { formatBytes } from '../lib/format';
import type { NotificationKind } from '../lib/notifications';
import { useNotifications } from './notifications';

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

/** Dépôt concerné par une notification : un clic dans l'historique active son onglet. */
export interface NotifyContext {
  path?: string;
}

/** Entrée de l'historique (centre de notifications) ; les erreurs vont aussi au journal. */
function record(
  kind: NotificationKind,
  title: string,
  detail: string | undefined,
  error: unknown,
  context?: NotifyContext,
) {
  const code = isEngineError(error) ? error.code : undefined;
  useNotifications.getState().add({ kind, title, detail, code, repo: context?.path });
  if (kind === 'error') {
    const where = context?.path ? ` [${context.path}]` : '';
    void backend
      .logFrontend('error', `${title}${where}${detail ? ` : ${detail}` : ''}`)
      .catch(() => undefined);
  }
}

export const notify = {
  /** Retour immédiat sans intérêt pour l'historique (« Copié »…) : notification seule. */
  flash: (title: string) => useToasts.getState().push({ kind: 'info', title }, 2500),
  info: (title: string, detail?: string, context?: NotifyContext) => {
    record('info', title, detail, undefined, context);
    return useToasts.getState().push({ kind: 'info', title, detail }, 3500);
  },
  success: (title: string, detail?: string, context?: NotifyContext) => {
    record('success', title, detail, undefined, context);
    return useToasts.getState().push({ kind: 'success', title, detail }, 3000);
  },
  error: (title: string, error?: unknown, context?: NotifyContext) => {
    const detail = error === undefined ? undefined : errorText(error);
    record('error', title, detail, error, context);
    return useToasts.getState().push({ kind: 'error', title, detail }, 8000);
  },
};

/**
 * Lance une action et signale son échec. Renvoie le résultat, ou `undefined` en cas
 * d'erreur (déjà affichée).
 */
export async function attempt<T>(
  title: string,
  action: () => Promise<T>,
  context?: NotifyContext,
): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    notify.error(title, error, context);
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

/** Étape d'une opération en cours (`withProgress`) : texte et avancement (0 à 1). */
export function progressStep(opId: string, detail: string, progress: number | null) {
  const toastId = progressToasts.get(opId);
  if (toastId) useToasts.getState().update(toastId, { detail, progress });
}

/** Options d'une opération avec progression. */
export interface ProgressOptions extends NotifyContext {
  /** Message d'échec à la place de `errorText` (étape en cause : récupération, fusion…). */
  describe?: (error: unknown) => string;
  /** Titre de l'échec (« Échec du pull ») à la place de « {titre} : échec ». */
  failedTitle?: string;
}

/**
 * Opération réseau avec une notification de progression, remplacée à la fin par le
 * succès (`done`) ou l'erreur. Le résultat est aussi noté dans l'historique.
 */
export async function withProgress<T>(
  title: string,
  done: string | ((result: T) => string),
  action: (opId: string) => Promise<T>,
  options?: ProgressOptions,
): Promise<T | undefined> {
  const opId = `op${Date.now().toString(36)}${++counter}`;
  const store = useToasts.getState();
  const toastId = store.push({ kind: 'progress', title, progress: null });
  progressToasts.set(opId, toastId);
  try {
    const result = await action(opId);
    const message = typeof done === 'function' ? done(result) : done;
    record('success', message, undefined, undefined, options);
    store.update(
      toastId,
      { kind: 'success', title: message, detail: undefined, progress: undefined },
      2500,
    );
    return result;
  } catch (error) {
    const failed = options?.failedTitle ?? t('common.progress.failed', { title });
    const detail = options?.describe?.(error) ?? errorText(error);
    record('error', failed, detail, error, options);
    store.update(toastId, { kind: 'error', title: failed, detail, progress: undefined }, 9000);
    return undefined;
  } finally {
    progressToasts.delete(opId);
  }
}
