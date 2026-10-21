import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, CloudDownload, HardDrive, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { repoAccount } from '../../lib/actions';
import { backend } from '../../lib/backend';
import type { LfsInfo } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { attempt, withProgress } from '../../store/toasts';
import { Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';

const SUGGESTIONS = ['*.psd', '*.png', '*.jpg', '*.zip', '*.mp4', '*.pdf', '*.dll', '*.bin'];

export function LfsDialog({ dialog, open, onClose }: DialogProps<'lfs'>) {
  const { path } = dialog;
  const [info, setInfo] = useState<LfsInfo | null>(null);
  const [pattern, setPattern] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend
      .lfsInfo(path)
      .then(setInfo, () =>
        setInfo({ available: false, version: null, enabled: false, patterns: [] }),
      );
  }, [path]);

  const update = async (action: () => Promise<LfsInfo>, title: string) => {
    setBusy(true);
    const next = await attempt(title, action);
    setBusy(false);
    if (next) setInfo(next);
    await useRepos.getState().refresh(path);
    void useRepos.getState().refreshExtras(path);
  };

  const track = (p: string) => {
    const value = p.trim();
    if (!value || info?.patterns.includes(value)) return;
    setPattern('');
    void update(() => backend.lfsTrack(path, value), 'Suivi LFS impossible');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Git LFS"
      icon={<HardDrive size={18} />}
      width={520}
      className="lfs-dialog"
      footer={
        <>
          <span className="footer-hint faint">
            {info?.version ?? (info && !info.available ? 'Git LFS indisponible' : '')}
          </span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Fermer
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!info?.available || !info.enabled}
            onClick={() => {
              onClose();
              void withProgress(
                'Récupération des fichiers LFS',
                'Fichiers LFS à jour',
                async () => {
                  await backend.lfsPull(path, repoAccount(path));
                  await useRepos.getState().refresh(path);
                },
              );
            }}
          >
            <CloudDownload size={15} />
            Récupérer les fichiers LFS
          </button>
        </>
      }
    >
      {!info ? (
        <div className="list-placeholder">
          <Spinner size={16} /> Lecture de .gitattributes…
        </div>
      ) : (
        <>
          <p className="muted dialog-lead">
            Les gros fichiers binaires suivis par LFS sont stockés à part : le dépôt ne garde qu’un
            pointeur léger. Les motifs sont enregistrés dans <code>.gitattributes</code> (à
            commiter).
          </p>
          {!info.available && (
            <div className="callout warn">
              <CircleAlert size={16} />
              <span>
                Git LFS nécessite le Git embarqué de l’application (installateurs) ou git-lfs
                installé. Les motifs restent modifiables ; la récupération des fichiers est
                désactivée.
              </span>
            </div>
          )}
          <div className="lfs-patterns">
            <div className="lfs-patterns-title">
              Motifs suivis
              <span className="badge">{info.patterns.length}</span>
            </div>
            {info.patterns.length === 0 && (
              <div className="faint lfs-none">Aucun fichier n’est suivi par LFS.</div>
            )}
            <AnimatePresence initial={false}>
              {info.patterns.map((p) => (
                <motion.div
                  key={p}
                  className="lfs-pattern"
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                >
                  <span className="mono">{p}</span>
                  <button
                    type="button"
                    className="icon-btn small"
                    title="Ne plus suivre ce motif"
                    disabled={busy}
                    onClick={() =>
                      void update(() => backend.lfsUntrack(path, p), 'Retrait du motif impossible')
                    }
                  >
                    <Trash2 size={13} />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          <form
            className="input-row"
            onSubmit={(e) => {
              e.preventDefault();
              track(pattern);
            }}
          >
            <input
              autoFocus
              className="input mono"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder="*.psd, assets/videos/**"
              spellCheck={false}
            />
            <button type="submit" className="btn" disabled={!pattern.trim() || busy}>
              {busy ? <Spinner size={13} /> : <Plus size={14} />}
              Suivre
            </button>
          </form>
          <div className="suggestions">
            {SUGGESTIONS.filter((s) => !info.patterns.includes(s)).map((s) => (
              <button
                key={s}
                type="button"
                className="chip mono"
                disabled={busy}
                onClick={() => track(s)}
              >
                {s}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}
