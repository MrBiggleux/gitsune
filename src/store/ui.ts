import { create } from 'zustand';
import type { FlowKind } from '../lib/types';

/** Fenêtres de dialogue (une seule à la fois). */
export type Dialog =
  | { kind: 'clone'; url?: string }
  | { kind: 'init' }
  | { kind: 'accounts'; accountId?: string; tab?: 'accounts' | 'ssh' }
  | { kind: 'settings' }
  | { kind: 'branch'; path: string; from: string; fromLabel: string }
  | { kind: 'rename-branch'; path: string; branch: string }
  | { kind: 'tag'; path: string; target: string }
  | { kind: 'stash'; path: string }
  | { kind: 'flow'; path: string; start?: FlowKind }
  | { kind: 'lfs'; path: string }
  | { kind: 'remote'; path: string }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirm: string;
      danger?: boolean;
      /** Case à cocher facultative (« Forcer », « Supprimer aussi sur le remote »…). */
      option?: string;
      onConfirm: (option: boolean) => void | Promise<void>;
    };

interface UiState {
  dialog: Dialog | null;
  palette: boolean;
  /** Ouverture rapide (bouton « + » des onglets) : position du coin haut gauche. */
  quickOpen: { x: number; y: number } | null;
  setQuickOpen: (at: { x: number; y: number } | null) => void;
  open: (dialog: Dialog) => void;
  close: () => void;
  setPalette: (open: boolean) => void;
}

export const useUi = create<UiState>()((set) => ({
  dialog: null,
  palette: false,
  quickOpen: null,
  setQuickOpen: (quickOpen) => set({ quickOpen }),
  open: (dialog) => set({ dialog, palette: false }),
  close: () => set({ dialog: null }),
  setPalette: (palette) => set({ palette }),
}));

/** Demande une confirmation ; `onConfirm` reçoit l'état de la case à cocher. */
export const confirm = (dialog: Omit<Extract<Dialog, { kind: 'confirm' }>, 'kind'>) =>
  useUi.getState().open({ kind: 'confirm', ...dialog });
