import { useEffect } from 'react';
import { create } from 'zustand';
import { appLog, errorForLog } from '../lib/appLog';
import { backend } from '../lib/backend';
import type { RepoInfo } from '../lib/types';
import { accountFor } from './accounts';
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
  set: (path, info) => set((s) => ({ infos: { ...s.infos, [path]: info } })),
}));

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

/** Relecture rapide de l'état (sans réseau) : toutes les minutes et au retour sur la fenêtre. */
const REFRESH = 60_000;
// Dernier fetch en arrière-plan par dépôt (hors état : pas de rendu).
const lastFetch = new Map<string, number>();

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

/**
 * Fetch silencieux d'un dépôt d'arrière-plan, au rythme du fetch automatique : celui du
 * dépôt (paramètres : intervalle propre ou désactivé), sinon le réglage global.
 */
async function fetchQuietly(path: string) {
  const info = useTabStatus.getState().infos[path];
  if (!useSettings.getState().backgroundFetch || !info?.remotes.length) return;
  await useRepoSettings.getState().load(path);
  const minutes = autoFetchMinutesOf(path);
  if (!minutes) return;
  const loadedAt = useRepos.getState().repos[path]?.lastFetch ?? 0;
  if (Date.now() - Math.max(lastFetch.get(path) ?? 0, loadedAt) < minutes * 60_000 - 5000) return;
  lastFetch.set(path, Date.now());
  const origin = info.remotes.find((r) => r.name === 'origin') ?? info.remotes[0];
  const mark = (fetching: boolean, done = false) =>
    useTabStatus.setState((s) => ({
      fetching: { ...s.fetching, [path]: fetching },
      fetchedAt: done ? { ...s.fetchedAt, [path]: Date.now() } : s.fetchedAt,
    }));
  mark(true);
  try {
    await backend.fetch(
      path,
      { prune: pruneOf(path), accountId: accountFor(path, origin) },
      `auto-bg-${Date.now()}`,
    );
    mark(false, true);
    // Après un fetch, toujours relire (écarts avec le remote).
    await refresh(path, true);
  } catch (error) {
    // Hors ligne, jeton refusé… : on réessaiera au prochain tour (trace au journal).
    appLog.warn(`récupération en arrière-plan [${path}] : ${errorForLog(error)}`);
    mark(false);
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
    const tick = async (withFetch: boolean) => {
      for (const path of background) {
        if (!alive) return;
        await refresh(path);
        if (withFetch && alive) await fetchQuietly(path);
      }
    };
    void tick(true);
    const timer = setInterval(() => void tick(true), REFRESH);
    const onFocus = () => void tick(false);
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [key, activePath, global]);
}
