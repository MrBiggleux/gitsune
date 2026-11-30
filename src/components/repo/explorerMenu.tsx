import { FolderTree } from 'lucide-react';
import { t } from '../../i18n';
import { useRepos } from '../../store/repos';
import type { MenuEntry } from '../Menu';

/**
 * Ouvre l'explorateur du dépôt sur la révision `rev` (branche, tag, commit ; `null` : HEAD),
 * le fichier `file` affiché s'il est donné.
 */
export const openExplorer = (path: string, rev: string | null = null, file: string | null = null) =>
  useRepos.getState().setView(path, { kind: 'explorer', rev, file });

/** Entrée « Explorer les fichiers » d'un menu (commit, branche, tag, fichier). */
export const explorerItem = (
  path: string,
  rev: string | null,
  file: string | null = null,
): MenuEntry => ({
  label: t(file ? 'explorer.showFile' : 'explorer.menu'),
  icon: <FolderTree size={15} />,
  onClick: () => openExplorer(path, rev, file),
});
