import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import { Activity, CalendarDays, Flame, GitCommitHorizontal } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useLocale, useT } from '../../i18n';
import type { ActivityStats } from '../../lib/types';
import { dayKey } from './shared';

interface Stats {
  week: number;
  month: number;
  streak: number;
  activeRepos: number;
}

/** Totaux sur 7 et 30 jours, série de jours consécutifs avec au moins un commit. */
function computeStats(activity: ActivityStats): Stats {
  const counts = new Map(activity.days.map((d) => [d.date, d.count]));
  const sumSince = (days: number) => {
    let total = 0;
    const day = new Date();
    for (let i = 0; i < days; i++) {
      total += counts.get(dayKey(day)) ?? 0;
      day.setDate(day.getDate() - 1);
    }
    return total;
  };
  // La série en cours n'est pas rompue si l'on n'a pas encore commité aujourd'hui.
  const day = new Date();
  if (!counts.get(dayKey(day))) day.setDate(day.getDate() - 1);
  let streak = 0;
  while ((counts.get(dayKey(day)) ?? 0) > 0) {
    streak++;
    day.setDate(day.getDate() - 1);
  }
  return {
    week: sumSince(7),
    month: sumSince(30),
    streak,
    activeRepos: activity.repos.filter((r) => r.count > 0).length,
  };
}

/** Quatre cartes de statistiques personnelles. */
export function StatsCards({
  activity,
  recentCount,
}: {
  activity: ActivityStats | null;
  recentCount: number;
}) {
  const t = useT();
  // Astuce React : `useMemo` ne recalcule que si `activity` change.
  const stats = useMemo(() => (activity ? computeStats(activity) : null), [activity]);
  return (
    <div className="stats-cards">
      <StatCard
        icon={<GitCommitHorizontal size={17} />}
        tone="--lane-0"
        value={stats?.week}
        label={t('home.stats.commits')}
        sub={t('home.stats.last7')}
      />
      <StatCard
        icon={<CalendarDays size={17} />}
        tone="--lane-2"
        value={stats?.month}
        label={t('home.stats.commits')}
        sub={t('home.stats.last30')}
      />
      <StatCard
        icon={<Flame size={17} />}
        tone="--lane-1"
        value={stats?.streak}
        label={t('home.stats.streak', { count: stats?.streak ?? 0 })}
        sub={t('home.stats.streakSub')}
      />
      <StatCard
        icon={<Activity size={17} />}
        tone="--lane-3"
        value={stats?.activeRepos}
        label={t('home.stats.activeRepos')}
        sub={t('home.stats.activeReposSub', { count: recentCount })}
      />
    </div>
  );
}

export function StatCard({
  icon,
  tone,
  value,
  label,
  sub,
}: {
  icon: ReactNode;
  tone: string;
  value: number | undefined;
  label: string;
  sub: string;
}) {
  return (
    <div className="stat-card" style={{ '--tone': `var(${tone})` } as React.CSSProperties}>
      <span className="stat-icon">{icon}</span>
      <div className="stat-value">
        {value === undefined ? (
          <span className="skeleton stat-skeleton" />
        ) : (
          <CountUp value={value} />
        )}
      </div>
      <div className="stat-label">{label}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}

/**
 * Nombre qui « compte » jusqu'à sa valeur. Astuce React : une valeur motion
 * (`useMotionValue`) change sans provoquer de rendu React ; `motion.span` l'affiche
 * directement.
 */
function CountUp({ value }: { value: number }) {
  const animations = useAnimations();
  const locale = useLocale();
  const count = useMotionValue(0);
  const text = useTransform(count, (v) => Math.round(v).toLocaleString(locale));
  useEffect(() => {
    if (!animations) {
      count.set(value);
      return;
    }
    const controls = animate(count, value, { duration: 0.9, ease: [0.2, 0.8, 0.2, 1] });
    return () => controls.stop();
  }, [animations, count, value]);
  return <motion.span>{text}</motion.span>;
}
