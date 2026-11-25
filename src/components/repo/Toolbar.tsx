import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Archive,
  ArchiveRestore,
  Bot,
  ChartColumnBig,
  ChevronDown,
  CircleDot,
  Eraser,
  FolderOpen,
  MoreHorizontal,
  Play,
  SlidersHorizontal,
  SquareTerminal,
  GitBranchPlus,
  GitPullRequest,
  HardDriveDownload,
  RefreshCw,
  ShieldAlert,
  Tag,
  Workflow,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useFitLevel } from '../../hooks/useFitLevel';
import { useShallow } from 'zustand/react/shallow';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { useAiEnabled } from '../../store/assist';
import { useRepoIssues } from '../../store/issues';
import { useOperations, type OperationKind } from '../../store/operations';
import { useRepos } from '../../store/repos';
import { useRun } from '../../store/run';
import { useRepoSettings } from '../../store/repoSettings';
import { useSettings } from '../../store/settings';
import { useTabs } from '../../store/tabs';
import { useUi } from '../../store/ui';
import { openMenu, openMenuBelow, type MenuItem } from '../Menu';
import { openInSystem, openTerminal } from '../../lib/open';
import { supportsIssues } from '../../lib/issues';
import { formatShortcut } from '../../lib/shortcuts';
import type { FlowConfig, LfsInfo, PullStrategy } from '../../lib/types';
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
        flow: r?.flow?.enabled ? r.flow : null,
        lfs: r?.lfs?.enabled ? r.lfs : null,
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
  // Opération en cours sur ce dépôt : son bouton tourne, les autres écritures attendent
  // (une seule à la fois, voir store/operations.ts ; le fetch automatique ne bloque rien).
  const running = useOperations((s) => s.running[path]);
  const busy = !!running && !running.background;
  const busyTitle = running
    ? t('operations.running', { operation: t(`operations.kinds.${running.kind}`) })
    : undefined;
  const spin = (kind: OperationKind) => running?.kind === kind;
  // Place qui manque (fenêtre étroite, onglets sur le côté, beaucoup de commandes) : les
  // libellés disparaissent d'abord (niveau 1), puis les commandes les moins courantes
  // passent une à une dans le menu « ⋯ » (niveaux suivants). Jamais de chevauchement avec
  // les boutons de droite.
  const [actionsRef, fit] = useFitLevel<HTMLDivElement>(2 + COLLAPSIBLE_MAX);
  const info = repo.info;
  if (!info) return null;
  const head = info.head;
  const hasRemote = info.remotes.length > 0;
  const prsSupported = info.remotes.some((r) => r.hosted && r.hosted.provider !== 'generic');
  const issuesSupported = info.remotes.some((r) => supportsIssues(r.hosted?.provider));
  const { stashCount, view } = repo;
  const githubHosted = info.remotes.some((r) => r.hosted?.provider === 'github');
  // Agents cloud (Copilot, Claude Code) : avec les fonctions IA et un remote GitHub.
  const agentsSupported = aiEnabled && info.remotes.some((r) => r.hosted?.provider === 'github');
  // Page du dépôt chez son hébergeur : origin d'abord ; les autres au clic droit.
  const hosted = hostedRemotes(info);
  const toggleView = (kind: 'prs' | 'issues' | 'security' | 'agents' | 'stats') =>
    useRepos.getState().setView(path, view === kind ? { kind: 'graph' } : { kind });

  // Commandes qui passent dans le menu « ⋯ » quand la place manque, les dernières d'abord.
  const candidates: (ToolSpec | false)[] = [
    {
      id: 'stash',
      icon: <Archive size={17} />,
      label: t('repo.toolbar.stash'),
      // Grisé : dire pourquoi (rien à remiser, ou une opération en cours).
      title: busy
        ? busyTitle
        : info.changes === 0
          ? t('repo.toolbar.stashNothing')
          : t('repo.toolbar.stashTitle'),
      disabled: info.changes === 0 || busy,
      busy: spin('stash'),
      onClick: () => open({ kind: 'stash', path }),
      sepBefore: true,
    },
    {
      id: 'pop',
      icon: <ArchiveRestore size={17} />,
      label: t('repo.toolbar.pop'),
      title: busy ? busyTitle : t('repo.toolbar.popTitle'),
      count: stashCount,
      neutralCount: true,
      disabled: stashCount === 0 || busy,
      onClick: () => void git.stashApply(path, 0, true),
    },
    prsSupported && {
      id: 'prs',
      icon: <GitPullRequest size={17} />,
      label: t('repo.toolbar.pullRequests'),
      active: view === 'prs' || view === 'pr-review',
      count: repo.prCount,
      neutralCount: true,
      onClick: () => toggleView('prs'),
      sepBefore: true,
    },
    issuesSupported && {
      id: 'issues',
      icon: <CircleDot size={17} />,
      label: t('issues.title'),
      title: t('issues.toolbarTitle'),
      active: view === 'issues',
      count: openIssues?.supported ? openIssues.total : 0,
      neutralCount: true,
      onClick: () => toggleView('issues'),
    },
    // Sécurité : alertes GitHub Advanced Security (et fichiers SARIF, aussi par la palette).
    githubHosted && {
      id: 'security',
      icon: <ShieldAlert size={17} />,
      label: t('security.title'),
      title: t('security.toolbarTitle'),
      active: view === 'security',
      onClick: () => toggleView('security'),
    },
    agentsSupported && {
      id: 'agents',
      icon: <Bot size={17} />,
      label: t('agents.title'),
      title: t('agents.toolbarTitle'),
      active: view === 'agents',
      onClick: () => toggleView('agents'),
    },
    {
      id: 'stats',
      icon: <ChartColumnBig size={17} />,
      label: t('stats.title'),
      title: t('stats.toolbarTitle'),
      active: view === 'stats',
      disabled: head.unborn,
      onClick: () => toggleView('stats'),
    },
  ];
  const collapsible = candidates.filter((spec): spec is ToolSpec => !!spec);
  const folded = Math.min(Math.max(0, fit - 1), collapsible.length);
  const inline = collapsible.slice(0, collapsible.length - folded);
  const moved = collapsible.slice(collapsible.length - folded);
  // Dernier niveau : les icônes secondaires de droite (hébergeur, dossier, terminal,
  // commandes) rejoignent aussi le menu « ⋯ » ; restent les paramètres et les panneaux.
  const endFolded = fit - 1 > collapsible.length;
  const endItems = (el: HTMLElement): MenuItem[] =>
    endFolded
      ? [
          '-',
          hosted.length > 0 && {
            label: openOnHostLabel(hosted[0], false, t),
            icon: <ProviderMark provider={hosted[0].hosted.provider} size={15} title={null} />,
            onClick: () => openOnHost(hosted[0]),
          },
          {
            label: t('repo.toolbar.openFolder'),
            icon: <FolderOpen size={15} />,
            onClick: () => void openInSystem(path),
          },
          {
            label: t('repo.toolbar.terminal'),
            icon: <SquareTerminal size={15} />,
            shortcut: formatShortcut({ mod: true, shift: true, key: 'T' }, t),
            onClick: () => void openTerminal(path),
          },
          {
            label: t('run.otherTerminals'),
            icon: <SquareTerminal size={15} />,
            onClick: () => void terminalMenu(path).then((items) => openMenuBelow(el, items)),
          },
          {
            label: t('run.commands'),
            icon: <Play size={15} />,
            onClick: () => void commandsMenu(path).then((items) => openMenuBelow(el, items)),
          },
        ]
      : [];

  // Branche : nouvelle branche, et Git Flow (démarrer, terminer) quand il est initialisé.
  const flowItems: MenuItem[] = repo.flow
    ? [
        `#Git Flow · ${t('repo.toolbar.flowStart')}` as const,
        ...(['feature', 'release', 'hotfix', 'bugfix'] as const).map((flow) => ({
          label: t(FLOW_LABELS[flow]),
          onClick: () => open({ kind: 'repo-settings', path, section: 'flow', flow }),
        })),
        {
          label: t('repo.toolbar.flowFinish'),
          onClick: () => open({ kind: 'repo-settings', path, section: 'flow', flow: 'finish' }),
        },
        '-',
        {
          label: t('repo.toolbar.flowSettings'),
          icon: <Workflow size={15} />,
          onClick: () => open({ kind: 'repo-settings', path, section: 'flow' }),
        },
      ]
    : [
        '-',
        {
          label: t('repo.toolbar.flowSetup'),
          icon: <Workflow size={15} />,
          onClick: () => open({ kind: 'repo-settings', path, section: 'flow' }),
        },
      ];
  const newBranch = () =>
    open({ kind: 'branch', path, from: head.commit ?? 'HEAD', fromLabel: head.branch ?? 'HEAD' });

  return (
    <div className={`toolbar${fit > 0 ? ' compact' : ''}`}>
      {leading}
      <div className="toolbar-repo">
        <div
          className={`toolbar-repo-name${alias ? ' renamed' : ''}`}
          title={alias ? `${alias}\n${t('app.tabs.realName', { name: info.name })}` : info.name}
        >
          <RepoIcon path={path} size={15} className="toolbar-repo-icon" />
          {alias ?? info.name}
        </div>
        <div className="toolbar-repo-line">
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
          <RepoStatus path={path} flow={repo.flow} lfs={repo.lfs} flowItems={flowItems} />
        </div>
      </div>

      <div className="toolbar-actions" ref={actionsRef}>
        <ToolButton
          icon={<RefreshCw size={17} />}
          label={t('repo.toolbar.fetch')}
          title={busy ? busyTitle : t('repo.toolbar.fetchTitle')}
          disabled={!hasRemote || busy}
          busy={spin('fetch')}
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
          title={busy ? busyTitle : t(PULL_LABELS[strategy])}
          count={head.behind}
          disabled={!hasRemote || !head.upstream || busy}
          busy={spin('pull')}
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
          title={busy ? busyTitle : undefined}
          count={head.ahead}
          disabled={!hasRemote || !head.branch || busy}
          busy={spin('push')}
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
          onClick={newBranch}
          menu={(el) =>
            openMenuBelow(el, [
              {
                label: t('repo.toolbar.newBranchEllipsis'),
                icon: <GitBranchPlus size={15} />,
                onClick: newBranch,
              },
              {
                label: t('dialogs.prune.menu'),
                icon: <Eraser size={15} />,
                onClick: () => open({ kind: 'prune-branches', path }),
              },
              ...flowItems,
            ])
          }
        />
        {inline.map((spec) => (
          <ToolGroup key={spec.id} spec={spec} />
        ))}
        {(moved.length > 0 || endFolded) && (
          <ToolButton
            icon={<MoreHorizontal size={17} />}
            label={t('repo.toolbar.more')}
            title={moved.map((m) => m.label).join(', ') || t('repo.toolbar.more')}
            onClick={() => undefined}
            menuOnly={(el) =>
              openMenuBelow(el, [
                ...moved.map((m) => ({
                  label: m.label,
                  icon: m.icon,
                  disabled: m.disabled,
                  shortcut: m.count ? String(m.count) : undefined,
                  onClick: m.onClick,
                })),
                ...endItems(el),
              ])
            }
          />
        )}
      </div>

      <div className="toolbar-end">
        {!endFolded && (
          <>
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
          </>
        )}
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

/** Commande de la barre qui peut passer dans le menu « ⋯ ». */
interface ToolSpec {
  id: string;
  icon: ReactNode;
  label: string;
  title?: string;
  count?: number;
  neutralCount?: boolean;
  disabled?: boolean;
  active?: boolean;
  busy?: boolean;
  onClick: () => void;
  /** Séparateur avant elle (début d'un groupe), quand elle est dans la barre. */
  sepBefore?: boolean;
}

/**
 * Au plus autant de commandes repliables (Stash, Pop, PR, issues, sécurité, agents,
 * statistiques).
 */
const COLLAPSIBLE_MAX = 7;

const FLOW_LABELS = {
  feature: 'repo.toolbar.flowFeature',
  release: 'repo.toolbar.flowRelease',
  hotfix: 'repo.toolbar.flowHotfix',
  bugfix: 'repo.toolbar.flowBugfix',
} as const;

function ToolGroup({ spec }: { spec: ToolSpec }) {
  const { id: _id, sepBefore, ...props } = spec;
  return (
    <>
      {sepBefore && <span className="toolbar-sep" />}
      <ToolButton {...props} />
    </>
  );
}

/**
 * États du dépôt à côté de la branche : Git Flow et LFS, quand ils sont actifs. Un clic
 * ouvre le menu Git Flow (démarrer, terminer…) ou les paramètres LFS ; le détail est dans
 * l'infobulle.
 */
function RepoStatus({
  path,
  flow,
  lfs,
  flowItems,
}: {
  path: string;
  flow: FlowConfig | null;
  lfs: LfsInfo | null;
  flowItems: MenuItem[];
}) {
  const t = useT();
  if (!flow && !lfs) return null;
  const open = useUi.getState().open;
  return (
    <span className="toolbar-status">
      {flow && (
        <button
          type="button"
          className="toolbar-status-chip"
          title={t('repo.toolbar.flowStatus', { develop: flow.develop, master: flow.master })}
          onClick={(e) => openMenuBelow(e.currentTarget, flowItems)}
        >
          <Workflow size={11} />
          <span>Flow</span>
        </button>
      )}
      {lfs && (
        <button
          type="button"
          className="toolbar-status-chip"
          title={t('repo.toolbar.lfsStatus', {
            count: lfs.patterns.length,
            patterns: lfs.patterns.slice(0, 6).join(', '),
          })}
          onClick={() => open({ kind: 'repo-settings', path, section: 'lfs' })}
        >
          <HardDriveDownload size={11} />
          <span>LFS</span>
        </button>
      )}
    </span>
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
  busy,
  onClick,
  menu,
  menuOnly,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  count?: number;
  /** Compteur informatif (pas une action en attente). */
  neutralCount?: boolean;
  disabled?: boolean;
  active?: boolean;
  /** Opération de ce bouton en cours : icône animée. */
  busy?: boolean;
  onClick: () => void;
  menu?: (el: HTMLElement) => void;
  /** Le bouton lui-même ouvre ce menu (pas de flèche à part). */
  menuOnly?: (el: HTMLElement) => void;
}) {
  const t = useT();
  return (
    <div
      className={`tool${active ? ' active' : ''}${menu ? ' has-menu' : ''}${busy ? ' busy' : ''}`}
    >
      <button
        type="button"
        className="tool-main"
        title={title ?? label}
        disabled={disabled}
        aria-haspopup={menuOnly ? 'menu' : undefined}
        aria-busy={busy || undefined}
        onClick={(e) => (menuOnly ? menuOnly(e.currentTarget) : onClick())}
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
