import { Check, EyeOff } from 'lucide-react';
import type { Translate } from '../../i18n';
import {
  SIDEBAR_SECTION_LABELS,
  SIDEBAR_SECTIONS,
  withSection,
  type SidebarSection,
} from '../../lib/sidebarSections';
import { useSettings } from '../../store/settings';
import type { MenuItem } from '../Menu';

/** Montre ou masque une section de la barre latérale (réglage mémorisé). */
export function showSection(section: SidebarSection, shown: boolean) {
  const { sidebarHidden, set } = useSettings.getState();
  set({ sidebarHidden: withSection(sidebarHidden, section, shown) });
}

/**
 * Clic droit sur le titre d'une section : la masquer, ou choisir les sections affichées
 * (pour en remontrer une sans passer par les réglages).
 */
export function sectionMenu(section: SidebarSection, t: Translate): MenuItem[] {
  const hidden = useSettings.getState().sidebarHidden;
  return [
    {
      label: t('repo.sidebar.hideSection', { name: t(SIDEBAR_SECTION_LABELS[section]) }),
      icon: <EyeOff size={15} />,
      onClick: () => showSection(section, false),
    },
    '-',
    `#${t('repo.sidebar.shownSections')}`,
    ...SIDEBAR_SECTIONS.map((s) => ({
      label: t(SIDEBAR_SECTION_LABELS[s]),
      icon: hidden.includes(s) ? undefined : <Check size={15} />,
      onClick: () => showSection(s, hidden.includes(s)),
    })),
  ];
}
