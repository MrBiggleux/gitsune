import { maxColumns } from '../../../lib/diffWidth';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Check,
  ChevronRight,
  Columns2,
  FileDiff,
  FileWarning,
  Folder,
  FolderOpen,
  MessageSquare,
  Pilcrow,
  Plus,
  Rows3,
  Search,
  Space,
  Sparkles,
  WrapText,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useWidthRef } from '../../../hooks/useWidth';
import { useT } from '../../../i18n';
import type { Token } from '../../../lib/highlight';
import { useHighlighter } from '../../../lib/highlight/lazy';
import { revealWhitespace } from '../../../lib/highlight/tokens';
import { buildFileTree, visibleRows } from '../../../lib/fileTree';
import {
  commentableLines,
  ignoreWhitespace,
  pairedFrom,
  lineKey,
  lineLabel,
  lineTarget,
  parsePatch,
  threadsByLine,
  type AiFinding,
  type LineTarget,
} from '../../../lib/prReview';
import type {
  DiffLine,
  DiffSide,
  FileViewed,
  Hunk,
  PrDetail,
  PrFile,
  PrThread,
} from '../../../lib/types';
import { PANELS, useLayout } from '../../../store/layout';
import { reviewKey, usePrReview, type PendingComment } from '../../../store/prReview';
import { useReviewViewed, viewedStates } from '../../../store/reviewViewed';
import { useSettings } from '../../../store/settings';
import { Splitter } from '../../Splitter';
import { lineText, type Mark, type Match } from '../../../lib/diffSearch';
import { shortcutText } from '../../../lib/shortcuts';
import { DiffSearchBar } from '../DiffSearch';
import { useDiffSearch } from '../../../hooks/useDiffSearch';
import { pairDiffLines } from '../../../lib/diffPairs';
import { Segmented, Spinner } from '../../ui';
import { Code, Toggle } from '../CodeParts';
import { FileIcon, FileViewToggle } from '../FileList';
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
  | {
      kind: 'file';
      key: string;
      file: PrFile;
      collapsed: boolean;
      open: number;
      viewed: FileViewed;
    }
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
  | {
      /** Côte à côte : ancienne version à gauche, nouvelle à droite. */
      kind: 'pair';
      key: string;
      path: string;
      left: DiffLine | null;
      right: DiffLine | null;
      leftTokens: Token[] | undefined;
      rightTokens: Token[] | undefined;
      leftTarget: LineTarget | null;
      rightTarget: LineTarget | null;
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
  const ignoreWs = useSettings((s) => s.ignoreWhitespace);
  const showWs = useSettings((s) => s.showWhitespace);
  // Unifié ou côte à côte, retour à la ligne : mêmes réglages que la vue de diff.
  const mode = useSettings((s) => s.diffMode);
  const wrap = useSettings((s) => s.diffWrap);
  const highlighter = useHighlighter(syntax);
  // Fichiers repliés ou dépliés à la main ; sinon, un fichier vu est replié.
  const [folded, setFolded] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [composer, setComposer] = useState<Composer | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // État « vu » : chez l'hébergeur (GitHub), sinon mémorisé sur ce poste.
  const localViewed = useReviewViewed((s) => s.prs[reviewKey(path, number)]?.files);
  const viewed = useMemo(
    () => viewedStates(detail.files, localViewed),
    [detail.files, localViewed],
  );
  const isCollapsed = useCallback(
    (file: string) => folded.get(file) ?? viewed.get(file) === 'viewed',
    [folded, viewed],
  );
  // Liste des fichiers : largeur choisie au séparateur, bornée pour garder de la place au diff.
  const [paneRef, paneWidth] = useWidthRef<HTMLDivElement>();
  const sidePreferred = useLayout((s) => s.sizes.reviewFiles);
  const sideMax = paneWidth > 0 ? Math.max(PANELS.reviewFiles.min, paneWidth - 320) : undefined;
  const sideWidth = sideMax === undefined ? sidePreferred : Math.min(sidePreferred, sideMax);

  // Astuce React : les étapes coûteuses sont mémorisées séparément ; ajouter un commentaire
  // ne relit ni ne recolore les patchs.
  const raw = useMemo(
    () => detail.files.map((file) => ({ file, hunks: file.patch ? parsePatch(file.patch) : null })),
    [detail.files],
  );
  // Coloration sur les lignes lues (symboles invisibles en plus si demandé) : changer
  // l'option « espaces ignorés » ou ajouter un commentaire ne recolore rien.
  const tokens = useMemo(() => {
    const map = new Map<DiffLine, Token[]>();
    if (!highlighter && !showWs) return map;
    for (const { file, hunks } of raw) {
      const language = highlighter?.languageOf(file.path) ?? null;
      for (const hunk of hunks ?? []) {
        const lines = highlighter
          ? highlighter.highlightHunk(hunk as Hunk, language)
          : hunk.lines.map((l) => [{ text: l.text, cls: '' }]);
        hunk.lines.forEach((line, i) =>
          map.set(line, showWs ? revealWhitespace(lines[i]) : lines[i]),
        );
      }
    }
    return map;
  }, [raw, highlighter, showWs]);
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
  // Espaces ignorés (comme `git diff -w`) : les lignes supprimées qui portent un fil, un
  // commentaire ou une remarque restent visibles.
  const parsed = useMemo(() => {
    if (!ignoreWs) return raw;
    const anchored = new Set(
      [...detail.threads, ...pending, ...located].flatMap((a) =>
        a.path && a.line && a.side === 'left' ? [lineKey(a.path, 'left', a.line)] : [],
      ),
    );
    return raw.map(({ file, hunks }) => ({
      file,
      hunks: hunks
        ? ignoreWhitespace(
            hunks,
            (l) =>
              l.kind === 'del' &&
              l.oldNo !== null &&
              anchored.has(lineKey(file.path, 'left', l.oldNo)),
          )
        : null,
    }));
  }, [raw, ignoreWs, detail.threads, pending, located]);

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
      const closed = isCollapsed(file.path);
      const open = detail.threads.filter((th) => th.path === file.path && !th.resolved).length;
      const state = viewed.get(file.path) ?? 'unviewed';
      out.push({
        kind: 'file',
        key: `f:${file.path}`,
        file,
        collapsed: closed,
        open,
        viewed: state,
      });
      if (closed) continue;
      const stale = outdated.filter((th) => th.path === file.path);
      if (stale.length) out.push({ kind: 'threads', key: `o:${file.path}`, threads: stale });
      if (!hunks) {
        out.push({ kind: 'nopatch', key: `n:${file.path}`, file });
        continue;
      }
      const tokensOf = (line: DiffLine) =>
        tokens.get(line) ?? tokens.get(pairedFrom.get(line) ?? line);
      // Fils, commentaires en attente, remarques et formulaire ouvert d'une ligne, sous elle.
      const attach = (target: LineTarget | null) => {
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
      };
      // Ligne de contexte : un fil posé côté ancienne version (côte à côte chez l'hébergeur)
      // est montré aussi.
      const contextLeft = (line: DiffLine | null): LineTarget | null =>
        line?.kind === 'context' && line.oldNo !== null
          ? { side: 'left', line: line.oldNo, other: line.newNo }
          : null;
      const attachContextLeft = (line: DiffLine | null) => {
        const left = contextLeft(line);
        if (!left) return;
        const where = lineKey(file.path, 'left', left.line);
        const threads = byLine.get(where);
        if (threads) out.push({ kind: 'threads', key: `t:${where}`, threads });
      };
      hunks.forEach((hunk, h) => {
        out.push({ kind: 'hunk', key: `h:${file.path}:${h}`, header: hunk.header });
        if (mode === 'split') {
          pairDiffLines(hunk.lines).forEach(({ left, right }, i) => {
            // Ligne de contexte (la même des deux côtés) : commentée depuis la droite.
            const leftTarget = left && left !== right ? lineTarget(left) : null;
            const rightTarget = right ? lineTarget(right) : null;
            out.push({
              kind: 'pair',
              key: `l:${file.path}:${h}:${i}`,
              path: file.path,
              left,
              right,
              leftTokens: left ? tokensOf(left) : undefined,
              rightTokens: right ? tokensOf(right) : undefined,
              leftTarget,
              rightTarget,
            });
            attach(leftTarget);
            attach(rightTarget);
            attachContextLeft(right);
          });
          return;
        }
        hunk.lines.forEach((line, i) => {
          const target = lineTarget(line);
          const key = `l:${file.path}:${h}:${i}`;
          out.push({ kind: 'line', key, path: file.path, line, tokens: tokensOf(line), target });
          attach(target);
          attachContextLeft(line);
        });
      });
    }
    return out;
  }, [
    parsed,
    tokens,
    isCollapsed,
    viewed,
    detail.threads,
    outdated,
    byLine,
    pending,
    located,
    composer,
    mode,
  ]);

  // Recherche (Ctrl+F) dans tous les fichiers, même repliés : la correspondance choisie
  // déplie son fichier, puis la vue défile jusqu'à elle (une fois les lignes recalculées).
  const viewRef = useRef<HTMLDivElement>(null);
  const { searchLines, fileOf } = useMemo(() => {
    const file = new Map<DiffLine, string>();
    for (const { file: f, hunks } of parsed)
      for (const hunk of hunks ?? []) for (const line of hunk.lines) file.set(line, f.path);
    return { searchLines: [...file.keys()], fileOf: file };
  }, [parsed]);
  const [found, setFound] = useState<{ line: DiffLine; nonce: number } | null>(null);
  const search = useDiffSearch(
    searchLines,
    lineText,
    (match: Match<DiffLine>) => {
      const file = fileOf.get(match.line);
      if (file && collapsedRef.current(file)) fold(file, false);
      setFound({ line: match.line, nonce: Date.now() });
    },
    viewRef,
  );

  // Sans retour à la ligne : toutes les lignes (et les fichiers ouverts) prennent la largeur
  // de la plus longue ; en-têtes, blocs et commentaires restent à gauche (CSS sticky).
  const columns = useMemo(
    () =>
      maxColumns(
        rows.flatMap((row) =>
          row.kind === 'line'
            ? [row.line.text]
            : row.kind === 'pair'
              ? [row.left?.text ?? '', row.right?.text ?? '']
              : [],
        ),
      ),
    [rows],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => {
      const kind = rows[i].kind;
      return kind === 'line' || kind === 'pair'
        ? 20
        : kind === 'file'
          ? 38
          : kind === 'hunk'
            ? 28
            : 120;
    },
    getItemKey: (i) => rows[i].key,
    overscan: 24,
  });

  // Ligne demandée (depuis la conversation) : son fichier déplié, puis défilement.
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => {
      const hits = (target: LineTarget | null) =>
        target?.side === focus.side && target.line === focus.line;
      const index = rows.findIndex(
        (r) =>
          (r.kind === 'line' && r.path === focus.path && hits(r.target)) ||
          (r.kind === 'pair' &&
            r.path === focus.path &&
            (hits(r.leftTarget) || hits(r.rightTarget))),
      );
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'center' });
    });
    return () => cancelAnimationFrame(frame);
    // Astuce React : seul `focus` déclenche le défilement, pas chaque nouvelle liste de lignes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  useEffect(() => {
    if (!found) return;
    const frame = requestAnimationFrame(() => {
      const index = rows.findIndex(
        (r) =>
          (r.kind === 'line' && r.line === found.line) ||
          (r.kind === 'pair' && (r.left === found.line || r.right === found.line)),
      );
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'center' });
    });
    return () => cancelAnimationFrame(frame);
    // Astuce React : relancé quand la cible change ou que son fichier vient d'être déplié.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, rows]);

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
  const fold = (file: string, value: boolean) =>
    setFolded((current) => new Map(current).set(file, value));
  // Astuce React : la ref garde la dernière fonction `isCollapsed` sans changer l'identité de
  // `toggleFile` : les en-têtes (`memo`) ne se redessinent pas à chaque changement.
  const collapsedRef = useRef(isCollapsed);
  useEffect(() => {
    collapsedRef.current = isCollapsed;
  }, [isCollapsed]);
  const toggleFile = useCallback((file: string) => fold(file, !collapsedRef.current(file)), []);
  // Vu : replié (comme GitHub et Azure DevOps) ; plus vu : déplié.
  const markViewed = useCallback(
    (file: string, value: boolean) => {
      fold(file, value);
      void usePrReview.getState().setViewed(path, number, file, value);
    },
    [path, number],
  );
  const showFile = (file: string) => {
    fold(file, false);
    requestAnimationFrame(() => {
      const index = rows.findIndex((r) => r.kind === 'file' && r.file.path === file);
      if (index >= 0) virtualizer.scrollToIndex(index, { align: 'start' });
    });
  };

  const counts = useMemo(() => {
    const map: FileCounts = new Map();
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

  const seen = useMemo(() => [...viewed.values()].filter((v) => v === 'viewed').length, [viewed]);
  const total = detail.files.length;

  return (
    <div
      className="review-files"
      ref={(el) => {
        paneRef(el);
        viewRef.current = el;
      }}
      style={{ '--review-files-width': `${sideWidth}px` } as CSSProperties}
    >
      <aside className="review-files-side">
        <div className="review-file-tools">
          <FileViewToggle />
          <Segmented<'unified' | 'split'>
            value={mode}
            onChange={(m) => useSettings.getState().set({ diffMode: m })}
            options={[
              { value: 'unified', label: <Rows3 size={14} />, title: t('repo.diff.unified') },
              { value: 'split', label: <Columns2 size={14} />, title: t('repo.diff.split') },
            ]}
          />
          <span
            className="review-viewed-count"
            title={t('review.files.viewedProgress', { n: seen, total })}
          >
            <Check size={12} /> {seen}/{total}
          </span>
          <span className="grow" />
          <Toggle
            on={ignoreWs}
            onChange={(v) => useSettings.getState().set({ ignoreWhitespace: v })}
            icon={<Space size={14} />}
            label={t('repo.diff.ignoreWhitespace')}
            tip={t('repo.diff.ignoreWhitespaceHint')}
            iconOnly
          />
          <Toggle
            on={showWs}
            onChange={(v) => useSettings.getState().set({ showWhitespace: v })}
            icon={<Pilcrow size={14} />}
            label={t('repo.diff.showWhitespace')}
            tip={t('repo.diff.showWhitespaceHint')}
            iconOnly
          />
          <Toggle
            on={wrap}
            onChange={(v) => useSettings.getState().set({ diffWrap: v })}
            icon={<WrapText size={14} />}
            label={t('repo.diff.wrap')}
            tip={t('repo.diff.wrapHint')}
            iconOnly
          />
          <Toggle
            on={search.open}
            onChange={(v) => (v ? search.show() : search.close())}
            icon={<Search size={14} />}
            label={t('repo.diff.search.title')}
            tip={`${t('repo.diff.search.title')} (${shortcutText('find', t)})`}
            iconOnly
          />
          <span
            className="review-viewed-bar"
            style={{ transform: `scaleX(${total ? seen / total : 0})` }}
          />
        </div>
        <ReviewFileNav files={detail.files} counts={counts} viewed={viewed} onShow={showFile} />
      </aside>
      <Splitter panel="reviewFiles" edge="end" max={sideMax} current={sideWidth} />
      <div className="review-diff-col">
        <DiffSearchBar search={search} />
        <div className={`review-diff diff-scroll ${mode}${wrap ? ' wrap' : ''}`} ref={scrollRef}>
          <div
            style={
              {
                height: virtualizer.getTotalSize(),
                position: 'relative',
                '--cols': columns,
              } as React.CSSProperties
            }
          >
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className={`review-row${row.kind === 'line' || row.kind === 'pair' ? ' code-row' : ''}`}
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {row.kind === 'file' ? (
                    <FileHeader
                      file={row.file}
                      collapsed={row.collapsed}
                      open={row.open}
                      viewed={row.viewed}
                      synced={!!detail.features.viewedSync}
                      onToggle={toggleFile}
                      onViewed={markViewed}
                    />
                  ) : row.kind === 'nopatch' ? (
                    <NoPatch
                      path={path}
                      number={number}
                      file={row.file}
                      missing={detail.missingCommits}
                      canLoad={!!detail.baseSha}
                    />
                  ) : row.kind === 'hunk' ? (
                    <div className="diff-hunk review-hunk mono">{row.header}</div>
                  ) : row.kind === 'pair' ? (
                    <div className="diff-pair">
                      {(['left', 'right'] as const).map((side) => {
                        const line = side === 'left' ? row.left : row.right;
                        const target = side === 'left' ? row.leftTarget : row.rightTarget;
                        return (
                          <ReviewLine
                            key={side}
                            half={side === 'left' ? 'old' : 'new'}
                            path={row.path}
                            line={line}
                            tokens={side === 'left' ? row.leftTokens : row.rightTokens}
                            target={detail.features.lineComments ? target : null}
                            eol={showWs}
                            marks={line ? search.marks.get(line) : undefined}
                            current={line ? search.currentMarkOf(line) : null}
                            composing={
                              !!composer &&
                              composer.path === row.path &&
                              !!target &&
                              composer.side === target.side &&
                              target.line >= (composer.startLine ?? composer.line) &&
                              target.line <= composer.line
                            }
                            onAdd={addComment}
                          />
                        );
                      })}
                    </div>
                  ) : row.kind === 'line' ? (
                    <ReviewLine
                      path={row.path}
                      line={row.line}
                      tokens={row.tokens}
                      target={detail.features.lineComments ? row.target : null}
                      eol={showWs}
                      marks={search.marks.get(row.line)}
                      current={search.currentMarkOf(row.line)}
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
    </div>
  );
}

type FileCounts = Map<string, { threads: number; findings: number; pending: number }>;

/** Remarques de l'IA et fils (ouverts ou en attente) d'un fichier ou d'un dossier. */
function CountBadges({ findings, threads }: { findings: number; threads: number }) {
  const t = useT();
  return (
    <>
      {findings > 0 && (
        <span className="review-count ai" title={t('review.files.findings')}>
          <Sparkles size={10} /> {findings}
        </span>
      )}
      {threads > 0 && (
        <span className="review-count" title={t('review.files.threads')}>
          <MessageSquare size={10} /> {threads}
        </span>
      )}
    </>
  );
}

/**
 * Fichiers de la PR à gauche : à plat (nom, dossier atténué) ou en arborescence (dossiers
 * repliables, totaux et remarques par dossier), selon le réglage commun `fileView`. Un clic
 * fait défiler le diff jusqu'au fichier.
 */
function ReviewFileNav({
  files,
  counts,
  viewed,
  onShow,
}: {
  files: PrFile[];
  counts: FileCounts;
  viewed: ReadonlyMap<string, FileViewed>;
  onShow: (path: string) => void;
}) {
  const t = useT();
  const view = useSettings((s) => s.fileView);
  const icons = useSettings((s) => s.fileIcons);
  const tree = useMemo(() => (view === 'tree' ? buildFileTree(files) : []), [files, view]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => visibleRows(tree, closed), [tree, closed]);
  const total = (paths: PrFile[]) =>
    paths.reduce(
      (sum, f) => {
        const c = counts.get(f.path);
        return {
          findings: sum.findings + (c?.findings ?? 0),
          threads: sum.threads + (c?.threads ?? 0) + (c?.pending ?? 0),
        };
      },
      { findings: 0, threads: 0 },
    );
  const fileButton = (file: PrFile, name: string, depth: number | null) => {
    const own = total([file]);
    const state = viewed.get(file.path);
    return (
      <button
        key={file.path}
        type="button"
        className={`review-file-item${state === 'viewed' ? ' viewed' : ''}`}
        style={depth === null ? undefined : { paddingLeft: 10 + depth * 14 }}
        title={file.path}
        onClick={() => onShow(file.path)}
      >
        <span className={`review-status ${file.status}`}>{STATUS[file.status] ?? 'M'}</span>
        {icons && <FileIcon path={file.path} />}
        <span className="review-file-name ellipsis">
          {name}
          {depth === null && (
            <span className="faint"> {file.path.slice(0, -(name.length || 0))}</span>
          )}
        </span>
        {state === 'dismissed' && (
          <span className="review-dismissed-dot" title={t('review.files.dismissedHint')} />
        )}
        <CountBadges {...own} />
        {hasStats(file) && (
          <span className="file-stats">
            <span className="add">+{file.additions}</span>
            <span className="del">−{file.deletions}</span>
          </span>
        )}
      </button>
    );
  };
  return (
    <nav
      className={`review-file-list${view === 'tree' ? ' tree' : ''}`}
      aria-label={t('review.files.list')}
    >
      {view !== 'tree'
        ? files.map((file) => fileButton(file, file.path.split('/').pop() ?? file.path, null))
        : rows.map(({ node, depth }) => {
            if (node.kind === 'file') return fileButton(node.file, node.name, depth);
            const open = !closed.has(node.path);
            const allSeen = node.files.every((f) => viewed.get(f.path) === 'viewed');
            return (
              <button
                key={`d:${node.path}`}
                type="button"
                className={`review-file-item dir${allSeen ? ' viewed' : ''}`}
                style={{ paddingLeft: 6 + depth * 14 }}
                title={node.path}
                aria-expanded={open}
                onClick={() =>
                  setClosed((c) => {
                    const next = new Set(c);
                    if (next.has(node.path)) next.delete(node.path);
                    else next.add(node.path);
                    return next;
                  })
                }
              >
                <ChevronRight size={13} className={`tree-chevron${open ? ' open' : ''}`} />
                {open ? (
                  <FolderOpen size={14} className={`tree-folder${icons ? ' colored' : ''}`} />
                ) : (
                  <Folder size={14} className={`tree-folder${icons ? ' colored' : ''}`} />
                )}
                <span className="review-file-name ellipsis">
                  {node.name}
                  <span className="tree-count">{node.files.length}</span>
                </span>
                <CountBadges {...total(node.files)} />
                <span className="file-stats">
                  <span className="add">+{node.additions}</span>
                  <span className="del">−{node.deletions}</span>
                </span>
              </button>
            );
          })}
    </nav>
  );
}

const FileHeader = memo(function FileHeader({
  file,
  collapsed,
  open,
  viewed,
  synced,
  onToggle,
  onViewed,
}: {
  file: PrFile;
  collapsed: boolean;
  open: number;
  viewed: FileViewed;
  /** État « vu » gardé par l'hébergeur (sinon : sur ce poste). */
  synced: boolean;
  onToggle: (path: string) => void;
  onViewed: (path: string, viewed: boolean) => void;
}) {
  const t = useT();
  const seen = viewed === 'viewed';
  return (
    <div className={`review-file-head${collapsed ? ' collapsed' : ''}${seen ? ' viewed' : ''}`}>
      <button
        type="button"
        className="review-file-toggle"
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
        {viewed === 'dismissed' && (
          <span className="badge warn" title={t('review.files.dismissedHint')}>
            {t('review.files.dismissed')}
          </span>
        )}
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
      <label
        className={`review-viewed${seen ? ' on' : ''}`}
        title={
          synced
            ? t('review.files.viewedHint')
            : `${t('review.files.viewedHint')}\n${t('review.files.viewedLocal')}`
        }
      >
        <input
          type="checkbox"
          checked={seen}
          onChange={(e) => onViewed(file.path, e.target.checked)}
        />
        {t('review.files.viewed')}
      </label>
    </div>
  );
});

/**
 * Fichier sans diff : binaire, ou trop gros pour l'hébergeur (GitHub omet alors le patch) ;
 * le diff peut être calculé dans la copie locale, à la demande.
 */
function NoPatch({
  path,
  number,
  file,
  missing,
  canLoad,
}: {
  path: string;
  number: number;
  file: PrFile;
  missing: boolean;
  canLoad: boolean;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (missing)
    return (
      <div className="review-nopatch faint">
        <FileWarning size={14} /> {t('review.files.noLocalDiff')}
      </div>
    );
  if (file.localPatch === 'binary')
    return (
      <div className="review-nopatch faint">
        <FileWarning size={14} /> {t('review.files.binary')}
      </div>
    );
  return (
    <div className="review-nopatch faint">
      <FileWarning size={14} /> {t('review.files.noPatch')}
      {canLoad && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          title={t('review.files.loadPatchHint')}
          onClick={async () => {
            setBusy(true);
            await usePrReview.getState().loadPatch(path, number, file.path);
            setBusy(false);
          }}
        >
          {busy ? <Spinner size={12} /> : <FileDiff size={13} />} {t('review.files.loadPatch')}
        </button>
      )}
    </div>
  );
}

/** « +0 −0 » sans patch n'apprend rien (fichier binaire, diff Azure pas encore calculé). */
const hasStats = (file: PrFile) => file.patch !== null || file.additions + file.deletions > 0;

/** Ligne du diff (astuce React : `memo` + props stables, seules les lignes touchées se redessinent). */
const ReviewLine = memo(function ReviewLine({
  half,
  path,
  line,
  tokens,
  target,
  eol,
  marks,
  current,
  composing,
  onAdd,
}: {
  /** Côte à côte : moitié gauche (ancienne version) ou droite ; absent : diff unifié. */
  half?: 'old' | 'new';
  path: string;
  /** `null` : case vide d'une moitié (ligne ajoutée ou supprimée en face). */
  line: DiffLine | null;
  tokens: Token[] | undefined;
  target: LineTarget | null;
  /** Fin de ligne visible (symboles invisibles). */
  eol: boolean;
  /** Correspondances de la recherche, et la courante. */
  marks: Mark[] | undefined;
  current: number | null;
  composing: boolean;
  onAdd: (path: string, target: LineTarget, extend: boolean) => void;
}) {
  const t = useT();
  if (!line) return <div className="diff-line blank" />;
  return (
    <div className={`diff-line ${line.kind}${composing ? ' composing' : ''}`}>
      {half !== 'new' && <span className="ln">{line.oldNo ?? ''}</span>}
      {half !== 'old' && <span className="ln">{line.newNo ?? ''}</span>}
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
      <Code tokens={tokens} fallback={line.text} eol={eol} marks={marks} current={current} />
    </div>
  );
});
