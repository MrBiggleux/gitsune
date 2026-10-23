import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Cloud, GitBranch, Layers, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { relativeTime } from '../../lib/format';
import { scopeBranch, type Scope } from '../../lib/repoStats';
import type { BranchStats, BranchStatsReport, UnixTime } from '../../lib/types';
import { useAvatars } from '../../store/avatars';
import { useRepo } from '../../store/repos';
import { errorText } from '../../store/toasts';
import { Avatar, Segmented, Spinner, Switch } from '../ui';

/* ── Choix de la portée ───────────────────────────────────────────────────── */

/** Largeur du panneau de choix de la portée. */
const PANEL_WIDTH = 340;

interface Entry {
  scope: Scope;
  label: string;
  section: 'fixed' | 'local' | 'remote';
  hint?: string;
}

/**
 * Bouton de portée et sa liste filtrable : branche courante, toutes les branches, puis les
 * branches locales et distantes (↑ ↓ pour choisir, Entrée pour valider).
 */
export function ScopePicker({
  path,
  scope,
  onChange,
}: {
  path: string;
  scope: Scope;
  onChange: (scope: Scope) => void;
}) {
  const t = useT();
  const repo = useRepo(path);
  const head = repo?.info?.head.branch ?? null;
  // Position du panneau (fixe, gardée dans la fenêtre) ; `null` : fermé.
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const open = at !== null;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const entries = useMemo<Entry[]>(() => {
    const refs = repo?.refs ?? [];
    return [
      { scope: 'head', label: head ?? 'HEAD', section: 'fixed', hint: t('stats.scope.current') },
      { scope: 'all', label: t('stats.scope.all'), section: 'fixed' },
      ...refs
        .filter((r) => r.kind === 'local' && r.shorthand !== head)
        .map((r) => ({
          scope: `branch:${r.shorthand}` as Scope,
          label: r.shorthand,
          section: 'local' as const,
        })),
      ...refs
        .filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'))
        .map((r) => ({
          scope: `branch:${r.shorthand}` as Scope,
          label: r.shorthand,
          section: 'remote' as const,
        })),
    ];
  }, [repo?.refs, head, t]);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? entries.filter((e) => words.every((w) => e.label.toLowerCase().includes(w)))
    : entries;
  const current = Math.min(active, shown.length - 1);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAt(null);
    };
    // Position fixe : on ferme si la fenêtre change de taille.
    const onResize = () => setAt(null);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('.rs-scope-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [current, open]);

  const pick = (entry: Entry | undefined) => {
    if (!entry) return;
    onChange(entry.scope);
    setAt(null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((current + 1) % shown.length);
    else if (e.key === 'ArrowUp') setActive((current - 1 + shown.length) % shown.length);
    else if (e.key === 'Enter') pick(shown[current]);
    else if (e.key === 'Escape') setAt(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const branch = scopeBranch(scope);
  const titles = {
    fixed: null,
    local: t('stats.scope.locals'),
    remote: t('stats.scope.remotes'),
  };

  return (
    <div className="rs-scope" ref={ref}>
      <button
        type="button"
        className={`btn small rs-scope-button${open ? ' active' : ''}`}
        title={t('stats.scope.title')}
        aria-expanded={open}
        onClick={(e) => {
          if (open) return setAt(null);
          const rect = e.currentTarget.getBoundingClientRect();
          const width = Math.min(PANEL_WIDTH, window.innerWidth - 24);
          setAt({
            left: Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)),
            top: rect.bottom + 6,
          });
          setQuery('');
          setActive(0);
        }}
      >
        {scope === 'all' ? <Layers size={14} /> : <GitBranch size={14} />}
        <span className="ellipsis">
          {scope === 'all' ? t('stats.scope.all') : (branch ?? head ?? 'HEAD')}
        </span>
        <ChevronDown size={13} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="rs-scope-panel"
            style={at}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
            transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
            onKeyDown={onKey}
          >
            <label className="qo-search">
              <Search size={14} />
              <input
                autoFocus
                placeholder={t('stats.scope.search')}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
              />
            </label>
            <div className="rs-scope-list" ref={listRef} role="listbox">
              {shown.length === 0 && <div className="qo-empty">{t('stats.scope.none')}</div>}
              {shown.map((entry, i) => (
                <div key={entry.scope}>
                  {titles[entry.section] && shown[i - 1]?.section !== entry.section && (
                    <div className="qo-title">{titles[entry.section]}</div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={entry.scope === scope}
                    className={`rs-scope-item${i === current ? ' active' : ''}`}
                    onMouseMove={() => setActive(i)}
                    onClick={() => pick(entry)}
                  >
                    <span className="rs-scope-check">
                      {entry.scope === scope && <Check size={13} />}
                    </span>
                    {entry.scope === 'all' ? (
                      <Layers size={14} />
                    ) : entry.section === 'remote' ? (
                      <Cloud size={14} />
                    ) : (
                      <GitBranch size={14} />
                    )}
                    <span className="ellipsis">{entry.label}</span>
                    {entry.hint && <span className="faint rs-scope-hint">{entry.hint}</span>}
                  </button>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ── Comparaison des branches ─────────────────────────────────────────────── */

type Sort = 'activity' | 'name' | 'ahead';

/** Branches affichées avant « Afficher les autres ». */
const TOP_BRANCHES = 10;
/** Sans commit depuis ce délai, une branche est dite inactive. */
const STALE_DAYS = 90;

// Réglages gardés d'une ouverture à l'autre.
let lastSort: Sort = 'activity';
let lastRemotes = false;
/** Derniers résultats (clé : dépôt, période, distantes, HEAD). */
const cache = new Map<string, BranchStatsReport>();

/**
 * Branches comparées à la branche de référence : dernier commit, avance / retard,
 * commits propres sur la période et leur rythme par semaine. Un clic sur une branche en
 * fait la portée de toute la vue.
 */
export function BranchesCard({
  path,
  since,
  scope,
  onScope,
}: {
  path: string;
  since: UnixTime | null;
  scope: Scope;
  onScope: (scope: Scope) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const repo = useRepo(path);
  const [remotes, setRemotes] = useState(lastRemotes);
  const [sort, setSort] = useState<Sort>(lastSort);
  const [all, setAll] = useState(false);
  // Astuce React : un rendu doit être « pur » ; l'heure est lue une fois, à la création.
  const [now] = useState(() => Date.now() / 1000);
  const head = repo?.info?.head.commit ?? '';
  const key = `${path}|${since}|${remotes}|${head}`;
  // La vue est recréée à chaque changement de portée : on repart du dernier résultat connu
  // plutôt que de recalculer (et d'afficher un indicateur) pour rien.
  const [result, setResult] = useState<
    { key: string; report: BranchStatsReport | null; error?: unknown } | undefined
  >(() => {
    const report = cache.get(key);
    return report && { key, report };
  });
  const loading = result?.key !== key;

  useEffect(() => {
    if (cache.has(key) && result?.key === key) return;
    let alive = true;
    backend.branchStats(path, { since, remotes }).then(
      (report) => {
        cache.set(key, report);
        if (cache.size > 20) cache.delete(cache.keys().next().value!);
        if (alive) setResult({ key, report });
      },
      (error: unknown) => alive && setResult({ key, report: null, error }),
    );
    return () => {
      alive = false;
    };
    // `key` résume toutes les dépendances.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const report = result?.report ?? null;
  useEffect(() => {
    if (report?.branches.length) {
      useAvatars.getState().request(
        path,
        report.branches.map((b) => ({ email: b.authorEmail, sha: b.commit })),
      );
    }
  }, [path, report]);

  // Astuce React : le tri ne dépend que des branches et du critère ; `useMemo` évite de
  // le refaire à chaque survol (l'infobulle redessine la carte).
  const sorted = useMemo(() => {
    const list = [...(report?.branches ?? [])];
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'ahead') list.sort((a, b) => b.ahead - a.ahead || b.last - a.last);
    return list;
  }, [report, sort]);

  if (!report) {
    return result?.error !== undefined ? (
      <p className="faint">{errorText(result.error)}</p>
    ) : (
      <div className="rs-branches-loading">
        <Spinner />
      </div>
    );
  }

  const shown = all ? sorted : sorted.slice(0, TOP_BRANCHES);
  const rest = sorted.length - TOP_BRANCHES;
  const maxGap = Math.max(1, ...sorted.map((b) => Math.max(b.ahead, b.behind)));
  const maxWeek = Math.max(1, ...sorted.flatMap((b) => b.weeks));
  const selected = scopeBranch(scope);
  const headBranch = repo?.info?.head.branch ?? null;
  const number = (n: number) => n.toLocaleString(locale);

  return (
    <div className={`rs-branches${loading ? ' loading' : ''}`}>
      <div className="rs-branches-bar">
        <span className="faint">
          {report.base ? (
            <>
              {t('stats.branches.base')} <strong className="mono">{report.base}</strong>
            </>
          ) : (
            t('stats.branches.noBase')
          )}
        </span>
        <span className="grow" />
        <label className="rs-branches-remotes">
          <Switch
            on={remotes}
            label={t('stats.branches.remotes')}
            onChange={(on) => {
              lastRemotes = on;
              setRemotes(on);
            }}
          />
          {t('stats.branches.remotes')}
        </label>
        <Segmented<Sort>
          value={sort}
          onChange={(v) => {
            lastSort = v;
            setSort(v);
          }}
          options={(['activity', 'name', 'ahead'] as const).map((value) => ({
            value,
            label: t(`stats.branches.sort.${value}`),
          }))}
        />
      </div>

      {sorted.length === 0 ? (
        <p className="faint">{t('stats.branches.empty')}</p>
      ) : (
        <div className="rs-branch-table">
          <div className="rs-branch head">
            <span>{t('stats.branches.branch')}</span>
            <span>{t('stats.branches.last')}</span>
            <span
              className="rs-branch-gap-head"
              title={t('stats.branches.gapTip', { base: report.base ?? '' })}
            >
              {t('stats.branches.gap')}
            </span>
            <span className="num" title={t('stats.branches.ownTip')}>
              {t('stats.branches.commits')}
            </span>
            <span className="rs-branch-spark-head">{t('stats.branches.activity')}</span>
          </div>
          <AnimatePresence initial={false}>
            {shown.map((b) => {
              const isScope =
                b.name === selected || (scope === 'head' && b.current && b.name === headBranch);
              return (
                <motion.button
                  key={`${b.kind}:${b.name}`}
                  layout="position"
                  type="button"
                  className={`rs-branch${isScope ? ' selected' : ''}`}
                  title={t('stats.branches.select', { name: b.name })}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => onScope(b.current ? 'head' : `branch:${b.name}`)}
                >
                  <BranchName branch={b} stale={now - b.last > STALE_DAYS * 86_400} />
                  <span className="rs-branch-last">
                    <Avatar name={b.authorName} email={b.authorEmail} size={20} />
                    <span
                      className="ellipsis"
                      title={`${b.authorName} · ${new Date(b.last * 1000).toLocaleString(locale)}`}
                    >
                      {relativeTime(b.last)}
                    </span>
                  </span>
                  <Gap branch={b} max={maxGap} base={report.base ?? ''} />
                  <span className="num rs-branch-own">
                    {number(b.commits)}
                    {b.authors > 0 && (
                      <span className="faint">
                        {t('stats.branches.authors', { count: b.authors })}
                      </span>
                    )}
                  </span>
                  <Sparkline weeks={b.weeks} max={maxWeek} />
                </motion.button>
              );
            })}
          </AnimatePresence>
        </div>
      )}
      {rest > 0 && (
        <button type="button" className="btn small ghost rs-more" onClick={() => setAll(!all)}>
          {all ? t('stats.branches.showLess') : t('stats.branches.showAll', { count: rest })}
        </button>
      )}
      {report.truncated && (
        <p className="faint rs-branches-note">{t('stats.branches.truncated')}</p>
      )}
    </div>
  );
}

function BranchName({ branch, stale }: { branch: BranchStats; stale: boolean }) {
  const t = useT();
  return (
    <span className={`rs-branch-name${stale ? ' stale' : ''}`}>
      {branch.kind === 'remote' ? <Cloud size={14} /> : <GitBranch size={14} />}
      <span className="ellipsis mono">{branch.name}</span>
      {branch.current && <span className="badge accent">{t('stats.branches.current')}</span>}
      {branch.isBase && <span className="badge">{t('stats.branches.isBase')}</span>}
      {!branch.isBase && branch.ahead === 0 && (
        <span className="badge ok" title={t('stats.branches.mergedTip')}>
          {t('stats.branches.merged')}
        </span>
      )}
      {stale && (
        <span className="badge rs-stale" title={t('stats.branches.staleTip', { days: STALE_DAYS })}>
          {t('stats.branches.stale')}
        </span>
      )}
    </span>
  );
}

/**
 * Avance (à droite, vers l'accent) et retard (à gauche) sur la base, en barres de part et
 * d'autre d'un axe. Échelle en racine carrée : une branche très en retard n'écrase pas les
 * petites différences des autres.
 */
function Gap({ branch, max, base }: { branch: BranchStats; max: number; base: string }) {
  const t = useT();
  if (branch.isBase) return <span className="rs-branch-gap faint">—</span>;
  const scale = (n: number) => (n ? Math.max(6, (Math.sqrt(n) / Math.sqrt(max)) * 100) : 0);
  return (
    <span
      className="rs-branch-gap"
      title={`${t('stats.branches.aheadTip', { count: branch.ahead, base })}\n${t('stats.branches.behindTip', { count: branch.behind, base })}`}
    >
      <span className="rs-gap-num behind">{branch.behind ? `↓${branch.behind}` : ''}</span>
      <span className="rs-gap-bars">
        <span className="rs-gap-side behind">
          <span style={{ width: `${scale(branch.behind)}%` }} />
        </span>
        <span className="rs-gap-side ahead">
          <span style={{ width: `${scale(branch.ahead)}%` }} />
        </span>
      </span>
      <span className="rs-gap-num ahead">{branch.ahead ? `↑${branch.ahead}` : ''}</span>
    </span>
  );
}

/** Commits propres par semaine (aire), sur une échelle commune à toutes les branches. */
function Sparkline({ weeks, max }: { weeks: number[]; max: number }) {
  const W = 96;
  const H = 22;
  if (!weeks.some(Boolean)) return <span className="rs-spark empty" />;
  const step = weeks.length > 1 ? W / (weeks.length - 1) : W;
  const points = weeks.map((n, i) => [i * step, H - 1 - (n / max) * (H - 3)] as const);
  const line = points
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join('');
  return (
    <svg className="rs-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <path className="rs-spark-area" d={`${line}L${W},${H}L0,${H}Z`} />
      <path className="rs-spark-line" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
