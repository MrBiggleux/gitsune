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
  | 'prune'
  /** Un agent de l'assistant travaille dans la copie de travail (voir `hold`). */
  | 'assistant';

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
 * Tenues longues (agent de l'assistant dans la copie de travail) : affichées et bloquantes
 * comme une opération, rétablies après une opération qui les a traversées.
 */
const holds = new Map<string, RunningOperation & { release: () => void }>();
/** Dépôts où une opération demandée par l'agent lui-même (outil MCP confirmé) s'exécute. */
const throughHold = new Map<string, number>();

/**
 * Tient le dépôt occupé (`kind`) jusqu'à l'appel de la fonction rendue : les opérations de
 * l'utilisateur sont refusées avec un message, celles de fond abandonnées. Posée dès que le
 * dépôt est libre si une opération tourne déjà.
 */
export function hold(path: string, kind: OperationKind): () => void {
  holds.get(path)?.release();
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  const entry = {
    kind,
    background: false,
    since: Date.now(),
    done,
    release: () => {
      if (holds.get(path) !== entry) return;
      holds.delete(path);
      if (runningOn(path) === entry) setRunning(path, undefined);
      finish();
    },
  };
  holds.set(path, entry);
  if (!runningOn(path)) setRunning(path, entry);
  return entry.release;
}

/**
 * Exécute `action` en laissant ses opérations traverser la tenue du dépôt : c'est l'agent qui
 * tient le dépôt qui les demande (outil MCP, confirmé par l'utilisateur).
 */
export async function throughAgentHold<T>(path: string, action: () => Promise<T>): Promise<T> {
  throughHold.set(path, (throughHold.get(path) ?? 0) + 1);
  try {
    return await action();
  } finally {
    const left = (throughHold.get(path) ?? 1) - 1;
    if (left > 0) throughHold.set(path, left);
    else throughHold.delete(path);
  }
}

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
  // Tenue de l'agent traversée par une opération qu'il a demandée lui-même.
  if (current && current === holds.get(path) && throughHold.has(path)) current = undefined;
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
    // Tenue encore là (agent toujours au travail) : de nouveau affichée et bloquante.
    if (runningOn(path) === entry) setRunning(path, holds.get(path));
    finish();
  }
}
