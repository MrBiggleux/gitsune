import { describe, expect, it } from 'vitest';
import { branchLabel, mainBranches } from './mainBranch';
import type { RefInfo } from './types';

const ref = (shorthand: string, kind: RefInfo['kind'] = 'local'): RefInfo => ({
  name: kind === 'local' ? `refs/heads/${shorthand}` : `refs/remotes/${shorthand}`,
  shorthand,
  kind,
  target: shorthand,
  isHead: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  time: null,
});

describe('mainBranches', () => {
  it('préfère la branche develop de git flow, puis develop, main, master, trunk', () => {
    const refs = [ref('main'), ref('dev'), ref('feature/x'), ref('origin/develop', 'remote')];
    expect(mainBranches(refs, 'dev').map((r) => r.shorthand)).toEqual([
      'dev',
      'origin/develop',
      'main',
    ]);
    expect(mainBranches(refs, null).map(branchLabel)).toEqual(['develop', 'main']);
  });

  it('exclut la branche courante et préfère la branche locale à la distante', () => {
    const refs = [ref('main'), ref('origin/main', 'remote'), ref('upstream/master', 'remote')];
    expect(mainBranches(refs, undefined, 'main').map((r) => r.shorthand)).toEqual([
      'upstream/master',
    ]);
    expect(mainBranches(refs, undefined)[0].kind).toBe('local');
    expect(mainBranches([], undefined)).toEqual([]);
  });
});
