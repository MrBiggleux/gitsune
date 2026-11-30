import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileText,
  FolderTree,
  FolderOpen,
  Group,
  RefreshCw,
  SquareTerminal,
  Ungroup,
} from 'lucide-react';
import { t } from '../i18n';
import { git } from '../lib/actions';
import { openLink } from '../lib/openLink';
import { openInSystem, openRepoView, openTerminal } from '../lib/open';
import { profileLabel } from '../lib/run';
import { useRun } from '../store/run';
import { profileIcon } from './repo/runMenus';
import type { HostedRepo, RepoInfo } from '../lib/types';
import { useRepoSettings } from '../store/repoSettings';
import { useRepos } from '../store/repos';
import { openGroupEditor } from '../store/groupEditor';
import type { TabGroupColor } from '../store/tabGroups';
import { useTabs, type RepoTab } from '../store/tabs';
import { useTabStatus } from '../store/tabStatus';
import { ProviderMark } from './dialogs/common';
import type { MenuItem } from './Menu';
import { hostLabel, openOnHostItems } from './repo/openOnHost';
import { fetchFromItem, pushToItem } from './repo/remoteMenus';

/**
 * Entrées communes aux menus d'un dépôt (onglet, dépôts récents, espaces de travail) :
 * actions Git d'un dépôt ouvert, et l'ouvrir ailleurs (hébergeur, dossier, terminal).
 */

const colorName = (color: TabGroupColor) => t(`app.groups.colors.${color}`);

/** Infos d'un dépôt ouvert : celles du dépôt chargé, sinon celles suivies en arrière-plan. */
export const openRepoInfo = (path: string): RepoInfo | undefined =>
  useRepos.getState().repos[path]?.info ?? useTabStatus.getState().infos[path];

/**
 * Action Git lancée depuis un menu : paramètres du dépôt lus d'abord (stratégie de pull,
 * branches protégées), même pour un onglet jamais affiché.
 */
const withSettings = (path: string, action: () => Promise<void>) =>
  void useRepoSettings
    .getState()
    .load(path)
    .catch(() => null)
    .then(action);

/** Fetch, pull et push d'un dépôt ouvert dans un onglet (avance et retard en raccourci). */
export function gitMenuItems(path: string): MenuItem[] {
  const info = openRepoInfo(path);
  const head = info?.head;
  const hasRemote = !!info?.remotes.length;
  return [
    {
      label: t('repo.toolbar.fetch'),
      icon: <RefreshCw size={15} />,
      disabled: !hasRemote,
      onClick: () => void git.fetch(path),
    },
    {
      label: t('repo.toolbar.pull'),
      icon: <ArrowDownToLine size={15} />,
      shortcut: head?.behind ? `↓${head.behind}` : undefined,
      disabled: !head?.upstream,
      onClick: () => withSettings(path, () => git.pull(path)),
    },
    {
      label: t('repo.toolbar.push'),
      icon: <ArrowUpFromLine size={15} />,
      shortcut: head?.ahead ? `↑${head.ahead}` : undefined,
      disabled: !hasRemote || !head?.branch,
      onClick: () => withSettings(path, () => git.push(path).then(() => undefined)),
    },
    fetchFromItem(path),
    head?.branch && pushToItem(path, head.branch, head.upstream),
  ];
}

/**
 * Ouvrir ailleurs : page de l'hébergeur (tous les remotes d'un dépôt ouvert, sinon celui
 * connu de l'accueil), dossier et terminal.
 */
export function placeMenuItems(path: string, hosted?: HostedRepo | null): MenuItem[] {
  const info = openRepoInfo(path);
  const profiles = useRun.getState().profiles;
  const hostItems: MenuItem[] = info
    ? openOnHostItems(info, t)
    : hosted
      ? [
          {
            label: t('repo.toolbar.openOnHost', { host: hostLabel(hosted) }),
            icon: <ProviderMark provider={hosted.provider} size={15} title={null} />,
            onClick: () => void openLink(hosted.webUrl),
          },
        ]
      : [];
  return [
    ...hostItems,
    {
      label: t('repo.toolbar.openFolder'),
      icon: <FolderOpen size={15} />,
      onClick: () => void openInSystem(path),
    },
    {
      label: t('readme.palette'),
      icon: <FileText size={15} />,
      onClick: () => void openRepoView(path, { kind: 'readme', file: null }),
    },
    {
      label: t('explorer.palette'),
      icon: <FolderTree size={15} />,
      onClick: () => void openRepoView(path, { kind: 'explorer', rev: null, file: null }),
    },
    {
      label: t('repo.toolbar.terminal'),
      icon: <SquareTerminal size={15} />,
      onClick: () => void openTerminal(path),
    },
    // Terminaux installés, s'ils sont déjà connus (lus par la barre d'outils d'un dépôt).
    !!profiles?.length && {
      label: t('run.otherTerminals'),
      icon: <SquareTerminal size={15} />,
      children: [
        { label: t('run.defaultTerminal'), onClick: () => void openTerminal(path, false, '') },
        ...profiles.map((p) => ({
          label: profileLabel(p),
          icon: profileIcon(p),
          onClick: () => void openTerminal(path, false, p.id),
        })),
      ],
    },
  ];
}

/**
 * Groupe d'un onglet : « Nouveau groupe » à plat quand c'est le seul choix, sinon un
 * sous-menu (nouveau groupe, ajout à un autre groupe, retrait du groupe).
 */
export function tabGroupMenuItems(tab: RepoTab): MenuItem[] {
  const s = useTabs.getState();
  const others = s.groups.filter((g) => g.id !== tab.groupId);
  const items: MenuItem[] = [
    !tab.groupId && {
      label: t('app.tabs.newGroup'),
      icon: <Group size={15} />,
      onClick: () => openGroupEditor(s.createGroup([tab.id])),
    },
    ...others.map((g) => ({
      label: t('app.tabs.addToGroup', { name: g.name || colorName(g.color) }),
      icon: <span className="menu-dot" style={{ background: `var(--tg-${g.color})` }} />,
      onClick: () => {
        const last = s.tabs.findLast((x) => x.groupId === g.id);
        const after = last ? s.tabs[s.tabs.indexOf(last) + 1] : undefined;
        s.move(tab.id, after?.id ?? null, g.id);
      },
    })),
    !!tab.groupId && {
      label: t('app.tabs.removeFromGroup'),
      icon: <Ungroup size={15} />,
      onClick: () => s.move(tab.id, null, null),
    },
  ].filter(Boolean);
  return items.length > 1
    ? [{ label: t('app.tabs.group'), icon: <Group size={15} />, children: items }]
    : items;
}
