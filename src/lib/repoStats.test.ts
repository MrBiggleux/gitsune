import { describe, expect, it } from 'vitest';
import { buildCalendar, buildTimeline, dayKey, periodSince, scopeBranch } from './repoStats';

// Mercredi 21 octobre 2026, 15 h (heure locale).
const NOW = new Date(2026, 9, 21, 15);

describe('periodSince', () => {
  it('part de minuit, période incluse', () => {
    expect(new Date(periodSince('month', NOW)! * 1000)).toEqual(new Date(2026, 8, 22));
    expect(periodSince('all', NOW)).toBeNull();
  });
});

describe('buildCalendar', () => {
  it('finit par la semaine en cours, jours à venir exclus', () => {
    const weeks = buildCalendar(
      [
        { date: '2026-10-21', count: 4 },
        { date: '2026-10-20', count: 1 },
      ],
      2,
      NOW,
    );
    expect(weeks).toHaveLength(2);
    expect(dayKey(weeks[0][0].date)).toBe('2026-10-12');
    const cells = weeks.flat();
    expect(cells.find((c) => c.key === '2026-10-21')?.level).toBe(4);
    expect(cells.find((c) => c.key === '2026-10-20')?.level).toBe(1);
    expect(cells.find((c) => c.key === '2026-10-22')?.level).toBe(-1);
    expect(cells.find((c) => c.key === '2026-10-19')?.level).toBe(0);
  });
});

describe('buildTimeline', () => {
  const days = [
    { date: '2026-10-21', count: 2 },
    { date: '2026-10-19', count: 1 },
    { date: '2026-10-12', count: 3 },
  ];

  it('par jour sur 30 jours', () => {
    const { unit, buckets } = buildTimeline(days, 'month', null, NOW);
    expect(unit).toBe('day');
    expect(buckets).toHaveLength(30);
    expect(buckets.at(-1)?.count).toBe(2);
  });

  it('par semaine sur 90 jours', () => {
    const { unit, buckets } = buildTimeline(days, 'quarter', null, NOW);
    expect(unit).toBe('week');
    expect(buckets).toHaveLength(13);
    expect(buckets.at(-1)?.count).toBe(3);
    expect(buckets.at(-2)?.count).toBe(3);
  });

  it('par mois sur un long historique', () => {
    const first = new Date(2023, 0, 15).getTime() / 1000;
    const { unit, buckets } = buildTimeline(days, 'all', first, NOW);
    expect(unit).toBe('month');
    expect(dayKey(buckets[0].start)).toBe('2023-01-01');
    expect(buckets.at(-1)?.count).toBe(6);
  });
});

describe('scopeBranch', () => {
  it('extrait la branche d’une portée', () => {
    expect(scopeBranch('branch:feature/x')).toBe('feature/x');
    expect(scopeBranch('branch:origin/main')).toBe('origin/main');
    expect(scopeBranch('head')).toBeNull();
    expect(scopeBranch('all')).toBeNull();
  });
});
