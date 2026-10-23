import { describe, expect, it } from 'vitest';
import { emailLink } from './emailLink';

describe('emailLink', () => {
  it('adresse ordinaire : mailto', () => {
    expect(emailLink('ada@example.com')).toEqual({
      kind: 'mail',
      href: 'mailto:ada@example.com',
    });
    expect(emailLink(' x+tag@mail.example.org ')?.href).toBe('mailto:x%2Btag@mail.example.org');
    // Paramètres injectés dans l'adresse : encodés, sans effet.
    expect(emailLink('x?cc=y@evil.example.com')?.href).toBe('mailto:x%3Fcc%3Dy@evil.example.com');
  });

  it('adresse noreply de GitHub : profil', () => {
    expect(emailLink('25501848+MrBiggleux@users.noreply.github.com')).toEqual({
      kind: 'profile',
      href: 'https://github.com/MrBiggleux',
      login: 'MrBiggleux',
      host: 'github.com',
    });
    expect(emailLink('octocat@users.noreply.github.com')?.href).toBe('https://github.com/octocat');
    expect(emailLink('42+dev@users.noreply.ghe.example.com')?.href).toBe(
      'https://ghe.example.com/dev',
    );
  });

  it('pas une adresse : pas de lien', () => {
    expect(emailLink('')).toBeNull();
    expect(emailLink('root@localhost')).toBeNull();
    expect(emailLink('nom prénom@example.com')).toBeNull();
    expect(emailLink('<a@b.c>')).toBeNull();
  });
});
