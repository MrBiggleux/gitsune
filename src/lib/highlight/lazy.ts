/**
 * Coloration syntaxique chargée à la demande : Prism et ses grammaires pèsent lourd au
 * démarrage alors que la coloration ne sert qu'à l'ouverture d'un diff.
 */
import { useEffect, useSyncExternalStore } from 'react';

export type Highlighter = typeof import('./index');

let loaded: Highlighter | null = null;
let pending: Promise<Highlighter> | null = null;
const listeners = new Set<() => void>();

/** Charge Prism (une seule fois) ; les composants abonnés sont redessinés ensuite. */
export function loadHighlighter(): Promise<Highlighter> {
  pending ??= import('./index').then((module) => {
    loaded = module;
    listeners.forEach((listener) => listener());
    return module;
  });
  return pending;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Le module de coloration une fois chargé (`null` avant, ou si `enabled` est faux).
 *
 * Astuce React : `useSyncExternalStore` abonne un composant à une valeur gérée hors de
 * React (ici une variable de module) ; il est redessiné quand elle change.
 */
export function useHighlighter(enabled: boolean): Highlighter | null {
  const module = useSyncExternalStore(subscribe, () => loaded);
  useEffect(() => {
    if (enabled && !loaded) void loadHighlighter();
  }, [enabled]);
  return enabled ? module : null;
}
