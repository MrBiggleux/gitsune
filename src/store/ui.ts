import { create } from 'zustand';
import type { CenterView } from './repos';
import type { FlowKind } from '../lib/types';

/** Sections des paramètres d'un dépôt. */
export type RepoSettingsSection =
  | 'appearance'
  | 'commands'
  | 'identity'
  | 'remotes'
  | 'signing'
  | 'branches'
  | 'fetch'
  | 'hooks'
  | 'gitignore'
  | 'gitattributes'
  | 'lfs'
  | 'flow'
  | 'messages'
  | 'graph'
  | 'ai';

/** Fenêtres de dialogue (une seule à la fois). */
export type Dialog =
  | {
      kind: 'clone';
      url?: string;
      branch?: string;
      /** Ouvert par un lien d'application (navigateur) ou le presse-papier. */
      origin?: 'link' | 'clipboard';
      /** Compte à utiliser pour l'URL donnée (sinon : d'après son hôte). */
      accountId?: string;
      /** Vue ouverte dans le dépôt une fois cloné (relecture d'une pull request…). */
      then?: CenterView;
    }
  | { kind: 'init' }
  /** Nouvelle version de Gitsune : notes et installation. */
  | { kind: 'update' }
  | { kind: 'accounts'; accountId?: string; tab?: 'accounts' | 'ssh' }
  /**
   * `section` : section ouverte d'emblée (« accounts » : compte `accountId`, onglet `tab` ;
   * « rules » : règles de l'espace de travail `workspace`, sinon les règles communes).
   */
  | {
      kind: 'settings';
      section?: string;
      accountId?: string;
      tab?: 'accounts' | 'ssh';
      workspace?: string;
      /** Sections Skills et Hooks : onglet ouvert (« Globaux » ou « Spécifiques »). */
      place?: 'global' | 'repo';
    }
  /** `name` : nom proposé (branche pour une issue). */
  | { kind: 'branch'; path: string; from: string; fromLabel: string; name?: string }
  | { kind: 'rename-branch'; path: string; branch: string }
  /** Choix de la branche distante suivie par une branche locale. */
  | { kind: 'tracking'; path: string; branch: string; upstream: string | null }
  | { kind: 'tag'; path: string; target: string }
  /** Terminer une branche Git Flow (feature, bugfix, release, hotfix). */
  | { kind: 'flow-finish'; path: string; branch: string }
  | { kind: 'stash'; path: string }
  /**
   * Rebase interactif des commits de `from` (compris) à HEAD ; `from` nul : ceux qui ne sont
   * pas encore poussés, sinon les derniers.
   */
  | { kind: 'interactive-rebase'; path: string; from: string | null }
  /** Nettoyage des branches locales (fusionnées, distante supprimée). */
  | { kind: 'prune-branches'; path: string }
  | { kind: 'remote'; path: string; /** Remote à modifier (sinon : ajout). */ name?: string }
  | { kind: 'submodule'; path: string }
  /** Nouveau worktree ; `branch` : branche proposée (locale, ou distante `origin/…`). */
  | { kind: 'worktree'; path: string; branch?: string }
  /** Étiquette de dépôt : création (ajoutée à `assignTo`) ou modification (`id`). */
  | { kind: 'label'; id?: string; assignTo?: string }
  | {
      kind: 'repo-settings';
      path: string;
      section?: RepoSettingsSection;
      /** Section Git Flow : type de branche à démarrer, ou les branches à terminer. */
      flow?: FlowKind | 'finish';
    }
  /** Règles à ajouter au .gitignore (motif personnalisé), avec aperçu. */
  | { kind: 'gitignore'; path: string; initial?: string }
  /** Nouvelle issue chez l'hébergeur du dépôt (GitHub). */
  | { kind: 'new-issue'; path: string }
  /** Revue du diff indexé par l'IA, avant le commit. */
  | { kind: 'ai-review'; path: string }
  /** Explication d'une branche par l'IA (comparée à `base`, la branche principale). */
  | { kind: 'ai-branch'; path: string; branch: string; base: string | null };

/** Demande de confirmation, affichée par-dessus le dialogue éventuellement ouvert. */
export interface Confirmation {
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
  /** Case à cocher facultative (« Forcer », « Supprimer aussi sur le remote »…). */
  option?: string;
  /** Seconde case facultative, décochée elle aussi. */
  secondOption?: string;
  onConfirm: (option: boolean, secondOption: boolean) => void | Promise<void>;
}

interface UiState {
  dialog: Dialog | null;
  /** Confirmation en cours : s'empile sur `dialog` sans le fermer (Paramètres, Comptes…). */
  confirmation: Confirmation | null;
  palette: boolean;
  /** Ouverture rapide (bouton « + » des onglets) : position du coin haut gauche. */
  quickOpen: { x: number; y: number } | null;
  setQuickOpen: (at: { x: number; y: number } | null) => void;
  open: (dialog: Dialog) => void;
  close: () => void;
  closeConfirmation: () => void;
  setPalette: (open: boolean) => void;
}

export const useUi = create<UiState>()((set) => ({
  dialog: null,
  confirmation: null,
  palette: false,
  quickOpen: null,
  setQuickOpen: (quickOpen) => set({ quickOpen }),
  open: (dialog) => set({ dialog, palette: false }),
  close: () => set({ dialog: null }),
  closeConfirmation: () => set({ confirmation: null }),
  setPalette: (palette) => set({ palette }),
}));

/** Demande une confirmation ; `onConfirm` reçoit l'état de la case à cocher. */
export const confirm = (confirmation: Confirmation) =>
  useUi.setState({ confirmation, palette: false });
