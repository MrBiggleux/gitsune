/**
 * Aides IA : modèles proposés, langue de la consigne et lecture de la réponse. Le moteur
 * (src-tauri/src/ai.rs) envoie la demande ; ce module ne dépend que de types.
 */
import type { Language } from '../i18n/languages';

/** Fournisseur des aides IA ; `off` : désactivées (par défaut, rien n'est envoyé). */
export type AiProvider = 'off' | 'anthropic';

/** Modèles Claude proposés, du plus rapide au plus capable (prix par million de jetons). */
export const CLAUDE_MODELS = [
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', price: '0,10 $ / 0,50 $' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', price: '2 $ / 10 $' },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', price: '4 $ / 20 $' },
] as const;

export type ClaudeModel = (typeof CLAUDE_MODELS)[number]['id'];

export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

/** Page de la console d'Anthropic où créer une clé d'API. */
export const CLAUDE_KEYS_URL = 'https://platform.claude.com/settings/keys';

/**
 * Langue de l'interface en toutes lettres, pour la consigne (le modèle rédige dans la langue
 * des derniers commits, et dans celle-ci à défaut).
 */
export const promptLanguage = (language: Language) =>
  ({ fr: 'French', en: 'English', sr: 'Serbian (Latin script)' })[language];

/** Texte reçu sans le bloc de code qui l'entoure parfois (« ```sh … ``` »), ni blancs en tête. */
export const withoutFence = (text: string) =>
  text
    .replace(/^\s*```[^\n]*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .replace(/^\s+/, '');

/**
 * Message de commit reçu (éventuellement incomplet, en cours de flux) : résumé (première
 * ligne) et description, sans bloc de code ni guillemets autour s'il y en a.
 */
export function splitCommitMessage(text: string): { summary: string; body: string } {
  const cleaned = withoutFence(text);
  const newline = cleaned.indexOf('\n');
  if (newline < 0) return { summary: cleaned.replace(/^["“«]\s*|\s*["”»]$/g, ''), body: '' };
  return {
    summary: cleaned.slice(0, newline).trim(),
    body: cleaned
      .slice(newline + 1)
      .replace(/^\s*\n/, '')
      .trimEnd(),
  };
}
