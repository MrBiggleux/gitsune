import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCheck,
  ChevronRight,
  CircleDashed,
  ExternalLink,
  FileCode2,
  History,
  MessageSquarePlus,
  Pencil,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { memo, useState } from 'react';
import { useT, type MessageKey } from '../../../i18n';
import { formatTime } from '../../../lib/format';
import { openLink } from '../../../lib/openLink';
import { lineLabel, type AiFinding, type FindingSeverity } from '../../../lib/prReview';
import type { PrComment, PrThread } from '../../../lib/types';
import { usePrReview, type PendingComment } from '../../../store/prReview';
import { useSettings } from '../../../store/settings';
import { useLinkRules } from '../../LinkedText';
import { Markdown } from '../../Markdown';
import { SpellField } from '../../SpellField';
import { Avatar, Spinner } from '../../ui';

/** Commentaire d'un fil ou de la conversation : avatar, auteur, date, texte Markdown. */
export const CommentBlock = memo(function CommentBlock({
  path,
  comment,
}: {
  path: string;
  comment: Pick<PrComment, 'author' | 'authorAvatar' | 'body' | 'createdAt' | 'url'>;
}) {
  const rules = useLinkRules(path);
  const relative = useSettings((s) => s.relativeDates);
  return (
    <div className="review-comment">
      <Avatar name={comment.author} url={comment.authorAvatar} size={22} />
      <div className="review-comment-main">
        <div className="review-comment-head">
          <strong>{comment.author}</strong>
          <span className="faint">{formatTime(comment.createdAt, relative)}</span>
        </div>
        <Markdown className="review-comment-body" source={comment.body} rules={rules} />
      </div>
    </div>
  );
});

/**
 * Zone de saisie d'un commentaire (correcteur orthographique) : Ctrl+Entrée valide,
 * Échap annule.
 */
export function CommentEditor({
  initial = '',
  placeholder,
  submitLabel,
  busy,
  autoFocus = true,
  onSubmit,
  onCancel,
}: {
  initial?: string;
  placeholder: string;
  submitLabel: string;
  busy?: boolean;
  autoFocus?: boolean;
  onSubmit: (text: string) => void | Promise<unknown>;
  onCancel?: () => void;
}) {
  const t = useT();
  const [text, setText] = useState(initial);
  const submit = () => {
    if (text.trim() && !busy) void onSubmit(text.trim());
  };
  return (
    <div className="review-editor">
      <SpellField
        multiline
        rows={3}
        autoFocus={autoFocus}
        className="input"
        value={text}
        placeholder={placeholder}
        onChange={setText}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape' && onCancel) {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="review-editor-actions">
        <span className="faint review-editor-hint">{t('review.editorHint')}</span>
        <span className="grow" />
        {busy && <Spinner />}
        {onCancel && (
          <button type="button" className="btn small ghost" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        )}
        <button
          type="button"
          className="btn small primary"
          disabled={!text.trim() || busy}
          onClick={submit}
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * Fil de discussion : commentaires, réponse, résolution. Un fil résolu est replié (son
 * premier commentaire en aperçu) ; `showLocation` : fichier et ligne en tête (conversation).
 */
export const ThreadCard = memo(function ThreadCard({
  path,
  number,
  thread,
  canResolve,
  showLocation,
  onLocate,
}: {
  path: string;
  number: number;
  thread: PrThread;
  canResolve: boolean;
  showLocation?: boolean;
  onLocate?: (thread: PrThread) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(!thread.resolved);
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const store = usePrReview.getState();
  const first = thread.comments[0];
  const reply = async (text: string) => {
    setBusy(true);
    const ok = await store.reply(path, number, thread.id, text);
    setBusy(false);
    if (ok) setReplying(false);
  };
  return (
    <div className={`review-thread${thread.resolved ? ' resolved' : ''}`}>
      <button
        type="button"
        className="review-thread-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight size={13} className="review-chevron" />
        {showLocation && thread.path && (
          <span className="review-thread-where mono">
            <FileCode2 size={12} /> {thread.path} ·{' '}
            {lineLabel(t, thread.line ?? thread.originalLine, thread.startLine, thread.side)}
          </span>
        )}
        {!open && first && (
          <span className="review-thread-preview ellipsis">
            <strong>{first.author}</strong> {first.body}
          </span>
        )}
        <span className="grow" />
        {thread.outdated && (
          <span className="badge warn" title={t('review.thread.outdatedTitle')}>
            <History size={11} /> {t('review.thread.outdated')}
          </span>
        )}
        {thread.resolved ? (
          <span className="badge ok">
            <CheckCheck size={11} /> {t('review.thread.resolved')}
          </span>
        ) : (
          <span className="badge">
            {t('review.thread.comments', { count: thread.comments.length })}
          </span>
        )}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="review-thread-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            {thread.comments.map((c) => (
              <CommentBlock key={c.id} path={path} comment={c} />
            ))}
            {replying ? (
              <CommentEditor
                placeholder={t('review.thread.replyPlaceholder')}
                submitLabel={t('review.thread.reply')}
                busy={busy}
                onSubmit={reply}
                onCancel={() => setReplying(false)}
              />
            ) : (
              <div className="review-thread-actions">
                {thread.canReply && (
                  <button
                    type="button"
                    className="btn small ghost review-reply-btn"
                    onClick={() => setReplying(true)}
                  >
                    <MessageSquarePlus size={13} /> {t('review.thread.reply')}
                  </button>
                )}
                <span className="grow" />
                {showLocation && onLocate && thread.path && thread.line !== null && (
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => onLocate(thread)}
                  >
                    <FileCode2 size={13} /> {t('review.thread.locate')}
                  </button>
                )}
                {first?.url && (
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t('review.openOnHost')}
                    onClick={() => void openLink(first.url!)}
                  >
                    <ExternalLink size={13} />
                  </button>
                )}
                {canResolve && thread.canResolve && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      if (!thread.resolved) setOpen(false);
                      void store.resolve(path, number, thread.id, !thread.resolved);
                    }}
                  >
                    {thread.resolved ? (
                      <>
                        <Undo2 size={13} /> {t('review.thread.unresolve')}
                      </>
                    ) : (
                      <>
                        <CheckCheck size={13} /> {t('review.thread.resolve')}
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

/** Commentaire en attente : envoyé avec la revue, modifiable et supprimable d'ici là. */
export const PendingCard = memo(function PendingCard({
  path,
  number,
  comment,
  showLocation,
}: {
  path: string;
  number: number;
  comment: PendingComment;
  showLocation?: boolean;
}) {
  const t = useT();
  const rules = useLinkRules(path);
  const [editing, setEditing] = useState(false);
  const store = usePrReview.getState();
  return (
    <motion.div
      className="review-pending"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="review-pending-head">
        <span className="badge warn">
          <CircleDashed size={11} /> {t('review.pending.badge')}
        </span>
        {comment.finding && (
          <span className="badge ai" title={t('review.pending.fromAi')}>
            <Sparkles size={11} /> {t('review.ai.short')}
          </span>
        )}
        {showLocation && (
          <span className="mono faint ellipsis">
            {comment.path} · {lineLabel(t, comment.line, comment.startLine, comment.side)}
          </span>
        )}
        <span className="grow" />
        {!editing && (
          <>
            <button
              type="button"
              className="icon-btn small"
              title={t('review.pending.edit')}
              onClick={() => setEditing(true)}
            >
              <Pencil size={13} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              title={t('review.pending.remove')}
              onClick={() => store.removePending(path, number, comment.id)}
            >
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>
      {editing ? (
        <CommentEditor
          initial={comment.body}
          placeholder={t('review.composer.placeholder')}
          submitLabel={t('common.save')}
          onSubmit={(text) => {
            store.updatePending(path, number, comment.id, text);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <Markdown className="review-comment-body" source={comment.body} rules={rules} />
      )}
    </motion.div>
  );
});

const SEVERITY: Record<FindingSeverity, { key: MessageKey; tone: string }> = {
  blocking: { key: 'review.ai.severity.blocking', tone: 'error' },
  warning: { key: 'review.ai.severity.warning', tone: 'warn' },
  suggestion: { key: 'review.ai.severity.suggestion', tone: 'info' },
};

/** Remarque de l'IA : à reprendre dans sa revue (modifiable ensuite) ou à écarter. */
export const FindingCard = memo(function FindingCard({
  path,
  number,
  finding,
  located,
}: {
  path: string;
  number: number;
  finding: AiFinding;
  /** Rattachée à une ligne du diff (sinon : remarque générale, à reprendre à la main). */
  located: boolean;
}) {
  const t = useT();
  const rules = useLinkRules(path);
  const severity = SEVERITY[finding.severity];
  const store = usePrReview.getState();
  return (
    <motion.div
      className={`review-finding ${severity.tone}`}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <div className="review-finding-head">
        <Sparkles size={13} className="review-ai-icon" />
        <span className={`badge ${severity.tone}`}>{t(severity.key)}</span>
        {!located && finding.path && (
          <span className="mono faint ellipsis">
            {finding.path}
            {finding.line ? ` · ${lineLabel(t, finding.line, null, finding.side)}` : ''}
          </span>
        )}
        <span className="grow" />
        {located && (
          <button
            type="button"
            className="btn small primary"
            onClick={() => store.acceptFinding(path, number, finding)}
          >
            <MessageSquarePlus size={13} /> {t('review.ai.accept')}
          </button>
        )}
        <button
          type="button"
          className="btn small ghost"
          onClick={() => store.dismissFinding(path, number, finding.id)}
        >
          {t('review.ai.dismiss')}
        </button>
      </div>
      <Markdown className="review-comment-body" source={finding.body} rules={rules} />
    </motion.div>
  );
});
