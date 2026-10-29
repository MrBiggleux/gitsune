/**
 * Que relire après un changement signalé par la surveillance d'un dépôt (`RepoChange`) ?
 * Fonctions pures, testées à part (`repoChange.test.ts`) ; le store des dépôts les applique.
 */
import type { RepoChange } from './types';

/** Parties d'un dépôt à relire : l'état de la copie de travail, les références (et HEAD). */
export interface ReloadNeed {
  status: boolean;
  refs: boolean;
}

export const RELOAD_ALL: ReloadNeed = { status: true, refs: true };
export const RELOAD_STATUS: ReloadNeed = { status: true, refs: false };

/**
 * Fichier enregistré ou index modifié : l'état seul ; fetch (branches distantes, tags) : les
 * références seules ; HEAD, branche locale ou opération en cours : tout.
 */
export function needOf(change: RepoChange): ReloadNeed {
  return {
    status: change.worktree || change.index || change.head,
    refs: change.refs || change.head,
  };
}

export const mergeNeeds = (a: ReloadNeed, b: ReloadNeed): ReloadNeed => ({
  status: a.status || b.status,
  refs: a.refs || b.refs,
});

/** Début (ms) du dernier rechargement de chaque partie. */
export interface ReloadStarts {
  status: number;
  refs: number;
}

/**
 * Le changement est-il déjà couvert par un rechargement commencé après son dernier
 * événement ? C'est le cas de celui qui suit une opération de l'application : elle recharge
 * aussitôt, la surveillance signale ses écritures ensuite.
 */
export function isCovered(starts: ReloadStarts | undefined, need: ReloadNeed, at: number) {
  if (!starts) return false;
  return (!need.status || starts.status > at) && (!need.refs || starts.refs > at);
}

/** Écart minimal et maximal entre deux rechargements dus à la surveillance. */
export const WATCH_MIN_GAP = 400;
export const WATCH_MAX_GAP = 10_000;

/**
 * Attente avant un rechargement dû à la surveillance : au moins la durée du précédent
 * (bornée), comptée depuis sa fin. Un dépôt dont l'état prend 2 s n'est pas relu en continu
 * pendant une construction ou un `npm install`.
 */
export function watchDelay(last: { end: number; duration: number } | undefined, now: number) {
  if (!last) return 0;
  const gap = Math.min(Math.max(last.duration, WATCH_MIN_GAP), WATCH_MAX_GAP);
  return Math.max(0, last.end + gap - now);
}
