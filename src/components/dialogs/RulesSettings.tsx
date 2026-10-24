import {
  ArrowDownToLine,
  FolderGit2,
  GitBranch,
  GitGraph,
  Globe,
  MessageSquareText,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { rootName, type RuleTarget } from '../../lib/ruleLevels';
import { useWorkspaces } from '../../store/workspaces';
import { Select, type SelectItem } from '../Select';
import { Setting } from '../ui';
import {
  RepoBranchesSection,
  RepoFetchSection,
  RepoGraphSection,
  RepoMessagesSection,
} from './RepoSettingsSections';

/** Un groupe de l'éditeur (titre avec icône, comme la navigation des paramètres du dépôt). */
function Group({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rules-group">
      <h4 className="rules-group-title">
        {icon} {title}
      </h4>
      {children}
    </section>
  );
}

/**
 * Réglages › Règles communes : les règles partagées par tous les dépôts (fichier de Gitsune
 * inclus par `~/.gitconfig`) ou par ceux d'un espace de travail (fichier inclus par Git avec
 * `includeIf`). Mêmes sections
 * que les paramètres du dépôt, limitées aux réglages hiérarchiques.
 */
export function RulesSettings({
  workspace,
  onWorkspace,
}: {
  /** Espace édité ; `null` : le niveau commun. */
  workspace: string | null;
  onWorkspace: (root: string | null) => void;
}) {
  const t = useT();
  const workspaces = useWorkspaces((s) => s.workspaces);
  // Espace retiré entre-temps : retour au niveau commun.
  const root = workspace && workspaces.some((w) => w.path === workspace) ? workspace : null;
  const target: RuleTarget = root ? { kind: 'workspace', root } : { kind: 'common' };
  const options: SelectItem<string>[] = [
    { value: '', label: t('rules.common'), icon: <Globe size={14} /> },
    ...(workspaces.length ? (['-', `#${t('workspaces.title')}`] as const) : []),
    ...workspaces.map((w) => ({
      value: w.path,
      label: rootName(w.path),
      hint: w.path,
      icon: <FolderGit2 size={14} />,
    })),
  ];
  return (
    <div className="settings-section rules-settings">
      <p className="muted section-desc">{t('rules.description')}</p>
      <Setting
        title={t('rules.level')}
        desc={root ? t('rules.workspaceDesc', { path: root }) : t('rules.commonDesc')}
      >
        <Select
          value={root ?? ''}
          options={options}
          onChange={(v) => onWorkspace(v || null)}
          style={{ minWidth: 200 }}
          aria-label={t('rules.level')}
        />
      </Setting>
      {!workspaces.length && <p className="desc">{t('rules.noWorkspace')}</p>}
      {/* Astuce React : la clé remonte les sections quand on change de niveau (brouillons
          des champs remis à zéro). */}
      <div key={root ?? ''}>
        <Group icon={<GitBranch size={15} />} title={t('identity.sections.branches')}>
          <RepoBranchesSection target={target} />
        </Group>
        <Group icon={<GitGraph size={15} />} title={t('identity.sections.graph')}>
          <RepoGraphSection target={target} />
        </Group>
        <Group icon={<ArrowDownToLine size={15} />} title={t('identity.sections.fetch')}>
          <RepoFetchSection target={target} />
        </Group>
        <Group icon={<MessageSquareText size={15} />} title={t('identity.sections.messages')}>
          <RepoMessagesSection target={target} />
        </Group>
      </div>
    </div>
  );
}
