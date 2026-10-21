import { motion } from 'motion/react';
import {
  ArrowLeft,
  CalendarDays,
  ChartColumnBig,
  Diff,
  GitCommitHorizontal,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { fileIcon } from '../../lib/fileIcons';
import { splitPath } from '../../lib/format';
import {
  buildCalendar,
  buildTimeline,
  calendarWeeks,
  periodSince,
  scopeBranch,
  type Scope,
  type StatsPeriod,
} from '../../lib/repoStats';
import type { RepoStats } from '../../lib/types';
import { useAvatars } from '../../store/avatars';
import { useRepo, useRepos } from '../../store/repos';
import { errorText } from '../../store/toasts';
import { rise, stagger } from '../home/shared';
import { StatCard } from '../home/StatsCards';
import { Avatar, Empty, Segmented, Spinner } from '../ui';
import { FileIcon } from './FileList';
import { BranchesCard, ScopePicker } from './RepoStatsBranches';

// Choix gardés d'une ouverture à l'autre (comme la vue des médias).
let lastPeriod: StatsPeriod = 'year';
let lastScope: Scope = 'head';

/** Auteurs affichés avant « Afficher les autres ». */
const TOP_AUTHORS = 8;

/**
 * Statistiques d'un dépôt : chiffres clés, carte d'activité, histogramme des commits,
 * auteurs, heures de travail, fichiers les plus modifiés et lignes par type de fichier.
 */
export function RepoStatsView({ path }: { path: string }) {
  const t = useT();
  const repo = useRepo(path);
  const animations = useAnimations();
  const [period, setPeriod] = useState<StatsPeriod>(lastPeriod);
  const [chosenScope, setScope] = useState<Scope>(lastScope);
  // Une branche choisie ailleurs (autre dépôt) ou supprimée depuis : branche courante.
  const scope: Scope = (() => {
    const branch = scopeBranch(chosenScope);
    return branch && repo?.refs.length && !repo.refs.some((r) => r.shorthand === branch)
      ? 'head'
      : chosenScope;
  })();
  const changeScope = (next: Scope) => {
    lastScope = next;
    setScope(next);
  };
  const [reload, setReload] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ key: string; stats: RepoStats | null; error?: unknown }>();
  // Le dépôt a changé (commit, fetch…) : on recalcule.
  const head = repo?.info?.head.commit ?? '';
  const key = `${path}|${period}|${scope}|${head}|${reload}`;
  const loading = result?.key !== key;

  useEffect(() => {
    let alive = true;
    backend
      .repoStats(path, {
        since: periodSince(period),
        allBranches: scope === 'all',
        branch: scopeBranch(scope),
      })
      .then(
        (stats) => alive && setResult({ key, stats }),
        (error: unknown) => alive && setResult({ key, stats: null, error }),
      );
    return () => {
      alive = false;
    };
    // `key` résume toutes les dépendances.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Astuce React : on garde les anciennes statistiques affichées pendant le calcul des
  // nouvelles (pas de clignotement), un indicateur discret signale le chargement.
  const stats = result?.stats ?? null;

  useEffect(() => {
    if (stats?.authors.length) {
      useAvatars.getState().request(
        path,
        stats.authors.map((a) => ({ email: a.email, sha: a.commit })),
      );
    }
  }, [path, stats]);

  return (
    <div className="rs">
      <div className="rs-header">
        <button
          type="button"
          className="icon-btn"
          title={t('stats.back')}
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <ChartColumnBig size={16} className="accent-icon" />
        <h3>{t('stats.title')}</h3>
        {loading && <Spinner />}
        <span className="grow" />
        <Segmented<StatsPeriod>
          value={period}
          onChange={(v) => {
            lastPeriod = v;
            setPeriod(v);
          }}
          options={(['month', 'quarter', 'year', 'all'] as const).map((value) => ({
            value,
            label: t(`stats.periods.${value}`),
          }))}
        />
        <ScopePicker path={path} scope={scope} onChange={changeScope} />
        <button
          type="button"
          className="icon-btn"
          title={t('stats.refresh')}
          onClick={() => setReload((r) => r + 1)}
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {!stats ? (
        result?.error !== undefined ? (
          <Empty icon={<ChartColumnBig size={36} />} title={t('stats.failed')}>
            <p>{errorText(result.error)}</p>
          </Empty>
        ) : (
          <div className="details-loading">
            <Spinner />
          </div>
        )
      ) : stats.commits === 0 ? (
        <Empty icon={<ChartColumnBig size={36} />} title={t('stats.empty')} />
      ) : (
        <motion.div
          // Nouvelle animation d'entrée à chaque changement de période ou de portée.
          key={`${period}|${scope}`}
          ref={body}
          className="rs-body"
          variants={stagger}
          initial={animations ? 'hidden' : false}
          animate="shown"
        >
          <Kpis stats={stats} />
          <div className="rs-grid">
            <Card className="wide" title={t('stats.calendar.title')}>
              <Calendar stats={stats} period={period} />
            </Card>
            <Card className="wide" title={t(`stats.timeline.${timelineUnit(stats, period)}`)}>
              <Timeline stats={stats} period={period} />
            </Card>
            <Card className="wide" title={t('stats.authors.title')}>
              <Authors stats={stats} />
            </Card>
            <Card
              className="wide"
              title={t('stats.branches.title')}
              sub={t('stats.branches.subtitle')}
            >
              <BranchesCard
                path={path}
                since={periodSince(period)}
                scope={scope}
                onScope={(next) => {
                  changeScope(next);
                  body.current?.scrollTo({ top: 0, behavior: animations ? 'smooth' : 'auto' });
                }}
              />
            </Card>
            <Card title={t('stats.punch.title')} sub={t('stats.punch.subtitle')}>
              <PunchCard stats={stats} />
            </Card>
            <Card title={t('stats.types.title')}>
              <FileTypes stats={stats} />
            </Card>
            <Card className="wide" title={t('stats.files.title')}>
              <TopFiles stats={stats} />
            </Card>
          </div>
          <motion.p className="rs-foot faint" variants={rise}>
            {stats.truncated && `${t('stats.truncated', { count: stats.lineCommits })} · `}
            {t('stats.computed', { ms: stats.elapsedMs })}
          </motion.p>
        </motion.div>
      )}
    </div>
  );
}

const timelineUnit = (stats: RepoStats, period: StatsPeriod) =>
  buildTimeline(stats.days, period, stats.first).unit;

function Card({
  title,
  sub,
  className = '',
  children,
}: {
  title: string;
  sub?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <motion.section className={`home-card rs-card ${className}`} variants={rise}>
      <header className="home-card-header rs-card-header">
        <h2>{title}</h2>
        {sub && <p className="faint">{sub}</p>}
      </header>
      {children}
    </motion.section>
  );
}

/* ── Chiffres clés ────────────────────────────────────────────────────────── */

function Kpis({ stats }: { stats: RepoStats }) {
  const t = useT();
  const locale = useLocale();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const number = (n: number) => n.toLocaleString(locale);
  return (
    <motion.div className="stats-cards rs-kpis" variants={rise}>
      <StatCard
        icon={<GitCommitHorizontal size={17} />}
        tone="--lane-0"
        value={stats.commits}
        label={t('stats.kpi.commits')}
        sub={
          stats.merges
            ? t('stats.kpi.merges', { count: stats.merges })
            : stats.first !== null
              ? t('stats.kpi.since', { date: date.format(stats.first * 1000) })
              : ''
        }
      />
      <StatCard
        icon={<Users size={17} />}
        tone="--lane-2"
        value={stats.authors.length}
        label={t('stats.kpi.authors')}
        sub={
          stats.first !== null
            ? t('stats.kpi.since', { date: date.format(stats.first * 1000) })
            : ''
        }
      />
      <StatCard
        icon={<CalendarDays size={17} />}
        tone="--lane-1"
        value={stats.activeDays}
        label={t('stats.kpi.activeDays')}
        sub={t('stats.kpi.perDay', {
          value: (stats.commits / Math.max(1, stats.activeDays)).toLocaleString(locale, {
            maximumFractionDigits: 1,
          }),
        })}
      />
      <StatCard
        icon={<Diff size={17} />}
        tone="--lane-3"
        value={stats.additions + stats.deletions}
        label={t('stats.kpi.lines')}
        sub={`+${number(stats.additions)} −${number(stats.deletions)}`}
      />
    </motion.div>
  );
}

/* ── Infobulle des graphiques ─────────────────────────────────────────────── */

interface Tip {
  x: number;
  y: number;
  text: string;
  /** Près du bord droit : l'infobulle passe à gauche du pointeur. */
  flip: boolean;
}

/**
 * Infobulle qui suit le pointeur dans un graphique (`.rs-chart`). Astuce React : un petit
 * hook renvoie l'état et les gestionnaires, chaque graphique s'en sert sans dupliquer la
 * logique.
 */
function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (e: React.PointerEvent, text: string) => {
    const rect = (e.currentTarget as Element).closest('.rs-chart')?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    setTip({ x, y: e.clientY - rect.top, text, flip: x > rect.width - 180 });
  };
  const hide = () => setTip(null);
  const view = tip && (
    <div
      className="rs-tip"
      style={{ left: tip.x, top: tip.y }}
      data-flip={tip.flip ? '' : undefined}
    >
      {tip.text}
    </div>
  );
  return { show, hide, view };
}

/* ── Carte d'activité ─────────────────────────────────────────────────────── */

/** Lundi de référence pour les noms courts des jours. */
const MONDAY = new Date(2026, 0, 5);

function Calendar({ stats, period }: { stats: RepoStats; period: StatsPeriod }) {
  const t = useT();
  const locale = useLocale();
  const tip = useTip();
  const weeks = useMemo(
    () => buildCalendar(stats.days, calendarWeeks(period)),
    [stats.days, period],
  );
  const { monthFmt, dayFmt, weekdays } = useMemo(() => {
    const short = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    return {
      monthFmt: new Intl.DateTimeFormat(locale, { month: 'short' }),
      dayFmt: new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }),
      weekdays: [0, 2, 4].map((offset) => {
        const day = new Date(MONDAY);
        day.setDate(day.getDate() + offset);
        return short.format(day);
      }),
    };
  }, [locale]);
  const commits = (count: number) =>
    count ? t('common.commits', { count }) : t('stats.calendar.none');
  // Carte plus large que l'espace disponible : on montre d'abord les semaines récentes.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [weeks]);

  return (
    <div className="rs-chart" onPointerLeave={tip.hide}>
      <div className="heatmap-scroll" ref={scroller}>
        <div className="rs-heatmap" style={{ '--weeks': weeks.length } as React.CSSProperties}>
          <div className="rs-heatmap-months">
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
                    onPointerEnter={
                      cell.level < 0
                        ? undefined
                        : (e) =>
                            tip.show(
                              e,
                              t('stats.calendar.day', {
                                date: dayFmt.format(cell.date),
                                commits: commits(cell.count),
                              }),
                            )
                    }
                  />
                )),
              )}
            </div>
          </div>
          <div className="heatmap-legend">
            <span>{t('stats.calendar.less')}</span>
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className={`heat l${l}`} />
            ))}
            <span>{t('stats.calendar.more')}</span>
          </div>
        </div>
      </div>
      {tip.view}
    </div>
  );
}

/* ── Histogramme des commits ──────────────────────────────────────────────── */

const CHART_H = 140;

function Timeline({ stats, period }: { stats: RepoStats; period: StatsPeriod }) {
  const t = useT();
  const locale = useLocale();
  const tip = useTip();
  const { unit, buckets } = useMemo(
    () => buildTimeline(stats.days, period, stats.first),
    [stats.days, stats.first, period],
  );
  const max = Math.max(1, ...buckets.map((b) => b.count));
  // Graduation « ronde » : 1, 2, 5, 10, 20, 50…
  const step = niceStep(max / 3);
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const top = Math.max(max, ticks.at(-1)!);
  const n = buckets.length;
  const label = new Intl.DateTimeFormat(
    locale,
    unit === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' },
  );
  const tipFmt = new Intl.DateTimeFormat(
    locale,
    unit === 'month' ? { month: 'long', year: 'numeric' } : { dateStyle: 'long' },
  );
  // Quelques dates sous l'axe, régulièrement espacées.
  const every = Math.max(1, Math.ceil(n / 6));

  return (
    <div className="rs-chart" onPointerLeave={tip.hide}>
      <div className="rs-timeline">
        <div className="rs-axis-y">
          {ticks
            .slice()
            .reverse()
            .map((v) => (
              <span key={v} style={{ bottom: `${(v / top) * 100}%` }}>
                {v.toLocaleString(locale)}
              </span>
            ))}
        </div>
        <div className="rs-plot">
          <svg
            viewBox={`0 0 ${n * 10} ${CHART_H}`}
            preserveAspectRatio="none"
            className="rs-bars"
            role="img"
            aria-label={t(`stats.timeline.${unit}`)}
          >
            {ticks.map((v) => (
              <line
                key={v}
                className="rs-grid-line"
                x1={0}
                x2={n * 10}
                y1={CHART_H - (v / top) * CHART_H}
                y2={CHART_H - (v / top) * CHART_H}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {buckets.map((b, i) => {
              const h = (b.count / top) * CHART_H;
              return (
                <g
                  key={b.start.getTime()}
                  onPointerEnter={(e) =>
                    tip.show(
                      e,
                      t(`stats.timeline.${unit}Tip`, {
                        date: tipFmt.format(b.start),
                        commits: t('common.commits', { count: b.count }),
                      }),
                    )
                  }
                >
                  {/* Zone de survol plus grande que la barre. */}
                  <rect x={i * 10} y={0} width={10} height={CHART_H} fill="transparent" />
                  {b.count > 0 && (
                    <rect
                      className="rs-bar"
                      x={i * 10 + 1.5}
                      y={CHART_H - Math.max(h, 2)}
                      width={7}
                      height={Math.max(h, 2)}
                      rx={1.5}
                    />
                  )}
                </g>
              );
            })}
          </svg>
          <div className="rs-axis-x">
            {buckets.map((b, i) =>
              i % every === 0 ? (
                <span key={b.start.getTime()} style={{ left: `${((i + 0.5) / n) * 100}%` }}>
                  {label.format(b.start)}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>
      {tip.view}
    </div>
  );
}

function niceStep(raw: number) {
  if (raw <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

/* ── Auteurs ──────────────────────────────────────────────────────────────── */

function Authors({ stats }: { stats: RepoStats }) {
  const t = useT();
  const locale = useLocale();
  const [all, setAll] = useState(false);
  const shown = all ? stats.authors : stats.authors.slice(0, TOP_AUTHORS);
  const max = Math.max(1, ...stats.authors.map((a) => a.commits));
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const number = (n: number) => n.toLocaleString(locale);
  const rest = stats.authors.length - TOP_AUTHORS;

  return (
    <div className="rs-authors">
      <div className="rs-author head">
        <span>{t('stats.authors.author')}</span>
        <span className="num">{t('stats.authors.commits')}</span>
        <span />
        <span className="num">{t('stats.authors.lines')}</span>
        <span className="rs-author-period">{t('stats.authors.period')}</span>
      </div>
      {shown.map((a) => {
        const share = a.commits / stats.commits;
        return (
          <div key={a.email || a.name} className="rs-author">
            <span className="rs-author-who">
              <Avatar name={a.name} email={a.email} size={26} />
              <span className="rs-author-names">
                <span className="ellipsis">{a.name}</span>
                <span className="faint ellipsis">{a.email}</span>
              </span>
            </span>
            <span className="num">{number(a.commits)}</span>
            <span
              className="rs-share"
              title={share.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })}
            >
              <span className="rs-share-track">
                <span style={{ width: `${(a.commits / max) * 100}%` }} />
              </span>
              <span className="faint">
                {share.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 0 })}
              </span>
            </span>
            <span className="num rs-lines">
              <span className="add">+{number(a.additions)}</span>
              <span className="del">−{number(a.deletions)}</span>
            </span>
            <span className="rs-author-period faint">
              {a.first === a.last
                ? date.format(a.last * 1000)
                : `${date.format(a.first * 1000)} → ${date.format(a.last * 1000)}`}
            </span>
          </div>
        );
      })}
      {rest > 0 && (
        <button type="button" className="btn small ghost rs-more" onClick={() => setAll(!all)}>
          {all ? t('stats.authors.showLess') : t('stats.authors.showAll', { count: rest })}
        </button>
      )}
    </div>
  );
}

/* ── Heures de travail ────────────────────────────────────────────────────── */

/** Hauteur d'une ligne (jour) de la carte des heures, en unités du dessin. */
const ROW = 22;

function PunchCard({ stats }: { stats: RepoStats }) {
  const t = useT();
  const locale = useLocale();
  const tip = useTip();
  const max = Math.max(1, ...stats.punchCard.flat());
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const weekdayLong = new Intl.DateTimeFormat(locale, { weekday: 'long' });
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(MONDAY);
    d.setDate(d.getDate() + i);
    return d;
  });
  const W = 24 * 14;
  const H = 7 * ROW;

  return (
    <div className="rs-chart" onPointerLeave={tip.hide}>
      <div className="rs-punch">
        <div className="rs-punch-days">
          {days.map((d) => (
            <span key={d.getDay()}>{weekday.format(d)}</span>
          ))}
        </div>
        <div className="rs-punch-plot">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('stats.punch.title')}>
            {stats.punchCard.map((row, day) =>
              row.map((count, hour) => {
                const cx = hour * 14 + 7;
                const cy = day * ROW + ROW / 2;
                // Surface proportionnelle au nombre de commits.
                const r = count ? 1.8 + Math.sqrt(count / max) * 5.2 : 1;
                return (
                  <g
                    key={`${day}-${hour}`}
                    onPointerEnter={(e) =>
                      tip.show(
                        e,
                        t('stats.punch.cell', {
                          day: weekdayLong.format(days[day]),
                          hour,
                          commits: t('common.commits', { count }),
                        }),
                      )
                    }
                  >
                    <rect x={cx - 7} y={cy - ROW / 2} width={14} height={ROW} fill="transparent" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      className={count ? 'rs-dot' : 'rs-dot empty'}
                      style={count ? { opacity: 0.35 + (count / max) * 0.65 } : undefined}
                    />
                  </g>
                );
              }),
            )}
          </svg>
          <div className="rs-punch-hours">
            {[0, 6, 12, 18, 23].map((h) => (
              <span key={h} style={{ left: `${((h * 14 + 7) / W) * 100}%` }}>
                {h}h
              </span>
            ))}
          </div>
        </div>
      </div>
      {tip.view}
    </div>
  );
}

/* ── Types de fichiers et fichiers les plus modifiés ─────────────────────── */

function FileTypes({ stats }: { stats: RepoStats }) {
  const locale = useLocale();
  const total = Math.max(
    1,
    stats.extensions.reduce((s, e) => s + e.additions + e.deletions, 0),
  );
  const tone = (ext: string) => `var(--ft-${fileIcon(`f.${ext}`).tone})`;
  return (
    <div className="rs-types">
      <div className="rs-types-bar">
        {stats.extensions.map((e) => (
          <span
            key={e.extension}
            style={{
              flexGrow: e.additions + e.deletions,
              background: tone(e.extension),
            }}
            title={e.extension}
          />
        ))}
      </div>
      <ul className="rs-types-list">
        {stats.extensions.map((e) => {
          const lines = e.additions + e.deletions;
          return (
            <li key={e.extension}>
              <span className="rs-swatch" style={{ background: tone(e.extension) }} />
              <span className="mono ellipsis">{e.extension}</span>
              <span className="grow" />
              <span className="faint">{lines.toLocaleString(locale)}</span>
              <span className="rs-pct">
                {(lines / total).toLocaleString(locale, {
                  style: 'percent',
                  maximumFractionDigits: 0,
                })}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function TopFiles({ stats }: { stats: RepoStats }) {
  const t = useT();
  const locale = useLocale();
  const max = Math.max(1, ...stats.files.map((f) => f.commits));
  return (
    <ol className="rs-files">
      {stats.files.map((f) => {
        const { file, dir } = splitPath(f.path);
        return (
          <li key={f.path} title={f.path}>
            <FileIcon path={f.path} />
            <span className="rs-file-path">
              <span className="file-name">{file}</span>
              {dir && <span className="file-dir">{dir}</span>}
            </span>
            <span className="rs-file-bar">
              <span style={{ width: `${(f.commits / max) * 100}%` }} />
            </span>
            <span className="rs-file-count">{t('stats.files.commits', { count: f.commits })}</span>
            <span className="rs-lines">
              <span className="add">+{f.additions.toLocaleString(locale)}</span>
              <span className="del">−{f.deletions.toLocaleString(locale)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
