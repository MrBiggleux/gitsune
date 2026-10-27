import { create } from 'zustand';
import { t } from '../i18n';
import { git } from '../lib/actions';
import { backend } from '../lib/backend';
import type { BrokenRef } from '../lib/types';
import { attempt, notify } from './toasts';

interface RepairState {
  /** Références cassées de chaque dépôt (dernière vérification). */
  broken: Record<string, BrokenRef[]>;
  /** Bandeau écarté pour la session. */
  dismissed: Record<string, true>;
  /** Vérifie un dépôt ; `manual` : résultat annoncé même sans problème. */
  check: (path: string, manual?: boolean) => Promise<void>;
  /** Retire les références cassées (sauf la branche courante), puis fetch. */
  repair: (path: string) => Promise<void>;
  dismiss: (path: string) => void;
}

/**
 * Références qui désignent un objet absent de la copie (fetch interrompu, clone partiel,
 * `alternates` introuvable) : repérées à l'ouverture du dépôt (lecture rapide, sans réseau)
 * et réparées à la demande.
 */
export const useRepair = create<RepairState>()((set, get) => ({
  broken: {},
  dismissed: {},

  async check(path, manual = false) {
    const list = await backend.brokenRefs(path).catch(() => null);
    if (!list) return;
    set((s) => ({ broken: { ...s.broken, [path]: list } }));
    if (manual && !list.length) notify.success(t('repo.repair.healthy'));
    if (manual && list.length)
      set((s) => {
        const dismissed = { ...s.dismissed };
        delete dismissed[path];
        return { dismissed };
      });
  },

  async repair(path) {
    const broken = get().broken[path] ?? [];
    const names = broken.filter((b) => !b.current).map((b) => b.name);
    const removed = await attempt(t('repo.repair.failed'), () =>
      backend.removeBrokenRefs(path, names),
    );
    if (!removed) return;
    if (removed.length) notify.success(t('repo.repair.removed', { count: removed.length }));
    // Les branches distantes retirées reviennent avec leurs commits au fetch.
    if (broken.some((b) => b.kind === 'remote')) await git.fetch(path);
    await get().check(path);
    if (get().broken[path]?.some((b) => b.current))
      notify.error(t('repo.repair.currentBroken'), t('repo.repair.currentBrokenHint'));
  },

  dismiss: (path) => set((s) => ({ dismissed: { ...s.dismissed, [path]: true } })),
}));
