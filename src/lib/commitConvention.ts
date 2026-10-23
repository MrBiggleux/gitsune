/**
 * Convention des messages de commit d'un dépôt (paramètres › Messages) : Conventional
 * Commits (`type(portée)!: description`), types et portées proposés, modèle de message.
 * Rien ici ne bloque un commit : l'interface affiche un conseil, et ne refuse que si le
 * dépôt le demande (« Bloquer le commit si le message n'est pas conforme »).
 */
import type { RepoSettings } from './types';

/** Types usuels de Conventional Commits (ordre de la spécification, puis les fréquents). */
export const DEFAULT_TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
];

/** Longueur conseillée de la première ligne, sans réglage du dépôt. */
export const DEFAULT_MAX_SUMMARY = 72;

export interface ConventionRules {
  types: string[];
  /** Portées proposées ; vide : toute portée est acceptée. */
  scopes: string[];
}

/** Règles d'un dépôt, ou `null` sans convention. */
export function conventionRules(settings: RepoSettings | null | undefined): ConventionRules | null {
  if (settings?.convention !== 'conventional') return null;
  return {
    types: settings.conventionTypes.length ? settings.conventionTypes : DEFAULT_TYPES,
    scopes: settings.conventionScopes,
  };
}

export interface ConventionalHeader {
  type: string;
  scope: string | null;
  breaking: boolean;
  description: string;
  /** Longueur de l'en-tête `type(portée)!: ` (le correcteur l'ignore). */
  prefix: number;
}

const HEADER = /^([A-Za-z][\w-]*)(?:\(([^()]*)\))?(!)?:[ \t]?(.*)$/;

/** En-tête Conventional Commits d'une première ligne, ou `null`. */
export function parseHeader(summary: string): ConventionalHeader | null {
  const match = HEADER.exec(summary);
  if (!match) return null;
  const [, type, scope, bang, description] = match;
  return {
    type,
    scope: scope === undefined ? null : scope.trim(),
    breaking: !!bang,
    description,
    prefix: summary.length - description.length,
  };
}

export type ConventionIssue =
  /** Pas d'en-tête `type: description`. */
  | { kind: 'format' }
  /** Type absent de la liste. */
  | { kind: 'type'; type: string }
  /** Portée absente de la liste (si le dépôt en propose). */
  | { kind: 'scope'; scope: string }
  /** Portée vide : `feat(): …`. */
  | { kind: 'emptyScope' }
  /** Pas d'espace après les deux-points, ou description vide. */
  | { kind: 'description' };

/** Problème du message au regard de la convention, ou `null` s'il est conforme (ou vide). */
export function checkConventional(summary: string, rules: ConventionRules): ConventionIssue | null {
  const text = summary.trim();
  if (!text) return null;
  // Messages générés par Git : acceptés tels quels (comme commitlint).
  if (/^(Merge|Revert|fixup!|squash!|amend!) /.test(text)) return null;
  const header = parseHeader(text);
  if (!header) return { kind: 'format' };
  if (!rules.types.includes(header.type)) return { kind: 'type', type: header.type };
  if (header.scope !== null) {
    if (!header.scope) return { kind: 'emptyScope' };
    const scopes = header.scope.split(/[,/]/).map((s) => s.trim());
    const unknown = rules.scopes.length ? scopes.find((s) => !rules.scopes.includes(s)) : null;
    if (unknown) return { kind: 'scope', scope: unknown };
  }
  // `type: description` : une espace après les deux-points, puis du texte.
  if (!/\s/.test(text[header.prefix - 1]) || !header.description.trim()) {
    return { kind: 'description' };
  }
  return null;
}

/**
 * Longueur du début de la première ligne que le correcteur ne vérifie pas : l'en-tête
 * `type(portée)!: `, y compris pendant sa saisie (`feat`, `fix(gra`). Sans convention
 * réglée pour le dépôt, seulement si le type est un type usuel (`feat`, `fix`…) : un
 * « Note: » reste vérifié.
 */
export function spellSkip(summary: string, rules: ConventionRules | null): number {
  const types = rules?.types ?? DEFAULT_TYPES;
  const known = (type: string) => types.includes(type.toLowerCase());
  const header = parseHeader(summary);
  if (header) return rules || known(header.type) ? header.prefix : 0;
  const partial = /^([A-Za-z][\w-]*)(?:\([^()]*\)?)?!?$/.exec(summary);
  return partial && known(partial[1]) ? summary.length : 0;
}

/**
 * Types proposés pendant la saisie : tant que la ligne n'a pas d'en-tête, ceux qui
 * commencent par le mot tapé (tous si la ligne est vide).
 */
export function typeSuggestions(summary: string, types: string[]): string[] {
  if (parseHeader(summary)) return [];
  const word = summary.trim();
  if (!word) return types;
  if (/[\s:(]/.test(word)) return [];
  return types.filter((t) => t.startsWith(word.toLowerCase()) && t !== word);
}

/** Change (ou ajoute) le type de la première ligne, en gardant portée et description. */
export function withType(summary: string, type: string): string {
  const header = parseHeader(summary);
  if (header) {
    const scope = header.scope !== null ? `(${header.scope})` : '';
    return `${type}${scope}${header.breaking ? '!' : ''}: ${header.description}`;
  }
  // Mot en cours de saisie (début d'un type) : remplacé ; sinon le texte devient la description.
  const rest = typeSuggestions(summary, [type]).length || summary.trim() === type ? '' : summary;
  return `${type}: ${rest.trimStart()}`;
}

/** Ajoute ou change la portée (vide : retirée). */
export function withScope(summary: string, scope: string | null): string {
  const header = parseHeader(summary);
  if (!header) return summary;
  const part = scope ? `(${scope})` : '';
  return `${header.type}${part}${header.breaking ? '!' : ''}: ${header.description}`;
}

/** Ajoute ou retire la marque de changement incompatible (`!`). */
export function toggleBreaking(summary: string): string {
  const header = parseHeader(summary);
  if (!header) return summary;
  const scope = header.scope !== null ? `(${header.scope})` : '';
  return `${header.type}${scope}${header.breaking ? '' : '!'}: ${header.description}`;
}

/**
 * Message prérempli par le modèle (`commit.template`) : lignes de commentaire (`#`)
 * retirées, première ligne → résumé, la suite → description ; les commentaires servent
 * d'indication dans la description vide.
 */
export function templateDraft(text: string | null | undefined) {
  if (!text) return null;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const kept = lines.filter((l) => !l.startsWith('#'));
  const hint = lines
    .filter((l) => l.startsWith('#'))
    .map((l) => l.replace(/^#\s?/, ''))
    .join('\n')
    .trim();
  const [summary = '', ...body] = kept;
  return { summary: summary.trimEnd(), body: body.join('\n').trim(), hint };
}
