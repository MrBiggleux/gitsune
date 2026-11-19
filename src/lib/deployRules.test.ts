import { describe, expect, it } from 'vitest';
import {
  effectiveItems,
  emptyRule,
  isCustomized,
  planRequests,
  planTotals,
  resetRepo,
  ruleOrigins,
  setRepoExcluded,
  setRepoItem,
  setWorkspaceItem,
  wantedInputs,
} from './deployRules';
import type { RuleItem } from './types';

const revue: RuleItem = { kind: 'skill', item: 'revue' };
const e2e: RuleItem = { kind: 'skill', item: 'e2e' };
const conv: RuleItem = { kind: 'instruction', item: 'conventions' };
const names = (list: RuleItem[]) => list.map((i) => i.item).sort();

describe('héritage espace → dépôt', () => {
  const base = setWorkspaceItem(setWorkspaceItem(emptyRule('s', '/ws'), revue, true), conv, true);

  it('un dépôt hérite de son espace', () => {
    expect(names(effectiveItems(base, '/ws/a'))).toEqual(['conventions', 'revue']);
    expect(isCustomized(base, '/ws/a')).toBe(false);
  });

  it('ajoute ou retire un élément pour un seul dépôt', () => {
    let rule = setRepoItem(base, '/ws/a', e2e, true);
    rule = setRepoItem(rule, '/ws/a', revue, false);
    expect(names(effectiveItems(rule, '/ws/a'))).toEqual(['conventions', 'e2e']);
    expect(names(effectiveItems(rule, '/ws/b'))).toEqual(['conventions', 'revue']);
    expect(rule.repos['/ws/a']).toEqual({ excluded: false, add: [e2e], remove: [revue] });
    // Recocher un élément hérité efface l'exception.
    rule = setRepoItem(rule, '/ws/a', revue, true);
    expect(rule.repos['/ws/a'].remove).toEqual([]);
    expect(isCustomized(resetRepo(rule, '/ws/a'), '/ws/a')).toBe(false);
  });

  it("un élément coché sur l'espace absorbe les ajouts des dépôts", () => {
    let rule = setRepoItem(base, '/ws/a', e2e, true);
    rule = setWorkspaceItem(rule, e2e, true);
    expect(rule.repos['/ws/a']).toBeUndefined();
    rule = setRepoItem(rule, '/ws/b', conv, false);
    rule = setWorkspaceItem(rule, conv, false);
    expect(rule.repos['/ws/b']).toBeUndefined();
  });

  it('un dépôt exclu ne reçoit rien', () => {
    const rule = setRepoExcluded(base, '/ws/a', true);
    expect(effectiveItems(rule, '/ws/a')).toEqual([]);
    expect(isCustomized(rule, '/ws/a')).toBe(true);
    expect(setRepoExcluded(rule, '/ws/a', false).repos).toEqual({});
  });
});

describe('déploiements voulus', () => {
  it('skills vers chaque assistant, instructions avec leur mode imposé', () => {
    const rule = {
      ...setWorkspaceItem(setWorkspaceItem(emptyRule('s', '/ws'), revue, true), conv, true),
      skillTargets: ['claude', 'copilot'] as const,
      mode: 'local' as const,
    };
    const wanted = wantedInputs({ ...rule, skillTargets: [...rule.skillTargets] }, '/ws/a');
    expect(wanted.map((w) => `${w.item}>${w.target}:${w.mode}`)).toEqual([
      'revue>claude:local',
      'revue>copilot:local',
      // Bloc dans AGENTS.md : toujours partagé.
      'conventions>agents-md:shared',
    ]);
  });

  it('réunit les règles qui couvrent un dépôt, une seule fois chaque élément', () => {
    const outer = setWorkspaceItem(emptyRule('s', '/ws'), revue, true);
    const inner = setWorkspaceItem(
      setWorkspaceItem(emptyRule('s', '/ws/sub'), revue, true),
      e2e,
      true,
    );
    const other = setWorkspaceItem(emptyRule('autre', '/ws'), conv, true);
    const solo = setWorkspaceItem(emptyRule('s', '/seul'), conv, true);
    const requests = planRequests([outer, inner, other, solo], 's', {
      '/ws': ['/ws/a', '/ws/sub/b'],
      '/ws/sub': ['/ws/sub/b'],
    });
    const byPath = Object.fromEntries(requests.map((r) => [r.path, r.wanted.map((w) => w.item)]));
    expect(byPath).toEqual({
      '/ws/a': ['revue'],
      '/ws/sub/b': ['revue', 'e2e'],
      // Dépôt hors espace : la règle porte son chemin.
      '/seul': ['conventions'],
    });
  });

  it('totalise le plan', () => {
    const add = wantedInputs(setWorkspaceItem(emptyRule('s', '/ws'), revue, true), '/ws/a');
    const totals = planTotals([
      { path: '/a', add, remove: [], kept: [], unchanged: 0, error: null },
      { path: '/b', add: [], remove: [], kept: [], unchanged: 2, error: null },
      { path: '/c', add: [], remove: [], kept: [], unchanged: 0, error: { code: 'pathNotFound' } },
    ]);
    expect(totals).toEqual({ repos: 1, add: 1, remove: 0, kept: 0, errors: 1 });
  });
});

describe('origine d’un élément posé par une règle', () => {
  const ws = setWorkspaceItem(emptyRule('s', '/ws'), revue, true);
  const repos = { '/ws': ['/ws/a', '/ws/b'] };

  it('hérité de l’espace qui couvre le dépôt', () => {
    expect(ruleOrigins([ws], 's', revue, '/ws/a', repos)).toEqual([
      { root: '/ws', solo: false, state: 'inherited' },
    ]);
    expect(ruleOrigins([ws], 'autre', revue, '/ws/a', repos)).toEqual([]);
    expect(ruleOrigins([ws], 's', revue, '/ailleurs', repos)).toEqual([]);
  });

  it('exceptions du dépôt : ajouté, retiré, exclu, plus demandé', () => {
    const rules = [setRepoItem(setRepoItem(ws, '/ws/a', e2e, true), '/ws/b', revue, false)];
    expect(ruleOrigins(rules, 's', e2e, '/ws/a', repos)[0].state).toBe('added');
    expect(ruleOrigins(rules, 's', revue, '/ws/b', repos)[0].state).toBe('removed');
    expect(ruleOrigins(rules, 's', conv, '/ws/a', repos)[0].state).toBe('absent');
    const excluded = [setRepoExcluded(ws, '/ws/a', true)];
    expect(ruleOrigins(excluded, 's', revue, '/ws/a', repos)[0].state).toBe('excluded');
  });

  it('règle propre à un dépôt hors espace, et règle qui le veut en premier', () => {
    const solo = setWorkspaceItem(emptyRule('s', '/seul'), revue, true);
    expect(ruleOrigins([solo], 's', revue, '/seul', repos)).toEqual([
      { root: '/seul', solo: true, state: 'inherited' },
    ]);
    const parent = emptyRule('s', '/');
    const both = ruleOrigins([parent, ws], 's', revue, '/ws/a', { ...repos, '/': ['/ws/a'] });
    expect(both.map((o) => o.root)).toEqual(['/ws', '/']);
  });
});
