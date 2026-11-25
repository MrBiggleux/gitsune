import { describe, expect, it } from 'vitest';
import { answerTone, clipOutput, skillsByKey, stableItems } from './assistant';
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
