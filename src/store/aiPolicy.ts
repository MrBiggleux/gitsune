import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { AiPolicy } from '../lib/types';
import { useSettings } from './settings';

/**
 * Règle du poste pour l'IA (`GITSUNE_AI`, posée par l'administrateur), lue au démarrage :
 * `off` coupe toutes les fonctions IA (l'interrupteur « Fonctions IA » est éteint et
 * verrouillé), `local` ne permet que le modèle local (ni assistant, ni services en ligne). Le
 * moteur refuse de toute façon ce qu'elle interdit : l'interface ne fait que le montrer.
 */
export const useAiPolicy = create<AiPolicy>()(() => ({
  disabled: false,
  localOnly: false,
  variable: 'GITSUNE_AI',
}));

export async function initAiPolicy() {
  try {
    const policy = await backend.aiPolicy();
    useAiPolicy.setState(policy);
    if (policy.disabled && useSettings.getState().aiEnabled)
      useSettings.getState().set({ aiEnabled: false });
  } catch {
    // Règle illisible : rien de plus que les réglages.
  }
}

const agentsPermitted = (p: AiPolicy) => !p.disabled && !p.localOnly;

/** Assistant (agents de code) affiché : fonctions IA activées et permis par la règle du poste. */
export const useAssistantAllowed = () => {
  const enabled = useSettings((s) => s.aiEnabled);
  const permitted = useAiPolicy(agentsPermitted);
  return enabled && permitted;
};

/** Même chose hors d'un composant (raccourci clavier). */
export const assistantAllowed = () =>
  useSettings.getState().aiEnabled && agentsPermitted(useAiPolicy.getState());
