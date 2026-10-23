import { motion } from 'motion/react';
import { Download, FolderOpen, FolderPlus } from 'lucide-react';
import { formatShortcut } from '../../lib/shortcuts';
import { useT } from '../../i18n';
import { openRepoFolder } from '../../lib/open';
import { useUi } from '../../store/ui';
import { Kbd } from '../ui';
import { rise } from './shared';

/** Premier lancement : aucun dépôt récent. */
export function EmptyHome() {
  const t = useT();
  const open = useUi((s) => s.open);
  const setPalette = useUi((s) => s.setPalette);
  const [before, after = ''] = t('home.empty.tip').split('{key}');
  return (
    <motion.div className="home-empty" variants={rise}>
      <div className="home-empty-logo">
        <span className="home-empty-halo" aria-hidden />
        <img src="/gitsune.svg" alt="" draggable={false} />
      </div>
      <h2>{t('home.empty.title')}</h2>
      <p className="muted">{t('home.empty.body')}</p>
      <div className="home-empty-actions">
        <button type="button" className="empty-action" onClick={() => void openRepoFolder()}>
          <FolderOpen size={22} />
          <span className="empty-action-title">{t('home.actions.open')}</span>
          <span className="faint">{t('home.empty.openHint')}</span>
        </button>
        <button type="button" className="empty-action" onClick={() => open({ kind: 'clone' })}>
          <Download size={22} />
          <span className="empty-action-title">{t('home.actions.clone')}</span>
          <span className="faint">{t('home.empty.cloneHint')}</span>
        </button>
        <button type="button" className="empty-action" onClick={() => open({ kind: 'init' })}>
          <FolderPlus size={22} />
          <span className="empty-action-title">{t('home.actions.create')}</span>
          <span className="faint">{t('home.empty.createHint')}</span>
        </button>
      </div>
      <button type="button" className="home-tip" onClick={() => setPalette(true)}>
        {/* Le raccourci s'insère à la place de {key} dans la phrase traduite. */}
        {before}
        <Kbd>{formatShortcut({ mod: true, key: 'K' }, t)}</Kbd>
        {after}
      </button>
    </motion.div>
  );
}
