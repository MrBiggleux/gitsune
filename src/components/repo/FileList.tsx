import {
  ChevronRight,
  File,
  FileArchive,
  FileBox,
  FileBraces,
  FileCheck,
  FileCode,
  FileCog,
  FileImage,
  FileKey,
  FileLock,
  FileMusic,
  FilePlay,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  GitFork,
  Database,
  List,
  ListTree,
  Shapes,
  type LucideIcon,
} from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useT } from '../../i18n';
import { fileIcon, type FileIconKind } from '../../lib/fileIcons';
import { buildFileTree, visibleRows, type DirNode, type TreeNode } from '../../lib/fileTree';
import { STATUS_LETTER, splitPath } from '../../lib/format';
import type { FileChange } from '../../lib/types';
import { useSettings } from '../../store/settings';

/** Lettre de statut colorée (A, M, D, R…). */
export function StatusLetter({ status }: { status: FileChange['status'] }) {
  const t = useT();
  return (
    <span className={`status-letter ${status}`} title={t(`common.status.${status}`)}>
      {STATUS_LETTER[status]}
    </span>
  );
}

const KIND_ICONS: Record<FileIconKind, LucideIcon> = {
  code: FileCode,
  braces: FileBraces,
  markup: FileCode,
  style: FileCode,
  image: FileImage,
  video: FilePlay,
  audio: FileMusic,
  archive: FileArchive,
  text: FileText,
  doc: FileText,
  table: FileSpreadsheet,
  config: FileCog,
  lock: FileLock,
  key: FileKey,
  terminal: FileTerminal,
  database: Database,
  font: FileType,
  git: GitFork,
  package: FileBox,
  test: FileCheck,
  file: File,
};

/** Icône colorée selon le type du fichier (lib/fileIcons.ts). */
export function FileIcon({ path, size = 14 }: { path: string; size?: number }) {
  const { kind, tone } = fileIcon(path);
  const Icon = KIND_ICONS[kind];
  return <Icon size={size} className={`file-icon ${tone}`} aria-hidden />;
}

/**
 * Chemin d'un fichier ou d'un dossier (`dossier/` : finit par `/`) dans les aperçus des
 * paramètres (.gitignore, attributs, LFS) : même rendu que les listes de fichiers d'un
 * commit (icône selon le type ou dossier coloré, nom puis dossier parent atténué).
 */
export function PathLabel({ path }: { path: string }) {
  const icons = useSettings((s) => s.fileIcons);
  const isDir = path.endsWith('/');
  const clean = path.replace(/\/+$/, '');
  const { dir, file } = splitPath(clean);
  return (
    <>
      {isDir ? (
        <Folder size={14} className={`tree-folder${icons ? ' colored' : ''}`} />
      ) : icons ? (
        <FileIcon path={clean} />
      ) : (
        <File size={14} className="file-icon" aria-hidden />
      )}
      <span className="file-path">
        <span className="file-name">
          {file}
          {isDir && '/'}
        </span>
        {dir && <span className="file-dir">{dir.replace(/\/$/, '')}</span>}
      </span>
    </>
  );
}

/**
 * Bascules des listes de fichiers : icônes des fichiers, puis liste / arborescence
 * (réglages communs à toutes les listes).
 */
export function FileViewToggle() {
  const t = useT();
  const view = useSettings((s) => s.fileView);
  const icons = useSettings((s) => s.fileIcons);
  const set = useSettings((s) => s.set);
  return (
    <span className="view-toggle">
      <button
        type="button"
        className={`icon-btn small${icons ? ' active' : ''}`}
        data-tip={t('repo.menus.fileIcons')}
        aria-label={t('repo.menus.fileIcons')}
        aria-pressed={icons}
        onClick={() => set({ fileIcons: !icons })}
      >
        <Shapes size={14} />
      </button>
      <span className="view-toggle-sep" />
      <button
        type="button"
        className={`icon-btn small${view === 'list' ? ' active' : ''}`}
        title={t('repo.menus.list')}
        aria-pressed={view === 'list'}
        onClick={() => set({ fileView: 'list' })}
      >
        <List size={14} />
      </button>
      <button
        type="button"
        className={`icon-btn small${view === 'tree' ? ' active' : ''}`}
        title={t('repo.menus.tree')}
        aria-pressed={view === 'tree'}
        onClick={() => set({ fileView: 'tree' })}
      >
        <ListTree size={14} />
      </button>
    </span>
  );
}

interface FileListProps {
  files: FileChange[];
  /** Fichier ouvert (diff affiché). */
  selected?: string | null;
  onOpen: (file: FileChange) => void;
  /**
   * Sélection multiple : un clic simple ouvre le fichier et le choisit seul ; Ctrl (⌘) + clic
   * l'ajoute ou le retire ; Maj + clic choisit la plage depuis le dernier fichier cliqué, dans
   * l'ordre affiché (arborescence comprise). Sur un dossier de l'arborescence, Ctrl ou Maj +
   * clic choisit tous ses fichiers.
   */
  selection?: ReadonlySet<string>;
  onSelectionChange?: (next: ReadonlySet<string>) => void;
  onContextMenu?: (e: React.MouseEvent, file: FileChange) => void;
  /** Boutons affichés au survol d'un fichier. */
  actions?: (file: FileChange) => ReactNode;
  /** Élément toujours visible devant un fichier (case à cocher d'une sélection). */
  leading?: (file: FileChange) => ReactNode;
  /** Arborescence : menu et boutons d'un dossier (reçoivent ses fichiers). */
  onDirContextMenu?: (e: React.MouseEvent, dir: DirNode, tree: TreeControls) => void;
  dirActions?: (dir: DirNode) => ReactNode;
  /** Arborescence : élément toujours visible devant un dossier (case pour ses fichiers). */
  dirLeading?: (dir: DirNode) => ReactNode;
}

/** Actions sur l'arbre, pour les menus contextuels des dossiers. */
export interface TreeControls {
  expandAll: () => void;
  collapseAll: () => void;
}

/** Clic sur un fichier ou un dossier, avec les touches de modification de la sélection. */
type Pick = (
  file: FileChange | FileChange[],
  e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
) => void;

/**
 * Liste de fichiers modifiés, à plat (nom, dossier discret) ou en arborescence (dossiers
 * repliables, totaux par dossier), selon le réglage `fileView`.
 */
export const FileList = memo(function FileList(props: FileListProps) {
  const view = useSettings((s) => s.fileView);
  return view === 'tree' ? <FileTree {...props} /> : <FlatList {...props} />;
});

/**
 * Gestion de la sélection multiple d'une liste, dans l'ordre affiché `order` : rend le
 * gestionnaire de clic d'un fichier (ou des fichiers d'un dossier). Sans `selection`, un clic
 * ouvre simplement le fichier. Astuce React : l'ancre de la plage (dernier clic simple) vit
 * dans une ref, elle ne fait pas redessiner la liste.
 */
function usePick(
  order: FileChange[],
  { selected, onOpen, selection, onSelectionChange }: FileListProps,
): Pick {
  const anchor = useRef<string | null>(null);
  return useCallback<Pick>(
    (target, e) => {
      const files = Array.isArray(target) ? target : [target];
      if (!selection || !onSelectionChange) {
        if (!Array.isArray(target)) onOpen(target);
        return;
      }
      const toggle = e.ctrlKey || e.metaKey;
      if (e.shiftKey && !Array.isArray(target)) {
        // Plage depuis l'ancre (sinon le fichier ouvert), bornée à l'ordre affiché.
        const from = anchor.current ?? selected ?? target.path;
        const a = order.findIndex((f) => f.path === from);
        const b = order.findIndex((f) => f.path === target.path);
        if (a < 0 || b < 0) return;
        const next = new Set(toggle ? selection : []);
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(order[i].path);
        onSelectionChange(next);
        return;
      }
      if (toggle || (e.shiftKey && Array.isArray(target))) {
        const next = new Set(selection);
        const all = files.every((f) => selection.has(f.path));
        for (const f of files) {
          if (all && toggle) next.delete(f.path);
          else next.add(f.path);
        }
        if (!Array.isArray(target)) anchor.current = target.path;
        onSelectionChange(next);
        return;
      }
      if (Array.isArray(target)) return;
      anchor.current = target.path;
      onSelectionChange(new Set([target.path]));
      onOpen(target);
    },
    [order, selected, onOpen, selection, onSelectionChange],
  );
}

/** Touches de déplacement : fichier suivant, précédent, premier, dernier. */
const MOVES: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (i, n) => Math.min(n - 1, i + 1),
  ArrowUp: (i) => Math.max(0, i - 1),
  Home: () => 0,
  End: (_, n) => n - 1,
};

/**
 * Navigation au clavier dans une liste de fichiers (focus pris au clic) : Haut et Bas
 * ouvrent le fichier voisin dans l'ordre affiché (l'aperçu suit), Début et Fin le premier
 * et le dernier. Les dossiers repliés sont sautés.
 */
function useKeyNav(visible: FileChange[], selected: string | null | undefined, pick: Pick) {
  return useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const move = MOVES[e.key];
      if (!move || !visible.length || e.altKey || e.ctrlKey || e.metaKey) return;
      // Une case à cocher ou un bouton de la ligne garde ses propres touches.
      if ((e.target as Element).closest('input, button, textarea')) return;
      e.preventDefault();
      const current = visible.findIndex((f) => f.path === selected);
      const next = current < 0 ? 0 : move(current, visible.length);
      if (next !== current)
        pick(visible[next], { ctrlKey: false, metaKey: false, shiftKey: false });
    },
    [visible, selected, pick],
  );
}

function FlatList(props: FileListProps) {
  const { files, selected, selection, onContextMenu, actions, leading } = props;
  const pick = usePick(files, props);
  const onKeyDown = useKeyNav(files, selected, pick);
  const active = files.findIndex((f) => f.path === selected);
  return (
    <Rows
      className="file-list"
      role="list"
      count={files.length}
      active={active}
      onKeyDown={onKeyDown}
      render={(index, style) => {
        const file = files[index];
        const { file: name, dir } = splitPath(file.path);
        return (
          <FileRow
            key={file.path}
            file={file}
            name={name}
            dir={dir}
            depth={-1}
            style={style}
            selected={selected === file.path}
            picked={!!selection?.has(file.path)}
            onPick={pick}
            onContextMenu={onContextMenu}
            actions={actions}
            leading={leading}
          />
        );
      }}
    />
  );
}

/** Hauteur d'une ligne de fichier (`.file-row`). */
const ROW_HEIGHT = 28;
/** Au-delà, seules les lignes visibles sont rendues (des milliers de fichiers modifiés). */
const VIRTUAL_FROM = 120;

interface RowsProps {
  className: string;
  role: string;
  count: number;
  /** Ligne du fichier ouvert : gardée visible (navigation au clavier). */
  active?: number;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  /** Ligne `index` ; `style` la place dans la liste virtualisée (sinon `undefined`). */
  render: (index: number, style?: CSSProperties) => ReactNode;
}

/** Lignes d'une liste de fichiers : toutes, ou seulement les visibles si elles sont nombreuses. */
function Rows(props: RowsProps) {
  if (props.count < VIRTUAL_FROM) return <PlainRows {...props} />;
  return <VirtualRows {...props} />;
}

function PlainRows({ className, role, count, render, active = -1, onKeyDown }: RowsProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Fichier ouvert hors de vue (flèches) : la liste défile juste ce qu'il faut.
  useEffect(() => {
    const row = active >= 0 ? ref.current?.children[active] : null;
    row?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  return (
    <div ref={ref} className={className} role={role} tabIndex={0} onKeyDown={onKeyDown}>
      {Array.from({ length: count }, (_, i) => render(i))}
    </div>
  );
}

/** Premier ancêtre qui défile verticalement (la liste n'a pas sa propre barre). */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * Liste virtualisée dans le conteneur qui défile autour d'elle. Astuce React : une « ref
 * fonction » (callback ref) est appelée quand l'élément apparaît ; elle peut mettre à jour
 * l'état, contrairement à un effet qui provoquerait un second rendu en cascade.
 */
function VirtualRows({ className, role, count, render, active = -1, onKeyDown }: RowsProps) {
  const [host, setHost] = useState<{ scroller: HTMLElement | null; offset: number }>({
    scroller: null,
    offset: 0,
  });
  const attach = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const scroller = scrollParent(el);
    const offset = scroller
      ? el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      : 0;
    setHost((h) => (h.scroller === scroller && h.offset === offset ? h : { scroller, offset }));
  }, []);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => host.scroller,
    estimateSize: () => ROW_HEIGHT,
    scrollMargin: host.offset,
    overscan: 10,
  });
  useEffect(() => {
    if (active >= 0 && host.scroller) virtualizer.scrollToIndex(active, { align: 'auto' });
  }, [active, host.scroller, virtualizer]);
  return (
    <div
      ref={attach}
      className={className}
      role={role}
      tabIndex={0}
      onKeyDown={onKeyDown}
      style={{ height: virtualizer.getTotalSize(), position: 'relative' }}
    >
      {virtualizer.getVirtualItems().map((item) =>
        render(item.index, {
          position: 'absolute',
          top: 0,
          left: 0,
          transform: `translateY(${item.start - host.offset}px)`,
        }),
      )}
    </div>
  );
}

function FileTree(props: FileListProps) {
  const {
    files,
    selected,
    selection,
    onContextMenu,
    actions,
    leading,
    onDirContextMenu,
    dirActions,
    dirLeading,
  } = props;
  const icons = useSettings((s) => s.fileIcons);
  const tree = useMemo(() => buildFileTree(files), [files]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => visibleRows(tree, collapsed), [tree, collapsed]);
  // Ordre affiché des fichiers (dossiers repliés compris : leur contenu suit son dossier),
  // pour les plages de la sélection.
  const order = useMemo(() => fileOrder(tree), [tree]);
  const pick = usePick(order, props);
  // Clavier : fichiers visibles seulement (ceux des dossiers repliés sont sautés).
  const visible = useMemo(
    () => rows.flatMap((r) => (r.node.kind === 'file' ? [r.node.file] : [])),
    [rows],
  );
  const onKeyDown = useKeyNav(visible, selected, pick);
  const active = rows.findIndex((r) => r.node.kind === 'file' && r.node.file.path === selected);
  const toggle = (path: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const controls: TreeControls = {
    expandAll: () => setCollapsed(new Set()),
    collapseAll: () => setCollapsed(new Set(allDirs(tree))),
  };

  return (
    <Rows
      className="file-list tree"
      role="tree"
      count={rows.length}
      active={active}
      onKeyDown={onKeyDown}
      render={(index, style) => {
        const { node, depth } = rows[index];
        return node.kind === 'dir' ? (
          <div
            key={`d:${node.path}`}
            role="treeitem"
            aria-expanded={!collapsed.has(node.path)}
            className="file-row dir"
            style={{ ...style, paddingLeft: 8 + depth * 14 }}
            onClick={(e) =>
              e.ctrlKey || e.metaKey || e.shiftKey ? pick(node.files, e) : toggle(node.path)
            }
            onContextMenu={onDirContextMenu && ((e) => onDirContextMenu(e, node, controls))}
            title={node.path}
          >
            {dirLeading && (
              <span className="file-leading" onClick={(e) => e.stopPropagation()}>
                {dirLeading(node)}
              </span>
            )}
            <ChevronRight
              size={13}
              className={`tree-chevron${collapsed.has(node.path) ? '' : ' open'}`}
            />
            {collapsed.has(node.path) ? (
              <Folder size={14} className={`tree-folder${icons ? ' colored' : ''}`} />
            ) : (
              <FolderOpen size={14} className={`tree-folder${icons ? ' colored' : ''}`} />
            )}
            <span className="file-path">
              <span className="file-name">{node.name}</span>
              <span className="tree-count">{node.files.length}</span>
            </span>
            <Stats additions={node.additions} deletions={node.deletions} />
            {dirActions && (
              <span className="file-actions" onClick={(e) => e.stopPropagation()}>
                {dirActions(node)}
              </span>
            )}
          </div>
        ) : (
          <FileRow
            key={node.file.path}
            file={node.file}
            name={node.name}
            depth={depth}
            style={style}
            selected={selected === node.file.path}
            picked={!!selection?.has(node.file.path)}
            onPick={pick}
            onContextMenu={onContextMenu}
            actions={actions}
            leading={leading}
          />
        );
      }}
    />
  );
}

/** Fichiers d'un arbre dans l'ordre d'affichage (tout déplié). */
const fileOrder = (nodes: TreeNode[]): FileChange[] =>
  nodes.flatMap((n) => (n.kind === 'dir' ? fileOrder(n.children) : [n.file]));

const allDirs = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((n) => (n.kind === 'dir' ? [n.path, ...allDirs(n.children)] : []));

function Stats({ additions, deletions }: { additions: number; deletions: number }) {
  // Comptes désactivés (réglage par défaut) : le moteur ne les calcule pas.
  const shown = useSettings((s) => s.lineCounts);
  if (!shown || (!additions && !deletions)) return null;
  return (
    <span className="file-stats">
      {additions > 0 && <span className="add">+{additions}</span>}
      {deletions > 0 && <span className="del">−{deletions}</span>}
    </span>
  );
}

/** Ligne d'un fichier (`memo` : redessinée seulement si son fichier ou sa sélection change). */
const FileRow = memo(function FileRow({
  file,
  name,
  dir,
  depth,
  style,
  selected,
  picked,
  onPick,
  onContextMenu,
  actions,
  leading,
}: {
  file: FileChange;
  name: string;
  dir?: string;
  /** Profondeur dans l'arbre (-1 : liste à plat). */
  depth: number;
  style?: CSSProperties;
  selected: boolean;
  /** Dans la sélection multiple. */
  picked: boolean;
  onPick: Pick;
  onContextMenu?: (e: React.MouseEvent, file: FileChange) => void;
  actions?: (file: FileChange) => ReactNode;
  leading?: (file: FileChange) => ReactNode;
}) {
  const t = useT();
  const icons = useSettings((s) => s.fileIcons);
  return (
    <div
      role={depth < 0 ? 'listitem' : 'treeitem'}
      aria-selected={picked || undefined}
      className={`file-row${selected ? ' selected' : ''}${picked ? ' picked' : ''}`}
      style={depth >= 0 ? { ...style, paddingLeft: 8 + depth * 14 + 15 } : style}
      onClick={(e) => onPick(file, e)}
      onContextMenu={onContextMenu && ((e) => onContextMenu(e, file))}
      title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
    >
      {leading && (
        <span className="file-leading" onClick={(e) => e.stopPropagation()}>
          {leading(file)}
        </span>
      )}
      <StatusLetter status={file.status} />
      {file.directory ? (
        <Folder size={14} className={`tree-folder${icons ? ' colored' : ''}`} />
      ) : (
        icons && <FileIcon path={file.path} />
      )}
      <span className="file-path">
        <span className="file-name">{name}</span>
        {dir && <span className="file-dir">{dir}</span>}
      </span>
      <Stats additions={file.additions} deletions={file.deletions} />
      {file.binary && <span className="badge">{t('common.binary')}</span>}
      {file.directory && (
        <span className="badge" title={t('repo.wip.untrackedDirTitle')}>
          {t('repo.wip.untrackedDir')}
        </span>
      )}
      {actions && (
        <span className="file-actions" onClick={(e) => e.stopPropagation()}>
          {actions(file)}
        </span>
      )}
    </div>
  );
});
