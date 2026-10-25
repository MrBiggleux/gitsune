import { GitBranch, RotateCcw, ScanSearch, Square } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useT } from '../../i18n';
import {
  branchKey,
  explainBranch,
  reviewKey,
  reviewStaged,
  stopAnswer,
  useAnswers,
} from '../../store/assist';
import { useRepos } from '../../store/repos';
import { useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';

/**
 * Dialogue d'une réponse de l'IA en Markdown, au fil de l'eau : lancée à l'ouverture si ce
 * qui est analysé a changé depuis la dernière (`signature`), relançable, interruptible.
 */
function AiAnswerDialog({
  open,
  onClose,
  path,
  title,
  icon,
  subtitle,
  note,
  answerKey,
  signature,
  canRun,
  run,
  waiting,
  again,
  truncated,
}: {
  open: boolean;
  onClose: () => void;
  path: string;
  title: string;
  icon: ReactNode;
  subtitle: string;
  note: string;
  answerKey: string;
  signature: string;
  canRun: boolean;
  run: () => void;
  waiting: string;
  /** Libellé du bouton qui relance la demande. */
  again: string;
  truncated: (files: string[]) => string;
}) {
  const t = useT();
  const answer = useAnswers((s) => s.items[answerKey]);
  const rules = useLinkRules(path);
  const stale = !answer || answer.signature !== signature;

  // Ouverture : demande lancée si l'analysé a changé depuis la dernière (ou s'il n'y en a pas).
  useEffect(() => {
    if (canRun && stale && !answer?.opId) run();
    // Une fois à l'ouverture : « à nouveau » relance ensuite à la demande.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const running = !!answer?.opId;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      icon={icon}
      width={680}
      resizable="ai-answer"
      className="ai-review-dialog"
      footer={
        <>
          <span className="faint grow ai-review-note">{note}</span>
          {running ? (
            <button type="button" className="btn" onClick={() => stopAnswer(answerKey)}>
              <Square size={11} /> {t('assist.review.stop')}
            </button>
          ) : (
            <button type="button" className="btn" disabled={!canRun} onClick={run}>
              <RotateCcw size={14} /> {again}
            </button>
          )}
          <button type="button" className="btn primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      <p className="faint ai-review-subtitle">{subtitle}</p>
      {answer?.text ? (
        <Markdown className="ai-review-body" source={answer.text} rules={rules} />
      ) : (
        running && (
          <p className="faint ai-review-wait">
            <Spinner size={13} /> {waiting}
          </p>
        )
      )}
      {answer && !running && answer.truncated.length > 0 && (
        <p className="faint ai-review-truncated">{truncated(answer.truncated)}</p>
      )}
    </Modal>
  );
}

/**
 * Revue du diff indexé par l'IA, avant le commit. La dernière revue d'un dépôt est gardée
 * tant que l'index ne change pas.
 */
export function AiReviewDialog({ dialog, open, onClose }: DialogProps<'ai-review'>) {
  const t = useT();
  const { path } = dialog;
  const staged = useRepos((s) => s.repos[path]?.status?.staged);
  // Signature de l'index : fichiers et comptes de lignes (une retouche indexée la change).
  const signature = useMemo(
    () => (staged ?? []).map((f) => `${f.path}:${f.additions}:${f.deletions}`).join('|'),
    [staged],
  );
  const count = staged?.length ?? 0;
  return (
    <AiAnswerDialog
      open={open}
      onClose={onClose}
      path={path}
      title={t('assist.review.title')}
      icon={<ScanSearch size={18} />}
      subtitle={count ? t('assist.review.subtitle', { count }) : t('assist.review.nothingStaged')}
      note={t('assist.review.note')}
      answerKey={reviewKey(path)}
      signature={signature}
      canRun={count > 0}
      run={() => void reviewStaged(path, signature)}
      waiting={t('assist.review.writing')}
      again={t('assist.review.again')}
      truncated={(files) =>
        t('assist.review.truncated', { count: files.length, files: files.join(', ') })
      }
    />
  );
}

/**
 * Explication d'une branche par l'IA : ce qu'elle apporte par rapport à sa base (branche
 * principale), d'après ses commits et le diff depuis l'ancêtre commun.
 */
export function AiBranchDialog({ dialog, open, onClose }: DialogProps<'ai-branch'>) {
  const t = useT();
  const { path, branch, base } = dialog;
  // Signature : pointes de la branche et de sa base (un nouveau commit refait l'explication).
  const refs = useRepos((s) => s.repos[path]?.refs);
  const tip = (name: string | null) =>
    name ? (refs?.find((r) => r.shorthand === name)?.target ?? name) : '';
  const signature = `${tip(branch)}|${tip(base)}`;
  return (
    <AiAnswerDialog
      open={open}
      onClose={onClose}
      path={path}
      title={t('assist.branch.title', { branch })}
      icon={<GitBranch size={18} />}
      subtitle={base ? t('assist.branch.subtitle', { base }) : t('assist.branch.noBase')}
      note={t('assist.branch.note')}
      answerKey={branchKey(path, branch)}
      signature={signature}
      canRun
      run={() => void explainBranch(path, branch, base, signature)}
      waiting={t('assist.branch.writing')}
      again={t('assist.explain.again')}
      truncated={(files) => t('assist.branch.truncated', { count: files.length })}
    />
  );
}
