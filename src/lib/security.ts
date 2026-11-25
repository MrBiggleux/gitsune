/**
 * Vue Sécurité : modèle commun aux alertes GitHub (code scanning, Dependabot, secret scanning)
 * et aux résultats d'un fichier SARIF, pour une seule liste et un seul détail. Fonctions
 * pures, sans React (testées dans `security.test.ts`).
 */
import type {
  CodeScanningAlert,
  Finding,
  Place,
  PullRequest,
  SarifReport,
  SecurityAlert,
  Severity,
} from './types';

/** Sévérités, de la plus grave à la plus légère (ordre d'affichage). */
export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'note'];

/** Emplacement d'un problème dans le dépôt. */
export interface ProblemPlace {
  /** Chemin tel que donné par l'outil. */
  path: string;
  line: number | null;
  message: string | null;
}

/** Problème affiché : alerte GitHub ou résultat SARIF. */
export interface Problem {
  /** Clé unique dans la liste (`code:14`, `dependabot:31`, `sarif:2`). */
  key: string;
  severity: Severity;
  /** Règle (`js/sql-injection`), paquet et avis, ou type de secret. */
  rule: string;
  /** Titre court : nom ou description de la règle, sinon la règle. */
  title: string;
  message: string;
  place: ProblemPlace | null;
  /** Page de l'alerte chez GitHub. */
  url: string | null;
  /** Numéro de l'alerte code scanning (détail à charger). */
  number: number | null;
  /** Résultat SARIF : chemins des données (de la source au puits). */
  flows: ProblemPlace[][];
  /** Manifeste (Dependabot). */
  manifest: string | null;
}

const severityOf = (value: string | null | undefined): Severity =>
  SEVERITY_ORDER.includes(value as Severity) ? (value as Severity) : 'note';

/** Alerte code scanning → problème. */
export function fromCodeScanning(alert: CodeScanningAlert): Problem {
  const instance = alert.mostRecentInstance;
  const location = instance?.location;
  return {
    key: `code:${alert.number}`,
    severity: severityOf(alert.severity),
    rule: alert.rule.id,
    title: alert.rule.description || alert.rule.name || alert.rule.id,
    message: instance?.message ?? '',
    place: location ? { path: location.path, line: location.startLine, message: null } : null,
    url: alert.url || null,
    number: alert.number,
    flows: [],
    manifest: null,
  };
}

/** Alerte Dependabot ou secret scanning → problème (jamais la valeur d'un secret). */
export function fromSecurityAlert(alert: SecurityAlert): Problem {
  return {
    key: `${alert.kind}:${alert.number}`,
    severity: severityOf(alert.severity),
    rule: alert.title,
    title: alert.title,
    message: '',
    place: null,
    url: alert.url || null,
    number: null,
    flows: [],
    manifest: alert.location || null,
  };
}

const placeOf = (place: Place | null): ProblemPlace | null =>
  place?.path ? { path: place.path, line: place.startLine, message: place.message } : null;

/** Résultats actifs d'un rapport SARIF → problèmes (les résultats supprimés sont écartés). */
export function fromSarif(report: SarifReport): Problem[] {
  const rules = new Map(report.rules.map((r) => [r.id, r]));
  return report.findings
    .map((finding: Finding, index) => ({ finding, index }))
    .filter(({ finding }) => !finding.suppressed)
    .map(({ finding, index }) => {
      const rule = rules.get(finding.ruleId);
      return {
        key: `sarif:${index}`,
        severity: finding.severity,
        rule: finding.ruleId,
        title: rule?.shortDescription || rule?.name || finding.ruleId,
        message: finding.message,
        place: placeOf(finding.location),
        url: null,
        number: null,
        flows: finding.flows
          .map((flow) => flow.steps.map(placeOf).filter((p): p is ProblemPlace => !!p))
          .filter((steps) => steps.length > 0),
        manifest: null,
      };
    });
}

/** Regroupement de la liste. */
export type ProblemGrouping = 'severity' | 'rule' | 'file';

export interface ProblemGroup {
  key: string;
  /** Sévérité (regroupement par sévérité), règle ou fichier. */
  label: string;
  severity: Severity;
  problems: Problem[];
}

const bySeverityThenPlace = (a: Problem, b: Problem) =>
  SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
  (a.place?.path ?? a.manifest ?? '').localeCompare(b.place?.path ?? b.manifest ?? '') ||
  (a.place?.line ?? 0) - (b.place?.line ?? 0) ||
  a.key.localeCompare(b.key);

/**
 * Groupes de la liste : par sévérité (de la plus grave), par règle ou par fichier (le plus
 * grave d'abord, puis par nom) ; dans un groupe, du plus grave au plus léger puis par lieu.
 */
export function groupProblems(problems: Problem[], by: ProblemGrouping): ProblemGroup[] {
  const groups = new Map<string, Problem[]>();
  for (const p of problems) {
    const key =
      by === 'severity' ? p.severity : by === 'rule' ? p.rule : (p.place?.path ?? p.manifest ?? '');
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups]
    .map(([key, list]) => {
      const sorted = [...list].sort(bySeverityThenPlace);
      return { key, label: key, severity: sorted[0].severity, problems: sorted };
    })
    .sort(
      (a, b) =>
        SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) ||
        (by === 'severity' ? 0 : a.label.localeCompare(b.label)),
    );
}

/** Nombre de problèmes par sévérité. */
export function countBySeverity(problems: Problem[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, note: 0 };
  for (const p of problems) counts[p.severity]++;
  return counts;
}

/**
 * Chemin d'un problème relatif au dépôt `repo` : tel quel s'il est relatif ; un chemin
 * absolu (SARIF produit sur une autre machine, en CI) l'est d'après le dossier du dépôt, et
 * à défaut d'après le nom du dossier du dépôt trouvé dans le chemin
 * (`D:/a/1/s/gitsune/src/a.ts` → `src/a.ts`) ; `null` s'il n'est pas dans le dépôt.
 */
export function repoRelative(file: string, repo: string): string | null {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '');
  const path = norm(file);
  const absolute = /^([a-z]:)?\//i.test(path);
  if (!absolute) return path || null;
  const root = norm(repo).replace(/\/+$/, '');
  if (path.toLowerCase().startsWith(`${root.toLowerCase()}/`)) return path.slice(root.length + 1);
  const name = root.split('/').pop();
  const at = name ? path.toLowerCase().lastIndexOf(`/${name.toLowerCase()}/`) : -1;
  return at >= 0 ? path.slice(at + name!.length + 2) : null;
}

/** Pull request ouverte dont la branche source est `branch` (la plus récente). */
export function openPullOf(prs: PullRequest[] | undefined, branch: string | null) {
  if (!branch) return null;
  return (
    (prs ?? [])
      .filter((p) => p.state === 'open' && p.sourceBranch === branch)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
  );
}

/** Référence analysée par GitHub pour une portée. */
export function referenceOf(
  scope: 'branch' | 'pr' | 'default',
  branch: string | null,
  pr: number | null,
): string | null {
  if (scope === 'pr' && pr) return `refs/pull/${pr}/merge`;
  if (scope === 'branch' && branch) return `refs/heads/${branch}`;
  return null;
}
