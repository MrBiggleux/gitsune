import { AnimatePresence, motion } from 'motion/react';
import {
  CircleAlert,
  CloudDownload,
  Eraser,
  FileInput,
  Plus,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { repoAccount } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { formatBytes } from '../../lib/format';
import type { LfsStatus } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { attempt, notify, withProgress } from '../../store/toasts';
import { FileIcon } from '../repo/FileList';
import { Setting, Spinner } from '../ui';

const SUGGESTIONS = ['*.psd', '*.png', '*.jpg', '*.zip', '*.mp4', '*.pdf', '*.dll', '*.bin'];

/**
 * Paramètres du dépôt › LFS : état (fichiers dans LFS, contenus non téléchargés, fichiers
 * restés hors LFS, cache local), actions correspondantes, et motifs suivis avec le nombre
 * de fichiers qu'ils concernent.
 */
export function LfsSettings({ path }: { path: string }) {
  const t = useT();
  const [status, setStatus] = useState<LfsStatus | null>(null);
  const [pattern, setPattern] = useState('');
  // Action en cours (une à la fois) : désactive les autres boutons.
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      backend.lfsStatus(path).then(setStatus, (e) => {
        notify.error(t('lfs.loadFailed'), e, { path });
      }),
    [path, t],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Lance une action, puis relit l'état LFS et le dépôt (badge LFS, modifications). */
  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    await action();
    setBusy(null);
    await reload();
    await useRepos.getState().refresh(path);
    void useRepos.getState().refreshExtras(path);
  };

  const track = (value: string) => {
    const p = value.trim();
    if (!p || status?.patterns.some((x) => x.pattern === p)) return;
    setPattern('');
    void run('track', () => attempt(t('lfs.trackFailed'), () => backend.lfsTrack(path, p)));
  };

  if (!status) {
    return (
      <div className="list-placeholder">
        <Spinner size={16} /> {t('lfs.reading')}
      </div>
    );
  }

  const ready = status.available;
  const tracked = new Set(status.patterns.map((p) => p.pattern));

  return (
    <div className="settings-section lfs-settings">
      <p className="faint gitignore-desc">{t('lfs.lead')}</p>
      {!ready && (
        <div className="callout warn">
          <CircleAlert size={16} />
          <span>{t('lfs.missingTool')}</span>
        </div>
      )}

      <div className="lfs-stats">
        <Stat value={status.files} label={t('lfs.stats.files', { count: status.files })}>
          {status.files > 0 && formatBytes(status.size)}
        </Stat>
        <Stat
          value={status.missing}
          label={t('lfs.stats.missing', { count: status.missing })}
          tone={status.missing ? 'info' : undefined}
        />
        <Stat
          value={status.unconverted}
          label={t('lfs.stats.unconverted', { count: status.unconverted })}
          tone={status.unconverted ? 'warn' : undefined}
        />
        <Stat value={formatBytes(status.cacheSize)} label={t('lfs.stats.cache')}>
          {t('lfs.stats.cacheObjects', { count: status.cacheObjects })}
        </Stat>
      </div>

      <Setting title={t('lfs.install.title')} desc={t('lfs.install.desc')}>
        {status.installed ? (
          <span className="badge ok">
            <ShieldCheck size={12} />
            {t('lfs.install.installed')}
          </span>
        ) : (
          <button
            type="button"
            className="btn small"
            disabled={!ready || !!busy}
            onClick={() =>
              void run('install', async () => {
                const ok = await attempt(t('lfs.install.failed'), async () => {
                  await backend.lfsInstall(path);
                  return true;
                });
                if (ok) notify.success(t('lfs.install.done'));
              })
            }
          >
            {busy === 'install' ? <Spinner size={12} /> : <Wrench size={13} />}
            {t('lfs.install.action')}
          </button>
        )}
      </Setting>

      <AnimatePresence initial={false}>
        {status.missing > 0 && (
          <Reveal key="missing">
            <Setting title={t('lfs.pull.title')} desc={t('lfs.pull.desc')}>
              <button
                type="button"
                className="btn small primary"
                disabled={!ready || !!busy}
                onClick={() =>
                  void run('pull', () =>
                    withProgress(
                      t('lfs.pull.pulling'),
                      t('lfs.pull.pulled'),
                      () => backend.lfsPull(path, repoAccount(path)),
                      { path },
                    ),
                  )
                }
              >
                {busy === 'pull' ? <Spinner size={12} /> : <CloudDownload size={13} />}
                {t('lfs.pull.action')}
              </button>
            </Setting>
            <Samples files={status.missingSamples} total={status.missing} />
          </Reveal>
        )}
        {status.unconverted > 0 && (
          <Reveal key="unconverted">
            <Setting title={t('lfs.convert.title')} desc={t('lfs.convert.desc')}>
              <button
                type="button"
                className="btn small"
                disabled={!ready || !!busy}
                onClick={() =>
                  void run('convert', async () => {
                    const count = await attempt(t('lfs.convert.failed'), () =>
                      backend.lfsConvert(path),
                    );
                    if (count) notify.success(t('lfs.convert.done', { count }));
                  })
                }
              >
                {busy === 'convert' ? <Spinner size={12} /> : <FileInput size={13} />}
                {t('lfs.convert.action')}
              </button>
            </Setting>
            <Samples files={status.unconvertedSamples} total={status.unconverted} />
          </Reveal>
        )}
      </AnimatePresence>

      <Setting title={t('lfs.prune.title')} desc={t('lfs.prune.desc')}>
        <button
          type="button"
          className="btn small"
          disabled={!ready || !!busy || status.cacheObjects === 0}
          onClick={() =>
            void run('prune', () =>
              withProgress(
                t('lfs.prune.running'),
                (freed: number) =>
                  freed
                    ? t('lfs.prune.done', { size: formatBytes(freed) })
                    : t('lfs.prune.nothing'),
                () => backend.lfsPrune(path),
                { path },
              ),
            )
          }
        >
          {busy === 'prune' ? <Spinner size={12} /> : <Eraser size={13} />}
          {t('lfs.prune.action')}
        </button>
      </Setting>

      <div className="lfs-patterns">
        <div className="lfs-patterns-title">
          {t('lfs.patterns')}
          <span className="badge">{status.patterns.length}</span>
        </div>
        {status.patterns.length === 0 && <div className="faint lfs-none">{t('lfs.none')}</div>}
        <AnimatePresence initial={false}>
          {status.patterns.map((p) => (
            <motion.div
              key={p.pattern}
              className="lfs-pattern"
              layout
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
            >
              <span className="mono">{p.pattern}</span>
              <span className="grow" />
              <span className="faint lfs-pattern-files">
                {p.files ? t('lfs.files', { count: p.files }) : t('lfs.noFile')}
              </span>
              <button
                type="button"
                className="icon-btn small"
                title={t('lfs.untrack')}
                disabled={!!busy}
                onClick={() =>
                  void run('untrack', () =>
                    attempt(t('lfs.untrackFailed'), () => backend.lfsUntrack(path, p.pattern)),
                  )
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
          className="input mono"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          placeholder={t('lfs.placeholder')}
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={!pattern.trim() || !!busy}>
          {busy === 'track' ? <Spinner size={13} /> : <Plus size={14} />}
          {t('lfs.track')}
        </button>
      </form>
      <div className="suggestions">
        {SUGGESTIONS.filter((s) => !tracked.has(s)).map((s) => (
          <button
            key={s}
            type="button"
            className="chip mono"
            disabled={!!busy}
            onClick={() => track(s)}
          >
            {s}
          </button>
        ))}
      </div>
      {status.version && (
        <div className="faint lfs-version">{t('lfs.version', { version: status.version })}</div>
      )}
    </div>
  );
}

/** Chiffre clé (tuile) : valeur, libellé et précision facultative. */
function Stat({
  value,
  label,
  tone,
  children,
}: {
  value: number | string;
  label: string;
  tone?: 'info' | 'warn';
  children?: ReactNode;
}) {
  return (
    <div className="lfs-stat" data-tone={tone}>
      <span className="lfs-stat-value">{value}</span>
      <span className="lfs-stat-label">{label}</span>
      {children && <span className="lfs-stat-extra faint">{children}</span>}
    </div>
  );
}

/** Bloc qui apparaît et disparaît en douceur (hauteur animée). */
function Reveal({ children }: { children: ReactNode }) {
  return (
    <motion.div
      className="lfs-reveal"
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.18 }}
    >
      {children}
    </motion.div>
  );
}

/** Premiers fichiers concernés. */
function Samples({ files, total }: { files: string[]; total: number }) {
  const t = useT();
  return (
    <div className="lfs-samples">
      {files.map((file) => (
        <div key={file} className="ignore-entry" title={file}>
          <FileIcon path={file} />
          <span className="ignore-entry-path mono">{file}</span>
        </div>
      ))}
      {total > files.length && (
        <div className="ignore-preview-empty">{t('lfs.more', { count: total - files.length })}</div>
      )}
    </div>
  );
}
