import { Check, Copy, GitBranchPlus, GitMerge, Pencil, Tag, Trash2, Upload } from 'lucide-react';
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
      `#Tag ${ref.shorthand}`,
      { label: 'Extraire (HEAD détachée)', onClick: () => void git.checkoutRef(path, ref) },
      {
        label: `Fusionner dans ${current}`,
        icon: <GitMerge size={15} />,
        onClick: () => void git.merge(path, ref.shorthand),
      },
      {
        label: 'Nouvelle branche ici…',
        icon: <GitBranchPlus size={15} />,
        onClick: () => open({ kind: 'branch', path, from: ref.target, fromLabel: ref.shorthand }),
      },
      {
        label: 'Pousser les tags',
        icon: <Upload size={15} />,
        onClick: () => void git.pushTags(path),
      },
      { label: 'Copier le nom', icon: <Copy size={15} />, onClick: copy },
      '-',
      {
        label: 'Supprimer le tag',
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
      label: ref.kind === 'remote' ? 'Extraire (branche de suivi)' : 'Extraire',
      icon: <Check size={15} />,
      onClick: () => void git.checkoutRef(path, ref),
    },
    !isCurrent && {
      label: `Fusionner dans ${current}`,
      icon: <GitMerge size={15} />,
      onClick: () => void git.merge(path, ref.shorthand),
    },
    !isCurrent && {
      label: `Fusionner dans ${current} (--no-ff)`,
      onClick: () => void git.merge(path, ref.shorthand, true),
    },
    !isCurrent && {
      label: `Rebaser ${current} sur ${ref.shorthand}`,
      onClick: () => void git.rebase(path, ref.shorthand),
    },
    '-',
    {
      label: 'Nouvelle branche ici…',
      icon: <GitBranchPlus size={15} />,
      onClick: () => open({ kind: 'branch', path, from: ref.target, fromLabel: ref.shorthand }),
    },
    {
      label: 'Nouveau tag ici…',
      icon: <Tag size={15} />,
      onClick: () => open({ kind: 'tag', path, target: ref.target }),
    },
    ref.kind === 'local' && {
      label: 'Renommer…',
      icon: <Pencil size={15} />,
      onClick: () => open({ kind: 'rename-branch', path, branch: ref.shorthand }),
    },
    isCurrent &&
      head?.upstream && {
        label: 'Pousser',
        icon: <Upload size={15} />,
        onClick: () => void git.push(path),
      },
    { label: 'Copier le nom', icon: <Copy size={15} />, onClick: copy },
    !isCurrent && '-',
    !isCurrent && {
      label: 'Supprimer…',
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () => git.deleteBranch(path, ref),
    },
  ];
}
