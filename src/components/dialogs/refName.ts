/**
 * Validation simple d'un nom de référence Git (`git check-ref-format`) : renvoie l'erreur,
 * ou `null` si le nom convient.
 */
export function refNameError(name: string): string | null {
  if (!name.trim()) return 'Nom requis';
  if (/\s/.test(name)) return 'Pas d’espace dans un nom de branche';
  if (/[~^:?*[\\]/.test(name) || [...name].some((c) => c.charCodeAt(0) < 32 || c === '\x7f')) {
    return 'Caractères interdits : ~ ^ : ? * [ \\';
  }
  if (name.includes('..')) return 'Pas de « .. »';
  if (name.includes('@{')) return 'Pas de « @{ »';
  if (name === '@') return '« @ » seul est réservé';
  if (name.startsWith('-')) return 'Ne doit pas commencer par « - »';
  if (name.startsWith('/') || name.endsWith('/') || name.includes('//')) {
    return 'Barres obliques mal placées';
  }
  if (name.endsWith('.') || name.endsWith('.lock'))
    return 'Ne doit pas finir par « . » ou « .lock »';
  if (name.split('/').some((part) => part.startsWith('.'))) {
    return 'Aucun segment ne doit commencer par « . »';
  }
  return null;
}
