import { create } from 'zustand';
import { t } from '../i18n';
import { notify } from './toasts';

/**
 * Opérations en cours par dépôt : une seule à la fois. Un deuxième pull lancé pendant le
 * premier, un stash pendant un checkout… mélangeaient leurs écritures (fichiers à moitié
 * extraits vus dans les changements en cours, conflits inattendus). Une opération demandée
 * pendant une autre est refusée avec un message ; une tâche de fond (fetch automatique)
 * est attendue, puis l'opération passe. La barre d'outils montre ce qui tourne.
 */
export type OperationKind =
  | 'fetch'
  | 'pull'
  | 'push'
  | 'stash'
  | 'checkout'
  | 'commit'
  | 'merge'
  | 'reset'
  | 'discard'
  | 'prune';

export interface RunningOperation {
  kind: OperationKind;
  /** Tâche de fond (fetch automatique) : attendue, jamais bloquante. */
  background: boolean;
  since: number;
  done: Promise<void>;
}

interface OperationsState {
  running: Record<string, RunningOperation | undefined>;
}

export const useOperations = create<OperationsState>()(() => ({ running: {} }));

export const runningOn = (path: string) => useOperations.getState().running[path];

/** Une opération (de l'utilisateur ou de fond) tourne sur ce dépôt. */
export const isBusy = (path: string) => !!runningOn(path);

const setRunning = (path: string, entry: RunningOperation | undefined) =>
  useOperations.setState((s) => ({ running: { ...s.running, [path]: entry } }));

/**
 * Lance `action` seule sur le dépôt `path` : refusée (`undefined`, message) si une autre
 * opération de l'utilisateur tourne ; après la tâche de fond en cours s'il y en a une.
 * `background` : tâche de fond, abandonnée sans message si le dépôt est occupé.
 */
export async function exclusive<T>(
  path: string,
  kind: OperationKind,
  action: () => Promise<T>,
  background = false,
): Promise<T | undefined> {
  let current = runningOn(path);
  while (current?.background && !background) {
    await current.done;
    current = runningOn(path);
  }
  if (current) {
    if (!background)
      notify.info(
        t('operations.busy', { operation: t(`operations.kinds.${current.kind}`) }),
        t('operations.busyHint'),
        { path },
      );
    return undefined;
  }
  // Enregistrée sans attendre : deux demandes du même instant ne passent pas toutes deux.
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  const entry: RunningOperation = { kind, background, since: Date.now(), done };
  setRunning(path, entry);
  try {
    return await action();
  } finally {
    if (runningOn(path) === entry) setRunning(path, undefined);
    finish();
  }
}
