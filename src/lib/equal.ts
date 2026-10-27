/**
 * Égalité de valeur de données JSON (objets, tableaux, valeurs simples), sans les sérialiser :
 * la comparaison s'arrête à la première différence et ne fabrique aucune chaîne. Sert à
 * garder l'ancien objet d'un rechargement identique (astuce React : même référence, aucun
 * rendu des composants qui le lisent).
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(y, key) || !sameValue(x[key], y[key])) return false;
  }
  return true;
}
