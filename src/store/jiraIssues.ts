import { useEffect } from 'react';
import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { RuleMatch } from '../lib/links';
import type { JiraIssue } from '../lib/types';
import { useJira } from './jira';
import { errorText } from './toasts';

/**
 * Tickets Jira cités dans les commits : demandés par lots (une requête par site pour tous
 * ceux d'un écran, après un court délai), gardés en mémoire et redemandés après
 * `STALE` (statut ou assignation changés). Les erreurs restent silencieuses : la pastille
 * garde son simple lien ; le site en erreur n'est pas réinterrogé avant `RETRY`.
 */
interface Entry {
  /** `null` : ticket introuvable ou invisible pour ce compte. */
  issue: JiraIssue | null;
  at: number;
}

interface JiraIssuesState {
  /** Par site : ticket de chaque clé. */
  known: Record<string, Record<string, Entry>>;
  /** Dernière erreur d'un site (réglages), ou absente. */
  errors: Record<string, string>;
  request: (siteId: string, key: string) => void;
  /** Oublie un site (réglages changés : jeton, adresse). */
  reset: (siteId: string) => void;
}

const DELAY = 200;
const STALE = 10 * 60_000;
const RETRY = 2 * 60_000;
const BATCH = 100;

// Hors état (pas de rendu) : clés en attente, en cours, et site en pause après une erreur.
const pending = new Map<string, Set<string>>();
const inFlight = new Map<string, Set<string>>();
const pausedUntil = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

export const useJiraIssues = create<JiraIssuesState>()((set, get) => {
  const flush = async (siteId: string) => {
    timers.delete(siteId);
    const keys = [...(pending.get(siteId) ?? [])];
    pending.delete(siteId);
    const site = useJira.getState().sites.find((s) => s.id === siteId);
    if (!site || !keys.length) return;
    const busy = inFlight.get(siteId) ?? new Set<string>();
    keys.forEach((k) => busy.add(k));
    inFlight.set(siteId, busy);
    try {
      for (let i = 0; i < keys.length; i += BATCH) {
        const chunk = keys.slice(i, i + BATCH);
        const issues = await backend.jiraIssues(site, chunk);
        const at = Date.now();
        const byKey = new Map(issues.map((issue) => [issue.key, issue]));
        set((s) => {
          const current = { ...(s.known[siteId] ?? {}) };
          for (const key of chunk) current[key] = { issue: byKey.get(key) ?? null, at };
          const errors = { ...s.errors };
          delete errors[siteId];
          return { known: { ...s.known, [siteId]: current }, errors };
        });
      }
    } catch (error) {
      pausedUntil.set(siteId, Date.now() + RETRY);
      set((s) => ({ errors: { ...s.errors, [siteId]: errorText(error) } }));
    } finally {
      keys.forEach((k) => busy.delete(k));
    }
  };

  return {
    known: {},
    errors: {},
    request(siteId, key) {
      const entry = get().known[siteId]?.[key];
      if (entry && Date.now() - entry.at < STALE) return;
      if ((pausedUntil.get(siteId) ?? 0) > Date.now()) return;
      if (inFlight.get(siteId)?.has(key)) return;
      const queue = pending.get(siteId) ?? new Set<string>();
      queue.add(key);
      pending.set(siteId, queue);
      if (!timers.has(siteId))
        timers.set(
          siteId,
          setTimeout(() => void flush(siteId), DELAY),
        );
    },
    reset(siteId) {
      pausedUntil.delete(siteId);
      set((s) => {
        const known = { ...s.known };
        delete known[siteId];
        const errors = { ...s.errors };
        delete errors[siteId];
        return { known, errors };
      });
    },
  };
});

/**
 * Ticket `key` du site `siteId` (`undefined` : pas encore connu), demandé à l'affichage.
 * Astuce React : le sélecteur ne lit qu'une case du cache ; la pastille ne se redessine que
 * quand son propre ticket arrive.
 */
export function useJiraIssue(siteId: string, key: string) {
  const entry = useJiraIssues((s) => s.known[siteId]?.[key]);
  useEffect(() => {
    useJiraIssues.getState().request(siteId, key);
  }, [siteId, key]);
  return entry?.issue;
}

/** Ticket d'une référence trouvée par un site Jira (`link.jiraSite`). */
export const useLinkIssue = (link: RuleMatch) =>
  useJiraIssue(link.jiraSite ?? '', link.text.toUpperCase());
