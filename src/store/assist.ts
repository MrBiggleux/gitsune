import { useEffect } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import {
  DEFAULT_MODELS,
  promptLanguage,
  type AiKeyedService,
  type AiProvider,
  type AiService,
} from '../lib/assist';
import { backend } from '../lib/backend';
import type { AiStatus, AiText, CopilotStatus } from '../lib/types';
import { useSettings } from './settings';
import { notify } from './toasts';
import { useUi } from './ui';

/** État des aides IA : clés enregistrées et GitHub Copilot CLI (lus au premier besoin). */
interface AssistState {
  status: AiStatus | null;
  copilot: CopilotStatus | null;
  load: () => Promise<void>;
  loadCopilot: () => Promise<void>;
}

const NO_KEYS: AiStatus = { anthropicKey: false, openaiKey: false, geminiKey: false };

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
      .catch((): CopilotStatus => ({ installed: false, version: null }));
    set({ copilot });
  },
}));

/** Clé enregistrée pour un fournisseur à clé. */
export const hasKey = (status: AiStatus | null, provider: AiKeyedService) =>
  !!status?.[`${provider}Key`];

/** Fournisseur prêt : sa clé enregistrée, ou Copilot CLI installée (la connexion se vérifie à l'usage). */
function ready(provider: AiProvider, state: Pick<AssistState, 'status' | 'copilot'>) {
  if (provider === 'copilot') return !!state.copilot?.installed;
  return hasKey(state.status, provider);
}

/**
 * Fonctions IA affichées (interrupteur de Réglages › IA) : désactivées, aucun bouton, menu ni
 * éditeur lié à l'IA n'apparaît.
 */
export const useAiEnabled = () => useSettings((s) => s.aiEnabled);

/** Aides IA utilisables : fonctions IA affichées et fournisseur prêt. */
export function useAiReady(): boolean {
  const enabled = useAiEnabled();
  const provider = useSettings((s) => s.aiProvider);
  const isReady = useAssist((s) => enabled && ready(provider, s));
  const loaded = useAssist((s) => (provider === 'copilot' ? s.copilot : s.status) !== null);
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
  if (provider === 'copilot' && !state.copilot) await state.loadCopilot();
  else if (provider !== 'copilot' && !state.status) await state.load();
  return ready(provider, useAssist.getState());
}

/** Ouvre Réglages › IA (aides à configurer). */
export const openAiSettings = () => useUi.getState().open({ kind: 'settings', section: 'assist' });

/** Fournisseur, modèle et langue de la réponse, d'après les réglages. */
export function aiOptions() {
  const { aiProvider, aiModels, language } = useSettings.getState();
  const provider: AiService = aiProvider;
  return {
    provider,
    model: aiModels[provider] ?? DEFAULT_MODELS[provider],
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
    onText(text);
  });
  try {
    return await start(opId);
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

/* ── Revues avant commit ─────────────────────────────────────────────────── */

/** Revue du diff indexé ; `signature` : fichiers indexés relus (la revue suit l'index). */
export interface Review extends Explanation {
  signature: string;
}

/** Dernière revue de chaque dépôt : rouvrir le dialogue sans changement ne la refait pas. */
export const useReviews = create<{ items: Record<string, Review> }>()(() => ({ items: {} }));

function setReview(path: string, value: Review | null) {
  useReviews.setState((s) => {
    const items = { ...s.items };
    if (value) items[path] = value;
    else delete items[path];
    return { items };
  });
}

/** Relit le diff indexé (`signature` : état de l'index, voir `Review`). */
export async function reviewStaged(path: string, signature: string) {
  if (useReviews.getState().items[path]?.opId) return;
  const opId = crypto.randomUUID();
  setReview(path, { text: '', opId, truncated: [], signature });
  try {
    const result = await streamAi(
      (op) => backend.aiReview({ path, ...aiOptions() }, op),
      (text) => setReview(path, { text, opId, truncated: [], signature }),
      opId,
    );
    setReview(path, { text: result.text, opId: null, truncated: result.truncated, signature });
  } catch (error) {
    setReview(path, null);
    notify.error(t('assist.review.failed'), error, { path });
  }
}

/** Arrête la revue en cours d'un dépôt (le texte reçu est gardé). */
export function stopReview(path: string) {
  const opId = useReviews.getState().items[path]?.opId;
  if (opId) void backend.aiCancel(opId);
}
