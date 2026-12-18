import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { accountOf } from '../lib/actions';
import { githubNoreplyAvatar, gravatarHash, gravatarUrl } from '../lib/avatars';
import { backend } from '../lib/backend';
import type { AvatarRequest } from '../lib/types';
import { useSettings } from './settings';

/** Réponse de l'hébergeur pour une adresse (`url: null` : aucun compte lié). */
interface Cached {
  url: string | null;
  at: number;
}

/** Durée de validité : une semaine si trouvé, un jour sinon (l'adresse peut être liée depuis). */
const TTL_FOUND = 7 * 86_400_000;
const TTL_MISSING = 86_400_000;
/** Regroupement des demandes du graphe (défilement) avant l'appel à l'hébergeur. */
const DEBOUNCE = 250;

interface AvatarsState {
  /** Adresse (minuscules) → avatar chez l'hébergeur. */
  hosted: Record<string, Cached>;
  /** Adresse → empreinte Gravatar (calculée à la demande, Gravatar activé). */
  gravatar: Record<string, string>;
  /** Images qui n'ont pas pu être chargées (404 Gravatar, hors ligne…) : initiales. */
  failed: Record<string, true>;
  /** Demande les avatars de ces auteurs (dépôt `path`) ; déjà connus ou en cours : ignorés. */
  request: (path: string, requests: AvatarRequest[]) => void;
  markFailed: (url: string) => void;
}

const key = (email: string) => email.trim().toLowerCase();
const fresh = (c: Cached | undefined) =>
  !!c && Date.now() - c.at < (c.url ? TTL_FOUND : TTL_MISSING);

/** Adresses gardées au plus (les plus récentes) dans le stockage du navigateur. */
const MAX_STORED = 5000;
/** Écriture différée : une rafale de réponses (défilement du graphe) n'écrit qu'une fois. */
const WRITE_DELAY = 1000;

/** Réponses encore valables, les plus récentes d'abord, au plus `MAX_STORED`. */
export function prunedHosted(hosted: Record<string, Cached>): Record<string, Cached> {
  return Object.fromEntries(
    Object.entries(hosted)
      .filter(([, c]) => fresh(c))
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, MAX_STORED),
  );
}

type Stored = { hosted: Record<string, Cached> };

/**
 * Stockage des réponses : écrit seulement quand `hosted` change (pas pour une image en échec
 * ou une empreinte Gravatar), différé, purgé des entrées expirées et plafonné. Avant, tout
 * le cache était resérialisé dans localStorage à chaque modification du store.
 */
const storage: PersistStorage<Stored> = (() => {
  let written: Stored['hosted'] | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next: { name: string; value: StorageValue<Stored> } | null = null;
  const write = () => {
    timer = undefined;
    if (!next) return;
    const { name, value } = next;
    next = null;
    try {
      const state = { hosted: prunedHosted(value.state.hosted) };
      localStorage.setItem(name, JSON.stringify({ ...value, state }));
    } catch {
      // Stockage plein ou indisponible : le cache reste en mémoire pour la session.
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', write);
  return {
    getItem(name) {
      try {
        const text = localStorage.getItem(name);
        return text ? (JSON.parse(text) as StorageValue<Stored>) : null;
      } catch {
        return null;
      }
    },
    setItem(name, value) {
      if (value.state.hosted === written) return;
      written = value.state.hosted;
      next = { name, value };
      if (timer === undefined) timer = setTimeout(write, WRITE_DELAY);
    },
    removeItem(name) {
      next = null;
      try {
        localStorage.removeItem(name);
      } catch {
        // Rien à retirer.
      }
    },
  };
})();

// File d'attente par dépôt et adresses en cours de résolution (hors état : pas de rendu).
const queues = new Map<string, Map<string, string>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const pending = new Set<string>();

export const useAvatars = create<AvatarsState>()(
  persist(
    (set, get) => {
      async function flush(path: string) {
        const queue = queues.get(path);
        queues.delete(path);
        timers.delete(path);
        if (!queue?.size) return;
        const requests = [...queue].map(([email, sha]) => ({ email, sha }));
        try {
          const results = await backend.avatars(path, requests, await accountOf(path));
          const found = new Map(results.map((r) => [key(r.email), r.url]));
          const at = Date.now();
          set((s) => ({
            hosted: {
              ...s.hosted,
              ...Object.fromEntries(
                requests.map((r) => [key(r.email), { url: found.get(key(r.email)) ?? null, at }]),
              ),
            },
          }));
        } catch {
          // Hors ligne, jeton refusé… : on réessaiera au prochain affichage.
        } finally {
          for (const r of requests) pending.delete(key(r.email));
        }
        void hashes(requests.map((r) => r.email));
      }

      /** Empreintes Gravatar des adresses sans avatar chez l'hébergeur. */
      async function hashes(emails: string[]) {
        if (!useSettings.getState().gravatar) return;
        const missing = emails.map(key).filter((e) => !get().gravatar[e] && !get().hosted[e]?.url);
        if (!missing.length) return;
        const entries = await Promise.all(missing.map(async (e) => [e, await gravatarHash(e)]));
        set((s) => ({ gravatar: { ...s.gravatar, ...Object.fromEntries(entries) } }));
      }

      return {
        hosted: {},
        gravatar: {},
        failed: {},

        request(path, requests) {
          const { hosted } = get();
          const todo = requests.filter((r) => {
            const k = key(r.email);
            return r.email && !githubNoreplyAvatar(k) && !fresh(hosted[k]) && !pending.has(k);
          });
          void hashes(requests.map((r) => r.email));
          if (!todo.length) return;
          const queue = queues.get(path) ?? new Map<string, string>();
          for (const r of todo) {
            pending.add(key(r.email));
            queue.set(r.email, r.sha);
          }
          queues.set(path, queue);
          clearTimeout(timers.get(path));
          timers.set(
            path,
            setTimeout(() => void flush(path), DEBOUNCE),
          );
        },

        markFailed: (url) => {
          if (!get().failed[url]) set((s) => ({ failed: { ...s.failed, [url]: true } }));
        },
      };
    },
    {
      name: 'gitsune.avatars',
      // 2 : le committer recevait l'avatar de l'auteur, réponses gardées à redemander.
      version: 2,
      migrate: () => ({ hosted: {} }),
      // Seules les réponses des hébergeurs sont gardées (les empreintes se recalculent).
      partialize: ({ hosted }) => ({ hosted }),
      storage,
    },
  ),
);

/**
 * Avatar d'une adresse : noreply GitHub, puis compte de l'hébergeur, puis Gravatar (si
 * activé) ; `null` : initiales. Astuce React : le sélecteur ne renvoie qu'une chaîne, le
 * composant n'est redessiné que si l'avatar de CETTE adresse change.
 */
export function useAvatarUrl(email: string | undefined, size = 96): string | null {
  const gravatarOn = useSettings((s) => s.gravatar);
  return useAvatars((s) => {
    if (!email) return null;
    const k = key(email);
    const candidates = [
      githubNoreplyAvatar(k, size),
      s.hosted[k]?.url ?? null,
      gravatarOn && s.gravatar[k] ? gravatarUrl(s.gravatar[k], size) : null,
    ];
    return candidates.find((url) => url && !s.failed[url]) ?? null;
  });
}
