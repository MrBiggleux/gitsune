/**
 * Motifs de branches des paramètres d'un dépôt (branches protégées, branches masquées),
 * comme le moteur (`repo_settings.rs`) : `*` remplace n'importe quels caractères (`/`
 * compris), `?` un seul ; sensible à la casse, comme Git. Module sans dépendance : le
 * moteur de démo s'en sert aussi (voir le découpage du bundle dans vite.config.ts).
 */

/** `text` correspond-il au motif ? */
export function globMatch(pattern: string, text: string): boolean {
  // Glouton, avec retour arrière sur la dernière étoile : linéaire en pratique.
  let i = 0;
  let j = 0;
  let star = -1;
  let mark = 0;
  while (j < text.length) {
    if (
      i < pattern.length &&
      pattern[i] !== '*' &&
      (pattern[i] === '?' || pattern[i] === text[j])
    ) {
      i++;
      j++;
    } else if (i < pattern.length && pattern[i] === '*') {
      star = i++;
      mark = j;
    } else if (star >= 0) {
      i = star + 1;
      j = ++mark;
    } else return false;
  }
  while (pattern[i] === '*') i++;
  return i === pattern.length;
}

/** Motifs utiles (sans espaces autour, sans motif vide). */
export const cleanPatterns = (patterns: readonly string[] | null | undefined) =>
  (patterns ?? []).map((p) => p.trim()).filter(Boolean);

/**
 * Une référence (`refs/heads/x`, `refs/remotes/origin/x`) correspond-elle à l'un des
 * motifs ? Un motif vise le nom court de la branche, ou celui d'une branche distante avec
 * ou sans son remote (`origin/x` ou `x`). Les tags et `origin/HEAD` ne sont jamais visés.
 */
export function refMatches(refname: string, patterns: readonly string[] | null | undefined) {
  const list = cleanPatterns(patterns);
  if (!list.length) return false;
  let names: string[];
  if (refname.startsWith('refs/heads/')) names = [refname.slice(11)];
  else if (refname.startsWith('refs/remotes/')) {
    const short = refname.slice(13);
    const slash = short.indexOf('/');
    if (slash < 0 || short.slice(slash + 1) === 'HEAD') return false;
    names = [short, short.slice(slash + 1)];
  } else return false;
  return list.some((p) => names.some((n) => globMatch(p, n)));
}

/** Nom court d'une branche locale (`main`, `release/1.2`) visé par l'un des motifs ? */
export const branchMatches = (branch: string, patterns: readonly string[] | null | undefined) =>
  refMatches(`refs/heads/${branch}`, patterns);
