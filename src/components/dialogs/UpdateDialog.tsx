import { motion } from 'motion/react';
import { CircleArrowUp, Download, ExternalLink, RotateCw, ShieldCheck } from 'lucide-react';
import { useLocale, useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { formatBytes } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import { useUpdates } from '../../store/updates';
import { Markdown } from '../Markdown';
import { Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';

/**
 * Nouvelle version de Gitsune : notes, taille, puis « Télécharger » (la fenêtre peut se fermer,
 * on continue à travailler) et, une fois le paquet vérifié, « Redémarrer et installer » ;
 * « Plus tard » ou « Ignorer cette version ».
 */
export function UpdateDialog({ open, onClose }: DialogProps<'update'>) {
  const t = useT();
  const locale = useLocale();
  const info = useUpdates((s) => s.info);
  const phase = useUpdates((s) => s.phase);
  const progress = useUpdates((s) => s.progress);
  const error = useUpdates((s) => s.error);
  const ready = phase === 'ready' || phase === 'installing';
  const busy = phase === 'downloading' || phase === 'installing';

  if (!info) {
    return (
      <Modal open={open} title={t('updates.title')} onClose={onClose}>
        <p className="muted">{t('updates.upToDate')}</p>
      </Modal>
    );
  }

  const date = info.date
    ? new Date(`${info.date}T12:00:00`).toLocaleDateString(locale, { dateStyle: 'long' })
    : null;
  return (
    <Modal
      open={open}
      icon={<CircleArrowUp size={18} />}
      title={t('updates.available', { version: info.version })}
      onClose={phase === 'installing' ? () => undefined : onClose}
      width={620}
      className="update-dialog"
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => {
              useUpdates.getState().skip();
              onClose();
            }}
          >
            {t('updates.skip')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" disabled={phase === 'installing'} onClick={onClose}>
            {t('updates.later')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => {
              const { download, install } = useUpdates.getState();
              void (ready ? install() : download());
            }}
          >
            {busy ? <Spinner size={13} /> : ready ? <RotateCw size={15} /> : <Download size={15} />}
            {t(ready ? 'updates.installRestart' : 'updates.download')}
          </button>
        </>
      }
    >
      <div className="update-meta">
        <span className="badge">{t('updates.from', { version: info.current })}</span>
        {info.prerelease && <span className="badge warn">{t('updates.prerelease')}</span>}
        {date && <span className="faint">{date}</span>}
        <span className="faint">
          {info.file.name} · {formatBytes(info.file.size)}
        </span>
        <span className="grow" />
        <span className="badge ok" title={t('updates.signedHint')}>
          <ShieldCheck size={11} /> {t('updates.signed')}
        </span>
      </div>

      {phase !== 'idle' && (
        <motion.div
          className="update-progress"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
        >
          <div className="update-progress-text">
            {phase === 'downloading' &&
              t('updates.downloading', { percent: Math.round((progress ?? 0) * 100) })}
            {phase === 'ready' && t('updates.ready')}
            {phase === 'installing' && t('updates.installing')}
          </div>
          <div className="update-bar">
            <motion.div
              className="update-bar-fill"
              animate={{
                width: `${Math.round((phase === 'downloading' ? (progress ?? 0) : 1) * 100)}%`,
              }}
              transition={{ ease: 'easeOut', duration: 0.2 }}
            />
          </div>
        </motion.div>
      )}
      {error && <p className="update-error">{describeError(error, t)}</p>}

      <div className="update-notes">
        {info.notes.trim() ? (
          <Markdown source={info.notes} rules={[]} />
        ) : (
          <p className="muted">{t('updates.noNotes')}</p>
        )}
      </div>
      <button
        type="button"
        className="link-btn update-site"
        onClick={() => void openLink(info.pageUrl)}
      >
        {t('updates.site')} <ExternalLink size={11} />
      </button>
    </Modal>
  );
}
