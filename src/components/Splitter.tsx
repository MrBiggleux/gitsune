import { useRef } from 'react';
import { useT } from '../i18n';
import { PANELS, useLayout, type Panel } from '../store/layout';

/**
 * Poignée de redimensionnement d'un panneau : glisser (souris ou tactile), flèches du
 * clavier, double-clic pour revenir à la taille par défaut. `edge` : côté du panneau où se
 * trouve la poignée (`end` : à droite / en bas du panneau, `start` : à gauche / en haut).
 */
export function Splitter({
  panel,
  edge,
  orientation = 'vertical',
}: {
  panel: Panel;
  edge: 'start' | 'end';
  orientation?: 'vertical' | 'horizontal';
}) {
  const t = useT();
  const size = useLayout((s) => s.sizes[panel]);
  const { resize, reset } = useLayout.getState();
  // Astuce React : une ref garde l'état du glissement sans redessiner à chaque pixel.
  const drag = useRef<{ start: number; size: number } | null>(null);
  const vertical = orientation === 'vertical';
  const sign = edge === 'end' ? 1 : -1;

  return (
    <div
      className={`splitter ${orientation}`}
      role="separator"
      aria-orientation={orientation}
      aria-valuenow={size}
      aria-valuemin={PANELS[panel].min}
      aria-valuemax={PANELS[panel].max}
      tabIndex={0}
      title={t('layout.resize')}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { start: vertical ? e.clientX : e.clientY, size };
        document.body.classList.add(vertical ? 'resizing-x' : 'resizing-y');
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const delta = (vertical ? e.clientX : e.clientY) - drag.current.start;
        resize(panel, drag.current.size + sign * delta);
      }}
      onPointerUp={(e) => {
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        document.body.classList.remove('resizing-x', 'resizing-y');
      }}
      onDoubleClick={() => reset(panel)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const more = vertical ? 'ArrowRight' : 'ArrowDown';
        const less = vertical ? 'ArrowLeft' : 'ArrowUp';
        if (e.key === more) resize(panel, size + sign * step);
        else if (e.key === less) resize(panel, size - sign * step);
        else if (e.key === 'Home' || e.key === 'Enter') reset(panel);
        else return;
        e.preventDefault();
      }}
    />
  );
}
