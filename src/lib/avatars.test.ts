import { describe, expect, it } from 'vitest';
import { githubNoreplyAvatar, gravatarHash, gravatarUrl } from './avatars';

describe('avatars', () => {
  it('adresses noreply de GitHub', () => {
    expect(githubNoreplyAvatar('MrBiggleux@users.noreply.github.com')).toBe(
      'https://github.com/MrBiggleux.png?size=96',
    );
    expect(githubNoreplyAvatar('12345+octo@users.noreply.github.com', 64)).toBe(
      'https://avatars.githubusercontent.com/u/12345?s=64&v=4',
    );
    expect(githubNoreplyAvatar('noreply@anthropic.com')).toBeNull();
    // Committer des fusions faites sur GitHub : son logo, jamais l'avatar de l'auteur.
    expect(githubNoreplyAvatar('noreply@github.com', 64)).toBe(
      'https://avatars.githubusercontent.com/u/19864447?s=64&v=4',
    );
  });

  it('empreinte Gravatar (SHA-256, adresse normalisée)', async () => {
    const hash = await gravatarHash('  MyEmailAddress@example.com ');
    expect(hash).toBe('84059b07d4be67b806386c0aad8070a23f18836bbaae342275dc0a83414c32ee');
    expect(gravatarUrl(hash)).toBe(`https://gravatar.com/avatar/${hash}?s=96&d=404`);
  });
});
