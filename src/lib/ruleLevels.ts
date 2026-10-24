/**
 * Hiérarchie des règles, comme le moteur (`rules.rs`) : certains paramètres se définissent
 * pour tous les dépôts (**commun**, fichier de Gitsune inclus par `~/.gitconfig`), pour ceux
 * d'un **espace de travail** (fichier inclus par Git avec `includeIf`) ou pour un **dépôt**
 * (`.git/config`).
 *
 * - Listes (branches protégées, masquées) : réunies, sans doublon.
 * - Valeurs simples (branche principale, portée du graphe, récupération automatique, langues
 *   du correcteur, longueur du résumé) et groupe « convention » (convention, types, portées,
 *   blocage) : celles du niveau le plus proche qui les définit.
 * - `inherit` faux (`gitsune.inherit = false`) : seul le dépôt compte.
 *
 * Module sans dépendance (types seulement) : le moteur de démo s'en sert aussi (voir le
 * découpage du bundle dans vite.config.ts).
 */
import type { RepoSettings, RepoSettingsInfo } from './types';

/** Niveau édité : commun, un espace de travail (par son dossier) ou un dépôt. */
export type RuleTarget =
  { kind: 'common' } | { kind: 'workspace'; root: string } | { kind: 'repo'; path: string };

/** Niveau supérieur dont un niveau hérite, avec de quoi l'afficher. */
export interface RuleParent {
  level: 'common' | 'workspace';
  /** Nom de l'espace de travail (vide pour le commun). */
  name: string;
  /** Dossier de l'espace (`null` pour le commun). */
  root: string | null;
  settings: RepoSettings;
}

/** Niveau sans aucun réglage. */
export const emptyRules = (): RepoSettings => ({
  mainBranch: null,
  protectedBranches: [],
  pull: null,
  prune: null,
  autoFetch: null,
  signing: { enabled: null, format: null, key: null, program: null },
  spellLanguages: [],
  convention: null,
  conventionTypes: [],
  conventionScopes: [],
  blockNonConforming: false,
  maxSummary: null,
  template: null,
  hiddenBranches: [],
  defaultScope: null,
});

/** Seulement les clés hiérarchiques (les autres reprennent leur défaut). */
export function rulesOnly(s: RepoSettings): RepoSettings {
  return {
    ...emptyRules(),
    mainBranch: s.mainBranch,
    protectedBranches: [...s.protectedBranches],
    autoFetch: s.autoFetch,
    spellLanguages: [...s.spellLanguages],
    convention: s.convention,
    conventionTypes: [...s.conventionTypes],
    conventionScopes: [...s.conventionScopes],
    blockNonConforming: s.blockNonConforming,
    maxSummary: s.maxSummary,
    hiddenBranches: [...s.hiddenBranches],
    defaultScope: s.defaultScope,
  };
}

/** Aucune règle à ce niveau ? */
export const isEmptyRules = (s: RepoSettings) =>
  JSON.stringify(rulesOnly(s)) === JSON.stringify(emptyRules());

/**
 * Le niveau définit-il la convention des messages (groupe indissociable) ? Seulement si
 * `gitsune.convention` y est écrit (`none` compris) : des types, portées ou un blocage seuls
 * sont des restes de la 0.2 et ne masquent pas la convention héritée.
 */
export const definesConvention = (s: RepoSettings) => s.convention !== null;

function union(lists: string[][]): string[] {
  const out: string[] = [];
  for (const list of lists)
    for (const raw of list) {
      const value = raw.trim();
      if (value && !out.includes(value)) out.push(value);
    }
  return out;
}

/**
 * Ce qui s'applique : `own` complété par `parents` (du plus proche au plus général). Les clés
 * de Git (pull, signature, élagage, modèle) restent celles de `own`.
 */
export function effectiveRules(own: RepoSettings, parents: RepoSettings[]): RepoSettings {
  const levels = [own, ...parents];
  const first = <T>(pick: (s: RepoSettings) => T | null) =>
    levels.map(pick).find((v) => v !== null) ?? null;
  const convention = levels.find(definesConvention);
  return {
    ...own,
    mainBranch: first((s) => s.mainBranch),
    autoFetch: first((s) => s.autoFetch),
    maxSummary: first((s) => s.maxSummary),
    defaultScope: first((s) => s.defaultScope),
    spellLanguages: [...(levels.find((s) => s.spellLanguages.length)?.spellLanguages ?? [])],
    convention: convention?.convention ?? null,
    conventionTypes: [...(convention?.conventionTypes ?? [])],
    conventionScopes: [...(convention?.conventionScopes ?? [])],
    blockNonConforming: convention?.blockNonConforming ?? false,
    // Listes : du plus général au plus précis.
    protectedBranches: union([...levels].reverse().map((s) => s.protectedBranches)),
    hiddenBranches: union([...levels].reverse().map((s) => s.hiddenBranches)),
  };
}

/** Niveaux dont hérite un dépôt (aucun s'il s'en passe), du plus proche au plus général. */
export function parentsOf(info: RepoSettingsInfo): RuleParent[] {
  if (!info.inherit) return [];
  const out: RuleParent[] = [];
  if (info.workspace)
    out.push({
      level: 'workspace',
      name: info.workspace.name,
      root: info.workspace.root,
      settings: info.workspace.settings,
    });
  out.push({ level: 'common', name: '', root: null, settings: info.common });
  return out;
}

/** Valeur héritée la plus proche, avec son niveau d'origine, ou `null`. */
export function inheritedValue<T>(
  parents: RuleParent[],
  pick: (s: RepoSettings) => T | null,
): { value: T; parent: RuleParent } | null {
  for (const parent of parents) {
    const value = pick(parent.settings);
    if (value !== null) return { value, parent };
  }
  return null;
}

/** Valeurs héritées d'une liste (sans celles que le niveau a déjà), avec leur origine. */
export function inheritedList(
  parents: RuleParent[],
  pick: (s: RepoSettings) => string[],
  own: string[] = [],
): { value: string; parent: RuleParent }[] {
  const out: { value: string; parent: RuleParent }[] = [];
  // Du plus général au plus précis, comme `effectiveRules`.
  for (const parent of [...parents].reverse())
    for (const raw of pick(parent.settings)) {
      const value = raw.trim();
      if (value && !own.includes(value) && !out.some((o) => o.value === value))
        out.push({ value, parent });
    }
  return out;
}

/** Chemin comparable : `/` partout, sans `/` final (sans casse si demandé). */
export function normalizeRoot(path: string, caseInsensitive = false): string {
  const clean = path.replace(/\\/g, '/').replace(/(.)\/+$/, '$1');
  return caseInsensitive ? clean.toLowerCase() : clean;
}

/** Espace de travail (le plus précis) qui contient `path`, ou `null`. */
export function workspaceOf(path: string, roots: string[], caseInsensitive = false): string | null {
  const target = normalizeRoot(path, caseInsensitive);
  let best: string | null = null;
  for (const root of roots) {
    const r = normalizeRoot(root, caseInsensitive);
    if (!r) continue;
    const inside = target === r || target.startsWith(r.endsWith('/') ? r : `${r}/`);
    if (inside && (best === null || r.length > normalizeRoot(best).length)) best = root;
  }
  return best;
}

/** Nom affiché d'un espace (dernier élément du chemin). */
export const rootName = (root: string) =>
  normalizeRoot(root).split('/').filter(Boolean).pop() ?? root;
