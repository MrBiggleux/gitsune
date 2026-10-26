import { AnimatePresence, motion } from 'motion/react';
import { FolderDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAnimations } from '../hooks/useTheme';
import { useT } from '../i18n';
import { backend } from '../lib/backend';
import { openDropped } from '../lib/open';

/**
 * Dossiers glissés sur la fenêtre : un voile pendant le survol, puis l'ouverture des dépôts
 * au moment du dépôt (`openDropped`).
 */
export function DropOverlay() {
  const t = useT();
  const animations = useAnimations();
  // Nombre d'éléments survolant la fenêtre (`null` : rien en cours).
  const [count, setCount] = useState<number | null>(null);

  // Astuce React : l'effet renvoie la fonction de désabonnement, appelée au démontage.
  useEffect(() => {
    const unlisten = backend.onFileDrop((event) => {
      if (event.kind === 'enter') {
        setCount(event.count);
        return;
      }
      setCount(null);
      if (event.kind === 'drop' && event.paths.length) void openDropped(event.paths);
    });
    return unlisten;
  }, []);

  return (
    <AnimatePresence>
      {count !== null && (
        <motion.div
          className="drop-overlay"
          initial={animations ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          exit={animations ? { opacity: 0 } : undefined}
          transition={{ duration: 0.14 }}
        >
          <motion.div
            className="drop-card"
            initial={animations ? { scale: 0.94, y: 8 } : false}
            animate={{ scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          >
            <FolderDown size={44} className="drop-icon" />
            <strong>{t('app.drop.title', { count: Math.max(count, 1) })}</strong>
            <span className="faint">{t('app.drop.hint')}</span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
