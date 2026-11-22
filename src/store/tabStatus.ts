import { useEffect } from 'react';
import { create } from 'zustand';
import { appLog, errorForLog } from '../lib/appLog';
import { backend } from '../lib/backend';
import type { RepoInfo } from '../lib/types';
import { accountFor, remoteAccountsOf } from './accounts';
import { autoFetchMinutesOf, pruneOf, useRepoSettings } from './repoSettings';
import { useRepos } from './repos';
import { useSettings } from './settings';

/**
 * État des dépôts ouverts dans des onglets inactifs (seul l'onglet actif est chargé en
 * entier) : branche, commits à tirer ou à pousser, modifications. Sert aux badges.
 */
interface TabStatusState {
  infos: Record<string, RepoInfo>;
  /** Dépôts dont le fetch d'arrière-plan est en cours. */
  fetching: Record<string, boolean>;
  /** Dernier fetch d'arrière-plan réussi (ms). */
  fetchedAt: Record<string, number>;
  set: (path: string, info: RepoInfo) => void;
}

export const useTabStatus = create<TabStatusState>()((set) => ({
  infos: {},
  fetching: {},
  fetchedAt: {},
  // Relecture identique (le cas courant, toutes les minutes) : le store n'est pas réécrit,
  // les badges des onglets ne se redessinent pas.
  set: (path, info) =>
    set((s) => (sameInfo(s.infos[path], info) ? s : { infos: { ...s.infos, [path]: info } })),
}));

/** Même état de dépôt (petit objet : branche, compteurs, remotes) d'une relecture à l'autre. */
const sameInfo = (a: RepoInfo | undefined, b: RepoInfo) =>
  a === b || (!!a && JSON.stringify(a) === JSON.stringify(b));

// Les infos du dépôt chargé (onglet actif : pull, commit, checkout…) sont recopiées ici dès
// qu'elles changent : en quittant l'onglet, son badge part de l'état le plus récent et non
// de la dernière relecture d'arrière-plan, antérieure à l'opération.
useRepos.subscribe((state, prev) => {
  let changed: Record<string, RepoInfo> | null = null;
  for (const [path, repo] of Object.entries(state.repos)) {
    if (repo.info && repo.info !== prev.repos[path]?.info) {
      changed ??= {};
      changed[path] = repo.info;
    }
  }
  if (changed) {
    const fresh = changed;
    useTabStatus.setState((s) => ({ infos: { ...s.infos, ...fresh } }));
  }
});

/** Infos d'un onglet : celles du dépôt chargé s'il est actif, sinon celles suivies ici. */
export function useTabInfo(path: string, active: boolean): RepoInfo | undefined {
  const loaded = useRepos((s) => s.repos[path]?.info ?? undefined);
  const background = useTabStatus((s) => s.infos[path]);
  return active ? (loaded ?? background) : (background ?? loaded);
}

/**
 * Relecture rapide de l'état (sans réseau) : toutes les minutes et au retour sur la fenêtre
 * (avec alors le fetch s'il est en retard).
 */
const REFRESH = 60_000;
// Dernier fetch en arrière-plan par dépôt (hors état : pas de rendu).
const lastFetch = new Map<string, number>();
// Fetchs en cours (automatique ou « Fetch de tous les onglets ») : jamais deux à la fois
// sur un même dépôt (retour sur la fenêtre pendant le tour régulier, par exemple).
const inFlight = new Set<string>();

/**
 * Fetch d'un dépôt, jamais en même temps qu'un autre fetch automatique ou d'onglet sur ce
 * dépôt : celui d'arrière-plan, commencé avant que l'onglet devienne actif, peut encore
 * attendre un serveur (SSH lent, agent qui demande une confirmation). Renvoie `false` sans
 * rien faire dans ce cas.
 */
export async function exclusiveFetch(path: string, work: () => Promise<void>): Promise<boolean> {
  if (inFlight.has(path)) return false;
  inFlight.add(path);
  try {
    await work();
    return true;
  } finally {
    inFlight.delete(path);
  }
}

/**
 * Attente maximale d'un fetch d'arrière-plan avant de passer à l'onglet suivant : un serveur
 * muet ou un agent SSH en attente de confirmation ne fige plus le suivi de tous les onglets
 * (le moteur abandonne lui-même au bout de son délai réseau).
 */
const FETCH_WAIT = 30_000;

/** Attend `work`, au plus `ms` ; au-delà, il continue seul, sans retenir l'appelant. */
const atMost = (work: Promise<unknown>, ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    const end = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(end, end);
  });

/** Pastille « Fetch en cours » d'un onglet ; `done` : fetch réussi, à l'instant. */
const mark = (path: string, fetching: boolean, done = false) =>
  useTabStatus.setState((s) => ({
    fetching: { ...s.fetching, [path]: fetching },
    fetchedAt: done ? { ...s.fetchedAt, [path]: Date.now() } : s.fetchedAt,
  }));

// Dernière relecture et sa durée, par dépôt : compter les fichiers modifiés parcourt toute
// la copie de travail ; sur un très gros dépôt (des secondes), on espace les relectures
// (au plus ~3 % du temps passé à relire, et jamais moins d'une minute d'écart).
const lastRead = new Map<string, { at: number; took: number }>();

async function refresh(path: string, force = false) {
  const last = lastRead.get(path);
  if (!force && last && Date.now() - last.at < Math.max(REFRESH, last.took * 30)) return;
  const start = Date.now();
  try {
    useTabStatus.getState().set(path, await backend.openRepo(path));
  } catch {
    // Dossier déplacé ou supprimé : l'onglet le signalera à son ouverture.
  }
  lastRead.set(path, { at: Date.now(), took: Date.now() - start });
}

/** Relit tout de suite l'état d'un onglet (après une opération : pull, push…). */
export const refreshTab = (path: string) => refresh(path, true);

/**
 * Fetch silencieux d'un dépôt d'arrière-plan, au rythme du fetch automatique : celui du
 * dépôt (paramètres : intervalle propre ou désactivé), sinon le réglage global.
 */
async function fetchQuietly(path: string) {
  const info = useTabStatus.getState().infos[path];
  if (!useSettings.getState().backgroundFetch || !info?.remotes.length || inFlight.has(path))
    return;
  await useRepoSettings.getState().load(path);
  const minutes = autoFetchMinutesOf(path);
  if (!minutes || inFlight.has(path)) return;
  const loadedAt = useRepos.getState().repos[path]?.lastFetch ?? 0;
  if (Date.now() - Math.max(lastFetch.get(path) ?? 0, loadedAt) < minutes * 60_000 - 5000) return;
  lastFetch.set(path, Date.now());
  const origin = info.remotes.find((r) => r.name === 'origin') ?? info.remotes[0];
  inFlight.add(path);
  mark(path, true);
  try {
    await backend.fetch(
      path,
      {
        prune: pruneOf(path),
        accountId: accountFor(path, origin),
        remoteAccounts: remoteAccountsOf(path, info.remotes),
        // Moteur des transferts choisi dans les Réglages (Git externe ou embarqué).
        engine: useSettings.getState().gitEngine,
      },
      `auto-bg-${Date.now()}`,
    );
    mark(path, false, true);
    // Après un fetch, toujours relire (écarts avec le remote).
    await refresh(path, true);
  } catch (error) {
    // Hors ligne, jeton refusé… : on réessaiera au prochain tour (trace au journal).
    appLog.warn(`récupération en arrière-plan [${path}] : ${errorForLog(error)}`);
    mark(path, false);
  } finally {
    inFlight.delete(path);
  }
}

/**
 * Fetch d'un onglet, actif ou non (« Fetch de tous les onglets ») : pastille de l'onglet,
 * puis relecture de son état. L'erreur du moteur remonte (l'appelant fait le bilan).
 * Renvoie `false` sans rien faire si le dépôt n'a pas de remote ou si un fetch y est déjà
 * en cours.
 */
export async function fetchTab(path: string, opId: string): Promise<boolean> {
  if (inFlight.has(path)) return false;
  inFlight.add(path);
  try {
    const info =
      useRepos.getState().repos[path]?.info ??
      useTabStatus.getState().infos[path] ??
      (await backend.openRepo(path));
    if (!info.remotes.length) return false;
    // `fetch.prune` du dépôt : ses paramètres ne sont pas forcément lus (onglet jamais ouvert).
    await useRepoSettings.getState().load(path);
    const origin = info.remotes.find((r) => r.name === 'origin') ?? info.remotes[0];
    mark(path, true);
    try {
      await backend.fetch(
        path,
        {
          prune: pruneOf(path),
          accountId: accountFor(path, origin),
          remoteAccounts: remoteAccountsOf(path, info.remotes),
          engine: useSettings.getState().gitEngine,
        },
        opId,
      );
    } catch (error) {
      mark(path, false);
      throw error;
    }
    lastFetch.set(path, Date.now());
    mark(path, false, true);
    await refresh(path, true);
    return true;
  } finally {
    inFlight.delete(path);
  }
}

/**
 * Suit les onglets inactifs : état relu régulièrement, fetch silencieux. Les dépôts sont
 * traités l'un après l'autre pour ne pas saturer le réseau ni le disque.
 */
export function useTabMonitor(paths: string[], activePath: string | null) {
  // Réglage global changé : le suivi repart (premier tour aussitôt).
  const global = useSettings((s) => (s.backgroundFetch ? s.autoFetchMinutes : 0));
  const key = paths.join('\n');
  useEffect(() => {
    let alive = true;
    const background = key ? key.split('\n').filter((p) => p !== activePath) : [];
    // Un tour à la fois : `focus` et `visibilitychange` arrivent souvent ensemble.
    let running = false;
    const tick = async (withFetch: boolean) => {
      if (running) return;
      running = true;
      try {
        for (const path of background) {
          if (!alive) return;
          await refresh(path);
          if (withFetch && alive) await atMost(fetchQuietly(path), FETCH_WAIT);
        }
      } finally {
        running = false;
      }
    };
    void tick(true);
    const timer = setInterval(() => void tick(true), REFRESH);
    // Retour sur la fenêtre (réduite, masquée) : un fetch en retard part aussitôt, au cas
    // où la webview aurait ralenti les minuteries entre-temps.
    const onFocus = () => void tick(true);
    const onVisible = () => document.visibilityState === 'visible' && onFocus();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, activePath, global]);
}
