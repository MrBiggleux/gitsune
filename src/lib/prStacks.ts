/**
 * Pull requests empilées (« stacks ») : une PR B est posée sur A quand elle vise la branche
 * de A (`B.targetBranch === A.sourceBranch`). Les piles se fusionnent de la base vers le
 * sommet ; on les regroupe pour les afficher ensemble.
 */
import type { CheckState, PullRequest } from './types';

export interface StackEntry {
  pr: PullRequest;
  /** PR sur laquelle celle-ci est posée (`null` : la base de la pile). */
  parent: PullRequest | null;
  /** Profondeur dans la pile (0 : base) ; deux PR posées sur la même base ont la même. */
  depth: number;
  /**
   * Décalage d'affichage : une chaîne reste alignée (0) ; seule une PR sœur, posée sur une
   * base qui en porte déjà une autre, ouvre un nouveau cran.
   */
  indent: number;
  /** Rang dans l'ordre de fusion, à partir de 1. */
  position: number;
}

export type PrGroup =
  | { kind: 'single'; pr: PullRequest }
  | {
      kind: 'stack';
      /** Identifiant stable : celui de la PR de base. */
      id: string;
      /** Branche visée par la base de la pile (develop, main…). */
      target: string;
      /** De la base vers le sommet (parcours en profondeur pour les arbres). */
      entries: StackEntry[];
    };

/**
 * Regroupe les PR en piles, en gardant l'ordre d'entrée : un groupe apparaît à la place de
 * son premier membre dans la liste ; dans une pile, les branches sœurs gardent aussi
 * l'ordre d'entrée. Un cycle (improbable) est rompu sur sa première PR.
 */
export function groupStacks(prs: PullRequest[]): PrGroup[] {
  const bySource = new Map<string, PullRequest>();
  for (const pr of prs) if (!bySource.has(pr.sourceBranch)) bySource.set(pr.sourceBranch, pr);

  const parentOf = (pr: PullRequest) => {
    const parent = bySource.get(pr.targetBranch);
    return parent && parent.id !== pr.id ? parent : null;
  };
  const children = new Map<string, PullRequest[]>();
  for (const pr of prs) {
    const parent = parentOf(pr);
    if (!parent) continue;
    const list = children.get(parent.id) ?? [];
    list.push(pr);
    children.set(parent.id, list);
  }

  const visited = new Set<string>();
  const memberOf = new Map<string, PrGroup>();
  const groups: PrGroup[] = [];

  const collect = (root: PullRequest) => {
    const entries: StackEntry[] = [];
    const walk = (pr: PullRequest, parent: PullRequest | null, depth: number, indent: number) => {
      if (visited.has(pr.id)) return;
      visited.add(pr.id);
      entries.push({ pr, parent, depth, indent, position: entries.length + 1 });
      (children.get(pr.id) ?? []).forEach((child, i) =>
        walk(child, pr, depth + 1, i === 0 ? indent : indent + 1),
      );
    };
    walk(root, null, 0, 0);
    const group: PrGroup =
      entries.length === 1
        ? { kind: 'single', pr: root }
        : { kind: 'stack', id: root.id, target: root.targetBranch, entries };
    for (const e of entries) memberOf.set(e.pr.id, group);
  };

  // Les bases d'abord, puis ce qui reste (les PR prises dans un cycle).
  for (const pr of prs) if (!parentOf(pr)) collect(pr);
  for (const pr of prs) if (!visited.has(pr.id)) collect(pr);

  // Ordre d'entrée : chaque groupe à la place de son premier membre.
  const seen = new Set<PrGroup>();
  for (const pr of prs) {
    const group = memberOf.get(pr.id);
    if (group && !seen.has(group)) {
      seen.add(group);
      groups.push(group);
    }
  }
  return groups;
}

export interface StackSummary {
  total: number;
  approved: number;
  /** État global des vérifications : échec si une PR échoue, en cours si une attend… */
  checks: CheckState;
  failing: number;
  pending: number;
}

export function stackSummary(entries: StackEntry[]): StackSummary {
  const prs = entries.map((e) => e.pr);
  const failing = prs.filter((p) => p.checks === 'failure').length;
  const pending = prs.filter((p) => p.checks === 'pending').length;
  const success = prs.filter((p) => p.checks === 'success').length;
  const checks: CheckState = failing
    ? 'failure'
    : pending
      ? 'pending'
      : success
        ? 'success'
        : prs.some((p) => p.checks === 'neutral')
          ? 'neutral'
          : 'none';
  return {
    total: prs.length,
    approved: prs.filter((p) => p.review === 'approved').length,
    checks,
    failing,
    pending,
  };
}
