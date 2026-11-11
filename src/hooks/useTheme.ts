import { useLayoutEffect, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { HIGH_CONTRAST_THEMES, isHighContrast, themeFor, type ThemeKind } from '../lib/themes';
import { useDisplay } from '../store/display';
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

/** Animations voulues : réglage de l'application et préférence du système. */
function useMotionWanted() {
  const enabled = useSettings((s) => s.animations);
  const reduced = useMedia(motionQuery);
  return enabled && !reduced;
}

/** Animations actives : voulues (réglage, système) et hors affichage léger. */
export function useAnimations() {
  const wanted = useMotionWanted();
  const lite = useLite();
  return wanted && !lite;
}

/** Rendu matériel absent (rendu logiciel ou bureau à distance) : détecté au démarrage. */
export const useNoHardwareRendering = () => useDisplay((s) => s.software || s.remote);

/**
 * Affichage léger (Réglages › Apparence) : forcé, désactivé, ou automatique quand aucun
 * rendu matériel n'est disponible. Retire flous, grandes ombres et animations (`data-lite`,
 * styles/app.css ; `MotionConfig` dans App.tsx).
 */
export function useLite(): boolean {
  const mode = useSettings((s) => s.liteMode);
  const auto = useNoHardwareRendering();
  return mode === 'on' || (mode === 'auto' && auto);
}

/**
 * Applique les réglages d'apparence sur `<html>` : thème (`data-palette`, `data-kind`, voir
 * styles/themes.css) et variables CSS.
 */
export function useTheme(): ThemeKind {
  // Astuce React : `useShallow` sur les seuls champs lus ; sans sélecteur, tout changement
  // de réglage redessinerait l'application entière (ce hook est appelé par App).
  const {
    accent: chosenAccent,
    density,
    codeFont,
    codeSize,
  } = useSettings(
    useShallow((s) => ({
      accent: s.accent,
      density: s.density,
      codeFont: s.codeFont,
      codeSize: s.codeSize,
    })),
  );
  // `data-motion` suit le seul réglage : l'affichage léger garde les indicateurs de
  // progression (rotation), que `data-motion='off'` arrête.
  const animations = useMotionWanted();
  const lite = useLite();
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
