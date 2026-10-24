import { RotateCcw, ScanSearch, Square } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useT } from '../../i18n';
import { reviewStaged, stopReview, useReviews } from '../../store/assist';
import { useRepos } from '../../store/repos';
import { useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';

/**
 * Revue du diff indexé par l'IA, avant le commit : remarques en Markdown, au fil de l'eau.
 * La dernière revue d'un dépôt est gardée tant que l'index ne change pas.
 */
export function AiReviewDialog({ dialog, open, onClose }: DialogProps<'ai-review'>) {
  const t = useT();
  const { path } = dialog;
  const staged = useRepos((s) => s.repos[path]?.status?.staged);
  const review = useReviews((s) => s.items[path]);
  const rules = useLinkRules(path);
  // Signature de l'index : fichiers et comptes de lignes (une retouche indexée la change).
  const signature = useMemo(
    () => (staged ?? []).map((f) => `${f.path}:${f.additions}:${f.deletions}`).join('|'),
    [staged],
  );
  const count = staged?.length ?? 0;
  const stale = !review || review.signature !== signature;

  // Ouverture : revue lancée si l'index a changé depuis la dernière (ou s'il n'y en a pas).
  useEffect(() => {
    if (count && stale && !review?.opId) void reviewStaged(path, signature);
    // Une fois à l'ouverture : « Relire à nouveau » relance ensuite à la demande.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const running = !!review?.opId;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('assist.review.title')}
      icon={<ScanSearch size={18} />}
      width={680}
      resizable="ai-review"
      className="ai-review-dialog"
      footer={
        <>
          <span className="faint grow ai-review-note">{t('assist.review.note')}</span>
          {running ? (
            <button type="button" className="btn" onClick={() => stopReview(path)}>
              <Square size={11} /> {t('assist.review.stop')}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={!count}
              onClick={() => void reviewStaged(path, signature)}
            >
              <RotateCcw size={14} /> {t('assist.review.again')}
            </button>
          )}
          <button type="button" className="btn primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      <p className="faint ai-review-subtitle">
        {count ? t('assist.review.subtitle', { count }) : t('assist.review.nothingStaged')}
      </p>
      {review?.text ? (
        <Markdown className="ai-review-body" source={review.text} rules={rules} />
      ) : (
        running && (
          <p className="faint ai-review-wait">
            <Spinner size={13} /> {t('assist.review.writing')}
          </p>
        )
      )}
      {review && !running && review.truncated.length > 0 && (
        <p className="faint ai-review-truncated">
          {t('assist.review.truncated', {
            count: review.truncated.length,
            files: review.truncated.join(', '),
          })}
        </p>
      )}
    </Modal>
  );
}
