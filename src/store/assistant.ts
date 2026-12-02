import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import { hold } from './operations';
import type {
  AgentKind,
  AgentStatus,
  AssistantEntry,
  AssistantPermissionMode,
  AssistantThread,
  AssistantUpdate,
  AssistantWork,
} from '../lib/types';

/**
 * Assistant : agents de code locaux (GitHub Copilot CLI, Claude Code) dans un fil de
 * discussion par dépôt. Le moteur garde l'historique (fichiers locaux) et relaie les
 * événements ; ce store en tient la copie affichée.
 *
 * - `threads[dépôt]` : fils du dépôt, les plus récents d'abord (lus à l'ouverture du panneau).
 * - `transcripts[fil]` : entrées d'un fil, lues à son ouverture puis complétées en direct.
 * - `active[dépôt]` : fil affiché (`null` : nouveau fil).
 *
 * Astuce React : le store vit hors des composants ; un composant ne lit que le champ dont
 * il a besoin (`useAssistant((s) => s.transcripts[id])`), il ne se redessine pas quand un
 * autre fil reçoit un événement.
 */
interface AssistantState {
  agents: AgentStatus[] | null;
  threads: Record<string, AssistantThread[]>;
  transcripts: Record<string, AssistantEntry[]>;
  active: Record<string, string | null>;
  /** Travail laissé dans le worktree de chaque fil (relu à l'affichage et en fin de tour). */
  work: Record<string, AssistantWork>;
  /** Choix du dernier fil créé, repris pour le suivant. */
  agent: AgentKind;
  isolate: boolean;
  /** Mode d'autorisation du dernier choix, repris pour les nouveaux fils. */
  permissionMode: AssistantPermissionMode;
  loadAgents: (force?: boolean) => Promise<void>;
  loadThreads: (repo: string) => Promise<void>;
  loadWork: (repo: string, threadId: string) => Promise<void>;
  /** Affiche un fil (`null` : nouveau fil), son historique lu au besoin. */
  select: (repo: string, threadId: string | null) => Promise<void>;
  setAgent: (agent: AgentKind) => void;
  setIsolate: (isolate: boolean) => void;
  setPermissionMode: (mode: AssistantPermissionMode) => void;
  /** Fil créé ou mis à jour : ajouté à la liste de son dépôt (moteur, actions). */
  upsert: (repo: string, thread: AssistantThread) => void;
  /** Fil supprimé. */
  drop: (repo: string, threadId: string) => void;
  /** Entrée reçue du moteur. */
  receive: (update: AssistantUpdate) => void;
}

/** Fils dont l'historique est en cours de lecture : entrées reçues entre-temps. */
const loading = new Map<string, AssistantEntry[]>();

/**
 * Fils en cours dans la copie de travail (sans worktree), par dépôt : tant qu'il y en a un, le
 * dépôt est tenu (« Travail de l'assistant ») et les opérations de l'utilisateur attendent ; un
 * fil dans un worktree ne touche pas la copie de travail.
 */
const inPlace = new Map<string, { threads: Set<string>; release: () => void }>();

function trackHold(repo: string, thread: AssistantThread) {
  const working = thread.busy && !thread.worktree;
  const current = inPlace.get(repo);
  if (working) {
    if (current) current.threads.add(thread.id);
    else inPlace.set(repo, { threads: new Set([thread.id]), release: hold(repo, 'assistant') });
  } else if (current?.threads.delete(thread.id) && current.threads.size === 0) {
    current.release();
    inPlace.delete(repo);
  }
}

const sortThreads = (list: AssistantThread[]) =>
  [...list].sort((a, b) => b.updatedAt - a.updatedAt);

export const useAssistant = create<AssistantState>()(
  persist(
    (set, get) => ({
      agents: null,
      threads: {},
      transcripts: {},
      active: {},
      work: {},
      agent: 'copilot',
      isolate: true,
      permissionMode: 'ask',
      async loadAgents(force) {
        if (get().agents && !force) return;
        try {
          const agents = await backend.assistantAgents();
          // Agent choisi absent de ce poste, l'autre installé : on prend l'autre.
          const chosen = agents.find((a) => a.kind === get().agent);
          const other = agents.find((a) => a.kind !== get().agent && a.installed);
          set(chosen && !chosen.installed && other ? { agents, agent: other.kind } : { agents });
        } catch {
          set({ agents: [] });
        }
      },
      async loadThreads(repo) {
        try {
          const list = await backend.assistantThreads(repo);
          set((s) => ({ threads: { ...s.threads, [repo]: list } }));
        } catch {
          // Historique illisible : la liste reste vide.
          set((s) => ({ threads: { ...s.threads, [repo]: s.threads[repo] ?? [] } }));
        }
      },
      async loadWork(repo, threadId) {
        const thread = get().threads[repo]?.find((t) => t.id === threadId);
        if (!thread?.worktree) return;
        try {
          const work = await backend.assistantWork(repo, threadId);
          const before = get().work[threadId];
          // Store réécrit seulement si le travail a changé.
          if (
            before?.exists !== work.exists ||
            before.changes !== work.changes ||
            before.commits !== work.commits
          )
            set((s) => ({ work: { ...s.work, [threadId]: work } }));
        } catch {
          // Worktree illisible : pas d'actions de fin.
        }
      },
      async select(repo, threadId) {
        set((s) => ({ active: { ...s.active, [repo]: threadId } }));
        if (threadId) void get().loadWork(repo, threadId);
        if (!threadId || get().transcripts[threadId] || loading.has(threadId)) return;
        loading.set(threadId, []);
        let entries: AssistantEntry[] = [];
        try {
          entries = await backend.assistantTranscript(repo, threadId);
        } catch {
          // Fichier illisible : fil vide.
        }
        // Entrées arrivées pendant la lecture, après la dernière lue.
        const last = entries[entries.length - 1]?.at ?? 0;
        const late = (loading.get(threadId) ?? []).filter((e) => e.at > last);
        loading.delete(threadId);
        set((s) => ({ transcripts: { ...s.transcripts, [threadId]: [...entries, ...late] } }));
      },
      setAgent: (agent) => set({ agent }),
      setIsolate: (isolate) => set({ isolate }),
      setPermissionMode: (permissionMode) => set({ permissionMode }),
      upsert(repo, thread) {
        trackHold(repo, thread);
        set((s) => {
          const list = s.threads[repo] ?? [];
          const at = list.findIndex((t) => t.id === thread.id);
          const next = at < 0 ? [thread, ...list] : list.map((t, i) => (i === at ? thread : t));
          return { threads: { ...s.threads, [repo]: sortThreads(next) } };
        });
      },
      drop(repo, threadId) {
        const thread = get().threads[repo]?.find((t) => t.id === threadId);
        if (thread) trackHold(repo, { ...thread, busy: false });
        set((s) => {
          const transcripts = { ...s.transcripts };
          delete transcripts[threadId];
          const work = { ...s.work };
          delete work[threadId];
          return {
            threads: {
              ...s.threads,
              [repo]: (s.threads[repo] ?? []).filter((t) => t.id !== threadId),
            },
            transcripts,
            work,
            active: s.active[repo] === threadId ? { ...s.active, [repo]: null } : s.active,
          };
        });
      },
      receive({ repo, thread, entry }) {
        const known = (get().threads[repo] ?? []).some((t) => t.id === thread.id);
        get().upsert(repo, thread);
        if (!entry) return;
        // Fin d'un tour : ce que l'agent a laissé dans le worktree a pu changer.
        if (entry.kind === 'event' && entry.event.type === 'turn-ended')
          void get().loadWork(repo, thread.id);
        const buffered = loading.get(thread.id);
        if (buffered) {
          buffered.push(entry);
          return;
        }
        set((s) => {
          const current = s.transcripts[thread.id];
          // Historique pas encore lu : sauf pour un fil tout nouveau, il le sera à l'ouverture.
          if (!current && known) return {};
          return { transcripts: { ...s.transcripts, [thread.id]: [...(current ?? []), entry] } };
        });
      },
    }),
    {
      name: 'gitsune.assistant',
      version: 1,
      // Seuls les choix sont gardés : les fils viennent du moteur.
      partialize: (s) => ({
        agent: s.agent,
        isolate: s.isolate,
        permissionMode: s.permissionMode,
      }),
    },
  ),
);

let listening = false;

/** Écoute les événements des agents (une fois, au premier affichage du panneau). */
export function listenAssistant() {
  if (listening) return;
  listening = true;
  backend.onAssistant((update) => useAssistant.getState().receive(update));
}

/** Fils en cours (tour d'un agent) d'un dépôt : badge du bouton de l'assistant. */
export const useAssistantBusy = (repo: string) =>
  useAssistant((s) => (s.threads[repo] ?? []).some((t) => t.busy));
