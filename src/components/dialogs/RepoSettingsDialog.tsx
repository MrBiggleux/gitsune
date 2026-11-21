import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownToLine,
  Bot,
  EyeOff,
  FileSliders,
  SlidersHorizontal,
  GitBranch,
  GitGraph,
  HardDriveDownload,
  Globe,
  MessageSquareText,
  Palette,
  Play,
  Signature,
  TriangleAlert,
  UserPen,
  Webhook,
  Workflow,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useT, type MessageKey } from '../../i18n';
import type { Identity } from '../../lib/types';
import { useTabName } from '../../store/tabs';
import { hasOverride, isComplete, useIdentity } from '../../store/identity';
import { confirm, useUi, type RepoSettingsSection } from '../../store/ui';
import { Avatar, Modal, Setting, Spinner, Switch } from '../ui';
import type { DialogProps } from './Dialogs';
import { useIdentityDraft } from '../../hooks/useIdentityDraft';
import { IdentityFields } from './IdentityForm';
import { RepoAppearanceSection } from './RepoAppearanceSection';
import { RepoCommandsSection } from './RepoCommandsSection';
import { RepoRemotesSection } from './RepoRemotesSection';
import { RepoHooksSection } from './RepoHooksSection';
import { GitignoreSettings } from './GitignoreSettings';
import { GitattributesSettings } from './GitattributesSettings';
import { LfsSettings } from './LfsSettings';
import { FlowSettings } from './FlowSettings';
import { useAiEnabled } from '../../store/assist';
import { AiAssistantsSettings } from './AiAssistantsSettings';
import {
  RepoBranchesSection,
  RepoFetchSection,
  RepoGraphSection,
  RepoMessagesSection,
  RepoSigningSection,
} from './RepoSettingsSections';

/** Sections des paramètres d'un dépôt, par groupes séparés dans la navigation (comme les Réglages). */
const GROUPS: { id: string; sections: { id: RepoSettingsSection; icon: ReactNode }[] }[] = [
  {
    id: 'general',
    sections: [
      { id: 'appearance', icon: <Palette size={16} /> },
      { id: 'commands', icon: <Play size={16} /> },
    ],
  },
  {
    id: 'access',
    sections: [
      { id: 'identity', icon: <UserPen size={16} /> },
      { id: 'remotes', icon: <Globe size={16} /> },
      { id: 'signing', icon: <Signature size={16} /> },
    ],
  },
  {
    id: 'git',
    sections: [
      { id: 'branches', icon: <GitBranch size={16} /> },
      { id: 'fetch', icon: <ArrowDownToLine size={16} /> },
      { id: 'flow', icon: <Workflow size={16} /> },
      { id: 'graph', icon: <GitGraph size={16} /> },
      { id: 'hooks', icon: <Webhook size={16} /> },
      { id: 'gitignore', icon: <EyeOff size={16} /> },
      { id: 'gitattributes', icon: <FileSliders size={16} /> },
      { id: 'lfs', icon: <HardDriveDownload size={16} /> },
    ],
  },
  {
    id: 'commits',
    sections: [{ id: 'messages', icon: <MessageSquareText size={16} /> }],
  },
  {
    id: 'ai',
    sections: [{ id: 'ai', icon: <Bot size={16} /> }],
  },
];

/** Paramètres propres à un dépôt (stockés dans son `.git/config`). */
export function RepoSettingsDialog({ dialog, open, onClose }: DialogProps<'repo-settings'>) {
  const t = useT();
  const name = useTabName(dialog.path);
  // Fonctions IA désactivées : pas de section « Assistants IA ».
  const aiEnabled = useAiEnabled();
  const groups = aiEnabled ? GROUPS : GROUPS.filter((g) => g.id !== 'ai');
  const [section, setSection] = useState<RepoSettingsSection>(() =>
    !dialog.section || (dialog.section === 'ai' && !aiEnabled) ? 'appearance' : dialog.section,
  );
  // Fichiers des assistants IA modifiés sans être enregistrés : on demande avant de les perdre
  // (changement de section ou fermeture).
  const [unsaved, setUnsaved] = useState(false);
  const leave = (then: () => void) =>
    unsaved
      ? confirm({
          title: t('ai.confirmLeave.title'),
          message:
            section === 'gitattributes'
              ? t('gitattributes.confirmLeave')
              : t('ai.confirmLeave.message'),
          confirm: t('ai.confirmLeave.confirm'),
          danger: true,
          onConfirm: () => {
            setUnsaved(false);
            then();
          },
        })
      : then();
  return (
    <Modal
      open={open}
      onClose={() => leave(onClose)}
      title={`${t('identity.repoSettings')} · ${name}`}
      icon={<SlidersHorizontal size={18} />}
      width={900}
      className="settings-dialog"
      resizable="repo-settings"
    >
      <div className="settings-layout">
        <nav className="settings-nav">
          {groups.map((group, gi) => (
            <div key={group.id} className="settings-nav-group" role="group">
              {gi > 0 && <span className="settings-nav-separator" aria-hidden />}
              <span className="settings-nav-title">
                {t(`identity.groups.${group.id}` as MessageKey)}
              </span>
              {group.sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`settings-nav-item${section === s.id ? ' active' : ''}`}
                  onClick={() => s.id !== section && leave(() => setSection(s.id))}
                >
                  {section === s.id && (
                    <motion.span layoutId="repo-settings-nav-pill" className="settings-nav-pill" />
                  )}
                  <span className="settings-nav-icon">{s.icon}</span>
                  <span>{t(`identity.sections.${s.id}`)}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="settings-content">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14 }}
            >
              {section === 'appearance' && <RepoAppearanceSection path={dialog.path} />}
              {section === 'commands' && <RepoCommandsSection path={dialog.path} />}
              {section === 'identity' && <RepoIdentitySection path={dialog.path} />}
              {section === 'remotes' && <RepoRemotesSection path={dialog.path} />}
              {section === 'signing' && <RepoSigningSection path={dialog.path} />}
              {section === 'branches' && (
                <RepoBranchesSection target={{ kind: 'repo', path: dialog.path }} />
              )}
              {section === 'fetch' && (
                <RepoFetchSection target={{ kind: 'repo', path: dialog.path }} />
              )}
              {section === 'graph' && (
                <RepoGraphSection target={{ kind: 'repo', path: dialog.path }} />
              )}
              {section === 'messages' && (
                <RepoMessagesSection target={{ kind: 'repo', path: dialog.path }} />
              )}
              {section === 'hooks' && <RepoHooksSection path={dialog.path} />}
              {section === 'gitignore' && <GitignoreSettings path={dialog.path} />}
              {section === 'lfs' && <LfsSettings path={dialog.path} />}
              {section === 'flow' && <FlowSettings path={dialog.path} start={dialog.flow} />}
              {section === 'gitattributes' && (
                <GitattributesSettings path={dialog.path} onDirtyChange={setUnsaved} />
              )}
              {section === 'ai' && aiEnabled && (
                <AiAssistantsSettings path={dialog.path} onDirtyChange={setUnsaved} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </Modal>
  );
}

/** Origine de l'identité qui s'applique. */
type IdentitySource = 'local' | 'global' | 'none';

const identitySource = (local: Identity, effective: Identity): IdentitySource =>
  hasOverride(local) ? 'local' : isComplete(effective) ? 'global' : 'none';

function RepoIdentitySection({ path }: { path: string }) {
  const t = useT();
  const data = useIdentity((s) => s.repos[path]);
  // `null` : suit la présence d'une surcharge dans `.git/config`.
  const [override, setOverride] = useState<boolean | null>(null);
  const local = data && hasOverride(data.local);
  // Brouillon prérempli avec l'identité globale quand on active la surcharge.
  const draft = useIdentityDraft(data ? (local ? data.local : data.global) : null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void useIdentity.getState().load(path);
  }, [path]);

  if (!data) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  const on = override ?? local;
  const source = identitySource(data.local, data.effective);

  const toggle = async (next: boolean) => {
    setOverride(next);
    // Désactiver retire tout de suite la surcharge (retour à l'auteur global).
    if (!next && local) {
      setSaving(true);
      await useIdentity.getState().saveRepo(path, null);
      setSaving(false);
      setOverride(null);
      draft.reset();
    }
  };

  const save = async () => {
    setSaving(true);
    if (await useIdentity.getState().saveRepo(path, draft.value)) {
      draft.reset();
      setOverride(null);
    }
    setSaving(false);
  };

  return (
    <div className="settings-section">
      <h3>{t('identity.repoTitle')}</h3>
      <div className={`identity-card ${source}`}>
        {source === 'none' ? (
          <TriangleAlert size={20} className="identity-card-icon" />
        ) : (
          <Avatar
            name={data.effective.name ?? '?'}
            email={data.effective.email ?? undefined}
            size={34}
          />
        )}
        <div className="identity-card-text">
          <div className="faint">{t('identity.commitsAs')}</div>
          {source === 'none' ? (
            <div>{t('identity.missing')}</div>
          ) : (
            <div className="identity-card-who">
              <strong>{data.effective.name}</strong>
              <span className="mono">{data.effective.email}</span>
            </div>
          )}
        </div>
        <span className={`badge${source === 'local' ? ' accent' : ''}`}>
          {t(`identity.source.${source}`)}
        </span>
      </div>

      <Setting title={t('identity.override')} desc={t('identity.overrideDesc')}>
        <Switch label={t('identity.override')} on={on} onChange={(v) => void toggle(v)} />
      </Setting>

      <AnimatePresence initial={false}>
        {on && (
          <motion.div
            className="identity-override"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
          >
            <IdentityFields value={draft.value} onChange={draft.setDraft} autoFocus={!local} />
            <div className="identity-actions">
              <button
                type="button"
                className="btn primary small"
                // Activation : on peut enregistrer l'identité globale préremplie telle quelle.
                disabled={
                  saving || !draft.valid || !isComplete(draft.value) || (local && !draft.dirty)
                }
                onClick={() => void save()}
              >
                {t('identity.save')}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="identity-global-link">
        <button
          type="button"
          className="btn ghost small"
          onClick={() => useUi.getState().open({ kind: 'settings' })}
        >
          {t('identity.editGlobal')}
        </button>
      </div>
    </div>
  );
}
