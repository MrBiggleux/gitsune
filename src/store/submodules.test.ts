import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubmoduleInfo } from '../lib/types';

// Moteur factice : chaque lecture des sous-modules se libère à la main.
let release: ((list: SubmoduleInfo[]) => void)[] = [];

vi.mock('../lib/backend', () => ({
  backend: {
    submodules: () => new Promise<SubmoduleInfo[]>((resolve) => release.push(resolve)),
    // Le store des dépôts, importé par celui des sous-modules, s'y abonne au chargement.
    onProgress: () => () => undefined,
  },
}));

const { useSubmodules } = await import('./submodules');

const tick = () => new Promise((r) => setTimeout(r, 0));
const submodule = (name: string) => ({ name, path: name }) as SubmoduleInfo;

describe('sous-modules', () => {
  beforeEach(() => {
    release = [];
    useSubmodules.setState({ lists: {} });
  });

  it('regroupe les lectures demandées pendant qu’une autre tourne', async () => {
    const { load } = useSubmodules.getState();
    const loads = [load('/depot'), load('/depot'), load('/depot'), load('/depot')];
    await tick();
    // Une seule lecture en cours…
    expect(release).toHaveLength(1);
    release[0]([submodule('a')]);
    await tick();
    // … puis une seule autre pour les trois demandes arrivées entre-temps.
    expect(release).toHaveLength(2);
    release[1]([submodule('a'), submodule('b')]);
    await Promise.all(loads);
    expect(release).toHaveLength(2);
    expect(useSubmodules.getState().lists['/depot'].map((s) => s.name)).toEqual(['a', 'b']);
  });

  it('garde la même liste quand rien n’a changé', async () => {
    const first = useSubmodules.getState().load('/depot');
    await tick();
    release[0]([submodule('a')]);
    await first;
    const before = useSubmodules.getState().lists;
    const second = useSubmodules.getState().load('/depot');
    await tick();
    release[1]([submodule('a')]);
    await second;
    // Astuce React : même objet d'état, donc aucun composant abonné n'est redessiné.
    expect(useSubmodules.getState().lists).toBe(before);
  });
});
