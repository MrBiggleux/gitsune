import { GitCompareArrows } from 'lucide-react';
import { t } from '../../i18n';
import type { CompareMode } from '../../lib/types';
import { useRepos } from '../../store/repos';
import type { MenuItem } from '../Menu';

/** Ouvre la comparaison de `from` et `to` (vide : à choisir dans la vue). */
export function openCompare(path: string, from: string, to: string, mode: CompareMode = 'direct') {
  useRepos.getState().setView(path, { kind: 'compare', from, to, mode });
}

/**
 * « Comparer avec main » (la branche courante, ce qu'on a extrait part de là) et « Comparer à
 * partir d'ici… » : entrées des menus d'une branche, d'un tag, d'un commit ou d'un stash.
 * `rev` : ce qu'on compare ; `label` : son nom dans le menu (sinon `rev`).
 */
export function compareItems(path: string, rev: string): MenuItem[] {
  const head = useRepos.getState().repos[path]?.info?.head;
  const current = head?.branch ?? 'HEAD';
  return [
    rev !== current && {
      label: t('compare.withHead', { name: current }),
      icon: <GitCompareArrows size={15} />,
      onClick: () => openCompare(path, current, rev),
    },
    {
      label: t('compare.fromHere'),
      onClick: () => openCompare(path, rev, ''),
    },
  ];
}
