import { describe, expect, it } from 'vitest';
import {
  answerTone,
  autoAnswers,
  clipOutput,
  maskedKeys,
  matchSkills,
  skillsByKey,
  slashQuery,
  stableItems,
  withoutSlash,
} from './assistant';
import type { AssistantEntry } from './types';

const tool = (status: 'in_progress' | 'completed') => ({
  kind: 'event' as const,
  at: 2,
  event: {
    type: 'tool' as const,
    id: 't1',
    title: status === 'in_progress' ? 'Lire a.ts' : null,
    kind: status === 'in_progress' ? ('read' as const) : null,
    status,
    detail: null,
    diffs: null,
    output: null,
  },
});

describe('assistant', () => {
  it('reprend les éléments inchangés', () => {
    const entries: AssistantEntry[] = [
      { kind: 'user', text: 'Bonjour', at: 1, skills: ['revue'] },
      tool('in_progress'),
      { kind: 'event', at: 3, event: { type: 'message', text: 'Je ' } },
    ];
    const first = stableItems(entries, []);
    const next = stableItems(
      [...entries, { kind: 'event', at: 4, event: { type: 'message', text: 'lis.' } }],
      first,
    );
    expect(next[0]).toBe(first[0]);
    expect(next[1]).toBe(first[1]);
    expect(next[2]).not.toBe(first[2]);
    expect(next[2]).toMatchObject({ kind: 'message', text: 'Je lis.' });
    // Mise à jour d'un outil : nouvel objet, titre gardé.
    const done = stableItems([...entries, tool('completed')], next);
    expect(done[1]).not.toBe(first[1]);
    expect(done[1]).toMatchObject({ tool: { status: 'completed', title: 'Lire a.ts' } });
    expect(skillsByKey(entries).get('e0')).toEqual(['revue']);
    expect(maskedKeys(entries).size).toBe(0);
    expect(maskedKeys([{ kind: 'user', text: 'pwd=••••••', at: 1, masked: true }]).has('e0')).toBe(
      true,
    );
  });

  it('repère les réponses données d’office (mode d’autorisation)', () => {
    const entries: AssistantEntry[] = [
      { kind: 'answer', requestId: 'p1', optionId: 'allow', at: 1 },
      { kind: 'answer', requestId: 'p2', optionId: 'allow', auto: true, at: 2 },
    ];
    expect([...autoAnswers(entries)]).toEqual(['p2']);
  });

  it('lit la réponse à une autorisation', () => {
    const options = [
      { id: 'a', kind: 'allow_once' as const, name: 'Allow' },
      { id: 'r', kind: 'reject_once' as const, name: 'Reject' },
    ];
    expect(answerTone('a', options)).toBe('allow');
    expect(answerTone('r', options)).toBe('reject');
    expect(answerTone('cancelled', options)).toBe('cancelled');
  });

  it('coupe les sorties trop longues', () => {
    expect(clipOutput('abc', 10)).toBe('abc');
    expect(clipOutput('abcdef', 3)).toBe('abc\n…');
  });
});

describe('sélecteur « / » des skills', () => {
  it('trouve le mot sous le curseur', () => {
    expect(slashQuery('/setu', 5)).toEqual({ start: 0, query: 'setu' });
    expect(slashQuery('Fais /rev', 9)).toEqual({ start: 5, query: 'rev' });
    expect(slashQuery('a/b', 3)).toBeNull();
    expect(slashQuery('/setup x', 8)).toBeNull();
    expect(slashQuery('/', 1)).toEqual({ start: 0, query: '' });
  });

  it('retire le mot choisi', () => {
    expect(withoutSlash('/setu Paiements', 0, 5)).toEqual({ text: 'Paiements', caret: 0 });
    expect(withoutSlash('Fais /rev', 5, 9)).toEqual({ text: 'Fais ', caret: 5 });
  });

  it('classe les skills', () => {
    const choice = (name: string, description: string | null = null) => ({
      scope: 'repo',
      skill: { name, path: `/s/${name}/SKILL.md` },
      description,
    });
    const list = [
      choice('revue'),
      choice('setup-extension', 'Crée une extension'),
      choice('ext-docs'),
    ];
    expect(matchSkills(list, 'ext').map((c) => c.skill.name)).toEqual([
      'ext-docs',
      'setup-extension',
    ]);
    expect(matchSkills(list, 'crée').map((c) => c.skill.name)).toEqual(['setup-extension']);
    expect(matchSkills(list, '')).toHaveLength(3);
  });
});
