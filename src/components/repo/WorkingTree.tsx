import {
  ChevronsDown,
  ChevronsUp,
  Copy,
  FileDiff,
  FileText,
  FolderOpen,
  Minus,
  Plus,
  Swords,
  Undo2,
} from 'lucide-react';
import { memo, useMemo } from 'react';
import { useHeight } from '../../hooks/useHeight';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import type { DirNode } from '../../lib/fileTree';
import { openInSystem } from '../../lib/open';
import type { FileChange } from '../../lib/types';
import { PANELS, useLayout } from '../../store/layout';
import { useRepos } from '../../store/repos';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { Splitter } from '../Splitter';
import { CommitBox } from './CommitBox';
import { FileList, FileViewToggle, type TreeControls } from './FileList';
import { historyMenuItems } from './historyMenu';
import { ignoreMenuEntry } from './ignoreMenu';

/**
 * Gestionnaires des listes de fichiers, créés une fois par dépôt (et par langue) : les
 * `FileList` (memo) gardent les mêmes props d'un rendu à l'autre. Astuce React : une
 * fonction recréée à chaque rendu suffit à rendre `memo` inutile.
 */
function fileHandlers(path: string, t: ReturnType<typeof useT>) {
  const open = (file: FileChange, staged: boolean) => {
    // Dossier non suivi d'un bloc : pas de diff (il en listerait tout le contenu).
    if (file.directory) {
      notify.flash(t('repo.wip.untrackedDirHint', { dir: `${file.path}/` }));
      return;
    }
    useRepos
      .getState()
      .setView(path, { kind: 'diff', target: { kind: 'workdir', path: file.path, staged } });
  };

  const copyPath = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };

  const fileMenu = (staged: boolean) => (e: React.MouseEvent, file: FileChange) =>
    openMenu(e, [
      !file.directory && {
        label: t('repo.menus.showDiff'),
        icon: <FileDiff size={15} />,
        onClick: () => open(file, staged),
      },
      staged
        ? {
            label: t('repo.wip.unstage'),
            icon: <Minus size={15} />,
            onClick: () => void git.unstage(path, [file.path]),
          }
        : {
            label: t('repo.wip.stage'),
            icon: <Plus size={15} />,
            onClick: () => void git.stage(path, [file.path]),
          },
      !staged && {
        label: t('repo.wip.discardChanges'),
        icon: <Undo2 size={15} />,
        danger: true,
        onClick: () => git.discard(path, [file.path]),
      },
      '-',
      ...(file.directory ? [] : historyMenuItems(path, file.path, null, file.status === 'deleted')),
      !file.directory && '-',
      file.status !== 'deleted' &&
        ignoreMenuEntry(path, file.directory ? { dir: file.path, files: [file] } : { file }),
      file.status !== 'deleted' && '-',
      {
        label: t('repo.wip.copyPath'),
        icon: <Copy size={15} />,
        onClick: () => copyPath(file.path),
      },
      {
        label: t('repo.menus.copyName'),
        onClick: () => copyPath(file.path.split('/').pop() ?? file.path),
      },
      file.status !== 'deleted' && {
        label: t('repo.wip.openFile'),
        icon: <FileText size={15} />,
        onClick: () => void openInSystem(`${path}/${file.path}`),
      },
      {
        label: t('repo.menus.openFolder'),
        icon: <FolderOpen size={15} />,
        onClick: () => void openInSystem(`${path}/${file.path.split('/').slice(0, -1).join('/')}`),
      },
    ]);

  /** Menu d'un dossier (arborescence) : indexer, désindexer ou abandonner tout le dossier. */
  const dirMenu = (staged: boolean) => (e: React.MouseEvent, dir: DirNode, tree: TreeControls) => {
    const files = dir.files.map((f) => f.path);
    openMenu(e, [
      `#${dir.path}`,
      staged
        ? {
            label: t('repo.menus.unstageFolder'),
            icon: <Minus size={15} />,
            onClick: () => void git.unstage(path, files),
          }
        : {
            label: t('repo.menus.stageFolder'),
            icon: <Plus size={15} />,
            onClick: () => void git.stage(path, files),
          },
      !staged && {
        label: t('repo.menus.discardFolder'),
        icon: <Undo2 size={15} />,
        danger: true,
        onClick: () => git.discard(path, files),
      },
      '-',
      ignoreMenuEntry(path, { dir: dir.path, files: dir.files }),
      '-',
      {
        label: t('repo.menus.copyPath'),
        icon: <Copy size={15} />,
        onClick: () => copyPath(dir.path),
      },
      {
        label: t('repo.menus.openFolder'),
        icon: <FolderOpen size={15} />,
        onClick: () => void openInSystem(`${path}/${dir.path}`),
      },
      '-',
      { label: t('repo.menus.expandAll'), onClick: tree.expandAll },
      { label: t('repo.menus.collapseAll'), onClick: tree.collapseAll },
    ]);
  };

  const stageButton = (f: FileChange) => (
    <>
      <button
        type="button"
        className="icon-btn small"
        title={t('repo.wip.discard')}
        onClick={() => git.discard(path, [f.path])}
      >
        <Undo2 size={13} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        title={t('repo.wip.stage')}
        onClick={() => void git.stage(path, [f.path])}
      >
        <Plus size={14} />
      </button>
    </>
  );
  const unstageButton = (f: FileChange) => (
    <button
      type="button"
      className="icon-btn small"
      title={t('repo.wip.unstage')}
      onClick={() => void git.unstage(path, [f.path])}
    >
      <Minus size={14} />
    </button>
  );
  const stageDirButton = (d: DirNode) => (
    <button
      type="button"
      className="icon-btn small"
      title={t('repo.menus.stageFolder')}
      onClick={() =>
        void git.stage(
          path,
          d.files.map((f) => f.path),
        )
      }
    >
      <Plus size={14} />
    </button>
  );
  const unstageDirButton = (d: DirNode) => (
    <button
      type="button"
      className="icon-btn small"
      title={t('repo.menus.unstageFolder')}
      onClick={() =>
        void git.unstage(
          path,
          d.files.map((f) => f.path),
        )
      }
    >
      <Minus size={14} />
    </button>
  );
  return {
    unstaged: {
      onOpen: (f: FileChange) => open(f, false),
      onContextMenu: fileMenu(false),
      onDirContextMenu: dirMenu(false),
      dirActions: stageDirButton,
      actions: stageButton,
    },
    staged: {
      onOpen: (f: FileChange) => open(f, true),
      onContextMenu: fileMenu(true),
      onDirContextMenu: dirMenu(true),
      dirActions: unstageDirButton,
      actions: unstageButton,
    },
    openConflict: (file: FileChange) =>
      useRepos.getState().setView(path, { kind: 'conflicts', file: file.path }),
  };
}

/**
 * Modifications en cours : fichiers non indexés et indexés (boutons au survol, tout
 * indexer…), conflits, et zone de commit (résumé, description, modifier le dernier commit).
 */
export const WorkingTree = memo(function WorkingTree({ path }: { path: string }) {
  const t = useT();
  // Astuce React : un sélecteur par champ utilisé ; avec `useRepo(path)` (tout le dépôt),
  // chaque page d'historique chargée re-rendait la liste des fichiers et le message.
  const status = useRepos((s) => s.repos[path]?.status);
  const info = useRepos((s) => s.repos[path]?.info);
  const view = useRepos((s) => s.repos[path]?.view);
  // Partage Unstaged / Staged : hauteur choisie pour Unstaged, bornée à la place réelle.
  const unstagedHeight = useLayout((s) => s.sizes.wipUnstaged);
  const [unstagedRef, unstagedShown] = useHeight<HTMLDivElement>();
  const [stagedRef, stagedShown] = useHeight<HTMLDivElement>();
  const [messageRef, messageShown] = useHeight<HTMLDivElement>();
  const handlers = useMemo(() => fileHandlers(path, t), [path, t]);

  if (!status || !info) return null;

  const selected = view?.kind === 'diff' && view.target.kind === 'workdir' ? view.target : null;
  return (
    <div className="wip-panel">
      {status.conflicted.length > 0 && (
        <div className="wip-section conflicts">
          <div className="wip-section-head">
            <Swords size={14} />
            <span className="grow">
              {t('repo.wip.conflicted', { count: status.conflicted.length })}
            </span>
            <button
              type="button"
              className="btn small primary"
              onClick={() => useRepos.getState().setView(path, { kind: 'conflicts', file: null })}
            >
              {t('repo.wip.resolve')}
            </button>
          </div>
          <FileList files={status.conflicted} onOpen={handlers.openConflict} />
        </div>
      )}

      <div className="wip-section unstaged" ref={unstagedRef} style={{ flexBasis: unstagedHeight }}>
        <div className="wip-section-head">
          <span className="grow">
            {t('repo.wip.unstaged')} <span className="faint">{status.unstaged.length}</span>
          </span>
          <FileViewToggle />
          {status.unstaged.length > 0 && (
            <>
              <button
                type="button"
                className="btn small ghost"
                title={t('repo.wip.discardAll')}
                onClick={() =>
                  git.discard(
                    path,
                    status.unstaged.map((f) => f.path),
                  )
                }
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() =>
                  void git.stage(
                    path,
                    status.unstaged.map((f) => f.path),
                  )
                }
              >
                <ChevronsDown size={14} /> {t('repo.wip.stageAll')}
              </button>
            </>
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.unstaged}
            selected={selected && !selected.staged ? selected.path : null}
            {...handlers.unstaged}
          />
          {!status.unstaged.length && <div className="wip-empty">{t('repo.wip.noUnstaged')}</div>}
        </div>
      </div>

      <Splitter
        panel="wipUnstaged"
        edge="end"
        orientation="horizontal"
        current={unstagedShown || undefined}
        max={stagedShown ? unstagedShown + stagedShown - PANELS.wipUnstaged.min : undefined}
      />
      <div className="wip-section staged" ref={stagedRef}>
        <div className="wip-section-head">
          <span className="grow">
            {t('repo.wip.staged')} <span className="faint">{status.staged.length}</span>
          </span>
          {status.staged.length > 0 && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void git.unstage(
                  path,
                  status.staged.map((f) => f.path),
                )
              }
            >
              <ChevronsUp size={14} /> {t('repo.wip.unstageAll')}
            </button>
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.staged}
            selected={selected?.staged ? selected.path : null}
            {...handlers.staged}
          />
          {!status.staged.length && <div className="wip-empty">{t('repo.wip.noStaged')}</div>}
        </div>
      </div>

      <Splitter
        panel="wipMessage"
        edge="start"
        orientation="horizontal"
        current={messageShown || undefined}
        // La description prend sur « Staged », jusqu'à sa hauteur minimale (comme le séparateur
        // du dessus) : le glissement suit la souris ; plus de place en remontant celui-ci.
        max={
          messageShown && stagedShown
            ? messageShown + Math.max(0, stagedShown - PANELS.wipUnstaged.min)
            : undefined
        }
      />
      <CommitBox
        path={path}
        head={info.head}
        state={info.state}
        hasRemotes={info.remotes.length > 0}
        staged={status.staged.length}
        conflicted={status.conflicted.length}
        messageRef={messageRef}
      />
    </div>
  );
});
