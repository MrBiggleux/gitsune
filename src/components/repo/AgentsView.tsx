import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Bot,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { repoAccount } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { absoluteTime, relativeTime } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import type {
  AgentSessionTrace,
  AgentTask,
  AgentTaskDetail,
  AgentTaskList,
  CopilotStatus,
} from '../../lib/types';
import { useRepoField, useRepos } from '../../store/repos';
import { notify } from '../../store/toasts';
import { AiProviderMark } from '../AiProviderMark';
import { Spinner } from '../ui';
import { NewAgentTaskDialog } from './NewAgentTaskDialog';

/** États où une tâche avance encore : la liste est relue toutes les 30 s. */
const ACTIVE = new Set(['queued', 'in_progress', 'waiting_for_user']);
const POLL = 30_000;

const STATES = [
  'queued',
  'in_progress',
  'completed',
  'failed',
  'idle',
  'waiting_for_user',
  'timed_out',
  'cancelled',
] as const;

/** Libellé d'un état (tel quel s'il est inconnu : l'API est en préversion). */
const stateLabel = (t: ReturnType<typeof useT>, state: string) =>
  (STATES as readonly string[]).includes(state)
    ? t(`agents.states.${state as (typeof STATES)[number]}`)
    : state;

const tone = (state: string) =>
  state === 'completed'
    ? 'ok'
    : state === 'failed' || state === 'timed_out'
      ? 'error'
      : ACTIVE.has(state)
        ? 'info'
        : '';

/** Tâches Copilot et sessions Claude du dépôt (erreur de l'API gardée pour l'affichage). */
const fetchAgents = (path: string) =>
  Promise.all([
    backend.agentTasks(path, repoAccount(path) ?? null).catch((error: unknown): AgentTaskList => ({
      supported: true,
      hosted: null,
      accountId: null,
      items: [],
      error: error as AgentTaskList['error'],
    })),
    backend.claudeSessions(path).catch((): AgentSessionTrace[] => []),
  ]);

/**
 * Vue « Agents » d'un dépôt : tâches de l'agent cloud de GitHub Copilot (API « agent
 * tasks ») et sessions de Claude Code retrouvées dans les commits ; démarrer un travail
 * de l'un ou de l'autre.
 */
export function AgentsView({ path }: { path: string }) {
  const t = useT();
  const prs = useRepoField(path, 'prs');
  const [tasks, setTasks] = useState<AgentTaskList | null>(null);
  const [sessions, setSessions] = useState<AgentSessionTrace[] | null>(null);
  const [claude, setClaude] = useState<CopilotStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Les mises à jour d'état arrivent après les requêtes (`.then`), jamais pendant l'effet.
  const load = useCallback(
    () =>
      fetchAgents(path).then(([list, traces]) => {
        setTasks(list);
        setSessions(traces);
      }),
    [path],
  );
  const refresh = async () => {
    setLoading(true);
    await load();
    setLoading(false);
  };

  // Astuce React : l'effet ne dépend que du dépôt ; `load` (stable grâce à `useCallback`)
  // sert à la relecture périodique, sans relancer cet effet.
  useEffect(() => {
    void fetchAgents(path).then(([list, traces]) => {
      setTasks(list);
      setSessions(traces);
    });
    void backend.claudeStatus().then(setClaude, () => setClaude(null));
  }, [path]);

  // Relecture périodique tant qu'une tâche avance (et seulement tant que la vue est ouverte).
  const active = !!tasks?.items.some((task) => ACTIVE.has(task.state));
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void load(), POLL);
    return () => clearInterval(timer);
  }, [active, load]);

  /** PR ouverte depuis la branche d'une tâche ou d'une session. */
  const prFor = useMemo(() => {
    const byBranch = new Map((prs?.items ?? []).map((pr) => [pr.sourceBranch, pr]));
    return (branch: string | null | undefined) =>
      // Nom exact d'abord (feature/x), puis sans le remote (origin/feature/x).
      branch ? (byBranch.get(branch) ?? byBranch.get(branch.replace(/^[^/]+\//, ''))) : undefined;
  }, [prs]);
  const showPr = (number: number, url: string) =>
    useRepos.getState().patch(path, { view: { kind: 'prs' }, prFocus: { number, url } });

  return (
    <div className="prs agents">
      <div className="prs-header">
        <button
          type="button"
          className="icon-btn"
          title={t('agents.back')}
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <Bot size={16} className="accent-icon" />
        <h3>{t('agents.title')}</h3>
        <span className="grow" />
        <button type="button" className="btn primary" onClick={() => setCreating(true)}>
          <Plus size={14} /> {t('agents.new')}
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('agents.refresh')}
          onClick={() => void refresh()}
          disabled={loading}
        >
          {loading ? <Spinner /> : <RefreshCw size={16} />}
        </button>
      </div>

      <div className="prs-scroll agents-scroll">
        <section className="agents-section">
          <h4>
            <AiProviderMark provider="copilot" /> {t('agents.copilot.title')}
          </h4>
          {!tasks ? (
            <div className="agents-wait">
              <Spinner /> {t('agents.loading')}
            </div>
          ) : !tasks.supported ? (
            <p className="desc faint">{t('agents.copilot.unsupported')}</p>
          ) : tasks.error ? (
            <div className="agents-error">
              <CircleAlert size={14} /> {describeError(tasks.error, t)}
            </div>
          ) : tasks.items.length === 0 ? (
            <p className="desc faint">{t('agents.copilot.empty')}</p>
          ) : (
            <ul className="agents-list">
              {tasks.items.map((task) => (
                <TaskRow
                  key={task.id}
                  path={path}
                  task={task}
                  open={open === task.id}
                  pr={prFor(task.branch)}
                  onToggle={() => setOpen(open === task.id ? null : task.id)}
                  onShowPr={showPr}
                />
              ))}
            </ul>
          )}
        </section>

        <section className="agents-section">
          <h4>
            <AiProviderMark provider="anthropic" /> {t('agents.claude.title')}
          </h4>
          <p className="desc faint">{t('agents.claude.note')}</p>
          {!sessions ? (
            <div className="agents-wait">
              <Spinner /> {t('agents.loading')}
            </div>
          ) : sessions.length === 0 ? (
            <p className="desc faint">{t('agents.claude.empty')}</p>
          ) : (
            <ul className="agents-list">
              {sessions.map((session) => {
                const pr = session.branches.map(prFor).find(Boolean);
                return (
                  <li key={session.url} className="agent-row">
                    <div className="agent-main">
                      <span className="agent-name ellipsis">{session.title}</span>
                      <span className="agent-meta">
                        {t('agents.claude.commits', { count: session.commits })} ·{' '}
                        <span title={absoluteTime(session.time)}>{relativeTime(session.time)}</span>
                        {session.branches.slice(0, 2).map((branch) => (
                          <span key={branch} className="agent-branch mono">
                            <GitBranch size={11} /> {branch}
                          </span>
                        ))}
                      </span>
                    </div>
                    {pr && (
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => showPr(pr.number, pr.url)}
                      >
                        <GitPullRequest size={13} /> #{pr.number}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn small ghost"
                      onClick={() => void openLink(session.url)}
                    >
                      <ExternalLink size={13} /> {t('agents.claude.open')}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {creating && (
        <NewAgentTaskDialog
          path={path}
          copilot={!!tasks?.supported}
          claude={claude}
          onClose={() => setCreating(false)}
          onStarted={(kind) => {
            setCreating(false);
            notify.success(t(kind === 'copilot' ? 'agents.started' : 'agents.claudeStarted'));
            void load();
          }}
        />
      )}
    </div>
  );
}

/** Tâche Copilot ; ouverte : ses sessions (prompt, modèle, erreur, consommation). */
function TaskRow({
  path,
  task,
  open,
  pr,
  onToggle,
  onShowPr,
}: {
  path: string;
  task: AgentTask;
  open: boolean;
  pr: { number: number; url: string } | undefined;
  onToggle: () => void;
  onShowPr: (number: number, url: string) => void;
}) {
  const t = useT();
  const [detail, setDetail] = useState<AgentTaskDetail | null>(null);
  useEffect(() => {
    if (!open) return;
    void backend
      .agentTask(path, repoAccount(path) ?? null, task.id)
      .then(setDetail, (error: unknown) => notify.error(t('agents.detailFailed'), error));
  }, [open, path, task.id, task.updatedAt, t]);

  return (
    <li className={`agent-row task${open ? ' open' : ''}`}>
      <button type="button" className="agent-toggle" onClick={onToggle} aria-expanded={open}>
        <ChevronRight size={14} className="agent-chevron" />
        <span className={`badge ${tone(task.state)}`}>
          {ACTIVE.has(task.state) && <Spinner size={10} />} {stateLabel(t, task.state)}
        </span>
        <span className="agent-main">
          <span className="agent-name ellipsis">{task.name || task.id}</span>
          <span className="agent-meta">
            <span title={absoluteTime(task.updatedAt)}>{relativeTime(task.updatedAt)}</span>
            {task.branch && (
              <span className="agent-branch mono">
                <GitBranch size={11} /> {task.branch}
              </span>
            )}
          </span>
        </span>
      </button>
      {pr && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() => onShowPr(pr.number, pr.url)}
        >
          <GitPullRequest size={13} /> #{pr.number}
        </button>
      )}
      {task.htmlUrl && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() => void openLink(task.htmlUrl!)}
        >
          <ExternalLink size={13} /> {t('agents.copilot.open')}
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="agent-sessions"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            {!detail ? (
              <div className="agents-wait">
                <Spinner /> {t('agents.loading')}
              </div>
            ) : (
              detail.sessions.map((session, i) => (
                <div key={session.id} className="agent-session">
                  <div className="agent-meta">
                    <Sparkles size={12} /> {t('agents.copilot.session', { n: i + 1 })} ·{' '}
                    {stateLabel(t, session.state)}
                    {session.model && <span className="mono"> · {session.model}</span>}
                    {session.usage && (
                      <span>
                        {' '}
                        ·{' '}
                        {t('agents.copilot.usage', {
                          amount: session.usage[0],
                          unit: session.usage[1].replace('_', ' '),
                        })}
                      </span>
                    )}
                  </div>
                  {session.prompt && <p className="agent-prompt">{session.prompt}</p>}
                  {session.error && (
                    <div className="agents-error">
                      <CircleAlert size={13} /> {session.error}
                    </div>
                  )}
                </div>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}
