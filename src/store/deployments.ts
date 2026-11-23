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
import { useSettings } from './settings';
import { useSources } from './sources';
import { attempt, errorText, notify } from './toasts';
import { isEngineError } from '../i18n/errors';
import { useWorkspaces, type WorkspaceState } from './workspaces';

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
  /**
   * Changements en attente pour toutes les sources (pastille du bouton « Déploiements ») :
   * dépôts concernés et sources qui en ont. Calculé en différé, jamais appliqué d'office.
   */
  pending: PendingDeployments | null;
  load: () => Promise<void>;
  /** Règles lues une fois (page « Assistants IA » d'un dépôt), sans calculer de plan. */
  ensureRules: () => Promise<void>;
  /** Remplace la règle (affichée aussitôt, enregistrée puis plan recalculé). */
  saveRule: (rule: DeployRule) => void;
  refreshPlan: () => Promise<void>;
  apply: () => Promise<RepoApplyResult[] | undefined>;
}

export interface PendingDeployments {
  /** Dépôts où les règles ajouteraient ou retireraient quelque chose. */
  repos: number;
  /** Sources qui ont des changements en attente, dans l'ordre des règles. */
  sources: string[];
}

/**
 * Dépôts couverts par chaque racine de règle : dépôts trouvés dans l'espace ; pour une
 * règle hors espace, le dépôt lui-même (valeur absente).
 */
export function reposByRoot(
  scans: Record<string, WorkspaceState> = useWorkspaces.getState().scans,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [root, state] of Object.entries(scans)) {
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
      pending: null,

      async load() {
        const rules = await backend.deployRules().catch(() => null);
        if (rules) set({ rules, loaded: true });
        await get().refreshPlan();
      },

      async ensureRules() {
        if (get().loaded) return;
        const rules = await backend.deployRules().catch(() => null);
        // Une lecture lancée par la vue entre-temps a priorité.
        if (rules && !get().loaded) set({ rules, loaded: true });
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
        schedulePendingCheck();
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
                (
                  await backend
                    .summaries(
                      todo.map((p) => p.path),
                      false,
                    )
                    .catch(() => [])
                ).map((s) => [s.path, s.branch]),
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
          schedulePendingCheck(0);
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

/**
 * Ouvre la vue « Déploiements » à l'accueil, sur un espace ou un dépôt (`selected`).
 * `sourceId` : source à montrer ; `pendingFirst` : si la source choisie n'a rien en
 * attente, passe à une source qui en a (clic sur la pastille des changements en attente).
 */
export function openDeployments(
  selected?: string,
  options: { sourceId?: string; pendingFirst?: boolean } = {},
) {
  useOrgPulls.setState({ open: false });
  useMyWork.setState({ open: false });
  useDeployments.setState((s) => {
    const waiting = s.pending?.sources ?? [];
    const sourceId =
      options.sourceId ??
      (options.pendingFirst && waiting.length && !waiting.includes(s.sourceId ?? '')
        ? waiting[0]
        : s.sourceId);
    return {
      open: true,
      selected: selected ?? s.selected,
      sourceId,
      plan: sourceId === s.sourceId ? s.plan : null,
    };
  });
}

/* ── Changements en attente (pastille) ─────────────────────────────────────────────────
 * Un dépôt ajouté plus tard à un espace (clone, nouveau dossier) n'apparaît que dans le
 * plan de la vue. Pour le signaler sans rien appliquer d'office, un plan de toutes les
 * sources est calculé en différé : après le parcours des espaces (quand la liste de leurs
 * dépôts a changé), après l'enregistrement d'une règle et après « Appliquer ». Jamais au
 * démarrage dans le fil de l'interface : le moteur lit les manifestes hors de ce fil, et
 * l'interface ne fait qu'assembler les demandes (pur, sans lecture de dépôt).
 */

/** Délai après le dernier parcours : laisse passer le démarrage et les résumés des dépôts. */
const PENDING_DELAY = 4000;
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
let pendingSeq = 0;

/** Programme le calcul des changements en attente (un seul, après le dernier appel). */
export function schedulePendingCheck(delay = 1500) {
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => void checkPending(), delay);
}

async function checkPending() {
  const seq = ++pendingSeq;
  if (!useSettings.getState().aiEnabled) {
    useDeployments.setState({ pending: null });
    return;
  }
  // Règles de la vue si elles sont lues (y compris un clic pas encore enregistré),
  // sinon celles du moteur.
  const state = useDeployments.getState();
  const rules = state.loaded ? state.rules : await backend.deployRules().catch(() => null);
  if (!rules || seq !== pendingSeq) return;
  const repos = reposByRoot();
  const waiting = new Set<string>();
  const sources: string[] = [];
  // Source retirée (ou pas encore installée) : rien à appliquer, donc rien à signaler.
  const info = useSources.getState().info;
  const installed = info && new Set(info.sources.filter((s) => s.current).map((s) => s.id));
  for (const sourceId of new Set(rules.map((r) => r.sourceId))) {
    if (installed && !installed.has(sourceId)) continue;
    const requests = planRequests(rules, sourceId, repos);
    if (!requests.length) continue;
    const plan = await backend.deployPlan(sourceId, requests).catch(() => null);
    if (seq !== pendingSeq) return;
    const busy = (plan ?? []).filter((p) => !p.error && (p.add.length || p.remove.length));
    for (const p of busy) waiting.add(p.path);
    if (busy.length) sources.push(sourceId);
  }
  const next = waiting.size ? { repos: waiting.size, sources } : null;
  const current = useDeployments.getState().pending;
  // Store réécrit seulement si le résultat change (pas de rendu pour rien).
  if (current?.repos !== next?.repos || current?.sources.join('\n') !== next?.sources.join('\n'))
    useDeployments.setState({ pending: next });
}

/** Liste des dépôts trouvés dans les espaces (parcours terminés seulement). */
function scannedReposKey(scans: Record<string, WorkspaceState>): string | null {
  const parts: string[] = [];
  for (const [root, state] of Object.entries(scans)) {
    if (state.loading) return null;
    if (state.scan) parts.push(root, ...state.scan.repos.map((r) => r.path));
  }
  return parts.join('\n');
}

// Un parcours qui change la liste des dépôts (premier parcours, clone, nouveau dossier)
// relance le calcul, en différé ; un parcours qui retrouve les mêmes dépôts, non.
let lastReposKey = '';
useWorkspaces.subscribe((state, previous) => {
  if (state.scans === previous.scans) return;
  const key = scannedReposKey(state.scans);
  if (key === null || key === lastReposKey) return;
  lastReposKey = key;
  schedulePendingCheck(PENDING_DELAY);
});
// Source installée ou retirée (après le premier parcours des espaces seulement).
const installedKey = (info: ReturnType<typeof useSources.getState>['info']) =>
  (info?.sources ?? [])
    .filter((s) => s.current)
    .map((s) => s.id)
    .join('\n');
useSources.subscribe((state, previous) => {
  if (lastReposKey && installedKey(state.info) !== installedKey(previous.info))
    schedulePendingCheck(PENDING_DELAY);
});
// Fonctions IA allumées ou éteintes : pastille recalculée (ou effacée).
useSettings.subscribe((state, previous) => {
  if (state.aiEnabled !== previous.aiEnabled) schedulePendingCheck(state.aiEnabled ? 1500 : 0);
});

// Un seul panneau à la fois à l'accueil.
useOrgPulls.subscribe((state, previous) => {
  if (state.open && !previous.open) useDeployments.setState({ open: false });
});
useMyWork.subscribe((state, previous) => {
  if (state.open && !previous.open) useDeployments.setState({ open: false });
});

/** Plan sans rien à faire : aucune ligne à montrer pour ce dépôt. */
export const visiblePlans = (plan: RepoPlan[] | null) => (plan ?? []).filter((p) => !isIdle(p));
