import { describe, expect, it } from 'vitest';
import type { Account } from '../lib/types';
import {
  accountFor,
  remoteAccountsOf,
  remoteTarget,
  resolveAccount,
  urlHost,
  useAccounts,
} from './accounts';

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

describe('compte par remote', () => {
  it('chaque remote garde le sien, même sur un seul hôte', () => {
    const perso = account('perso', { username: 'moi' });
    const pro = account('pro', { username: 'moi-pro' });
    useAccounts.setState({
      accounts: [perso, pro],
      repoAccounts: { '/d': ['perso'] },
      remoteAccounts: { '/d': { upstream: 'pro' } },
    });
    const remote = (name: string, url: string) => ({ name, url, hosted: null });
    const remotes = [
      remote('origin', 'git@github.com:moi/depot.git'),
      remote('upstream', 'https://github.com/contoso/depot.git'),
      remote('local', '/srv/depot.git'),
    ];
    expect(remoteAccountsOf('/d', remotes)).toEqual({ origin: 'perso', upstream: 'pro' });
    // Choix d'un compte d'un autre hôte : ignoré, retour au choix de l'hôte.
    useAccounts.setState({ remoteAccounts: { '/d': { upstream: 'gitlab' } } });
    expect(accountFor('/d', remotes[1])).toBe('perso');
  });

  it('suit un remote renommé ou supprimé', () => {
    useAccounts.setState({ accounts: [account('pro')], remoteAccounts: {}, repoAccounts: {} });
    const store = useAccounts.getState();
    store.setRemoteAccount('/d', 'upstream', 'github.com', 'pro');
    store.moveRemoteAccount('/d', 'upstream', 'entreprise');
    expect(useAccounts.getState().remoteAccounts).toEqual({ '/d': { entreprise: 'pro' } });
    store.moveRemoteAccount('/d', 'entreprise', null);
    expect(useAccounts.getState().remoteAccounts).toEqual({ '/d': {} });
    // Le choix d'origin vaut aussi pour son hôte (pull requests, issues).
    store.setRemoteAccount('/d', 'origin', 'github.com', 'pro');
    expect(useAccounts.getState().repoAccounts).toEqual({ '/d': ['pro'] });
  });
});
