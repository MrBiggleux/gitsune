import { Pencil, Play, Plus, Trash2, Zap } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { isWindows } from '../../lib/platform';
import { newCommandId, profileName, runCustomCommand } from '../../lib/run';
import type { CustomCommand, ScriptOptions, ShellKind, TerminalProfile } from '../../lib/types';
import { useRun } from '../../store/run';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Select } from '../Select';
import { scriptProfileOptions } from '../repo/runMenus';
import { RunOptions } from './RunOptions';

/** Exemples de script selon le shell du profil choisi. */
const PLACEHOLDERS: Record<ShellKind, string> = {
  powershell: '$env:RUST_LOG = "debug"\ncargo clean -p ma-crate --release\nnpm run build',
  cmd: 'set RUST_LOG=debug\ncall npm run build',
  posix: 'export RUST_LOG=debug\ncargo build --release\nnpm run build',
  none: '',
};

/** Shell par défaut des scripts (profil non précisé). */
const DEFAULT_SHELL: ShellKind = isWindows ? 'powershell' : 'posix';

/**
 * Commandes personnalisées de tous les dépôts (`repo` : `null`) ou d'un dépôt : liste,
 * ajout, modification, suppression. Le moteur garde les commandes et fait confirmer chaque
 * script nouveau ou modifié dans un dialogue du système.
 */
export function CommandsEditor({ repo }: { repo: string | null }) {
  const t = useT();
  const commands = useRun((s) => s.commands);
  const profiles = useRun((s) => s.profiles);
  const [draft, setDraft] = useState<CustomCommand | null>(null);

  useEffect(() => {
    const run = useRun.getState();
    void run.loadCommands().catch((e) => notify.error(t('run.loadFailed'), e));
    void run.loadProfiles().catch(() => undefined);
  }, [t]);

  // Astuce React : `useMemo` évite de refiltrer à chaque frappe dans le formulaire.
  const list = useMemo(() => (commands ?? []).filter((c) => c.repo === repo), [commands, repo]);

  const remove = (command: CustomCommand) =>
    confirm({
      title: t('run.editor.deleteTitle'),
      message: t('run.editor.deleteMessage', { name: command.name }),
      confirm: t('run.editor.delete'),
      danger: true,
      onConfirm: () =>
        useRun
          .getState()
          .deleteCommand(command.id)
          .catch((e: unknown) => {
            notify.error(t('run.saveFailed'), e);
          }),
    });

  // Masquer, exécuter en administrateur : enregistré par le moteur, qui fait confirmer une
  // élévation nouvelle (`false` : refusée).
  const setOptions = (command: CustomCommand, patch: ScriptOptions) =>
    useRun
      .getState()
      .saveCommand({ ...command, ...patch })
      .then((ok) => {
        if (!ok)
          notify.error(t('run.saveFailed'), { code: 'programNotApproved', subject: command.name });
      })
      .catch((e: unknown) => notify.error(t('run.saveFailed'), e));

  return (
    <div className="commands-editor">
      {list.length === 0 && !draft && (
        <p className="commands-empty">
          {t(repo ? 'run.editor.emptyRepo' : 'run.editor.emptyGlobal')}
        </p>
      )}
      <AnimatePresence initial={false}>
        {list.map((command) =>
          draft?.id === command.id ? null : (
            <motion.div
              key={command.id}
              layout
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.15 }}
            >
              <CommandRow
                command={command}
                profile={profileName(command.profile, profiles, t)}
                repo={repo}
                onEdit={setDraft}
                onDelete={remove}
                onOptions={setOptions}
              />
            </motion.div>
          ),
        )}
      </AnimatePresence>
      {draft ? (
        <CommandForm
          key={draft.id}
          initial={draft}
          repo={repo}
          profiles={profiles}
          onDone={() => setDraft(null)}
        />
      ) : (
        <button
          type="button"
          className="btn small"
          onClick={() =>
            setDraft({ id: newCommandId(), name: '', script: '', profile: null, repo })
          }
        >
          <Plus size={14} /> {t('run.editor.add')}
        </button>
      )}
    </div>
  );
}

/** Ligne d'une commande. Astuce React : `memo` + props stables, pas de rendu à chaque frappe. */
const CommandRow = memo(function CommandRow({
  command,
  profile,
  repo,
  onEdit,
  onDelete,
  onOptions,
}: {
  command: CustomCommand;
  profile: string | null;
  repo: string | null;
  onEdit: (command: CustomCommand) => void;
  onDelete: (command: CustomCommand) => void;
  onOptions: (command: CustomCommand, patch: ScriptOptions) => void;
}) {
  const t = useT();
  const firstLine = command.script.split('\n').find((l) => l.trim()) ?? '';
  const lines = command.script.split('\n').filter((l) => l.trim()).length;
  return (
    <div className={`command-row${command.hidden ? ' is-hidden' : ''}`}>
      <Zap size={15} className="command-icon" />
      <div className="command-main">
        <div className="command-name">
          {command.name}
          <span className="command-profile">{profile ?? t('run.defaultShell')}</span>
        </div>
        <div className="command-script mono" title={command.script}>
          {firstLine}
          {lines > 1 && (
            <span className="command-more"> {t('run.editor.moreLines', { count: lines - 1 })}</span>
          )}
        </div>
      </div>
      <RunOptions
        hidden={command.hidden}
        admin={command.admin}
        onChange={(patch) => onOptions(command, patch)}
      />
      {repo && (
        <button
          type="button"
          className="icon-btn small"
          title={t('run.editor.run')}
          onClick={() => void runCustomCommand(repo, command)}
        >
          <Play size={14} />
        </button>
      )}
      <button
        type="button"
        className="icon-btn small"
        title={t('run.editor.edit')}
        onClick={() => onEdit(command)}
      >
        <Pencil size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        title={t('run.editor.delete')}
        onClick={() => onDelete(command)}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
});

/** Formulaire d'ajout ou de modification ; enregistrer passe par la confirmation du système. */
function CommandForm({
  initial,
  repo,
  profiles,
  onDone,
}: {
  initial: CustomCommand;
  repo: string | null;
  profiles: TerminalProfile[] | null;
  onDone: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<CustomCommand>) => setDraft((d) => ({ ...d, ...p }));
  const shell = profiles?.find((p) => p.id === draft.profile)?.shell ?? DEFAULT_SHELL;
  const valid = draft.name.trim() !== '' && draft.script.trim() !== '';

  const save = async () => {
    setBusy(true);
    try {
      const ok = await useRun.getState().saveCommand(draft);
      if (ok) onDone();
      else
        notify.error(t('run.saveFailed'), {
          code: 'programNotApproved',
          subject: draft.name.trim(),
        });
    } catch (e) {
      notify.error(t('run.saveFailed'), e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.form
      className="command-form"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) void save();
      }}
    >
      <div className={`command-form-row${repo ? ' with-scope' : ''}`}>
        <input
          className="input"
          autoFocus
          value={draft.name}
          placeholder={t('run.editor.namePlaceholder')}
          aria-label={t('run.editor.name')}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <Select
          value={draft.profile ?? ''}
          options={scriptProfileOptions(profiles, t, t('run.defaultShell'))}
          onChange={(profile) => patch({ profile: profile || null })}
          aria-label={t('run.editor.profile')}
          title={t('run.editor.profile')}
        />
        {repo && (
          <Select
            value={draft.repo ? 'repo' : 'all'}
            options={[
              { value: 'repo', label: t('run.editor.scopeRepo') },
              { value: 'all', label: t('run.editor.scopeAll') },
            ]}
            onChange={(scope) => patch({ repo: scope === 'repo' ? repo : null })}
            aria-label={t('run.editor.scope')}
          />
        )}
      </div>
      <textarea
        className="textarea mono command-textarea"
        rows={7}
        spellCheck={false}
        value={draft.script}
        placeholder={PLACEHOLDERS[shell]}
        aria-label={t('run.editor.script')}
        onChange={(e) => patch({ script: e.target.value })}
        onKeyDown={(e) => {
          // Ctrl+Entrée : enregistrer sans quitter le clavier.
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            if (valid && !busy) void save();
          }
        }}
      />
      <p className="desc">{t('run.editor.scriptHint')}</p>
      <div className="command-form-actions">
        <button type="button" className="btn small ghost" onClick={onDone} disabled={busy}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn small primary" disabled={!valid || busy}>
          {t('run.editor.save')}
        </button>
      </div>
    </motion.form>
  );
}
