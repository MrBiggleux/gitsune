import {
  Check,
  Copy,
  ExternalLink,
  GitBranchPlus,
  GitMerge,
  Link2,
  ListFilter,
  Pencil,
  RefreshCw,
  Sparkles,
  Star,
  StarOff,
  Tag,
  Trash2,
  Unlink,
  Upload,
  FolderTree,
  Workflow,
} from 'lucide-react';
import { t } from '../../i18n';
import { git } from '../../lib/actions';
import { setPrimaryRemote } from '../../lib/primaryRemote';
import { backend } from '../../lib/backend';
import { flowKindOf } from '../../lib/flow';
import { branchWebUrl } from '../../lib/links';
import { openLink } from '../../lib/openLink';
import type { RefInfo } from '../../lib/types';
import { ALL_BRANCHES, branchScope, scopeOf } from '../../store/graphScope';
import { isMergedState, mainBranchOf, useMergeStates } from '../../store/mergeStates';
import { useSettings } from '../../store/settings';
import { withAi } from '../../store/assist';
import { useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { ProviderMark } from '../dialogs/common';
import type { MenuItem } from '../Menu';
import { hostLabel } from './openOnHost';
import { compareItems } from './compareMenu';
import { explorerItem } from './explorerMenu';
import { createPrFromRemoteItem, createPrItem, pushToItem } from './remoteMenus';

/** Menu contextuel d'une branche ou d'un tag (aussi utilisé par le graphe). */
export function refMenu(path: string, ref: RefInfo): MenuItem[] {
  const repo = useRepos.getState().repos[path];
  const head = repo?.info?.head;
  const current = head?.branch ?? 'HEAD';
  const open = useUi.getState().open;
  const copy = () => void navigator.clipboard.writeText(ref.shorthand);

  if (ref.kind === 'tag') {
    return [
      `#${t('repo.refMenu.tag', { name: ref.shorthand })}`,
      { label: t('repo.refMenu.checkoutDetached'), onClick: () => void git.checkoutRef(path, ref) },
      {
        label: t('repo.refMenu.mergeInto', { branch: current }),
        icon: <GitMerge size={15} />,
        onClick: () => void git.merge(path, ref.shorthand),
      },
      {
        label: t('repo.refMenu.newBranchHere'),
        icon: <GitBranchPlus size={15} />,
        onClick: () => open({ kind: 'branch', path, from: ref.target, fromLabel: ref.shorthand }),
      },
      {
        label: t('repo.refMenu.pushTags'),
        icon: <Upload size={15} />,
        onClick: () => void git.pushTags(path),
      },
      ...compareItems(path, ref.shorthand),
      explorerItem(path, ref.shorthand),
      { label: t('repo.refMenu.copyName'), icon: <Copy size={15} />, onClick: copy },
      '-',
      {
        label: t('repo.refMenu.deleteTag'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => git.deleteTag(path, ref.shorthand),
      },
    ];
  }

  const isCurrent = ref.kind === 'local' && ref.isHead;
  const hasRemote = (repo?.info?.remotes.length ?? 0) > 0;
  return [
    `#${ref.shorthand}`,
    !isCurrent && {
      label: t(ref.kind === 'remote' ? 'repo.refMenu.checkoutTracking' : 'repo.refMenu.checkout'),
      icon: <Check size={15} />,
      onClick: () => void git.checkoutRef(path, ref),
    },
    !isCurrent && {
      label: t('repo.refMenu.mergeInto', { branch: current }),
      icon: <GitMerge size={15} />,
      onClick: () => void git.merge(path, ref.shorthand),
    },
    !isCurrent && {
      label: t('repo.refMenu.mergeIntoNoFf', { branch: current }),
      onClick: () => void git.merge(path, ref.shorthand, true),
    },
    !isCurrent && {
      label: t('repo.refMenu.rebaseOnto', { branch: current, onto: ref.shorthand }),
      onClick: () => void git.rebase(path, ref.shorthand),
    },
    flowFinishEntry(path, ref),
    flowMenuEntry(path, ref),
    '-',
    ...compareItems(path, ref.shorthand),
    explorerItem(path, ref.shorthand),
    '-',
    {
      label: t('repo.refMenu.newBranchHere'),
      icon: <GitBranchPlus size={15} />,
      onClick: () => open({ kind: 'branch', path, from: ref.target, fromLabel: ref.shorthand }),
    },
    !isCurrent && {
      label: t('worktrees.fromBranch'),
      icon: <FolderTree size={15} />,
      onClick: () => open({ kind: 'worktree', path, branch: ref.shorthand }),
    },
    {
      label: t('repo.refMenu.newTagHere'),
      icon: <Tag size={15} />,
      onClick: () => open({ kind: 'tag', path, target: ref.target }),
    },
    ref.kind === 'local' && {
      label: t('repo.refMenu.tracking'),
      icon: <Link2 size={15} />,
      onClick: () =>
        open({ kind: 'tracking', path, branch: ref.shorthand, upstream: ref.upstream }),
    },
    ref.kind === 'local' &&
      ref.upstreamGone &&
      ref.upstream && {
        label: t('repo.refMenu.untrackGone', { upstream: ref.upstream }),
        icon: <Unlink size={15} />,
        onClick: () =>
          void attempt(t('dialogs.tracking.failed'), async () => {
            await backend.setUpstream(path, ref.shorthand, null);
            notify.success(t('dialogs.tracking.undone', { branch: ref.shorthand }), undefined, {
              path,
            });
            await useRepos.getState().refresh(path);
          }),
      },
    deleteMergedEntry(path, ref, isCurrent),
    ref.kind === 'local' && {
      label: t('repo.refMenu.rename'),
      icon: <Pencil size={15} />,
      onClick: () => open({ kind: 'rename-branch', path, branch: ref.shorthand }),
    },
    // Push de n'importe quelle branche locale, pas seulement de la courante : vers sa
    // branche suivie, sinon publiée sur le remote principal (et suivie ensuite).
    ref.kind === 'local' &&
      hasRemote && {
        label:
          ref.upstream && !ref.upstreamGone
            ? ref.ahead > 0
              ? t('repo.refMenu.pushAhead', { count: ref.ahead })
              : t('repo.refMenu.push')
            : t('repo.refMenu.publish'),
        icon: <Upload size={15} />,
        onClick: () => void git.push(path, false, isCurrent ? {} : { branch: ref.shorthand }),
      },
    ref.kind === 'local' && pushToItem(path, ref.shorthand, ref.upstreamGone ? null : ref.upstream),
    ref.kind === 'local'
      ? createPrItem(path, ref.shorthand, ref.upstreamGone ? null : ref.upstream)
      : createPrFromRemoteItem(path, ref.shorthand),
    { label: t('repo.refMenu.copyName'), icon: <Copy size={15} />, onClick: copy },
    openBranchEntry(path, ref),
    useSettings.getState().aiEnabled && {
      label: t('assist.branch.action'),
      icon: <Sparkles size={15} />,
      onClick: () =>
        void withAi(() => {
          // Base : la branche principale (aucune pour la branche principale elle-même).
          const isMain = mainBranchOf(path)?.name === ref.shorthand;
          const base = isMain ? null : (mainBranchOf(path, ref.shorthand)?.name ?? null);
          open({ kind: 'ai-branch', path, branch: ref.shorthand, base });
        }),
    },
    '-',
    scopedTo(path, ref)
      ? {
          label: t('repo.graph.scopeReset'),
          icon: <ListFilter size={15} />,
          onClick: () => void useRepos.getState().setGraphScope(path, ALL_BRANCHES),
        }
      : {
          label: t('repo.graph.scopeOnly'),
          icon: <ListFilter size={15} />,
          onClick: () => void useRepos.getState().setGraphScope(path, branchScope(ref)),
        },
    !isCurrent && '-',
    !isCurrent && {
      label: t('repo.refMenu.delete'),
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () => git.deleteBranch(path, ref),
    },
  ];
}

/**
 * Sous-menu « Git Flow » d'une branche locale quand Git Flow est activé : démarrer une
 * feature, un bugfix, une release ou un hotfix (depuis la branche de base de Git Flow,
 * comme `git flow <type> start`), et ses paramètres. Celles qui partent de cette branche
 * (develop pour feature, bugfix et release ; master pour hotfix) viennent en premier.
 */
function flowMenuEntry(path: string, ref: RefInfo): MenuItem {
  if (ref.kind !== 'local') return null;
  const config = useRepos.getState().repos[path]?.flow;
  if (!config?.enabled) return null;
  const open = useUi.getState().open;
  const kinds = (['feature', 'bugfix', 'release', 'hotfix'] as const).map((flow) => ({
    flow,
    fromHere: ref.shorthand === (flow === 'hotfix' ? config.master : config.develop),
  }));
  const ordered = [...kinds.filter((k) => k.fromHere), ...kinds.filter((k) => !k.fromHere)];
  return {
    label: t('repo.refMenu.flow'),
    icon: <Workflow size={15} />,
    children: [
      ...ordered.map(({ flow }) => ({
        label: t(FLOW_START[flow]),
        onClick: () => open({ kind: 'repo-settings', path, section: 'flow', flow }),
      })),
      '-',
      {
        label: t('repo.refMenu.flowSettings'),
        onClick: () => open({ kind: 'repo-settings', path, section: 'flow' }),
      },
    ],
  };
}

const FLOW_START = {
  feature: 'repo.refMenu.flowFeature',
  bugfix: 'repo.refMenu.flowBugfix',
  release: 'repo.refMenu.flowRelease',
  hotfix: 'repo.refMenu.flowHotfix',
} as const;

/**
 * « Terminer la feature / la release… » : branche locale Git Flow (feature, bugfix,
 * release, hotfix) d'un dépôt où Git Flow est activé ; ouvre une fenêtre simplifiée.
 */
function flowFinishEntry(path: string, ref: RefInfo): MenuItem {
  if (ref.kind !== 'local') return null;
  const config = useRepos.getState().repos[path]?.flow;
  if (!config?.enabled) return null;
  const kind = flowKindOf(config, ref.shorthand);
  if (!kind || kind === 'support') return null;
  return {
    label: `${t(`dialogs.flow.finishKind.${kind}`)}…`,
    icon: <GitMerge size={15} />,
    onClick: () => useUi.getState().open({ kind: 'flow-finish', path, branch: ref.shorthand }),
  };
}

/**
 * « Ouvrir sur GitHub » : la page de la branche chez l'hébergeur de son remote (branche
 * distante, ou branche suivie d'une branche locale ; rien si elle n'est pas publiée).
 */
function openBranchEntry(path: string, ref: RefInfo): MenuItem {
  const remoteRef = ref.kind === 'remote' ? ref.shorthand : ref.upstreamGone ? null : ref.upstream;
  if (!remoteRef) return null;
  // Remote au nom le plus long qui préfixe la référence (un nom de remote peut contenir « / »).
  const remote = (useRepos.getState().repos[path]?.info?.remotes ?? [])
    .filter((r) => remoteRef.startsWith(`${r.name}/`))
    .sort((a, b) => b.name.length - a.name.length)[0];
  const branch = remote && remoteRef.slice(remote.name.length + 1);
  const url = remote?.hosted && branch ? branchWebUrl(remote.hosted, branch) : null;
  if (!remote?.hosted || !url) return null;
  return {
    label: t('repo.toolbar.openOnHost', { host: hostLabel(remote.hosted) }),
    icon: <ProviderMark provider={remote.hosted.provider} size={15} title={null} />,
    onClick: () => void openLink(url),
  };
}

/**
 * « Supprimer (fusionnée dans develop) » : branche locale dont la branche suivie a disparu
 * et dont la fusion est connue (moteur : classique, squash, rebase ; ou PR fusionnée).
 */
function deleteMergedEntry(path: string, ref: RefInfo, isCurrent: boolean): MenuItem {
  if (ref.kind !== 'local' || isCurrent || !ref.upstreamGone) return null;
  const { states, mergedPrs } = useMergeStates.getState();
  const cached = states[path]?.[ref.shorthand];
  if (!isMergedState(cached?.state, mergedPrs[path]?.[ref.shorthand])) return null;
  const into = cached?.into ?? mainBranchOf(path, ref.shorthand)?.name;
  if (!into) return null;
  return {
    label: t('repo.refMenu.deleteMerged', { into }),
    icon: <Trash2 size={15} />,
    onClick: () => void git.offerDeleteMerged(path, ref.shorthand, into),
  };
}

/** Le graphe n'affiche-t-il que cette branche (choisie, ou courante en portée « HEAD ») ? */
function scopedTo(path: string, ref: RefInfo) {
  const scope = scopeOf(path);
  return (
    (scope.kind === 'branch' && scope.ref === ref.name) ||
    (scope.kind === 'current' && ref.kind === 'local' && ref.isHead)
  );
}

/**
 * Menu contextuel d'un remote : récupérer, copier l'URL, ouvrir sur l'hébergeur, en faire le
 * remote principal, supprimer.
 */
export function remoteMenu(path: string, name: string): MenuItem[] {
  const remote = useRepos.getState().repos[path]?.info?.remotes.find((r) => r.name === name);
  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };
  return [
    `#${name}`,
    {
      label: t('repo.menus.fetchRemote', { name }),
      icon: <RefreshCw size={15} />,
      onClick: () => void git.fetchRemote(path, name),
    },
    remote?.hosted && {
      label: t('dialogs.menus.openWeb'),
      icon: <ExternalLink size={15} />,
      onClick: () => void openLink(remote.hosted!.webUrl),
    },
    remote && {
      label: t('repo.menus.copyUrl'),
      icon: <Copy size={15} />,
      onClick: () => copyText(remote.url),
    },
    '-',
    // Remote principal : celui des pull requests, issues et liens (hébergé seulement).
    remote?.hosted &&
      (remote.primary
        ? {
            label: t('repo.primaryRemote.clear'),
            icon: <StarOff size={15} />,
            onClick: () => void setPrimaryRemote(path, null),
          }
        : {
            label: t('repo.primaryRemote.make'),
            icon: <Star size={15} />,
            onClick: () => void setPrimaryRemote(path, name),
          }),
    {
      label: t('repo.menus.editRemote'),
      icon: <Pencil size={15} />,
      onClick: () => useUi.getState().open({ kind: 'remote', path, name }),
    },
    {
      label: t('repo.menus.removeRemote'),
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () =>
        confirm({
          title: t('repo.menus.removeRemoteTitle', { name }),
          message: t('repo.menus.removeRemoteMessage'),
          confirm: t('common.delete'),
          danger: true,
          onConfirm: async () => {
            await attempt(t('repo.menus.removeRemote'), () => backend.removeRemote(path, name));
            await useRepos.getState().refresh(path);
          },
        }),
    },
  ];
}
