import type { DayCount, UnixTime } from './types';

/** Portée des statistiques : branche courante, toutes les branches, ou une branche précise. */
export type Scope = 'head' | 'all' | `branch:${string}`;

/** Branche visée par une portée (`null` : courante ou toutes). */
export const scopeBranch = (scope: Scope) =>
  scope.startsWith('branch:') ? scope.slice('branch:'.length) : null;

/** Périodes proposées par la vue des statistiques. */
export type StatsPeriod = 'month' | 'quarter' | 'year' | 'all';

const PERIOD_DAYS: Record<StatsPeriod, number | null> = {
  month: 30,
  quarter: 90,
  year: 365,
  all: null,
};

/** Début de la période (secondes Unix, minuit local), `null` : tout l'historique. */
export function periodSince(period: StatsPeriod, now = new Date()): UnixTime | null {
  const days = PERIOD_DAYS[period];
  if (days === null) return null;
  const start = startOfDay(now);
  start.setDate(start.getDate() - (days - 1));
  return Math.floor(start.getTime() / 1000);
}

const startOfDay = (date: Date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

/** Lundi de la semaine de `date`, à minuit. */
export const startOfWeek = (date: Date) => {
  const d = startOfDay(date);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
};

const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

/** « AAAA-MM-JJ » → date locale à minuit. */
export const parseDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;

export interface CalendarCell {
  key: string;
  date: Date;
  count: number;
  /** 0 : aucun commit ; 1 à 4 : intensité ; -1 : hors période (à venir). */
  level: number;
}

/** Nombre de semaines de la carte d'activité selon la période. */
export const calendarWeeks = (period: StatsPeriod) =>
  period === 'month' ? 5 : period === 'quarter' ? 13 : 53;

/**
 * Carte d'activité : `weeks` colonnes (lundi → dimanche) finissant par la semaine en
 * cours. Les niveaux suivent des seuils relatifs au maximum (échelle séquentielle).
 */
export function buildCalendar(days: DayCount[], weeks: number, now = new Date()) {
  const counts = new Map(days.map((d) => [d.date, d.count]));
  const today = startOfDay(now);
  const start = startOfWeek(today);
  start.setDate(start.getDate() - (weeks - 1) * 7);
  const visible: number[] = [];
  const out: CalendarCell[][] = [];
  const day = new Date(start);
  for (let w = 0; w < weeks; w++) {
    const week: CalendarCell[] = [];
    for (let d = 0; d < 7; d++) {
      const key = dayKey(day);
      const count = counts.get(key) ?? 0;
      if (day <= today) visible.push(count);
      week.push({ key, date: new Date(day), count, level: day > today ? -1 : 0 });
      day.setDate(day.getDate() + 1);
    }
    out.push(week);
  }
  const max = Math.max(1, ...visible);
  for (const cell of out.flat()) {
    if (cell.level === 0 && cell.count > 0) {
      cell.level = Math.min(4, Math.max(1, Math.ceil((cell.count / max) * 4)));
    }
  }
  return out;
}

export type TimelineUnit = 'day' | 'week' | 'month';

export interface Bucket {
  start: Date;
  count: number;
}

/**
 * Commits regroupés pour l'histogramme : par jour sur 30 jours, par semaine sur 90 jours
 * ou un an, et sur tout l'historique par semaine (moins de 18 mois) ou par mois.
 */
export function buildTimeline(
  days: DayCount[],
  period: StatsPeriod,
  first: UnixTime | null,
  now = new Date(),
): { unit: TimelineUnit; buckets: Bucket[] } {
  const today = startOfDay(now);
  let unit: TimelineUnit;
  let start: Date;
  if (period === 'month') {
    unit = 'day';
    start = new Date(today);
    start.setDate(start.getDate() - 29);
  } else if (period !== 'all') {
    unit = 'week';
    start = startOfWeek(today);
    start.setDate(start.getDate() - (period === 'quarter' ? 12 : 52) * 7);
  } else {
    const begin = first !== null ? new Date(first * 1000) : today;
    const months =
      (today.getFullYear() - begin.getFullYear()) * 12 + today.getMonth() - begin.getMonth();
    unit = months < 18 ? 'week' : 'month';
    start = unit === 'week' ? startOfWeek(begin) : startOfMonth(begin);
  }
  const next = (d: Date) => {
    const n = new Date(d);
    if (unit === 'day') n.setDate(n.getDate() + 1);
    else if (unit === 'week') n.setDate(n.getDate() + 7);
    else n.setMonth(n.getMonth() + 1);
    return n;
  };
  const buckets: Bucket[] = [];
  for (let d = start; d <= today; d = next(d)) buckets.push({ start: d, count: 0 });
  const bucketOf = (date: Date) =>
    unit === 'day' ? startOfDay(date) : unit === 'week' ? startOfWeek(date) : startOfMonth(date);
  const index = new Map(buckets.map((b, i) => [b.start.getTime(), i]));
  for (const d of days) {
    const i = index.get(bucketOf(parseDay(d.date)).getTime());
    if (i !== undefined) buckets[i].count += d.count;
  }
  return { unit, buckets };
}
