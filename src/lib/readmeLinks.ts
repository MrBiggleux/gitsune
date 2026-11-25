/**
 * Liens et images d'un README, relatifs au fichier qui les cite (`docs/guide.md` cité
 * depuis `README.md`, `../assets/logo.png` depuis `docs/README.md`). Fonctions pures,
 * testées dans `readmeLinks.test.ts`.
 */

/** Lien d'un README : ancre de la page, page web, ou fichier du dépôt (avec son ancre). */
export type ReadmeLink =
  | { kind: 'anchor'; id: string }
  | { kind: 'web'; url: string }
  | { kind: 'file'; path: string; anchor: string | null; markdown: boolean };

/**
 * Chemin du dépôt de `href`, relatif au fichier `from` (`/x` : depuis la racine) ; `null`
 * s'il sort du dépôt.
 */
export function repoPath(from: string, href: string): string | null {
  const clean = href.split(/[?#]/)[0];
  if (!clean) return null;
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of decodeSafely(clean).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.length ? parts.join('/') : null;
}

const decodeSafely = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Nature d'un lien d'un README cité depuis le fichier `from`. */
export function readmeLink(from: string, href: string): ReadmeLink | null {
  if (/^(https?:|mailto:)/i.test(href)) return { kind: 'web', url: href };
  if (href.startsWith('#'))
    return { kind: 'anchor', id: decodeSafely(href.slice(1)).toLowerCase() };
  const path = repoPath(from, href);
  if (!path) return null;
  const hash = href.indexOf('#');
  return {
    kind: 'file',
    path,
    anchor: hash >= 0 ? decodeSafely(href.slice(hash + 1)).toLowerCase() || null : null,
    markdown: /\.(md|markdown|mdown|mkdn)$/i.test(path),
  };
}
