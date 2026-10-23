/**
 * Journal de l'application vu de l'interface : les entrées partent vers les fichiers du
 * moteur (`log_frontend`, nettoyées et limitées en débit côté Rust) ; en mode démo, vers la
 * console. Les erreurs non rattrapées y sont aussi notées.
 */
import { describeError } from '../i18n/errors';
import { t } from '../i18n';
import { useNotifications } from '../store/notifications';
import { backend } from './backend';
import type { LogLevel } from './types';

function write(level: LogLevel, message: string) {
  void backend.logFrontend(level, message).catch(() => undefined);
}

export const appLog = {
  error: (message: string) => write('error', message),
  warn: (message: string) => write('warn', message),
  info: (message: string) => write('info', message),
};

/** Texte d'une erreur pour le journal (code du moteur et détail, ou message). */
export const errorForLog = (error: unknown) => describeError(error, t);

/** Ouvre le dossier des fichiers du journal (rien en mode démo). */
export async function openLogsFolder() {
  const dir = await backend.logDir().catch(() => null);
  if (dir) await backend.openPath(dir).catch(() => undefined);
}

let installed = false;

/** Erreurs non rattrapées (exceptions, promesses rejetées) : journal et notifications. */
export function installErrorLogging() {
  if (installed) return;
  installed = true;
  const record = (detail: string) => {
    appLog.error(`erreur non rattrapée : ${detail}`);
    useNotifications
      .getState()
      .add({ kind: 'error', title: t('notifications.unexpected'), detail });
  };
  window.addEventListener('error', (e) => {
    const where = e.filename ? ` (${e.filename}:${e.lineno}:${e.colno})` : '';
    record(`${e.message}${where}`);
  });
  window.addEventListener('unhandledrejection', (e) => record(errorForLog(e.reason)));
}
