import { describe, expect, it } from 'vitest';
import { preferredProtocol, suggestRemoteName, urlProtocol } from './remotePick';

describe('urlProtocol', () => {
  it('reconnaît les URL SSH', () => {
    expect(urlProtocol('git@github.com:moi/depot.git')).toBe('ssh');
    expect(urlProtocol('ssh://git@ssh.dev.azure.com/v3/org/projet/depot')).toBe('ssh');
    expect(urlProtocol('  org@vs-ssh.visualstudio.com:v3/org/projet/depot')).toBe('ssh');
  });

  it('classe le reste en HTTPS', () => {
    expect(urlProtocol('https://github.com/moi/depot.git')).toBe('https');
    expect(urlProtocol('https://moi@dev.azure.com/org/projet/_git/depot')).toBe('https');
    expect(urlProtocol('C:\\depots\\local')).toBe('https');
    expect(urlProtocol('')).toBe('https');
  });
});

describe('preferredProtocol', () => {
  it('suit la majorité des remotes existants', () => {
    expect(preferredProtocol([])).toBe('https');
    expect(preferredProtocol(['git@github.com:a/b.git'])).toBe('ssh');
    expect(preferredProtocol(['git@github.com:a/b.git', 'https://github.com/c/d'])).toBe('https');
  });
});

describe('suggestRemoteName', () => {
  it('propose origin pour un dépôt sans remote', () => {
    expect(suggestRemoteName('octocat', [])).toBe('origin');
  });

  it('propose ensuite le propriétaire, rendu valide', () => {
    expect(suggestRemoteName('OctoCat', ['origin'])).toBe('octocat');
    expect(suggestRemoteName('Mon Org', ['origin'])).toBe('mon-org');
    expect(suggestRemoteName('-.a..b.-', ['origin'])).toBe('a.b');
  });

  it('se rabat sur upstream, puis sur rien', () => {
    expect(suggestRemoteName('moi', ['origin', 'moi'])).toBe('upstream');
    expect(suggestRemoteName('  ', ['origin'])).toBe('upstream');
    expect(suggestRemoteName('moi', ['origin', 'moi', 'upstream'])).toBe('');
  });
});
