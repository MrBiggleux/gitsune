import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import { countChanges, mergeSummaries, withChanges } from '../lib/changeCounts';
import type { RepoSummary, WorkspaceScan } from '../lib/types';
import { repoName } from './recent';
import { legacyScanPath, useRepoLabels } from './repoLabels';
import { errorText, notify } from './toasts';

/** Espace de travail : un dossier parcouru pour lister les dépôts qu'il contient. */
export interface Workspace {
  path: string;
  /** Replié sur l'accueil. */
  collapsed: boolean;
}

/** Résultat du dernier parcours (en mémoire, refait à chaque lancement). */
export interface WorkspaceState {
  scan: WorkspaceScan | null;
  loading: boolean;
  error: string | null;
}

interface WorkspacesState {
  workspaces: Workspace[];
  scans: Record<string, WorkspaceState>;
  /** Résumés des dépôts trouvés (branche, changements), par chemin. */
  summaries: Record<string, RepoSummary>;
  add: (path: string) => Promise<void>;
  remove: (path: string) => void;
  toggle: (path: string) => void;
  /**
   * Espace à montrer sur l'accueil (lien de la Jump List) : `at` change à chaque demande,
   * pour la répéter. Non enregistré.
   */
  revealed: { path: string; at: number } | null;
  /** Déplie un espace et le signale à l'accueil ; faux s'il n'existe pas. */
  reveal: (path: string) => boolean;
  /** Parcourt un espace (ou tous) puis charge les résumés de ses dépôts. */
  scan: (path?: string) => Promise<void>;
}

const EMPTY: WorkspaceState = { scan: null, loading: false, error: null };

/** Résumés chargés par lots : un gros espace ne bloque pas l'affichage. */
const SUMMARY_BATCH = 40;
/**
 * Comptes des fichiers modifiés en cours à la fois pour les espaces : peu, pour laisser la
 * place aux dépôts récents de l'accueil (le moteur limite aussi les statuts simultanés).
 */
const COUNT_LIMIT = 2;

export const useWorkspaces = create<WorkspacesState>()(
  persist(
    (set, get) => {
      const patchScan = (path: string, patch: Partial<WorkspaceState>) =>
        set((s) => ({
          scans: {
            ...s.scans,
            [path]: { ...(s.scans[path] ?? EMPTY), ...patch },
          },
        }));

      /**
       * Résumés légers d'abord (tous les dépôts affichés vite), puis les fichiers modifiés,
       * dépôt par dépôt.
       */
      async function loadSummaries(paths: string[]) {
        const found: string[] = [];
        for (let i = 0; i < paths.length; i += SUMMARY_BATCH) {
          const batch = await backend
            .summaries(paths.slice(i, i + SUMMARY_BATCH), false)
            .catch(() => []);
          set((s) => ({ summaries: mergeSummaries(s.summaries, batch) }));
          found.push(...batch.filter((r) => r.exists).map((r) => r.path));
        }
        await countChanges(
          found,
          (path, changes) => {
            const summaries = withChanges(get().summaries, path, changes);
            if (summaries !== get().summaries) set({ summaries });
          },
          { limit: COUNT_LIMIT },
        );
      }

      async function scanOne(path: string, announce = false) {
        patchScan(path, { loading: true, error: null });
        try {
          const scan = await backend.scanWorkspace(path);
          // Étiquettes posées avant la 0.3, sous le chemin trouvé (et non le chemin réel).
          useRepoLabels
            .getState()
            .move(scan.repos.map((r) => [legacyScanPath(scan.root, r.relative), r.path]));
          patchScan(path, { scan, loading: false });
          if (announce) {
            notify.success(
              t('workspaces.added', {
                name: repoName(path),
                repos: t('workspaces.repos', { count: scan.repos.length }),
              }),
            );
          }
          await loadSummaries(scan.repos.map((r) => r.path));
        } catch (error) {
          patchScan(path, { loading: false, error: errorText(error) });
        }
      }

      return {
        workspaces: [],
        scans: {},
        summaries: {},

        async add(path) {
          const clean = path.replace(/[\\/]+$/, '') || path;
          if (get().workspaces.some((w) => w.path === clean)) {
            notify.info(t('workspaces.alreadyAdded'));
            return;
          }
          set((s) => ({ workspaces: [...s.workspaces, { path: clean, collapsed: false }] }));
          await scanOne(clean, true);
        },

        remove: (path) => {
          // Ses règles (fichier et `includeIf` de ~/.gitconfig) partent avec lui.
          void backend
            .removeWorkspaceRules(path)
            .catch((error: unknown) => notify.error(t('rules.removeFailed'), error));
          set((s) => {
            const scans = { ...s.scans };
            delete scans[path];
            return { workspaces: s.workspaces.filter((w) => w.path !== path), scans };
          });
        },

        toggle: (path) =>
          set((s) => ({
            workspaces: s.workspaces.map((w) =>
              w.path === path ? { ...w, collapsed: !w.collapsed } : w,
            ),
          })),

        revealed: null,
        reveal: (path) => {
          const found = get().workspaces.find((w) => samePath(w.path, path));
          if (!found) return false;
          set((s) => ({
            workspaces: s.workspaces.map((w) => (w === found ? { ...w, collapsed: false } : w)),
            revealed: { path: found.path, at: Date.now() },
          }));
          return true;
        },

        async scan(path) {
          const targets = path ? [path] : get().workspaces.map((w) => w.path);
          await Promise.all(targets.map((p) => scanOne(p)));
        },
      };
    },
    {
      name: 'gitsune.workspaces',
      version: 1,
      partialize: ({ workspaces }) => ({ workspaces }),
    },
  ),
);

/**
 * Dépôt cloné ou créé : les espaces qui le contiennent sont parcourus de nouveau, pour
 * qu'il apparaisse sur l'accueil (et dans les déploiements de son espace).
 */
export function rescanWorkspacesOf(path: string) {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const repo = norm(path);
  const { workspaces, scans, scan } = useWorkspaces.getState();
  for (const w of workspaces) {
    const root = norm(w.path);
    const known = scans[w.path]?.scan?.repos.some((r) => norm(r.path) === repo);
    if (!known && repo.startsWith(`${root}/`)) void scan(w.path);
  }
}

/** Tous les dépôts trouvés dans les espaces de travail (palette de commandes). */
export const workspaceRepos = (state: Pick<WorkspacesState, 'scans'>) =>
  Object.values(state.scans).flatMap((s) => s.scan?.repos ?? []);

/** Même dossier, aux séparateurs, à la casse (Windows, macOS) et à la barre finale près. */
function samePath(a: string, b: string) {
  const normal = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return a === b || normal(a) === normal(b);
}
