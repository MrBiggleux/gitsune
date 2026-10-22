import { describe, expect, it } from 'vitest';
import { commitRefs, mentionFromUrl } from './commitRefs';
import { hasTrackerMatch, hostedRules, trackerMatches, trackerRules } from './links';
import type { HostedRepo, IssueMention } from './types';

const github: HostedRepo = {
  provider: 'github',
  host: 'github.com',
  owner: 'MrBiggleux',
  name: 'gitsune',
  project: null,
  webUrl: 'https://github.com/MrBiggleux/gitsune',
};
const tracker = (name: string, pattern: string, url: string) => ({
  id: name,
  name,
  pattern,
  url,
  enabled: true,
  scope: '',
});
const jira = tracker('Jira', '\\b(GSN-\\d+)\\b', 'https://jira.example.com/browse/$1');
const rules = [...trackerRules([jira], []), ...hostedRules(github)];
const hash = (number: number): IssueMention => ({
  number,
  repo: null,
  kind: 'hash',
  closes: false,
});

describe('références des règles personnalisées', () => {
  it('trouve les références des règles personnalisées seulement, sans doublon', () => {
    expect(trackerMatches('fix: GSN-12 et #4, puis GSN-12 et GSN-13', rules)).toEqual([
      { text: 'GSN-12', url: 'https://jira.example.com/browse/GSN-12', rule: 'Jira' },
      { text: 'GSN-13', url: 'https://jira.example.com/browse/GSN-13', rule: 'Jira' },
    ]);
    // Une adresse web l'emporte sur la règle (pas de référence dans un lien).
    expect(trackerMatches('voir https://jira.example.com/browse/GSN-9', rules)).toEqual([]);
    expect(trackerMatches('GSN-1', hostedRules(github))).toEqual([]);
  });

  it('teste la présence sans état résiduel (expressions partagées)', () => {
    expect(hasTrackerMatch('feat: GSN-7', rules)).toBe(true);
    expect(hasTrackerMatch('feat: GSN-7', rules)).toBe(true);
    expect(hasTrackerMatch('feat: #7', rules)).toBe(false);
  });

  it('reconnaît une adresse d’issue du dépôt courant', () => {
    expect(mentionFromUrl('https://github.com/MrBiggleux/gitsune/issues/62', github)).toEqual(
      hash(62),
    );
    expect(mentionFromUrl('https://github.com/autre/depot/issues/62', github)).toBeNull();
    expect(mentionFromUrl('https://gitlab.com/MrBiggleux/gitsune/issues/62', github)).toBeNull();
  });

  it('fusionne mentions du moteur et règles, sans doublon', () => {
    const task = tracker(
      'Tâches',
      '\\bTASK(\\d+)\\b',
      'https://github.com/MrBiggleux/gitsune/issues/$1',
    );
    const all = [...trackerRules([jira, task], []), ...hostedRules(github)];
    const refs = commitRefs('fix: #62 TASK62 TASK70 GSN-3', [hash(62)], all, github);
    // TASK62 désigne la même issue que #62 ; TASK70 devient une mention ordinaire.
    expect(refs.mentions).toEqual([hash(62), hash(70)]);
    expect(refs.links.map((l) => l.text)).toEqual(['GSN-3']);
    // Sans référence de règle : mêmes mentions (même tableau, pour `memo`).
    const mentions = [hash(1)];
    expect(commitRefs('fix: #1', mentions, all, github).mentions).toBe(mentions);
  });

  it('garde les règles sans hébergeur (remote générique)', () => {
    const refs = commitRefs('zsh : alias (GSN-12)', [], rules, null);
    expect(refs.links).toEqual([
      { text: 'GSN-12', url: 'https://jira.example.com/browse/GSN-12', rule: 'Jira' },
    ]);
  });
});
