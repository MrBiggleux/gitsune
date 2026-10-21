import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { backend } from '../lib/backend';
import type { Account, AccountInput, HostedRepo, ProviderKind } from '../lib/types';

interface AccountsState {
  accounts: Account[];
  loaded: boolean;
  /** Compte choisi pour un dépôt (chemin → identifiant), quand plusieurs conviennent. */
  repoAccounts: Record<string, string>;
  load: () => Promise<void>;
  save: (input: AccountInput) => Promise<Account>;
  remove: (id: string) => Promise<void>;
  setRepoAccount: (path: string, accountId: string | null) => void;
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
            Object.entries(s.repoAccounts).filter(([, accountId]) => accountId !== id),
          ),
        }));
        await get().load();
      },
      setRepoAccount: (path, accountId) =>
        set((s) => {
          const repoAccounts = { ...s.repoAccounts };
          if (accountId) repoAccounts[path] = accountId;
          else delete repoAccounts[path];
          return { repoAccounts };
        }),
    }),
    {
      name: 'gitsune.accounts',
      version: 1,
      partialize: ({ repoAccounts }) => ({ repoAccounts }),
    },
  ),
);

/** Comptes utilisables pour un dépôt hébergé (même hébergeur et même hôte). */
export const accountsFor = (accounts: Account[], hosted: HostedRepo | null) =>
  hosted
    ? accounts.filter((a) => a.provider === hosted.provider && sameHost(a.host, hosted.host))
    : [];

const sameHost = (a: string, b: string) => {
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

/** Compte à utiliser pour un dépôt : celui choisi, sinon le premier qui convient. */
export function accountFor(path: string, hosted: HostedRepo | null): string | undefined {
  const { accounts, repoAccounts } = useAccounts.getState();
  const chosen = repoAccounts[path];
  if (chosen && accounts.some((a) => a.id === chosen)) return chosen;
  return accountsFor(accounts, hosted)[0]?.id;
}

export const PROVIDERS: Record<ProviderKind, { name: string; host: string; tokenHelp: string }> = {
  github: {
    name: 'GitHub',
    host: 'github.com',
    tokenHelp:
      'Jeton d’accès personnel (fine-grained ou classique) avec les droits « repo » et « read:org ».',
  },
  azure: {
    name: 'Azure DevOps',
    host: 'dev.azure.com',
    tokenHelp: 'Personal Access Token avec les droits Code (Read & Write).',
  },
  gitlab: {
    name: 'GitLab',
    host: 'gitlab.com',
    tokenHelp: 'Jeton d’accès personnel avec les droits « api » et « write_repository ».',
  },
  bitbucket: {
    name: 'Bitbucket',
    host: 'bitbucket.org',
    tokenHelp: 'Mot de passe d’application (App password) avec les droits Repositories.',
  },
  generic: {
    name: 'Autre (Git)',
    host: '',
    tokenHelp: 'Mot de passe ou jeton du serveur Git (HTTPS).',
  },
};
