import { useMemo } from 'react';
import { useLocale, useT } from '../../i18n';
import { openRepo } from '../../lib/open';
import type { ActivityStats } from '../../lib/types';
import { useTabs } from '../../store/tabs';
import { dayKey } from './shared';

const WEEKS = 12;
/** Lundi de référence (5 janvier 2026) pour les noms courts des jours de la semaine. */
const MONDAY = new Date(2026, 0, 5);

interface Cell {
  key: string;
  date: Date;
  count: number;
  /** 0 : aucun commit ; 1 à 4 : intensité ; -1 : jour à venir. */
  level: number;
}

/**
 * Semaines (colonnes, lundi → dimanche) depuis le lundi d'il y a 11 semaines jusqu'à la
 * semaine en cours.
 */
function buildWeeks(activity: ActivityStats | null) {
  const counts = new Map(activity?.days.map((d) => [d.date, d.count]) ?? []);
  const max = Math.max(1, ...counts.values());
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (WEEKS - 1) * 7);

  const weeks: Cell[][] = [];
  const day = new Date(start);
  for (let w = 0; w < WEEKS; w++) {
    const week: Cell[] = [];
    for (let d = 0; d < 7; d++) {
      const key = dayKey(day);
      const count = counts.get(key) ?? 0;
      const future = day > today;
      week.push({
        key,
        date: new Date(day),
        count,
        level: future ? -1 : count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4)),
      });
      day.setDate(day.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/** Carte d'activité sur 12 semaines (à la GitHub) et dépôts les plus actifs. */
export function ActivityCard({ activity }: { activity: ActivityStats | null }) {
  const t = useT();
  const locale = useLocale();
  // Noms choisis pour les onglets (renommage).
  const aliases = useTabs((s) => s.aliases);
  const weeks = useMemo(() => buildWeeks(activity), [activity]);
  // Formats de dates de la langue courante (astuce React : recréés seulement si elle change).
  const { monthFmt, dayFmt, weekdays } = useMemo(() => {
    const short = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    return {
      monthFmt: new Intl.DateTimeFormat(locale, { month: 'short' }),
      dayFmt: new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
      // Lundi, mercredi et vendredi seulement, comme sur GitHub.
      weekdays: [0, 2, 4].map((offset) => {
        const day = new Date(MONDAY);
        day.setDate(day.getDate() + offset);
        return short.format(day);
      }),
    };
  }, [locale]);
  const commits = (count: number) =>
    count ? t('common.commits', { count }) : t('home.activity.noCommit');
  const topRepos = (activity?.repos ?? []).filter((r) => r.count > 0).slice(0, 5);
  const topMax = Math.max(1, ...topRepos.map((r) => r.count));

  return (
    <section className="home-card activity-card">
      <header className="home-card-header">
        <h2>{t('home.activity.title')}</h2>
        <span className="faint">
          {activity ? t('common.commits', { count: activity.total }) : '…'} ·{' '}
          {t('home.activity.period')}
        </span>
      </header>

      <div className="activity-body">
        <div className="heatmap-scroll">
          <div className="heatmap">
            <div className="heatmap-months">
              {weeks.map((week, i) => {
                const first = week[0].date;
                const previous = weeks[i - 1]?.[0].date;
                const show = !previous || previous.getMonth() !== first.getMonth();
                return <span key={week[0].key}>{show ? monthFmt.format(first) : ''}</span>;
              })}
            </div>
            <div className="heatmap-body">
              <div className="heatmap-days">
                <span>{weekdays[0]}</span>
                <span />
                <span>{weekdays[1]}</span>
                <span />
                <span>{weekdays[2]}</span>
                <span />
                <span />
              </div>
              <div className="heatmap-grid">
                {weeks.map((week) =>
                  week.map((cell) => (
                    <span
                      key={cell.key}
                      className={`heat l${cell.level}`}
                      title={
                        cell.level < 0
                          ? undefined
                          : t('home.activity.day', {
                              date: dayFmt.format(cell.date),
                              commits: commits(cell.count),
                            })
                      }
                    />
                  )),
                )}
              </div>
            </div>
            <div className="heatmap-legend">
              <span>{t('home.activity.less')}</span>
              {[0, 1, 2, 3, 4].map((l) => (
                <span key={l} className={`heat l${l}`} />
              ))}
              <span>{t('home.activity.more')}</span>
            </div>
          </div>
        </div>

        {topRepos.length > 0 && (
          <div className="top-repos">
            <h3>{t('home.activity.top')}</h3>
            {topRepos.map((repo, i) => (
              <button
                key={repo.path}
                type="button"
                className="top-repo"
                title={repo.path}
                onClick={() => void openRepo(repo.path)}
              >
                <span className={`top-repo-name ellipsis${aliases[repo.path] ? ' renamed' : ''}`}>
                  {aliases[repo.path] ?? repo.name}
                </span>
                <span className="top-repo-bar">
                  <span
                    style={{
                      width: `${(repo.count / topMax) * 100}%`,
                      background: `var(--lane-${i % 10})`,
                    }}
                  />
                </span>
                <span className="top-repo-count">{repo.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
