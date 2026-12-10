import type { Translate } from '../../i18n';
import { openLink } from '../../lib/openLink';
import type { HostedRepo, RepoInfo } from '../../lib/types';
import { providerName } from '../../store/accounts';
import { ProviderMark } from '../dialogs/common';
import type { MenuItem } from '../Menu';
import { mainRemote } from '../../lib/mainRemote';

/** Remote reconnu chez un hébergeur (GitHub, Azure DevOps…), avec sa page web. */
export interface HostedRemote {
  name: string;
  hosted: HostedRepo;
}

/**
 * Remotes hébergés d'un dépôt, le remote principal en tête (voir `mainRemote` : celui choisi,
 * sinon `origin`) ; une même page n'apparaît qu'une fois.
 */
export function hostedRemotes(info: RepoInfo | null | undefined): HostedRemote[] {
  const seen = new Set<string>();
  const remotes = info?.remotes ?? [];
  const main = mainRemote(remotes)?.name;
  return remotes
    .flatMap((r) => (r.hosted ? [{ name: r.name, hosted: r.hosted }] : []))
    .sort((a, b) => Number(b.name === main) - Number(a.name === main))
    .filter((r) => !seen.has(r.hosted.webUrl) && !!seen.add(r.hosted.webUrl));
}

/** Nom affiché de l'hébergeur : « GitHub », ou l'hôte pour un serveur Git quelconque. */
export const hostLabel = (hosted: HostedRepo) =>
  hosted.provider === 'generic' ? hosted.host : providerName(hosted.provider);

/** Texte de la commande : « Ouvrir sur GitHub », avec le remote s'il y en a plusieurs. */
export function openOnHostLabel(remote: HostedRemote, several: boolean, t: Translate) {
  const host = hostLabel(remote.hosted);
  return several
    ? t('repo.toolbar.openOnHostRemote', { host, remote: remote.name })
    : t('repo.toolbar.openOnHost', { host });
}

export const openOnHost = (remote: HostedRemote) => void openLink(remote.hosted.webUrl);

/** Entrées de menu « Ouvrir sur GitHub… » d'un dépôt (aucune s'il n'a pas de remote hébergé). */
export function openOnHostItems(info: RepoInfo | null | undefined, t: Translate): MenuItem[] {
  const remotes = hostedRemotes(info);
  return remotes.map((remote) => ({
    label: openOnHostLabel(remote, remotes.length > 1, t),
    icon: <ProviderMark provider={remote.hosted.provider} size={15} title={null} />,
    onClick: () => openOnHost(remote),
  }));
}
