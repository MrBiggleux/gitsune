import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  ExternalLink,
  FileDiff,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  ListFilter,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT, type MessageKey } from '../../../i18n';
import { describeError } from '../../../i18n/errors';
import { openLink } from '../../../lib/openLink';
import { commentableLines, lineKey } from '../../../lib/prReview';
import type { PrDetail, PrThread, ReviewEvent, ReviewState } from '../../../lib/types';
import { useAiEnabled, withAi } from '../../../store/assist';
import { usePrReview, usePrReviewData, type PrReviewData } from '../../../store/prReview';
import { useRepos } from '../../../store/repos';
import { useLinkRules } from '../../LinkedText';
import { Markdown } from '../../Markdown';
import { SpellField } from '../../SpellField';
import { Avatar, Empty, Segmented, Spinner } from '../../ui';
import { PrFilesPane, type FocusLine } from './PrFilesPane';
import { CommentBlock, CommentEditor, FindingCard, PendingCard, ThreadCard } from './ReviewParts';

type Tab = 'conversation' | 'files';

const DECISION: Record<ReviewState, { key: MessageKey; tone: string }> = {
  approved: { key: 'repo.prs.review.approved', tone: 'ok' },
  'changes-requested': { key: 'repo.prs.review.changesRequested', tone: 'error' },
  'review-required': { key: 'repo.prs.review.required', tone: 'warn' },
  commented: { key: 'repo.prs.review.commented', tone: 'info' },
  none: { key: 'repo.prs.review.none', tone: '' },
};

/**
 * Relecture d'une pull request : conversation (description, commentaires, revues, fils),
 * fichiers modifiés avec commentaires de ligne, revue de l'IA, et « Terminer la revue »
 * (commenter, approuver ou demander des changements, avec les commentaires en attente).
 */
export function PrReview({ path, number }: { path: string; number: number }) {
  const t = useT();
  const data = usePrReviewData(path, number);
  const { detail, loading, error, pending, ai } = data;
  const aiEnabled = useAiEnabled();
  const [tab, setTab] = useState<Tab>('conversation');
  const [unresolvedOnly, setUnresolvedOnly] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [focus, setFocus] = useState<FocusLine | null>(null);
  const store = usePrReview.getState();

  // Lecture à l'ouverture (le store met à jour l'affichage quand la réponse arrive).
  useEffect(() => {
    void usePrReview.getState().load(path, number);
  }, [path, number]);

  const back = () => useRepos.getState().setView(path, { kind: 'prs' });
  const findings = useMemo(
    () => (ai.review?.findings ?? []).filter((f) => !ai.handled.includes(f.id)),
    [ai.review, ai.handled],
  );
  const unresolved = detail?.threads.filter((th) => !th.resolved).length ?? 0;
  const locate = (thread: PrThread) => {
    if (thread.line === null) return;
    setTab('files');
    setFocus({ path: thread.path, side: thread.side, line: thread.line, nonce: Date.now() });
  };
  const runAi = () =>
    void withAi(() => {
      setTab('files');
      void store.runAi(path, number);
    });

  if (!detail) {
    return (
      <div className="prs pr-review">
        <div className="prs-header">
          <BackButton onClick={back} />
          <GitPullRequest size={16} className="accent-icon" />
          <h3>{t('review.title', { number })}</h3>
        </div>
        {error ? (
          <Empty icon={<CircleAlert size={40} />} title={t('review.loadFailed')}>
            {describeError(error, t)}
            <div className="row-gap">
              <button type="button" className="btn" onClick={() => void store.load(path, number)}>
                <RefreshCw size={14} /> {t('review.retry')}
              </button>
            </div>
          </Empty>
        ) : (
          <div className="details-loading">
            <Spinner />
          </div>
        )}
      </div>
    );
  }

  const decision = DECISION[detail.review];
  return (
    <div className="prs pr-review">
      <div className="prs-header">
        <BackButton onClick={back} />
        <PrStateIcon detail={detail} />
        <h3 className="review-title ellipsis" title={detail.title}>
          {detail.title} <span className="faint">#{detail.number}</span>
        </h3>
        <span className={`badge ${decision.tone}`}>{t(decision.key)}</span>
        <span className="grow" />
        {aiEnabled &&
          (ai.running ? (
            <button
              type="button"
              className="btn small review-ai-running"
              onClick={() => store.cancelAi(path, number)}
              title={t('review.ai.cancel')}
            >
              <Spinner size={12} /> {t('review.ai.running')} <Square size={11} />
            </button>
          ) : (
            <button type="button" className="btn small review-ai-btn" onClick={runAi}>
              <Sparkles size={14} /> {t('review.ai.run')}
            </button>
          ))}
        <button
          type="button"
          className="icon-btn"
          title={t('review.openOnHost')}
          onClick={() => void openLink(detail.url)}
        >
          <ExternalLink size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('review.refresh')}
          disabled={loading}
          onClick={() => void store.load(path, number)}
        >
          {loading ? <Spinner /> : <RefreshCw size={15} />}
        </button>
        {detail.state === 'open' && (
          <div className="review-submit-anchor">
            <button
              type="button"
              className="btn primary"
              aria-expanded={submitOpen}
              onClick={() => setSubmitOpen(!submitOpen)}
            >
              <Send size={14} /> {t('review.finish')}
              {pending.length > 0 && <span className="review-pending-count">{pending.length}</span>}
            </button>
            <AnimatePresence>
              {submitOpen && (
                <SubmitPanel
                  path={path}
                  detail={detail}
                  data={data}
                  onClose={() => setSubmitOpen(false)}
                />
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
      <div className="review-subheader">
        <Avatar name={detail.author} url={detail.authorAvatar} size={18} />
        <span>{detail.author}</span>
        <span className="pr-branches mono">
          {detail.sourceBranch} <ArrowRight size={11} /> {detail.targetBranch}
        </span>
        <span className="grow" />
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'conversation',
              label: (
                <span className="seg-label">
                  <MessagesSquare size={13} /> {t('review.tabs.conversation')}
                  <span className="review-tab-count">
                    {detail.events.length + detail.threads.length}
                  </span>
                </span>
              ),
            },
            {
              value: 'files',
              label: (
                <span className="seg-label">
                  <FileDiff size={13} /> {t('review.tabs.files')}
                  <span className="review-tab-count">{detail.files.length}</span>
                </span>
              ),
            },
          ]}
        />
        <button
          type="button"
          className={`btn small ghost${unresolvedOnly ? ' active' : ''}`}
          aria-pressed={unresolvedOnly}
          title={t('review.unresolvedOnlyTitle')}
          onClick={() => setUnresolvedOnly(!unresolvedOnly)}
        >
          <ListFilter size={13} /> {t('review.unresolved', { count: unresolved })}
        </button>
      </div>
      {detail.truncated && <div className="board-note">{t('review.truncated')}</div>}
      {detail.missingCommits && <div className="board-note">{t('review.missingCommits')}</div>}
      <AiBanner path={path} detail={detail} data={data} />
      {tab === 'conversation' ? (
        <Conversation
          path={path}
          detail={detail}
          unresolvedOnly={unresolvedOnly}
          pending={pending}
          onLocate={locate}
        />
      ) : (
        <PrFilesPane
          path={path}
          detail={detail}
          pending={pending}
          findings={findings}
          unresolvedOnly={unresolvedOnly}
          focus={focus}
        />
      )}
    </div>
  );
}

const BackButton = ({ onClick }: { onClick: () => void }) => {
  const t = useT();
  return (
    <button type="button" className="icon-btn" title={t('review.back')} onClick={onClick}>
      <ArrowLeft size={17} />
    </button>
  );
};

function PrStateIcon({ detail }: { detail: PrDetail }) {
  const state = detail.state !== 'open' ? detail.state : detail.draft ? 'draft' : 'open';
  return (
    <span className={`pr-state ${state}`}>
      {state === 'merged' ? (
        <GitMerge size={17} />
      ) : state === 'closed' ? (
        <GitPullRequestClosed size={17} />
      ) : state === 'draft' ? (
        <GitPullRequestDraft size={17} />
      ) : (
        <GitPullRequest size={17} />
      )}
    </span>
  );
}

/**
 * Bandeau de la revue de l'IA : avancement, synthèse, remarques hors du diff (générales),
 * fichiers seulement résumés.
 */
function AiBanner({ path, detail, data }: { path: string; detail: PrDetail; data: PrReviewData }) {
  const t = useT();
  const rules = useLinkRules(path);
  const { ai } = data;
  const commentable = useMemo(() => commentableLines(detail.files), [detail.files]);
  // Replié : une ligne, pour laisser la place au diff.
  const [folded, setFolded] = useState(false);
  if (ai.running)
    return (
      <div className="review-ai-banner running">
        <Sparkles size={15} className="review-ai-icon" />
        <span>{t('review.ai.reading')}</span>
        <span className="review-ai-progress">
          <span style={{ width: `${Math.min(95, 5 + ai.received / 40)}%` }} />
        </span>
      </div>
    );
  if (!ai.review && !ai.raw) return null;
  const general = (ai.review?.findings ?? []).filter(
    (f) =>
      !ai.handled.includes(f.id) &&
      !(f.path && f.line && commentable.has(lineKey(f.path, f.side, f.line))),
  );
  const inDiff = (ai.review?.findings ?? []).filter(
    (f) => !ai.handled.includes(f.id) && !general.includes(f),
  ).length;
  return (
    <motion.div
      className={`review-ai-banner${folded ? ' folded' : ''}`}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div className="review-ai-summary">
        <Sparkles size={15} className="review-ai-icon" />
        <div className="grow">
          {ai.review ? (
            <>
              {ai.review.summary && !folded && (
                <Markdown
                  className="review-comment-body"
                  source={ai.review.summary}
                  rules={rules}
                />
              )}
              <span className="faint">
                {ai.review.findings.length
                  ? t('review.ai.count', { count: inDiff, general: general.length })
                  : t('review.ai.nothing')}
              </span>
            </>
          ) : (
            <Markdown className="review-comment-body" source={ai.raw ?? ''} rules={rules} />
          )}
          {ai.truncated.length > 0 && !folded && (
            <div className="faint">
              {t('review.ai.truncated', { files: ai.truncated.join(', ') })}
            </div>
          )}
        </div>
        <button
          type="button"
          className="icon-btn small"
          title={t(folded ? 'review.ai.unfold' : 'review.ai.fold')}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>
      {!folded &&
        general.map((finding) => (
          <FindingCard
            key={finding.id}
            path={path}
            number={detail.number}
            finding={finding}
            located={false}
          />
        ))}
    </motion.div>
  );
}

/** Conversation : description, commentaires, revues et fils, puis un commentaire général. */
function Conversation({
  path,
  detail,
  unresolvedOnly,
  pending,
  onLocate,
}: {
  path: string;
  detail: PrDetail;
  unresolvedOnly: boolean;
  pending: PrReviewData['pending'];
  onLocate: (thread: PrThread) => void;
}) {
  const t = useT();
  const rules = useLinkRules(path);
  const [busy, setBusy] = useState(false);
  const [composerKey, setComposerKey] = useState(0);
  // Événements et fils mêlés, dans l'ordre chronologique (un fil : son premier commentaire).
  const items = useMemo(() => {
    const threads = (unresolvedOnly ? detail.threads.filter((th) => !th.resolved) : detail.threads)
      .filter((th) => th.comments.length)
      .map((thread) => ({ at: thread.comments[0].createdAt, thread, event: null }));
    const events = unresolvedOnly
      ? []
      : detail.events.map((event) => ({ at: event.createdAt, thread: null, event }));
    return [...events, ...threads].sort((a, b) => a.at - b.at);
  }, [detail.threads, detail.events, unresolvedOnly]);

  return (
    <div className="review-conversation">
      <div className="review-description">
        <div className="review-comment-head">
          <Avatar name={detail.author} url={detail.authorAvatar} size={22} />
          <strong>{detail.author}</strong>
          <span className="faint">{t('review.description')}</span>
        </div>
        {detail.body.trim() ? (
          <Markdown className="review-comment-body" source={detail.body} rules={rules} />
        ) : (
          <p className="faint">{t('review.noDescription')}</p>
        )}
      </div>
      {items.map(({ thread, event }) =>
        thread ? (
          <ThreadCard
            key={thread.id}
            path={path}
            number={detail.number}
            thread={thread}
            canResolve={detail.features.resolveThreads}
            showLocation
            onLocate={onLocate}
          />
        ) : event ? (
          <div key={event.id} className={`review-event ${event.kind}`}>
            {event.kind === 'review' && event.state && (
              <div className={`review-event-decision ${DECISION[event.state].tone}`}>
                {event.state === 'approved' ? (
                  <Check size={13} strokeWidth={3} />
                ) : event.state === 'changes-requested' ? (
                  <X size={13} strokeWidth={3} />
                ) : (
                  <MessageSquare size={13} />
                )}
                {t(
                  `review.event.${event.state === 'approved' ? 'approved' : event.state === 'changes-requested' ? 'changes' : 'commented'}`,
                  {
                    name: event.author,
                  },
                )}
              </div>
            )}
            {(event.kind === 'comment' || event.body.trim()) && (
              <CommentBlock path={path} comment={event} />
            )}
          </div>
        ) : null,
      )}
      {pending.length > 0 && (
        <div className="review-pending-list">
          <div className="faint">{t('review.pending.title', { count: pending.length })}</div>
          {pending.map((c) => (
            <PendingCard key={c.id} path={path} number={detail.number} comment={c} showLocation />
          ))}
        </div>
      )}
      <div className="review-conversation-composer">
        <CommentEditor
          key={composerKey}
          autoFocus={false}
          placeholder={t('review.commentPlaceholder')}
          submitLabel={t('review.comment')}
          busy={busy}
          onSubmit={async (text) => {
            setBusy(true);
            const ok = await usePrReview.getState().comment(path, detail.number, text);
            setBusy(false);
            // Nouvelle clé : la zone de saisie repart vide.
            if (ok) setComposerKey((k) => k + 1);
          }}
        />
      </div>
    </div>
  );
}

const EVENTS: { value: ReviewEvent; title: MessageKey; desc: MessageKey }[] = [
  { value: 'comment', title: 'review.submit.comment', desc: 'review.submit.commentDesc' },
  { value: 'approve', title: 'review.submit.approve', desc: 'review.submit.approveDesc' },
  {
    value: 'request-changes',
    title: 'review.submit.requestChanges',
    desc: 'review.submit.requestChangesDesc',
  },
];

/**
 * « Terminer la revue » : synthèse (reprise de l'IA possible), décision, envoi des
 * commentaires en attente. Approuver ou refuser sa propre PR n'est pas proposé.
 */
function SubmitPanel({
  path,
  detail,
  data,
  onClose,
}: {
  path: string;
  detail: PrDetail;
  data: PrReviewData;
  onClose: () => void;
}) {
  const t = useT();
  const [body, setBody] = useState('');
  const [event, setEvent] = useState<ReviewEvent>('comment');
  const panel = useRef<HTMLDivElement>(null);
  const allowed = (value: ReviewEvent) =>
    value === 'comment' ||
    (value === 'approve' ? detail.features.approve : detail.features.requestChanges);
  // Décision que l'hébergeur ne propose pas (GitLab : pas de demande de changements par
  // l'API) : masquée ; refusée parce que c'est sa propre PR : grisée, avec l'explication.
  const offered = EVENTS.filter((option) => allowed(option.value) || detail.viewerIsAuthor);
  const valid =
    event === 'request-changes'
      ? !!body.trim()
      : event === 'comment'
        ? !!body.trim() || data.pending.length > 0
        : true;
  const submit = async () => {
    if (!valid || data.submitting) return;
    const ok = await usePrReview.getState().submit(path, detail.number, event, body.trim());
    if (ok) onClose();
  };

  // Clic en dehors ou Échap : fermeture (le texte saisi est perdu, pas les commentaires).
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (panel.current && !panel.current.parentElement?.contains(e.target as Node)) onClose();
    };
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [onClose]);

  return (
    <motion.div
      ref={panel}
      className="review-submit"
      initial={{ opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: 0.14 }}
      role="dialog"
      aria-label={t('review.finish')}
    >
      <h4>{t('review.finish')}</h4>
      <SpellField
        multiline
        rows={4}
        autoFocus
        className="input"
        value={body}
        onChange={setBody}
        placeholder={t('review.submit.placeholder')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      {data.ai.review?.summary && !body.includes(data.ai.review.summary) && (
        <button
          type="button"
          className="btn small ghost review-use-summary"
          onClick={() =>
            setBody((b) =>
              b.trim() ? `${b.trim()}\n\n${data.ai.review!.summary}` : data.ai.review!.summary,
            )
          }
        >
          <Sparkles size={13} /> {t('review.submit.useAiSummary')}
        </button>
      )}
      <div className="review-events" role="radiogroup">
        {offered.map((option) => {
          const ok = allowed(option.value);
          return (
            <label
              key={option.value}
              className={`review-event-option ${option.value}${event === option.value ? ' selected' : ''}${ok ? '' : ' disabled'}`}
              title={ok ? undefined : t('review.submit.ownPr')}
            >
              <input
                type="radio"
                name="review-event"
                checked={event === option.value}
                disabled={!ok}
                onChange={() => setEvent(option.value)}
              />
              <span>
                <strong>{t(option.title)}</strong>
                <span className="faint">{t(option.desc)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {detail.viewerIsAuthor && <p className="faint review-own">{t('review.submit.ownPr')}</p>}
      <div className="review-submit-actions">
        <span className="faint">
          {data.pending.length
            ? t('review.submit.pending', { count: data.pending.length })
            : t('review.submit.noPending')}
        </span>
        <span className="grow" />
        <button type="button" className="btn small ghost" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!valid || data.submitting}
          title={
            event === 'request-changes' && !body.trim()
              ? t('review.submit.bodyRequired')
              : undefined
          }
          onClick={() => void submit()}
        >
          {data.submitting ? <Spinner size={12} /> : <Send size={13} />} {t('review.submit.send')}
        </button>
      </div>
    </motion.div>
  );
}
