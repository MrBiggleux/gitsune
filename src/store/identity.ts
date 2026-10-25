import { create } from 'zustand';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { Identity, RepoIdentity } from '../lib/types';
import { attempt, notify } from './toasts';

interface IdentityState {
  /** Identité globale (`null` : pas encore lue). */
  global: Identity | null;
  /** Identité par dépôt (chemin → surcharge, globale, effective). */
  repos: Record<string, RepoIdentity>;
  loadGlobal: () => Promise<void>;
  load: (path: string) => Promise<void>;
  /** Écrit l'identité globale ; `true` si c'est fait. */
  saveGlobal: (identity: Identity) => Promise<boolean>;
  /** Identité propre au dépôt ; `null` : retour à l'identité globale. */
  saveRepo: (path: string, identity: Identity | null) => Promise<boolean>;
}

export const EMPTY_IDENTITY: Identity = { name: null, email: null };

/** Identité renseignée (nom et adresse). */
export const isComplete = (identity: Identity | null | undefined) =>
  !!identity?.name?.trim() && !!identity.email?.trim();

/** Surcharge locale présente (au moins une des deux clés). */
export const hasOverride = (identity: Identity | null | undefined) =>
  !!identity?.name || !!identity?.email;

/** Vérification volontairement souple : Git accepte presque tout. */
export const validEmail = (email: string | null) =>
  !email || /^[^\s@]+@[^\s@]+$/.test(email.trim());

/**
 * Identités Git, partagées par la zone de commit et les réglages. Après une écriture, les
 * dépôts déjà lus sont relus : l'identité globale change aussi leur identité effective.
 */
export const useIdentity = create<IdentityState>()((set, get) => {
  const reloadAll = async () => {
    await get().loadGlobal();
    await Promise.all(Object.keys(get().repos).map((path) => get().load(path)));
  };
  return {
    global: null,
    repos: {},
    async loadGlobal() {
      const global = await backend.globalIdentity().catch(() => EMPTY_IDENTITY);
      set({ global });
    },
    async load(path) {
      const identity = await backend.repoIdentity(path).catch(() => null);
      if (identity) set((s) => ({ repos: { ...s.repos, [path]: identity } }));
    },
    async saveGlobal(identity) {
      const ok = await attempt(t('identity.saveFailed'), () =>
        backend.setGlobalIdentity(identity).then(() => true),
      );
      if (!ok) return false;
      notify.success(t('identity.saved'));
      await reloadAll();
      return true;
    },
    async saveRepo(path, identity) {
      const ok = await attempt(t('identity.saveFailed'), () =>
        backend.setRepoIdentity(path, identity).then(() => true),
      );
      if (!ok) return false;
      notify.success(t(identity ? 'identity.saved' : 'identity.overrideRemoved'));
      await get().load(path);
      return true;
    },
  };
});
