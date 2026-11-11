import { create } from 'zustand';
import { backend } from '../lib/backend';
import { detectSoftwareRendering } from '../lib/display';

interface DisplayState {
  /** Rendu au processeur (pas de GPU disponible pour la webview). */
  software: boolean;
  /** Session Windows ouverte à distance (Bureau à distance). */
  remote: boolean;
}

/**
 * Conditions d'affichage détectées : décident de l'affichage léger en mode automatique
 * (Réglages › Apparence, voir hooks/useTheme.ts). Le rendu est sondé avant le premier
 * affichage ; la session à distance est demandée au moteur au démarrage.
 */
export const useDisplay = create<DisplayState>()(() => ({
  software: detectSoftwareRendering(),
  remote: false,
}));

/** Demande au moteur si la session est ouverte à distance (une fois, au démarrage). */
export function initDisplay() {
  backend
    .remoteSession()
    .then((remote) => {
      if (remote) useDisplay.setState({ remote });
    })
    .catch(() => {});
}
