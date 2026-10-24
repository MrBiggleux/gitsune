import { describe, expect, it } from 'vitest';
import { promptLanguage, splitCommitMessage } from './assist';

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
});
