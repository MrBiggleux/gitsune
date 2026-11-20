import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { backend } from '../lib/backend';
import { liteActive, useRenderEnv } from '../lib/renderMode';
import { HIGH_CONTRAST_THEMES, isHighContrast, themeFor, type ThemeKind } from '../lib/themes';
import { CODE_FONTS, ROW_HEIGHTS, useSettings } from '../store/settings';

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const contrastQuery = window.matchMedia('(prefers-contrast: more)');
/** Couleurs forcées : thème de contraste de Windows (le navigateur impose ses couleurs). */
const forcedQuery = window.matchMedia('(forced-colors: active)');

/** Suit une media query (astuce React : `useSyncExternalStore` pour une source externe). */
function useMedia(query: MediaQueryList) {
  return useSyncExternalStore(
    (notify) => {
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => query.matches,
  );
}

/**
 * Couleurs forcées du système suivies (réglage « Contraste élevé du système ») : Gitsune
 * reprend alors les couleurs du thème de contraste (voir styles/themes.css, `data-forced`).
 */
export function useForcedColors(): boolean {
  const follow = useSettings((s) => s.systemContrast);
  return useMedia(forcedQuery) && follow;
}

/**
 * Famille affichée : celle du mode choisi, ou celle du système. En couleurs forcées, celle
 * du thème de contraste (le navigateur la reflète dans `prefers-color-scheme`).
 */
export function useThemeKind(): ThemeKind {
  const theme = useSettings((s) => s.theme);
  const systemDark = useMedia(darkQuery);
  const forced = useForcedColors();
  if (forced || theme === 'system') return systemDark ? 'dark' : 'light';
  return theme;
}

/**
 * Thème affiché pour la famille `kind` : celui choisi, ou celui à contraste élevé quand le
 * système en demande un (et que le réglage le suit).
 */
export function useThemePalette(kind: ThemeKind): string {
  const chosen = useSettings((s) => (kind === 'dark' ? s.darkTheme : s.lightTheme));
  const follow = useSettings((s) => s.systemContrast);
  // Astuce React : deux appels séparés, jamais `a || useMedia(…)` (un hook ne s'appelle pas
  // sous condition : l'ordre des hooks doit rester le même à chaque rendu).
  const contrast = useMedia(contrastQuery);
  const forced = useMedia(forcedQuery);
  return follow && (contrast || forced) ? HIGH_CONTRAST_THEMES[kind] : themeFor(kind, chosen);
}

/** Le système demande un contraste élevé. */
export const useSystemContrast = () => useMedia(contrastQuery);

/** Un thème de contraste du système impose ses couleurs (Windows). */
export const useSystemForcedColors = () => useMedia(forcedQuery);

/**
 * Affichage allégé actif (Réglages › Apparence) : choisi, ou automatique sans carte
 * graphique ou dans une session à distance (voir lib/renderMode.ts).
 */
export function useLiteMode(): boolean {
  const mode = useSettings((s) => s.liteMode);
  // Astuce React : deux sélecteurs étroits (un booléen chacun) plutôt que tout l'objet ;
  // le composant ne se re-rend que si l'un d'eux change.
  const software = useRenderEnv((s) => s.software);
  const remote = useRenderEnv((s) => s.remote);
  return liteActive(mode, { software, remote });
}

/**
 * Animations actives : réglage de l'application et préférence du système ; aucune en
 * affichage allégé (chaque image y est dessinée par le processeur).
 */
export function useAnimations() {
  const enabled = useSettings((s) => s.animations);
  const reduced = useMedia(motionQuery);
  const lite = useLiteMode();
  return enabled && !reduced && !lite;
}

/** Taille effective de l'interface (1 : 100 %) : choisie, ou celle du système. */
export function useUiScale(): number {
  const uiScale = useSettings((s) => s.uiScale);
  const system = useRenderEnv((s) => s.textScale);
  return uiScale === 'system' ? system : uiScale / 100;
}

/**
 * Applique la taille de l'interface : zoom de la vue web (Tauri), comme Ctrl+ dans un
 * navigateur. Tout grandit d'un bloc : textes, icônes, espacements, et les listes
 * virtualisées mesurent toujours en px CSS.
 */
export function useApplyUiScale() {
  const scale = useUiScale();
  useEffect(() => {
    void backend.setUiZoom(scale).catch(() => undefined);
  }, [scale]);
}

/**
 * Applique les réglages d'apparence sur `<html>` : thème (`data-palette`, `data-kind`, voir
 * styles/themes.css), animations (`data-motion`), affichage allégé (`data-lite`) et variables
 * CSS.
 */
export function useTheme(): ThemeKind {
  const { accent: chosenAccent, density, codeFont, codeSize } = useSettings();
  const animations = useAnimations();
  const lite = useLiteMode();
  const kind = useThemeKind();
  const palette = useThemePalette(kind);
  const forced = useForcedColors();
  // Contraste élevé : l'accent du thème, choisi pour rester lisible.
  const accent = isHighContrast(palette) ? '' : chosenAccent;

  // Avant l'affichage (astuce React : `useLayoutEffect`), pour ne jamais montrer un
  // instant l'ancien thème.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.kind = kind;
    root.dataset.palette = palette;
    if (forced) root.dataset.forced = 'on';
    else delete root.dataset.forced;
    root.dataset.motion = animations ? 'on' : 'off';
    // Affichage allégé : sans flou ni grandes ombres (styles/app.css, styles/themes.css).
    if (lite) root.dataset.lite = 'on';
    else delete root.dataset.lite;
    if (accent) root.style.setProperty('--accent', accent);
    else root.style.removeProperty('--accent');
    root.style.setProperty('--font-code', CODE_FONTS[codeFont] ?? CODE_FONTS.system);
    root.style.setProperty('--code-size', `${codeSize}px`);
    root.style.setProperty('--row-height', `${ROW_HEIGHTS[density]}px`);
  }, [kind, palette, forced, accent, density, codeFont, codeSize, animations, lite]);

  return kind;
}
