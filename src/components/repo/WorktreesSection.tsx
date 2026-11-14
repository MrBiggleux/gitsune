import { AnimatePresence, motion } from 'motion/react';
import {
  Bot,
  ChevronRight,
  Copy,
  Eraser,
  FolderGit2,
  FolderOpen,
  FolderTree,
  Lock,
  LockOpen,
  Plus,
  SquareTerminal,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { shortId } from '../../lib/format';
import { openInSystem, openRepo, openTerminal } from '../../lib/open';
import type { WorktreeInfo } from '../../lib/types';
import { notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { useWorktrees } from '../../store/worktrees';
import { openMenu } from '../Menu';
import { sectionMenu } from './sidebarMenu';

// Section ouverte ou repliée, mémorisée pour la session (tous dépôts confondus).
let sectionOpen = true;

/** Dossiers où les agents IA créent leurs worktrees (Claude Code, Codex, Cursor…). */
const AGENT_DIRS = /[\\/]\.(claude|codex|cursor|copilot|gemini)[\\/](worktrees|trees)[\\/]/i;

/** Dernier élément d'un chemin (nom du dossier). */
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/**
 * Section « Worktrees » de la barre latérale : la copie principale et les worktrees liés,
 * avec leur branche ; double-clic pour en ouvrir un dans un onglet, menu contextuel
 * (dossier, terminal, verrou, suppression). Liste lue à l'ouverture du dépôt et quand ses
 * références changent ; rien n'est affiché tant qu'il n'y a qu'une copie de travail.
 */
// `memo` : la barre latérale se redessine (filtre, références) sans toucher à cette section.
export const WorktreesSection = memo(function WorktreesSection({ path }: { path: string }) {
  const t = useT();
  const list = useWorktrees((s) => s.lists[path]);
  const [open, setOpen] = useState(sectionOpen);

  useEffect(() => {
    void useWorktrees.getState().load(path);
  }, [path]);

  if (!list) return null;
  const linked = list.filter((w) => !w.main);
  const missing = linked.filter((w) => w.missing && !w.locked).length;

  const toggle = () => {
    sectionOpen = !open;
    setOpen(!open);
  };
  const add = (e: React.MouseEvent) => {
    e.stopPropagation();
    useUi.getState().open({ kind: 'worktree', path });
  };

  return (
    <div className="side-section">
      <div
        className="side-header"
        onClick={toggle}
        onContextMenu={(e) =>
          openMenu(e, [
            { label: t('worktrees.add'), icon: <Plus size={15} />, onClick: () => add(e) },
            missing > 0 && {
              label: t('worktrees.menu.prune'),
              icon: <Eraser size={15} />,
              onClick: () => void git.pruneWorktrees(path),
            },
            '-',
            ...sectionMenu('worktrees', t),
          ])
        }
      >
        <ChevronRight size={13} className={`chevron${open ? ' open' : ''}`} />
        <FolderTree size={14} />
        <span className="side-title">{t('worktrees.title')}</span>
        <span className="side-count">{linked.length}</span>
        <button
          type="button"
          className="icon-btn small side-action"
          title={t('worktrees.add')}
          onClick={add}
        >
          <Plus size={14} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="side-content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {linked.length === 0 ? (
              <div className="side-empty">{t('worktrees.empty')}</div>
            ) : (
              list.map((wt) => <WorktreeItem key={wt.path} path={path} wt={wt} />)
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

const WorktreeItem = memo(function WorktreeItem({ path, wt }: { path: string; wt: WorktreeInfo }) {
  const t = useT();
  const agent = AGENT_DIRS.test(wt.path);
  const openable = !wt.missing && !wt.current;
  const label = wt.branch ?? (wt.head ? shortId(wt.head) : folderName(wt.path));

  const menu = (e: React.MouseEvent) =>
    openMenu(e, [
      `#${wt.path}`,
      openable && {
        label: t('worktrees.menu.open'),
        icon: <FolderGit2 size={15} />,
        onClick: () => void openRepo(wt.path),
      },
      !wt.missing && {
        label: t('worktrees.menu.openFolder'),
        icon: <FolderOpen size={15} />,
        onClick: () => void openInSystem(wt.path),
      },
      !wt.missing && {
        label: t('worktrees.menu.terminal'),
        icon: <SquareTerminal size={15} />,
        onClick: () => void openTerminal(wt.path),
      },
      {
        label: t('worktrees.menu.copyPath'),
        icon: <Copy size={15} />,
        onClick: () => {
          void navigator.clipboard.writeText(wt.path);
          notify.flash(t('repo.menus.copied'));
        },
      },
      !wt.main && '-',
      !wt.main && {
        label: t(wt.locked ? 'worktrees.menu.unlock' : 'worktrees.menu.lock'),
        icon: wt.locked ? <LockOpen size={15} /> : <Lock size={15} />,
        onClick: () => void git.lockWorktree(path, wt, !wt.locked),
      },
      !wt.main &&
        !wt.current && {
          label: t('worktrees.menu.remove'),
          icon: <Trash2 size={15} />,
          danger: true,
          disabled: wt.locked,
          onClick: () => git.removeWorktree(path, wt),
        },
    ]);

  const tip = [
    wt.path,
    wt.main && t('worktrees.main'),
    wt.current && t('worktrees.current'),
    !wt.branch && !wt.missing && t('worktrees.detached'),
    wt.locked &&
      (wt.lockReason
        ? t('worktrees.lockedReason', { reason: wt.lockReason })
        : t('worktrees.locked')),
    wt.missing && t('worktrees.missing'),
    agent && t('worktrees.agent'),
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <button
      type="button"
      className={`side-item worktree-item${wt.current ? ' current' : ''}${wt.missing ? ' missing' : ''}`}
      style={{ paddingLeft: 26 }}
      title={tip}
      onDoubleClick={() => openable && void openRepo(wt.path)}
      onContextMenu={menu}
    >
      <span className="side-icon">
        {wt.missing ? (
          <TriangleAlert size={13} />
        ) : agent ? (
          <Bot size={13} />
        ) : (
          <FolderTree size={13} />
        )}
      </span>
      <span className="side-label">
        {label}
        <span className="faint worktree-folder">
          {wt.main ? t('worktrees.main') : folderName(wt.path)}
        </span>
      </span>
      {wt.locked && <Lock size={11} className="faint worktree-lock" />}
      {wt.current && <span className="worktree-here" aria-label={t('worktrees.current')} />}
    </button>
  );
});
