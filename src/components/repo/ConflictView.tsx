import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChevronsDownUp,
  CircleCheck,
  Copy,
  FileText,
  FileWarning,
  PencilLine,
  Swords,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import {
  buildResolution,
  parseConflicts,
  unresolvedCount,
  type ConflictChoice,
  type ConflictChunk,
} from '../../lib/conflict';
import { splitPath } from '../../lib/format';
import type { ConflictFile } from '../../lib/types';
import { useLayout } from '../../store/layout';
import { useRepo, useRepos } from '../../store/repos';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenu } from '../Menu';
import { Splitter } from '../Splitter';
import { Empty, Spinner } from '../ui';

/**
 * Assistant de résolution des conflits : fichiers en conflit à gauche ; pour chaque
 * conflit, les deux versions côte à côte et un choix (la nôtre, la leur, les deux…) ; le
 * résultat est modifiable à la main avant de marquer le fichier comme résolu.
 */
export function ConflictView({ path, initialFile }: { path: string; initialFile: string | null }) {
  const t = useT();
  const repo = useRepo(path);
  const [files, setFiles] = useState<ConflictFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(initialFile);
  const state = repo?.info?.state ?? 'clean';
  const filesWidth = useLayout((s) => s.sizes.conflictFiles);

  // Rechargé après chaque résolution (astuce React : un compteur dans l'état sert de
  // déclencheur pour l'effet).
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    backend.conflicts(path).then(
      (list) => {
        if (!alive) return;
        setFiles(list);
        setError(null);
        setCurrent((c) => (c && list.some((f) => f.path === c) ? c : (list[0]?.path ?? null)));
      },
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [path, version]);

  const back = () => useRepos.getState().setView(path, { kind: 'graph' });
  const file = files?.find((f) => f.path === current) ?? null;

  const resolved = (content: string | 'ours' | 'theirs') =>
    file ? resolveFile(file, content) : Promise.resolve();

  const resolveFile = async (file: ConflictFile, content: string | 'ours' | 'theirs') => {
    // Garder un côté entier écrase l'autre (et les retouches faites ici) : on confirme.
    if (content === 'ours' || content === 'theirs') {
      confirm({
        title: t('repo.conflicts.takeSideTitle', {
          label: content === 'ours' ? file.oursLabel : file.theirsLabel,
        }),
        message: t('repo.conflicts.takeSideMessage', { file: splitPath(file.path).file }),
        confirm: t('repo.conflicts.takeSideConfirm'),
        danger: true,
        onConfirm: () => apply(file, content),
      });
      return;
    }
    await apply(file, content);
  };

  const apply = async (file: ConflictFile, content: string | 'ours' | 'theirs') => {
    const ok = await attempt(t('repo.conflicts.resolveFailed'), () =>
      content === 'ours' || content === 'theirs'
        ? backend.resolveWith(path, file.path, content)
        : backend.resolveConflict(path, file.path, content),
    );
    if (ok === undefined) return;
    notify.success(t('repo.conflicts.resolvedFile', { file: splitPath(file.path).file }));
    await useRepos.getState().refresh(path);
    setVersion((v) => v + 1);
  };

  return (
    <div className="conflicts">
      <div className="conflicts-header">
        <button type="button" className="icon-btn" title={t('repo.conflicts.back')} onClick={back}>
          <ArrowLeft size={17} />
        </button>
        <Swords size={16} className="conflicts-icon" />
        <h3>{t('repo.conflicts.title')}</h3>
        <span className="grow" />
        {files && files.length > 0 && (
          <span className="badge error">
            {t('repo.conflicts.remaining', { count: files.length })}
          </span>
        )}
      </div>

      {error ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.conflicts.unavailable')}>
          {error}
        </Empty>
      ) : !files ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : files.length === 0 ? (
        <Empty
          icon={<CircleCheck size={44} className="ok-icon" />}
          title={t('repo.conflicts.allResolved')}
        >
          <p>{t('repo.conflicts.allResolvedBody')}</p>
          {state !== 'clean' && (
            <div className="row-gap">
              <button
                type="button"
                className="btn primary"
                onClick={() => void git.continueOperation(path, null)}
              >
                {t(
                  state === 'merge'
                    ? 'repo.conflicts.continueMerge'
                    : state === 'rebase'
                      ? 'repo.conflicts.continueRebase'
                      : 'repo.conflicts.continueOperation',
                )}
              </button>
              <button type="button" className="btn ghost" onClick={back}>
                {t('repo.conflicts.backToGraph')}
              </button>
            </div>
          )}
        </Empty>
      ) : (
        <div className="conflicts-body">
          <div className="conflicts-files" style={{ width: filesWidth }}>
            {files.map((f) => {
              const { dir, file: name } = splitPath(f.path);
              return (
                <button
                  key={f.path}
                  type="button"
                  className={`file-row${f.path === current ? ' selected' : ''}`}
                  onClick={() => setCurrent(f.path)}
                  onContextMenu={(e) =>
                    openMenu(e, [
                      `#${f.path}`,
                      {
                        label: t('repo.menus.resolveFile'),
                        icon: <Swords size={15} />,
                        onClick: () => setCurrent(f.path),
                      },
                      {
                        label: t('repo.menus.takeOurs'),
                        onClick: () => void resolveFile(f, 'ours'),
                      },
                      {
                        label: t('repo.menus.takeTheirs'),
                        onClick: () => void resolveFile(f, 'theirs'),
                      },
                      '-',
                      {
                        label: t('repo.menus.copyPath'),
                        icon: <Copy size={15} />,
                        onClick: () => {
                          void navigator.clipboard.writeText(f.path);
                          notify.info(t('repo.menus.copied'));
                        },
                      },
                      {
                        label: t('repo.menus.openFile'),
                        icon: <FileText size={15} />,
                        onClick: () => void backend.openPath(`${path}/${f.path}`),
                      },
                    ])
                  }
                  title={f.path}
                >
                  <span className="status-letter conflicted">!</span>
                  <span className="file-path">
                    <span className="file-name">{name}</span>
                    {dir && <span className="file-dir">{dir}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <Splitter panel="conflictFiles" edge="end" />
          {file && <Resolver key={file.path} file={file} onResolved={resolved} />}
        </div>
      )}
    </div>
  );
}

/** Choix proposés pour chaque conflit (libellés : `repo.conflicts.choices.<clé>`). */
const CHOICES = [
  { value: 'ours', key: 'ours' },
  { value: 'theirs', key: 'theirs' },
  { value: 'ours-theirs', key: 'both' },
  { value: 'theirs-ours', key: 'bothReversed' },
] as const satisfies readonly { value: ConflictChoice; key: string }[];

function Resolver({
  file,
  onResolved,
}: {
  file: ConflictFile;
  onResolved: (content: string | 'ours' | 'theirs') => Promise<void>;
}) {
  const resultHeight = useLayout((s) => s.sizes.resolverResult);
  const t = useT();
  const text = file.current;
  const parsed = useMemo(() => parseConflicts(text), [text]);
  const [choices, setChoices] = useState<ConflictChoice[]>([]);
  const [edited, setEdited] = useState<string | null>(null);
  const [showBase, setShowBase] = useState(false);
  const result = edited ?? buildResolution(parsed, choices);
  const left = edited === null ? unresolvedCount(parsed, choices) : 0;
  const hasBase = parsed.chunks.some((c) => c.kind === 'conflict' && c.base);

  if (file.binary) {
    return (
      <div className="resolver">
        <Empty icon={<FileWarning size={36} />} title={t('repo.conflicts.binaryTitle')}>
          <p>{t('repo.conflicts.binaryBody')}</p>
          <div className="row-gap">
            <button type="button" className="btn" onClick={() => void onResolved('ours')}>
              {t('repo.conflicts.keepOurs', { label: file.oursLabel })}
            </button>
            <button type="button" className="btn" onClick={() => void onResolved('theirs')}>
              {t('repo.conflicts.keepTheirs', { label: file.theirsLabel })}
            </button>
          </div>
        </Empty>
      </div>
    );
  }

  return (
    <div className="resolver">
      <div className="resolver-toolbar">
        <span className="resolver-side ours">
          {t('repo.conflicts.oursSide', { label: file.oursLabel })}
        </span>
        <span className="resolver-side theirs">
          {t('repo.conflicts.theirsSide', { label: file.theirsLabel })}
        </span>
        <span className="grow" />
        {hasBase && (
          <button
            type="button"
            className={`btn small ghost${showBase ? ' active' : ''}`}
            onClick={() => setShowBase(!showBase)}
          >
            <ChevronsDownUp size={13} /> {t('repo.conflicts.showBase')}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          onClick={() => void onResolved('ours')}
          title={t('repo.conflicts.wholeFile')}
        >
          {t('repo.conflicts.takeAllOurs')}
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => void onResolved('theirs')}
          title={t('repo.conflicts.wholeFile')}
        >
          {t('repo.conflicts.takeAllTheirs')}
        </button>
      </div>

      <div className="resolver-scroll">
        {parsed.count === 0 && <div className="resolver-note">{t('repo.conflicts.noMarkers')}</div>}
        {parsed.chunks.map((chunk, i) =>
          chunk.kind === 'common' ? (
            <CommonLines
              key={i}
              lines={chunk.lines}
              first={i === 0}
              last={i === parsed.chunks.length - 1}
            />
          ) : (
            <ConflictCard
              key={i}
              chunk={chunk}
              showBase={showBase}
              choice={choices[chunk.index] ?? 'none'}
              disabled={edited !== null}
              onChoose={(choice) =>
                setChoices((c) => {
                  const next = c.slice();
                  next[chunk.index] = next[chunk.index] === choice ? 'none' : choice;
                  return next;
                })
              }
            />
          ),
        )}
      </div>

      <Splitter panel="resolverResult" edge="start" orientation="horizontal" />
      <div className="resolver-result" style={{ height: resultHeight }}>
        <div className="resolver-result-head">
          <strong>{t('repo.conflicts.result')}</strong>
          <span className="muted">
            {edited !== null
              ? t('repo.conflicts.editedByHand')
              : left
                ? t('repo.conflicts.unresolved', { count: left })
                : t('repo.conflicts.ready')}
          </span>
          <span className="grow" />
          {edited === null ? (
            <button type="button" className="btn small ghost" onClick={() => setEdited(result)}>
              <PencilLine size={13} /> {t('repo.conflicts.edit')}
            </button>
          ) : (
            <button type="button" className="btn small ghost" onClick={() => setEdited(null)}>
              {t('repo.conflicts.backToChoices')}
            </button>
          )}
          <button
            type="button"
            className="btn small primary"
            disabled={left > 0}
            title={left ? t('repo.conflicts.chooseEach') : undefined}
            onClick={() => void onResolved(result)}
          >
            <Check size={14} /> {t('repo.conflicts.markResolved')}
          </button>
        </div>
        {edited !== null ? (
          <textarea
            className="resolver-editor mono"
            value={edited}
            spellCheck={false}
            onChange={(e) => setEdited(e.target.value)}
          />
        ) : (
          <pre className="resolver-preview mono">{result}</pre>
        )}
      </div>
    </div>
  );
}

function CommonLines({ lines, first, last }: { lines: string[]; first: boolean; last: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const context = 3;
  if (open || lines.length <= context * 2 + 1)
    return <pre className="common-lines">{lines.join('\n')}</pre>;
  const head = first ? [] : lines.slice(0, context);
  const tail = last ? [] : lines.slice(-context);
  const hidden = lines.length - head.length - tail.length;
  return (
    <div>
      {head.length > 0 && <pre className="common-lines">{head.join('\n')}</pre>}
      <button type="button" className="common-toggle" onClick={() => setOpen(true)}>
        ··· {t('repo.conflicts.identicalLines', { count: hidden })} ···
      </button>
      {tail.length > 0 && <pre className="common-lines">{tail.join('\n')}</pre>}
    </div>
  );
}

function ConflictCard({
  chunk,
  choice,
  showBase,
  disabled,
  onChoose,
}: {
  chunk: ConflictChunk;
  choice: ConflictChoice;
  showBase: boolean;
  disabled: boolean;
  onChoose: (choice: ConflictChoice) => void;
}) {
  const t = useT();
  const picked = (side: 'ours' | 'theirs') =>
    choice === side || choice === 'ours-theirs' || choice === 'theirs-ours';
  return (
    <motion.div className={`conflict-card${choice !== 'none' ? ' done' : ''}`} layout>
      <div className="conflict-card-head">
        <span>{t('repo.conflicts.conflictN', { n: chunk.index + 1 })}</span>
        <span className="grow" />
        {CHOICES.map((c) => (
          <button
            key={c.value}
            type="button"
            className={`btn small${choice === c.value ? ' primary' : ' ghost'}`}
            title={t(`repo.conflicts.choices.${c.key}Title`)}
            disabled={disabled}
            onClick={() => onChoose(c.value)}
          >
            {t(`repo.conflicts.choices.${c.key}`)}
          </button>
        ))}
        {chunk.base && (
          <button
            type="button"
            className={`btn small${choice === 'base' ? ' primary' : ' ghost'}`}
            title={t('repo.conflicts.choices.baseTitle')}
            disabled={disabled}
            onClick={() => onChoose('base')}
          >
            {t('repo.conflicts.choices.base')}
          </button>
        )}
      </div>
      <div className="conflict-sides">
        <pre
          className={`conflict-side ours${picked('ours') ? ' picked' : ''}${choice !== 'none' && !picked('ours') ? ' dropped' : ''}`}
        >
          {chunk.ours.join('\n') || ' '}
        </pre>
        <pre
          className={`conflict-side theirs${picked('theirs') ? ' picked' : ''}${choice !== 'none' && !picked('theirs') ? ' dropped' : ''}`}
        >
          {chunk.theirs.join('\n') || ' '}
        </pre>
      </div>
      <AnimatePresence initial={false}>
        {showBase && chunk.base && (
          <motion.pre
            className="conflict-side base"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            {chunk.base.join('\n') || ' '}
          </motion.pre>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
