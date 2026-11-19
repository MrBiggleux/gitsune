import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { isIdle, planRequests } from '../lib/deployRules';
import type { DeployRule, RepoApplyResult, RepoPlan } from '../lib/types';
import { useMyWork } from './myWork';
import { useOrgPulls } from './orgPulls';
import { repoName, useRecent } from './recent';
import { afterWrite, updateBranchName } from './repoSources';
import { useSources } from './sources';
import { attempt, errorText, notify } from './toasts';
import { isEngineError } from '../i18n/errors';
import { useWorkspaces } from './workspaces';

/**
 * Vue « Déploiements » (accueil) : règles des sources partagées par espace de travail,
 * plan calculé par le moteur et application en un seul lot. Les règles vivent dans le
 * moteur (`sources.json`) ; l'héritage espace → dépôt est calculé par `lib/deployRules.ts`.
 */
interface DeploymentsState {
  /** Vue affichée à l'accueil (à la place de la vue d'ensemble). */
  open: boolean;
  /** Source dont on règle le déploiement. */
  sourceId: string | null;
  /** Espace (racine) ou dépôt sélectionné dans l'arbre. */
  selected: string | null;
  /** Présentation : arbre + détail, ou matrice des dépôts et des éléments. */
  layout: 'tree' | 'matrix';
  rules: DeployRule[];
  loaded: boolean;
  plan: RepoPlan[] | null;
  planning: boolean;
  applying: boolean;
  /** Écrire les fichiers partagés sur une nouvelle branche. */
  onBranch: boolean;
  load: () => Promise<void>;
  /** Remplace la règle (affichée aussitôt, enregistrée puis plan recalculé). */
  saveRule: (rule: DeployRule) => void;
  refreshPlan: () => Promise<void>;
  apply: () => Promise<RepoApplyResult[] | undefined>;
}

/**
 * Dépôts couverts par chaque racine de règle : dépôts trouvés dans l'espace ; pour une
 * règle hors espace, le dépôt lui-même (valeur absente).
 */
export function reposByRoot(): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [root, state] of Object.entries(useWorkspaces.getState().scans)) {
    if (state.scan) out[root] = state.scan.repos.map((r) => r.path);
  }
  return out;
}

/** Dépôts récents qui n'appartiennent à aucun espace parcouru. */
export function reposOutside(): string[] {
  const inside = new Set(Object.values(reposByRoot()).flat());
  return useRecent
    .getState()
    .repos.map((r) => r.path)
    .filter((p) => !inside.has(p));
}

let planTimer: ReturnType<typeof setTimeout> | undefined;
/** Numéro du dernier plan demandé : une réponse plus ancienne est ignorée. */
let planSeq = 0;
/** Enregistrements des règles, l'un après l'autre (jamais deux écritures croisées). */
let saveQueue: Promise<void> = Promise.resolve();
let saveSeq = 0;

export const useDeployments = create<DeploymentsState>()(
  persist(
    (set, get) => ({
      open: false,
      sourceId: null,
      selected: null,
      layout: 'tree',
      rules: [],
      loaded: false,
      plan: null,
      planning: false,
      applying: false,
      onBranch: true,

      async load() {
        const rules = await backend.deployRules().catch(() => null);
        if (rules) set({ rules, loaded: true });
        await get().refreshPlan();
      },

      saveRule(rule) {
        set((s) => ({
          rules: [
            ...s.rules.filter((r) => !(r.sourceId === rule.sourceId && r.root === rule.root)),
            rule,
          ],
        }));
        // Enregistrements à la file (un clic après l'autre) ; la réponse du moteur ne
        // remplace l'état affiché que si aucun clic plus récent n'attend son tour.
        const seq = ++saveSeq;
        saveQueue = saveQueue.then(async () => {
          const rules = await attempt(t('deployments.saveFailed'), () =>
            backend.setDeployRule(rule),
          );
          if (rules && seq === saveSeq) set({ rules });
        });
        // Plan recalculé une fois les clics finis (cocher plusieurs éléments à la suite).
        clearTimeout(planTimer);
        planTimer = setTimeout(() => void get().refreshPlan(), 350);
      },

      async refreshPlan() {
        const { sourceId, rules } = get();
        if (!sourceId) {
          set({ plan: null });
          return;
        }
        const seq = ++planSeq;
        set({ planning: true });
        const requests = planRequests(rules, sourceId, reposByRoot());
        const plan = requests.length
          ? await backend.deployPlan(sourceId, requests).catch(() => null)
          : [];
        if (seq !== planSeq) return;
        set({ plan, planning: false });
      },

      async apply() {
        const { plan, onBranch, applying } = get();
        if (!plan || applying) return;
        const todo = plan.filter((p) => !p.error && (p.add.length || p.remove.length));
        if (!todo.length) return;
        set({ applying: true });
        try {
          const label =
            useSources.getState().info?.sources.find((s) => s.id === get().sourceId)
              ?.currentLabel ?? '';
          const ready: RepoPlan[] = [];
          const skipped: RepoApplyResult[] = [];
          // Branche déjà extraite (second passage pour la même version) : on y reste.
          const branches = onBranch
            ? new Map(
                (await backend.summaries(todo.map((p) => p.path)).catch(() => [])).map((s) => [
                  s.path,
                  s.branch,
                ]),
              )
            : new Map<string, string | null>();
          for (const p of todo) {
            const shared =
              p.add.some((a) => a.mode === 'shared') ||
              p.remove.some((r) => r.target !== 'claude-local-md');
            const name = updateBranchName(label);
            if (onBranch && shared && branches.get(p.path) !== name) {
              try {
                // Branche déjà créée (passage précédent, autre copie de travail) : reprise.
                await backend
                  .createBranch(p.path, name, 'HEAD', true)
                  .catch((error: unknown) =>
                    isEngineError(error) && error.code === 'branchExists'
                      ? backend.checkout(p.path, name)
                      : Promise.reject(error),
                  );
              } catch (error) {
                skipped.push({
                  path: p.path,
                  added: 0,
                  removed: 0,
                  failures: [
                    { item: name, error: error as RepoApplyResult['failures'][0]['error'] },
                  ],
                });
                continue;
              }
            }
            ready.push(p);
          }
          const results = ready.length
            ? await attempt(t('deployments.applyFailed'), () => backend.applyDeployPlan(ready))
            : [];
          if (!results) return undefined;
          const all = [...results, ...skipped];
          const added = all.reduce((n, r) => n + r.added, 0);
          const removed = all.reduce((n, r) => n + r.removed, 0);
          const failures = all.flatMap((r) => r.failures.map((f) => ({ ...f, path: r.path })));
          const summary = t('deployments.applied', {
            repos: t('deployments.reposCount', {
              count: all.filter((r) => r.added || r.removed).length,
            }),
            added,
            removed,
          });
          if (added || removed || !failures.length) notify.success(summary);
          if (failures.length)
            notify.error(
              t('deployments.appliedWithErrors', { count: failures.length }),
              failures
                .slice(0, 8)
                .map((f) => `${repoName(f.path)} — ${f.item} : ${errorText(f.error)}`)
                .join('\n'),
            );
          // Onglets ouverts : état des sources et modifications relus.
          await Promise.all(ready.map((p) => afterWrite(p.path)));
          await get().refreshPlan();
          return all;
        } finally {
          set({ applying: false });
        }
      },
    }),
    {
      name: 'gitsune.deployments',
      version: 1,
      partialize: ({ sourceId, layout, onBranch }) => ({ sourceId, layout, onBranch }),
    },
  ),
);

/** Ouvre la vue « Déploiements » à l'accueil, sur un espace ou un dépôt (`selected`). */
export function openDeployments(selected?: string) {
  useOrgPulls.setState({ open: false });
  useMyWork.setState({ open: false });
  useDeployments.setState((s) => ({ open: true, selected: selected ?? s.selected }));
}

// Un seul panneau à la fois à l'accueil.
useOrgPulls.subscribe((state, previous) => {
  if (state.open && !previous.open) useDeployments.setState({ open: false });
});
useMyWork.subscribe((state, previous) => {
  if (state.open && !previous.open) useDeployments.setState({ open: false });
});

/** Plan sans rien à faire : aucune ligne à montrer pour ce dépôt. */
export const visiblePlans = (plan: RepoPlan[] | null) => (plan ?? []).filter((p) => !isIdle(p));
