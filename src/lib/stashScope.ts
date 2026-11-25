/**
 * Portée d'un stash automatique (« Remiser et réessayer » quand une opération écraserait des
 * modifications locales) : les fichiers non suivis n'y vont que si l'un des fichiers en
 * cause l'est. Un dossier non suivi pris pour rien (cache d'outil absent du .gitignore,
 * comme `.angular/cache`) rend le stash et le pop très lents : chaque fichier est haché,
 * effacé, puis réécrit. Fonction pure, testée dans `stashScope.test.ts`.
 */
import type { FileChange } from './types';

/**
 * Un des fichiers `files` est-il non suivi, d'après l'état `unstaged` ? Un dossier non suivi
 * montré d'un bloc couvre les fichiers qu'il contient. État inconnu : par prudence, oui.
 */
export function touchesUntracked(unstaged: FileChange[] | undefined, files: string[]) {
  if (!unstaged) return true;
  const untracked = unstaged.filter((f) => f.status === 'untracked');
  return files.some((file) =>
    untracked.some((u) =>
      u.directory ? file.startsWith(u.path.endsWith('/') ? u.path : `${u.path}/`) : u.path === file,
    ),
  );
}
