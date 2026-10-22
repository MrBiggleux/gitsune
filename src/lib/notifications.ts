/**
 * Centre de notifications : historique des erreurs et des évènements de Gitsune (comme
 * dans Loggy). Fonctions pures, testées à part (`notifications.test.ts`) ; le store est
 * dans `src/store/notifications.ts`.
 */

export type NotificationKind = 'error' | 'warning' | 'info' | 'success';

export interface AppNotification {
  id: string;
  /** Dernière occurrence (ms). */
  at: number;
  kind: NotificationKind;
  /** Message affiché (déjà traduit). */
  title: string;
  /** Précision : message d'erreur du moteur, sortie d'un hook… */
  detail?: string;
  /** Code d'erreur du moteur (`network`, `hookFailed`…). */
  code?: string;
  /** Dépôt concerné (chemin) : un clic sur la notification active son onglet. */
  repo?: string;
  /** Occurrences successives du même message, réunies. */
  count: number;
  read: boolean;
}

export type NewNotification = Omit<AppNotification, 'id' | 'at' | 'count' | 'read'>;

/** Notifications gardées au plus (les plus anciennes sont oubliées). */
export const MAX_NOTIFICATIONS = 300;

/** Identité d'un message, pour réunir les répétitions. */
const key = (n: NewNotification) =>
  JSON.stringify([n.kind, n.title, n.detail ?? null, n.code ?? null, n.repo ?? null]);

/**
 * Ajoute une notification en tête de l'historique. Le même message que la plus récente
 * (erreur répétée à chaque relecture) incrémente son compteur au lieu de s'empiler.
 */
export function appendNotification(
  list: AppNotification[],
  entry: NewNotification,
  id: string,
  at: number,
  max = MAX_NOTIFICATIONS,
): AppNotification[] {
  const last = list[0];
  if (last && key(last) === key(entry)) {
    return [{ ...last, at, count: last.count + 1, read: false }, ...list.slice(1)];
  }
  return [{ ...entry, id, at, count: 1, read: false }, ...list].slice(0, max);
}

/** Texte complet d'une notification (copie, journal). */
export const notificationText = (n: Pick<AppNotification, 'title' | 'detail'>) =>
  n.detail ? `${n.title}\n${n.detail}` : n.title;
