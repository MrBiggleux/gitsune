import { describe, expect, it } from 'vitest';
import { cloneFromText, isCloneUrl, parseCloneLink } from './cloneLinks';

describe('liens de clonage', () => {
  it('reconnaît les liens des hébergeurs et de GitHub Desktop', () => {
    expect(
      parseCloneLink(
        'x-github-client://openRepo/https://github.com/MrBiggleux/gitsune?branch=develop&filepath=README.md',
      ),
    ).toEqual({ url: 'https://github.com/MrBiggleux/gitsune', branch: 'develop' });
    expect(parseCloneLink('github-windows://openRepo/https://github.com/a/b')).toEqual({
      url: 'https://github.com/a/b',
    });
    expect(
      parseCloneLink(
        'git-client://clone?repo=https%3A%2F%2Fdev.azure.com%2Forg%2Fprojet%2F_git%2Fdepot',
      ),
    ).toEqual({ url: 'https://dev.azure.com/org/projet/_git/depot' });
    expect(parseCloneLink('x-git://clone/https://gitlab.com/groupe/projet.git')).toEqual({
      url: 'https://gitlab.com/groupe/projet.git',
    });
    expect(parseCloneLink('x-git:https:/bitbucket.org/equipe/depot.git')).toEqual({
      url: 'https://bitbucket.org/equipe/depot.git',
    });
    expect(parseCloneLink('gitsune://clone?url=git@github.com:a/b.git&branch=main')).toEqual({
      url: 'git@github.com:a/b.git',
      branch: 'main',
    });
    expect(parseCloneLink('git://git.kernel.org/pub/scm/git/git.git')).toEqual({
      url: 'git://git.kernel.org/pub/scm/git/git.git',
    });
  });

  it('refuse les liens inconnus ou dangereux', () => {
    expect(parseCloneLink('https://github.com/a/b')).toBeNull();
    expect(parseCloneLink('x-github-client://openRepo/')).toBeNull();
    expect(parseCloneLink('git-client://clone?repo=file:///etc')).toBeNull();
    expect(parseCloneLink('x-git://clone/ext::sh -c touch% /tmp/x')).toBeNull();
    expect(isCloneUrl('ext::sh -c id')).toBe(false);
    expect(isCloneUrl('file:///tmp/depot')).toBe(false);
  });

  it('trouve un dépôt dans le presse-papier', () => {
    expect(cloneFromText('  https://github.com/MrBiggleux/gitsune  ')).toEqual({
      url: 'https://github.com/MrBiggleux/gitsune.git',
    });
    expect(cloneFromText('https://github.com/a/b/tree/feature/x')).toEqual({
      url: 'https://github.com/a/b.git',
      branch: 'feature/x',
    });
    expect(cloneFromText('https://gitlab.com/g/sous/projet/-/tree/main')).toEqual({
      url: 'https://gitlab.com/g/sous/projet.git',
      branch: 'main',
    });
    expect(
      cloneFromText('https://dev.azure.com/org/projet/_git/depot?path=/src&version=GBdevelop'),
    ).toEqual({ url: 'https://dev.azure.com/org/projet/_git/depot', branch: 'develop' });
    expect(cloneFromText('git@github.com:a/b.git')).toEqual({ url: 'git@github.com:a/b.git' });
    expect(cloneFromText('ssh://git@host:2222/a/b.git')).toEqual({
      url: 'ssh://git@host:2222/a/b.git',
    });
    expect(cloneFromText('https://example.com/depot.git')).toEqual({
      url: 'https://example.com/depot.git',
    });
    expect(
      cloneFromText('git clone -b release/1.0 https://git.exemple.fr/equipe/outil mon-dossier'),
    ).toEqual({
      url: 'https://git.exemple.fr/equipe/outil',
      branch: 'release/1.0',
    });
  });

  it('ignore le reste', () => {
    expect(cloneFromText('https://example.com/docs/page')).toBeNull();
    expect(cloneFromText('https://github.com/')).toBeNull();
    expect(cloneFromText('bonjour tout le monde')).toBeNull();
    expect(cloneFromText('ligne 1\nhttps://github.com/a/b')).toBeNull();
    expect(cloneFromText('')).toBeNull();
  });
});
