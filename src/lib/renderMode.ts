/*
 * Affichage allégé (Réglages › Apparence) : sans carte graphique (machine virtuelle,
 * serveur) ou dans une session Bureau à distance, WebView2 dessine tout sur le processeur.
 * Flous (`backdrop-filter`), grandes ombres et animations y coûtent cher : l'interface
 * saccade et la frappe prend du retard. Ce module détecte ces situations ; en mode
 * « Automatique », `data-lite` est alors posé sur <html> (voir hooks/useTheme.ts et
 * styles/app.css) et motion réduit ses animations (App.tsx).
 */
import { create } from 'zustand';
import { backend } from './backend';

/** Réglage de l'affichage allégé. */
export type LiteMode = 'auto' | 'on' | 'off';

/** Moteurs de rendu logiciels : rendu WebGL de Chromium, pilote de base de Windows, Mesa. */
const SOFTWARE_RENDERERS = /swiftshader|basic render driver|llvmpipe|softpipe/i;

/** Rendu sans carte graphique : moteur WebGL logiciel, ou pas de WebGL du tout (`null`). */
export function isSoftwareRenderer(renderer: string | null): boolean {
  return renderer === null || SOFTWARE_RENDERERS.test(renderer);
}

/** Ce qui justifie l'affichage allégé en mode « Automatique ». */
export interface RenderEnv {
  /** Moteur WebGL (« ANGLE (Google, Vulkan… SwiftShader…) »…), `null` sans WebGL. */
  renderer: string | null;
  /** Rendu logiciel (voir `isSoftwareRenderer`). */
  software: boolean;
  /** Session Windows ouverte à distance (lue par le moteur, `GetSystemMetrics`). */
  remote: boolean;
  /** Taille du texte demandée au système (Réglages › Apparence › Taille de l'interface). */
  textScale: number;
}

/** Affichage allégé actif : forcé, ou automatique et justifié par l'environnement. */
export function liteActive(mode: LiteMode, env: Pick<RenderEnv, 'software' | 'remote'>) {
  return mode === 'on' || (mode === 'auto' && (env.software || env.remote));
}

/** Environnement détecté au démarrage (`initRenderEnv`) ; rien de détecté avant. */
export const useRenderEnv = create<RenderEnv>(() => ({
  renderer: '',
  software: false,
  remote: false,
  textScale: 1,
}));

/** Nom du moteur WebGL (`null` sans WebGL) ; le contexte de test est libéré aussitôt. */
function webglRenderer(): string | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return null;
  }
}

let started = false;

/**
 * Détecte le rendu (avant le premier affichage : pas un instant de flou en trop) puis
 * demande au moteur si la session est à distance, et la taille du texte du système. Une
 * session peut être reprise à distance, ou sur place, et la taille du texte changer :
 * revérifié quand la fenêtre reprend le focus.
 */
export function initRenderEnv() {
  if (started) return;
  started = true;
  const renderer = webglRenderer();
  useRenderEnv.setState({ renderer, software: isSoftwareRenderer(renderer) });
  const check = () =>
    void backend
      .displayInfo()
      .then(({ remoteSession, textScale }) => {
        const env = useRenderEnv.getState();
        // Store réécrit seulement si quelque chose a changé (pas de rendu pour rien).
        if (env.remote !== remoteSession || env.textScale !== textScale)
          useRenderEnv.setState({ remote: remoteSession, textScale });
      })
      .catch(() => undefined);
  check();
  window.addEventListener('focus', check);
}
