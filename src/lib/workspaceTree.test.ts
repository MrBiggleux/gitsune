import { describe, expect, it } from 'vitest';
import type { WorkspaceRepo } from './types';
import {
  buildWorkspaceTree,
  filterWorkspaceRepos,
  visibleWorkspaceRows,
  type WsDir,
} from './workspaceTree';

const repo = (relative: string): WorkspaceRepo => ({ path: `/w/${relative}`, relative });
const repos = [
  'perso/gitsune',
  'perso/loggy',
  'travail/contoso/api',
  'travail/contoso/web',
  'solo',
].map(repo);

describe('arborescence des espaces de travail', () => {
  it('dossiers puis dépôts, dossiers à un seul sous-dossier fusionnés', () => {
    const tree = buildWorkspaceTree(repos);
    expect(tree.map((n) => `${n.kind}:${n.name}`)).toEqual([
      'dir:perso',
      'dir:travail/contoso',
      'repo:solo',
    ]);
    expect((tree[1] as WsDir).repos).toHaveLength(2);
    expect((tree[1] as WsDir).path).toBe('travail/contoso');
  });

  it('racine elle-même dépôt', () => {
    expect(buildWorkspaceTree([repo('')])).toEqual([{ kind: 'repo', name: '', repo: repo('') }]);
  });

  it('filtre et dossiers repliés', () => {
    expect(filterWorkspaceRepos(repos, 'CONTOSO').map((r) => r.relative)).toEqual([
      'travail/contoso/api',
      'travail/contoso/web',
    ]);
    // Nom donné à l'onglet du dépôt : trouvé lui aussi.
    const api = repos.find((r) => r.relative === 'travail/contoso/api')!;
    expect(
      filterWorkspaceRepos(repos, 'backend', { [api.path]: 'Backend' }).map((r) => r.relative),
    ).toEqual(['travail/contoso/api']);
    const rows = visibleWorkspaceRows(buildWorkspaceTree(repos), new Set(['perso']));
    expect(rows.map((r) => `${r.depth}:${r.node.name}`)).toEqual([
      '0:perso',
      '0:travail/contoso',
      '1:api',
      '1:web',
      '0:solo',
    ]);
  });
});
