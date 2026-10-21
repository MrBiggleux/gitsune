import type { ChangeStatus, UnixTime } from './types';

const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
const dateFmt = new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeStyle: 'short' });
const dayFmt = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'short', year: 'numeric' });

/** « il y a 3 heures », « hier »… */
export function relativeTime(time: UnixTime, now = Date.now()) {
  const seconds = Math.round(time - now / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'à l’instant';
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(seconds / (86400 * 30)), 'month');
  return rtf.format(Math.round(seconds / (86400 * 365)), 'year');
}

export const absoluteTime = (time: UnixTime) => dateFmt.format(new Date(time * 1000));
export const shortDate = (time: UnixTime) => dayFmt.format(new Date(time * 1000));

export const formatTime = (time: UnixTime, relative: boolean) =>
  relative ? relativeTime(time) : absoluteTime(time);

export const shortId = (id: string) => id.slice(0, 7);

/** Initiales d'un nom (« Sylvain Fournier » → « SF »). */
export function initials(name: string) {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Couleur stable d'un auteur (teinte dérivée de son adresse). */
export function hueOf(text: string) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(hash) % 360;
}

export const STATUS_LETTER: Record<ChangeStatus, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};

export const STATUS_LABEL: Record<ChangeStatus, string> = {
  added: 'Ajouté',
  modified: 'Modifié',
  deleted: 'Supprimé',
  renamed: 'Renommé',
  copied: 'Copié',
  typechange: 'Type modifié',
  untracked: 'Non suivi',
  conflicted: 'En conflit',
};

/** Sépare un chemin en dossier et nom de fichier. */
export function splitPath(path: string) {
  const index = path.lastIndexOf('/');
  return index < 0
    ? { dir: '', file: path }
    : { dir: path.slice(0, index + 1), file: path.slice(index + 1) };
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('fr')} ${n > 1 ? many : one}`;
