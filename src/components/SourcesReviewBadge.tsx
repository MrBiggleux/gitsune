import { AnimatePresence, motion } from 'motion/react';
import { ShieldAlert } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '../i18n';
import { useAiEnabled } from '../store/assist';
import { useSources } from '../store/sources';
import { useUi } from '../store/ui';

/**
 * Pastille de la barre d'onglets tant qu'une mise à jour automatique de source partagée est
 * retenue (elle ajoute des hooks, des skills, des outils autorisés ou des exécutables) :
 * la notification du contrôle de fond passe vite, la pastille reste jusqu'à la validation.
 * Un clic ouvre les réglages où se trouve le détail.
 */
export function SourcesReviewBadge() {
  const t = useT();
  const info = useSources((s) => s.info);
  const aiEnabled = useAiEnabled();
  // Astuce React : `useMemo` ne refiltre la liste que si l'état des sources change.
  const held = useMemo(
    () => info?.sources.filter((s) => s.review?.length && s.available) ?? [],
    [info],
  );
  const open = () => {
    // Sources de hooks seuls (ou IA désactivée, donc pas de section Skills) : section Hooks.
    const hooks = !aiEnabled || held.every((s) => s.scope === 'hooks');
    useUi
      .getState()
      .open(
        hooks
          ? { kind: 'settings', section: 'hooks', place: 'global' }
          : { kind: 'settings', section: 'skills', place: 'global' },
      );
  };
  const title = [
    t('sources.review.badgeTitle'),
    ...held.map((s) => `• ${s.name} : ${s.availableLabel ?? ''}`),
  ].join('\n');
  return (
    <AnimatePresence>
      {held.length > 0 && (
        <motion.button
          type="button"
          className="update-badge review-badge"
          title={title}
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.85 }}
          onClick={open}
        >
          <ShieldAlert size={14} />
          <span>{t('sources.review.badge', { count: held.length })}</span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
