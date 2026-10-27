import { AnimatePresence, motion, useMotionValue } from 'motion/react';
import {
  CircleDashed,
  ExternalLink,
  FileText,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  KanbanSquare,
  Lock,
  Plus,
  Table2,
  X,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { openLink } from '../../lib/openLink';
import { boardColumns, issueFeatures, optionColorVar, type BoardColumn } from '../../lib/issues';
import type { ProjectBoard, ProjectItem, ProjectOption, ProviderKind } from '../../lib/types';
import { useIssues, useRepoIssues, type BoardMode } from '../../store/issues';
import { openMenu } from '../Menu';
import { Select, type SelectOption } from '../Select';
import { Empty, Segmented, Spinner } from '../ui';
import { AvatarStack, HostError, IssueStateIcon, LabelChip, WorkItemType } from './IssueParts';
import { openOnLabel, useHosted } from './issueTools';

/** Colonne « Sans statut » (pas d'option) dans les attributs `data-column`. */
const NO_STATUS = '';

/**
 * Nom d'une colonne : les colonnes implicites « Open » et « Closed » des tableaux GitLab
 * sont traduites ; les autres gardent le nom donné chez l'hébergeur.
 */
function columnName(
  option: ProjectOption | null,
  provider: ProviderKind | undefined,
  t: ReturnType<typeof useT>,
) {
  if (!option) return t('issues.board.noStatus');
  if (provider === 'gitlab' && option.id === 'open') return t('issues.board.gitlabOpen');
  if (provider === 'gitlab' && option.id === 'closed') return t('issues.board.gitlabClosed');
  return option.name;
}

/**
 * Tableaux du dépôt (projets GitHub, tableaux GitLab, tableaux d'équipe Azure) : choix du
 * tableau, colonnes (cartes à glisser d'une colonne à l'autre) ou table.
 */
export function ProjectsPane({ path }: { path: string }) {
  const t = useT();
  const data = useRepoIssues(path);
  const store = useIssues.getState();
  const projects = data.projects;
  const hosted = useHosted(path);
  const features = issueFeatures(hosted?.provider);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!projects && !data.projectsLoading) void useIssues.getState().loadProjects(path);
  }, [path, projects, data.projectsLoading]);

  if (!projects) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }
  if (projects.error) {
    return (
      <HostError
        error={projects.error}
        provider={hosted?.provider}
        icon={<KanbanSquare size={40} />}
      />
    );
  }
  if (!projects.supported) {
    return (
      <Empty icon={<KanbanSquare size={40} />} title={t('issues.board.unsupported')}>
        {t('issues.board.unsupportedHint')}
      </Empty>
    );
  }
  if (!projects.items.length) {
    return (
      <Empty
        icon={<KanbanSquare size={40} />}
        title={t(features.addToProject ? 'issues.board.noProjects' : 'issues.board.noBoards')}
      >
        {hosted?.provider === 'gitlab'
          ? t('issues.board.noBoardsHintGitlab')
          : hosted?.provider === 'azure'
            ? t('issues.board.noBoardsHintAzure')
            : t('issues.board.noProjectsHint')}
        {features.createProject && (
          <NewProjectForm path={path} open={creating} onOpen={setCreating} centered />
        )}
      </Empty>
    );
  }
  const board = data.board;
  const current = projects.items.find((p) => p.id === data.projectId);

  return (
    <>
      <div className="issues-filters">
        <KanbanSquare size={15} className="faint" />
        <Select
          className="board-project"
          aria-label={t('issues.board.project')}
          value={data.projectId ?? ''}
          onChange={(id) => void store.openProject(path, id)}
          options={projects.items.map((p) => ({
            value: p.id,
            // Azure : un tableau par niveau de backlog de l'équipe.
            label:
              (hosted?.provider === 'azure' ? `${p.owner} · ${p.title}` : p.title) +
              (p.linked && features.addToProject ? ` · ${t('issues.board.linked')}` : '') +
              (p.closed ? ` · ${t('issues.board.closedProject')}` : ''),
          }))}
        />
        <Segmented<BoardMode>
          value={data.boardMode}
          onChange={(boardMode) => store.patch(path, { boardMode })}
          options={[
            {
              value: 'board',
              label: (
                <span className="seg-label">
                  <KanbanSquare size={13} /> {t('issues.board.mode.board')}
                </span>
              ),
            },
            {
              value: 'table',
              label: (
                <span className="seg-label">
                  <Table2 size={13} /> {t('issues.board.mode.table')}
                </span>
              ),
            },
          ]}
        />
        {board && (
          <span className="faint issues-count">
            {t('issues.board.items', { count: board.items.length })}
          </span>
        )}
        {data.boardLoading && <Spinner />}
        <span className="grow" />
        {features.createProject && !creating && (
          <button
            type="button"
            className="icon-btn"
            title={t('issues.board.create')}
            onClick={() => setCreating(true)}
          >
            <Plus size={15} />
          </button>
        )}
        {current && (
          <button
            type="button"
            className="icon-btn"
            title={openOnLabel(t, hosted)}
            onClick={() => void openLink(current.url)}
          >
            <ExternalLink size={15} />
          </button>
        )}
      </div>
      {creating && <NewProjectForm path={path} open onOpen={setCreating} />}
      {board?.truncated && (
        <div className="board-note">
          {t('issues.board.truncated', { count: board.items.length })}
        </div>
      )}
      {data.boardError ? (
        <HostError
          error={data.boardError}
          provider={hosted?.provider}
          icon={<KanbanSquare size={40} />}
        />
      ) : !board || board.project.id !== data.projectId ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : data.boardMode === 'table' || !board.statusField ? (
        <>
          {!board.statusField && (
            <div className="board-note">{t('issues.board.noStatusField')}</div>
          )}
          <ProjectTable path={path} board={board} />
        </>
      ) : (
        <Board path={path} board={board} />
      )}
    </>
  );
}

/**
 * Création d'un projet : un bouton, puis un champ pour son nom. Sous l'état vide, ou en
 * bandeau sous la barre des filtres.
 */
function NewProjectForm({
  path,
  open,
  onOpen,
  centered = false,
}: {
  path: string;
  open: boolean;
  onOpen: (open: boolean) => void;
  centered?: boolean;
}) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <div className={`board-create${centered ? ' centered' : ''}`}>
        <button type="button" className="btn primary" onClick={() => onOpen(true)}>
          <Plus size={14} /> {t('issues.board.create')}
        </button>
      </div>
    );
  }
  const submit = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const done = await useIssues.getState().createProject(path, title.trim());
    setBusy(false);
    if (done) {
      setTitle('');
      onOpen(false);
    }
  };
  return (
    <form
      className={`board-create${centered ? ' centered' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        className="input"
        // Astuce React : `autoFocus` place le curseur dans le champ dès son apparition.
        autoFocus
        value={title}
        placeholder={t('issues.board.createPlaceholder')}
        aria-label={t('issues.board.createName')}
        disabled={busy}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onOpen(false);
          }
        }}
      />
      <button type="submit" className="btn primary" disabled={!title.trim() || busy}>
        {busy ? <Spinner /> : <Plus size={14} />} {t('issues.board.createSubmit')}
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t('issues.board.createCancel')}
        aria-label={t('issues.board.createCancel')}
        onClick={() => onOpen(false)}
      >
        <X size={15} />
      </button>
      <span className="faint board-create-hint">{t('issues.board.createHint')}</span>
    </form>
  );
}

/** Ouvre un élément : l'issue du dépôt dans la vue des issues, sinon chez l'hébergeur. */
function useOpenItem(path: string) {
  const hosted = useHosted(path);
  return (item: ProjectItem) => {
    const own =
      item.kind === 'issue' &&
      item.number !== null &&
      item.repository?.toLowerCase() === `${hosted?.owner}/${hosted?.name}`.toLowerCase();
    if (own) {
      const store = useIssues.getState();
      store.patch(path, { tab: 'issues' });
      store.select(path, item.number);
    } else if (item.url) {
      void openLink(item.url);
    }
  };
}

/**
 * Glisser en cours : carte, décalage du pointeur dans la carte et colonne survolée. La
 * position du pointeur n'y est pas : elle vit dans des `MotionValue`, appliquées à la seule
 * carte fantôme, sans rendu React à chaque mouvement.
 */
interface Drag {
  item: ProjectItem;
  dx: number;
  dy: number;
  width: number;
  over: string | null;
}

/** Élément du tableau sous un évènement (délégation : `data-item` de sa carte). */
const cardOf = (target: EventTarget | null) =>
  (target as HTMLElement | null)?.closest<HTMLElement>('[data-item]') ?? null;

/**
 * Tableau en colonnes. Le glisser-déposer utilise les évènements de pointeur (et non le
 * glisser-déposer HTML5, intercepté par Tauri sous Windows) : la carte d'origine reste en
 * place, atténuée, et une copie suit le pointeur jusqu'à la colonne visée.
 *
 * Astuce React : les évènements sont délégués au tableau (un seul jeu de gestionnaires, lus
 * sur la carte par `data-item`) et les cartes sont en `memo` : un projet de 500 éléments ne
 * redessine ni ne remesure ses cartes pendant le glisser.
 */
function Board({ path, board }: { path: string; board: ProjectBoard }) {
  const t = useT();
  const hosted = useHosted(path);
  const columns = useMemo(() => boardColumns(board), [board]);
  const openItem = useOpenItem(path);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Position de la carte fantôme (coin haut gauche), suivie hors de React.
  const ghostX = useMotionValue(0);
  const ghostY = useMotionValue(0);
  // Astuce React : le geste vit dans une ref (pas de rendu à chaque mouvement).
  const gesture = useRef<{
    item: ProjectItem;
    startX: number;
    startY: number;
    rect: DOMRect;
    started: boolean;
    over: string | null;
  } | null>(null);
  const items = useMemo(
    () => new Map(columns.flatMap((c) => c.items.map((item) => [item.id, item] as const))),
    [columns],
  );
  const statusOf = (item: ProjectItem) =>
    item.status && board.statusField?.options.some((o) => o.id === item.status)
      ? item.status
      : NO_STATUS;

  const columnAt = (x: number, y: number) =>
    document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-column]')?.dataset.column ?? null;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const card = cardOf(e.target);
    const item = card ? items.get(card.dataset.item ?? '') : undefined;
    if (e.button !== 0 || !card || !item) return;
    gesture.current = {
      item,
      startX: e.clientX,
      startY: e.clientY,
      rect: card.getBoundingClientRect(),
      started: false,
      over: null,
    };
    card.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    if (!g.started) {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 5) return;
      g.started = true;
      document.body.classList.add('dragging-card');
    }
    const dx = g.startX - g.rect.left;
    const dy = g.startY - g.rect.top;
    ghostX.set(e.clientX - dx);
    ghostY.set(e.clientY - dy);
    const over = columnAt(e.clientX, e.clientY);
    // État écrit au début du glisser et quand la colonne survolée change, pas à chaque pixel.
    if (over !== g.over || !drag) {
      g.over = over;
      setDrag({ item: g.item, dx, dy, width: g.rect.width, over });
    }
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>, drop: boolean) => {
    const g = gesture.current;
    gesture.current = null;
    const card = cardOf(e.target);
    if (card?.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId);
    document.body.classList.remove('dragging-card');
    setDrag(null);
    if (!g) return;
    if (!g.started) {
      if (drop) openItem(g.item);
      return;
    }
    const target = drop ? columnAt(e.clientX, e.clientY) : null;
    if (target !== null && target !== statusOf(g.item)) {
      void useIssues.getState().moveItem(path, g.item.id, target || null);
    }
  };

  // Échap annule un glisser en cours.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      gesture.current = null;
      document.body.classList.remove('dragging-card');
      setDrag(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drag]);

  const menu = (e: React.MouseEvent) => {
    const card = cardOf(e.target);
    const item = card ? items.get(card.dataset.item ?? '') : undefined;
    if (!item) return;
    openMenu(e, [
      item.number !== null ? `##${item.number} · ${item.title}` : `#${item.title}`,
      {
        label: t('issues.board.moveTo'),
        children: columns.map((c) => ({
          label: columnName(c.option, hosted?.provider, t),
          disabled: (c.option?.id ?? NO_STATUS) === statusOf(item),
          onClick: () => void useIssues.getState().moveItem(path, item.id, c.option?.id ?? null),
        })),
      },
      item.kind === 'issue' && {
        label: t('issues.board.openIssue'),
        onClick: () => openItem(item),
      },
      !!item.url && {
        label: openOnLabel(t, hosted),
        icon: <ExternalLink size={15} />,
        onClick: () => void openLink(item.url!),
      },
    ]);
  };

  return (
    <div
      className="board"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onContextMenu={menu}
    >
      {columns.map((column) => (
        <Column
          key={column.option?.id ?? NO_STATUS}
          column={column}
          name={columnName(column.option, hosted?.provider, t)}
          over={drag !== null && drag.over === (column.option?.id ?? NO_STATUS)}
          source={drag !== null && statusOf(drag.item) === (column.option?.id ?? NO_STATUS)}
        >
          {column.items.map((item) => (
            <Card key={item.id} item={item} dragging={drag?.item.id === item.id} />
          ))}
        </Column>
      ))}
      {createPortal(
        <AnimatePresence>
          {drag && (
            <motion.div
              className="board-card ghost"
              style={{ left: 0, top: 0, x: ghostX, y: ghostY, width: drag.width }}
              initial={{ scale: 1, rotate: 0 }}
              animate={{ scale: 1.03, rotate: -1.5 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.12 }}
            >
              <CardContent item={drag.item} />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

function Column({
  column,
  name,
  over,
  source,
  children,
}: {
  column: BoardColumn;
  name: string;
  over: boolean;
  source: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  const id = column.option?.id ?? NO_STATUS;
  return (
    <div
      className={`board-column${over && !source ? ' over' : ''}`}
      data-column={id}
      style={{ '--column': optionColorVar(column.option?.color) } as React.CSSProperties}
    >
      <div className="board-column-head" title={column.option?.description ?? undefined}>
        <span className="board-dot" />
        <span className="ellipsis">{name}</span>
        <span className="board-count">{column.items.length}</span>
      </div>
      <div className="board-column-body">
        {children}
        {!column.items.length && (
          <div className="board-empty">
            {over && !source ? t('issues.board.dropHere') : t('issues.board.empty')}
          </div>
        )}
      </div>
    </div>
  );
}

/** Carte (`memo` : seule la carte glissée se redessine, pas les 500 autres). */
const Card = memo(function Card({ item, dragging }: { item: ProjectItem; dragging: boolean }) {
  return (
    <motion.div
      className={`board-card${dragging ? ' placeholder' : ''}`}
      data-item={item.id}
      layout
      layoutId={item.id}
      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
    >
      <CardContent item={item} />
    </motion.div>
  );
});

/** Icône d'un élément : état de l'issue ou de la PR, brouillon, inaccessible. */
function ItemIcon({ item }: { item: ProjectItem }) {
  switch (item.kind) {
    case 'issue':
      return (
        <IssueStateIcon
          issue={{ state: item.state === 'closed' ? 'closed' : 'open', stateReason: null }}
          size={14}
        />
      );
    case 'pull-request':
      return (
        <span className={`pr-state ${item.state ?? 'open'}`}>
          {item.state === 'merged' ? (
            <GitMerge size={14} />
          ) : item.state === 'closed' ? (
            <GitPullRequestClosed size={14} />
          ) : item.state === 'draft' ? (
            <GitPullRequestDraft size={14} />
          ) : (
            <GitPullRequest size={14} />
          )}
        </span>
      );
    case 'draft-issue':
      return <FileText size={14} className="faint" />;
    default:
      return <Lock size={14} className="faint" />;
  }
}

function CardContent({ item }: { item: ProjectItem }) {
  const t = useT();
  return (
    <>
      <div className="board-card-top">
        <ItemIcon item={item} />
        <span className="faint board-card-ref">
          {item.kind === 'draft-issue'
            ? t('issues.board.draft')
            : item.kind === 'redacted'
              ? t('issues.board.redacted')
              : `${item.repository?.split('/').pop() ?? ''} #${item.number}`}
        </span>
        {item.workItemType && <WorkItemType kind={item.workItemType} compact />}
        {item.iteration && <span className="board-iteration">{item.iteration}</span>}
      </div>
      <div className="board-card-title">{item.title || t('issues.board.redacted')}</div>
      {(item.labels.length > 0 || item.assignees.length > 0) && (
        <div className="board-card-foot">
          <span className="board-card-labels">
            {item.labels.map((l) => (
              <LabelChip key={l.name} label={l} small />
            ))}
          </span>
          <AvatarStack users={item.assignees} size={18} />
        </div>
      )}
    </>
  );
}

/** Table des éléments : une ligne par élément, statut modifiable dans la liste. */
function ProjectTable({ path, board }: { path: string; board: ProjectBoard }) {
  const t = useT();
  const hosted = useHosted(path);
  const openItem = useOpenItem(path);
  const field = board.statusField;
  // Options du statut calculées une fois pour toute la table (pastille de la couleur de la
  // colonne), avec et sans « Sans statut » : GitLab et Azure n'en ont pas, toute carte a
  // une colonne.
  const provider = hosted?.provider;
  const statusOptions = useMemo(() => {
    const dot = (color: string | null | undefined) => (
      <span
        className="board-dot"
        style={{ '--column': optionColorVar(color) } as React.CSSProperties}
      />
    );
    const columns: SelectOption<string>[] = (field?.options ?? []).map((o) => ({
      value: o.id,
      label: columnName(o, provider, t),
      icon: dot(o.color),
    }));
    const none = { value: NO_STATUS, label: t('issues.board.noStatus'), icon: dot(null) };
    return { columns, withNone: [none, ...columns] };
  }, [field, provider, t]);
  return (
    <div className="board-table-scroll">
      <table className="board-table">
        <thead>
          <tr>
            <th>{t('issues.board.columns.title')}</th>
            {field && <th>{field.name || t('issues.board.columns.status')}</th>}
            <th>{t('issues.board.columns.assignees')}</th>
            <th>{t('issues.board.columns.labels')}</th>
            <th>
              {t(
                hosted?.provider === 'gitlab'
                  ? 'issues.detail.milestone'
                  : 'issues.board.columns.iteration',
              )}
            </th>
            <th>{t('issues.board.columns.repository')}</th>
          </tr>
        </thead>
        <tbody>
          {board.items.map((item) => (
            <tr key={item.id}>
              <td>
                <button type="button" className="board-table-title" onClick={() => openItem(item)}>
                  <ItemIcon item={item} />
                  <span className="ellipsis">{item.title || t('issues.board.redacted')}</span>
                  {item.number !== null && <span className="faint">#{item.number}</span>}
                </button>
              </td>
              {field && (
                <td>
                  <span className="board-status-select">
                    <Select
                      value={item.status ?? NO_STATUS}
                      onChange={(status) =>
                        void useIssues.getState().moveItem(path, item.id, status || null)
                      }
                      options={
                        provider === 'github' || !item.status
                          ? statusOptions.withNone
                          : statusOptions.columns
                      }
                    />
                  </span>
                </td>
              )}
              <td>
                {item.assignees.length ? (
                  <AvatarStack users={item.assignees} size={18} />
                ) : (
                  <CircleDashed size={14} className="faint" />
                )}
              </td>
              <td>
                <span className="board-card-labels">
                  {item.labels.map((l) => (
                    <LabelChip key={l.name} label={l} small />
                  ))}
                </span>
              </td>
              <td className="muted">{item.iteration ?? '—'}</td>
              <td className="muted mono">{item.repository ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
