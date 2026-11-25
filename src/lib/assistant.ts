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
