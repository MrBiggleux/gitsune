import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  Copy,
  FileClock,
  FileDiff as FileDiffIcon,
  GitCommitHorizontal,
  GitPullRequest,
  Highlighter,
  History,
  ScanLine,
  StepBack,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { absoluteTime, formatTime, shortId, splitPath } from '../../lib/format';
import { useHighlighter } from '../../lib/highlight/lazy';
import { openIssueHref } from '../../lib/openMention';
import type {
  BlameHunk,
  CommitPullRequest,
  CommitSummary,
  FileBlame,
  FileCommit,
  LineChange,
} from '../../lib/types';
import type { Token } from '../../lib/highlight/tokens';
import { useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { LinkedText, useLinkRules } from '../LinkedText';
import { openMenu, type MenuItem } from '../Menu';
import { Avatar, Empty, Spinner } from '../ui';
import { Code, Toggle } from './CodeParts';
import { DiffView } from './DiffView';
import { FileIcon, StatusLetter } from './FileList';
import { useHosted } from './issueTools';

/**
 * Blame d'un fichier (qui a écrit chaque ligne, et quand), historique de ses modifications
 * et historique d'une ligne, avec la pull request d'où vient chaque commit. Vues chargées à
 * la demande (`React.lazy`).
 */

const copy = (text: string, done: string) => {
  void navigator.clipboard.writeText(text);
  notify.flash(done);
};

const back = (path: string) => useRepos.getState().setView(path, { kind: 'graph' });

/** Montre un commit dans le graphe. */
const showInGraph = (path: string, id: string) => {
  const repos = useRepos.getState();
  repos.setView(path, { kind: 'graph' });
  void repos.select(path, { kind: 'commit', id });
};

/* ── Pull request d'un commit ─────────────────────────────────────────────── */

/**
 * PR déjà cherchées, par dépôt et commit : une seule requête par commit consulté (jamais une
 * par ligne ni par commit affiché).
 */
const prCache = new Map<string, Promise<CommitPullRequest | null>>();

function usePullRequestOf(path: string, sha: string | null) {
  const [found, setFound] = useState<{ sha: string; pr: CommitPullRequest | null } | null>(null);
  useEffect(() => {
    if (!sha) return;
    let alive = true;
    const key = `${path}\n${sha}`;
    let request = prCache.get(key);
    if (!request) {
      request = backend.commitPullRequest(path, sha, null).catch(() => null);
      prCache.set(key, request);
    }
    void request.then((pr) => alive && setFound({ sha, pr }));
    return () => {
      alive = false;
    };
  }, [path, sha]);
  return found && found.sha === sha ? { done: true, pr: found.pr } : { done: false, pr: null };
}

/** Fiche d'un commit : message, auteur, date, pull request d'origine et actions. */
function CommitCard({
  path,
  commit,
  file,
  onBlameBefore,
}: {
  path: string;
  commit: CommitSummary;
  /** Fichier concerné (diff du fichier dans ce commit). */
  file: string;
  onBlameBefore?: () => void;
}) {
  const t = useT();
  const rules = useLinkRules(path);
  const hosted = useHosted(path);
  const relative = useSettings((s) => s.relativeDates);
  const { done, pr } = usePullRequestOf(path, commit.id);
  const open = (href: string) => openIssueHref(path, href, hosted);
  return (
    <div className="history-card">
      <div className="history-card-title">
        <LinkedText text={commit.summary} rules={rules} onOpen={open} />
      </div>
      <div className="history-card-meta">
        <Avatar name={commit.author.name} email={commit.author.email} size={18} />
        <span className="history-card-author">{commit.author.name}</span>
        <span className="faint" title={absoluteTime(commit.author.time)}>
          {formatTime(commit.author.time, relative)}
        </span>
      </div>
      <div className="history-card-meta">
        <button
          type="button"
          className="link mono"
          title={t('repo.history.copySha')}
          onClick={() => copy(commit.id, t('repo.menus.copied'))}
        >
          {shortId(commit.id)} <Copy size={11} />
        </button>
        {!done ? (
          <span className="faint history-card-pr">
            <Spinner size={11} /> {t('repo.history.prLookup')}
          </span>
        ) : pr ? (
          <button
            type="button"
            className={`history-card-pr chip ${pr.state}`}
            title={pr.title}
            onClick={() => open(pr.url)}
          >
            <GitPullRequest size={12} />
            <span className="history-card-pr-num">
              {t('repo.history.prNumber', { number: pr.number })}
            </span>
            <span className="history-card-pr-title">{pr.title}</span>
          </button>
        ) : (
          <span className="faint history-card-pr">{t('repo.history.noPr')}</span>
        )}
      </div>
      <div className="history-card-actions">
        <button
          type="button"
          className="btn small ghost"
          onClick={() => showInGraph(path, commit.id)}
        >
          <GitCommitHorizontal size={13} /> {t('repo.history.showInGraph')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          onClick={() =>
            useRepos.getState().setView(path, {
              kind: 'diff',
              target: { kind: 'commit', id: commit.id, path: file },
            })
          }
        >
          <FileDiffIcon size={13} /> {t('repo.history.showDiff')}
        </button>
        {onBlameBefore && commit.parents.length > 0 && (
          <button type="button" className="btn small ghost" onClick={onBlameBefore}>
            <StepBack size={13} /> {t('repo.history.blameBefore')}
          </button>
        )}
      </div>
    </div>
  );
}

/* ── Blame ────────────────────────────────────────────────────────────────── */

/** Ligne du blame : annotation (au début de chaque bloc), âge, numéro et code. */
interface BlameRow {
  index: number;
  hunk: BlameHunk;
  first: boolean;
}

const BlameLine = memo(function BlameLine({
  row,
  text,
  tokens,
  commit,
  age,
  selected,
  relative,
  onPick,
  onMenu,
}: {
  row: BlameRow;
  text: string;
  tokens?: Token[];
  commit: CommitSummary | undefined;
  /** 0 (le plus ancien du fichier) à 1 (le plus récent). */
  age: number;
  selected: boolean;
  relative: boolean;
  onPick: (row: BlameRow) => void;
  onMenu: (e: React.MouseEvent, row: BlameRow) => void;
}) {
  const t = useT();
  return (
    <div
      className={`blame-line${row.first ? ' first' : ''}${selected ? ' selected' : ''}`}
      onClick={() => onPick(row)}
      onContextMenu={(e) => onMenu(e, row)}
    >
      <span className="blame-annot">
        {row.first &&
          (commit ? (
            <>
              <Avatar name={commit.author.name} email={commit.author.email} size={16} />
              <span className="blame-author">{commit.author.name}</span>
              <span className="blame-summary">{commit.summary}</span>
              <span className="blame-date" title={absoluteTime(commit.author.time)}>
                {formatTime(commit.author.time, relative)}
              </span>
            </>
          ) : (
            <span className="blame-uncommitted">{t('repo.history.uncommitted')}</span>
          ))}
      </span>
      <span className="blame-age" style={{ opacity: row.hunk.commit ? 0.15 + age * 0.85 : 0 }} />
      <span className="ln">{row.index + 1}</span>
      <Code tokens={tokens} fallback={text} eol={false} />
    </div>
  );
});

export function BlameView({
  path,
  file,
  rev,
  line,
}: {
  path: string;
  file: string;
  rev: string | null;
  line?: number;
}) {
  const t = useT();
  const syntaxHighlight = useSettings((s) => s.syntaxHighlight);
  const relative = useSettings((s) => s.relativeDates);
  const set = useSettings((s) => s.set);
  const [blame, setBlame] = useState<FileBlame | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Commit choisi (fiche à droite) et historique de ligne demandé.
  const [picked, setPicked] = useState<string | null>(null);
  const [lineHistory, setLineHistory] = useState<{
    line: number;
    steps: LineChange[] | null;
    error?: string;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    backend.blame(path, file, rev).then(
      (b) => alive && setBlame(b),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [path, file, rev]);

  const commits = useMemo(() => new Map((blame?.commits ?? []).map((c) => [c.id, c])), [blame]);
  // Âge relatif de chaque commit dans ce fichier (barre colorée), du plus ancien au récent.
  const ages = useMemo(() => {
    const times = [...commits.values()].map((c) => c.author.time);
    const min = Math.min(...times);
    const span = Math.max(1, Math.max(...times) - min);
    return new Map([...commits.values()].map((c) => [c.id, (c.author.time - min) / span]));
  }, [commits]);
  const rows = useMemo<BlameRow[]>(() => {
    const out: BlameRow[] = [];
    for (const hunk of blame?.hunks ?? [])
      for (let i = 0; i < hunk.lines; i++)
        out.push({ index: hunk.start - 1 + i, hunk, first: i === 0 });
    return out;
  }, [blame]);

  const highlighter = useHighlighter(syntaxHighlight);
  const tokens = useMemo(() => {
    if (!blame || !highlighter) return null;
    return highlighter.highlightLines(blame.lines, highlighter.languageOf(blame.path));
  }, [blame, highlighter]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 20,
    overscan: 30,
  });
  // Ligne demandée (blame d'une version précédente) : centrée une fois le blame arrivé.
  useEffect(() => {
    if (blame && line && line <= rows.length)
      virtualizer.scrollToIndex(line - 1, { align: 'center' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blame]);

  // Astuce React : les gestionnaires passés aux lignes mémoïsées lisent l'état du moment
  // dans une ref, pour rester les mêmes d'un rendu à l'autre (sinon `memo` ne sert à rien).
  const latest = useRef({ blame, commits, rev });
  useEffect(() => {
    latest.current = { blame, commits, rev };
  });
  const blameBefore = useCallback(
    (hunk: BlameHunk, lineNo?: number) => {
      const commit = hunk.commit ? latest.current.commits.get(hunk.commit) : undefined;
      if (!commit?.parents[0]) return;
      useRepos.getState().setView(path, {
        kind: 'blame',
        file: hunk.origPath,
        rev: commit.parents[0],
        line: lineNo ?? hunk.origStart,
      });
    },
    [path],
  );
  const showLineHistory = useCallback(
    (lineNo: number) => {
      setLineHistory({ line: lineNo, steps: null });
      backend.lineHistory(path, file, lineNo, latest.current.rev).then(
        (steps) => setLineHistory((h) => (h?.line === lineNo ? { line: lineNo, steps } : h)),
        (e) =>
          setLineHistory((h) =>
            h?.line === lineNo ? { line: lineNo, steps: [], error: errorText(e) } : h,
          ),
      );
    },
    [path, file],
  );
  const onPick = useCallback((row: BlameRow) => setPicked(row.hunk.commit), []);
  const onMenu = useCallback(
    (e: React.MouseEvent, row: BlameRow) => {
      const lineNo = row.index + 1;
      const text = latest.current.blame?.lines[row.index] ?? '';
      const commit = row.hunk.commit;
      const before = commit ? latest.current.commits.get(commit)?.parents[0] : undefined;
      openMenu(e, [
        {
          label: t('repo.history.lineHistory'),
          icon: <ScanLine size={15} />,
          onClick: () => showLineHistory(lineNo),
        },
        !!before && {
          label: t('repo.history.blameBefore'),
          icon: <StepBack size={15} />,
          onClick: () => blameBefore(row.hunk, row.hunk.origStart + (lineNo - row.hunk.start)),
        },
        !!commit && {
          label: t('repo.history.showInGraph'),
          icon: <GitCommitHorizontal size={15} />,
          onClick: () => showInGraph(path, commit),
        },
        '-',
        {
          label: t('repo.diff.copyLine'),
          icon: <Copy size={15} />,
          onClick: () => copy(text, t('repo.diff.copied')),
        },
        !!commit && {
          label: t('repo.history.copySha'),
          onClick: () => copy(commit, t('repo.menus.copied')),
        },
      ] as MenuItem[]);
    },
    [path, t, blameBefore, showLineHistory],
  );

  const pickedCommit = picked ? commits.get(picked) : undefined;
  const pickedHunk = picked ? blame?.hunks.find((h) => h.commit === picked) : undefined;
  const { dir, file: name } = splitPath(file);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lineHistory) setLineHistory(null);
      else if (picked) setPicked(null);
      else back(path);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="diff blame-view">
      <div className="diff-header">
        <button
          type="button"
          className="icon-btn"
          title={t('repo.diff.back')}
          onClick={() => back(path)}
        >
          <ArrowLeft size={17} />
        </button>
        <FileIcon path={file} size={15} />
        <div className="diff-title">
          <span className="file-name">{name}</span>
          <span className="file-dir">{dir}</span>
        </div>
        <span className={`badge ${rev ? 'accent' : 'neutral'}`}>
          {rev ? t('repo.history.atCommit', { sha: shortId(rev) }) : t('repo.history.workdir')}
        </span>
        <span className="grow" />
        {rev && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => useRepos.getState().setView(path, { kind: 'blame', file, rev: null })}
          >
            {t('repo.history.currentVersion')}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          onClick={() => useRepos.getState().setView(path, { kind: 'history', file })}
        >
          <History size={14} /> {t('repo.history.fileHistory')}
        </button>
      </div>
      <div className="diff-options">
        <span className="faint blame-hint">{t('repo.history.blameHint')}</span>
        <span className="grow" />
        <Toggle
          on={syntaxHighlight}
          onChange={(v) => set({ syntaxHighlight: v })}
          icon={<Highlighter size={14} />}
          label={t('repo.diff.syntax')}
        />
      </div>
      {error ? (
        <Empty icon={<FileClock size={36} />} title={t('repo.history.blameUnavailable')}>
          {error}
        </Empty>
      ) : !blame ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : blame.binary || blame.tooLarge ? (
        <Empty icon={<FileClock size={36} />} title={t('repo.history.blameUnavailable')}>
          {t(blame.binary ? 'repo.diff.binaryBody' : 'repo.history.tooLarge')}
        </Empty>
      ) : (
        <div className="blame-body">
          <div className="blame-scroll" ref={scrollRef}>
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((v) => {
                const row = rows[v.index];
                const id = row.hunk.commit;
                return (
                  <div
                    key={v.key}
                    data-index={v.index}
                    ref={virtualizer.measureElement}
                    className="blame-item"
                    style={{ transform: `translateY(${v.start}px)` }}
                  >
                    <BlameLine
                      row={row}
                      text={blame.lines[row.index] ?? ''}
                      tokens={tokens?.[row.index]}
                      commit={id ? commits.get(id) : undefined}
                      age={id ? (ages.get(id) ?? 0) : 1}
                      selected={!!picked && id === picked}
                      relative={relative}
                      onPick={onPick}
                      onMenu={onMenu}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          <AnimatePresence initial={false}>
            {(pickedCommit || lineHistory) && (
              <motion.aside
                className="blame-side"
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {lineHistory && (
                  <section className="line-history">
                    <div className="blame-side-head">
                      <h4>{t('repo.history.lineTitle', { line: lineHistory.line })}</h4>
                      <button
                        type="button"
                        className="icon-btn small"
                        title={t('repo.history.close')}
                        onClick={() => setLineHistory(null)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {!lineHistory.steps ? (
                      <div className="details-loading">
                        <Spinner size={14} />
                      </div>
                    ) : lineHistory.error ? (
                      <p className="transfer-error">{lineHistory.error}</p>
                    ) : !lineHistory.steps.length ? (
                      <p className="muted">{t('repo.history.lineUncommitted')}</p>
                    ) : (
                      <ol className="line-history-steps">
                        {lineHistory.steps.map((step) => (
                          <li key={step.commit.id}>
                            <button
                              type="button"
                              className={`line-step${picked === step.commit.id ? ' active' : ''}`}
                              onClick={() => setPicked(step.commit.id)}
                            >
                              <span className="line-step-head">
                                <span className="mono faint">{shortId(step.commit.id)}</span>
                                <span className="line-step-summary">{step.commit.summary}</span>
                                {step.created && (
                                  <span className="badge ok">{t('repo.history.created')}</span>
                                )}
                              </span>
                              <code className="line-step-text">{step.text || ' '}</code>
                              <span className="faint line-step-meta">
                                {step.commit.author.name} ·{' '}
                                {formatTime(step.commit.author.time, relative)}
                                {step.path !== file && ` · ${step.path}`}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                )}
                {(() => {
                  // Fiche : commit choisi dans le blame, ou étape de l'historique de ligne.
                  const step = lineHistory?.steps?.find((s) => s.commit.id === picked);
                  const commit = pickedCommit ?? step?.commit;
                  if (!commit) return null;
                  const hunk = pickedHunk;
                  return (
                    <CommitCard
                      key={commit.id}
                      path={path}
                      commit={commit}
                      file={step?.path ?? hunk?.origPath ?? file}
                      onBlameBefore={
                        hunk
                          ? () => blameBefore(hunk)
                          : step
                            ? () =>
                                useRepos.getState().setView(path, {
                                  kind: 'blame',
                                  file: step.path,
                                  rev: commit.parents[0],
                                  line: step.line,
                                })
                            : undefined
                      }
                    />
                  );
                })()}
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

/* ── Historique d'un fichier ──────────────────────────────────────────────── */

/** Commits chargés par page (la suite à l'approche du bas de la liste). */
const PAGE = 100;

const HistoryRow = memo(function HistoryRow({
  entry,
  file,
  active,
  relative,
  onPick,
}: {
  entry: FileCommit;
  file: string;
  active: boolean;
  relative: boolean;
  onPick: (entry: FileCommit) => void;
}) {
  const t = useT();
  const c = entry.commit;
  return (
    <button
      type="button"
      className={`history-row${active ? ' active' : ''}`}
      onClick={() => onPick(entry)}
    >
      <Avatar name={c.author.name} email={c.author.email} size={22} />
      <span className="history-row-text">
        <span className="history-row-summary">{c.summary}</span>
        <span className="history-row-meta faint">
          <span className="mono">{shortId(c.id)}</span> · {c.author.name} ·{' '}
          <span title={absoluteTime(c.author.time)}>{formatTime(c.author.time, relative)}</span>
        </span>
        {entry.status === 'renamed' && entry.oldPath ? (
          <span className="history-row-rename">
            {t('repo.history.renamedFrom', { path: entry.oldPath })}
          </span>
        ) : (
          entry.path !== file && <span className="history-row-rename">{entry.path}</span>
        )}
      </span>
      <StatusLetter status={entry.status} />
    </button>
  );
});

export function FileHistoryView({ path, file }: { path: string; file: string }) {
  const t = useT();
  const relative = useSettings((s) => s.relativeDates);
  const [follow, setFollow] = useState(true);
  const [state, setState] = useState<{
    follow: boolean;
    entries: FileCommit[];
    next: number | null;
    nextPath: string;
    loading: boolean;
    error: string | null;
  }>({ follow: true, entries: [], next: 0, nextPath: file, loading: false, error: null });
  const [picked, setPicked] = useState<FileCommit | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);

  const load = useCallback(
    (from: number, fromPath: string, reset: boolean) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setState((s) => ({ ...s, loading: true }));
      backend.fileHistory(path, fromPath, from, PAGE, follow).then(
        (page) => {
          loadingRef.current = false;
          setState((s) => ({
            follow,
            entries: reset ? page.entries : [...s.entries, ...page.entries],
            next: page.next,
            nextPath: page.nextPath,
            loading: false,
            error: null,
          }));
          if (reset) setPicked(page.entries[0] ?? null);
        },
        (e) => {
          loadingRef.current = false;
          setState((s) => ({ ...s, loading: false, error: errorText(e) }));
        },
      );
    },
    [path, follow],
  );
  // Première page, et de nouveau quand le suivi des renommages change.
  useEffect(() => {
    load(0, file, true);
  }, [load, file]);

  const entries = state.entries;
  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 58,
    overscan: 12,
  });
  // Suite de l'historique à l'approche du bas.
  const last = virtualizer.getVirtualItems().at(-1)?.index ?? 0;
  useEffect(() => {
    if (state.next !== null && !state.loading && entries.length && last >= entries.length - 10)
      load(state.next, state.nextPath, false);
  }, [last, entries.length, state.next, state.nextPath, state.loading, load]);

  const onPick = useCallback((entry: FileCommit) => setPicked(entry), []);
  const { dir, file: name } = splitPath(file);

  return (
    <div className="diff file-history">
      <div className="diff-header">
        <button
          type="button"
          className="icon-btn"
          title={t('repo.diff.back')}
          onClick={() => back(path)}
        >
          <ArrowLeft size={17} />
        </button>
        <History size={16} className="faint" />
        <div className="diff-title">
          <span className="file-name">{name}</span>
          <span className="file-dir">{dir}</span>
        </div>
        <span className="badge neutral">
          {state.next === null
            ? t('repo.history.count', { count: entries.length })
            : t('repo.history.countMore', { count: entries.length })}
        </span>
        <span className="grow" />
        <Toggle
          on={follow}
          onChange={setFollow}
          icon={<StepBack size={14} />}
          label={t('repo.history.follow')}
          tip={t('repo.history.followHint')}
        />
        <button
          type="button"
          className="btn small"
          onClick={() => useRepos.getState().setView(path, { kind: 'blame', file, rev: null })}
        >
          <FileClock size={14} /> {t('repo.history.blame')}
        </button>
      </div>
      {state.error ? (
        <Empty icon={<History size={36} />} title={t('repo.history.unavailable')}>
          {state.error}
        </Empty>
      ) : !entries.length ? (
        state.loading || state.next !== null ? (
          <div className="details-loading">
            <Spinner />
          </div>
        ) : (
          <Empty icon={<History size={36} />} title={t('repo.history.empty')}>
            {t('repo.history.emptyHint')}
          </Empty>
        )
      ) : (
        <div className="file-history-body">
          <div className="file-history-list" ref={listRef}>
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((v) => {
                const entry = entries[v.index];
                return (
                  <div
                    key={entry.commit.id}
                    data-index={v.index}
                    ref={virtualizer.measureElement}
                    className="history-item"
                    style={{ transform: `translateY(${v.start}px)` }}
                  >
                    <HistoryRow
                      entry={entry}
                      file={file}
                      active={picked?.commit.id === entry.commit.id}
                      relative={relative}
                      onPick={onPick}
                    />
                  </div>
                );
              })}
            </div>
            {state.loading && (
              <div className="history-more faint">
                <Spinner size={12} /> {t('repo.history.loading')}
              </div>
            )}
          </div>
          <div className="file-history-diff">
            {picked && (
              <>
                <CommitCard
                  key={`card-${picked.commit.id}`}
                  path={path}
                  commit={picked.commit}
                  file={picked.path}
                  onBlameBefore={() =>
                    useRepos.getState().setView(path, {
                      kind: 'blame',
                      file: picked.path,
                      rev: picked.commit.id,
                    })
                  }
                />
                <DiffView
                  key={`diff-${picked.commit.id}`}
                  embedded
                  path={path}
                  target={{ kind: 'commit', id: picked.commit.id, path: picked.path }}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
