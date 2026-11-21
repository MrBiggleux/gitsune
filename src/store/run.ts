import { create } from 'zustand';
import { backend } from '../lib/backend';
import type { CustomCommand, PackageScripts, TerminalProfile } from '../lib/types';

/**
 * Terminaux installés, commandes personnalisées et scripts de package.json : copies de ce
 * que le moteur a détecté, approuvé ou lu (src-tauri/src/terminal.rs, programs.rs,
 * scripts.rs). Lus à la demande, gardés pour les menus et la palette.
 */
interface RunState {
  /** Terminaux et shells installés (`null` : pas encore lus). */
  profiles: TerminalProfile[] | null;
  /** Commandes personnalisées approuvées (`null` : pas encore lues). */
  commands: CustomCommand[] | null;
  /** Scripts de package.json par dépôt (`null` : pas de package.json). */
  packages: Record<string, PackageScripts | null>;
  loadProfiles: () => Promise<TerminalProfile[]>;
  loadCommands: () => Promise<CustomCommand[]>;
  /** Relit le package.json du dépôt (léger : un fichier). */
  loadPackage: (path: string) => Promise<PackageScripts | null>;
  /** Ajoute ou modifie une commande (confirmation native du moteur ; `false` : refusée). */
  saveCommand: (command: CustomCommand) => Promise<boolean>;
  deleteCommand: (id: string) => Promise<void>;
}

/** Détection en cours, partagée : vswhere ne tourne qu'une fois. */
let profilesLoading: Promise<TerminalProfile[]> | null = null;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const useRun = create<RunState>()((set, get) => ({
  profiles: null,
  commands: null,
  packages: {},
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
  loadPackage: async (path) => {
    const package_ = await backend.packageScripts(path).catch(() => null);
    if (!(path in get().packages) || !same(package_, get().packages[path]))
      set({ packages: { ...get().packages, [path]: package_ } });
    return package_;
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
