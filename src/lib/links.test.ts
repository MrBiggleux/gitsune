import { describe, expect, it } from 'vitest';
import {
  branchWebUrl,
  hostedRules,
  newPullRequestUrl,
  linkify,
  trackerRules,
  type IssueTracker,
} from './links';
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
  it("page d'une branche selon l'hébergeur", () => {
    expect(branchWebUrl(github, 'feature/équipe#2')).toBe(
      'https://github.com/MrBiggleux/gitsune/tree/feature/%C3%A9quipe%232',
    );
    const gitlab = { ...github, provider: 'gitlab' as const, webUrl: 'https://gitlab.com/a/b' };
    expect(branchWebUrl(gitlab, 'fix/x')).toBe('https://gitlab.com/a/b/-/tree/fix/x');
    const azure = {
      ...github,
      provider: 'azure' as const,
      webUrl: 'https://dev.azure.com/org/Projet/_git/depot',
    };
    expect(branchWebUrl(azure, 'feature/x')).toBe(
      'https://dev.azure.com/org/Projet/_git/depot?version=GBfeature%2Fx',
    );
    expect(branchWebUrl({ ...github, provider: 'generic' }, 'main')).toBeNull();
  });

  it("page de création d'une pull request selon l'hébergeur", () => {
    expect(newPullRequestUrl(github, 'feature/équipe#2')).toBe(
      'https://github.com/MrBiggleux/gitsune/compare/feature/%C3%A9quipe%232?expand=1',
    );
    const at = (provider: HostedRepo['provider'], webUrl: string) => ({
      ...github,
      provider,
      webUrl,
    });
    expect(newPullRequestUrl(at('gitlab', 'https://gitlab.com/a/b/'), 'fix/x')).toBe(
      'https://gitlab.com/a/b/-/merge_requests/new?merge_request%5Bsource_branch%5D=fix%2Fx',
    );
    expect(
      newPullRequestUrl(at('azure', 'https://dev.azure.com/org/P/_git/depot'), 'feature/x'),
    ).toBe('https://dev.azure.com/org/P/_git/depot/pullrequestcreate?sourceRef=feature%2Fx');
    expect(newPullRequestUrl(at('bitbucket', 'https://bitbucket.org/a/b'), 'x')).toBe(
      'https://bitbucket.org/a/b/pull-requests/new?source=x',
    );
    expect(newPullRequestUrl(at('generic', 'https://git.example.org/a/b'), 'x')).toBeNull();
  });

  it('adresses web, sans ponctuation finale', () => {
    expect(links('Voir https://exemple.fr/doc?a=1, puis (https://x.io/y).', [])).toEqual([
      ['https://exemple.fr/doc?a=1', 'https://exemple.fr/doc?a=1'],
      ['https://x.io/y', 'https://x.io/y'],
    ]);
  });

  it('adresses électroniques, mais pas les adresses SSH ni celles d’une URL', () => {
    expect(
      links(
        'Co-authored-by: Léa <lea.martin+git@exemple.fr>. Écrire à support@gitsune.dev, ' +
          'pas git@github.com:moi/depot.git ni https://x.fr/?a=b@c.fr ni @mention',
        [],
      ),
    ).toEqual([
      ['lea.martin+git@exemple.fr', 'mailto:lea.martin+git@exemple.fr'],
      ['support@gitsune.dev', 'mailto:support@gitsune.dev'],
      ['https://x.fr/?a=b@c.fr', 'https://x.fr/?a=b@c.fr'],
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
