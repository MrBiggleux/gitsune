/**
 * Sections de la barre latérale qu'on peut masquer (Réglages › Apparence, ou clic droit
 * sur le titre d'une section). Une section masquée n'est pas dessinée du tout : ni ses
 * lignes, ni, pour les sous-modules, leur lecture.
 */
import type { MessageKey } from '../i18n';

export type SidebarSection =
  'local' | 'remote' | 'worktrees' | 'prs' | 'issues' | 'submodules' | 'tags' | 'stashes';

/** Sections, dans l'ordre de la barre latérale. */
export const SIDEBAR_SECTIONS: SidebarSection[] = [
  'local',
  'remote',
  'worktrees',
  'prs',
  'issues',
  'submodules',
  'tags',
  'stashes',
];

/** Titre de chaque section (les mêmes clés que la barre latérale). */
export const SIDEBAR_SECTION_LABELS: Record<SidebarSection, MessageKey> = {
  local: 'repo.sidebar.localBranches',
  remote: 'repo.sidebar.remotes',
  worktrees: 'worktrees.title',
  prs: 'repo.sidebar.pullRequests',
  issues: 'issues.sidebar',
  submodules: 'submodules.title',
  tags: 'repo.sidebar.tags',
  stashes: 'repo.sidebar.stashes',
};

/** Liste des sections masquées après avoir montré (`shown`) ou masqué une section. */
export function withSection(
  hidden: readonly SidebarSection[],
  section: SidebarSection,
  shown: boolean,
): SidebarSection[] {
  const rest = hidden.filter((s) => s !== section);
  // Ordre de la barre latérale : la liste reste la même quel que soit l'ordre des clics.
  return shown ? rest : SIDEBAR_SECTIONS.filter((s) => s === section || rest.includes(s));
}
