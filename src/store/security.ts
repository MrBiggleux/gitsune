import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { accountOf } from '../lib/actions';
import { backend } from '../lib/backend';
import type {
  Artifact,
  ArtifactList,
  CodeAlertState,
  CodeScanningAlert,
  CodeScanningAlertList,
  DependencyReview,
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

/** Alertes code scanning montrées : toutes, ou seulement celles que la branche change. */
export type CompareFilter = 'all' | 'introduced' | 'fixed';

/** Section Dependabot : alertes de la branche par défaut, ou dependency review de la branche. */
export type DependabotMode = 'alerts' | 'review';

/** Rapport SARIF ouvert : fichier du disque, ou artefact de GitHub Actions. */
export interface OpenSarif {
  /** Fichier (chemin), ou `artifact:<id>` pour un artefact. */
  file: string;
  artifact: Artifact | null;
  report: SarifReport | null;
  error: unknown;
  loading: boolean;
}

/** Clé d'une alerte code scanning lue (`fixed:` pour les corrigées). */
export const codeKey = (reference: string | null, state: CodeAlertState = 'open') =>
  `${state === 'fixed' ? 'fixed:' : ''}${reference ?? ''}`;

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
  compare: CompareFilter;
  dependabotMode: DependabotMode;
  /** Problème choisi (clé de `Problem`), gardé pour y revenir depuis un diff. */
  selected: string | null;
  /** Code scanning, par référence (`codeKey` : `''` pour la branche par défaut). */
  code: Record<string, Loaded<CodeScanningAlertList>>;
  /** Détails des alertes code scanning (aide de la règle), par numéro. */
  details: Record<number, CodeScanningAlert>;
  dependabot: Loaded<SecurityAlertList> | null;
  secrets: Loaded<SecurityAlertList> | null;
  /** Dependency review, par comparaison (`base...head`). */
  review: Record<string, Loaded<DependencyReview>>;
  /** Artefacts de GitHub Actions, par branche. */
  artifacts: Record<string, Loaded<ArtifactList>>;
  sarif: OpenSarif | null;
}

interface SecurityState {
  repos: Record<string, RepoSecurity>;
  /** Fichiers SARIF ouverts récemment, par dépôt (les plus récents d'abord ; gardés). */
  recentSarif: Record<string, string[]>;
  setSection: (path: string, section: SecuritySection) => void;
  setScope: (path: string, scope: SecurityScope) => void;
  setCompare: (path: string, compare: CompareFilter) => void;
  setDependabotMode: (path: string, mode: DependabotMode) => void;
  select: (path: string, key: string | null) => void;
  /**
   * Montre un problème depuis ailleurs (marqueur d'un diff) : sa section, toutes les
   * alertes de la portée, le problème choisi.
   */
  focus: (path: string, section: SecuritySection, key: string) => void;
  /**
   * Code scanning de `reference` (`null` : branche par défaut), ouvertes ou corrigées sur
   * cette référence (`state`) ; `force` : relit.
   */
  loadCode: (
    path: string,
    reference: string | null,
    force?: boolean,
    state?: CodeAlertState,
  ) => Promise<void>;
  loadDetail: (path: string, number: number) => Promise<CodeScanningAlert | null>;
  loadAlerts: (path: string, kind: 'dependabot' | 'secrets', force?: boolean) => Promise<void>;
  /** Dependency review de `base` à `head` (branches). */
  loadReview: (path: string, base: string, head: string, force?: boolean) => Promise<void>;
  /** Artefacts de GitHub Actions de `branch`. */
  loadArtifacts: (path: string, branch: string, force?: boolean) => Promise<void>;
  /** Ouvre les SARIF d'un artefact (archive téléchargée par le moteur). */
  openArtifact: (path: string, artifact: Artifact) => Promise<void>;
  /** Ouvre un fichier SARIF (et le garde dans les récents). */
  openSarif: (path: string, file: string) => Promise<void>;
  forgetSarif: (path: string, file: string) => void;
  /** Ferme le rapport SARIF (retour au choix d'un fichier ou d'un artefact). */
  closeSarif: (path: string) => void;
}

/** Durée pendant laquelle une liste lue n'est pas relue en revenant sur la vue. */
export const FRESH_MS = 5 * 60_000;
/** Fichiers SARIF récents gardés par dépôt. */
const RECENT_MAX = 8;

const EMPTY: RepoSecurity = {
  section: 'code',
  scope: 'branch',
  compare: 'all',
  dependabotMode: 'alerts',
  selected: null,
  code: {},
  details: {},
  dependabot: null,
  secrets: null,
  review: {},
  artifacts: {},
  sarif: null,
};

/** Lit `read` et rend son résultat ou son erreur, daté. */
async function settle<T>(read: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await read(), error: null, loading: false, at: Date.now() };
  } catch (error) {
    return { data: null, error, loading: false, at: Date.now() };
  }
}

/** En cours de lecture, en gardant les données précédentes à l'écran. */
const pending = <T>(previous: Loaded<T> | null | undefined): Loaded<T> => ({
  data: previous?.data ?? null,
  error: null,
  loading: true,
  at: 0,
});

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
        setSection: (path, section) => patch(path, () => ({ section, selected: null })),
        setScope: (path, scope) => patch(path, () => ({ scope, selected: null })),
        setCompare: (path, compare) => patch(path, () => ({ compare, selected: null })),
        setDependabotMode: (path, dependabotMode) =>
          patch(path, () => ({ dependabotMode, selected: null })),
        select: (path, selected) => patch(path, () => ({ selected })),
        focus: (path, section, selected) =>
          patch(path, (r) => ({
            section,
            selected,
            compare: 'all',
            dependabotMode: section === 'dependabot' ? 'alerts' : r.dependabotMode,
          })),

        async loadCode(path, reference, force = false, state = 'open') {
          const key = codeKey(reference, state);
          if (!force && fresh(repo(path).code[key])) return;
          patch(path, (r) => ({ code: { ...r.code, [key]: pending(r.code[key]) } }));
          const loaded = await settle(async () =>
            backend.codeScanningAlerts(path, await accountOf(path), reference, state),
          );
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

        async loadReview(path, base, head, force = false) {
          const key = `${base}...${head}`;
          if (!force && fresh(repo(path).review[key])) return;
          patch(path, (r) => ({ review: { ...r.review, [key]: pending(r.review[key]) } }));
          const loaded = await settle(async () =>
            backend.dependencyReview(path, await accountOf(path), base, head),
          );
          patch(path, (r) => ({ review: { ...r.review, [key]: loaded } }));
        },

        async loadArtifacts(path, branch, force = false) {
          if (!force && fresh(repo(path).artifacts[branch])) return;
          patch(path, (r) => ({
            artifacts: { ...r.artifacts, [branch]: pending(r.artifacts[branch]) },
          }));
          const loaded = await settle(async () =>
            backend.branchArtifacts(path, await accountOf(path), branch),
          );
          patch(path, (r) => ({ artifacts: { ...r.artifacts, [branch]: loaded } }));
        },

        async openArtifact(path, artifact) {
          const file = `artifact:${artifact.id}`;
          patch(path, () => ({
            selected: null,
            sarif: { file, artifact, report: null, error: null, loading: true },
          }));
          const loaded = await settle(async () =>
            backend.artifactSarif(path, await accountOf(path), artifact.id, artifact.name),
          );
          const sarif = {
            file,
            artifact,
            report: loaded.data,
            error: loaded.error,
            loading: false,
          };
          // Un autre rapport ouvert entre-temps : le dernier choisi l'emporte.
          if (repo(path).sarif?.file === file) patch(path, () => ({ sarif }));
        },

        async openSarif(path, file) {
          patch(path, () => ({
            selected: null,
            sarif: { file, artifact: null, report: null, error: null, loading: true },
          }));
          let sarif: OpenSarif;
          try {
            const report = await backend.readSarif(file);
            sarif = { file, artifact: null, report, error: null, loading: false };
            set((s) => ({
              recentSarif: {
                ...s.recentSarif,
                [path]: withRecent(s.recentSarif[path] ?? [], file),
              },
            }));
          } catch (error) {
            sarif = { file, artifact: null, report: null, error, loading: false };
          }
          // Un autre fichier ouvert entre-temps : le dernier choisi l'emporte.
          if (repo(path).sarif?.file === file) patch(path, () => ({ sarif }));
        },

        closeSarif: (path) => patch(path, () => ({ sarif: null, selected: null })),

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
