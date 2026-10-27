import { describe, expect, it } from 'vitest';
import { emptyRules } from './ruleLevels';
import {
  defaultMappings,
  isUnder,
  mergeLabels,
  mergeRecents,
  missingRepos,
  parseSettingsFile,
  preferencesToApply,
  remapFile,
  remapPath,
  runnableItems,
  sectionsOf,
  TransferError,
  type SettingsFile,
} from './settingsTransfer';

const file = (patch: Partial<SettingsFile> = {}): SettingsFile => ({
  format: 'gitsune-settings',
  version: 1,
  exportedAt: 0,
  appVersion: '0.4.0',
  platform: 'windows',
  home: 'C:\\Users\\sylvain',
  ...patch,
});

const workspace = (repos: string[], workspaces: string[] = []): SettingsFile['workspace'] => ({
  registry: {
    version: 1,
    updatedAt: 0,
    repos: repos.map((path) => ({ path })),
    labels: [],
    workspaces,
  },
  tabs: [],
  groups: [],
  graphScopes: {},
  repos: repos.map((path) => ({
    path,
    remotes: [{ name: 'origin', url: `https://example.com/${path.length}.git` }],
    branch: 'main',
  })),
});

describe('lecture du fichier', () => {
  it('refuse ce qui n’est pas un export de Gitsune, ou d’une version future', () => {
    expect(() => parseSettingsFile('pas du json')).toThrow(TransferError);
    expect(() => parseSettingsFile('{"format":"autre","version":1}')).toThrow(TransferError);
    try {
      parseSettingsFile(JSON.stringify(file({ version: 99 })));
    } catch (error) {
      expect((error as TransferError).code).toBe('newer');
    }
  });

  it('écarte les parties mal formées', () => {
    const text = JSON.stringify({
      ...file(),
      preferences: { settings: { theme: 'dark' }, neverAskHooks: [] },
      accounts: { accounts: 'cassé' },
    });
    const parsed = parseSettingsFile(text);
    expect(sectionsOf(parsed)).toEqual(['preferences']);
  });
});

describe('chemins', () => {
  const mappings = [
    { from: 'C:\\Users\\sylvain', to: '/home/sylvain' },
    { from: 'D:\\Dev', to: '/home/sylvain/dev' },
    { from: 'D:\\Dev\\clients', to: '/srv/clients' },
  ];

  it('réécrit avec le plus long dossier d’origine et les séparateurs de la destination', () => {
    expect(remapPath('C:\\Users\\sylvain\\projets\\a', mappings)).toBe('/home/sylvain/projets/a');
    expect(remapPath('d:\\dev\\gitsune', mappings)).toBe('/home/sylvain/dev/gitsune');
    expect(remapPath('D:\\Dev\\clients\\x', mappings)).toBe('/srv/clients/x');
    expect(remapPath('D:\\Devops', mappings)).toBe('D:\\Devops');
    expect(remapPath('/home/a/b', [{ from: '/home/a', to: 'C:\\Users\\a' }])).toBe(
      'C:\\Users\\a\\b',
    );
    expect(remapPath('/home/a', [{ from: '/home/a', to: '/Users/a/' }])).toBe('/Users/a');
  });

  it('reconnaît un dossier contenu, casse ignorée sous Windows seulement', () => {
    expect(isUnder('C:\\Dev\\x', 'c:\\dev')).toBe(true);
    expect(isUnder('/home/A/x', '/home/a')).toBe(false);
    expect(isUnder('/home/ab', '/home/a')).toBe(false);
  });

  it('propose le dossier personnel puis les dossiers des dépôts', () => {
    const f = file({
      workspace: workspace(
        ['C:\\Users\\sylvain\\dev\\a', 'C:\\Users\\sylvain\\dev\\b', 'D:\\Clients\\c', 'D:\\x'],
        ['C:\\Users\\sylvain\\dev'],
      ),
    });
    expect(defaultMappings(f, '/home/sylvain', 'linux')).toEqual([
      { from: 'C:\\Users\\sylvain', to: '/home/sylvain' },
      { from: 'D:', to: '/home/sylvain/D' },
      { from: 'C:\\Users\\sylvain\\dev', to: '/home/sylvain/dev' },
    ]);
  });

  it('réécrit chaque chemin du fichier', () => {
    const f = file({
      preferences: { settings: { cloneDir: 'C:\\Users\\sylvain\\dev' }, neverAskHooks: [] },
      workspace: workspace(['C:\\Users\\sylvain\\dev\\a'], ['C:\\Users\\sylvain\\dev']),
      repoSettings: {
        common: emptyRules(),
        workspaces: [],
        repos: [
          {
            path: 'C:\\Users\\sylvain\\dev\\a',
            inherit: true,
            settings: {
              ...emptyRules(),
              signing: {
                enabled: true,
                format: 'ssh',
                key: 'C:\\Users\\sylvain\\.ssh\\id.pub',
                program: null,
              },
            },
          },
        ],
      },
    });
    const out = remapFile(f, [{ from: 'C:\\Users\\sylvain', to: '/home/s' }]);
    expect(out.preferences?.settings.cloneDir).toBe('/home/s/dev');
    expect(out.workspace?.registry.workspaces).toEqual(['/home/s/dev']);
    expect(out.workspace?.repos[0].path).toBe('/home/s/dev/a');
    expect(out.repoSettings?.repos[0].settings.signing.key).toBe('/home/s/.ssh/id.pub');
    expect(f.workspace?.repos[0].path).toBe('C:\\Users\\sylvain\\dev\\a');
  });
});

describe('import', () => {
  it('liste ce qui lance du code avant l’import', () => {
    const f = file({
      preferences: {
        settings: {
          terminalCommand: 'wt.exe -d {path}',
          aiLocalUrl: 'https://ia.exemple.net/v1',
          aiCompatibleUrl: 'https://passerelle.exemple.net/v1',
          mergeTool: null,
        },
        neverAskHooks: [],
      },
      hooks: {
        dir: 'C:\\hooks',
        fromSource: null,
        scripts: [{ name: 'pre-commit', content: '#!/bin/sh\nexit 0\n', enabled: true }],
        sources: [
          {
            kind: 'git',
            location: 'https://github.com/equipe/hooks.git',
            name: 'Hooks',
            channel: 'stable',
            branch: null,
            policy: 'auto',
            accountId: null,
            targets: [],
            excluded: [],
          },
        ],
      },
    });
    expect(runnableItems(f, 'windows').map((i) => [i.kind, i.name])).toEqual([
      ['terminal', ''],
      ['aiUrl', ''],
      ['aiCompatibleUrl', ''],
      ['source', 'Hooks'],
      ['hooksDir', ''],
      ['hook', 'pre-commit'],
    ]);
    // Autre système : le terminal reste de côté ; une IA locale n'est pas signalée.
    const local = file({
      ...f,
      preferences: { ...f.preferences!, settings: { aiLocalUrl: 'http://localhost:11434' } },
    });
    expect(runnableItems(local, 'linux').map((i) => i.kind)).not.toContain('aiUrl');
  });

  it('laisse les programmes d’un autre système de côté', () => {
    const f = file({
      preferences: {
        settings: { theme: 'dark', mergeTool: { path: 'C:\\WinMerge.exe' }, terminalCommand: '' },
        neverAskHooks: [],
      },
    });
    expect(preferencesToApply(f, 'linux')).toEqual({
      settings: { theme: 'dark' },
      skipped: ['mergeTool'],
    });
    expect(preferencesToApply(f, 'windows').skipped).toEqual([]);
  });

  it('réunit récents et étiquettes', () => {
    const recents = mergeRecents(
      [{ path: '/a', name: 'a', lastOpened: 5, opens: 2, pinned: false }],
      [
        { path: '/a', name: 'a', lastOpened: 9, opens: 1, pinned: true },
        { path: '/b', name: 'b', lastOpened: 1, opens: 1, pinned: false },
      ],
    );
    expect(recents.map((r) => [r.path, r.lastOpened, r.opens, r.pinned])).toEqual([
      ['/a', 9, 2, true],
      ['/b', 1, 1, false],
    ]);
    const merged = mergeLabels(
      { labels: [{ id: 'l1', name: 'Perso', color: 'blue' }], assignments: { '/a': ['l1'] } },
      {
        labels: [
          { id: 'x', name: 'perso', color: 'red' },
          { id: 'l1', name: 'Travail', color: 'green' },
        ],
        assignments: { '/a': ['x'], '/b': ['l1'] },
      },
      () => 'nouveau',
    );
    expect(merged.labels.map((l) => [l.id, l.name])).toEqual([
      ['l1', 'Perso'],
      ['nouveau', 'Travail'],
    ]);
    expect(merged.assignments).toEqual({ '/a': ['l1'], '/b': ['nouveau'] });
  });

  it('liste les dépôts absents à recloner', () => {
    const f = file({ workspace: workspace(['/a', '/b']) });
    f.workspace!.repos[1].remotes = [];
    expect(missingRepos(f, new Set()).map((r) => r.path)).toEqual(['/a']);
    expect(missingRepos(f, new Set(['/a']))).toEqual([]);
  });
});
