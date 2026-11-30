import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { CustomCommand, RepoScripts, TerminalProfile } from '../lib/types';
import { scriptScanFor } from './settings';

/**
 * Terminaux installés, commandes personnalisées et scripts des dépôts (package.json,
 * fichiers de script) : copies de ce que le moteur a détecté, approuvé ou lu
 * (src-tauri/src/terminal.rs, programs.rs, scripts.rs). Lus à la demande, gardés pour les
 * menus et la palette.
 */
interface RunState {
  /** Terminaux et shells installés (`null` : pas encore lus). */
  profiles: TerminalProfile[] | null;
  /** Commandes personnalisées approuvées (`null` : pas encore lues). */
  commands: CustomCommand[] | null;
  /** Scripts par dépôt (absent : pas encore lus). */
  scripts: Record<string, RepoScripts>;
  loadProfiles: () => Promise<TerminalProfile[]>;
  loadCommands: () => Promise<CustomCommand[]>;
  /**
   * Relit les scripts du dépôt, là où ses paramètres disent de chercher (racine : quelques
   * fichiers ; sous-dossiers : parcours borné par le moteur).
   */
  loadScripts: (path: string) => Promise<RepoScripts>;
  /** Ajoute ou modifie une commande (confirmation native du moteur ; `false` : refusée). */
  saveCommand: (command: CustomCommand) => Promise<boolean>;
  deleteCommand: (id: string) => Promise<void>;
}

/** Détection en cours, partagée : vswhere ne tourne qu'une fois. */
let profilesLoading: Promise<TerminalProfile[]> | null = null;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Aucun script (dépôt illisible). */
const NO_SCRIPTS: RepoScripts = { packages: [], files: [], truncated: false };

export const useRun = create<RunState>()((set, get) => ({
  profiles: null,
  commands: null,
  scripts: {},
  loadProfiles: () => {
    const known = get().profiles;
    if (known) return Promise.resolve(known);
    profilesLoading ??= backend
      .terminalProfiles()
      .then((profiles) => {
        set({ profiles });
        return profiles;
      })
      .catch((error: unknown) => {
        profilesLoading = null;
        throw error;
      });
    return profilesLoading;
  },
  loadCommands: async () => {
    const { commands } = await backend.programs();
    // Ne réécrit pas le store sans changement (pas de rendu pour rien).
    if (!same(commands, get().commands)) set({ commands });
    return commands;
  },
  loadScripts: async (path) => {
    const found = await backend.repoScripts(path, scriptScanFor(path)).catch(() => NO_SCRIPTS);
    const known = get().scripts[path];
    // Astuce React : garder la même référence quand rien n'a changé évite de re-rendre les
    // composants abonnés à `s.scripts[path]` (zustand compare avec Object.is).
    if (known && same(found, known)) return known;
    set({ scripts: { ...get().scripts, [path]: found } });
    return found;
  },
  saveCommand: async (command) => {
    const ok = await backend.setCustomCommand(command);
    if (ok) await get().loadCommands();
    return ok;
  },
  deleteCommand: async (id) => {
    await backend.deleteCustomCommand(id);
    await get().loadCommands();
  },
}));

/** Commandes proposées dans le dépôt `path` : les siennes et celles de tous les dépôts. */
export const commandsFor = (commands: CustomCommand[] | null, path: string) =>
  (commands ?? []).filter((c) => !c.repo || c.repo === path);

/** Commandes du menu Commandes et de la palette du dépôt `path` : sans les masquées. */
export const visibleCommandsFor = (commands: CustomCommand[] | null, path: string) =>
  commandsFor(commands, path).filter((c) => !c.hidden);
