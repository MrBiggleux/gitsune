import { describe, expect, it } from 'vitest';
import { AI_CO_AUTHORS, coAuthorChoices, parseCoAuthor, withCoAuthor } from './coAuthors';

const claude = AI_CO_AUTHORS[0];

describe('withCoAuthor', () => {
  it('ajoute le trailer après une ligne vide', () => {
    expect(withCoAuthor('fix: titre', claude)).toBe(
      'fix: titre\n\nCo-authored-by: Claude <noreply@anthropic.com>',
    );
    expect(withCoAuthor('feat: titre\n\nCorps du message.\n', claude)).toBe(
      'feat: titre\n\nCorps du message.\n\nCo-authored-by: Claude <noreply@anthropic.com>',
    );
  });

  it('rejoint un bloc de trailers existant', () => {
    expect(withCoAuthor('feat: titre\n\nRefs: ABC-12\nSigned-off-by: Moi <m@x.fr>', claude)).toBe(
      'feat: titre\n\nRefs: ABC-12\nSigned-off-by: Moi <m@x.fr>\nCo-authored-by: Claude <noreply@anthropic.com>',
    );
  });

  it('ne double pas un co-auteur déjà présent', () => {
    const message = 'feat: titre\n\nco-authored-by: Claude <NoReply@Anthropic.com>';
    expect(withCoAuthor(message, claude)).toBe(message);
  });
});

describe('coAuthorChoices', () => {
  it('ajoute les co-auteurs des réglages, valides et sans doublon', () => {
    const choices = coAuthorChoices([
      'Codex <codex@exemple.fr>',
      'pas une adresse',
      'Autre Claude <noreply@anthropic.com>',
    ]);
    expect(choices.map((c) => c.label)).toEqual(['Claude', 'GitHub Copilot', 'Cursor', 'Codex']);
    expect(choices[3].id).toBe('custom:Codex <codex@exemple.fr>');
  });

  it('lit « Nom <adresse> »', () => {
    expect(parseCoAuthor(' Gemini  < gemini@exemple.fr > ')).toEqual({
      name: 'Gemini',
      email: 'gemini@exemple.fr',
    });
    expect(parseCoAuthor('Gemini gemini@exemple.fr')).toBeNull();
  });
});
