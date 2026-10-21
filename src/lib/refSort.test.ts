import { describe, expect, it } from 'vitest';
import { compareVersions, sortTags } from './refSort';
import type { RefInfo } from './types';

const tag = (shorthand: string, time: number | null = null): RefInfo => ({
  name: `refs/tags/${shorthand}`,
  shorthand,
  kind: 'tag',
  target: shorthand,
  isHead: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  time,
});
const names = (tags: RefInfo[]) => tags.map((t) => t.shorthand);

describe('tri des tags', () => {
  it('par version : numéros comparés comme des nombres, la plus récente en haut', () => {
    const tags = ['5.2.1', '3.0.0', '7.0.0.3', '6.0.0', '10.0.0', 'v6.1'].map((n) => tag(n));
    expect(names(sortTags(tags, 'version'))).toEqual([
      '10.0.0',
      '7.0.0.3',
      'v6.1',
      '6.0.0',
      '5.2.1',
      '3.0.0',
    ]);
  });

  it('pré-versions avant la version finale, noms non versionnés à la fin', () => {
    const tags = [
      'latest',
      '1.0.0',
      '1.0.0-beta.10',
      '1.0.0-beta.2',
      '1.0.0-rc.1',
      'release-0.9',
    ].map((n) => tag(n));
    expect(names(sortTags(tags, 'version'))).toEqual([
      '1.0.0',
      '1.0.0-rc.1',
      '1.0.0-beta.10',
      '1.0.0-beta.2',
      'release-0.9',
      'latest',
    ]);
    expect(compareVersions('v2.0', 'v2.0.0')).toBeLessThan(0);
  });

  it('par nom (naturel) et par date d’ajout', () => {
    const tags = [tag('v1.10', 300), tag('v1.9', 100), tag('alpha', 200)];
    expect(names(sortTags(tags, 'name-asc'))).toEqual(['alpha', 'v1.9', 'v1.10']);
    expect(names(sortTags(tags, 'name-desc'))).toEqual(['v1.10', 'v1.9', 'alpha']);
    expect(names(sortTags(tags, 'date'))).toEqual(['v1.10', 'alpha', 'v1.9']);
  });
});
