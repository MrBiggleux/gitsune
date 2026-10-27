import { FileClock, History } from 'lucide-react';
import { t } from '../../i18n';
import { useRepos } from '../../store/repos';
import type { MenuItem } from '../Menu';

/** Ouvre le blame d'un fichier (copie de travail si `rev` est nul). */
export const openBlame = (path: string, file: string, rev: string | null = null) =>
  useRepos.getState().setView(path, { kind: 'blame', file, rev });

/** Ouvre l'historique des commits d'un fichier. */
export const openFileHistory = (path: string, file: string) =>
  useRepos.getState().setView(path, { kind: 'history', file });

/**
 * Entrées « Blame » et « Historique du fichier » des menus d'un fichier (copie de travail,
 * détail d'un commit). Pas de blame pour un fichier supprimé.
 */
export function historyMenuItems(
  path: string,
  file: string,
  rev: string | null,
  deleted: boolean,
): MenuItem[] {
  return [
    !deleted && {
      label: t('repo.history.blame'),
      icon: <FileClock size={15} />,
      onClick: () => openBlame(path, file, rev),
    },
    {
      label: t('repo.history.fileHistory'),
      icon: <History size={15} />,
      onClick: () => openFileHistory(path, file),
    },
  ] as MenuItem[];
}
