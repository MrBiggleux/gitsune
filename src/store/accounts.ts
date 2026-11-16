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
  /**
   * Compte choisi pour un remote précis (chemin → nom du remote → compte) : prime sur le
   * choix de l'hôte, pour que deux remotes d'un même hôte aient chacun le leur.
   */
  remoteAccounts: Record<string, Record<string, string>>;
  /**
   * Compte choisi pour un sous-module (chemin du dépôt → nom du sous-module → compte) : un
   * sous-module hébergé ailleurs, ou chez une autre organisation que le dépôt, a le sien.
   */
  submoduleAccounts: Record<string, Record<string, string>>;
  load: () => Promise<void>;
  /** Comptes chargés (une seule lecture, même demandée plusieurs fois à la fois). */
  ready: () => Promise<void>;
  save: (input: AccountInput) => Promise<Account>;
  remove: (id: string) => Promise<void>;
  /** Choisit le compte d'un dépôt pour l'hôte `host` (`null` : choix automatique). */
  setRepoAccount: (path: string, host: string, accountId: string | null) => void;
  /**
   * Choisit le compte d'un remote (`null` : choix automatique). Celui d'`origin` vaut aussi
   * pour son hôte (pull requests, issues).
   */
  setRemoteAccount: (path: string, remote: string, host: string, accountId: string | null) => void;
  /** Remote renommé (`to`) ou supprimé (`to` nul) : son choix suit, ou disparaît. */
  moveRemoteAccount: (path: string, from: string, to: string | null) => void;
  /** Choisit le compte d'un sous-module (`null` : choix automatique). */
  setSubmoduleAccount: (path: string, name: string, accountId: string | null) => void;
  /** Filtre des noms de dépôts d'un compte (clone, pull requests de l'organisation). */
  setRepoFilter: (id: string, filter: string) => Promise<void>;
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

/** Lecture des comptes en cours (`ready`). */
let loading: Promise<void> | null = null;

export const useAccounts = create<AccountsState>()(
  persist(
    (set, get) => ({
      accounts: [],
      loaded: false,
      repoAccounts: {},
      remoteAccounts: {},
      submoduleAccounts: {},
      async load() {
        const accounts = await backend.accounts();
        set({ accounts, loaded: true });
      },
      ready() {
        if (get().loaded) return Promise.resolve();
        // Échec de lecture : on continue sans compte (le moteur choisira, comme avant).
        loading ??= get()
          .load()
          .catch(() => undefined)
          .finally(() => {
            loading = null;
          });
        return loading;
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
      setRemoteAccount(path, remote, host, accountId) {
        set((s) => {
          const own = { ...s.remoteAccounts[path] };
          if (accountId) own[remote] = accountId;
          else delete own[remote];
          const remoteAccounts = { ...s.remoteAccounts, [path]: own };
          if (!Object.keys(own).length) delete remoteAccounts[path];
          return { remoteAccounts };
        });
        if (remote === 'origin') get().setRepoAccount(path, host, accountId);
      },
      moveRemoteAccount: (path, from, to) =>
        set((s) => {
          const own = { ...s.remoteAccounts[path] };
          const id = own[from];
          if (!id) return s;
          delete own[from];
          if (to) own[to] = id;
          return { remoteAccounts: { ...s.remoteAccounts, [path]: own } };
        }),
      setSubmoduleAccount: (path, name, accountId) =>
        set((s) => {
          const own = { ...s.submoduleAccounts[path] };
          if (accountId) own[name] = accountId;
          else delete own[name];
          const submoduleAccounts = { ...s.submoduleAccounts, [path]: own };
          if (!Object.keys(own).length) delete submoduleAccounts[path];
          return { submoduleAccounts };
        }),
      async setRepoFilter(id, filter) {
        const updated = await backend.setAccountRepoFilter(id, filter);
        set((s) => ({ accounts: s.accounts.map((a) => (a.id === id ? updated : a)) }));
      },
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
      partialize: ({ repoAccounts, remoteAccounts, submoduleAccounts }) => ({
        repoAccounts,
        remoteAccounts,
        submoduleAccounts,
      }),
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
  remote: { name?: string; url: string; hosted: HostedRepo | null } | null,
): string | undefined {
  if (!remote) return undefined;
  const { accounts, repoAccounts, remoteAccounts } = useAccounts.getState();
  const target = remoteTarget(remote.url, remote.hosted);
  // Choix propre au remote, s'il désigne bien un compte de son hôte.
  const own = remote.name ? remoteAccounts[path]?.[remote.name] : undefined;
  if (own && accountsForHost(accounts, target.host).some((a) => a.id === own)) return own;
  return resolveAccount(accounts, target, repoAccounts[path])?.account.id;
}

/**
 * Compte d'un sous-module du dépôt `path` : celui choisi pour lui, sinon celui du remote du
 * dépôt qui partage son hôte et son propriétaire (un sous-module de l'organisation suit le
 * remote de l'organisation, pas `origin` d'un compte personnel), sinon le choix de l'hôte
 * pour le dépôt ou le compte retenu automatiquement.
 */
export function submoduleAccountOf(
  path: string,
  sub: { name: string; url: string | null },
  remotes: { name: string; url: string; hosted: HostedRepo | null }[],
): string | undefined {
  if (!sub.url) return undefined;
  const { accounts, repoAccounts, submoduleAccounts } = useAccounts.getState();
  const target = remoteTarget(sub.url, null);
  if (!target.host) return undefined;
  const own = submoduleAccounts[path]?.[sub.name];
  if (own && accountsForHost(accounts, target.host).some((a) => a.id === own)) return own;
  const lower = (s: string | null) => s?.toLowerCase() ?? null;
  const twin = remotes.find((r) => {
    const t = remoteTarget(r.url, r.hosted);
    return (
      !!t.host &&
      !!target.host &&
      sameHost(t.host, target.host) &&
      !!t.owner &&
      lower(t.owner) === lower(target.owner)
    );
  });
  if (twin) return accountFor(path, twin);
  return resolveAccount(accounts, target, repoAccounts[path])?.account.id;
}

/** Compte de chaque sous-module (nom → compte), transmis au moteur avec un update. */
export function submoduleAccountsOf(
  path: string,
  subs: { name: string; url: string | null }[],
  remotes: { name: string; url: string; hosted: HostedRepo | null }[],
): Record<string, string> {
  return Object.fromEntries(
    subs.flatMap((sub) => {
      const id = submoduleAccountOf(path, sub, remotes);
      return id ? [[sub.name, id]] : [];
    }),
  );
}

/**
 * Compte de chaque remote (nom → compte), transmis au moteur avec une opération réseau :
 * un fetch de tous les remotes identifie chacun avec le sien.
 */
export function remoteAccountsOf(
  path: string,
  remotes: { name: string; url: string; hosted: HostedRepo | null }[],
): Record<string, string> {
  return Object.fromEntries(
    remotes.flatMap((remote) => {
      const id = accountFor(path, remote);
      return id ? [[remote.name, id]] : [];
    }),
  );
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
  auth: a.auth ?? 'token',
  repoFilter: a.repoFilter ?? null,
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
