import { motion } from 'motion/react';
import { Download, FolderOpen, FolderPlus } from 'lucide-react';
import { openRepoFolder } from '../../lib/open';
import { useUi } from '../../store/ui';
import { Kbd } from '../ui';
import { rise } from './shared';

/** Premier lancement : aucun dépôt récent. */
export function EmptyHome() {
  const open = useUi((s) => s.open);
  const setPalette = useUi((s) => s.setPalette);
  return (
    <motion.div className="home-empty" variants={rise}>
      <div className="home-empty-logo">
        <span className="home-empty-halo" aria-hidden />
        <img src="/gitsune.svg" alt="" draggable={false} />
      </div>
      <h2>Bienvenue dans Gitsune</h2>
      <p className="muted">
        Ouvrez un dépôt existant, clonez-en un depuis vos comptes, ou créez-en un nouveau.
      </p>
      <div className="home-empty-actions">
        <button type="button" className="empty-action" onClick={() => void openRepoFolder()}>
          <FolderOpen size={22} />
          <span className="empty-action-title">Ouvrir</span>
          <span className="faint">Un dossier contenant un dépôt Git</span>
        </button>
        <button type="button" className="empty-action" onClick={() => open({ kind: 'clone' })}>
          <Download size={22} />
          <span className="empty-action-title">Cloner</span>
          <span className="faint">Depuis GitHub, Azure DevOps, une URL…</span>
        </button>
        <button type="button" className="empty-action" onClick={() => open({ kind: 'init' })}>
          <FolderPlus size={22} />
          <span className="empty-action-title">Créer</span>
          <span className="faint">Un nouveau dépôt vide</span>
        </button>
      </div>
      <button type="button" className="home-tip" onClick={() => setPalette(true)}>
        Astuce : <Kbd>Ctrl K</Kbd> ouvre la palette de commandes, pour tout faire au clavier.
      </button>
    </motion.div>
  );
}
