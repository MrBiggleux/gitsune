import { describe, expect, it } from 'vitest';
import {
  guessDeployment,
  jiraRules,
  parseProjects,
  statusTone,
  type JiraSiteSettings,
} from './jira';
import { trackerMatches } from './links';

const site = (extra: Partial<JiraSiteSettings> = {}): JiraSiteSettings => ({
  id: 's1',
  name: 'Acme',
  baseUrl: 'https://acme.atlassian.net/',
  deployment: 'cloud',
  auth: 'basic',
  username: 'moi@acme.fr',
  enabled: true,
  projects: [],
  scope: '',
  hasToken: true,
  ...extra,
});

describe('connecteur Jira', () => {
  it('type de site deviné d’après l’adresse', () => {
    expect(guessDeployment('acme.atlassian.net')).toBe('cloud');
    expect(guessDeployment('https://ACME.jira.com/')).toBe('cloud');
    expect(guessDeployment('https://jira.entreprise.fr:8443/jira')).toBe('server');
  });

  it('clés de projets saisies', () => {
    expect(parseProjects('gsn, ops ;  Dev_2 2FA -x GSN')).toEqual(['GSN', 'OPS', 'DEV_2']);
  });

  it('règles : clés trouvées, rattachées au site', () => {
    const matches = trackerMatches('fix(graphe): voies [GSN-42] et OPS-7, pas utf-8', [
      ...jiraRules([site()], []),
    ]);
    expect(matches).toEqual([
      {
        text: 'GSN-42',
        url: 'https://acme.atlassian.net/browse/GSN-42',
        rule: 'Acme',
        jiraSite: 's1',
      },
      {
        text: 'OPS-7',
        url: 'https://acme.atlassian.net/browse/OPS-7',
        rule: 'Acme',
        jiraSite: 's1',
      },
    ]);
    // Projets choisis : les autres clés sont ignorées.
    const only = trackerMatches('GSN-42 et OPS-7', jiraRules([site({ projects: ['OPS'] })], []));
    expect(only.map((m) => m.text)).toEqual(['OPS-7']);
  });

  it('site désactivé ou hors de portée : aucune règle', () => {
    expect(jiraRules([site({ enabled: false })], [])).toEqual([]);
    expect(jiraRules([site({ scope: 'acme/' })], ['/home/moi/autre'])).toEqual([]);
    expect(jiraRules([site({ scope: 'acme/' })], ['git@github.com:acme/app.git'])).toHaveLength(1);
  });

  it('couleur des statuts', () => {
    expect(statusTone('done')).toBe('done');
    expect(statusTone('indeterminate')).toBe('progress');
    expect(statusTone('new')).toBe('todo');
    expect(statusTone(undefined)).toBe('todo');
  });
});
