import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { accountOf } from '../lib/actions';
import { backend } from '../lib/backend';
import type {
  CodeScanningAlert,
  CodeScanningAlertList,
  SarifReport,
  SecurityAlertList,
} from '../lib/types';

/**
 * Vue Sécurité d'un dépôt : alertes GitHub Advanced Security (code scanning d'une branche,
 * de sa PR ou de la branche par défaut ; Dependabot ; secret scanning) et fichiers SARIF.
 * Rien n'est lu tant que la vue n'est pas ouverte ; chaque liste est gardée quelques minutes
 * par référence (revenir sur la vue ne relit pas GitHub), le bouton Actualiser la relit.
 */
export type SecuritySection = 'code' | 'dependabot' | 'secrets' | 'sarif';

/** Référence analysée : la branche courante, sa pull request, ou la branche par défaut. */
export type SecurityScope = 'branch' | 'pr' | 'default';

/** Une liste lue chez GitHub : données, ou erreur (affichée avec ses explications). */
export interface Loaded<T> {
  data: T | null;
  error: unknown;
  loading: boolean;
  /** Fin de la lecture (ms) : au-delà de `FRESH_MS`, relue à l'ouverture. */
  at: number;
}

interface RepoSecurity {
  section: SecuritySection;
  scope: SecurityScope;
  /** Code scanning, par référence (`''` : la branche par défaut). */
  code: Record<string, Loaded<CodeScanningAlertList>>;
  /** Détails des alertes code scanning (aide de la règle), par numéro. */
  details: Record<number, CodeScanningAlert>;
  dependabot: Loaded<SecurityAlertList> | null;
  secrets: Loaded<SecurityAlertList> | null;
  sarif: { file: string; report: SarifReport | null; error: unknown; loading: boolean } | null;
}

interface SecurityState {
  repos: Record<string, RepoSecurity>;
  /** Fichiers SARIF ouverts récemment, par dépôt (les plus récents d'abord ; gardés). */
  recentSarif: Record<string, string[]>;
  setSection: (path: string, section: SecuritySection) => void;
  setScope: (path: string, scope: SecurityScope) => void;
  /** Code scanning de `reference` (`null` : branche par défaut) ; `force` : relit. */
  loadCode: (path: string, reference: string | null, force?: boolean) => Promise<void>;
  loadDetail: (path: string, number: number) => Promise<CodeScanningAlert | null>;
  loadAlerts: (path: string, kind: 'dependabot' | 'secrets', force?: boolean) => Promise<void>;
  /** Ouvre un fichier SARIF (et le garde dans les récents). */
  openSarif: (path: string, file: string) => Promise<void>;
  forgetSarif: (path: string, file: string) => void;
}

/** Durée pendant laquelle une liste lue n'est pas relue en revenant sur la vue. */
export const FRESH_MS = 5 * 60_000;
/** Fichiers SARIF récents gardés par dépôt. */
const RECENT_MAX = 8;

const EMPTY: RepoSecurity = {
  section: 'code',
  scope: 'branch',
  code: {},
  details: {},
  dependabot: null,
  secrets: null,
  sarif: null,
};

const fresh = (loaded: Loaded<unknown> | null | undefined) =>
  !!loaded && (loaded.loading || (!loaded.error && Date.now() - loaded.at < FRESH_MS));

/** Fichiers récents avec `file` en tête (sans doublon, `RECENT_MAX` au plus). */
export const withRecent = (list: string[], file: string) =>
  [file, ...list.filter((f) => f !== file)].slice(0, RECENT_MAX);

export const useSecurity = create<SecurityState>()(
  persist(
    (set, get) => {
      const repo = (path: string) => get().repos[path] ?? EMPTY;
      const patch = (path: string, change: (r: RepoSecurity) => Partial<RepoSecurity>) =>
        set((s) => {
          const current = s.repos[path] ?? EMPTY;
          return { repos: { ...s.repos, [path]: { ...current, ...change(current) } } };
        });

      return {
        repos: {},
        recentSarif: {},
        setSection: (path, section) => patch(path, () => ({ section })),
        setScope: (path, scope) => patch(path, () => ({ scope })),

        async loadCode(path, reference, force = false) {
          const key = reference ?? '';
          if (!force && fresh(repo(path).code[key])) return;
          const previous = repo(path).code[key];
          patch(path, (r) => ({
            code: {
              ...r.code,
              [key]: { data: previous?.data ?? null, error: null, loading: true, at: 0 },
            },
          }));
          let loaded: Loaded<CodeScanningAlertList>;
          try {
            const data = await backend.codeScanningAlerts(path, await accountOf(path), reference);
            loaded = { data, error: null, loading: false, at: Date.now() };
          } catch (error) {
            loaded = { data: null, error, loading: false, at: Date.now() };
          }
          patch(path, (r) => ({ code: { ...r.code, [key]: loaded } }));
        },

        async loadDetail(path, number) {
          const known = repo(path).details[number];
          if (known) return known;
          try {
            const detail = await backend.codeScanningAlert(path, await accountOf(path), number);
            patch(path, (r) => ({ details: { ...r.details, [number]: detail } }));
            return detail;
          } catch {
            // Sans détail, la vue garde le résumé de la liste (sans l'aide de la règle).
            return null;
          }
        },

        async loadAlerts(path, kind, force = false) {
          if (!force && fresh(repo(path)[kind])) return;
          const previous = repo(path)[kind];
          patch(path, () => ({
            [kind]: { data: previous?.data ?? null, error: null, loading: true, at: 0 },
          }));
          let loaded: Loaded<SecurityAlertList>;
          try {
            const data = await backend.securityAlerts(
              path,
              await accountOf(path),
              kind === 'dependabot' ? 'dependabot' : 'secret-scanning',
            );
            loaded = { data, error: null, loading: false, at: Date.now() };
          } catch (error) {
            loaded = { data: null, error, loading: false, at: Date.now() };
          }
          patch(path, () => ({ [kind]: loaded }));
        },

        async openSarif(path, file) {
          patch(path, () => ({ sarif: { file, report: null, error: null, loading: true } }));
          let sarif: RepoSecurity['sarif'];
          try {
            const report = await backend.readSarif(file);
            sarif = { file, report, error: null, loading: false };
            set((s) => ({
              recentSarif: {
                ...s.recentSarif,
                [path]: withRecent(s.recentSarif[path] ?? [], file),
              },
            }));
          } catch (error) {
            sarif = { file, report: null, error, loading: false };
          }
          // Un autre fichier ouvert entre-temps : le dernier choisi l'emporte.
          if (repo(path).sarif?.file === file) patch(path, () => ({ sarif }));
        },

        forgetSarif: (path, file) =>
          set((s) => ({
            recentSarif: {
              ...s.recentSarif,
              [path]: (s.recentSarif[path] ?? []).filter((f) => f !== file),
            },
          })),
      };
    },
    {
      name: 'gitsune.security',
      version: 1,
      // Seuls les fichiers SARIF récents sont gardés ; les alertes sont relues de GitHub.
      partialize: ({ recentSarif }) => ({ recentSarif }),
    },
  ),
);
