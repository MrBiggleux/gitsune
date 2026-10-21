import { Check, Copy, GitBranchPlus, GitMerge, Pencil, Tag, Trash2, Upload } from 'lucide-react';
import { t } from '../../i18n';
import { git } from '../../lib/actions';
import type { RefInfo } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { useUi } from '../../store/ui';
import type { MenuItem } from '../Menu';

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
    '-',
    {
      label: t('repo.refMenu.newBranchHere'),
      icon: <GitBranchPlus size={15} />,
      onClick: () => open({ kind: 'branch', path, from: ref.target, fromLabel: ref.shorthand }),
    },
    {
      label: t('repo.refMenu.newTagHere'),
      icon: <Tag size={15} />,
      onClick: () => open({ kind: 'tag', path, target: ref.target }),
    },
    ref.kind === 'local' && {
      label: t('repo.refMenu.rename'),
      icon: <Pencil size={15} />,
      onClick: () => open({ kind: 'rename-branch', path, branch: ref.shorthand }),
    },
    isCurrent &&
      head?.upstream && {
        label: t('repo.refMenu.push'),
        icon: <Upload size={15} />,
        onClick: () => void git.push(path),
      },
    { label: t('repo.refMenu.copyName'), icon: <Copy size={15} />, onClick: copy },
    !isCurrent && '-',
    !isCurrent && {
      label: t('repo.refMenu.delete'),
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () => git.deleteBranch(path, ref),
    },
  ];
}
