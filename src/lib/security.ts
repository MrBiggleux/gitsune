/**
 * Vue Sécurité : modèle commun aux alertes GitHub (code scanning, Dependabot, secret scanning)
 * et aux résultats d'un fichier SARIF, pour une seule liste et un seul détail. Fonctions
 * pures, sans React (testées dans `security.test.ts`).
 */
import type {
  CodeScanningAlert,
  DependencyChange,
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

/**
 * Place d'un problème dans la comparaison de la branche avec la branche par défaut : alerte
 * introduite ou corrigée par la branche, dépendance ajoutée ou retirée (dependency review).
 */
export type ProblemStatus = 'introduced' | 'fixed' | 'added' | 'removed';

/** Avis de sécurité d'une dépendance (dependency review). */
export interface ProblemAdvisory {
  id: string;
  summary: string;
  url: string;
  severity: Severity;
}

/** Problème affiché : alerte GitHub, dépendance changée par la branche ou résultat SARIF. */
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
  /** Manifeste (Dependabot, dependency review). */
  manifest: string | null;
  status: ProblemStatus | null;
  /** Dependency review : vulnérabilités connues de la version ajoutée. */
  advisories: ProblemAdvisory[];
}

const severityOf = (value: string | null | undefined): Severity =>
  SEVERITY_ORDER.includes(value as Severity) ? (value as Severity) : 'note';

/** Alerte code scanning → problème (`status` : sa place par rapport à la branche par défaut). */
export function fromCodeScanning(
  alert: CodeScanningAlert,
  status: ProblemStatus | null = null,
): Problem {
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
    status,
    advisories: [],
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
    status: null,
    advisories: [],
  };
}

/**
 * Dépendance ajoutée ou retirée par la branche → problème : la sévérité de sa vulnérabilité
 * la plus grave (`note` sans vulnérabilité connue), le premier avis comme lien.
 */
export function fromDependencyChange(change: DependencyChange, index: number): Problem {
  const advisories = change.vulnerabilities.map((v) => ({
    id: v.ghsaId,
    summary: v.summary,
    url: v.url,
    severity: severityOf(v.severity),
  }));
  const severity =
    SEVERITY_ORDER.find((s) => advisories.some((a) => a.severity === s)) ?? ('note' as Severity);
  const removed = change.changeType === 'removed';
  return {
    key: `review:${index}`,
    severity,
    rule: `${change.ecosystem}:${change.name}`,
    title: `${change.name} ${change.version}`,
    message: advisories.map((a) => `${a.id} : ${a.summary}`).join('\n'),
    place: null,
    url: advisories[0]?.url ?? change.sourceRepositoryUrl ?? null,
    number: null,
    flows: [],
    manifest: change.manifest || null,
    status: removed ? 'removed' : 'added',
    advisories,
  };
}

/** Alertes de la branche comparées à celles de la branche par défaut. */
export interface AlertComparison {
  /** Numéros des alertes ouvertes sur la branche, pas sur la branche par défaut. */
  introduced: Set<number>;
  /** Alertes corrigées sur la branche, encore ouvertes sur la branche par défaut. */
  fixed: CodeScanningAlert[];
}

/**
 * Comparaison par numéro d'alerte (le même problème garde son numéro d'une référence à
 * l'autre) ; `null` tant que la branche par défaut ou les alertes corrigées manquent.
 */
export function compareAlerts(
  branchOpen: CodeScanningAlert[] | undefined,
  baseOpen: CodeScanningAlert[] | undefined,
  branchFixed: CodeScanningAlert[] | undefined,
): AlertComparison | null {
  if (!branchOpen || !baseOpen || !branchFixed) return null;
  const base = new Set(baseOpen.map((a) => a.number));
  return {
    introduced: new Set(branchOpen.filter((a) => !base.has(a.number)).map((a) => a.number)),
    fixed: branchFixed.filter((a) => base.has(a.number)),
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
        status: null,
        advisories: [],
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

/**
 * Problèmes d'un fichier du dépôt par numéro de ligne (marqueurs d'un diff), du plus grave
 * au plus léger ; chemins ramenés au dépôt (`repoRelative`).
 */
export function marksOf(problems: Problem[], file: string, repo: string) {
  const marks = new Map<number, Problem[]>();
  for (const p of problems) {
    const line = p.place?.line;
    if (!line || repoRelative(p.place!.path, repo) !== file) continue;
    marks.set(line, [...(marks.get(line) ?? []), p]);
  }
  for (const list of marks.values()) list.sort(bySeverityThenPlace);
  return marks;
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
