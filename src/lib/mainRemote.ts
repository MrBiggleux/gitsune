/**
 * Remote principal d'un dépôt : celui des pull requests, des issues, des liens et de l'état
 * de l'hébergeur. Même règle que le moteur (`repo::main_hosted` / `main_remote`) :
 *
 * 1. le remote principal choisi par l'utilisateur (`primary`), s'il est hébergé ;
 * 2. `origin`, s'il est hébergé ;
 * 3. le premier remote hébergé ;
 * 4. à défaut (aucun hébergé) : `origin`, sinon le premier.
 *
 * Sans dépendance (ni store, ni moteur) : utilisable partout, y compris dans les stores.
 */
export function mainRemote<R extends { name: string; hosted: unknown; primary?: boolean }>(
  remotes: readonly R[],
): R | undefined {
  return (
    remotes.find((r) => r.primary && r.hosted) ??
    remotes.find((r) => r.name === 'origin' && r.hosted) ??
    remotes.find((r) => r.hosted) ??
    remotes.find((r) => r.name === 'origin') ??
    remotes[0]
  );
}
