import { AnimatePresence, motion } from 'motion/react';
import { RotateCcw, Sparkles, Square, X } from 'lucide-react';
import { useT } from '../../i18n';
import {
  dismissExplanation,
  explainCommit,
  explanationKey,
  stopExplanation,
  useAiEnabled,
  useExplanations,
} from '../../store/assist';
import { useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { Spinner } from '../ui';

/** Bouton « Expliquer avec l'IA » de l'en-tête des détails d'un commit. */
export function ExplainButton({ path, id }: { path: string; id: string }) {
  const t = useT();
  // Astuce React : le sélecteur ne renvoie qu'un booléen, le bouton ne se redessine pas à
  // chaque morceau de texte reçu.
  const shown = useExplanations((s) => !!s.items[explanationKey(path, id)]);
  const enabled = useAiEnabled();
  if (shown || !enabled) return null;
  return (
    <button
      type="button"
      className="icon-btn small explain-btn"
      title={t('assist.explain.action')}
      aria-label={t('assist.explain.action')}
      onClick={() => void explainCommit(path, id)}
    >
      <Sparkles size={13} />
    </button>
  );
}

/** Explication d'un commit par l'IA (Markdown, au fil de l'eau), sous son message. */
export function CommitExplanation({ path, id }: { path: string; id: string }) {
  const t = useT();
  const enabled = useAiEnabled();
  const item = useExplanations((s) => (enabled ? s.items[explanationKey(path, id)] : undefined));
  const rules = useLinkRules(path);
  return (
    <AnimatePresence initial={false}>
      {item && (
        <motion.div
          className="commit-explanation"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.16 }}
        >
          <div className="commit-explanation-head">
            <Sparkles size={13} />
            <span className="grow">{t('assist.explain.title')}</span>
            {item.opId ? (
              <button
                type="button"
                className="icon-btn small"
                title={t('assist.explain.stop')}
                aria-label={t('assist.explain.stop')}
                onClick={() => stopExplanation(path, id)}
              >
                <Square size={11} />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('assist.explain.again')}
                  aria-label={t('assist.explain.again')}
                  onClick={() => {
                    dismissExplanation(path, id);
                    void explainCommit(path, id);
                  }}
                >
                  <RotateCcw size={12} />
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('assist.explain.close')}
                  aria-label={t('assist.explain.close')}
                  onClick={() => dismissExplanation(path, id)}
                >
                  <X size={13} />
                </button>
              </>
            )}
          </div>
          {item.text ? (
            <Markdown className="commit-explanation-body" source={item.text} rules={rules} />
          ) : (
            <p className="faint commit-explanation-wait">
              <Spinner size={12} /> {t('assist.explain.writing')}
            </p>
          )}
          {item.truncated.length > 0 && (
            <p className="faint commit-explanation-note">
              {t('assist.explain.truncated', { count: item.truncated.length })}
            </p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
