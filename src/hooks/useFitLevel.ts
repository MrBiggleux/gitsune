import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Niveau de compactage d'une barre dont le contenu doit tenir sur une ligne : 0 tout
 * affiché, puis chaque niveau en cache davantage (libellés, puis boutons rangés dans un
 * menu…), jusqu'à `max`.
 *
 * - Ça déborde (`needed` > `available`) : la largeur demandée par ce niveau est notée, et on
 *   passe au suivant.
 * - Ça tient : on revient au niveau précédent si sa largeur notée tient dans la place.
 *   Inconnue (jamais mesurée), on y revient pour la mesurer : s'il déborde, la mesure le
 *   note et on repart au niveau suivant (un aller-retour, pas une boucle).
 */
export function nextFitLevel(
  level: number,
  available: number,
  needed: number,
  needs: Map<number, number>,
  max: number,
): number {
  if (needed > available + 1) {
    needs.set(level, needed);
    return Math.min(level + 1, max);
  }
  if (level === 0) return 0;
  const previous = needs.get(level - 1);
  return previous === undefined || previous <= available ? level - 1 : level;
}

/**
 * Niveau de compactage (voir `nextFitLevel`) d'un élément à une ligne qui ne doit pas
 * déborder, dans un conteneur (son parent) dont il partage la largeur avec d'autres
 * éléments que les niveaux peuvent aussi replier. Les largeurs se comptent sur le
 * conteneur, qui ne change pas d'un niveau à l'autre : place disponible, sa largeur ;
 * place demandée, sa largeur plus ce qui déborde de l'élément. Comptées sur l'élément seul,
 * un niveau qui libère de la place à côté de lui ferait croire que le précédent tient (et
 * les niveaux alterneraient sans fin).
 *
 * Revérifié quand le conteneur change de taille, et après chaque rendu (boutons apparus,
 * compteurs). Astuce React : `useLayoutEffect` corrige le niveau avant que l'écran soit
 * peint, sans image intermédiaire qui déborde.
 */
export function useFitLevel<T extends HTMLElement>(max: number) {
  const [el, setRef] = useState<T | null>(null);
  const [level, setLevel] = useState(0);
  const needs = useRef(new Map<number, number>());

  const check = () => {
    const container = el?.parentElement;
    if (!el || !container) return;
    const available = container.clientWidth;
    const needed = available + Math.max(0, el.scrollWidth - el.clientWidth);
    setLevel((current) => nextFitLevel(current, available, needed, needs.current, max));
  };

  // Après chaque rendu : le contenu a pu changer (le niveau suivant se vérifie aussi ainsi).
  useLayoutEffect(check);

  useLayoutEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(() => check());
    observer.observe(el.parentElement ?? el);
    return () => observer.disconnect();
    // `check` lit `el` et `max` : relancé quand l'un d'eux change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el, max]);

  return [setRef, level] as const;
}
