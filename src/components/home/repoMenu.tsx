import { AppWindow, Copy, ExternalLink, RotateCcw, Star, StarOff, Trash2, X } from 'lucide-react';
import { t } from '../../i18n';
import { openRepo } from '../../lib/open';
import type { HostedRepo } from '../../lib/types';
import { repoName, useRecent } from '../../store/recent';
import { useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import type { MenuItem } from '../Menu';
import { labelSubmenu } from '../RepoLabels';
import { gitMenuItems, openRepoInfo, placeMenuItems, tabGroupMenuItems } from '../repoMenu';

/**
 * Menu d'un dépôt de l'accueil (dépôts récents, espaces de travail), calqué sur celui des
 * onglets : les actions Git et le groupe ne viennent qu'avec un onglet ouvert (le dépôt
 * n'est pas chargé sinon) ; épingler et retirer de la liste sont propres à l'accueil.
 */
export function homeRepoMenu({
  path,
  name,
  branch,
  hosted,
  missing,
  pinned,
  inRecents,
}: {
  path: string;
  name: string;
  branch?: string | null;
  /** Hébergeur connu de l'accueil (dépôt non ouvert : pas de liste des remotes). */
  hosted?: HostedRepo | null;
  /** Dossier disparu ou illisible : seules la liste et les étiquettes restent utiles. */
  missing: boolean;
  pinned: boolean;
  /** Dépôt de la liste des récents (« Retirer de la liste »). */
  inRecents: boolean;
}): MenuItem[] {
  const tabs = useTabs.getState();
  const tab = tabs.tabs.find((x) => x.path === path);
  const alias = tabs.aliases[path];
  const head = branch ?? openRepoInfo(path)?.head.branch;
  const togglePin = () => {
    const recent = useRecent.getState();
    if (!inRecents) recent.touch(path, name || repoName(path));
    recent.togglePin(path);
  };
  return [
    `#${alias ?? name}${head ? ` · ${head}` : ''}`,
    !missing && {
      label: t(tab ? 'home.menu.showTab' : 'home.recent.open'),
      icon: tab ? <AppWindow size={15} /> : <ExternalLink size={15} />,
      onClick: () => (tab ? tabs.activate(tab.id) : void openRepo(path)),
    },
    ...(tab ? gitMenuItems(path) : []),
    '-',
    ...(missing ? [] : placeMenuItems(path, hosted)),
    {
      label: t('workspaces.copyPath'),
      icon: <Copy size={15} />,
      onClick: () => {
        void navigator.clipboard.writeText(path);
        notify.flash(t('workspaces.copied'));
      },
    },
    '-',
    {
      label: t(pinned ? 'home.recent.unpin' : 'home.recent.pin'),
      icon: pinned ? <StarOff size={15} /> : <Star size={15} />,
      onClick: togglePin,
    },
    !!alias && {
      label: t('app.tabs.resetName', { name: repoName(path) }),
      icon: <RotateCcw size={15} />,
      onClick: () => tabs.setAlias(path, null),
    },
    ...(tab ? tabGroupMenuItems(tab) : []),
    labelSubmenu(path),
    '-',
    !!tab && {
      label: t('home.menu.closeTab'),
      icon: <X size={15} />,
      onClick: () => tabs.close(tab.id),
    },
    inRecents && {
      label: t('home.recent.removeFromList'),
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () => useRecent.getState().remove(path),
    },
  ];
}
