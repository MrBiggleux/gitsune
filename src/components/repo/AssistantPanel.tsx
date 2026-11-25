import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleDot,
  FilePen,
  FileText,
  FolderOpen,
  GitBranch,
  Globe,
  History,
  MoveRight,
  Plus,
  Power,
  Puzzle,
  RefreshCw,
  Search,
  ShieldQuestion,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { assistantActions } from '../../lib/actions';
import { answerTone, clipOutput, formatCost, skillsByKey, stableItems } from '../../lib/assistant';
import { backend } from '../../lib/backend';
import { relativeTime } from '../../lib/format';
import type { LinkRule } from '../../lib/links';
import { openRepo } from '../../lib/open';
import type {
  AgentKind,
  AssistantThread,
  PermissionOption,
  SkillRef,
  ThreadItem,
  ToolKind,
} from '../../lib/types';
import { listenAssistant, useAssistant } from '../../store/assistant';
import { useHelp } from '../../store/help';
import { notify } from '../../store/toasts';
import { AiProviderMark } from '../AiProviderMark';
import { useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { openMenuBelow, type MenuItem } from '../Menu';
import { Select } from '../Select';
import { TextDiff } from '../TextDiff';
import { Spinner } from '../ui';

/**
 * Panneau de l'assistant, à droite de la vue d'un dépôt : un fil de discussion avec un agent
 * de code local (GitHub Copilot CLI ou Claude Code), ses outils, son plan et ses demandes
 * d'autorisation ; la liste des fils du dépôt ; la zone de saisie. Chargé à la demande.
 */
export function AssistantPanel({ path, onClose }: { path: string; onClose: () => void }) {
  const t = useT();
  const activeId = useAssistant((s) => s.active[path] ?? null);
  const thread = useAssistant((s) =>
    activeId ? s.threads[path]?.find((th) => th.id === activeId) : undefined,
  );
  const [showList, setShowList] = useState(false);
  // Texte de la zone de saisie : ici pour que les suggestions de l'accueil le remplissent.
  const [draft, setDraft] = useState('');

  useEffect(() => {
    listenAssistant();
    const store = useAssistant.getState();
    void store.loadAgents();
    void store.loadThreads(path);
  }, [path]);

  const select = (id: string | null) => {
    void useAssistant.getState().select(path, id);
    setShowList(false);
  };

  return (
    <div className="assistant">
      <header className="prs-header assistant-header">
        {showList ? (
          <button
            type="button"
            className="icon-btn"
            title={t('assistant.back')}
            onClick={() => setShowList(false)}
          >
            <ArrowLeft size={16} />
          </button>
        ) : (
          <span className="accent-icon assistant-mark">
            {thread ? <AgentMark agent={thread.agent} size={16} /> : <Sparkles size={16} />}
          </span>
        )}
        <h3 className="assistant-title" title={thread?.title}>
          {showList ? t('assistant.history') : (thread?.title ?? t('assistant.title'))}
        </h3>
        <span className="assistant-header-actions">
          <button
            type="button"
            className={`icon-btn${showList ? ' active' : ''}`}
            title={t('assistant.history')}
            aria-pressed={showList}
            onClick={() => setShowList((v) => !v)}
          >
            <History size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('assistant.newThread')}
            onClick={() => select(null)}
          >
            <Plus size={16} />
          </button>
          <button type="button" className="icon-btn" title={t('assistant.close')} onClick={onClose}>
            <X size={16} />
          </button>
        </span>
      </header>
      {showList ? (
        <ThreadList path={path} activeId={activeId} onPick={select} />
      ) : thread ? (
        <>
          <ThreadBar path={path} thread={thread} />
          <ThreadView key={thread.id} path={path} thread={thread} />
        </>
      ) : (
        <Welcome onSuggestion={setDraft} />
      )}
      {!showList && <Composer path={path} thread={thread} draft={draft} setDraft={setDraft} />}
    </div>
  );
}

/** Logo de l'agent (marques de Copilot et de Claude, comme dans Réglages › IA). */
function AgentMark({ agent, size = 14 }: { agent: AgentKind; size?: number }) {
  return <AiProviderMark provider={agent === 'claude' ? 'anthropic' : 'copilot'} size={size} />;
}

/* Accueil (nouveau fil) */

const SUGGESTIONS = ['explain', 'tests', 'review', 'readme'] as const;

function Welcome({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  const t = useT();
  const agent = useAssistant((s) => s.agent);
  const isolate = useAssistant((s) => s.isolate);
  const agents = useAssistant((s) => s.agents);
  const name = t(`assistant.agentNames.${agent}`);
  return (
    <div className="assistant-welcome">
      <motion.div
        className="assistant-hero"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      >
        <Sparkles size={28} />
      </motion.div>
      <h4>{t('assistant.welcomeTitle')}</h4>
      <p className="faint">
        {t(isolate ? 'assistant.welcomeIsolated' : 'assistant.welcomeInPlace', { agent: name })}
      </p>
      <div className="assistant-section-title">{t('assistant.suggestionsTitle')}</div>
      <div className="assistant-suggestions">
        {SUGGESTIONS.map((key, i) => (
          <motion.button
            key={key}
            type="button"
            className="assistant-suggestion"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 * i }}
            onClick={() => onSuggestion(t(`assistant.suggestions.${key}`))}
          >
            <ChevronRight size={13} />
            {t(`assistant.suggestions.${key}`)}
          </motion.button>
        ))}
      </div>
      <div className="assistant-section-title">
        {t('assistant.agentsTitle')}
        <button
          type="button"
          className="icon-btn small"
          title={t('assistant.agentsReload')}
          onClick={() => void useAssistant.getState().loadAgents(true)}
        >
          <RefreshCw size={12} />
        </button>
      </div>
      <div className="assistant-agents">
        {(agents ?? []).map((a) => (
          <div key={a.kind} className={`assistant-agent${a.installed ? '' : ' missing'}`}>
            <AgentMark agent={a.kind} size={16} />
            <span className="assistant-agent-name">{t(`assistant.agentNames.${a.kind}`)}</span>
            <span className="faint">
              {!a.installed
                ? t('assistant.agentMissing')
                : a.version
                  ? t('assistant.agentVersion', { version: a.version })
                  : t('assistant.agentInstalled')}
            </span>
          </div>
        ))}
        {agents === null && <Spinner />}
      </div>
      {agents?.some((a) => !a.installed) && (
        <button
          type="button"
          className="btn ghost small assistant-help"
          onClick={() => useHelp.getState().show('assistant')}
        >
          {t('assistant.agentHelp')}
        </button>
      )}
    </div>
  );
}

/* Liste des fils */

function ThreadList({
  path,
  activeId,
  onPick,
}: {
  path: string;
  activeId: string | null;
  onPick: (id: string) => void;
}) {
  const t = useT();
  const threads = useAssistant((s) => s.threads[path]);
  const ref = useRef<HTMLDivElement>(null);
  const list = threads ?? [];
  // Astuce React : `useVirtualizer` ne rend que les lignes visibles, même pour des centaines
  // de fils.
  const virtualizer = useVirtualizer({
    count: list.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 54,
    overscan: 8,
  });
  if (!threads) return <div className="assistant-empty">{<Spinner />}</div>;
  if (!list.length) return <div className="assistant-empty faint">{t('assistant.noThreads')}</div>;
  return (
    <div className="assistant-threads" ref={ref}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const th = list[v.index];
          return (
            <div
              key={th.id}
              className={`assistant-thread-row${th.id === activeId ? ' active' : ''}`}
              style={{ transform: `translateY(${v.start}px)`, height: v.size }}
            >
              <button type="button" className="assistant-thread-open" onClick={() => onPick(th.id)}>
                <AgentMark agent={th.agent} />
                <span className="assistant-thread-text">
                  <span className="assistant-thread-title">{th.title}</span>
                  <span className="assistant-thread-meta faint">
                    {relativeTime(Math.floor(th.updatedAt / 1000))}
                    {th.branch && (
                      <>
                        {' · '}
                        <GitBranch size={11} /> {th.branch}
                      </>
                    )}
                  </span>
                </span>
                {th.busy && <Spinner size={12} />}
              </button>
              <button
                type="button"
                className="icon-btn small assistant-thread-delete"
                title={t('assistant.deleteThread')}
                onClick={() => assistantActions.remove(path, th)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* Fil affiché */

/** Bandeau du fil : branche du worktree, ouverture, arrêt de l'agent, suppression. */
function ThreadBar({ path, thread }: { path: string; thread: AssistantThread }) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="assistant-bar">
      <span className="assistant-bar-place" title={thread.cwd}>
        {thread.branch ? (
          <>
            <GitBranch size={12} /> <span className="mono">{thread.branch}</span>
          </>
        ) : (
          t('assistant.inPlace')
        )}
      </span>
      {thread.costUsd > 0 && (
        <span className="badge">
          {t('assistant.cost', { cost: formatCost(thread.costUsd, locale) })}
        </span>
      )}
      <span className="assistant-bar-actions">
        {thread.worktree && (
          <button
            type="button"
            className="btn ghost small"
            title={thread.worktree}
            onClick={() => void openRepo(thread.worktree!)}
          >
            <FolderOpen size={13} /> {t('assistant.openWorktree')}
          </button>
        )}
        {thread.live && (
          <button
            type="button"
            className="icon-btn small"
            title={t('assistant.stopAgent')}
            onClick={() => void backend.assistantStop(path, thread.id)}
          >
            <Power size={13} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('assistant.deleteThread')}
          onClick={() => assistantActions.remove(path, thread)}
        >
          <Trash2 size={13} />
        </button>
      </span>
    </div>
  );
}

function ThreadView({ path, thread }: { path: string; thread: AssistantThread }) {
  const t = useT();
  const entries = useAssistant((s) => s.transcripts[thread.id]);
  const rules = useLinkRules(path);
  // Éléments inchangés repris d'un rendu à l'autre : leurs lignes (memo) ne bougent pas.
  const previous = useRef<ThreadItem[]>([]);
  const items = useMemo(() => {
    const next = stableItems(entries ?? [], previous.current);
    previous.current = next;
    return next;
  }, [entries]);
  const skills = useMemo(() => skillsByKey(entries ?? []), [entries]);
  const waiting = items.some((i) => i.kind === 'permission' && i.answer === null);
  const busy = thread.busy;
  const onAnswer = useCallback(
    (requestId: string, optionId: string) =>
      void assistantActions.answer(path, thread.id, requestId, optionId),
    [path, thread.id],
  );

  const ref = useRef<HTMLDivElement>(null);
  const count = items.length + (busy ? 1 : 0);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => ref.current,
    estimateSize: () => 72,
    overscan: 6,
    getItemKey: (i) => items[i]?.key ?? 'busy',
  });
  // Défilement collé en bas tant que l'utilisateur ne remonte pas dans le fil.
  const stick = useRef(true);
  const last = items[items.length - 1];
  useLayoutEffect(() => {
    if (stick.current && count > 0) virtualizer.scrollToIndex(count - 1, { align: 'end' });
  }, [count, last, virtualizer]);

  if (!entries) return <div className="assistant-empty">{<Spinner />}</div>;
  return (
    <div
      className="assistant-thread"
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const item = items[v.index];
          return (
            <div
              key={v.key}
              data-index={v.index}
              ref={virtualizer.measureElement}
              className="assistant-item"
              style={{ transform: `translateY(${v.start}px)` }}
            >
              {item ? (
                <ThreadRow
                  item={item}
                  skills={item.kind === 'user' ? skills.get(item.key) : undefined}
                  rules={rules}
                  answerable={thread.live}
                  onAnswer={onAnswer}
                />
              ) : (
                <Working agent={thread.agent} waiting={waiting} />
              )}
            </div>
          );
        })}
      </div>
      {!items.length && !busy && (
        <div className="assistant-empty faint">{t('assistant.noThreads')}</div>
      )}
    </div>
  );
}

/** L'agent travaille (ou attend une réponse) : points animés. */
function Working({ agent, waiting }: { agent: AgentKind; waiting: boolean }) {
  const t = useT();
  const name = t(`assistant.agentShort.${agent}`);
  return (
    <div className={`assistant-working${waiting ? ' waiting' : ''}`}>
      {waiting ? <ShieldQuestion size={14} /> : <Dots />}
      <span>{t(waiting ? 'assistant.waiting' : 'assistant.working', { agent: name })}</span>
    </div>
  );
}

function Dots() {
  return (
    <span className="assistant-dots" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.18 }}
        />
      ))}
    </span>
  );
}

interface RowProps {
  item: ThreadItem;
  skills: string[] | undefined;
  rules: LinkRule[];
  /** Agent lancé : ses autorisations en attente peuvent recevoir une réponse. */
  answerable: boolean;
  onAnswer: (requestId: string, optionId: string) => void;
}

/** Ligne d'un fil. Astuce React : `memo` + props stables, seule la ligne changée se redessine. */
const ThreadRow = memo(function ThreadRow({ item, skills, rules, answerable, onAnswer }: RowProps) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="assistant-user">
          <div className="assistant-bubble">{item.text}</div>
          {skills && (
            <div className="assistant-chips">
              {skills.map((s) => (
                <span key={s} className="assistant-chip">
                  <Puzzle size={11} /> {s}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    case 'message':
      return <Markdown source={item.text} rules={rules} className="assistant-message" />;
    case 'thought':
      return <Thought text={item.text} />;
    case 'tool':
      return <ToolCard item={item} />;
    case 'plan':
      return <Plan item={item} />;
    case 'permission':
      return <Permission item={item} answerable={answerable} onAnswer={onAnswer} />;
    case 'turn':
      return <TurnEnd item={item} />;
    case 'error':
      return <AgentError item={item} />;
  }
});

function Thought({ text }: { text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className={`assistant-thought${open ? ' open' : ''}`}>
      <button type="button" className="assistant-thought-head" onClick={() => setOpen((o) => !o)}>
        <Brain size={13} />
        <span>{t('assistant.thinking')}</span>
        {!open && <span className="assistant-thought-preview">{text.trim()}</span>}
        <ChevronRight size={13} className="assistant-chevron" />
      </button>
      {open && <p className="assistant-thought-text">{text.trim()}</p>}
    </div>
  );
}

const TOOL_ICONS: Record<ToolKind, typeof FileText> = {
  read: FileText,
  edit: FilePen,
  delete: Trash2,
  move: MoveRight,
  search: Search,
  execute: Terminal,
  think: Brain,
  fetch: Globe,
  other: Wrench,
};

function ToolCard({ item }: { item: Extract<ThreadItem, { kind: 'tool' }> }) {
  const t = useT();
  const { tool } = item;
  const [open, setOpen] = useState(false);
  const Icon = TOOL_ICONS[tool.kind ?? 'other'];
  const status = tool.status ?? 'pending';
  const title = tool.title ?? tool.detail ?? tool.id;
  const more = !!(
    tool.diffs?.length ||
    tool.output ||
    (tool.detail && tool.detail !== title && tool.detail.length > 60)
  );
  return (
    <div className={`assistant-tool ${status}`}>
      <button
        type="button"
        className="assistant-tool-head"
        disabled={!more}
        title={more ? t('assistant.showDetails') : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon size={13} className="assistant-tool-icon" />
        <span className="assistant-tool-title">{title}</span>
        {/* Commande, fichier ou motif à côté d'un titre court (« Bash », « Read »…). */}
        {tool.detail && !title.includes(tool.detail) && (
          <span className="assistant-tool-detail mono">{tool.detail}</span>
        )}
        {tool.diffs?.map((d) => (
          <span key={d.path} className="assistant-chip mono">
            {d.path.split(/[\\/]/).pop()}
          </span>
        ))}
        <span className="assistant-tool-status" title={t(`assistant.toolStatus.${status}`)}>
          {status === 'completed' ? (
            <Check size={13} />
          ) : status === 'failed' ? (
            <X size={13} />
          ) : (
            <Spinner size={11} />
          )}
        </span>
        {more && <ChevronRight size={13} className={`assistant-chevron${open ? ' open' : ''}`} />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="assistant-tool-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            {tool.detail && tool.detail !== title && (
              <code className="assistant-detail">{tool.detail}</code>
            )}
            {tool.diffs?.map((d) => (
              <div key={d.path} className="assistant-diff">
                <div className="assistant-diff-path mono">{d.path}</div>
                <TextDiff oldText={d.oldText ?? ''} newText={d.newText} label={d.path} />
              </div>
            ))}
            {tool.output && (
              <>
                <div className="assistant-section-title">{t('assistant.output')}</div>
                <pre className="assistant-output">{clipOutput(tool.output)}</pre>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Plan({ item }: { item: Extract<ThreadItem, { kind: 'plan' }> }) {
  const t = useT();
  return (
    <div className="assistant-plan">
      <div className="assistant-section-title">{t('assistant.plan')}</div>
      <ul>
        {item.entries.map((entry, i) => (
          <li key={i} className={entry.status}>
            {entry.status === 'completed' ? (
              <CheckCircle2 size={13} />
            ) : entry.status === 'in_progress' ? (
              <CircleDot size={13} />
            ) : (
              <Circle size={13} />
            )}
            <span>{entry.content}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Permission({
  item,
  answerable,
  onAnswer,
}: {
  item: Extract<ThreadItem, { kind: 'permission' }>;
  answerable: boolean;
  onAnswer: (requestId: string, optionId: string) => void;
}) {
  const t = useT();
  const { request, answer } = item;
  const pending = answer === null;
  const tone = answer === null ? null : answerTone(answer, request.options);
  return (
    <motion.div
      className={`assistant-permission${pending ? ' pending' : ` ${tone}`}`}
      initial={pending ? { scale: 0.98, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
    >
      <div className="assistant-permission-head">
        <ShieldQuestion size={14} />
        <span className="assistant-permission-label">{t('assistant.permissionTitle')}</span>
        {tone && (
          <span className={`badge assistant-answer ${tone}`}>
            {t(`assistant.answered.${tone}`)}
          </span>
        )}
      </div>
      <div className="assistant-permission-title">{request.title}</div>
      {request.detail &&
        request.detail !== request.title &&
        !request.diffs.some((d) => d.path === request.detail) && (
          <code className="assistant-detail">{request.detail}</code>
        )}
      {/* Une fois répondu, le diff reste dans la carte de l'outil : la carte se replie. */}
      {pending &&
        request.diffs.map((d) => (
          <div key={d.path} className="assistant-diff">
            <div className="assistant-diff-path mono">{d.path}</div>
            <TextDiff oldText={d.oldText ?? ''} newText={d.newText} label={d.path} />
          </div>
        ))}
      {pending && answerable && (
        <div className="assistant-permission-actions">
          {request.options.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`btn small ${optionClass(option)}`}
              title={option.name}
              onClick={() => onAnswer(request.requestId, option.id)}
            >
              {t(`assistant.permission.${option.kind}`)}
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
}

const optionClass = (option: PermissionOption) =>
  option.kind === 'allow_once' ? 'primary' : option.kind === 'allow_always' ? '' : 'ghost';

function TurnEnd({ item }: { item: Extract<ThreadItem, { kind: 'turn' }> }) {
  const t = useT();
  const locale = useLocale();
  const label =
    item.stopReason === 'end_turn'
      ? t('assistant.turnEnded')
      : item.stopReason === 'cancelled'
        ? t('assistant.turnCancelled')
        : t('assistant.turnOther', { reason: item.stopReason });
  return (
    <div className="assistant-turn">
      <span>
        {label}
        {item.costUsd !== null &&
          item.costUsd > 0 &&
          ` · ${t('assistant.cost', { cost: formatCost(item.costUsd, locale) })}`}
      </span>
    </div>
  );
}

function AgentError({ item }: { item: Extract<ThreadItem, { kind: 'error' }> }) {
  const t = useT();
  return (
    <div className="assistant-error">
      <AlertTriangle size={14} />
      <div>
        <div>{t(`assistant.errors.${item.code}`)}</div>
        {item.detail && <pre className="assistant-output">{clipOutput(item.detail, 1500)}</pre>}
      </div>
    </div>
  );
}

/* Zone de saisie */

/** Skills proposées : personnelles (toutes cibles) et celles du dépôt, lues à la demande. */
async function availableSkills(path: string): Promise<{ scope: string; skill: SkillRef }[]> {
  const [personal, files] = await Promise.all([
    backend.personalSkills().catch(() => []),
    backend.aiFiles(path).catch(() => null),
  ]);
  const root = path.replace(/[\\/]+$/, '');
  const repo = (files?.files ?? [])
    .filter((f) => f.kind === 'skill')
    .map((f) => ({
      scope: 'repo',
      skill: {
        name: f.name ?? f.path.split('/').slice(-2, -1)[0] ?? f.path,
        path: `${root}/${f.path}`,
      },
    }));
  return [
    ...repo,
    ...personal.map((s) => ({ scope: s.target as string, skill: { name: s.name, path: s.path } })),
  ];
}

function Composer({
  path,
  thread,
  draft,
  setDraft,
}: {
  path: string;
  thread: AssistantThread | undefined;
  draft: string;
  setDraft: (text: string) => void;
}) {
  const t = useT();
  const agents = useAssistant((s) => s.agents);
  const chosen = useAssistant((s) => s.agent);
  const isolate = useAssistant((s) => s.isolate);
  const [skills, setSkills] = useState<SkillRef[]>([]);
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const agent = thread?.agent ?? chosen;
  const name = t(`assistant.agentShort.${agent}`);
  const busy = !!thread?.busy;

  // Hauteur suivant le texte (jusqu'à une limite, puis défilement).
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);
  // Suggestion choisie, nouveau fil : la saisie reprend le focus.
  useEffect(() => {
    area.current?.focus();
  }, [thread?.id]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || sending || busy) return;
    setSending(true);
    const ok = thread
      ? await assistantActions.send(path, thread.id, text, skills)
      : !!(await assistantActions.start(path, agent, text, skills, isolate));
    setSending(false);
    if (ok) {
      setDraft('');
      setSkills([]);
    }
  };

  const pickSkill = async (button: HTMLElement) => {
    let list: { scope: string; skill: SkillRef }[];
    try {
      list = await availableSkills(path);
    } catch (error) {
      notify.error(t('assistant.addSkill'), error, { path });
      return;
    }
    if (!list.length) {
      notify.info(t('assistant.noSkills'), undefined, { path });
      return;
    }
    const items: MenuItem[] = [];
    for (const scope of ['repo', 'claude', 'copilot', 'agents']) {
      const group = list.filter((s) => s.scope === scope);
      if (!group.length) continue;
      items.push(`#${t(`assistant.skillScope.${scope as 'repo'}`)}`);
      for (const { skill } of group) {
        const taken = skills.some((s) => s.path === skill.path);
        items.push({
          label: skill.name,
          icon: taken ? <Check size={14} /> : <Puzzle size={14} />,
          onClick: () =>
            setSkills((current) =>
              taken ? current.filter((s) => s.path !== skill.path) : [...current, skill],
            ),
        });
      }
    }
    openMenuBelow(button, items);
  };

  const agentOptions = useMemo(
    () =>
      (['copilot', 'claude'] as const).map((kind) => {
        const status = agents?.find((a) => a.kind === kind);
        return {
          value: kind,
          label: t(`assistant.agentShort.${kind}`),
          icon: <AgentMark agent={kind} />,
          hint: status && !status.installed ? t('assistant.agentMissing') : undefined,
          disabled: !!status && !status.installed,
        };
      }),
    [agents, t],
  );

  return (
    <div className="assistant-composer">
      {skills.length > 0 && (
        <div className="assistant-chips">
          {skills.map((s) => (
            <button
              key={s.path}
              type="button"
              className="assistant-chip removable"
              title={t('assistant.removeSkill', { name: s.name })}
              onClick={() => setSkills((c) => c.filter((x) => x.path !== s.path))}
            >
              <Puzzle size={11} /> {s.name} <X size={11} />
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={area}
        className="assistant-input"
        rows={2}
        value={draft}
        placeholder={t(thread ? 'assistant.placeholderFollowUp' : 'assistant.placeholder', {
          agent: name,
        })}
        title={t('assistant.sendHint')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="assistant-controls">
        {!thread && (
          <>
            <Select
              value={chosen}
              options={agentOptions}
              aria-label={t('assistant.agent')}
              className="assistant-agent-select"
              onChange={(value) => useAssistant.getState().setAgent(value)}
            />
            <label className="assistant-toggle" title={t('assistant.worktreeTitle')}>
              <input
                type="checkbox"
                checked={isolate}
                onChange={(e) => useAssistant.getState().setIsolate(e.target.checked)}
              />
              <GitBranch size={13} />
              {t('assistant.worktree')}
            </label>
          </>
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('assistant.addSkill')}
          onClick={(e) => void pickSkill(e.currentTarget)}
        >
          <Puzzle size={15} />
        </button>
        <span className="spacer" />
        {busy ? (
          <button
            type="button"
            className="assistant-send stop"
            title={t('assistant.stop')}
            onClick={() => thread && void backend.assistantCancel(thread.id)}
          >
            <Square size={13} />
          </button>
        ) : (
          <button
            type="button"
            className="assistant-send"
            title={`${t('assistant.send')} — ${t('assistant.sendHint')}`}
            disabled={!draft.trim() || sending}
            onClick={() => void submit()}
          >
            {sending ? <Spinner size={13} /> : <ArrowUp size={15} />}
          </button>
        )}
      </div>
    </div>
  );
}
