import { describe, expect, it } from 'vitest';
import { branchMatches, globMatch, refMatches } from './branchPatterns';

describe('motifs de branches', () => {
  it('« * » couvre tout, « / » compris ; « ? » un caractère', () => {
    expect(globMatch('main', 'main')).toBe(true);
    expect(globMatch('main', 'mainline')).toBe(false);
    expect(globMatch('release/*', 'release/1.2')).toBe(true);
    expect(globMatch('release/*', 'release/1.2/hotfix')).toBe(true);
    expect(globMatch('release/*', 'releases/1.2')).toBe(false);
    expect(globMatch('*', '')).toBe(true);
    expect(globMatch('v?.?', 'v1.2')).toBe(true);
    expect(globMatch('v?.?', 'v1.22')).toBe(false);
    expect(globMatch('a*b*c', 'aXbYbZc')).toBe(true);
    expect(globMatch('a*b*c', 'aXbYbZ')).toBe(false);
    expect(globMatch('Main', 'main')).toBe(false);
  });

  it('vise le nom court, avec ou sans remote ; jamais les tags ni origin/HEAD', () => {
    const patterns = ['dependabot/*', 'origin/wip', '  '];
    expect(refMatches('refs/heads/dependabot/npm/x', patterns)).toBe(true);
    expect(refMatches('refs/remotes/origin/dependabot/npm/x', patterns)).toBe(true);
    expect(refMatches('refs/remotes/origin/wip', patterns)).toBe(true);
    expect(refMatches('refs/remotes/upstream/wip', patterns)).toBe(false);
    expect(refMatches('refs/tags/dependabot/x', patterns)).toBe(false);
    expect(refMatches('refs/remotes/origin/HEAD', ['*'])).toBe(false);
    expect(refMatches('refs/heads/main', [])).toBe(false);
    expect(refMatches('refs/heads/main', null)).toBe(false);
    expect(branchMatches('release/2.0', ['main', 'release/*'])).toBe(true);
  });
});
