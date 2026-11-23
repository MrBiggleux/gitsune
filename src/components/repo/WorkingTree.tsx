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
import { memo, useMemo, useRef, useState } from 'react';
import { useHeight } from '../../hooks/useHeight';
import { useWidthRef } from '../../hooks/useWidth';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import type { DirNode } from '../../lib/fileTree';
import { openInSystem } from '../../lib/open';
import type { FileChange } from '../../lib/types';
import { PANELS, belowColumnMax, belowColumns, useLayout } from '../../store/layout';
import { useRepos } from '../../store/repos';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { Splitter } from '../Splitter';
import { BelowDiff } from './BelowDiff';
import { CommitBox } from './CommitBox';
import { FileList, FileViewToggle, type TreeControls } from './FileList';
import { historyMenuItems } from './historyMenu';
import { ignoreMenuEntry } from './ignoreMenu';

/** Sélection multiple de chaque liste (chemins), lue au moment d'un clic de menu. */
type Selections = { unstaged: ReadonlySet<string>; staged: ReadonlySet<string> };

/**
 * Gestionnaires des listes de fichiers, créés une fois par dépôt (et par langue) : les
 * `FileList` (memo) gardent les mêmes props d'un rendu à l'autre. Astuce React : une
 * fonction recréée à chaque rendu suffit à rendre `memo` inutile ; la sélection, qui change
 * souvent, est lue dans une ref plutôt que capturée.
 */
function fileHandlers(
  path: string,
  t: ReturnType<typeof useT>,
  selections: React.RefObject<Selections>,
) {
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

  const fileMenu = (staged: boolean) => (e: React.MouseEvent, file: FileChange) => {
    // Clic droit sur un fichier de la sélection multiple : les actions portent sur toute la
    // sélection ; ailleurs, sur ce seul fichier.
    const picked = selections.current[staged ? 'staged' : 'unstaged'];
    const many = picked.size > 1 && picked.has(file.path);
    const files = many ? [...picked] : [file.path];
    const count = files.length;
    openMenu(e, [
      !file.directory && {
        label: t('repo.menus.showDiff'),
        icon: <FileDiff size={15} />,
        onClick: () => open(file, staged),
      },
      staged
        ? {
            label: many ? t('repo.wip.unstageSelected', { count }) : t('repo.wip.unstage'),
            icon: <Minus size={15} />,
            onClick: () => void git.unstage(path, files),
          }
        : {
            label: many ? t('repo.wip.stageSelected', { count }) : t('repo.wip.stage'),
            icon: <Plus size={15} />,
            onClick: () => void git.stage(path, files),
          },
      !staged && {
        label: many ? t('repo.wip.discardSelected', { count }) : t('repo.wip.discardChanges'),
        icon: <Undo2 size={15} />,
        danger: true,
        onClick: () => git.discard(path, files),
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
  };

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

/** Sélection limitée aux fichiers encore listés (même objet si rien ne change). */
function keep(picked: ReadonlySet<string>, files: FileChange[] | undefined): ReadonlySet<string> {
  if (!picked.size || !files) return picked.size ? new Set() : picked;
  const present = new Set(files.map((f) => f.path));
  const kept = [...picked].filter((p) => present.has(p));
  return kept.length === picked.size ? picked : new Set(kept);
}

/**
 * Modifications en cours : fichiers non indexés et indexés (boutons au survol, tout
 * indexer…), conflits, et zone de commit (résumé, description, modifier le dernier commit).
 */
export const WorkingTree = memo(function WorkingTree({
  path,
  below = false,
}: {
  path: string;
  /**
   * Panneau des détails en bas : listes à gauche, diff au milieu, zone de commit à droite
   * (au lieu d'une colonne).
   */
  below?: boolean;
}) {
  const t = useT();
  const filesWidth = useLayout((s) => s.sizes.bottomFiles);
  const commitWidth = useLayout((s) => s.sizes.bottomCommit);
  const [panelRef, panelWidth] = useWidthRef<HTMLDivElement>();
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
  // Sélection multiple de chaque liste (Ctrl / Maj + clic), limitée aux fichiers encore
  // présents : un fichier stagé quitte la sélection « unstaged ».
  const [unstagedPicked, setUnstagedPicked] = useState<ReadonlySet<string>>(new Set());
  const [stagedPicked, setStagedPicked] = useState<ReadonlySet<string>>(new Set());
  const unstagedSelection = useMemo(
    () => keep(unstagedPicked, status?.unstaged),
    [unstagedPicked, status?.unstaged],
  );
  const stagedSelection = useMemo(
    () => keep(stagedPicked, status?.staged),
    [stagedPicked, status?.staged],
  );
  const selections = useRef<Selections>({ unstaged: unstagedSelection, staged: stagedSelection });
  selections.current = { unstaged: unstagedSelection, staged: stagedSelection };
  const handlers = useMemo(() => fileHandlers(path, t, selections), [path, t]);

  if (!status || !info) return null;

  const selected = view?.kind === 'diff' && view.target.kind === 'workdir' ? view.target : null;
  const unstagedChosen = [...unstagedSelection];
  const stagedChosen = [...stagedSelection];
  const lists = (
    <>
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
          {unstagedChosen.length > 1 ? (
            // Plusieurs fichiers choisis : les actions de l'en-tête portent sur eux seuls.
            <>
              <button
                type="button"
                className="btn small ghost"
                title={t('repo.wip.discardSelected', { count: unstagedChosen.length })}
                onClick={() => git.discard(path, unstagedChosen)}
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                className="btn small primary"
                title={t('repo.wip.selectHint')}
                onClick={() => void git.stage(path, unstagedChosen)}
              >
                <Plus size={14} /> {t('repo.wip.stageSelected', { count: unstagedChosen.length })}
              </button>
            </>
          ) : (
            status.unstaged.length > 0 && (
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
                  title={t('repo.wip.selectHint')}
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
            )
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.unstaged}
            selected={selected && !selected.staged ? selected.path : null}
            selection={unstagedSelection}
            onSelectionChange={setUnstagedPicked}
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
          {stagedChosen.length > 1 ? (
            <button
              type="button"
              className="btn small primary"
              title={t('repo.wip.selectHint')}
              onClick={() => void git.unstage(path, stagedChosen)}
            >
              <Minus size={14} /> {t('repo.wip.unstageSelected', { count: stagedChosen.length })}
            </button>
          ) : (
            status.staged.length > 0 && (
              <button
                type="button"
                className="btn small"
                title={t('repo.wip.selectHint')}
                onClick={() =>
                  void git.unstage(
                    path,
                    status.staged.map((f) => f.path),
                  )
                }
              >
                <ChevronsUp size={14} /> {t('repo.wip.unstageAll')}
              </button>
            )
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.staged}
            selected={selected?.staged ? selected.path : null}
            selection={stagedSelection}
            onSelectionChange={setStagedPicked}
            {...handlers.staged}
          />
          {!status.staged.length && <div className="wip-empty">{t('repo.wip.noStaged')}</div>}
        </div>
      </div>
    </>
  );
  const commitBox = (
    <CommitBox
      path={path}
      head={info.head}
      state={info.state}
      hasRemotes={info.remotes.length > 0}
      staged={status.staged.length}
      conflicted={status.conflicted.length}
      messageRef={messageRef}
    />
  );
  if (below) {
    // Panneau étroit : les deux colonnes cèdent la place au diff (jusqu'à leur minimum).
    const [filesShown, commitShown] = belowColumns(panelWidth, [
      { width: filesWidth, min: PANELS.bottomFiles.min },
      { width: commitWidth, min: PANELS.bottomCommit.min },
    ]);
    return (
      <div className="wip-panel below" ref={panelRef}>
        <div className="wip-lists" style={{ width: filesShown }}>
          {lists}
        </div>
        <Splitter
          panel="bottomFiles"
          edge="end"
          max={belowColumnMax(panelWidth, commitShown)}
          current={filesShown}
        />
        <BelowDiff path={path} kind="workdir" />
        <Splitter
          panel="bottomCommit"
          edge="start"
          max={belowColumnMax(panelWidth, filesShown)}
          current={commitShown}
        />
        <div className="wip-commit" style={{ width: commitShown }}>
          {commitBox}
        </div>
      </div>
    );
  }
  return (
    <div className="wip-panel">
      {lists}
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
      {commitBox}
    </div>
  );
});
