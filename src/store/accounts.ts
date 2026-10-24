import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { Account, AccountCheck, AccountInput, HostedRepo, ProviderKind } from '../lib/types';

interface AccountsState {
  accounts: Account[];
  loaded: boolean;
  /**
   * Comptes choisis pour un dépôt (chemin → identifiants), au plus un par hôte : chacun sert
   * aux remotes de son hôte (origin sur GitHub, upstream sur GitLab…).
   */
  repoAccounts: Record<string, string[]>;
  load: () => Promise<void>;
  save: (input: AccountInput) => Promise<Account>;
  remove: (id: string) => Promise<void>;
  /** Choisit le compte d'un dépôt pour l'hôte `host` (`null` : choix automatique). */
  setRepoAccount: (path: string, host: string, accountId: string | null) => void;
  /** Compte par défaut de son hôte (ou retrait de ce rôle). */
  setDefault: (id: string, isDefault: boolean) => Promise<void>;
  /**
   * Relit le profil chez l'hébergeur (avatar, identifiant, adresse publique) et met le
   * compte à jour ; renvoie la vérification (en échec : rien n'est modifié).
   */
  refreshInfo: (id: string) => Promise<AccountCheck>;
  /** Avatars relus (par compte) : force le navigateur à recharger l'image. */
  avatarStamps: Record<string, number>;
}

export const useAccounts = create<AccountsState>()(
  persist(
    (set, get) => ({
      accounts: [],
      loaded: false,
      repoAccounts: {},
      async load() {
        const accounts = await backend.accounts();
        set({ accounts, loaded: true });
      },
      async save(input) {
        const account = await backend.saveAccount(input);
        await get().load();
        return account;
      },
      async remove(id) {
        await backend.deleteAccount(id);
        set((s) => ({
          repoAccounts: Object.fromEntries(
            Object.entries(s.repoAccounts)
              .map(([path, ids]) => [path, ids.filter((i) => i !== id)] as const)
              .filter(([, ids]) => ids.length > 0),
          ),
        }));
        await get().load();
      },
      setRepoAccount: (path, host, accountId) =>
        set((s) => {
          const { accounts } = s;
          // Retire le choix précédent pour cet hôte, puis ajoute le nouveau.
          const kept = (s.repoAccounts[path] ?? []).filter((id) => {
            const account = accounts.find((a) => a.id === id);
            return account && !sameHost(account.host, host);
          });
          const ids = accountId ? [...kept, accountId] : kept;
          const repoAccounts = { ...s.repoAccounts };
          if (ids.length) repoAccounts[path] = ids;
          else delete repoAccounts[path];
          return { repoAccounts };
        }),
      async setDefault(id, isDefault) {
        await backend.setDefaultAccount(id, isDefault);
        await get().load();
      },
      avatarStamps: {},
      async refreshInfo(id) {
        const before = get().accounts.find((a) => a.id === id);
        // La vérification relit le profil et enregistre déjà le nouvel avatar côté moteur.
        const check = await backend.checkAccount(id);
        if (!check.ok || !before) return check;
        const username = check.username?.trim() || before.username;
        const email = check.email?.trim() || before.email;
        // Libellé : suit l'identifiant s'il n'avait pas été personnalisé.
        const label = !before.label || before.label === before.username ? username : before.label;
        if (username !== before.username || email !== before.email || label !== before.label) {
          await backend.saveAccount({
            id: before.id,
            provider: before.provider,
            label,
            host: before.host,
            username,
            email,
            organization: before.organization,
            sshKeyPath: before.sshKeyPath,
          });
        }
        await get().load();
        set((s) => ({ avatarStamps: { ...s.avatarStamps, [id]: Date.now() } }));
        return check;
      },
    }),
    {
      name: 'gitsune.accounts',
      version: 2,
      partialize: ({ repoAccounts }) => ({ repoAccounts }),
      // Version 1 : un seul compte par dépôt.
      migrate: (saved, version) => {
        const state = (saved ?? {}) as { repoAccounts?: Record<string, string | string[]> };
        const entries = Object.entries(state.repoAccounts ?? {});
        return {
          repoAccounts: Object.fromEntries(
            entries.map(([path, ids]) => [
              path,
              version < 2 || !Array.isArray(ids) ? [ids].flat() : ids,
            ]),
          ),
        };
      },
    },
  ),
);

/** Comptes utilisables pour un dépôt hébergé (même hébergeur et même hôte). */
export const accountsFor = (accounts: Account[], hosted: HostedRepo | null) =>
  hosted
    ? accounts.filter((a) => a.provider === hosted.provider && sameHost(a.host, hosted.host))
    : [];

/** Comptes d'un hôte, quel que soit l'hébergeur déclaré (remotes non reconnus). */
export const accountsForHost = (accounts: Account[], host: string | null) =>
  host ? accounts.filter((a) => sameHost(a.host, host)) : [];

export const sameHost = (a: string, b: string) => {
  const norm = (h: string) =>
    h
      .toLowerCase()
      .replace(/^ssh\./, '')
      .replace(/^www\./, '');
  const x = norm(a);
  const y = norm(b);
  // Azure DevOps : dev.azure.com et <org>.visualstudio.com désignent le même service.
  const azure = (h: string) => h === 'dev.azure.com' || h.endsWith('.visualstudio.com');
  return x === y || (azure(x) && azure(y));
};

/** Hôte d'une URL de remote (https://, ssh://, scp `git@hôte:chemin`) ; `null` : local. */
export function urlHost(url: string): string | null {
  const text = url.trim();
  const scheme = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(text);
  if (scheme) return /^file:/i.test(text) ? null : scheme[1].toLowerCase();
  const scp = /^(?:[^@/]+@)?([^/:]+):(?!\/)/.exec(text);
  return scp && !/^[a-z]$/i.test(scp[1]) ? scp[1].toLowerCase() : null;
}

/** Hôte et propriétaire visés par un remote (reconnu ou non par Gitsune). */
export interface RemoteTarget {
  host: string | null;
  owner: string | null;
  azure: boolean;
}

/** Cible d'un remote : d'après l'hébergeur reconnu, sinon d'après l'URL elle-même. */
export function remoteTarget(url: string, hosted: HostedRepo | null): RemoteTarget {
  if (hosted) return { host: hosted.host, owner: hosted.owner, azure: hosted.provider === 'azure' };
  const host = urlHost(url);
  // Premier segment du chemin (propriétaire, ou organisation Azure DevOps).
  const path = url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+\/?|^[^@/]*@?[^/:]+:/i, '');
  const owner = host ? (path.split('/').find(Boolean) ?? null) : null;
  return {
    host,
    owner,
    azure: !!host && (host.endsWith('azure.com') || host.endsWith('visualstudio.com')),
  };
}

/** Pourquoi un compte est retenu (affiché dans la modification d'un remote). */
export type AccountReason = 'repo' | 'organization' | 'owner' | 'default' | 'first';

/**
 * Compte retenu pour un remote, dans le même ordre que le moteur (src-tauri/src/accounts.rs) :
 * choix du dépôt, organisation Azure DevOps, propriétaire du dépôt, compte par défaut de
 * l'hôte, premier compte de l'hôte.
 */
export function resolveAccount(
  accounts: Account[],
  target: RemoteTarget,
  chosen: string[] = [],
): { account: Account; reason: AccountReason } | null {
  const candidates = accountsForHost(accounts, target.host);
  const lower = (s: string | null | undefined) => s?.toLowerCase();
  const owner = lower(target.owner);
  const found = (reason: AccountReason, account: Account | undefined) =>
    account ? { account, reason } : null;
  return (
    found(
      'repo',
      candidates.find((a) => chosen.includes(a.id)),
    ) ??
    (target.azure
      ? found(
          'organization',
          candidates.find((a) => owner && lower(a.organization) === owner),
        )
      : null) ??
    found(
      'owner',
      candidates.find((a) => owner && lower(a.username) === owner),
    ) ??
    found(
      'default',
      candidates.find((a) => a.isDefault),
    ) ??
    found('first', candidates[0])
  );
}

/** Compte à utiliser pour un remote du dépôt `path` (identifiant transmis au moteur). */
export function accountFor(
  path: string,
  remote: { url: string; hosted: HostedRepo | null } | null,
): string | undefined {
  if (!remote) return undefined;
  const { accounts, repoAccounts } = useAccounts.getState();
  return resolveAccount(accounts, remoteTarget(remote.url, remote.hosted), repoAccounts[path])
    ?.account.id;
}

/** Hébergeurs : hôte par défaut. Noms et aides : `common.providers.*`, `common.tokenHelp.*`. */
export const PROVIDERS: Record<ProviderKind, { host: string }> = {
  github: { host: 'github.com' },
  azure: { host: 'dev.azure.com' },
  gitlab: { host: 'gitlab.com' },
  bitbucket: { host: 'bitbucket.org' },
  generic: { host: '' },
};

export const providerName = (provider: ProviderKind) => t(`common.providers.${provider}`);

/** Formulaire d'un compte existant (jeton et phrase de passe inchangés). */
export const accountInput = (a: Account): AccountInput => ({
  id: a.id,
  provider: a.provider,
  label: a.label,
  host: a.host,
  username: a.username,
  email: a.email,
  organization: a.organization,
  sshKeyPath: a.sshKeyPath,
});
export const tokenHelp = (provider: ProviderKind) => t(`common.tokenHelp.${provider}`);

/** Page où créer ou modifier un jeton, selon l'hébergeur (`null` : inconnue). */
export function tokenSettingsUrl(
  provider: ProviderKind,
  host: string | null,
  organization: string | null,
): string | null {
  switch (provider) {
    case 'github':
      return host && host !== 'github.com'
        ? `https://${host}/settings/tokens`
        : 'https://github.com/settings/tokens';
    case 'azure':
      return organization ? `https://dev.azure.com/${organization}/_usersSettings/tokens` : null;
    case 'gitlab':
      return `https://${host || 'gitlab.com'}/-/user_settings/personal_access_tokens`;
    case 'bitbucket':
      return 'https://bitbucket.org/account/settings/app-passwords/';
    default:
      return null;
  }
}
