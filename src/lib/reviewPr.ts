/**
 * Relire dans Gitsune une pull request trouvée hors d'un dépôt ouvert (panneau des PR de
 * l'organisation, « Mon travail ») : son dépôt est cherché parmi les dépôts connus (récents,
 * espaces de travail) d'après leurs remotes ; s'il n'est pas cloné, Gitsune propose de le
 * cloner puis ouvre la relecture.
 */
import { t } from '../i18n';
import { useRecent } from '../store/recent';
import { confirm, useUi } from '../store/ui';
import { useWorkspaces } from '../store/workspaces';
import { backend } from './backend';
import { openRepoView } from './open';
import type { Account, HostedRepo } from './types';

/** Coupe `a/b/c` en `a/b` et `c`. */
const splitLast = (path: string) => {
  const i = path.lastIndexOf('/');
  return i < 0 ? ['', path] : [path.slice(0, i), path.slice(i + 1)];
};

const encode = (segment: string) => encodeURIComponent(segment);

/** Adresse d'une organisation Azure DevOps, ou d'une collection sur un serveur. */
export function azureBase(host: string, organization: string) {
  const path = organization.split('/').filter(Boolean).map(encode).join('/');
  return `https://${host || 'dev.azure.com'}/${path}`;
}

/**
 * Dépôt hébergé d'une pull request. `owner` : organisation GitHub, groupe GitLab ou projet
 * Azure DevOps du panneau, `repo` étant alors relatif à lui ; `null` : `repo` est complet
 * (`propriétaire/dépôt`, `groupe/sous-groupe/projet`, `projet/dépôt` pour Azure).
 */
export function prHosted(account: Account, repo: string, owner: string | null): HostedRepo | null {
  const host = account.host;
  if (account.provider === 'azure') {
    const organization = account.organization ?? '';
    const [project, name] = owner ? [owner, repo] : splitLast(repo);
    if (!organization || !project || !name) return null;
    return {
      provider: 'azure',
      host: host.split(':')[0],
      owner: organization,
      name,
      project,
      webUrl: `${azureBase(host, organization)}/${encode(project)}/_git/${encode(name)}`,
    };
  }
  if (account.provider !== 'github' && account.provider !== 'gitlab') return null;
  const [parent, name] = splitLast(owner ? `${owner}/${repo}` : repo);
  if (!parent || !name) return null;
  return {
    provider: account.provider,
    host: host.split(':')[0],
    owner: parent,
    name,
    project: null,
    webUrl: `https://${host}/${parent}/${name}`,
  };
}

/** Adresse HTTPS de clonage d'un dépôt hébergé. */
export const cloneUrlOf = (hosted: HostedRepo) =>
  hosted.provider === 'azure' ? hosted.webUrl : `${hosted.webUrl}.git`;

/** Dépôts connus : récents d'abord, puis ceux des espaces de travail. */
function knownRepos() {
  const recents = useRecent.getState().repos.map((r) => r.path);
  const scanned = Object.values(useWorkspaces.getState().scans).flatMap(
    (s) => s.scan?.repos.map((r) => r.path) ?? [],
  );
  return [...new Set([...recents, ...scanned])];
}

/**
 * Ouvre la relecture de la PR `number` de `hosted` : dans son clone local s'il y en a un,
 * sinon après l'avoir cloné (avec le compte `accountId`, si l'utilisateur le veut bien).
 */
export async function reviewInGitsune(hosted: HostedRepo, number: number, accountId?: string) {
  const view = { kind: 'pr-review', number } as const;
  const path = await backend.findClone(knownRepos(), hosted).catch(() => null);
  if (path) {
    await openRepoView(path, view);
    return;
  }
  const name = hosted.project
    ? `${hosted.project}/${hosted.name}`
    : `${hosted.owner}/${hosted.name}`;
  confirm({
    title: t('home.review.notClonedTitle', { repo: name }),
    message: t('home.review.notClonedMessage', { number }),
    confirm: t('home.review.cloneAndReview'),
    onConfirm: () =>
      useUi.getState().open({ kind: 'clone', url: cloneUrlOf(hosted), accountId, then: view }),
  });
}
