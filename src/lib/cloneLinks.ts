/**
 * Liens et textes de clonage, comme TortoiseGit : liens des boutons « Ouvrir avec… » des
 * hébergeurs (x-github-client:, git-client:, x-git:…), URL `git://`, et URL de dépôt
 * copiée dans le presse-papier (y compris une commande `git clone …`).
 */

/** Dépôt à cloner, avec la branche ou le fichier éventuellement indiqués par le lien. */
export interface CloneLink {
  url: string;
  branch?: string;
}

/** Protocoles d'application pris en charge (déclarés aussi dans tauri.conf.json). */
export const LINK_SCHEMES = [
  'gitsune',
  'x-github-client',
  'github-windows',
  'github-mac',
  'git-client',
  'x-git',
  'git',
] as const;

/** Paramètres de requête qui portent l'URL du dépôt, selon les hébergeurs. */
const URL_PARAMS = ['url', 'repo', 'repository', 'cloneUrl', 'clone_url', 'uri'];
const BRANCH_PARAMS = ['branch', 'ref', 'checkout'];

/** URL de dépôt clonable : https, http, ssh, git, ou forme courte `utilisateur@hôte:chemin`. */
export function isCloneUrl(text: string): boolean {
  const value = text.trim();
  if (!value || /\s/.test(value) || value.length > 2048) return false;
  if (/^[\w.-]+@[\w.-]+:(?!\/\/)[\w./~-]+$/.test(value)) return true;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return ['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol) && !!url.hostname;
}

/** Page web d'un dépôt → URL de clonage (et branche) : GitHub, GitLab, Bitbucket, Azure. */
function fromWebUrl(value: string): CloneLink | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  const base = `${url.protocol}//${url.host}`;
  if (/\.git$/i.test(url.pathname)) return { url: `${base}${url.pathname}` };
  // Azure DevOps : …/_git/dépôt (la suite est une vue web : fichiers, PR…).
  const git = parts.indexOf('_git');
  if (git >= 0 && parts[git + 1]) {
    const branch = url.searchParams.get('version')?.replace(/^GB/, '') || undefined;
    return { url: `${base}/${parts.slice(0, git + 2).join('/')}`, branch };
  }
  if (host === 'github.com' || host === 'bitbucket.org') {
    if (parts.length < 2) return null;
    const [owner, repo, kind, ...rest] = parts;
    const branch =
      (kind === 'tree' || kind === 'src') && rest.length
        ? decodeURIComponent(rest.join('/'))
        : undefined;
    return { url: `${base}/${owner}/${repo}${host === 'github.com' ? '.git' : ''}`, branch };
  }
  if (host === 'gitlab.com') {
    // GitLab : les vues web commencent par « /-/ » (groupes et sous-groupes avant).
    const dash = parts.indexOf('-');
    const repoParts = dash >= 0 ? parts.slice(0, dash) : parts;
    if (repoParts.length < 2) return null;
    const branch =
      dash >= 0 && parts[dash + 1] === 'tree' && parts[dash + 2]
        ? decodeURIComponent(parts.slice(dash + 2).join('/'))
        : undefined;
    return { url: `${base}/${repoParts.join('/')}.git`, branch };
  }
  return null;
}

/**
 * Texte du presse-papier → dépôt à cloner, ou `null` : URL de clonage, page d'un dépôt
 * (GitHub, GitLab, Bitbucket, Azure DevOps), commande `git clone …`, ou lien d'application.
 * Une simple page web d'un autre site n'est pas retenue.
 */
export function cloneFromText(text: string): CloneLink | null {
  let value = text.trim();
  if (!value || value.length > 2048 || value.includes('\n')) return null;
  // « git clone [-b branche] [options] <url> [dossier] »
  const command = /^git\s+clone\s+(.+)$/i.exec(value);
  let branch: string | undefined;
  if (command) {
    const args = command[1].split(/\s+/);
    const url = args.find(
      (a, i) => !a.startsWith('-') && !['-b', '--branch'].includes(args[i - 1]),
    );
    const flag = args.findIndex((a) => a === '-b' || a === '--branch');
    if (flag >= 0 && args[flag + 1]) branch = args[flag + 1];
    if (!url) return null;
    value = url.replace(/^["']|["']$/g, '');
  }
  const link = parseCloneLink(value);
  if (link) return branch ? { ...link, branch } : link;
  const web = fromWebUrl(value);
  if (web) return branch ? { ...web, branch } : web;
  if (isCloneUrl(value) && !/^https?:/i.test(value)) return { url: value, branch };
  // https sans « .git » sur un hôte inconnu : seulement venant d'une commande git clone.
  if (command && isCloneUrl(value)) return { url: value, branch };
  return null;
}

/**
 * Lien d'application → dépôt à cloner, ou `null` si le lien n'est pas reconnu :
 * - `x-github-client://openRepo/<url>?branch=…` (GitHub Desktop ; aussi github-windows:,
 *   github-mac:) ;
 * - `git-client://clone?repo=<url>` (Azure DevOps), `x-git:`, `gitsune://clone?url=…` ;
 * - `git://hôte/chemin` : l'URL elle-même (protocole Git).
 */
export function parseCloneLink(link: string): CloneLink | null {
  const value = link.trim();
  const scheme = /^([a-z][\w+.-]*):/i.exec(value)?.[1].toLowerCase();
  if (!scheme || !(LINK_SCHEMES as readonly string[]).includes(scheme)) return null;
  if (scheme === 'git') return isCloneUrl(value) ? { url: value } : null;

  // Le reste du lien : « //action/… ?paramètres ». URL() ne découpe pas toujours bien ces
  // protocoles inconnus : découpage à la main.
  const rest = value.slice(scheme.length + 1).replace(/^\/+/, '');
  const queryAt = rest.indexOf('?');
  const path = queryAt >= 0 ? rest.slice(0, queryAt) : rest;
  const params = new URLSearchParams(queryAt >= 0 ? rest.slice(queryAt + 1) : '');
  const param = (names: string[]) =>
    names
      .map((n) => params.get(n))
      .find((v): v is string => !!v?.trim())
      ?.trim();
  const branch = param(BRANCH_PARAMS);

  let url = param(URL_PARAMS);
  if (!url) {
    // « openRepo/https://… », « clone/https://… », ou directement « https://… ».
    const target = path.replace(/^(openRepo|openrepo|clone|cloneRepo|open)\/?/, '');
    url = safeDecode(target).replace(/^(https?|ssh|git)(:\/?)(?!\/)/i, '$1://');
  }
  if (!url || !isCloneUrl(url)) return null;
  return branch ? { url, branch } : { url };
}

function safeDecode(text: string) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
