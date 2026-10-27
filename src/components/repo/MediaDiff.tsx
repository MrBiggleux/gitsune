import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { formatBytes } from '../../lib/format';
import type { DiffTarget, FileBlob } from '../../lib/types';
import { Segmented, Spinner } from '../ui';

/** Extensions comparées visuellement (images et vidéos). */
const MEDIA = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg|mp4|m4v|webm|mov|ogv)$/i;
export const isMedia = (path: string) => MEDIA.test(path);

type Mode = 'side' | 'swipe' | 'onion';

interface Version {
  blob: FileBlob | null;
  /** Dimensions naturelles (images), connues au chargement. */
  size?: { w: number; h: number };
}

const srcOf = (blob: FileBlob | null) =>
  blob?.data ? `data:${blob.mime ?? 'application/octet-stream'};base64,${blob.data}` : null;

let preferredMode: Mode = 'side';

/**
 * Avant / après d'une image ou d'une vidéo : côte à côte, glissière (on fait glisser la
 * séparation entre les deux versions) ou superposition (fondu réglable). Fichier ajouté ou
 * supprimé : une seule version.
 */
export function MediaDiff({
  path,
  target,
  watch,
  version = 0,
}: {
  path: string;
  target: DiffTarget;
  watch: unknown;
  /** Version du fichier (modifié ailleurs) : relu quand elle change. */
  version?: number;
}) {
  const t = useT();
  const [versions, setVersions] = useState<{ old: Version; new: Version } | null>(null);
  const [mode, setMode] = useState<Mode>(preferredMode);
  const [split, setSplit] = useState(50);
  const [opacity, setOpacity] = useState(50);
  const key = JSON.stringify(target);

  useEffect(() => {
    let alive = true;
    Promise.all([
      backend.fileBlob(path, target, 'old').catch(() => null),
      backend.fileBlob(path, target, 'new').catch(() => null),
    ]).then(([oldBlob, newBlob]) => {
      if (alive) setVersions({ old: { blob: oldBlob }, new: { blob: newBlob } });
    });
    return () => {
      alive = false;
    };
    // `key` résume `target` (objet recréé à chaque rendu) ; `watch` : le dépôt a changé.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, watch, version]);

  if (!versions) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  const before = srcOf(versions.old.blob);
  const after = srcOf(versions.new.blob);
  const video = (versions.new.blob ?? versions.old.blob)?.mime?.startsWith('video/') ?? false;
  const both = !!before && !!after;
  const setSize = (side: 'old' | 'new') => (w: number, h: number) =>
    setVersions((v) => (v ? { ...v, [side]: { ...v[side], size: { w, h } } } : v));
  const changeMode = (m: Mode) => {
    preferredMode = m;
    setMode(m);
  };

  return (
    <div className="media-diff">
      {both && !video && (
        <div className="media-toolbar">
          <Segmented<Mode>
            value={mode}
            onChange={changeMode}
            options={[
              { value: 'side', label: t('repo.diff.media.side') },
              { value: 'swipe', label: t('repo.diff.media.swipe') },
              { value: 'onion', label: t('repo.diff.media.onion') },
            ]}
          />
          {mode === 'onion' && (
            <label className="media-slider">
              {t('repo.diff.media.before')}
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
              />
              {t('repo.diff.media.after')}
            </label>
          )}
        </div>
      )}

      {!both || video || mode === 'side' ? (
        <div className="media-side">
          <Pane
            label={t('repo.diff.media.before')}
            tone="del"
            blob={versions.old.blob}
            src={before}
            size={versions.old.size}
            video={video}
            onSize={setSize('old')}
            empty={t('repo.diff.media.added')}
          />
          <Pane
            label={t('repo.diff.media.after')}
            tone="add"
            blob={versions.new.blob}
            src={after}
            size={versions.new.size}
            video={video}
            onSize={setSize('new')}
            empty={t('repo.diff.media.deleted')}
          />
        </div>
      ) : (
        <Overlay
          before={before}
          after={after}
          mode={mode}
          split={split}
          onSplit={setSplit}
          opacity={opacity}
          labels={[t('repo.diff.media.before'), t('repo.diff.media.after')]}
        />
      )}
    </div>
  );
}

function Pane({
  label,
  tone,
  blob,
  src,
  size,
  video,
  onSize,
  empty,
}: {
  label: string;
  tone: 'add' | 'del';
  blob: FileBlob | null;
  src: string | null;
  size?: { w: number; h: number };
  video: boolean;
  onSize: (w: number, h: number) => void;
  empty: string;
}) {
  const t = useT();
  return (
    <figure className={`media-pane ${tone}`}>
      <figcaption>
        <span className="media-label">{label}</span>
        {blob && (
          <span className="faint">
            {size && `${t('repo.diff.media.dimensions', { w: size.w, h: size.h })} · `}
            {formatBytes(blob.size)}
          </span>
        )}
      </figcaption>
      <div className="media-stage checker">
        {!blob ? (
          <span className="media-empty">{empty}</span>
        ) : !src ? (
          <span className="media-empty">
            {t('repo.diff.media.tooLarge', { size: formatBytes(blob.size) })}
          </span>
        ) : video ? (
          <video
            src={src}
            controls
            onLoadedMetadata={(e) =>
              onSize(e.currentTarget.videoWidth, e.currentTarget.videoHeight)
            }
          />
        ) : (
          <img
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => onSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
          />
        )}
      </div>
    </figure>
  );
}

/** Glissière ou superposition : les deux versions l'une sur l'autre. */
function Overlay({
  before,
  after,
  mode,
  split,
  onSplit,
  opacity,
  labels,
}: {
  before: string | null;
  after: string | null;
  mode: 'swipe' | 'onion';
  split: number;
  onSplit: (value: number) => void;
  opacity: number;
  labels: [string, string];
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Astuce React : une ref (pas un état) pour savoir si l'on fait glisser, sans redessiner.
  const dragging = useRef(false);
  const move = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) onSplit(Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)));
  };
  return (
    <div className="media-overlay-wrap checker">
      <div
        ref={ref}
        className={`media-overlay ${mode}`}
        onPointerDown={(e) => {
          if (mode !== 'swipe') return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && move(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
      >
        {before && <img src={before} alt="" draggable={false} className="media-before" />}
        {after && (
          <img
            src={after}
            alt=""
            draggable={false}
            className="media-after"
            style={
              mode === 'swipe' ? { clipPath: `inset(0 0 0 ${split}%)` } : { opacity: opacity / 100 }
            }
          />
        )}
        {mode === 'swipe' && (
          <div className="media-handle" style={{ left: `${split}%` }}>
            <span className="media-handle-label left">{labels[0]}</span>
            <span className="media-handle-label right">{labels[1]}</span>
          </div>
        )}
      </div>
    </div>
  );
}
