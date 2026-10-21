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
import { memo, useMemo, useState, type ReactNode } from 'react';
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
  selected?: string | null;
  onOpen: (file: FileChange) => void;
  onContextMenu?: (e: React.MouseEvent, file: FileChange) => void;
  /** Boutons affichés au survol d'un fichier. */
  actions?: (file: FileChange) => ReactNode;
  /** Arborescence : menu et boutons d'un dossier (reçoivent ses fichiers). */
  onDirContextMenu?: (e: React.MouseEvent, dir: DirNode, tree: TreeControls) => void;
  dirActions?: (dir: DirNode) => ReactNode;
}

/** Actions sur l'arbre, pour les menus contextuels des dossiers. */
export interface TreeControls {
  expandAll: () => void;
  collapseAll: () => void;
}

/**
 * Liste de fichiers modifiés, à plat (nom, dossier discret) ou en arborescence (dossiers
 * repliables, totaux par dossier), selon le réglage `fileView`.
 */
export const FileList = memo(function FileList(props: FileListProps) {
  const view = useSettings((s) => s.fileView);
  return view === 'tree' ? <FileTree {...props} /> : <FlatList {...props} />;
});

function FlatList({ files, selected, onOpen, onContextMenu, actions }: FileListProps) {
  return (
    <div className="file-list" role="list">
      {files.map((file) => (
        <FileRow
          key={file.path}
          file={file}
          name={splitPath(file.path).file}
          dir={splitPath(file.path).dir}
          depth={-1}
          selected={selected === file.path}
          onOpen={onOpen}
          onContextMenu={onContextMenu}
          actions={actions}
        />
      ))}
    </div>
  );
}

function FileTree({
  files,
  selected,
  onOpen,
  onContextMenu,
  actions,
  onDirContextMenu,
  dirActions,
}: FileListProps) {
  const icons = useSettings((s) => s.fileIcons);
  const tree = useMemo(() => buildFileTree(files), [files]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => visibleRows(tree, collapsed), [tree, collapsed]);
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
    <div className="file-list tree" role="tree">
      {rows.map(({ node, depth }) =>
        node.kind === 'dir' ? (
          <div
            key={`d:${node.path}`}
            role="treeitem"
            aria-expanded={!collapsed.has(node.path)}
            className="file-row dir"
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => toggle(node.path)}
            onContextMenu={onDirContextMenu && ((e) => onDirContextMenu(e, node, controls))}
            title={node.path}
          >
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
            selected={selected === node.file.path}
            onOpen={onOpen}
            onContextMenu={onContextMenu}
            actions={actions}
          />
        ),
      )}
    </div>
  );
}

const allDirs = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((n) => (n.kind === 'dir' ? [n.path, ...allDirs(n.children)] : []));

function Stats({ additions, deletions }: { additions: number; deletions: number }) {
  if (!additions && !deletions) return null;
  return (
    <span className="file-stats">
      {additions > 0 && <span className="add">+{additions}</span>}
      {deletions > 0 && <span className="del">−{deletions}</span>}
    </span>
  );
}

function FileRow({
  file,
  name,
  dir,
  depth,
  selected,
  onOpen,
  onContextMenu,
  actions,
}: {
  file: FileChange;
  name: string;
  dir?: string;
  /** Profondeur dans l'arbre (-1 : liste à plat). */
  depth: number;
  selected: boolean;
  onOpen: (file: FileChange) => void;
  onContextMenu?: (e: React.MouseEvent, file: FileChange) => void;
  actions?: (file: FileChange) => ReactNode;
}) {
  const t = useT();
  const icons = useSettings((s) => s.fileIcons);
  return (
    <div
      role={depth < 0 ? 'listitem' : 'treeitem'}
      className={`file-row${selected ? ' selected' : ''}`}
      style={depth >= 0 ? { paddingLeft: 8 + depth * 14 + 15 } : undefined}
      onClick={() => onOpen(file)}
      onContextMenu={onContextMenu && ((e) => onContextMenu(e, file))}
      title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
    >
      <StatusLetter status={file.status} />
      {icons && <FileIcon path={file.path} />}
      <span className="file-path">
        <span className="file-name">{name}</span>
        {dir && <span className="file-dir">{dir}</span>}
      </span>
      <Stats additions={file.additions} deletions={file.deletions} />
      {file.binary && <span className="badge">{t('common.binary')}</span>}
      {actions && (
        <span className="file-actions" onClick={(e) => e.stopPropagation()}>
          {actions(file)}
        </span>
      )}
    </div>
  );
}
