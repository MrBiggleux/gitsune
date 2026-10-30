import { ArrowUpFromLine, GitPullRequestCreate, RefreshCw } from 'lucide-react';
import { t } from '../../i18n';
import { git } from '../../lib/actions';
import { newPullRequestUrl } from '../../lib/links';
import type { RemoteInfo } from '../../lib/types';
import { mainBranchOf } from '../../store/mergeStates';
import { useRepos } from '../../store/repos';
import { useTabStatus } from '../../store/tabStatus';
import { ProviderMark } from '../dialogs/common';
import type { MenuEntry, MenuItem } from '../Menu';
import { hostLabel } from './openOnHost';

/*
 * Entrées « par remote » des menus (barre d'outils, branche, onglet) : pousser vers un
 * remote choisi, récupérer un seul remote, créer une pull request sur l'hébergeur d'un
 * remote. Utiles dès qu'un dépôt a plusieurs remotes (fork et dépôt d'origine, remote tout
 * juste ajouté sans branche suivie…).
 */

/** Remotes du dépôt chargé, sinon ceux suivis pour son onglet. */
const remotesOf = (path: string): RemoteInfo[] =>
  (useRepos.getState().repos[path]?.info ?? useTabStatus.getState().infos[path])?.remotes ?? [];

/** Remote d'une référence distante (`origin/feature`) : le plus long nom qui la préfixe. */
export function remoteOfRef(remotes: RemoteInfo[], ref: string | null | undefined) {
  if (!ref) return undefined;
  return remotes
    .filter((r) => ref.startsWith(`${r.name}/`))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

const mark = (remote: RemoteInfo) =>
  remote.hosted ? <ProviderMark provider={remote.hosted.provider} size={15} title={null} /> : null;

/** Un remote dans un sous-menu : son nom, l'hébergeur en icône, « suivi » s'il l'est. */
const remoteEntry = (remote: RemoteInfo, tracked: string | undefined, onClick: () => void) =>
  ({
    label: remote.name,
    icon: mark(remote),
    shortcut: remote.name === tracked ? t('repo.menus.trackedRemote') : undefined,
    onClick,
  }) satisfies MenuEntry;

/**
 * « Push vers › origin / gitlab… » d'une branche locale (`upstream` : sa branche suivie).
 * Rien avec un seul remote : le push ordinaire y va déjà.
 */
export function pushToItem(path: string, branch: string, upstream: string | null): MenuItem {
  const remotes = remotesOf(path);
  if (remotes.length < 2) return null;
  const tracked = remoteOfRef(remotes, upstream)?.name;
  return {
    label: t('repo.menus.pushTo'),
    icon: <ArrowUpFromLine size={15} />,
    children: remotes.map((remote) =>
      remoteEntry(
        remote,
        tracked,
        () => void git.push(path, false, { remote: remote.name, branch }),
      ),
    ),
  };
}

/** Un « Fetch de <remote> » par remote (menu du bouton Fetch) ; rien avec un seul remote. */
export function fetchRemoteItems(path: string): MenuItem[] {
  const remotes = remotesOf(path);
  if (remotes.length < 2) return [];
  return remotes.map((remote) => ({
    label: t('repo.menus.fetchRemote', { name: remote.name }),
    icon: mark(remote) ?? <RefreshCw size={15} />,
    onClick: () => void git.fetchRemote(path, remote.name),
  }));
}

/** « Fetch d'un remote › origin / gitlab… » (menus sans bouton Fetch dédié). */
export function fetchFromItem(path: string): MenuItem {
  const remotes = remotesOf(path);
  if (remotes.length < 2) return null;
  return {
    label: t('repo.menus.fetchFrom'),
    icon: <RefreshCw size={15} />,
    children: remotes.map((remote) =>
      remoteEntry(remote, undefined, () => void git.fetchRemote(path, remote.name)),
    ),
  };
}

/**
 * « Créer une pull request » d'une branche locale : sur l'hébergeur de chaque remote qui en
 * a une page de création (sous-menu s'il y en a plusieurs). Pas pour la branche principale.
 */
export function createPrItem(path: string, branch: string, upstream: string | null): MenuItem {
  if (mainBranchOf(path)?.name === branch) return null;
  const remotes = remotesOf(path).filter((r) => r.hosted && newPullRequestUrl(r.hosted, branch));
  if (!remotes.length) return null;
  const create = (remote: RemoteInfo) => () =>
    void git.createPullRequest(path, branch, remote.name);
  if (remotes.length === 1) {
    const [remote] = remotes;
    return {
      label: t('repo.menus.createPrOn', { host: hostLabel(remote.hosted!) }),
      icon: <GitPullRequestCreate size={15} />,
      onClick: create(remote),
    };
  }
  const tracked = remoteOfRef(remotes, upstream)?.name;
  return {
    label: t('repo.menus.createPr'),
    icon: <GitPullRequestCreate size={15} />,
    children: remotes.map((remote) => remoteEntry(remote, tracked, create(remote))),
  };
}

/**
 * « Créer une pull request sur GitHub » d'une branche distante (`origin/feature`), déjà
 * publiée sur son remote.
 */
export function createPrFromRemoteItem(path: string, ref: string): MenuItem {
  const remote = remoteOfRef(remotesOf(path), ref);
  if (!remote?.hosted) return null;
  const branch = ref.slice(remote.name.length + 1);
  if (branch === 'HEAD' || !newPullRequestUrl(remote.hosted, branch)) return null;
  if (mainBranchOf(path)?.name === branch) return null;
  return {
    label: t('repo.menus.createPrOn', { host: hostLabel(remote.hosted) }),
    icon: <GitPullRequestCreate size={15} />,
    onClick: () => void git.createPullRequest(path, branch, remote.name, false),
  };
}
