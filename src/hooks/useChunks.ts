import { useEffect, useRef, useState } from 'react';

/** Lignes montées d'un coup ; les suivantes à l'approche du bas de la liste. */
export const CHUNK = 150;

/** Premier ancêtre qui défile (`overflow: auto | scroll`), sinon la fenêtre (`null`). */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * Rendu par tranches d'une longue liste dans une zone qui défile avec d'autres contenus
 * (barre latérale, accueil) : `limit` lignes montées, puis une tranche de plus chaque fois
 * que le repère (`sentinel`, à placer après la dernière ligne quand `count > limit`)
 * approche du bas de la zone. `reset` (un filtre) : on repart d'une tranche quand il change.
 *
 * Astuce React : plus simple qu'une virtualisation quand la liste n'a pas sa propre zone de
 * défilement ; les lignes déjà montées restent (pas de démontage au défilement).
 */
export function useChunks(count: number, reset: unknown = null) {
  const [limit, setLimit] = useState(CHUNK);
  // État ajusté pendant le rendu quand `reset` change (pas d'effet ni de rendu intermédiaire).
  const [seen, setSeen] = useState(reset);
  if (!Object.is(seen, reset)) {
    setSeen(reset);
    setLimit(CHUNK);
  }
  const sentinel = useRef<HTMLDivElement>(null);
  const more = count > limit;
  useEffect(() => {
    const element = sentinel.current;
    if (!more || !element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + CHUNK * 2);
      },
      { root: scrollParent(element), rootMargin: '400px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [more, limit]);
  return { limit, more, sentinel };
}
