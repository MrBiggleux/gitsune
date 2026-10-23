import { currentLocale, t } from '../i18n';
import type { ChangeStatus, UnixTime } from './types';

// Formats de date selon la langue de l'interface, gardés en cache par locale.
const formats = new Map<
  string,
  { rtf: Intl.RelativeTimeFormat; date: Intl.DateTimeFormat; day: Intl.DateTimeFormat }
>();
function fmt() {
  const locale = currentLocale();
  let f = formats.get(locale);
  if (!f) {
    f = {
      rtf: new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
      date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
      day: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }),
    };
    formats.set(locale, f);
  }
  return f;
}

/** « il y a 3 heures », « hier »… dans la langue de l'interface. */
export function relativeTime(time: UnixTime, now = Date.now()) {
  const { rtf } = fmt();
  const seconds = Math.round(time - now / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return t('common.justNow');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), 'day');
  if (abs < 86400 * 365) return rtf.format(Math.round(seconds / (86400 * 30)), 'month');
  return rtf.format(Math.round(seconds / (86400 * 365)), 'year');
}

export const absoluteTime = (time: UnixTime) => fmt().date.format(new Date(time * 1000));
export const shortDate = (time: UnixTime) => fmt().day.format(new Date(time * 1000));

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

/** Libellé d'un statut de fichier, dans la langue de l'interface. */
export const statusLabel = (status: ChangeStatus) => t(`common.status.${status}`);

/** Sépare un chemin en dossier et nom de fichier. */
export function splitPath(path: string) {
  const index = path.lastIndexOf('/');
  return index < 0
    ? { dir: '', file: path }
    : { dir: path.slice(0, index + 1), file: path.slice(index + 1) };
}

/** Taille lisible (o, Ko, Mo… selon la langue). */
export function formatBytes(bytes: number) {
  const units = t('common.bytes').split(',');
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 ? 0 : value < 10 ? 1 : 0;
  return `${value.toLocaleString(currentLocale(), { maximumFractionDigits: digits })} ${units[unit]}`;
}
