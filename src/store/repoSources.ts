import { useEffect } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type {
  RepoDeployInput,
  RepoDeploymentKey,
  RepoDeploymentView,
  RepoSourcesInfo,
  RepoSourcesSummary,
} from '../lib/types';
import { useRecent } from './recent';
import { useRepos } from './repos';
import { useSources } from './sources';
import { useTabs } from './tabs';
import { attempt, notify } from './toasts';
import { confirm, useUi } from './ui';

/**
 * Éléments des sources partagées déployés dans les dépôts (skills, hooks, blocs
 * d'instructions) : état par dépôt, mises à jour proposées (bandeau) et résolution des
 * conflits. Le moteur tient le manifeste (`.git/gitsune/deployed.json`).
 */
interface RepoSourcesState {
  /** État lu dans le moteur, par dépôt (chargé à l'ouverture du dépôt ou de la page IA). */
  infos: Record<string, RepoSourcesInfo>;
  /** Résumé du dernier passage sur les onglets et dépôts récents (Paramètres › Sources). */
  summaries: Record<string, RepoSourcesSummary>;
  /** Bandeau écarté pour cette session (« Plus tard ») : dépôt → signature des mises à jour. */
  later: Record<string, string>;
  /** Compteur d'écritures par dépôt : la page « Assistants IA » relit ses fichiers. */
  writes: Record<string, number>;
  /** Élément à montrer à l'ouverture de la page « Assistants IA » (bandeau › Voir). */
  reveal: Record<string, string>;
  load: (path: string) => Promise<RepoSourcesInfo | undefined>;
  dismiss: (path: string, signature: string) => void;
}

export const useRepoSources = create<RepoSourcesState>()((set) => ({
  infos: {},
  summaries: {},
  later: {},
  writes: {},
  reveal: {},
  async load(path) {
    const info = await backend.repoSources(path).catch(() => undefined);
    if (!info) return undefined;
    // Rien de neuf : même objet, aucun rendu (bandeau, page IA).
    set((s) =>
      JSON.stringify(s.infos[path]) === JSON.stringify(info)
        ? s
        : { infos: { ...s.infos, [path]: info } },
    );
    return info;
  },
  dismiss: (path, signature) => set((s) => ({ later: { ...s.later, [path]: signature } })),
}));

export const deploymentId = (k: RepoDeploymentKey) =>
  `${k.sourceId}|${k.kind}|${k.item}|${k.target}`;

/** Clé seule (sans l'état) : ce qu'attend le moteur. */
export const keyOf = (k: RepoDeploymentKey): RepoDeploymentKey => ({
  sourceId: k.sourceId,
  kind: k.kind,
  item: k.item,
  target: k.target,
});

/** Élément à proposer : nouvelle version non ignorée (modifié sur place : conflit). */
export const isPending = (d: RepoDeploymentView) =>
  d.update && !d.versionIgnored && d.status !== 'orphan' && d.status !== 'source-missing';

export interface PendingUpdate {
  sourceId: string;
  sourceName: string;
  label: string;
  items: RepoDeploymentView[];
  conflicts: number;
  /** Identifie la proposition : « Plus tard » la masque jusqu'à la version suivante. */
  signature: string;
}

/** Proposition de mise à jour pour des éléments d'une même source. */
export function updateFor(items: RepoDeploymentView[]): PendingUpdate {
  const { sourceId, sourceName, availableLabel } = items[0];
  const label = availableLabel ?? '';
  return {
    sourceId,
    sourceName,
    label,
    items,
    conflicts: items.filter((d) => d.status === 'modified').length,
    signature: `${sourceId}:${label}`,
  };
}

/** Première source avec des mises à jour à proposer dans ce dépôt (bandeau). */
export function pendingUpdate(info: RepoSourcesInfo | undefined): PendingUpdate | null {
  const items = info?.deployments.filter(isPending) ?? [];
  if (!items.length) return null;
  return updateFor(items.filter((d) => d.sourceId === items[0].sourceId));
}

/** Nom de branche pour appliquer une mise à jour à part (`chore/gitsune-sources-v1.4.0`). */
export const updateBranchName = (label: string) =>
  `chore/gitsune-sources-${
    label
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .replace(/\.{2,}/g, '.') || 'maj'
  }`;

/** Après une écriture : état des sources, fichiers de la page IA, modifications du dépôt. */
export async function afterWrite(path: string) {
  useRepoSources.setState((s) => ({ writes: { ...s.writes, [path]: (s.writes[path] ?? 0) + 1 } }));
  await Promise.all([useRepoSources.getState().load(path), useRepos.getState().refresh(path)]);
}

const failed = () => t('sources.repo.failed');

function reportConflicts(path: string, count: number) {
  if (!count) return;
  notify.info(t('sources.repo.conflictsLeft', { count }), t('sources.repo.conflictsHint'), {
    path,
  });
}

/** Opérations sur les éléments déployés : notification, puis relecture. */
export const repoSourcesActions = {
  /** Déploie des éléments, l'un après l'autre (le moteur sérialise aussi). */
  async deploy(path: string, inputs: RepoDeployInput[]) {
    let done = 0;
    for (const input of inputs) {
      const ok = await attempt(
        t('sources.repo.deployFailed', { item: input.item }),
        () => backend.deployToRepo(path, input),
        { path },
      );
      if (ok) done++;
    }
    if (done) notify.success(t('sources.repo.deployed', { count: done }), undefined, { path });
    await afterWrite(path);
    return done;
  },

  /**
   * Applique les mises à jour proposées d'une source ; `branch` : sur une nouvelle branche
   * créée depuis HEAD (les fichiers modifiés attendent un commit, comme toujours).
   */
  async apply(path: string, update: PendingUpdate, branch: boolean) {
    if (branch) {
      const name = updateBranchName(update.label);
      const created = await attempt(
        t('repo.actions.createBranchFailed'),
        () => backend.createBranch(path, name, 'HEAD', true).then(() => true),
        { path },
      );
      if (!created) return;
      notify.success(t('repo.actions.branchCreated', { name }), undefined, { path });
    }
    const report = await attempt(
      failed(),
      () => backend.updateRepoDeployments(path, update.items.map(keyOf), false),
      { path },
    );
    if (report?.applied.length)
      notify.success(
        t('sources.repo.applied', {
          count: report.applied.length,
          name: update.sourceName,
          version: update.label,
        }),
        t('sources.repo.appliedHint'),
        { path },
      );
    reportConflicts(path, report?.conflicts.length ?? 0);
    await afterWrite(path);
  },

  /** Conflit : garder la version du dépôt, ou prendre celle de la source (confirmation). */
  resolve(path: string, d: RepoDeploymentView, keep: boolean): Promise<void> | undefined {
    const run = async () => {
      const ok = await attempt(
        failed(),
        () => backend.resolveRepoDeployment(path, keyOf(d), keep),
        { path },
      );
      if (ok)
        notify.success(
          t(keep ? 'sources.repo.keptMine' : 'sources.repo.tookIncoming', { item: d.item }),
          undefined,
          { path },
        );
      await afterWrite(path);
    };
    if (keep) return run();
    confirm({
      title: t('sources.repo.takeTitle', { item: d.item }),
      message: t('sources.repo.takeMessage', { files: d.modified.join(', ') || d.path }),
      confirm: t('sources.repo.take'),
      danger: true,
      onConfirm: run,
    });
  },

  async ignore(path: string, sourceId: string) {
    await attempt(failed(), () => backend.ignoreRepoSourceVersion(path, sourceId), { path });
    await useRepoSources.getState().load(path);
  },

  remove(path: string, d: RepoDeploymentView) {
    confirm({
      title: t('sources.repo.removeTitle', { item: d.item }),
      message: t(d.mode === 'shared' ? 'sources.repo.removeShared' : 'sources.repo.removeLocal'),
      confirm: t('sources.repo.remove'),
      danger: true,
      onConfirm: async () => {
        const ok = await attempt(failed(), () => backend.removeRepoDeployment(path, keyOf(d)), {
          path,
        });
        if (ok) notify.info(t('sources.repo.removed', { item: d.item }), undefined, { path });
        await afterWrite(path);
      },
    });
  },

  /** Page « Assistants IA » du dépôt, où se résolvent les conflits ; `item` : élément montré. */
  show(path: string, item?: RepoDeploymentKey) {
    if (item)
      useRepoSources.setState((s) => ({ reveal: { ...s.reveal, [path]: deploymentId(item) } }));
    useUi.getState().open({ kind: 'repo-settings', path, section: 'ai' });
  },
};

/** Dépôts réévalués après une mise à jour de source (onglets d'abord, puis récents). */
const MAX_REPOS = 50;
let running: Promise<void> | null = null;
let again = false;

/**
 * Passe sur les dépôts ouverts et récents : copies locales rafraîchies, mises à jour
 * partagées comptées. Sérialisé : un appel pendant un passage en relance un seul après.
 */
export function refreshReposSources(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      const paths = [
        ...new Set([
          ...useTabs.getState().tabs.map((tab) => tab.path),
          ...useRecent.getState().repos.map((r) => r.path),
        ]),
      ].slice(0, MAX_REPOS);
      if (!paths.length) break;
      const list = await backend.refreshReposSources(paths).catch(() => []);
      useRepoSources.setState({ summaries: Object.fromEntries(list.map((s) => [s.path, s])) });
      // Dépôts dont l'état est affiché : relus (bandeau, page IA).
      const shown = useRepoSources.getState().infos;
      await Promise.all(
        list.filter((s) => s.path in shown).map((s) => useRepoSources.getState().load(s.path)),
      );
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

const STARTUP_DELAY = 4_000;

/** Signature des versions installées : change quand une source est mise à jour. */
const versionsOf = () =>
  useSources
    .getState()
    .info?.sources.map((s) => `${s.id}:${s.current ?? ''}`)
    .join(',') ?? null;

/** Réévalue les dépôts au démarrage puis à chaque mise à jour d'une source. À monter une fois. */
export function useRepoSourcesSync() {
  useEffect(() => {
    let last: string | null = null;
    const run = () => {
      const now = versionsOf();
      if (now === null || now === last) return;
      const first = last === null;
      last = now;
      // Sans source, rien à réévaluer (sauf si la dernière vient d'être retirée).
      if (first && !useSources.getState().info?.sources.length) return;
      // Au démarrage, l'interface d'abord : le passage sur les dépôts attend un peu.
      if (first) timer = setTimeout(() => void refreshReposSources(), STARTUP_DELAY);
      else void refreshReposSources();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    run();
    const unsubscribe = useSources.subscribe(run);
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);
}
