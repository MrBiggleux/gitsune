import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronRight, FileWarning, MessageSquare, Plus, Sparkles } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../../i18n';
import type { Token } from '../../../lib/highlight';
import { useHighlighter } from '../../../lib/highlight/lazy';
import {
  commentableLines,
  lineKey,
  lineLabel,
  lineTarget,
  parsePatch,
  threadsByLine,
  type AiFinding,
  type LineTarget,
} from '../../../lib/prReview';
import type { DiffLine, DiffSide, Hunk, PrDetail, PrFile, PrThread } from '../../../lib/types';
import { usePrReview, type PendingComment } from '../../../store/prReview';
import { useSettings } from '../../../store/settings';
import { Code } from '../CodeParts';
import { CommentEditor, FindingCard, PendingCard, ThreadCard } from './ReviewParts';

/** Ligne visée par le formulaire de commentaire ouvert (`startLine` : début d'une plage). */
interface Composer {
  path: string;
  side: DiffSide;
  line: number;
  startLine: number | null;
  /** Numéro de la dernière ligne de l'autre côté (ligne de contexte). */
  other: number | null;
}

/** Ligne du diff à afficher (fil de la conversation, remarque) : défilement jusqu'à elle. */
export interface FocusLine {
  path: string;
  side: DiffSide;
  line: number;
  /** Change à chaque demande, même pour la même ligne. */
  nonce: number;
}

type Row =
  | { kind: 'file'; key: string; file: PrFile; collapsed: boolean; open: number }
  | { kind: 'nopatch'; key: string; file: PrFile }
  | { kind: 'hunk'; key: string; header: string }
  | {
      kind: 'line';
      key: string;
      path: string;
      line: DiffLine;
      tokens: Token[] | undefined;
      target: LineTarget | null;
    }
  | { kind: 'threads'; key: string; threads: PrThread[] }
  | { kind: 'pending'; key: string; comment: PendingComment }
  | { kind: 'finding'; key: string; finding: AiFinding }
  | { kind: 'composer'; key: string; composer: Composer };

const STATUS: Record<string, string> = {
  added: 'A',
  removed: 'D',
  modified: 'M',
  renamed: 'R',
  copied: 'C',
  changed: 'M',
};

/**
 * Fichiers d'une PR : liste à gauche, diff de tous les fichiers à droite (virtualisé :
 * fluide même sur une très grosse PR), avec les fils de discussion, les commentaires en
 * attente et les remarques de l'IA à leur ligne. Le « + » d'une ligne ouvre un commentaire ;
 * Maj+clic sur un autre « + » du même fichier en fait une plage.
 */
export function PrFilesPane({
  path,
  detail,
  pending,
  findings,
  unresolvedOnly,
  focus,
}: {
  path: string;
  detail: PrDetail;
  pending: PendingComment[];
  findings: AiFinding[];
  unresolvedOnly: boolean;
  focus: FocusLine | null;
}) {
  const t = useT();
  const number = detail.number;
  const syntax = useSettings((s) => s.syntaxHighlight);
  const highlighter = useHighlighter(syntax);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [composer, setComposer] = useState<Composer | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Astuce React : les étapes coûteuses sont mémorisées séparément ; ajouter un commentaire
  // ne relit ni ne recolore les patchs.
  const parsed = useMemo(
    () => detail.files.map((file) => ({ file, hunks: file.patch ? parsePatch(file.patch) : null })),
    [detail.files],
  );
  const tokens = useMemo(() => {
    const map = new Map<DiffLine, Token[]>();
    if (!highlighter) return map;
    for (const { file, hunks } of parsed) {
      const language = highlighter.languageOf(file.path);
      for (const hunk of hunks ?? []) {
        const lines = highlighter.highlightHunk(hunk as Hunk, language);
        hunk.lines.forEach((line, i) => map.set(line, lines[i]));
      }
    }
    return map;
  }, [parsed, highlighter]);
  const visibleThreads = useMemo(
    () => (unresolvedOnly ? detail.threads.filter((th) => !th.resolved) : detail.threads),
    [detail.threads, unresolvedOnly],
  );
  const { byLine, outdated } = useMemo(() => threadsByLine(visibleThreads), [visibleThreads]);
  const commentable = useMemo(() => commentableLines(detail.files), [detail.files]);
  const located = useMemo(
    () =>
      findings.filter((f) => f.path && f.line && commentable.has(lineKey(f.path, f.side, f.line))),
    [findings, commentable],
  );

  const rows = useMemo(() => {
    const at = <T extends { path: string | null; side: DiffSide; line: number | null }>(
      items: T[],
    ) => {
      const map = new Map<string, T[]>();
      for (const item of items) {
        if (!item.path || !item.line) continue;
        const key = lineKey(item.path, item.side, item.line);
        map.set(key, [...(map.get(key) ?? []), item]);
      }
      return map;
    };
    const pendingAt = at(pending);
    const findingsAt = at(located);
    const out: Row[] = [];
    for (const { file, hunks } of parsed) {
      const isCollapsed = collapsed.has(file.path);
      const open = detail.threads.filter((th) => th.path === file.path && !th.resolved).length;
      out.push({ kind: 'file', key: `f:${file.path}`, file, collapsed: isCollapsed, open });
      if (isCollapsed) continue;
      const stale = outdated.filter((th) => th.path === file.path);
      if (stale.length) out.push({ kind: 'threads', key: `o:${file.path}`, threads: stale });
      if (!hunks) {
        out.push({ kind: 'nopatch', key: `n:${file.path}`, file });
        continue;
      }
      hunks.forEach((hunk, h) => {
        out.push({ kind: 'hunk', key: `h:${file.path}:${h}`, header: hunk.header });
        hunk.lines.forEach((line, i) => {
          const target = lineTarget(line);
          const key = `l:${file.path}:${h}:${i}`;
          out.push({ kind: 'line', key, path: file.path, line, tokens: tokens.get(line), target });
          if (!target) return;
          const where = lineKey(file.path, target.side, target.line);
          const threads = byLine.get(where);
          if (threads) out.push({ kind: 'threads', key: `t:${where}`, threads });
          for (const comment of pendingAt.get(where) ?? [])
            out.push({ kind: 'pending', key: `p:${comment.id}`, comment });
          for (const finding of findingsAt.get(where) ?? [])
            out.push({ kind: 'finding', key: `a:${finding.id}`, finding });
          if (
            composer &&
            composer.path === file.path &&
            composer.side === target.side &&
            composer.line === target.line
          )
            out.push({ kind: 'composer', key: `c:${where}`, composer });
        });
      });
    }
    return out;
  }, [parsed, tokens, collapsed, detail.threads, outdated, byLine, pending, located, composer]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => {
      const kind = rows[i].kind;
      return kind === 'line' ? 20 : kind === 'file' ? 38 : kind === 'hunk' ? 28 : 120;
    },
    getItemKey: (i) => rows[i].key,
    overscan: 24,
  });

  // Ligne demandée (depuis la conversation) : son fichier déplié, puis défilement.
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => {
      const index = rows.findIndex(
        (r) =>
          r.kind === 'line' &&
          r.path === focus.path &&
          r.target?.side === focus.side &&
          r.target.line === focus.line,
      );
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'center' });
    });
    return () => cancelAnimationFrame(frame);
    // Astuce React : seul `focus` déclenche le défilement, pas chaque nouvelle liste de lignes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  const addComment = useCallback(
    (file: string, target: LineTarget, extend: boolean) =>
      setComposer((current) =>
        extend && current && current.path === file && current.side === target.side
          ? {
              ...current,
              line: Math.max(current.line, target.line),
              startLine: Math.min(current.startLine ?? current.line, target.line),
              other: target.line > current.line ? target.other : current.other,
            }
          : {
              path: file,
              side: target.side,
              line: target.line,
              startLine: null,
              other: target.other,
            },
      ),
    [],
  );
  const toggleFile = useCallback(
    (file: string) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (next.has(file)) next.delete(file);
        else next.add(file);
        return next;
      }),
    [],
  );
  const showFile = (file: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(file);
      return next;
    });
    requestAnimationFrame(() => {
      const index = rows.findIndex((r) => r.kind === 'file' && r.file.path === file);
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'start' });
    });
  };

  const counts = useMemo(() => {
    const map = new Map<string, { threads: number; findings: number; pending: number }>();
    const bump = (file: string, field: 'threads' | 'findings' | 'pending') => {
      const entry = map.get(file) ?? { threads: 0, findings: 0, pending: 0 };
      entry[field]++;
      map.set(file, entry);
    };
    detail.threads.filter((th) => !th.resolved).forEach((th) => bump(th.path, 'threads'));
    located.forEach((f) => bump(f.path!, 'findings'));
    pending.forEach((c) => bump(c.path, 'pending'));
    return map;
  }, [detail.threads, located, pending]);

  return (
    <div className="review-files">
      <nav className="review-file-list" aria-label={t('review.files.list')}>
        {detail.files.map((file) => {
          const count = counts.get(file.path);
          const name = file.path.split('/').pop();
          return (
            <button
              key={file.path}
              type="button"
              className="review-file-item"
              title={file.path}
              onClick={() => showFile(file.path)}
            >
              <span className={`review-status ${file.status}`}>{STATUS[file.status] ?? 'M'}</span>
              <span className="review-file-name ellipsis">
                {name}
                <span className="faint"> {file.path.slice(0, -(name?.length ?? 0))}</span>
              </span>
              {!!count?.findings && (
                <span className="review-count ai" title={t('review.files.findings')}>
                  <Sparkles size={10} /> {count.findings}
                </span>
              )}
              {!!(count?.threads || count?.pending) && (
                <span className="review-count" title={t('review.files.threads')}>
                  <MessageSquare size={10} /> {(count?.threads ?? 0) + (count?.pending ?? 0)}
                </span>
              )}
              {hasStats(file) && (
                <span className="file-stats">
                  <span className="add">+{file.additions}</span>
                  <span className="del">−{file.deletions}</span>
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <div className="review-diff diff-scroll" ref={scrollRef}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return (
              <div
                key={item.key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                className="review-row"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                {row.kind === 'file' ? (
                  <FileHeader
                    file={row.file}
                    collapsed={row.collapsed}
                    open={row.open}
                    onToggle={toggleFile}
                  />
                ) : row.kind === 'nopatch' ? (
                  <div className="review-nopatch faint">
                    <FileWarning size={14} />{' '}
                    {t(detail.missingCommits ? 'review.files.noLocalDiff' : 'review.files.noPatch')}
                  </div>
                ) : row.kind === 'hunk' ? (
                  <div className="diff-hunk review-hunk mono">{row.header}</div>
                ) : row.kind === 'line' ? (
                  <ReviewLine
                    path={row.path}
                    line={row.line}
                    tokens={row.tokens}
                    target={detail.features.lineComments ? row.target : null}
                    composing={
                      !!composer &&
                      composer.path === row.path &&
                      !!row.target &&
                      composer.side === row.target.side &&
                      row.target.line >= (composer.startLine ?? composer.line) &&
                      row.target.line <= composer.line
                    }
                    onAdd={addComment}
                  />
                ) : (
                  <div className="review-inline">
                    {row.kind === 'threads' ? (
                      row.threads.map((thread) => (
                        <ThreadCard
                          key={thread.id}
                          path={path}
                          number={number}
                          thread={thread}
                          canResolve={detail.features.resolveThreads}
                          showLocation={thread.line === null}
                        />
                      ))
                    ) : row.kind === 'pending' ? (
                      <PendingCard path={path} number={number} comment={row.comment} />
                    ) : row.kind === 'finding' ? (
                      <FindingCard path={path} number={number} finding={row.finding} located />
                    ) : (
                      <div className="review-composer">
                        <div className="review-composer-title faint">
                          {t('review.composer.title', {
                            where: lineLabel(
                              t,
                              row.composer.line,
                              row.composer.startLine,
                              row.composer.side,
                            ),
                          })}
                          {!row.composer.startLine && (
                            <span className="review-editor-hint">
                              {' '}
                              · {t('review.composer.rangeHint')}
                            </span>
                          )}
                        </div>
                        <CommentEditor
                          placeholder={t('review.composer.placeholder')}
                          submitLabel={t('review.composer.add')}
                          onSubmit={(body) => {
                            usePrReview.getState().addPending(path, number, {
                              path: row.composer.path,
                              line: row.composer.line,
                              startLine: row.composer.startLine,
                              side: row.composer.side,
                              otherLine: row.composer.other,
                              body,
                            });
                            setComposer(null);
                          }}
                          onCancel={() => setComposer(null)}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const FileHeader = memo(function FileHeader({
  file,
  collapsed,
  open,
  onToggle,
}: {
  file: PrFile;
  collapsed: boolean;
  open: number;
  onToggle: (path: string) => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className={`review-file-head${collapsed ? ' collapsed' : ''}`}
      aria-expanded={!collapsed}
      onClick={() => onToggle(file.path)}
    >
      <ChevronRight size={14} className="review-chevron" />
      <span className={`review-status ${file.status}`}>{STATUS[file.status] ?? 'M'}</span>
      <span className="mono ellipsis">
        {file.previousPath ? `${file.previousPath} → ` : ''}
        {file.path}
      </span>
      <span className="grow" />
      {open > 0 && (
        <span className="badge info" title={t('review.files.openThreads')}>
          <MessageSquare size={11} /> {open}
        </span>
      )}
      {hasStats(file) && (
        <span className="file-stats">
          <span className="add">+{file.additions}</span>
          <span className="del">−{file.deletions}</span>
        </span>
      )}
    </button>
  );
});

/** « +0 −0 » sans patch n'apprend rien (fichier binaire, diff Azure pas encore calculé). */
const hasStats = (file: PrFile) => file.patch !== null || file.additions + file.deletions > 0;

/** Ligne du diff (astuce React : `memo` + props stables, seules les lignes touchées se redessinent). */
const ReviewLine = memo(function ReviewLine({
  path,
  line,
  tokens,
  target,
  composing,
  onAdd,
}: {
  path: string;
  line: DiffLine;
  tokens: Token[] | undefined;
  target: LineTarget | null;
  composing: boolean;
  onAdd: (path: string, target: LineTarget, extend: boolean) => void;
}) {
  const t = useT();
  return (
    <div className={`diff-line ${line.kind}${composing ? ' composing' : ''}`}>
      <span className="ln">{line.oldNo ?? ''}</span>
      <span className="ln">{line.newNo ?? ''}</span>
      <span className="sign review-sign">
        {target && (
          <button
            type="button"
            className="review-add"
            title={t('review.composer.addTitle')}
            aria-label={t('review.composer.addTitle')}
            onClick={(e) => onAdd(path, target, e.shiftKey)}
          >
            <Plus size={12} strokeWidth={3} />
          </button>
        )}
        <span className="review-sign-char">
          {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
        </span>
      </span>
      <Code tokens={tokens} fallback={line.text} eol={false} />
    </div>
  );
});
