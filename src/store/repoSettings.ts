import { useMemo } from 'react';
import { create } from 'zustand';
import { backend } from '../lib/backend';
import { cleanPatterns, refMatches } from '../lib/branchPatterns';
import type { RuleTarget } from '../lib/ruleLevels';
import type { PullStrategy, RefInfo, RepoSettings, RepoSettingsInfo } from '../lib/types';
import { useSettings } from './settings';
import { useWorkspaces } from './workspaces';

/**
 * Paramètres de chaque dépôt (`.git/config`) et règles héritées : communes à tous les dépôts
 * (`~/.gitconfig`) et propres à un espace de travail (fichier inclus par Git). Les vues lisent
 * `effective` (ce qui s'applique) ; les éditeurs modifient un niveau à la fois.
 *
 * Lus une fois par dépôt (au premier chargement, ou pour un onglet d'arrière-plan), relus
 * après chaque enregistrement ; un changement des règles communes ou d'un espace relit les
 * dépôts déjà chargés.
 */
interface RepoSettingsState {
  infos: Record<string, RepoSettingsInfo>;
  /** Règles communes (chargées par l'éditeur des Réglages). */
  common: RepoSettings | null;
  /** Règles des espaces de travail chargées, par dossier. */
  workspaceRules: Record<string, RepoSettings>;
  /** Branches masquées montrées quand même (bascule de la barre latérale), par dépôt. */
  showHidden: Record<string, boolean>;
  /** Paramètres du dépôt, lus au besoin (`force` : relus). `null` : illisibles. */
  load: (path: string, force?: boolean) => Promise<RepoSettingsInfo | null>;
  /** Enregistre le niveau du dépôt (en cas d'échec, l'erreur est renvoyée à l'appelant). */
  save: (path: string, settings: RepoSettings) => Promise<RepoSettingsInfo>;
  /** Le dépôt applique-t-il les règles communes et de son espace ? */
  setInherit: (path: string, inherit: boolean) => Promise<RepoSettingsInfo>;
  /** Règles d'un niveau supérieur (commun ou espace), lues au besoin. */
  loadRules: (target: Exclude<RuleTarget, { kind: 'repo' }>, force?: boolean) => Promise<void>;
  /**
   * Enregistre les règles d'un niveau supérieur, puis relit les dépôts chargés. Renvoie ceux
   * dont les branches masquées effectives ont changé (graphe à relire).
   */
  saveRules: (
    target: Exclude<RuleTarget, { kind: 'repo' }>,
    rules: RepoSettings,
  ) => Promise<string[]>;
  /** Relit tous les dépôts chargés ; renvoie ceux dont les branches masquées ont changé. */
  reloadAll: () => Promise<string[]>;
  toggleHidden: (path: string) => void;
}

// Lectures en cours : plusieurs demandes simultanées n'en font qu'une.
const loading = new Map<string, Promise<RepoSettingsInfo | null>>();

/** Dossiers des espaces de travail connus (le moteur y cherche celui du dépôt). */
const workspaceRoots = () => useWorkspaces.getState().workspaces.map((w) => w.path);

export const useRepoSettings = create<RepoSettingsState>()((set, get) => {
  /** Ne réécrit pas le store si rien n'a changé (pas de rendu inutile). */
  const store = (path: string, info: RepoSettingsInfo) => {
    const known = get().infos[path];
    if (!known || JSON.stringify(known) !== JSON.stringify(info))
      set((s) => ({ infos: { ...s.infos, [path]: info } }));
  };
  return {
    infos: {},
    common: null,
    workspaceRules: {},
    showHidden: {},
    load(path, force = false) {
      const known = get().infos[path];
      if (known && !force) return Promise.resolve(known);
      let running = loading.get(path);
      if (!running) {
        running = Promise.resolve()
          .then(() => backend.repoSettings(path, workspaceRoots()))
          .then(
            (info) => {
              store(path, info);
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
      const info = await backend.setRepoSettings(path, settings, workspaceRoots());
      store(path, info);
      return info;
    },
    async setInherit(path, inherit) {
      const info = await backend.setRepoInherit(path, inherit, workspaceRoots());
      store(path, info);
      return info;
    },
    async loadRules(target, force = false) {
      if (target.kind === 'common') {
        if (get().common && !force) return;
        const common = await backend.commonRules();
        set({ common });
      } else {
        if (get().workspaceRules[target.root] && !force) return;
        const rules = await backend.workspaceRules(target.root);
        set((s) => ({ workspaceRules: { ...s.workspaceRules, [target.root]: rules } }));
      }
    },
    async saveRules(target, rules) {
      if (target.kind === 'common') {
        const common = await backend.setCommonRules(rules);
        set({ common });
      } else {
        const saved = await backend.setWorkspaceRules(target.root, rules);
        set((s) => ({ workspaceRules: { ...s.workspaceRules, [target.root]: saved } }));
      }
      return get().reloadAll();
    },
    async reloadAll() {
      const before = get().infos;
      const paths = Object.keys(before);
      await Promise.all(paths.map((p) => get().load(p, true)));
      const after = get().infos;
      return paths.filter(
        (p) =>
          JSON.stringify(before[p]?.effective.hiddenBranches) !==
          JSON.stringify(after[p]?.effective.hiddenBranches),
      );
    },
    toggleHidden: (path) =>
      set((s) => ({ showHidden: { ...s.showHidden, [path]: !s.showHidden[path] } })),
  };
});

// Espaces de travail ajoutés ou retirés : l'espace (et donc les règles) d'un dépôt peut
// changer. Astuce React : `subscribe` hors composant, sans rendu.
useWorkspaces.subscribe((s, previous) => {
  if (s.workspaces.length !== previous.workspaces.length) {
    void useRepoSettings.getState().reloadAll();
    useRepoSettings.setState({ workspaceRules: {} });
  }
});

/** Ce qui s'applique à un dépôt (sans lecture), ou `null`. */
export const repoSettingsOf = (path: string): RepoSettings | null =>
  useRepoSettings.getState().infos[path]?.effective ?? null;

/** Motifs des branches masquées qui s'appliquent (aucun si on les montre quand même). */
export function hiddenPatternsOf(path: string): string[] {
  const state = useRepoSettings.getState();
  if (state.showHidden[path]) return [];
  return cleanPatterns(state.infos[path]?.effective.hiddenBranches);
}

const NO_REFS: RefInfo[] = [];

/**
 * Références visibles (barre latérale, étiquettes du graphe) : sans les branches masquées,
 * sauf si on les montre. Astuce React : deux sélecteurs étroits et un `useMemo` ; le
 * tableau ne change que si les références ou les motifs changent.
 */
export function useVisibleRefs(path: string, refs: RefInfo[] | undefined) {
  const patterns = useRepoSettings((s) => s.infos[path]?.effective.hiddenBranches);
  const shown = useRepoSettings((s) => !!s.showHidden[path]);
  return useMemo(() => {
    const list = refs ?? NO_REFS;
    if (shown || !patterns?.length) return list;
    return list.filter((r) => !refMatches(r.name, patterns));
  }, [refs, patterns, shown]);
}

/** Nombre de branches masquées par les motifs (affiché même quand on les montre). */
export function useHiddenCount(path: string, refs: RefInfo[] | undefined) {
  const patterns = useRepoSettings((s) => s.infos[path]?.effective.hiddenBranches);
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
  const patterns = useRepoSettings((s) => s.infos[path]?.effective.protectedBranches);
  return useMemo(
    () => !!refname && !!patterns?.length && refMatches(refname, patterns),
    [refname, patterns],
  );
}

/** Motifs de protection d'un dépôt (pour un test répété : barre latérale). */
export const useProtectedPatterns = (path: string) =>
  useRepoSettings((s) => s.infos[path]?.effective.protectedBranches);

/** Stratégie de pull : celle du dépôt, sinon le réglage global de Gitsune. */
export function pullStrategyOf(path: string): PullStrategy {
  return repoSettingsOf(path)?.pull ?? (useSettings.getState().pullRebase ? 'rebase' : 'merge');
}

/**
 * Minutes entre deux récupérations automatiques (0 : jamais) : dépôt, espace de travail,
 * commun, sinon le réglage global.
 */
export function autoFetchMinutesOf(path: string): number {
  return repoSettingsOf(path)?.autoFetch ?? useSettings.getState().autoFetchMinutes;
}

/** `fetch.prune` : dépôt, sinon configuration globale, sinon activé (comme avant). */
export function pruneOf(path: string): boolean {
  const info = useRepoSettings.getState().infos[path];
  return info?.settings.prune ?? info?.inherited.prune ?? true;
}

/** Branche principale qui s'applique (dépôt, espace, commun), ou `null`. */
export const mainBranchSetting = (path: string) => repoSettingsOf(path)?.mainBranch ?? null;

/** Règles d'un niveau supérieur connues (vides tant qu'elles ne sont pas lues). */
export const rulesOf = (
  state: Pick<RepoSettingsState, 'common' | 'workspaceRules'>,
  target: Exclude<RuleTarget, { kind: 'repo' }>,
): RepoSettings | null =>
  target.kind === 'common' ? state.common : (state.workspaceRules[target.root] ?? null);
