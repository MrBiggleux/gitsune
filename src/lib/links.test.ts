import { describe, expect, it } from 'vitest';
import { hostedRules, linkify, trackerRules, type IssueTracker } from './links';
import type { HostedRepo } from './types';

const github: HostedRepo = {
  provider: 'github',
  host: 'github.com',
  owner: 'MrBiggleux',
  name: 'gitsune',
  project: null,
  webUrl: 'https://github.com/MrBiggleux/gitsune',
};
const links = (text: string, rules = hostedRules(github)) =>
  linkify(text, rules)
    .filter((s) => s.href)
    .map((s) => [s.text, s.href]);

describe('liens et tickets', () => {
  it('adresses web, sans ponctuation finale', () => {
    expect(links('Voir https://exemple.fr/doc?a=1, puis (https://x.io/y).', [])).toEqual([
      ['https://exemple.fr/doc?a=1', 'https://exemple.fr/doc?a=1'],
      ['https://x.io/y', 'https://x.io/y'],
    ]);
  });

  it('GitHub : #12, GH-3 et autre/dépôt#4, mais pas les ancres ni les entités', () => {
    expect(
      links('fix #12 et GH-3, voir loggy/core#4 ; pas a#1 ni &#38; ni https://x.fr/#5'),
    ).toEqual([
      ['#12', 'https://github.com/MrBiggleux/gitsune/issues/12'],
      ['GH-3', 'https://github.com/MrBiggleux/gitsune/issues/3'],
      ['loggy/core#4', 'https://github.com/loggy/core/issues/4'],
      ['https://x.fr/#5', 'https://x.fr/#5'],
    ]);
  });

  it('règles personnalisées : motif, modèle, portée et règle invalide', () => {
    const jira: IssueTracker = {
      id: 'j',
      name: 'Jira',
      pattern: '\\b([A-Z][A-Z0-9]+-\\d+)\\b',
      url: 'https://acme.atlassian.net/browse/$1',
      enabled: true,
      scope: 'contoso',
    };
    const broken = { ...jira, id: 'b', pattern: '([' };
    expect(trackerRules([jira, broken], ['/home/moi/perso/app'])).toEqual([]);
    const rules = trackerRules([jira, broken], ['https://dev.azure.com/contoso/x/_git/y']);
    expect(rules).toHaveLength(1);
    expect(links('PROJ-42 : corrige le calcul', rules)).toEqual([
      ['PROJ-42', 'https://acme.atlassian.net/browse/PROJ-42'],
    ]);
  });

  it('le texte est conservé à l’identique', () => {
    const text = 'feat: #1 et https://a.b/c — fin';
    expect(
      linkify(text, hostedRules(github))
        .map((s) => s.text)
        .join(''),
    ).toBe(text);
  });
});
