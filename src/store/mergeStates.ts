import { create } from 'zustand';
import { backend } from '../lib/backend';
import { branchLabel, mainBranches } from '../lib/mainBranch';
import type { MergeState, PullRequest } from '../lib/types';
import { accountFor } from './accounts';
import { mainBranchSetting } from './repoSettings';
import { useRepos } from './repos';
import { useSettings } from './settings';
import { mainRemote } from '../lib/mainRemote';

/**
 * États de fusion des branches locales dont la branche suivie a été supprimée sur le
 * serveur : déjà fusionnées dans la branche principale (classique, squash, rebase) ou non.
 * Mis en cache par (pointe de la branche, pointe de la branche principale) : rien n'est
 * recalculé tant qu'aucune des deux ne bouge. Plus les pull requests fusionnées de
 * l'hébergeur (lues une fois par dépôt et par session), qui confirment une fusion.
 */
interface CachedState {
  key: string;
  into: string;
  state: MergeState;
}

interface MergeStatesStore {
  /** Dépôt → branche → état. */
  states: Record<string, Record<string, CachedState>>;
  /** Dépôt → pull requests fusionnées (branche source → PR). */
  mergedPrs: Record<string, Record<string, Pick<PullRequest, 'number' | 'url'>>>;
}

export const useMergeStates = create<MergeStatesStore>()(() => ({ states: {}, mergedPrs: {} }));

const inFlight = new Set<string>();
const prsRequested = new Set<string>();

/** Branche principale du dépôt (nom local et commit visé), ou `null`. */
export function mainBranchOf(path: string, exclude?: string | null) {
  const repo = useRepos.getState().repos[path];
  const main = mainBranches(repo?.refs, repo?.flow?.develop, exclude, mainBranchSetting(path))[0];
  return main ? { name: branchLabel(main), target: main.target } : null;
}

/** Clé de cache : la branche et la branche principale, à leurs commits actuels. */
export const cacheKey = (tip: string, intoTip: string) => `${tip}|${intoTip}`;

/**
 * Branches à (re)calculer : sans état en cache pour leur clé actuelle. Une branche déjà
 * fusionnée le reste tant qu'elle ne bouge pas, même si la branche principale avance :
 * seules les autres sont revues après un fetch.
 */
export function staleBranches(
  cached: Record<string, CachedState> | undefined,
  branches: { name: string; target: string }[],
  intoTip: string,
) {
  return branches.filter((b) => {
    const entry = cached?.[b.name];
    if (!entry) return true;
    if (entry.key === cacheKey(b.target, intoTip)) return false;
    return !(entry.state.status !== 'not-merged' && entry.key.startsWith(`${b.target}|`));
  });
}

/**
 * Calcule (en un seul appel au moteur) l'état des branches locales dont la branche suivie a
 * disparu, si besoin. Appelée quand les références changent ; sans effet si tout est à jour.
 */
export async function refreshMergeStates(path: string) {
  const repo = useRepos.getState().repos[path];
  const gone = (repo?.refs ?? [])
    .filter((r) => r.kind === 'local' && r.upstreamGone)
    .map((r) => ({ name: r.shorthand, target: r.target }));
  if (!gone.length) return;
  loadMergedPrs(path);
  const into = mainBranchOf(path);
  if (!into) return;
  const stale = staleBranches(
    useMergeStates.getState().states[path],
    gone.filter((b) => b.name !== into.name),
    into.target,
  );
  const flight = `${path}|${into.target}|${stale.map((b) => b.name).join(',')}`;
  if (!stale.length || inFlight.has(flight)) return;
  inFlight.add(flight);
  try {
    const results = await backend.mergeStates(
      path,
      stale.map((b) => b.name),
      into.name,
    );
    useMergeStates.setState((s) => {
      const next = { ...s.states[path] };
      for (const { branch, state } of results) {
        const tip = stale.find((b) => b.name === branch)?.target ?? '';
        next[branch] = { key: cacheKey(tip, into.target), into: into.name, state };
      }
      return { states: { ...s.states, [path]: next } };
    });
  } catch {
    // Dépôt illisible ou branche disparue entre-temps : on réessaiera au prochain changement.
  } finally {
    inFlight.delete(flight);
  }
}

/** Branches distantes analysées par appel au moteur (l'affichage suit lot après lot). */
const REMOTE_BATCH = 40;

/**
 * Branches distantes déjà fusionnées dans la branche principale de leur remote
 * (`origin/main`…), qu'on pourrait supprimer du serveur (option « Branches distantes
 * fusionnées », désactivée par défaut : l'analyse compare les modifications de chaque
 * branche). Les branches principales elles-mêmes sont ignorées ; seules les branches
 * nouvelles ou déplacées sont analysées, par lots.
 */
export async function refreshRemoteMergeStates(path: string) {
  if (!useSettings.getState().remoteMergeMarks) return;
  const repo = useRepos.getState().repos[path];
  const refs = repo?.refs ?? [];
  const main = mainBranchOf(path);
  if (!main) return;
  loadMergedPrs(path);
  const mains = new Set(
    mainBranches(refs, repo?.flow?.develop, null, mainBranchSetting(path)).map(branchLabel),
  );
  const byRemote = new Map<string, { name: string; target: string }[]>();
  for (const ref of refs) {
    if (ref.kind !== 'remote' || ref.shorthand.endsWith('/HEAD')) continue;
    const slash = ref.shorthand.indexOf('/');
    if (slash < 0 || mains.has(ref.shorthand.slice(slash + 1))) continue;
    const remote = ref.shorthand.slice(0, slash);
    byRemote.set(remote, [
      ...(byRemote.get(remote) ?? []),
      { name: ref.shorthand, target: ref.target },
    ]);
  }
  for (const [remote, branches] of byRemote) {
    // Branche principale de ce remote, sinon la locale.
    const remoteMain = refs.find(
      (r) => r.kind === 'remote' && r.shorthand === `${remote}/${main.name}`,
    );
    const into = remoteMain ? { name: remoteMain.shorthand, target: remoteMain.target } : main;
    const stale = staleBranches(useMergeStates.getState().states[path], branches, into.target);
    for (let i = 0; i < stale.length; i += REMOTE_BATCH) {
      const batch = stale.slice(i, i + REMOTE_BATCH);
      const flight = `${path}|${into.target}|${batch.map((b) => b.name).join(',')}`;
      if (inFlight.has(flight)) continue;
      inFlight.add(flight);
      try {
        const results = await backend.mergeStates(
          path,
          batch.map((b) => b.name),
          into.name,
        );
        useMergeStates.setState((s) => {
          const next = { ...s.states[path] };
          for (const { branch, state } of results) {
            const tip = batch.find((b) => b.name === branch)?.target ?? '';
            next[branch] = { key: cacheKey(tip, into.target), into: into.name, state };
          }
          return { states: { ...s.states, [path]: next } };
        });
      } catch {
        // Dépôt illisible ou références changées entre-temps : nouvel essai au prochain fetch.
        return;
      } finally {
        inFlight.delete(flight);
      }
      // Option coupée ou dépôt fermé pendant l'analyse : on s'arrête là.
      if (!useSettings.getState().remoteMergeMarks || !useRepos.getState().repos[path]) return;
    }
  }
}

/** Pull requests fusionnées de l'hébergeur, lues une fois par dépôt (en arrière-plan). */
export function loadMergedPrs(path: string, force = false) {
  if (prsRequested.has(path) && !force) return;
  const remotes = useRepos.getState().repos[path]?.info?.remotes ?? [];
  const origin = mainRemote(remotes);
  if (!origin?.hosted || origin.hosted.provider === 'generic') return;
  prsRequested.add(path);
  void backend
    // Mode léger : seuls la branche et l'état sont lus (ni approbations ni vérifications,
    // aucune requête par PR chez GitLab et Azure DevOps).
    .pullRequests(path, accountFor(path, origin), 'closed', { light: true })
    .then((list) => {
      if (!list.supported) return;
      const merged: Record<string, Pick<PullRequest, 'number' | 'url'>> = {};
      for (const pr of list.items) {
        if (pr.state === 'merged' && !merged[pr.sourceBranch])
          merged[pr.sourceBranch] = { number: pr.number, url: pr.url };
      }
      useMergeStates.setState((s) => ({ mergedPrs: { ...s.mergedPrs, [path]: merged } }));
    })
    .catch(() => {
      // Hébergeur injoignable ou jeton sans accès : l'analyse locale suffit.
    });
}

/** Une branche est-elle à considérer comme fusionnée (localement ou par une PR) ? */
export function isMergedState(state: MergeState | undefined, pr: unknown) {
  return !!pr || (!!state && state.status !== 'not-merged');
}

/** État de fusion d'une branche (sélecteur étroit : seule cette branche fait re-rendre). */
export const useMergeState = (path: string, branch: string) =>
  useMergeStates((s) => s.states[path]?.[branch]);

/** Pull request fusionnée depuis cette branche, si l'hébergeur en connaît une. */
export const useMergedPr = (path: string, branch: string) =>
  useMergeStates((s) => s.mergedPrs[path]?.[branch]);
