import { describe, expect, it } from 'vitest';
import { groupStacks, stackSummary } from './prStacks';
import type { PullRequest } from './types';

const pr = (number: number, source: string, target: string, extra: Partial<PullRequest> = {}) =>
  ({
    id: `pr${number}`,
    number,
    title: `PR ${number}`,
    author: 'a',
    authorAvatar: null,
    sourceBranch: source,
    targetBranch: target,
    url: '',
    draft: false,
    state: 'open',
    review: 'none',
    reviewers: [],
    checks: 'none',
    checkRuns: [],
    comments: 0,
    additions: null,
    deletions: null,
    createdAt: 0,
    updatedAt: 0,
    ...extra,
  }) as PullRequest;

const shape = (groups: ReturnType<typeof groupStacks>) =>
  groups.map((g) =>
    g.kind === 'single'
      ? g.pr.number
      : g.entries.map((e) => `${e.pr.number}@${e.depth}/${e.position}`).join(' '),
  );

describe('groupStacks', () => {
  it('PR isolées : un groupe chacune, ordre gardé', () => {
    const groups = groupStacks([pr(2, 'a', 'main'), pr(1, 'b', 'main')]);
    expect(shape(groups)).toEqual([2, 1]);
  });

  it('chaîne simple : de la base vers le sommet, quel que soit l’ordre d’entrée', () => {
    const groups = groupStacks([
      pr(3, 'stack-3', 'stack-2'),
      pr(9, 'other', 'develop'),
      pr(1, 'stack-1', 'develop'),
      pr(2, 'stack-2', 'stack-1'),
    ]);
    expect(shape(groups)).toEqual(['1@0/1 2@1/2 3@2/3', 9]);
    const stack = groups[0];
    expect(stack.kind === 'stack' && stack.target).toBe('develop');
    expect(stack.kind === 'stack' && stack.entries[2].parent?.number).toBe(2);
  });

  it('arbre : deux PR posées sur la même base', () => {
    const groups = groupStacks([
      pr(1, 'base', 'main'),
      pr(2, 'left', 'base'),
      pr(3, 'right', 'base'),
      pr(4, 'left-top', 'left'),
    ]);
    expect(shape(groups)).toEqual(['1@0/1 2@1/2 4@2/3 3@1/4']);
    // Affichage : la chaîne 1 → 2 → 4 reste alignée, la sœur 3 est décalée d'un cran.
    const stack = groups[0];
    expect(stack.kind === 'stack' && stack.entries.map((e) => e.indent)).toEqual([0, 0, 0, 1]);
  });

  it('cycle improbable : pas de boucle infinie, chaque PR une seule fois', () => {
    const groups = groupStacks([pr(1, 'a', 'b'), pr(2, 'b', 'a'), pr(3, 'c', 'main')]);
    const numbers = groups.flatMap((g) =>
      g.kind === 'single' ? [g.pr.number] : g.entries.map((e) => e.pr.number),
    );
    expect(numbers.sort()).toEqual([1, 2, 3]);
    expect(shape(groups)[0]).toBe('1@0/1 2@1/2');
  });

  it('résumé d’une pile', () => {
    const groups = groupStacks([
      pr(1, 's1', 'main', { review: 'approved', checks: 'success' }),
      pr(2, 's2', 's1', { review: 'approved', checks: 'pending' }),
      pr(3, 's3', 's2', { review: 'changes-requested', checks: 'success' }),
    ]);
    const stack = groups[0];
    if (stack.kind !== 'stack') throw new Error('pile attendue');
    expect(stackSummary(stack.entries)).toEqual({
      total: 3,
      approved: 2,
      checks: 'pending',
      failing: 0,
      pending: 1,
    });
  });
});
