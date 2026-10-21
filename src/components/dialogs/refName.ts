import type { MessageKey } from '../../i18n';

/**
 * Validation simple d'un nom de référence Git (`git check-ref-format`) : renvoie la clé de
 * traduction de l'erreur, ou `null` si le nom convient.
 */
export function refNameError(name: string): MessageKey | null {
  if (!name.trim()) return 'dialogs.refName.required';
  if (/\s/.test(name)) return 'dialogs.refName.noSpace';
  if (/[~^:?*[\\]/.test(name) || [...name].some((c) => c.charCodeAt(0) < 32 || c === '\x7f')) {
    return 'dialogs.refName.forbidden';
  }
  if (name.includes('..')) return 'dialogs.refName.doubleDot';
  if (name.includes('@{')) return 'dialogs.refName.atBrace';
  if (name === '@') return 'dialogs.refName.atAlone';
  if (name.startsWith('-')) return 'dialogs.refName.leadingDash';
  if (name.startsWith('/') || name.endsWith('/') || name.includes('//')) {
    return 'dialogs.refName.slashes';
  }
  if (name.endsWith('.') || name.endsWith('.lock')) return 'dialogs.refName.badEnd';
  if (name.split('/').some((part) => part.startsWith('.'))) return 'dialogs.refName.dotSegment';
  return null;
}
