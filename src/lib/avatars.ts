/**
 * Sources d'avatars sans appel réseau : adresses « noreply » de GitHub (le compte est dans
 * l'adresse) et Gravatar (hachage SHA-256 de l'adresse, calculé localement).
 */

const NOREPLY = /^(?:(\d+)\+)?([^@]+)@users\.noreply\.github\.com$/i;

/** Committer des fusions faites sur GitHub (« GitHub ») : compte `web-flow`, le logo. */
const GITHUB_ITSELF = 'noreply@github.com';
const GITHUB_ITSELF_ID = '19864447';

/**
 * Avatar GitHub d'une adresse noreply (`123+login@…` ou `login@…`), logo de GitHub pour la
 * sienne, sinon `null`.
 */
export function githubNoreplyAvatar(email: string, size = 96): string | null {
  const address = email.trim();
  const match = NOREPLY.exec(address);
  const itself = address.toLowerCase() === GITHUB_ITSELF;
  if (!match && !itself) return null;
  const [, id, login] = match ?? ['', GITHUB_ITSELF_ID, 'web-flow'];
  return id
    ? `https://avatars.githubusercontent.com/u/${id}?s=${size}&v=4`
    : `https://github.com/${encodeURIComponent(login)}.png?size=${size}`;
}

/** Empreinte Gravatar : SHA-256 hexadécimal de l'adresse en minuscules, sans espaces. */
export async function gravatarHash(email: string): Promise<string> {
  const data = new TextEncoder().encode(email.trim().toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `d=404` : pas d'image par défaut, l'interface affiche alors les initiales. */
export const gravatarUrl = (hash: string, size = 96) =>
  `https://gravatar.com/avatar/${hash}?s=${size}&d=404`;
