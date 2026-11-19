import type {
  DeployRule,
  PlanRequest,
  RepoDeployInput,
  RepoException,
  RepoMode,
  RepoPlan,
  RepoTarget,
  RuleItem,
} from './types';
import { isBlockTarget } from './repoSources';

/*
 * Règles de déploiement par espace de travail (vue « Déploiements ») : héritage
 * espace → dépôt et ce que les règles veulent dans chaque dépôt. Fonctions pures ; le moteur
 * garde les règles et compare le voulu aux manifestes (crates/gitsune-core/src/deploy_rules.rs).
 */

export const itemId = (i: RuleItem) => `${i.kind}:${i.item}`;

const NO_EXCEPTION: RepoException = { excluded: false, add: [], remove: [] };

/** Règle neuve : rien de choisi, skills pour Claude, instructions dans AGENTS.md, partagé. */
export function emptyRule(sourceId: string, root: string): DeployRule {
  return {
    sourceId,
    root,
    items: [],
    skillTargets: ['claude'],
    instructionTarget: 'agents-md',
    mode: 'shared',
    repos: {},
  };
}

export const exceptionOf = (rule: DeployRule, repo: string): RepoException =>
  rule.repos[repo] ?? NO_EXCEPTION;

const has = (list: RuleItem[], i: RuleItem) => list.some((x) => itemId(x) === itemId(i));
const without = (list: RuleItem[], i: RuleItem) => list.filter((x) => itemId(x) !== itemId(i));

/** Éléments qui s'appliquent au dépôt : ceux de l'espace, moins ses retraits, plus ses ajouts. */
export function effectiveItems(rule: DeployRule, repo: string): RuleItem[] {
  const e = exceptionOf(rule, repo);
  if (e.excluded) return [];
  return [
    ...rule.items.filter((i) => !has(e.remove, i)),
    ...e.add.filter((i) => !has(rule.items, i)),
  ];
}

/** Le dépôt s'écarte de son espace (exclu, ou des éléments ajoutés / retirés). */
export const isCustomized = (rule: DeployRule, repo: string) => {
  const e = exceptionOf(rule, repo);
  return e.excluded || e.add.length > 0 || e.remove.length > 0;
};

function withException(rule: DeployRule, repo: string, e: RepoException): DeployRule {
  const repos = { ...rule.repos };
  if (e.excluded || e.add.length || e.remove.length) repos[repo] = e;
  else delete repos[repo];
  return { ...rule, repos };
}

/**
 * Coche ou décoche un élément pour tout l'espace. Les exceptions devenues inutiles
 * s'effacent : un ajout de dépôt est désormais hérité, un retrait ne retire plus rien.
 */
export function setWorkspaceItem(rule: DeployRule, item: RuleItem, on: boolean): DeployRule {
  const items = on
    ? has(rule.items, item)
      ? rule.items
      : [...rule.items, item]
    : without(rule.items, item);
  let next: DeployRule = { ...rule, items };
  for (const [repo, e] of Object.entries(rule.repos)) {
    next = withException(next, repo, {
      ...e,
      add: on ? without(e.add, item) : e.add,
      remove: on ? e.remove : without(e.remove, item),
    });
  }
  return next;
}

/** Coche ou décoche un élément pour un seul dépôt : exception à la règle de l'espace. */
export function setRepoItem(
  rule: DeployRule,
  repo: string,
  item: RuleItem,
  on: boolean,
): DeployRule {
  const e = exceptionOf(rule, repo);
  const inherited = has(rule.items, item);
  return withException(rule, repo, {
    excluded: false,
    add: on && !inherited ? [...without(e.add, item), item] : without(e.add, item),
    remove: !on && inherited ? [...without(e.remove, item), item] : without(e.remove, item),
  });
}

export function setRepoExcluded(rule: DeployRule, repo: string, excluded: boolean): DeployRule {
  return withException(rule, repo, { ...exceptionOf(rule, repo), excluded });
}

/** « Revenir à l'héritage » : le dépôt suit de nouveau son espace. */
export const resetRepo = (rule: DeployRule, repo: string) =>
  withException(rule, repo, NO_EXCEPTION);

/** Mode imposé par la destination (bloc commité, ou fichier personnel), comme la page du dépôt. */
export function modeFor(target: RepoTarget, wanted: RepoMode): RepoMode {
  if (target === 'claude-local-md') return 'local';
  if (isBlockTarget(target)) return 'shared';
  return wanted;
}

/** Déploiements voulus par la règle dans un dépôt. */
export function wantedInputs(rule: DeployRule, repo: string): RepoDeployInput[] {
  return effectiveItems(rule, repo).flatMap((i): RepoDeployInput[] => {
    const base = { sourceId: rule.sourceId, kind: i.kind, item: i.item };
    if (i.kind === 'skill')
      return rule.skillTargets.map((target) => ({ ...base, target, mode: rule.mode }));
    if (i.kind === 'hooks') return [{ ...base, target: 'hooks', mode: rule.mode }];
    return [
      { ...base, target: rule.instructionTarget, mode: modeFor(rule.instructionTarget, rule.mode) },
    ];
  });
}

/**
 * Demandes de plan d'une source : chaque dépôt avec la réunion de ce que veulent les règles
 * qui le couvrent (son espace, un espace parent, ou une règle à son nom). `repos` : chemins
 * de dépôts par racine de règle.
 */
export function planRequests(
  rules: DeployRule[],
  sourceId: string,
  repos: Record<string, string[]>,
): PlanRequest[] {
  const wanted = new Map<string, Map<string, RepoDeployInput>>();
  for (const rule of rules) {
    if (rule.sourceId !== sourceId) continue;
    for (const repo of repos[rule.root] ?? [rule.root]) {
      const map = wanted.get(repo) ?? new Map<string, RepoDeployInput>();
      for (const w of wantedInputs(rule, repo)) map.set(`${w.kind}|${w.item}|${w.target}`, w);
      wanted.set(repo, map);
    }
  }
  return [...wanted].map(([path, map]) => ({ path, wanted: [...map.values()] }));
}

/** Règle qui couvre un dépôt, et ce qu'elle y veut pour un élément donné. */
export interface RuleOrigin {
  /** Racine de la règle : espace de travail, ou le dépôt lui-même (`solo`). */
  root: string;
  solo: boolean;
  /**
   * `inherited` : voulu par l'espace ; `added` : ajouté pour ce dépôt ; `removed` : retiré
   * pour ce dépôt ; `excluded` : dépôt exclu ; `absent` : la règle ne le demande pas.
   */
  state: 'inherited' | 'added' | 'removed' | 'excluded' | 'absent';
}

/**
 * Règles d'une source qui couvrent un dépôt (page « Assistants IA » : d'où vient un élément
 * posé par une règle). `repos` : chemins de dépôts par racine de règle (`reposByRoot`).
 * Les règles qui veulent l'élément passent en premier.
 */
export function ruleOrigins(
  rules: DeployRule[],
  sourceId: string,
  item: RuleItem,
  repo: string,
  repos: Record<string, string[]>,
): RuleOrigin[] {
  const out: RuleOrigin[] = [];
  for (const rule of rules) {
    if (rule.sourceId !== sourceId) continue;
    const covered = repos[rule.root];
    const solo = !covered;
    if (solo ? rule.root !== repo : !covered.includes(repo)) continue;
    const e = exceptionOf(rule, repo);
    const state: RuleOrigin['state'] = e.excluded
      ? 'excluded'
      : has(e.remove, item)
        ? 'removed'
        : has(e.add, item) && !has(rule.items, item)
          ? 'added'
          : has(rule.items, item)
            ? 'inherited'
            : 'absent';
    out.push({ root: rule.root, solo, state });
  }
  const wanted = (o: RuleOrigin) => (o.state === 'inherited' || o.state === 'added' ? 0 : 1);
  return out.sort((a, b) => wanted(a) - wanted(b));
}

/** Plan sans rien à faire dans ce dépôt (le moteur renvoie aussi les dépôts à jour). */
export const isIdle = (p: RepoPlan) =>
  !p.error && p.add.length === 0 && p.remove.length === 0 && p.kept.length === 0;

/** Totaux du plan (en-tête de la colonne « Plan »). */
export function planTotals(plans: RepoPlan[]) {
  const busy = plans.filter((p) => !isIdle(p));
  return {
    repos: busy.filter((p) => !p.error && (p.add.length || p.remove.length)).length,
    add: busy.reduce((n, p) => n + p.add.length, 0),
    remove: busy.reduce((n, p) => n + p.remove.length, 0),
    kept: busy.reduce((n, p) => n + p.kept.length, 0),
    errors: busy.filter((p) => p.error).length,
  };
}
