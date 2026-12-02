/**
 * Assistant : lecture des fils pour l'affichage (fonctions pures, testées). Les éléments
 * viennent de `threadItems` (`@bestiaire/ai`), recalculés à chaque entrée reçue ; ceux qui
 * n'ont pas changé reprennent leur objet précédent, pour que leurs lignes (`memo`) ne se
 * redessinent pas à chaque morceau de texte.
 */
import { threadItems } from '@bestiaire/ai';
import type { AssistantEntry, PermissionOption, ThreadItem } from './types';

/** Même contenu affiché (comparaison peu coûteuse, sans parcours des textes). */
export function sameItem(a: ThreadItem, b: ThreadItem): boolean {
  if (a.kind !== b.kind || a.key !== b.key) return false;
  switch (a.kind) {
    case 'user':
    case 'message':
    case 'thought':
      return a.text === (b as typeof a).text;
    case 'tool': {
      const x = a.tool;
      const y = (b as typeof a).tool;
      return (
        x.title === y.title &&
        x.kind === y.kind &&
        x.status === y.status &&
        x.detail === y.detail &&
        x.diffs === y.diffs &&
        x.output === y.output
      );
    }
    case 'plan':
      return a.entries === (b as typeof a).entries;
    case 'permission':
      return a.request === (b as typeof a).request && a.answer === (b as typeof a).answer;
    case 'turn':
      return a.stopReason === (b as typeof a).stopReason && a.costUsd === (b as typeof a).costUsd;
    case 'error':
      return a.code === (b as typeof a).code && a.detail === (b as typeof a).detail;
  }
}

/** Éléments d'un fil, en reprenant les objets inchangés de `previous`. */
export function stableItems(entries: AssistantEntry[], previous: ThreadItem[]): ThreadItem[] {
  const items = threadItems(entries);
  const byKey = new Map(previous.map((item) => [item.key, item]));
  return items.map((item) => {
    const old = byKey.get(item.key);
    return old && sameItem(old, item) ? old : item;
  });
}

/** Skills jointes aux demandes, par clé d'élément (`e<n>`, comme `threadItems`). */
export function skillsByKey(entries: AssistantEntry[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  entries.forEach((entry, i) => {
    if (entry.kind === 'user' && entry.skills?.length) map.set(`e${i}`, entry.skills);
  });
  return map;
}

/** Demandes dont des secrets ont été masqués avant l'envoi, par clé d'élément. */
export function maskedKeys(entries: AssistantEntry[]): Set<string> {
  const keys = new Set<string>();
  entries.forEach((entry, i) => {
    if (entry.kind === 'user' && entry.masked) keys.add(`e${i}`);
  });
  return keys;
}

/** Demandes d'autorisation acceptées d'office (mode d'autorisation du fil). */
export function autoAnswers(entries: AssistantEntry[]): Set<string> {
  const ids = new Set<string>();
  for (const entry of entries) if (entry.kind === 'answer' && entry.auto) ids.add(entry.requestId);
  return ids;
}

/** Réponse donnée à une autorisation : accordée, refusée ou retirée par l'agent. */
export function answerTone(
  answer: string,
  options: PermissionOption[],
): 'allow' | 'reject' | 'cancelled' {
  if (answer === 'cancelled') return 'cancelled';
  const kind = options.find((o) => o.id === answer)?.kind;
  return kind?.startsWith('allow') ? 'allow' : 'reject';
}

/** Coût en dollars (Claude Code), dans la langue de l'interface. */
export const formatCost = (cost: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: cost < 1 ? 3 : 2,
  }).format(cost);

/** Sortie d'un outil, coupée pour l'affichage (le reste est dans l'historique). */
export function clipOutput(text: string, max = 4000): string {
  return text.length > max ? `${text.slice(0, max)}\n…` : text;
}

/** Skill proposée par le sélecteur : portée (dépôt, claude, copilot, agents) et description. */
export interface SkillChoice {
  scope: string;
  /** Dossier d'origine d'une skill du dépôt (`.claude`, `.github`…), pour distinguer les homonymes. */
  origin?: string;
  skill: { name: string; path: string };
  description: string | null;
}

/**
 * Mot commençant par `/` sous le curseur (début du texte ou après une espace) : sa position
 * et ce qui suit le `/`. `null` hors d'un tel mot.
 */
export function slashQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)\/([\w.-]*)$/.exec(before);
  if (!match) return null;
  return { start: before.length - match[2].length - 1, query: match[2] };
}

/** Texte sans le mot `/…` choisi (et l'espace qui le suivait), et position du curseur. */
export function withoutSlash(text: string, start: number, caret: number) {
  const end = text[caret] === ' ' ? caret + 1 : caret;
  return { text: text.slice(0, start) + text.slice(end), caret: start };
}

/** Skills qui correspondent à la saisie : début du nom d'abord, puis nom ou description. */
export function matchSkills(choices: SkillChoice[], query: string, max = 8): SkillChoice[] {
  const q = query.toLowerCase();
  const starts = choices.filter((c) => c.skill.name.toLowerCase().startsWith(q));
  const contains = choices.filter(
    (c) =>
      !starts.includes(c) &&
      (c.skill.name.toLowerCase().includes(q) || !!c.description?.toLowerCase().includes(q)),
  );
  return [...starts, ...contains].slice(0, max);
}
