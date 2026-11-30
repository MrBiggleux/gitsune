import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Cloud,
  GripVertical,
  ListRestart,
  TriangleAlert,
} from 'lucide-react';
import { motion, Reorder, useDragControls } from 'motion/react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { shortId } from '../../lib/format';
import {
  ACTION_KEYS,
  hasMessage,
  initialRows,
  isUnchanged,
  messageFor,
  moveRow,
  orphans,
  stepsOf,
  type TodoRow,
} from '../../lib/interactiveRebase';
import type { InteractiveResult, RebaseTodo, TodoAction } from '../../lib/types';
import { errorText } from '../../store/toasts';
import { Select, type SelectOption } from '../Select';
import { Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';

const ACTIONS: TodoAction[] = ['pick', 'reword', 'squash', 'fixup', 'drop'];

const actionOptions = (t: Translate): SelectOption<TodoAction>[] =>
  ACTIONS.map((value) => ({
    value,
    label: t(`rebase.actions.${value}`),
    hint: Object.keys(ACTION_KEYS).find((k) => ACTION_KEYS[k] === value),
  }));

/**
 * Rebase interactif : les commits de la branche, du plus récent au plus ancien (comme le
 * graphe), à réordonner (glisser la poignée, boutons, Alt+↑/↓), garder, renommer, fondre
 * (squash, fixup) ou supprimer (touches p, r, s, f, d comme `git rebase -i`). Le moteur
 * calcule tout en mémoire et applique d'un coup ; un conflit ne modifie rien et s'affiche
 * ici, la liste restant modifiable.
 */
export function InteractiveRebaseDialog({
  dialog,
  open,
  onClose,
}: DialogProps<'interactive-rebase'>) {
  const t = useT();
  const { path, from } = dialog;
  const [todo, setTodo] = useState<RebaseTodo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<TodoRow[]>([]);
  const [conflict, setConflict] = useState<InteractiveResult['conflict']>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    backend.interactiveRebaseTodo(path, from).then(
      (loaded) => {
        if (!alive) return;
        setTodo(loaded);
        setRows(initialRows(loaded.commits));
      },
      (e: unknown) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [path, from]);

  const options = useMemo(() => actionOptions(t), [t]);
  const invalid = useMemo(() => orphans(rows), [rows]);
  const unchanged = todo ? isUnchanged(rows, todo.commits) : true;
  const allDropped = rows.length > 0 && rows.every((r) => r.action === 'drop');
  const pushed = todo?.commits.filter((c) => c.pushed).length ?? 0;
  const blocked =
    busy || !todo || unchanged || invalid.size > 0 || (allDropped && todo.base === null);

  const update = (index: number, patch: Partial<TodoRow>) => {
    setConflict(null);
    setRows((r) => r.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const move = (index: number, delta: number) => {
    setConflict(null);
    setRows((r) => moveRow(r, index, delta));
  };

  const apply = async () => {
    if (!todo || blocked) return;
    setBusy(true);
    const result = await git.interactiveRebase(path, todo, stepsOf(rows));
    setBusy(false);
    if (result?.outcome === 'conflict') setConflict(result.conflict);
    else if (result?.outcome === 'unchanged') onClose();
  };

  const subtitle = todo
    ? t('rebase.subtitle', {
        count: todo.commits.length,
        branch: todo.branch ?? 'HEAD',
        base: todo.base ? shortId(todo.base) : t('rebase.root'),
      })
    : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('rebase.title')}
      icon={<ListRestart size={16} />}
      width={760}
      resizable="interactive-rebase"
      className="rebase-dialog"
      footer={
        <>
          <span className="faint rebase-keys">{t('rebase.keys')}</span>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={blocked}
            onClick={() => void apply()}
          >
            {busy && <Spinner size={13} />} {t('rebase.apply')}
          </button>
        </>
      }
    >
      {error ? (
        <p className="error-text">{error}</p>
      ) : !todo ? (
        <Spinner />
      ) : (
        <>
          <p className="desc">{subtitle}</p>
          {pushed > 0 && (
            <div className="rebase-banner warn">
              <Cloud size={14} /> {t('rebase.pushedWarning', { count: pushed })}
            </div>
          )}
          {conflict && (
            <div className="rebase-banner error" role="alert">
              <TriangleAlert size={14} />
              <div>
                {t('rebase.conflict', {
                  sha: shortId(conflict.commit.id),
                  summary: conflict.commit.summary,
                })}
                <div className="mono rebase-files">{conflict.files.join(', ')}</div>
              </div>
            </div>
          )}
          <motion.div layoutScroll className="rebase-scroll">
            <Reorder.Group
              axis="y"
              as="div"
              values={rows}
              onReorder={(next: TodoRow[]) => {
                setConflict(null);
                setRows(next);
              }}
              className="rebase-list"
            >
              {rows.map((row, index) => (
                <RebaseRow
                  key={row.commit.commit.id}
                  row={row}
                  index={index}
                  count={rows.length}
                  orphan={invalid.has(row.commit.commit.id)}
                  message={hasMessage(rows, index) ? messageFor(rows, index) : null}
                  options={options}
                  onUpdate={update}
                  onMove={move}
                />
              ))}
            </Reorder.Group>
          </motion.div>
          <p className="desc rebase-safe">{t('rebase.safety')}</p>
        </>
      )}
    </Modal>
  );
}

/**
 * Ligne d'un commit : poignée, action, SHA, titre, auteur, puis le message à saisir s'il en
 * faut un (renommé, ou commits fondus en squash). Astuce React : `useDragControls` permet de
 * ne glisser que par la poignée, sans gêner la liste déroulante ni la zone de texte.
 */
const RebaseRow = memo(function RebaseRow({
  row,
  index,
  count,
  orphan,
  message,
  options,
  onUpdate,
  onMove,
}: {
  row: TodoRow;
  index: number;
  count: number;
  orphan: boolean;
  message: string | null;
  options: SelectOption<TodoAction>[];
  onUpdate: (index: number, patch: Partial<TodoRow>) => void;
  onMove: (index: number, delta: number) => void;
}) {
  const t = useT();
  const controls = useDragControls();
  const { commit } = row.commit;
  return (
    <Reorder.Item
      as="div"
      value={row}
      dragListener={false}
      dragControls={controls}
      className={`rebase-row ${row.action}${orphan ? ' orphan' : ''}`}
    >
      <div
        className="rebase-line"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            onMove(index, e.key === 'ArrowUp' ? -1 : 1);
            return;
          }
          const action = !e.ctrlKey && !e.metaKey && !e.altKey && ACTION_KEYS[e.key.toLowerCase()];
          if (action) {
            e.preventDefault();
            onUpdate(index, { action });
          }
        }}
      >
        <span
          className="rebase-grip"
          title={t('rebase.drag')}
          onPointerDown={(e) => controls.start(e)}
        >
          <GripVertical size={14} />
        </span>
        <Select
          value={row.action}
          options={options}
          onChange={(action) => onUpdate(index, { action })}
          className="small rebase-action"
          aria-label={t('rebase.action')}
        />
        <span className="mono rebase-sha">{shortId(commit.id)}</span>
        <span className="rebase-summary" title={row.commit.message}>
          {commit.summary}
        </span>
        {row.commit.pushed && (
          <span className="rebase-pushed" title={t('rebase.pushed')}>
            <Cloud size={13} />
          </span>
        )}
        <span className="rebase-author faint">{commit.author.name}</span>
        <button
          type="button"
          className="icon-btn small"
          title={t('rebase.moveUp')}
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
        >
          <ArrowUp size={13} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('rebase.moveDown')}
          disabled={index === count - 1}
          onClick={() => onMove(index, 1)}
        >
          <ArrowDown size={13} />
        </button>
      </div>
      {orphan && (
        <div className="rebase-hint error-text">
          <CircleAlert size={13} /> {t('rebase.orphan')}
        </div>
      )}
      {message !== null && (
        <textarea
          className="textarea rebase-message"
          rows={Math.min(8, Math.max(2, message.split('\n').length))}
          value={message}
          spellCheck={false}
          aria-label={t('rebase.message')}
          onChange={(e) => onUpdate(index, { message: e.target.value })}
        />
      )}
    </Reorder.Item>
  );
});
