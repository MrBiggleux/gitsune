import { useEffect } from 'react';
import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { AiStatus } from '../lib/types';
import { useSettings } from './settings';

/** État des aides IA : clé enregistrée ou non (lue une fois, puis à chaque changement). */
interface AssistState {
  status: AiStatus | null;
  load: () => Promise<void>;
}

export const useAssist = create<AssistState>()((set) => ({
  status: null,
  async load() {
    const status = await backend.aiStatus().catch(() => ({ anthropicKey: false }));
    set({ status });
  },
}));

/** Aides IA utilisables : un fournisseur choisi et sa clé enregistrée. */
export function useAiReady(): boolean {
  const provider = useSettings((s) => s.aiProvider);
  const hasKey = useAssist((s) => !!s.status?.anthropicKey);
  const loaded = useAssist((s) => s.status !== null);
  // Clé lue au premier besoin (un seul appel : `status` reste ensuite renseigné).
  useEffect(() => {
    if (provider === 'anthropic' && !loaded) void useAssist.getState().load();
  }, [provider, loaded]);
  return provider === 'anthropic' && hasKey;
}
