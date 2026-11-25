import { create } from 'zustand';
import { backend } from '../lib/backend';
import { needsConfirmation, REFUSED, runMcpRequest } from '../lib/mcpRequests';
import type { McpRequest } from '../lib/types';
import { appLog, errorForLog } from '../lib/appLog';

/**
 * Demandes des outils MCP d'écriture en attente de confirmation, la plus ancienne d'abord
 * (affichée par `McpRequestDialog`). Une seule s'exécute à la fois ; les opérations d'un même
 * dépôt sont de toute façon exclusives (`store/operations.ts`).
 */
interface McpRequestsState {
  queue: McpRequest[];
  push: (request: McpRequest) => void;
  remove: (id: string) => void;
}

export const useMcpRequests = create<McpRequestsState>()((set) => ({
  queue: [],
  push: (request) => set((s) => ({ queue: [...s.queue, request] })),
  remove: (id) => set((s) => ({ queue: s.queue.filter((r) => r.id !== id) })),
}));

/** Exécutions sérialisées : une demande attend la fin de la précédente. */
let chain: Promise<unknown> = Promise.resolve();

/** Réponse de l'utilisateur : exécution (puis compte rendu à l'assistant) ou refus. */
export function answerMcpRequest(request: McpRequest, allow: boolean) {
  useMcpRequests.getState().remove(request.id);
  if (!allow) {
    void backend.mcpReply(request.id, false, REFUSED).catch(() => undefined);
    return;
  }
  chain = chain.then(async () => {
    const outcome = await runMcpRequest(request).catch((error: unknown) => {
      appLog.warn(`demande MCP ${request.tool} : ${errorForLog(error)}`);
      return { ok: false, message: errorForLog(error) };
    });
    await backend.mcpReply(request.id, outcome.ok, outcome.message).catch(() => undefined);
  });
}

let listening = false;

/** Écoute les demandes du pont MCP (une fois, au démarrage). */
export function initMcpRequests() {
  if (listening) return;
  listening = true;
  backend.onMcpRequest((request) => {
    if (needsConfirmation(request)) useMcpRequests.getState().push(request);
    else answerMcpRequest(request, true);
  });
}
