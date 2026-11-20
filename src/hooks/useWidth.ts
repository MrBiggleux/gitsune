import { useLayoutEffect, useState, type RefObject } from 'react';

/** Largeur d'un élément, suivie par un ResizeObserver (mise en page adaptative). */
export function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * Comme `useWidth`, pour un élément qui peut apparaître plus tard (rendu conditionnel) :
 * renvoie une ref à poser sur l'élément (astuce React : une ref-callback est rappelée à
 * chaque montage, là où un objet ref ne prévient pas quand il change).
 */
export function useWidthRef<T extends HTMLElement>() {
  const [el, setRef] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setRef, width] as const;
}

/** Comme `useWidthRef`, pour la hauteur (panneaux qui se partagent une colonne). */
export function useHeightRef<T extends HTMLElement>() {
  const [el, setRef] = useState<T | null>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setRef, height] as const;
}
