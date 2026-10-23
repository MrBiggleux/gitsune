import { useMemo } from 'react';
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { cleanPatterns, refMatches } from '../lib/branchPatterns';
import type { PullStrategy, RefInfo, RepoSettings, RepoSettingsInfo } from '../lib/types';
import { useSettings } from './settings';

/**
 * Paramètres propres à chaque dépôt (`.git/config`) : branche principale, branches
 * protégées et masquées, pull, récupération, signature, convention des messages… Lus une
 * fois par dépôt (au premier chargement, ou pour un onglet d'arrière-plan), relus après
 * chaque enregistrement.
 */
interface RepoSettingsState {
  infos: Record<string, RepoSettingsInfo>;
  /** Branches masquées montrées quand même (bascule de la barre latérale), par dépôt. */
  showHidden: Record<string, boolean>;
  /** Paramètres du dépôt, lus au besoin (`force` : relus). `null` : illisibles. */
  load: (path: string, force?: boolean) => Promise<RepoSettingsInfo | null>;
  /** Enregistre (en cas d'échec, l'erreur est renvoyée à l'appelant). */
  save: (path: string, settings: RepoSettings) => Promise<RepoSettingsInfo>;
  toggleHidden: (path: string) => void;
}

// Lectures en cours : plusieurs demandes simultanées n'en font qu'une.
const loading = new Map<string, Promise<RepoSettingsInfo | null>>();

export const useRepoSettings = create<RepoSettingsState>()((set, get) => ({
  infos: {},
  showHidden: {},
  load(path, force = false) {
    const known = get().infos[path];
    if (known && !force) return Promise.resolve(known);
    let running = loading.get(path);
    if (!running) {
      running = Promise.resolve()
        .then(() => backend.repoSettings(path))
        .then(
          (info) => {
            set((s) => ({ infos: { ...s.infos, [path]: info } }));
            return info;
          },
          () => null,
        )
        .finally(() => loading.delete(path));
      loading.set(path, running);
    }
    return running;
  },
  async save(path, settings) {
    const info = await backend.setRepoSettings(path, settings);
    set((s) => ({ infos: { ...s.infos, [path]: info } }));
    return info;
  },
  toggleHidden: (path) =>
    set((s) => ({ showHidden: { ...s.showHidden, [path]: !s.showHidden[path] } })),
}));

/** Paramètres connus d'un dépôt (sans lecture), ou `null`. */
export const repoSettingsOf = (path: string): RepoSettings | null =>
  useRepoSettings.getState().infos[path]?.settings ?? null;

/** Motifs des branches masquées qui s'appliquent (aucun si on les montre quand même). */
export function hiddenPatternsOf(path: string): string[] {
  const state = useRepoSettings.getState();
  if (state.showHidden[path]) return [];
  return cleanPatterns(state.infos[path]?.settings.hiddenBranches);
}

const NO_REFS: RefInfo[] = [];

/**
 * Références visibles (barre latérale, étiquettes du graphe) : sans les branches masquées,
 * sauf si on les montre. Astuce React : deux sélecteurs étroits et un `useMemo` ; le
 * tableau ne change que si les références ou les motifs changent.
 */
export function useVisibleRefs(path: string, refs: RefInfo[] | undefined) {
  const patterns = useRepoSettings((s) => s.infos[path]?.settings.hiddenBranches);
  const shown = useRepoSettings((s) => !!s.showHidden[path]);
  return useMemo(() => {
    const list = refs ?? NO_REFS;
    if (shown || !patterns?.length) return list;
    return list.filter((r) => !refMatches(r.name, patterns));
  }, [refs, patterns, shown]);
}

/** Nombre de branches masquées par les motifs (affiché même quand on les montre). */
export function useHiddenCount(path: string, refs: RefInfo[] | undefined) {
  const patterns = useRepoSettings((s) => s.infos[path]?.settings.hiddenBranches);
  return useMemo(
    () => (patterns?.length ? (refs ?? []).filter((r) => refMatches(r.name, patterns)).length : 0),
    [refs, patterns],
  );
}

/** Motif de protection qui vise cette branche (locale ou distante), ou `null`. */
export function protectionOf(path: string, refname: string): string | null {
  const patterns = cleanPatterns(repoSettingsOf(path)?.protectedBranches);
  return patterns.find((p) => refMatches(refname, [p])) ?? null;
}

/** Hook : la branche (nom complet) est-elle protégée ? */
export function useProtected(path: string, refname: string | null) {
  const patterns = useRepoSettings((s) => s.infos[path]?.settings.protectedBranches);
  return useMemo(
    () => !!refname && !!patterns?.length && refMatches(refname, patterns),
    [refname, patterns],
  );
}

/** Motifs de protection d'un dépôt (pour un test répété : barre latérale). */
export const useProtectedPatterns = (path: string) =>
  useRepoSettings((s) => s.infos[path]?.settings.protectedBranches);

/** Stratégie de pull : celle du dépôt, sinon le réglage global de Gitsune. */
export function pullStrategyOf(path: string): PullStrategy {
  return repoSettingsOf(path)?.pull ?? (useSettings.getState().pullRebase ? 'rebase' : 'merge');
}

/** Minutes entre deux récupérations automatiques (0 : jamais) : dépôt, sinon global. */
export function autoFetchMinutesOf(path: string): number {
  return repoSettingsOf(path)?.autoFetch ?? useSettings.getState().autoFetchMinutes;
}

/** `fetch.prune` : dépôt, sinon configuration globale, sinon activé (comme avant). */
export function pruneOf(path: string): boolean {
  const info = useRepoSettings.getState().infos[path];
  return info?.settings.prune ?? info?.inherited.prune ?? true;
}

/** Branche principale choisie dans les paramètres du dépôt, ou `null`. */
export const mainBranchSetting = (path: string) => repoSettingsOf(path)?.mainBranch ?? null;
