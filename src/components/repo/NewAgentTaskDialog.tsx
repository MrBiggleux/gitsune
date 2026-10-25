import { CircleAlert, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { repoAccount } from '../../lib/actions';
import { backend } from '../../lib/backend';
import type { CopilotStatus } from '../../lib/types';
import { useRepo } from '../../store/repos';
import { notify } from '../../store/toasts';
import { AiProviderMark } from '../AiProviderMark';
import { Combobox } from '../Select';
import { SpellField } from '../SpellField';
import { Modal, Segmented, Spinner } from '../ui';

/** Modèles proposés à l'agent cloud de Copilot (vide : choix de GitHub). */
const COPILOT_MODELS = ['claude-sonnet-4.6', 'claude-opus-4.6', 'gpt-5.4', 'gpt-5.3-codex'];

type Agent = 'copilot' | 'claude';

/**
 * Nouvelle tâche d'agent : prompt (avec correcteur), puis pour Copilot la branche de base,
 * le modèle, un agent personnalisé et la pull request ; pour Claude Code, la session part
 * de la branche courante telle qu'elle est sur GitHub.
 */
export function NewAgentTaskDialog({
  path,
  copilot,
  claude,
  onClose,
  onStarted,
}: {
  path: string;
  /** Agent cloud de Copilot disponible (remote GitHub et compte). */
  copilot: boolean;
  claude: CopilotStatus | null;
  onClose: () => void;
  onStarted: (agent: Agent) => void;
}) {
  const t = useT();
  const repo = useRepo(path);
  const head = repo?.info?.head;
  const [agent, setAgent] = useState<Agent>(copilot ? 'copilot' : 'claude');
  const [prompt, setPrompt] = useState('');
  const [base, setBase] = useState(head?.branch ?? '');
  const [model, setModel] = useState('');
  const [customAgent, setCustomAgent] = useState('');
  const [createPr, setCreatePr] = useState(true);
  const [busy, setBusy] = useState(false);
  const branches = useMemo(
    () => (repo?.refs ?? []).filter((r) => r.kind === 'local').map((r) => r.shorthand),
    [repo?.refs],
  );
  // Claude Code part de la branche telle qu'elle est sur GitHub : à pousser d'abord.
  const unpushed = !head?.upstream || (head?.ahead ?? 0) > 0;
  const claudeReady = !!claude?.installed;
  const ready = !!prompt.trim() && (agent === 'copilot' ? copilot : claudeReady);

  const start = async () => {
    setBusy(true);
    try {
      if (agent === 'copilot') {
        await backend.startAgentTask(path, repoAccount(path) ?? null, {
          prompt,
          baseRef: base.trim() || null,
          model: model.trim() || null,
          customAgent: customAgent.trim() || null,
          createPullRequest: createPr,
        });
      } else {
        await backend.startClaudeSession(path, prompt, t('agents.claudeDone'));
      }
      onStarted(agent);
    } catch (error) {
      notify.error(t('agents.startFailed'), error, { path });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('agents.new')}
      icon={<AiProviderMark provider={agent === 'copilot' ? 'copilot' : 'anthropic'} size={18} />}
      width={620}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!ready || busy}
            onClick={() => void start()}
          >
            {busy ? <Spinner /> : <Play size={14} />} {t('agents.start')}
          </button>
        </>
      }
    >
      <div className="agent-form">
        <Segmented<Agent>
          value={agent}
          onChange={setAgent}
          options={[
            { value: 'copilot', label: t('agents.copilot.name') },
            { value: 'claude', label: t('agents.claude.name') },
          ]}
        />
        <SpellField
          multiline
          rows={6}
          autoFocus
          className="input"
          value={prompt}
          onChange={setPrompt}
          placeholder={t('agents.promptPlaceholder')}
        />
        {agent === 'copilot' ? (
          copilot ? (
            <div className="agent-form-grid">
              <label>
                <span>{t('agents.copilot.base')}</span>
                <Combobox
                  className="input mono"
                  value={base}
                  suggestions={branches}
                  onChange={setBase}
                  aria-label={t('agents.copilot.base')}
                />
              </label>
              <label>
                <span>{t('agents.copilot.model')}</span>
                <Combobox
                  className="input mono"
                  value={model}
                  suggestions={COPILOT_MODELS}
                  placeholder={t('agents.copilot.modelAuto')}
                  onChange={setModel}
                  aria-label={t('agents.copilot.model')}
                />
              </label>
              <label>
                <span>{t('agents.copilot.customAgent')}</span>
                <input
                  className="input mono"
                  value={customAgent}
                  placeholder={t('agents.copilot.customAgentHint')}
                  spellCheck={false}
                  onChange={(e) => setCustomAgent(e.target.value)}
                />
              </label>
              <label className="check agent-form-pr">
                <input
                  type="checkbox"
                  checked={createPr}
                  onChange={(e) => setCreatePr(e.target.checked)}
                />
                {t('agents.copilot.createPr')}
              </label>
              <p className="desc faint agent-form-note">{t('agents.copilot.note')}</p>
            </div>
          ) : (
            <div className="agents-error">
              <CircleAlert size={14} /> {t('agents.copilot.unsupported')}
            </div>
          )
        ) : !claudeReady ? (
          <div className="agents-error">
            <CircleAlert size={14} /> {t('agents.claude.missing')}
          </div>
        ) : (
          <>
            <p className="desc faint">
              {t('agents.claude.startNote', { branch: head?.branch ?? 'HEAD' })}
            </p>
            {unpushed && (
              <div className="agents-warn">
                <CircleAlert size={14} /> {t('agents.claude.unpushed')}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
