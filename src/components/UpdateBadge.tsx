import { AnimatePresence, motion } from 'motion/react';
import { CircleArrowUp } from 'lucide-react';
import { useT } from '../i18n';
import { useUi } from '../store/ui';
import { useUpdateToShow, useUpdates } from '../store/updates';

/**
 * Pastille de la barre d'onglets quand une version plus récente est publiée : un clic ouvre
 * ses notes et l'installation. Pendant le téléchargement, elle en montre l'avancement, puis
 * que la version attend le redémarrage.
 */
export function UpdateBadge() {
  const t = useT();
  const info = useUpdateToShow();
  const phase = useUpdates((s) => s.phase);
  const progress = useUpdates((s) => s.progress);
  return (
    <AnimatePresence>
      {info && (
        <motion.button
          type="button"
          className="update-badge"
          title={t('updates.available', { version: info.version })}
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.85 }}
          onClick={() => useUi.getState().open({ kind: 'update' })}
        >
          <CircleArrowUp size={14} />
          <span>
            {phase === 'downloading'
              ? `${Math.round((progress ?? 0) * 100)} %`
              : t(phase === 'ready' ? 'updates.badgeReady' : 'updates.badge', {
                  version: info.version,
                })}
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
