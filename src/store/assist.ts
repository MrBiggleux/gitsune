import { useEffect } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import {
  DEFAULT_MODELS,
  promptLanguage,
  withoutThinking,
  type AiKeyHolder,
  type AiProvider,
  type AiService,
} from '../lib/assist';
import { backend } from '../lib/backend';
import type { AiAnswer, AiStatus, AiText, CopilotStatus } from '../lib/types';
import { useSettings, type SettingsState } from './settings';
import { notify } from './toasts';
import { useUi } from './ui';

/** État des aides IA : clés enregistrées et GitHub Copilot CLI (lus au premier besoin). */
interface AssistState {
  status: AiStatus | null;
  copilot: CopilotStatus | null;
  load: () => Promise<void>;
  loadCopilot: () => Promise<void>;
}

const NO_KEYS: AiStatus = {
  anthropicKey: false,
  openaiKey: false,
  geminiKey: false,
  compatibleKey: false,
};

export const useAssist = create<AssistState>()((set) => ({
  status: null,
  copilot: null,
  async load() {
    const status = await backend.aiStatus().catch(() => NO_KEYS);
    set({ status });
  },
  async loadCopilot() {
    const copilot = await backend
      .copilotStatus()
      .catch((): CopilotStatus => ({ installed: false, version: null, auth: null }));
    set({ copilot });
  },
}));

/** Clé enregistrée pour un fournisseur à clé (dont le point d'accès compatible). */
export const hasKey = (status: AiStatus | null, provider: AiKeyHolder) =>
  !!status?.[`${provider}Key`];

type Endpoints = Pick<SettingsState, 'aiLocalUrl' | 'aiCompatibleUrl' | 'aiModels'>;

/** Modèle local configuré (adresse et modèle). */
const localReady = (s: Endpoints) => !!s.aiLocalUrl.trim() && !!s.aiModels.local?.trim();
/** Point d'accès compatible configuré (adresse et modèle ; la clé est lue au moteur). */
const compatibleReady = (s: Endpoints) =>
  !!s.aiCompatibleUrl.trim() && !!s.aiModels.compatible?.trim();

/** Adresse et modèle réglés, pour les fournisseurs qui en ont besoin (vrai pour les autres). */
const configuredFor = (provider: AiProvider, s: Endpoints) =>
  provider === 'local' ? localReady(s) : provider === 'compatible' ? compatibleReady(s) : true;

/**
 * Fournisseur prêt : sa clé enregistrée, Copilot CLI installée (la connexion se vérifie à
 * l'usage), pour un modèle local une adresse et un modèle choisis (le serveur peut être
 * arrêté : l'erreur le dira), pour un point d'accès compatible les deux et sa clé.
 */
function ready(
  provider: AiProvider,
  state: Pick<AssistState, 'status' | 'copilot'>,
  configured: boolean,
) {
  if (provider === 'local') return configured;
  if (provider === 'copilot') return !!state.copilot?.installed;
  if (provider === 'compatible') return configured && hasKey(state.status, 'compatible');
  return hasKey(state.status, provider);
}

/** Rien à lire du moteur pour savoir si le fournisseur est prêt. */
const loadedFor = (provider: AiProvider, state: Pick<AssistState, 'status' | 'copilot'>) =>
  provider === 'local' || (provider === 'copilot' ? state.copilot : state.status) !== null;

/**
 * Fonctions IA affichées (interrupteur de Réglages › IA) : désactivées, aucun bouton, menu ni
 * éditeur lié à l'IA n'apparaît.
 */
export const useAiEnabled = () => useSettings((s) => s.aiEnabled);

/** Aides IA utilisables : fonctions IA affichées et fournisseur prêt. */
export function useAiReady(): boolean {
  const enabled = useAiEnabled();
  const provider = useSettings((s) => s.aiProvider);
  // Astuce React : le sélecteur renvoie un booléen, le composant ne se redessine que s'il
  // change (pas à chaque frappe dans l'adresse).
  const configured = useSettings((s) => configuredFor(s.aiProvider, s));
  const isReady = useAssist((s) => enabled && ready(provider, s, configured));
  const loaded = useAssist((s) => loadedFor(provider, s));
  // État lu au premier besoin (un seul appel : il reste ensuite renseigné).
  useEffect(() => {
    if (!enabled || loaded) return;
    const state = useAssist.getState();
    void (provider === 'copilot' ? state.loadCopilot() : state.load());
  }, [enabled, provider, loaded]);
  return isReady;
}

/** Même test hors d'un composant (actions lancées d'un menu, de la palette…). */
async function aiReady() {
  const { aiEnabled, aiProvider: provider } = useSettings.getState();
  if (!aiEnabled) return false;
  const state = useAssist.getState();
  if (!loadedFor(provider, state))
    await (provider === 'copilot' ? state.loadCopilot() : state.load());
  return ready(provider, useAssist.getState(), configuredFor(provider, useSettings.getState()));
}

/** Lance `action` si les aides IA sont prêtes, sinon ouvre Réglages › IA. */
export async function withAi(action: () => void) {
  if (await aiReady()) action();
  else openAiSettings();
}

/** Ouvre Réglages › IA (aides à configurer). */
export const openAiSettings = () => useUi.getState().open({ kind: 'settings', section: 'assist' });

/**
 * Fournisseur, modèle, adresse (modèle local ou point d'accès compatible) et langue de la
 * réponse, d'après les réglages.
 */
export function aiOptions() {
  const { aiProvider, aiModels, aiLocalUrl, aiCompatibleUrl, language } = useSettings.getState();
  const provider: AiService = aiProvider;
  return {
    provider,
    model: aiModels[provider] ?? DEFAULT_MODELS[provider],
    endpoint:
      provider === 'local'
        ? aiLocalUrl.trim()
        : provider === 'compatible'
          ? aiCompatibleUrl.trim()
          : undefined,
    language: promptLanguage(language),
  };
}

/**
 * Lance une demande IA : `onText` reçoit le texte cumulé à chaque morceau du flux. `opId`
 * est fourni par l'appelant quand il doit pouvoir l'interrompre (`backend.aiCancel`).
 */
export async function streamAi<T extends AiText>(
  start: (opId: string) => Promise<T>,
  onText: (text: string) => void,
  opId: string = crypto.randomUUID(),
): Promise<T> {
  let text = '';
  const stop = backend.onAiChunk((chunk) => {
    if (chunk.opId !== opId) return;
    text += chunk.text;
    onText(withoutThinking(text));
  });
  try {
    const result = await start(opId);
    return { ...result, text: withoutThinking(result.text) };
  } finally {
    stop();
  }
}

/* ── Explications de commits ─────────────────────────────────────────────── */

/** Explication d'un commit : texte (en cours de flux tant que `opId` est renseigné). */
export interface Explanation {
  text: string;
  opId: string | null;
  truncated: string[];
}

/**
 * Explications demandées pendant la session, par dépôt et commit : revenir sur un commit
 * déjà expliqué ne refait pas la demande (ni ne la refacture).
 */
export const useExplanations = create<{ items: Record<string, Explanation> }>()(() => ({
  items: {},
}));

export const explanationKey = (path: string, id: string) => `${path}\n${id}`;

function setExplanation(key: string, value: Explanation | null) {
  useExplanations.setState((s) => {
    const items = { ...s.items };
    if (value) items[key] = value;
    else delete items[key];
    return { items };
  });
}

/** Explique un commit (Réglages › IA s'ouvrent si les aides ne sont pas configurées). */
export async function explainCommit(path: string, id: string) {
  if (!(await aiReady())) return openAiSettings();
  const key = explanationKey(path, id);
  if (useExplanations.getState().items[key]?.opId) return;
  const opId = crypto.randomUUID();
  setExplanation(key, { text: '', opId, truncated: [] });
  try {
    const result = await streamAi(
      (op) => backend.aiExplainCommit({ path, commit: id, ...aiOptions() }, op),
      (text) => setExplanation(key, { text, opId, truncated: [] }),
      opId,
    );
    setExplanation(
      key,
      result.text ? { text: result.text, opId: null, truncated: result.truncated } : null,
    );
  } catch (error) {
    setExplanation(key, null);
    notify.error(t('assist.explain.failed'), error, { path });
  }
}

/** Arrête une explication en cours (le texte reçu est gardé). */
export function stopExplanation(path: string, id: string) {
  const opId = useExplanations.getState().items[explanationKey(path, id)]?.opId;
  if (opId) void backend.aiCancel(opId);
}

/** Oublie une explication (fermée par l'utilisateur). */
export const dismissExplanation = (path: string, id: string) =>
  setExplanation(explanationKey(path, id), null);

/* ── Réponses longues (revue, explication de branche) ────────────────────── */

/**
 * Réponse de l'IA affichée dans un dialogue ; `signature` : état de ce qui a été analysé
 * (index, pointes des branches) : la réponse est refaite seulement s'il a changé.
 */
export interface Answer extends Explanation {
  signature: string;
}

/** Dernière réponse par clé (voir `reviewKey`, `branchKey`), gardée pendant la session. */
export const useAnswers = create<{ items: Record<string, Answer> }>()(() => ({ items: {} }));

export const reviewKey = (path: string) => `review\n${path}`;
export const branchKey = (path: string, branch: string) => `branch\n${path}\n${branch}`;

function setAnswer(key: string, value: Answer | null) {
  useAnswers.setState((s) => {
    const items = { ...s.items };
    if (value) items[key] = value;
    else delete items[key];
    return { items };
  });
}

/** Lance une demande dont la réponse s'affiche au fil de l'eau sous `key`. */
async function ask(
  key: string,
  signature: string,
  start: (opId: string) => Promise<AiAnswer>,
  failed: string,
  path: string,
) {
  if (useAnswers.getState().items[key]?.opId) return;
  const opId = crypto.randomUUID();
  setAnswer(key, { text: '', opId, truncated: [], signature });
  try {
    const result = await streamAi(
      start,
      (text) => setAnswer(key, { text, opId, truncated: [], signature }),
      opId,
    );
    setAnswer(key, { text: result.text, opId: null, truncated: result.truncated, signature });
  } catch (error) {
    setAnswer(key, null);
    notify.error(failed, error, { path });
  }
}

/** Arrête la demande en cours sous `key` (le texte reçu est gardé). */
export function stopAnswer(key: string) {
  const opId = useAnswers.getState().items[key]?.opId;
  if (opId) void backend.aiCancel(opId);
}

/** Relit le diff indexé (`signature` : fichiers indexés et comptes de lignes). */
export const reviewStaged = (path: string, signature: string) =>
  ask(
    reviewKey(path),
    signature,
    (op) => backend.aiReview({ path, ...aiOptions() }, op),
    t('assist.review.failed'),
    path,
  );

/** Explique une branche par rapport à `base` (`signature` : pointes des deux branches). */
export const explainBranch = (
  path: string,
  branch: string,
  base: string | null,
  signature: string,
) =>
  ask(
    branchKey(path, branch),
    signature,
    (op) => backend.aiExplainBranch({ path, branch, base: base ?? undefined, ...aiOptions() }, op),
    t('assist.branch.failed'),
    path,
  );
