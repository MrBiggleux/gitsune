import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Archive,
  ArchiveRestore,
  ChevronDown,
  FolderOpen,
  GitBranchPlus,
  GitPullRequest,
  HardDriveDownload,
  RefreshCw,
  Tag,
  Workflow,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { useRepo, useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { openMenuBelow } from '../Menu';

/**
 * Barre d'outils d'un dépôt, à la GitKraken : icône + libellé (libellés masqués quand la
 * place manque, par une requête de conteneur CSS).
 */
export function Toolbar({
  path,
  leading,
  trailing,
}: {
  path: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const repo = useRepo(path);
  const open = useUi((s) => s.open);
  const pullRebase = useSettings((s) => s.pullRebase);
  const info = repo?.info;
  if (!info) return null;
  const head = info.head;
  const hasRemote = info.remotes.length > 0;
  const prsSupported = info.remotes.some((r) => r.hosted && r.hosted.provider !== 'generic');
  const stashCount = repo.stashes.length;
  const view = repo.view.kind;

  return (
    <div className="toolbar">
      {leading}
      <div className="toolbar-repo">
        <div className="toolbar-repo-name">{info.name}</div>
        <button
          type="button"
          className="toolbar-branch"
          title="Changer de branche"
          onClick={(e) => {
            const locals = repo.refs.filter((r) => r.kind === 'local');
            openMenuBelow(e.currentTarget, [
              '#Branches locales',
              ...locals.slice(0, 18).map((r) => ({
                label: r.shorthand,
                icon: r.isHead ? (
                  <span className="menu-dot" style={{ background: 'var(--accent)' }} />
                ) : undefined,
                onClick: () => void git.checkoutRef(path, r),
              })),
              locals.length > 18 && {
                label: 'Toutes les branches… (Ctrl+K)',
                onClick: () => useUi.getState().setPalette(true),
              },
              '-',
              {
                label: 'Nouvelle branche…',
                icon: <GitBranchPlus size={15} />,
                onClick: () =>
                  open({
                    kind: 'branch',
                    path,
                    from: head.commit ?? 'HEAD',
                    fromLabel: head.branch ?? 'HEAD',
                  }),
              },
            ]);
          }}
        >
          {head.branch ?? (head.commit ? `détachée @ ${head.commit.slice(0, 7)}` : 'aucun commit')}
          <ChevronDown size={13} />
        </button>
      </div>

      <div className="toolbar-actions">
        <ToolButton
          icon={<RefreshCw size={17} />}
          label="Récupérer"
          title="Récupérer tous les remotes (fetch --prune)"
          disabled={!hasRemote}
          onClick={() => void git.fetch(path)}
        />
        <ToolButton
          icon={<ArrowDownToLine size={17} />}
          label="Tirer"
          title={pullRebase ? 'Tirer (rebase)' : 'Tirer (fusion)'}
          count={head.behind}
          disabled={!hasRemote || !head.upstream}
          onClick={() => void git.pull(path)}
          menu={(el) =>
            openMenuBelow(el, [
              { label: 'Tirer (fusion)', onClick: () => void git.pull(path, false) },
              { label: 'Tirer (rebase)', onClick: () => void git.pull(path, true) },
              '-',
              { label: 'Récupérer tous les remotes', onClick: () => void git.fetch(path) },
              {
                label: `Par défaut : ${pullRebase ? 'rebase' : 'fusion'} (changer)`,
                onClick: () => useSettings.getState().set({ pullRebase: !pullRebase }),
              },
            ])
          }
        />
        <ToolButton
          icon={<ArrowUpFromLine size={17} />}
          label="Pousser"
          count={head.ahead}
          disabled={!hasRemote || !head.branch}
          onClick={() => void git.push(path)}
          menu={(el) =>
            openMenuBelow(el, [
              { label: 'Pousser', onClick: () => void git.push(path) },
              {
                label: 'Pousser en forçant…',
                danger: true,
                onClick: () => void git.push(path, true),
              },
              {
                label: 'Pousser les tags',
                icon: <Tag size={15} />,
                onClick: () => void git.pushTags(path),
              },
            ])
          }
        />
        <span className="toolbar-sep" />
        <ToolButton
          icon={<GitBranchPlus size={17} />}
          label="Branche"
          disabled={head.unborn}
          onClick={() =>
            open({
              kind: 'branch',
              path,
              from: head.commit ?? 'HEAD',
              fromLabel: head.branch ?? 'HEAD',
            })
          }
        />
        <ToolButton
          icon={<Archive size={17} />}
          label="Remiser"
          title="Remiser les modifications (stash)"
          disabled={info.changes === 0}
          onClick={() => open({ kind: 'stash', path })}
        />
        <ToolButton
          icon={<ArchiveRestore size={17} />}
          label="Réappliquer"
          title="Appliquer et supprimer la dernière remise (stash pop)"
          count={stashCount}
          neutralCount
          disabled={stashCount === 0}
          onClick={() => void git.stashApply(path, 0, true)}
        />
        <span className="toolbar-sep" />
        <ToolButton
          icon={<Workflow size={17} />}
          label="Git Flow"
          active={!!repo.flow?.enabled}
          onClick={() => open({ kind: 'flow', path })}
          menu={
            repo.flow?.enabled
              ? (el) =>
                  openMenuBelow(el, [
                    '#Démarrer',
                    {
                      label: 'Feature…',
                      onClick: () => open({ kind: 'flow', path, start: 'feature' }),
                    },
                    {
                      label: 'Release…',
                      onClick: () => open({ kind: 'flow', path, start: 'release' }),
                    },
                    {
                      label: 'Hotfix…',
                      onClick: () => open({ kind: 'flow', path, start: 'hotfix' }),
                    },
                    {
                      label: 'Bugfix…',
                      onClick: () => open({ kind: 'flow', path, start: 'bugfix' }),
                    },
                    '-',
                    { label: 'Terminer une branche…', onClick: () => open({ kind: 'flow', path }) },
                  ])
              : undefined
          }
        />
        <ToolButton
          icon={<HardDriveDownload size={17} />}
          label="LFS"
          title="Git LFS : fichiers volumineux"
          active={!!repo.lfs?.enabled}
          onClick={() => open({ kind: 'lfs', path })}
        />
        {prsSupported && (
          <ToolButton
            icon={<GitPullRequest size={17} />}
            label="Pull requests"
            active={view === 'prs'}
            count={repo.prs?.items.length ?? 0}
            neutralCount
            onClick={() =>
              useRepos
                .getState()
                .setView(path, view === 'prs' ? { kind: 'graph' } : { kind: 'prs' })
            }
          />
        )}
      </div>

      <div className="toolbar-end">
        <button
          type="button"
          className="icon-btn"
          title="Ouvrir le dossier"
          onClick={() => void backend.openPath(path)}
        >
          <FolderOpen size={17} />
        </button>
        {trailing}
      </div>
    </div>
  );
}

function ToolButton({
  icon,
  label,
  title,
  count = 0,
  neutralCount,
  disabled,
  active,
  onClick,
  menu,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  count?: number;
  /** Compteur informatif (pas une action en attente). */
  neutralCount?: boolean;
  disabled?: boolean;
  active?: boolean;
  onClick: () => void;
  menu?: (el: HTMLElement) => void;
}) {
  return (
    <div className={`tool${active ? ' active' : ''}${menu ? ' has-menu' : ''}`}>
      <button
        type="button"
        className="tool-main"
        title={title ?? label}
        disabled={disabled}
        onClick={onClick}
      >
        <span className="tool-icon">
          {icon}
          {count > 0 && (
            <span className={`tool-count${neutralCount ? ' neutral' : ''}`}>
              {count > 99 ? '99+' : count}
            </span>
          )}
        </span>
        <span className="tool-label">{label}</span>
      </button>
      {menu && (
        <button
          type="button"
          className="tool-menu"
          aria-label={`${label} : options`}
          disabled={disabled}
          onClick={(e) => menu(e.currentTarget.parentElement!)}
        >
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  );
}
