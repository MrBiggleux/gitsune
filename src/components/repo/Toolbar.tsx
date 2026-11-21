import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Archive,
  ArchiveRestore,
  Bot,
  ChartColumnBig,
  ChevronDown,
  CircleDot,
  FolderOpen,
  Play,
  SlidersHorizontal,
  SquareTerminal,
  GitBranchPlus,
  GitPullRequest,
  HardDriveDownload,
  RefreshCw,
  Tag,
  Workflow,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { useAiEnabled } from '../../store/assist';
import { useRepoIssues } from '../../store/issues';
import { useRepos } from '../../store/repos';
import { useRun } from '../../store/run';
import { useRepoSettings } from '../../store/repoSettings';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { useUi } from '../../store/ui';
import { openMenu, openMenuBelow } from '../Menu';
import { openInSystem, openTerminal } from '../../lib/open';
import { supportsIssues } from '../../lib/issues';
import { formatShortcut } from '../../lib/shortcuts';
import type { PullStrategy } from '../../lib/types';
import { ProviderMark } from '../dialogs/common';
import { hostedRemotes, openOnHost, openOnHostItems, openOnHostLabel } from './openOnHost';
import { createPrItem, fetchRemoteItems, pushToItem } from './remoteMenus';
import { RepoIcon } from '../RepoIcon';
import { commandsMenu, terminalMenu } from './runMenus';

/** Infobulle du bouton Pull selon la stratégie qui s'applique. */
const PULL_LABELS = {
  merge: 'repo.toolbar.pullMerge',
  rebase: 'repo.toolbar.pullRebase',
  'ff-only': 'repo.toolbar.pullFfOnly',
} as const satisfies Record<PullStrategy, string>;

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
  const t = useT();
  // Champs affichés seulement (pas la sélection ni le détail d'un commit).
  const repo = useRepos(
    useShallow((s) => {
      const r = s.repos[path];
      return {
        info: r?.info ?? null,
        stashCount: r?.stashes.length ?? 0,
        view: r?.view.kind ?? 'graph',
        flow: !!r?.flow?.enabled,
        lfs: !!r?.lfs?.enabled,
        prCount: r?.prs?.items.length ?? 0,
      };
    }),
  );
  const open = useUi((s) => s.open);
  // Terminaux installés lus une fois en arrière-plan (menus d'onglet, palette).
  useEffect(() => {
    void useRun
      .getState()
      .loadProfiles()
      .catch(() => undefined);
  }, []);
  const pullRebase = useSettings((s) => s.pullRebase);
  // Stratégie du dépôt (`pull.rebase`, `pull.ff=only`), sinon le réglage global.
  const repoPull = useRepoSettings((s) => s.infos[path]?.effective.pull);
  const strategy = repoPull ?? (pullRebase ? 'rebase' : 'merge');
  const openIssues = useRepoIssues(path).open;
  // Nom choisi pour l'onglet (renommage), sinon celui du dépôt.
  const alias = useTabs((s) => s.aliases[path]);
  const aiEnabled = useAiEnabled();
  const info = repo.info;
  if (!info) return null;
  const head = info.head;
  const hasRemote = info.remotes.length > 0;
  const prsSupported = info.remotes.some((r) => r.hosted && r.hosted.provider !== 'generic');
  const issuesSupported = info.remotes.some((r) => supportsIssues(r.hosted?.provider));
  const { stashCount, view } = repo;
  // Agents cloud (Copilot, Claude Code) : avec les fonctions IA et un remote GitHub.
  const agentsSupported = aiEnabled && info.remotes.some((r) => r.hosted?.provider === 'github');
  // Page du dépôt chez son hébergeur : origin d'abord ; les autres au clic droit.
  const hosted = hostedRemotes(info);

  return (
    <div className="toolbar">
      {leading}
      <div className="toolbar-repo">
        <div
          className={`toolbar-repo-name${alias ? ' renamed' : ''}`}
          title={alias ? `${alias}\n${t('app.tabs.realName', { name: info.name })}` : info.name}
        >
          <RepoIcon path={path} size={15} className="toolbar-repo-icon" />
          {alias ?? info.name}
        </div>
        <button
          type="button"
          className="toolbar-branch"
          title={`${head.branch ? `${head.branch} · ` : ''}${t('repo.toolbar.switchBranch')}`}
          onClick={(e) => {
            const refs = useRepos.getState().repos[path]?.refs ?? [];
            const locals = refs.filter((r) => r.kind === 'local');
            openMenuBelow(e.currentTarget, [
              `#${t('repo.toolbar.localBranches')}` as const,
              ...locals.slice(0, 18).map((r) => ({
                label: r.shorthand,
                icon: r.isHead ? (
                  <span className="menu-dot" style={{ background: 'var(--accent)' }} />
                ) : undefined,
                onClick: () => void git.checkoutRef(path, r),
              })),
              locals.length > 18 && {
                label: t('repo.toolbar.allBranches', {
                  shortcut: formatShortcut({ mod: true, key: 'K' }, t),
                }),
                onClick: () => useUi.getState().setPalette(true),
              },
              '-',
              {
                label: t('repo.toolbar.newBranchEllipsis'),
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
          <span className="toolbar-branch-name">
            {head.branch ??
              (head.commit
                ? t('repo.toolbar.detached', { id: head.commit.slice(0, 7) })
                : t('repo.toolbar.noCommit'))}
          </span>
          <ChevronDown size={13} />
        </button>
      </div>

      <div className="toolbar-actions">
        <ToolButton
          icon={<RefreshCw size={17} />}
          label={t('repo.toolbar.fetch')}
          title={t('repo.toolbar.fetchTitle')}
          disabled={!hasRemote}
          onClick={() => void git.fetch(path)}
          // Plusieurs remotes : le menu permet de n'en récupérer qu'un.
          menu={
            info.remotes.length > 1
              ? (el) =>
                  openMenuBelow(el, [
                    { label: t('repo.toolbar.fetchAll'), onClick: () => void git.fetch(path) },
                    '-',
                    ...fetchRemoteItems(path),
                  ])
              : undefined
          }
        />
        <ToolButton
          icon={<ArrowDownToLine size={17} />}
          label={t('repo.toolbar.pull')}
          title={t(PULL_LABELS[strategy])}
          count={head.behind}
          disabled={!hasRemote || !head.upstream}
          onClick={() => void git.pull(path)}
          menu={(el) =>
            openMenuBelow(el, [
              { label: t('repo.toolbar.pullMerge'), onClick: () => void git.pull(path, 'merge') },
              { label: t('repo.toolbar.pullRebase'), onClick: () => void git.pull(path, 'rebase') },
              {
                label: t('repo.toolbar.pullFfOnly'),
                onClick: () => void git.pull(path, 'ff-only'),
              },
              '-',
              { label: t('repo.toolbar.fetchAll'), onClick: () => void git.fetch(path) },
              // Stratégie propre au dépôt : elle se change dans ses paramètres.
              repoPull
                ? {
                    label: t('repo.toolbar.repoPullStrategy'),
                    onClick: () => open({ kind: 'repo-settings', path, section: 'fetch' }),
                  }
                : {
                    label: t(
                      pullRebase ? 'repo.toolbar.defaultRebase' : 'repo.toolbar.defaultMerge',
                    ),
                    onClick: () => useSettings.getState().set({ pullRebase: !pullRebase }),
                  },
            ])
          }
        />
        <ToolButton
          icon={<ArrowUpFromLine size={17} />}
          label={t('repo.toolbar.push')}
          count={head.ahead}
          disabled={!hasRemote || !head.branch}
          onClick={() => void git.push(path)}
          menu={(el) =>
            openMenuBelow(el, [
              { label: t('repo.toolbar.push'), onClick: () => void git.push(path) },
              head.branch && pushToItem(path, head.branch, head.upstream),
              head.branch && createPrItem(path, head.branch, head.upstream),
              '-',
              {
                label: t('repo.toolbar.forcePush'),
                danger: true,
                onClick: () => void git.push(path, true),
              },
              {
                label: t('repo.toolbar.pushTags'),
                icon: <Tag size={15} />,
                onClick: () => void git.pushTags(path),
              },
            ])
          }
        />
        <span className="toolbar-sep" />
        <ToolButton
          icon={<GitBranchPlus size={17} />}
          label={t('repo.toolbar.branch')}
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
          label={t('repo.toolbar.stash')}
          title={t('repo.toolbar.stashTitle')}
          disabled={info.changes === 0}
          onClick={() => open({ kind: 'stash', path })}
        />
        <ToolButton
          icon={<ArchiveRestore size={17} />}
          label={t('repo.toolbar.pop')}
          title={t('repo.toolbar.popTitle')}
          count={stashCount}
          neutralCount
          disabled={stashCount === 0}
          onClick={() => void git.stashApply(path, 0, true)}
        />
        <span className="toolbar-sep" />
        <ToolButton
          icon={<Workflow size={17} />}
          label="Git Flow"
          active={repo.flow}
          onClick={() => open({ kind: 'repo-settings', path, section: 'flow' })}
          menu={
            repo.flow
              ? (el) =>
                  openMenuBelow(el, [
                    `#${t('repo.toolbar.flowStart')}` as const,
                    {
                      label: t('repo.toolbar.flowFeature'),
                      onClick: () =>
                        open({ kind: 'repo-settings', path, section: 'flow', flow: 'feature' }),
                    },
                    {
                      label: t('repo.toolbar.flowRelease'),
                      onClick: () =>
                        open({ kind: 'repo-settings', path, section: 'flow', flow: 'release' }),
                    },
                    {
                      label: t('repo.toolbar.flowHotfix'),
                      onClick: () =>
                        open({ kind: 'repo-settings', path, section: 'flow', flow: 'hotfix' }),
                    },
                    {
                      label: t('repo.toolbar.flowBugfix'),
                      onClick: () =>
                        open({ kind: 'repo-settings', path, section: 'flow', flow: 'bugfix' }),
                    },
                    '-',
                    {
                      label: t('repo.toolbar.flowFinish'),
                      onClick: () =>
                        open({ kind: 'repo-settings', path, section: 'flow', flow: 'finish' }),
                    },
                  ])
              : undefined
          }
        />
        <ToolButton
          icon={<HardDriveDownload size={17} />}
          label="LFS"
          title={t('repo.toolbar.lfsTitle')}
          active={repo.lfs}
          onClick={() => open({ kind: 'repo-settings', path, section: 'lfs' })}
        />
        {prsSupported && (
          <ToolButton
            icon={<GitPullRequest size={17} />}
            label={t('repo.toolbar.pullRequests')}
            active={view === 'prs' || view === 'pr-review'}
            count={repo.prCount}
            neutralCount
            onClick={() =>
              useRepos
                .getState()
                .setView(path, view === 'prs' ? { kind: 'graph' } : { kind: 'prs' })
            }
          />
        )}
        {issuesSupported && (
          <ToolButton
            icon={<CircleDot size={17} />}
            label={t('issues.title')}
            title={t('issues.toolbarTitle')}
            active={view === 'issues'}
            count={openIssues?.supported ? openIssues.total : 0}
            neutralCount
            onClick={() =>
              useRepos
                .getState()
                .setView(path, view === 'issues' ? { kind: 'graph' } : { kind: 'issues' })
            }
          />
        )}
        {agentsSupported && (
          <ToolButton
            icon={<Bot size={17} />}
            label={t('agents.title')}
            title={t('agents.toolbarTitle')}
            active={view === 'agents'}
            onClick={() =>
              useRepos
                .getState()
                .setView(path, view === 'agents' ? { kind: 'graph' } : { kind: 'agents' })
            }
          />
        )}
        <ToolButton
          icon={<ChartColumnBig size={17} />}
          label={t('stats.title')}
          title={t('stats.toolbarTitle')}
          active={view === 'stats'}
          disabled={head.unborn}
          onClick={() =>
            useRepos
              .getState()
              .setView(path, view === 'stats' ? { kind: 'graph' } : { kind: 'stats' })
          }
        />
      </div>

      <div className="toolbar-end">
        {hosted.length > 0 && (
          <button
            type="button"
            className="icon-btn"
            title={`${openOnHostLabel(hosted[0], false, t)}${hosted.length > 1 ? `\n${t('repo.toolbar.openOnHostOthers')}` : ''}`}
            onClick={() => openOnHost(hosted[0])}
            onContextMenu={
              hosted.length > 1 ? (e) => openMenu(e, openOnHostItems(info, t)) : undefined
            }
          >
            <ProviderMark provider={hosted[0].hosted.provider} size={17} title={null} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('repo.toolbar.openFolder')}
          onClick={() => void openInSystem(path)}
        >
          <FolderOpen size={17} />
        </button>
        <div className="icon-split">
          <button
            type="button"
            className="icon-btn"
            title={`${t('repo.toolbar.terminal')} (${formatShortcut({ mod: true, shift: true, key: 'T' }, t)})\n${t('run.terminalHint')}`}
            onClick={() => void openTerminal(path)}
            onContextMenu={(e) => {
              e.preventDefault();
              const point = { clientX: e.clientX, clientY: e.clientY, preventDefault() {} };
              void terminalMenu(path).then((items) => openMenu(point, items));
            }}
          >
            <SquareTerminal size={17} />
          </button>
          <button
            type="button"
            className="icon-btn icon-split-more"
            aria-label={t('run.otherTerminals')}
            title={t('run.otherTerminals')}
            onClick={(e) => {
              const el = e.currentTarget.parentElement!;
              void terminalMenu(path).then((items) => openMenuBelow(el, items));
            }}
          >
            <ChevronDown size={12} />
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          title={t('run.commands')}
          onClick={(e) => {
            const el = e.currentTarget;
            void commandsMenu(path).then((items) => openMenuBelow(el, items));
          }}
        >
          <Play size={17} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('identity.repoSettings')}
          onClick={() => open({ kind: 'repo-settings', path })}
        >
          <SlidersHorizontal size={17} />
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
  const t = useT();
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
              <span className="badge-num">{count > 99 ? '99+' : count}</span>
            </span>
          )}
        </span>
        <span className="tool-label">{label}</span>
      </button>
      {menu && (
        <button
          type="button"
          className="tool-menu"
          aria-label={t('repo.toolbar.options', { label })}
          disabled={disabled}
          onClick={(e) => menu(e.currentTarget.parentElement!)}
        >
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  );
}
