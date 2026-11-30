/**
 * Rebase interactif, côté interface : lignes de l'éditeur (du plus récent au plus ancien,
 * comme le graphe), groupes squash / fixup, messages proposés et étapes envoyées au moteur
 * (du plus ancien au plus récent, comme `git rebase -i`). Logique pure, testée seule
 * (`interactiveRebase.test.ts`) ; l'éditeur est `components/dialogs/InteractiveRebaseDialog`.
 */
import type { TodoAction, TodoCommit, TodoStep } from './types';

/** Ligne de l'éditeur : un commit, ce qu'on en fait, son message modifié éventuel. */
export interface TodoRow {
  commit: TodoCommit;
  action: TodoAction;
  /** Message saisi (commit renommé, ou message d'un groupe squash). */
  message?: string;
}

/** Lignes de départ : tout gardé, du plus récent au plus ancien. */
export const initialRows = (commits: TodoCommit[]): TodoRow[] =>
  [...commits].reverse().map((commit) => ({ commit, action: 'pick' }));

const kept = (action: TodoAction) => action === 'pick' || action === 'reword';
const melted = (action: TodoAction) => action === 'squash' || action === 'fixup';

/**
 * Commits fondus dans la ligne `index` (gardée) : les squash et fixup plus récents qui la
 * suivent, jusqu'au prochain commit gardé (les commits supprimés ne comptent pas).
 */
export function membersOf(rows: TodoRow[], index: number): TodoRow[] {
  const members: TodoRow[] = [];
  for (let i = index - 1; i >= 0; i--) {
    const row = rows[i];
    if (kept(row.action)) break;
    if (melted(row.action)) members.push(row);
  }
  return members;
}

/** Lignes squash / fixup sans commit gardé plus ancien où se fondre. */
export function orphans(rows: TodoRow[]): Set<string> {
  const out = new Set<string>();
  let keptBelow = false;
  for (let i = rows.length - 1; i >= 0; i--) {
    const { action, commit } = rows[i];
    if (kept(action)) keptBelow = true;
    else if (melted(action) && !keptBelow) out.add(commit.commit.id);
  }
  return out;
}

/** La ligne gardée a un message à saisir : renommée, ou des commits y sont fondus en squash. */
export function hasMessage(rows: TodoRow[], index: number): boolean {
  const row = rows[index];
  if (!kept(row.action)) return false;
  return row.action === 'reword' || membersOf(rows, index).some((m) => m.action === 'squash');
}

/**
 * Message proposé pour la ligne gardée `index` : celui saisi, sinon le sien, suivi de ceux
 * des commits fondus en squash (les fixup gardent seulement le sien), comme Git.
 */
export function messageFor(rows: TodoRow[], index: number): string {
  const row = rows[index];
  if (row.message !== undefined) return row.message;
  const parts = [row.commit.message.trim()];
  for (const member of membersOf(rows, index).reverse())
    if (member.action === 'squash') parts.push(member.commit.message.trim());
  return parts.join('\n\n');
}

/** Étapes pour le moteur, du plus ancien au plus récent, avec les messages à appliquer. */
export function stepsOf(rows: TodoRow[]): TodoStep[] {
  const steps: TodoStep[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    steps.push({
      id: row.commit.commit.id,
      action: row.action,
      message: hasMessage(rows, i) ? messageFor(rows, i) : null,
    });
  }
  return steps;
}

/** Rien à faire : même ordre, tout gardé, aucun message changé. */
export function isUnchanged(rows: TodoRow[], commits: TodoCommit[]): boolean {
  const original = [...commits].reverse();
  return rows.every(
    (row, i) =>
      row.commit.commit.id === original[i]?.commit.id &&
      (row.action === 'pick' ||
        (row.action === 'reword' &&
          (row.message ?? row.commit.message).trim() === row.commit.message.trim())),
  );
}

/** Déplace la ligne `index` de `delta` places (bornée à la liste). */
export function moveRow(rows: TodoRow[], index: number, delta: number): TodoRow[] {
  const target = Math.min(rows.length - 1, Math.max(0, index + delta));
  if (target === index) return rows;
  const next = [...rows];
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row);
  return next;
}

/** Raccourcis des actions sur la ligne active, comme dans `git rebase -i`. */
export const ACTION_KEYS: Record<string, TodoAction> = {
  p: 'pick',
  r: 'reword',
  s: 'squash',
  f: 'fixup',
  d: 'drop',
};

/**
 * `target` est-il dans l'historique de `head` en suivant les premiers parents, à moins de
 * `max` commits (ceux déjà chargés par le graphe) ? Décide si le menu d'un commit propose le
 * rebase interactif ; le moteur vérifie de nouveau.
 */
export function inFirstParentChain(
  commits: readonly { id: string; parents: string[] }[],
  head: string | null,
  target: string,
  max = 300,
): boolean {
  const byId = new Map(commits.map((c) => [c.id, c]));
  let id: string | undefined = head ?? undefined;
  for (let i = 0; id && i < max; i++) {
    const commit = byId.get(id);
    if (!commit || commit.parents.length > 1) return false;
    if (id === target) return true;
    id = commit.parents[0];
  }
  return false;
}
