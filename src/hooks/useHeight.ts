import { useLayoutEffect, useState } from 'react';

/**
 * Hauteur d'un élément, suivie par un ResizeObserver. Astuce React : on renvoie une « ref
 * fonction » (`ref={setRef}`) qui range l'élément dans un état ; l'effet se relance donc
 * quand l'élément apparaît (rendu conditionnel), ce qu'un `useRef` ne permet pas.
 */
export function useHeight<T extends HTMLElement>() {
  const [el, setRef] = useState<T | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    // L'observateur se déclenche aussi dès l'observation : pas de lecture initiale.
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setRef, height] as const;
}
