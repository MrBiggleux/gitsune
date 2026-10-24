import { describe, expect, it } from 'vitest';
import {
  definesConvention,
  effectiveRules,
  emptyRules,
  inheritedList,
  inheritedValue,
  isEmptyRules,
  normalizeRoot,
  parentsOf,
  rootName,
  rulesOnly,
  workspaceOf,
  type RuleParent,
} from './ruleLevels';
import type { RepoSettings, RepoSettingsInfo } from './types';

const rules = (patch: Partial<RepoSettings>): RepoSettings => ({ ...emptyRules(), ...patch });

const common = rules({
  mainBranch: 'main',
  protectedBranches: ['main', 'release/*'],
  hiddenBranches: ['dependabot/*'],
  convention: 'conventional',
  conventionTypes: ['feat', 'fix'],
  blockNonConforming: true,
  autoFetch: 30,
  spellLanguages: ['fr'],
});
const workspace = rules({
  hiddenBranches: ['renovate/*', 'dependabot/*'],
  defaultScope: 'current',
  autoFetch: 10,
});
const repo = rules({
  mainBranch: 'develop',
  protectedBranches: ['develop', 'main'],
  maxSummary: 50,
  pull: 'rebase',
});

describe('effectiveRules', () => {
  it('réunit les listes et prend la valeur la plus proche', () => {
    const e = effectiveRules(repo, [workspace, common]);
    expect(e.mainBranch).toBe('develop');
    expect(e.protectedBranches).toEqual(['main', 'release/*', 'develop']);
    expect(e.hiddenBranches).toEqual(['dependabot/*', 'renovate/*']);
    expect(e.autoFetch).toBe(10);
    expect(e.defaultScope).toBe('current');
    expect(e.maxSummary).toBe(50);
    expect(e.spellLanguages).toEqual(['fr']);
    expect(e.convention).toBe('conventional');
    expect(e.conventionTypes).toEqual(['feat', 'fix']);
    expect(e.blockNonConforming).toBe(true);
    expect(e.pull).toBe('rebase');
  });

  it('remplace tout le groupe « convention »', () => {
    const e = effectiveRules({ ...repo, convention: 'none' }, [workspace, common]);
    expect(e.convention).toBe('none');
    expect(e.conventionTypes).toEqual([]);
    expect(e.blockNonConforming).toBe(false);
  });

  it('ignore les restes de convention sans `gitsune.convention`', () => {
    const leftovers = {
      ...repo,
      conventionTypes: ['chore'],
      conventionScopes: ['ui'],
      blockNonConforming: true,
    };
    expect(definesConvention(leftovers)).toBe(false);
    expect(definesConvention({ ...repo, convention: 'none' })).toBe(true);
    const e = effectiveRules(leftovers, [workspace, common]);
    expect(e.convention).toBe('conventional');
    expect(e.conventionTypes).toEqual(['feat', 'fix']);
    expect(e.conventionScopes).toEqual([]);
    const alone = effectiveRules(leftovers, []);
    expect(alone.convention).toBeNull();
    expect(alone.conventionTypes).toEqual([]);
    expect(alone.blockNonConforming).toBe(false);
  });

  it('sans niveau supérieur : le dépôt seul', () => {
    const e = effectiveRules(repo, []);
    expect(e.protectedBranches).toEqual(['develop', 'main']);
    expect(e.hiddenBranches).toEqual([]);
    expect(e.convention).toBeNull();
    expect(e.autoFetch).toBeNull();
  });
});

describe('niveaux hérités', () => {
  const info: RepoSettingsInfo = {
    settings: repo,
    inherited: {
      signingEnabled: false,
      signingFormat: 'openpgp',
      signingKey: null,
      signingProgram: null,
      prune: null,
      template: null,
    },
    templateText: null,
    common,
    workspace: { root: '/home/moi/projets', name: 'projets', settings: workspace },
    inherit: true,
    effective: repo,
  };

  it('liste les parents du plus proche au plus général', () => {
    const parents = parentsOf(info);
    expect(parents.map((p) => p.level)).toEqual(['workspace', 'common']);
    expect(parentsOf({ ...info, inherit: false })).toEqual([]);
    expect(parentsOf({ ...info, workspace: null }).map((p) => p.level)).toEqual(['common']);
  });

  it('donne l’origine des valeurs héritées', () => {
    const parents: RuleParent[] = parentsOf(info);
    expect(inheritedValue(parents, (s) => s.autoFetch)).toMatchObject({
      value: 10,
      parent: { level: 'workspace' },
    });
    expect(inheritedValue(parents, (s) => s.mainBranch)).toMatchObject({
      value: 'main',
      parent: { level: 'common' },
    });
    expect(inheritedValue(parents, (s) => s.maxSummary)).toBeNull();
    const hidden = inheritedList(parents, (s) => s.hiddenBranches, ['renovate/*']);
    expect(hidden).toEqual([{ value: 'dependabot/*', parent: parents[1] }]);
  });
});

describe('outils', () => {
  it('ne garde que les clés hiérarchiques', () => {
    expect(isEmptyRules(rules({ pull: 'merge', template: '.gitmessage' }))).toBe(true);
    expect(isEmptyRules(rules({ hiddenBranches: ['x'] }))).toBe(false);
    expect(rulesOnly(repo).pull).toBeNull();
    expect(rulesOnly(repo).maxSummary).toBe(50);
  });

  it('trouve l’espace de travail le plus précis', () => {
    const roots = ['/home/moi', '/home/moi/projets/', '/ailleurs'];
    expect(workspaceOf('/home/moi/projets/app', roots)).toBe('/home/moi/projets/');
    expect(workspaceOf('/home/moi/autre', roots)).toBe('/home/moi');
    expect(workspaceOf('/home/moi-2/x', roots)).toBeNull();
    expect(workspaceOf('C:\\Users\\Moi\\X', ['c:/users/moi'], true)).toBe('c:/users/moi');
    expect(normalizeRoot('C:\\a\\b\\')).toBe('C:/a/b');
    expect(normalizeRoot('/')).toBe('/');
    expect(rootName('/home/moi/projets/')).toBe('projets');
  });
});
