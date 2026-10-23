import { EyeOff, FileCode, Folder, Regex } from 'lucide-react';
import { t } from '../../i18n';
import { git } from '../../lib/actions';
import { extensionOf, ruleForExtension, ruleForFile, ruleForFolder } from '../../lib/gitignore';
import type { FileChange } from '../../lib/types';
import { useUi } from '../../store/ui';
import type { MenuEntry, MenuItem } from '../Menu';

/**
 * Applique une règle proposée par le menu. Si l'élément est déjà suivi, la règle seule ne
 * suffit pas (Git continue de le suivre) : la fenêtre du motif s'ouvre, préremplie, avec
 * l'aperçu et l'option de le retirer de l'index.
 */
function apply(path: string, rule: string, tracked: boolean) {
  if (tracked) useUi.getState().open({ kind: 'gitignore', path, initial: `${rule}\n` });
  else void git.ignore(path, [rule]);
}

/** Entrée « Ajouter au .gitignore » d'un fichier ou d'un dossier, avec son sous-menu. */
export function ignoreMenuEntry(
  path: string,
  target: { file: FileChange } | { dir: string; files: FileChange[] },
): MenuEntry {
  const tracked = (f: FileChange) => f.status !== 'untracked';
  const items: MenuItem[] = [];
  if ('dir' in target) {
    items.push({
      label: t('gitignore.menu.folder', { dir: `${target.dir.replace(/\/+$/, '')}/` }),
      icon: <Folder size={15} />,
      onClick: () => apply(path, ruleForFolder(target.dir), target.files.some(tracked)),
    });
  } else {
    const { file } = target;
    const name = file.path.split('/').pop() ?? file.path;
    const dir = file.path.split('/').slice(0, -1).join('/');
    const ext = extensionOf(name);
    if (ext) {
      items.push({
        label: t('gitignore.menu.extension', { ext }),
        icon: <FileCode size={15} />,
        onClick: () => apply(path, ruleForExtension(ext), tracked(file)),
      });
    }
    items.push({
      label: t('gitignore.menu.file', { name }),
      icon: <EyeOff size={15} />,
      onClick: () => apply(path, ruleForFile(file.path), tracked(file)),
    });
    if (dir) {
      items.push({
        label: t('gitignore.menu.folder', { dir: `${dir}/` }),
        icon: <Folder size={15} />,
        onClick: () => apply(path, ruleForFolder(dir), tracked(file)),
      });
    }
  }
  items.push('-', {
    label: t('gitignore.menu.custom'),
    icon: <Regex size={15} />,
    onClick: () => useUi.getState().open({ kind: 'gitignore', path }),
  });
  return { label: t('gitignore.menu.add'), icon: <EyeOff size={15} />, children: items };
}
