import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useToasts } from '../store/toasts';
import { Spinner } from './ui';

const ICONS = {
  info: <Info size={16} />,
  success: <CircleCheck size={16} />,
  error: <CircleAlert size={16} />,
  progress: <Spinner size={14} />,
};

/** Notifications empilées en bas à droite (progression des opérations réseau comprise). */
export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className={`toast ${t.kind}`}
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          >
            <span className="toast-icon">{ICONS[t.kind]}</span>
            <div className="toast-text">
              <div className="toast-title">{t.title}</div>
              {t.detail && <div className="toast-detail">{t.detail}</div>}
              {t.kind === 'progress' && (
                <div className="toast-bar">
                  <div
                    className={t.progress == null ? 'indeterminate' : ''}
                    style={t.progress == null ? undefined : { width: `${t.progress * 100}%` }}
                  />
                </div>
              )}
            </div>
            {t.kind !== 'progress' && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => dismiss(t.id)}
                aria-label="Fermer"
              >
                <X size={14} />
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
