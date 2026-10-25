import { describe, expect, it } from 'vitest';
import {
  conflictParts,
  parseAiResolutions,
  promptLanguage,
  splitCommitMessage,
  withoutFence,
  withoutThinking,
} from './assist';
import { parseConflicts } from './conflict';

describe('message de commit reçu', () => {
  it('résumé seul, puis résumé et description', () => {
    expect(splitCommitMessage('feat(ui): ajoute le bouton')).toEqual({
      summary: 'feat(ui): ajoute le bouton',
      body: '',
    });
    expect(splitCommitMessage('fix: corrige\n\n- un\n- deux\n')).toEqual({
      summary: 'fix: corrige',
      body: '- un\n- deux',
    });
  });

  it('en cours de flux : texte partiel', () => {
    expect(splitCommitMessage('feat: ajo')).toEqual({ summary: 'feat: ajo', body: '' });
    expect(splitCommitMessage('feat: ajoute\n')).toEqual({ summary: 'feat: ajoute', body: '' });
  });

  it('bloc de code et guillemets retirés', () => {
    expect(splitCommitMessage('```\nfix: a\n\nb\n```')).toEqual({ summary: 'fix: a', body: 'b' });
    expect(splitCommitMessage('"fix: a"')).toEqual({ summary: 'fix: a', body: '' });
  });

  it('langue de la consigne', () => {
    expect(promptLanguage('fr')).toBe('French');
    expect(promptLanguage('sr')).toBe('Serbian (Latin script)');
  });

  it('script reçu dans un bloc de code', () => {
    expect(withoutFence('```sh\n#!/bin/sh\nexit 0\n```\n')).toBe('#!/bin/sh\nexit 0');
    expect(withoutFence('\n#!/bin/sh\n')).toBe('#!/bin/sh\n');
  });

  it('conflits envoyés : côtés et contexte', () => {
    const parsed = parseConflicts(
      'a\nb\n<<<<<<< HEAD\nnous\n=======\neux\n>>>>>>> feature\nc\n<<<<<<< HEAD\n=======\nx\n>>>>>>> feature\n',
    );
    const parts = conflictParts(parsed);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatchObject({
      index: 0,
      before: 'a\nb',
      ours: 'nous',
      theirs: 'eux',
      after: 'c',
    });
    expect(parts[1]).toMatchObject({ index: 1, before: 'c', ours: '', theirs: 'x', base: null });
  });

  it('propositions reçues, complètes seulement', () => {
    const text =
      '<conflict n="1">\n<why>Les deux.</why>\n<result>\nnous\neux\n</result>\n</conflict>\n' +
      '<conflict n="2">\n<why>Rien à garder.</why>\n<result>\n</result>\n</conflict>\n' +
      '<conflict n="3">\n<why>En cours';
    const found = parseAiResolutions(text);
    expect(found.get(0)).toEqual({ why: 'Les deux.', lines: ['nous', 'eux'] });
    expect(found.get(1)).toEqual({ why: 'Rien à garder.', lines: [] });
    expect(found.has(2)).toBe(false);
    // Proposition qui garde des marqueurs : ignorée.
    expect(
      parseAiResolutions(
        '<conflict n="1"><why>?</why><result>\n<<<<<<< HEAD\na\n</result></conflict>',
      ).size,
    ).toBe(0);
  });
});

describe('réflexion des modèles locaux', () => {
  it('retire <think>…</think> en tête, et n’affiche rien tant qu’elle dure', () => {
    expect(withoutThinking('<think>\nhmm')).toBe('');
    expect(withoutThinking('<think>hmm</think>\n\nfix: typo')).toBe('fix: typo');
    expect(withoutThinking('fix: <think> littéral')).toBe('fix: <think> littéral');
  });
});
