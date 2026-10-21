import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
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

/** Hébergeurs : hôte par défaut. Noms et aides : `common.providers.*`, `common.tokenHelp.*`. */
export const PROVIDERS: Record<ProviderKind, { host: string }> = {
  github: { host: 'github.com' },
  azure: { host: 'dev.azure.com' },
  gitlab: { host: 'gitlab.com' },
  bitbucket: { host: 'bitbucket.org' },
  generic: { host: '' },
};

export const providerName = (provider: ProviderKind) => t(`common.providers.${provider}`);
export const tokenHelp = (provider: ProviderKind) => t(`common.tokenHelp.${provider}`);
