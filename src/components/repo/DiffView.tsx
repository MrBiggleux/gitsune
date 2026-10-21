import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowLeft, Columns2, FileWarning, Minus, Plus, Rows3, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { splitPath } from '../../lib/format';
import type { DiffLine, DiffTarget, FileDiff } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { attempt, errorText } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Empty, Segmented, Spinner } from '../ui';
import { StatusLetter } from './FileList';

type Mode = 'inline' | 'split';

/** Élément affiché (une ligne de la liste virtualisée). */
type Item =
  | { kind: 'hunk'; hunk: number; header: string }
  | { kind: 'line'; line: DiffLine }
  | { kind: 'pair'; left: DiffLine | null; right: DiffLine | null };

/** Côte à côte : on aligne chaque bloc de suppressions avec les ajouts qui le suivent. */
function pairLines(lines: DiffLine[]): Item[] {
  const items: Item[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.kind === 'context' || line.kind === 'meta') {
      items.push({ kind: 'pair', left: line, right: line });
      i++;
      continue;
    }
    const dels: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (lines[i]?.kind === 'del') dels.push(lines[i++]);
    while (lines[i]?.kind === 'add') adds.push(lines[i++]);
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) {
      items.push({ kind: 'pair', left: dels[k] ?? null, right: adds[k] ?? null });
    }
  }
  return items;
}

let preferredMode: Mode = 'inline';

/** Différences d'un fichier, en ligne ou côte à côte, avec indexation bloc par bloc. */
export function DiffView({ path, target }: { path: string; target: DiffTarget }) {
  const t = useT();
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(preferredMode);
  // Les modifications du dépôt (indexation d'un bloc…) rechargent le diff.
  const status = useRepo(path)?.status;
  const scrollRef = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(target);

  useEffect(() => {
    let alive = true;
    backend.diff(path, target).then(
      (d) => alive && (setDiff(d), setError(null)),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
    // `key` résume `target` (objet recréé à chaque rendu).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, status]);

  const items = useMemo<Item[]>(() => {
    if (!diff) return [];
    return diff.hunks.flatMap((hunk, index) => [
      { kind: 'hunk' as const, hunk: index, header: hunk.header },
      ...(mode === 'split'
        ? pairLines(hunk.lines)
        : hunk.lines.map((line) => ({ kind: 'line' as const, line }))),
    ]);
  }, [diff, mode]);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i].kind === 'hunk' ? 34 : 20),
    overscan: 30,
  });

  const close = () => useRepos.getState().setView(path, { kind: 'graph' });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const workdir = target.kind === 'workdir' ? target : null;
  const { dir, file } = splitPath(target.path);

  const hunkAction = (hunk: number, action: 'stage' | 'unstage' | 'discard') => {
    if (action === 'discard') {
      confirm({
        title: t('repo.diff.discardHunkTitle'),
        message: t('repo.diff.discardHunkMessage'),
        confirm: t('repo.diff.discard'),
        danger: true,
        onConfirm: async () => {
          await attempt(t('repo.diff.discardFailed'), () =>
            backend.discardHunk(path, target.path, hunk),
          );
          await useRepos.getState().refresh(path);
        },
      });
      return;
    }
    void attempt(t('repo.diff.stageFailed'), () =>
      backend.stageHunk(path, target.path, hunk, action === 'unstage'),
    ).then(() => useRepos.getState().refresh(path));
  };

  return (
    <div className="diff">
      <div className="diff-header">
        <button type="button" className="icon-btn" title={t('repo.diff.back')} onClick={close}>
          <ArrowLeft size={17} />
        </button>
        {diff && <StatusLetter status={diff.status} />}
        <div className="diff-title">
          <span className="file-name">{file}</span>
          <span className="file-dir">
            {diff?.oldPath && diff.oldPath !== diff.path ? `${diff.oldPath} → ` : dir}
          </span>
        </div>
        {workdir && (
          <span className={`badge ${workdir.staged ? 'ok' : 'warn'}`}>
            {t(workdir.staged ? 'repo.diff.staged' : 'repo.diff.unstaged')}
          </span>
        )}
        <span className="grow" />
        {workdir &&
          (workdir.staged ? (
            <button
              type="button"
              className="btn small"
              onClick={() => void git.unstage(path, [target.path]).then(close)}
            >
              <Minus size={14} /> {t('repo.diff.unstageFile')}
            </button>
          ) : (
            <button
              type="button"
              className="btn small"
              onClick={() => void git.stage(path, [target.path]).then(close)}
            >
              <Plus size={14} /> {t('repo.diff.stageFile')}
            </button>
          ))}
        <Segmented<Mode>
          value={mode}
          onChange={(m) => {
            preferredMode = m;
            setMode(m);
          }}
          options={[
            { value: 'inline', label: <Rows3 size={14} />, title: t('repo.diff.inline') },
            { value: 'split', label: <Columns2 size={14} />, title: t('repo.diff.split') },
          ]}
        />
      </div>

      {error ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.diff.unavailable')}>
          {error}
        </Empty>
      ) : !diff ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : diff.binary ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.diff.binaryTitle')}>
          {t('repo.diff.binaryBody')}
        </Empty>
      ) : diff.tooLarge ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.diff.tooLargeTitle')}>
          {t('repo.diff.tooLargeBody')}
        </Empty>
      ) : !diff.hunks.length ? (
        <Empty title={t('repo.diff.noContentTitle')}>{t('repo.diff.noContentBody')}</Empty>
      ) : (
        <div className={`diff-scroll ${mode}`} ref={scrollRef}>
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => {
              const item = items[v.index];
              return (
                <div
                  key={v.key}
                  data-index={v.index}
                  ref={virtualizer.measureElement}
                  className="diff-item"
                  style={{ transform: `translateY(${v.start}px)` }}
                >
                  {item.kind === 'hunk' ? (
                    <div className="diff-hunk">
                      <span className="mono">{item.header}</span>
                      <span className="grow" />
                      {workdir && !workdir.staged && (
                        <>
                          <button
                            type="button"
                            className="btn small ghost"
                            onClick={() => hunkAction(item.hunk, 'discard')}
                          >
                            <Undo2 size={13} /> {t('repo.diff.discard')}
                          </button>
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => hunkAction(item.hunk, 'stage')}
                          >
                            <Plus size={13} /> {t('repo.diff.stageHunk')}
                          </button>
                        </>
                      )}
                      {workdir?.staged && (
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => hunkAction(item.hunk, 'unstage')}
                        >
                          <Minus size={13} /> {t('repo.diff.unstageHunk')}
                        </button>
                      )}
                    </div>
                  ) : item.kind === 'line' ? (
                    <div className={`diff-line ${item.line.kind}`}>
                      <span className="ln">{item.line.oldNo ?? ''}</span>
                      <span className="ln">{item.line.newNo ?? ''}</span>
                      <span className="sign">
                        {item.line.kind === 'add' ? '+' : item.line.kind === 'del' ? '−' : ' '}
                      </span>
                      <span className="code">{item.line.text}</span>
                    </div>
                  ) : (
                    <div className="diff-pair">
                      <Half line={item.left} side="old" />
                      <Half line={item.right} side="new" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function Half({ line, side }: { line: DiffLine | null; side: 'old' | 'new' }) {
  if (!line) return <div className="diff-line empty" />;
  const kind = line.kind === 'context' || line.kind === 'meta' ? line.kind : line.kind;
  return (
    <div className={`diff-line ${kind}`}>
      <span className="ln">{side === 'old' ? line.oldNo : line.newNo}</span>
      <span className="code">{line.text}</span>
    </div>
  );
}
