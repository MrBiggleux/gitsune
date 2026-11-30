import { describe, expect, it } from 'vitest';
import {
  hasMessage,
  inFirstParentChain,
  initialRows,
  isUnchanged,
  messageFor,
  moveRow,
  orphans,
  stepsOf,
  type TodoRow,
} from './interactiveRebase';
import type { TodoAction, TodoCommit } from './types';

const commit = (id: string, message = `${id.toUpperCase()}\n`): TodoCommit => ({
  commit: {
    id,
    parents: [],
    author: { name: 'A', email: 'a@x', time: 0 },
    committer: { name: 'A', email: 'a@x', time: 0 },
    summary: message.split('\n')[0],
    issues: [],
  },
  message,
  pushed: false,
});

// Du plus ancien au plus récent, comme le moteur les renvoie.
const COMMITS = [commit('a'), commit('b'), commit('c'), commit('d')];
const withActions = (actions: Record<string, TodoAction>): TodoRow[] =>
  initialRows(COMMITS).map((r) => ({ ...r, action: actions[r.commit.commit.id] ?? 'pick' }));
const ids = (rows: TodoRow[]) => rows.map((r) => r.commit.commit.id);

describe('rebase interactif', () => {
  it('lignes du plus récent au plus ancien, étapes du plus ancien au plus récent', () => {
    const rows = initialRows(COMMITS);
    expect(ids(rows)).toEqual(['d', 'c', 'b', 'a']);
    expect(stepsOf(rows).map((s) => [s.id, s.action, s.message])).toEqual([
      ['a', 'pick', null],
      ['b', 'pick', null],
      ['c', 'pick', null],
      ['d', 'pick', null],
    ]);
    expect(isUnchanged(rows, COMMITS)).toBe(true);
    expect(isUnchanged(moveRow(rows, 0, 1), COMMITS)).toBe(false);
  });

  it('squash et fixup : message du groupe, commits supprimés ignorés', () => {
    // a gardé ; b supprimé ; c fondu (squash) ; d fondu (fixup).
    const rows = withActions({ b: 'drop', c: 'squash', d: 'fixup' });
    const a = rows.findIndex((r) => r.commit.commit.id === 'a');
    expect(hasMessage(rows, a)).toBe(true);
    expect(messageFor(rows, a)).toBe('A\n\nC');
    const steps = stepsOf(rows);
    expect(steps[0]).toEqual({ id: 'a', action: 'pick', message: 'A\n\nC' });
    expect(steps.slice(1).every((s) => s.message === null)).toBe(true);
    // Fixup seul : pas de message à saisir.
    const fixup = withActions({ b: 'fixup' });
    expect(hasMessage(fixup, fixup.length - 1)).toBe(false);
    // Message saisi : il l'emporte.
    rows[a] = { ...rows[a], message: 'Tout' };
    expect(stepsOf(rows)[0].message).toBe('Tout');
  });

  it('reword : message d’origine proposé ; squash sans commit gardé avant lui', () => {
    const rows = withActions({ b: 'reword' });
    const b = rows.findIndex((r) => r.commit.commit.id === 'b');
    expect(messageFor(rows, b)).toBe('B');
    expect(isUnchanged(rows, COMMITS)).toBe(true);
    rows[b] = { ...rows[b], message: 'B2' };
    expect(isUnchanged(rows, COMMITS)).toBe(false);
    expect(stepsOf(rows)[1]).toEqual({ id: 'b', action: 'reword', message: 'B2' });
    expect([...orphans(withActions({ a: 'squash' }))]).toEqual(['a']);
    expect([...orphans(withActions({ a: 'drop', b: 'fixup', c: 'squash' }))].sort()).toEqual([
      'b',
      'c',
    ]);
    expect(orphans(withActions({ b: 'squash' })).size).toBe(0);
  });

  it('commit dans l’historique de HEAD par les premiers parents', () => {
    const graph = [
      { id: 'd', parents: ['c'] },
      { id: 'c', parents: ['b', 'x'] },
      { id: 'b', parents: ['a'] },
      { id: 'x', parents: ['a'] },
      { id: 'a', parents: [] },
    ];
    expect(inFirstParentChain(graph, 'd', 'd')).toBe(true);
    // Un commit de fusion entre HEAD et la cible : pas de rebase interactif.
    expect(inFirstParentChain(graph, 'd', 'b')).toBe(false);
    expect(inFirstParentChain(graph, 'd', 'c')).toBe(false);
    expect(inFirstParentChain(graph, 'b', 'a')).toBe(true);
    expect(inFirstParentChain(graph, 'b', 'x')).toBe(false);
    expect(inFirstParentChain(graph, null, 'a')).toBe(false);
    expect(inFirstParentChain(graph, 'b', 'a', 1)).toBe(false);
  });

  it('déplacer une ligne, borné à la liste', () => {
    const rows = initialRows(COMMITS);
    expect(ids(moveRow(rows, 0, 2))).toEqual(['c', 'b', 'd', 'a']);
    expect(moveRow(rows, 0, -1)).toBe(rows);
    expect(ids(moveRow(rows, 3, -9))).toEqual(['a', 'd', 'c', 'b']);
  });
});
