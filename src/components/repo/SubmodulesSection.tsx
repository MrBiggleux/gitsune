import { AnimatePresence, motion } from 'motion/react';
import {
  Boxes,
  ChevronRight,
  Copy,
  FolderGit2,
  FolderOpen,
  Plus,
  RefreshCw,
  Trash2,
  Unplug,
  UserRound,
} from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useT, type MessageKey } from '../../i18n';
import { backend } from '../../lib/backend';
import { openInSystem, openRepo } from '../../lib/open';
import type { SubmoduleInfo, SubmoduleStatus } from '../../lib/types';
import { submoduleAccountsOf, useAccounts } from '../../store/accounts';
import { useRepos } from '../../store/repos';
import { useSubmodules } from '../../store/submodules';
import { attempt, notify, withProgress } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { openMenu } from '../Menu';
import { sectionMenu } from './sidebarMenu';

/** Infobulle de chaque état (clés `submodules.status.*`). */
const STATUS_KEY: Record<SubmoduleStatus, MessageKey> = {
  uninitialized: 'submodules.status.uninitialized',
  'up-to-date': 'submodules.status.upToDate',
  modified: 'submodules.status.modified',
  dirty: 'submodules.status.dirty',
  missing: 'submodules.status.missing',
};

/** Chemin complet d'un sous-module, avec le séparateur du dépôt (Windows compris). */
function submodulePath(repoPath: string, sub: SubmoduleInfo) {
  const sep = repoPath.includes('\\') && !repoPath.includes('/') ? '\\' : '/';
  return `${repoPath.replace(/[\\/]+$/, '')}${sep}${sub.path.split('/').join(sep)}`;
}

// Section ouverte ou repliée, mémorisée pour la session (tous dépôts confondus).
let sectionOpen = true;

/**
 * Update (init + récursif) de sous-modules, avec progression ; tous si `names` est nul.
 * Chaque sous-module part avec son compte (choisi, ou celui du remote du dépôt qui partage son
 * hôte et son propriétaire) : plus le compte d'`origin` pour tous, qui ne convenait pas à un
 * sous-module d'une autre organisation.
 */
async function update(path: string, names: string[] | null, label: string, done: string) {
  await useAccounts.getState().ready();
  const subs = useSubmodules.getState().lists[path] ?? [];
  const remotes = useRepos.getState().repos[path]?.info?.remotes ?? [];
  const accounts = submoduleAccountsOf(path, subs, remotes);
  await withProgress(label, done, (opId) =>
    backend.submoduleUpdate(path, names, undefined, accounts, opId),
  );
  await useSubmodules.getState().load(path);
  void useRepos.getState().refresh(path);
}

/**
 * Section « Sous-modules » de la barre latérale : état de chaque sous-module (pastille),
 * double-clic pour l'ouvrir dans un onglet, menu contextuel (Update, Sync, supprimer…).
 */
// `memo` : la barre latérale se redessine (filtre, références) sans toucher à cette section.
export const SubmodulesSection = memo(function SubmodulesSection({ path }: { path: string }) {
  const t = useT();
  const list = useSubmodules((s) => s.lists[path]);
  const [open, setOpen] = useState(sectionOpen);

  useEffect(() => {
    void useSubmodules.getState().load(path);
  }, [path]);

  if (!list) return null;

  const toggle = () => {
    sectionOpen = !open;
    setOpen(!open);
  };

  return (
    <div className="side-section">
      <div
        className="side-header"
        onClick={toggle}
        onContextMenu={(e) => openMenu(e, sectionMenu('submodules', t))}
      >
        <ChevronRight size={13} className={`chevron${open ? ' open' : ''}`} />
        <Boxes size={14} />
        <span className="side-title">{t('submodules.title')}</span>
        <span className="side-count">{list.length}</span>
        {list.length > 0 && (
          <button
            type="button"
            className="icon-btn small side-action"
            title={t('submodules.updateAll')}
            onClick={(e) => {
              e.stopPropagation();
              void update(path, null, t('submodules.updating'), t('submodules.updated'));
            }}
          >
            <RefreshCw size={13} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small side-action"
          title={t('submodules.add')}
          onClick={(e) => {
            e.stopPropagation();
            useUi.getState().open({ kind: 'submodule', path });
          }}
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
            {list.length === 0 ? (
              <div className="side-empty">{t('submodules.empty')}</div>
            ) : (
              list.map((sub) => <SubmoduleItem key={sub.name} path={path} sub={sub} />)
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

function SubmoduleItem({ path, sub }: { path: string; sub: SubmoduleInfo }) {
  const t = useT();
  const full = submodulePath(path, sub);
  const openable = sub.status !== 'uninitialized' && sub.status !== 'missing';
  const name = sub.path.split('/').pop() ?? sub.path;
  const dir = sub.path.slice(0, sub.path.length - name.length);

  const menu = (e: React.MouseEvent) =>
    openMenu(e, [
      `#${sub.path}`,
      openable && {
        label: t('submodules.menu.open'),
        icon: <FolderGit2 size={15} />,
        onClick: () => void openRepo(full),
      },
      {
        label: t('submodules.menu.update'),
        icon: <RefreshCw size={15} />,
        onClick: () =>
          void update(
            path,
            [sub.name],
            t('submodules.updatingOne', { name: sub.path }),
            t('submodules.updated'),
          ),
      },
      sub.url && {
        label: t('submodules.menu.account'),
        icon: <UserRound size={15} />,
        onClick: () => useUi.getState().open({ kind: 'repo-settings', path, section: 'remotes' }),
      },
      {
        label: t('submodules.menu.sync'),
        icon: <Unplug size={15} />,
        onClick: async () => {
          const ok = await attempt(t('submodules.syncFailed'), () =>
            backend.submoduleSync(path).then(() => true),
          );
          if (ok) notify.success(t('submodules.synced'));
        },
      },
      '-',
      sub.url && {
        label: t('submodules.menu.copyUrl'),
        icon: <Copy size={15} />,
        onClick: () => {
          void navigator.clipboard.writeText(sub.url!);
          notify.flash(t('submodules.copied'));
        },
      },
      openable && {
        label: t('submodules.menu.openFolder'),
        icon: <FolderOpen size={15} />,
        onClick: () => void openInSystem(full),
      },
      '-',
      {
        label: t('submodules.menu.remove'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () =>
          confirm({
            title: t('submodules.removeTitle', { name: sub.path }),
            message: t('submodules.removeMessage'),
            confirm: t('common.delete'),
            danger: true,
            onConfirm: async () => {
              const ok = await attempt(t('submodules.removeFailed'), () =>
                backend.submoduleRemove(path, sub.name).then(() => true),
              );
              if (!ok) return;
              notify.success(t('submodules.removed', { name: sub.path }));
              await useSubmodules.getState().load(path);
              void useRepos.getState().refresh(path);
            },
          }),
      },
    ]);

  return (
    <button
      type="button"
      className="side-item submodule-item"
      style={{ paddingLeft: 26 }}
      title={`${sub.path}\n${sub.url ?? t('submodules.noUrl')}`}
      onDoubleClick={() => openable && void openRepo(full)}
      onContextMenu={menu}
    >
      <span className="side-icon">
        <FolderGit2 size={13} />
      </span>
      <span className="side-label">
        {dir && <span className="faint">{dir}</span>}
        {name}
      </span>
      <span
        className={`submodule-dot ${sub.status}`}
        data-tip={t(STATUS_KEY[sub.status])}
        aria-label={t(STATUS_KEY[sub.status])}
      />
    </button>
  );
}
