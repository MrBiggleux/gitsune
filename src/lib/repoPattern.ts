/**
 * Filtre de noms de dépôts (panneau des pull requests d'une organisation) : motifs séparés
 * par des espaces ou des virgules ; `*` pour « n'importe quoi » (`equipe-*`, `*-api`),
 * sinon le nom doit contenir le texte ; `!motif` exclut. Sans motif positif, tout passe
 * (sauf les exclusions). Casse ignorée.
 */
export interface RepoPattern {
  include: RegExp[];
  exclude: RegExp[];
}

const toRegExp = (glob: string) => {
  const body = glob
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  // Sans `*` : le nom contient le texte ; avec : le motif couvre tout le nom.
  return new RegExp(glob.includes('*') ? `^${body}$` : body, 'i');
};

export function parseRepoPattern(text: string): RepoPattern {
  const include: RegExp[] = [];
  const exclude: RegExp[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const term = raw.trim();
    if (!term || term === '!') continue;
    if (term.startsWith('!')) exclude.push(toRegExp(term.slice(1)));
    else include.push(toRegExp(term));
  }
  return { include, exclude };
}

export function matchesRepo(pattern: RepoPattern, name: string): boolean {
  if (pattern.exclude.some((re) => re.test(name))) return false;
  return !pattern.include.length || pattern.include.some((re) => re.test(name));
}
