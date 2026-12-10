/**
 * Ajout d'un remote depuis la liste des dépôts d'un compte (dialogue « Ajouter un remote ») :
 * protocole proposé et nom proposé, sans rien demander à l'utilisateur.
 */

export type RemoteProtocol = 'https' | 'ssh';

/** Protocole d'une URL de remote : SSH (`ssh://…`, `utilisateur@hôte:chemin`), sinon HTTPS. */
export function urlProtocol(url: string): RemoteProtocol {
  const text = url.trim();
  if (/^ssh:\/\//i.test(text)) return 'ssh';
  // Forme courte scp : `git@hôte:chemin` (pas un chemin Windows `C:\…`, pas une URL à schéma).
  return /^[^@/:]+@[^/:]+:(?!\/\/)/.test(text) ? 'ssh' : 'https';
}

/** Protocole le plus courant parmi les remotes existants (HTTPS s'il n'y en a aucun). */
export function preferredProtocol(urls: string[]): RemoteProtocol {
  const ssh = urls.filter((u) => urlProtocol(u) === 'ssh').length;
  return ssh > urls.length - ssh ? 'ssh' : 'https';
}

/** Nom valide pour un remote, tiré du propriétaire d'un dépôt (`Mon Org` → `mon-org`). */
const fromOwner = (owner: string) =>
  owner
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .replace(/\.{2,}/g, '.');

/**
 * Nom proposé pour un remote : `origin` s'il est libre (dépôt sans remote), sinon le
 * propriétaire du dépôt choisi (le fork d'un collègue se range sous son nom), sinon
 * `upstream` ; vide si tout est pris (l'utilisateur le saisit).
 */
export function suggestRemoteName(owner: string, taken: readonly string[]): string {
  const free = (name: string) => !!name && !taken.includes(name) && !name.endsWith('.lock');
  return ['origin', fromOwner(owner), 'upstream'].find(free) ?? '';
}
