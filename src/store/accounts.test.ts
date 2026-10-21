import { describe, expect, it } from 'vitest';
import type { Account } from '../lib/types';
import { remoteTarget, resolveAccount, urlHost } from './accounts';

const account = (id: string, patch: Partial<Account> = {}): Account => ({
  id,
  provider: 'github',
  label: id,
  host: 'github.com',
  username: id,
  email: null,
  organization: null,
  sshKeyPath: null,
  avatarUrl: null,
  hasToken: true,
  hasSshPassphrase: false,
  isDefault: false,
  ...patch,
});

describe('urlHost', () => {
  it('lit l’hôte des URL HTTPS, SSH et scp', () => {
    expect(urlHost('https://github.com/a/b.git')).toBe('github.com');
    expect(urlHost('ssh://git@ssh.dev.azure.com:22/v3/org/p/r')).toBe('ssh.dev.azure.com');
    expect(urlHost('git@GitLab.com:a/b.git')).toBe('gitlab.com');
    expect(urlHost('/srv/git/depot.git')).toBeNull();
    expect(urlHost('C:/depots/x')).toBeNull();
    expect(urlHost('file:///srv/x.git')).toBeNull();
  });

  it('trouve le propriétaire d’une URL non reconnue', () => {
    expect(remoteTarget('git@github.com:moi/x.git', null).owner).toBe('moi');
    expect(remoteTarget('https://git.example.com/equipe/x', null)).toEqual({
      host: 'git.example.com',
      owner: 'equipe',
      azure: false,
    });
  });
});

describe('resolveAccount', () => {
  const perso = account('perso', { username: 'MrBiggleux' });
  const travail = account('travail', { username: 'pro' });
  const gitlab = account('gitlab', { provider: 'gitlab', host: 'gitlab.com' });
  const accounts = [perso, travail, gitlab];
  const target = (url: string) => remoteTarget(url, null);

  it('suit l’ordre du moteur : choix, propriétaire, défaut, premier', () => {
    const contoso = target('https://github.com/contoso/x');
    expect(resolveAccount(accounts, contoso)).toEqual({ account: perso, reason: 'first' });
    const withDefault = [perso, { ...travail, isDefault: true }, gitlab];
    expect(resolveAccount(withDefault, contoso)?.reason).toBe('default');
    expect(resolveAccount(withDefault, target('git@github.com:mrbiggleux/x'))?.account.id).toBe(
      'perso',
    );
    expect(resolveAccount(withDefault, contoso, ['perso'])).toEqual({
      account: perso,
      reason: 'repo',
    });
  });

  it('ignore un compte choisi d’un autre hôte', () => {
    expect(
      resolveAccount(accounts, target('https://github.com/contoso/x'), ['gitlab'])?.reason,
    ).toBe('first');
    expect(resolveAccount(accounts, target('/srv/x.git'), ['perso'])).toBeNull();
  });
});
