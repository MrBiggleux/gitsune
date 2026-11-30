import { FileClock, FolderTree, History } from 'lucide-react';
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
 * Entrées « Blame », « Historique du fichier » et « Afficher dans l'explorateur » des menus
 * d'un fichier (copie de travail, détail d'un commit). Ni blame ni explorateur pour un
 * fichier supprimé ; l'explorateur montre le fichier tel qu'il est dans `rev` (HEAD pour la
 * copie de travail).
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
    !deleted && {
      label: t('explorer.showFile'),
      icon: <FolderTree size={15} />,
      onClick: () => useRepos.getState().setView(path, { kind: 'explorer', rev, file }),
    },
  ] as MenuItem[];
}
