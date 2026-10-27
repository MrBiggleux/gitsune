import { describe, expect, it } from 'vitest';
import { cloneUrlOf, prHosted } from './reviewPr';
import type { Account } from './types';

const account = (patch: Partial<Account>): Account => ({
  id: 'a',
  provider: 'github',
  label: 'Compte',
  host: 'github.com',
  username: 'moi',
  email: null,
  organization: null,
  sshKeyPath: null,
  avatarUrl: null,
  hasToken: true,
  hasSshPassphrase: false,
  isDefault: false,
  ...patch,
});

describe('dépôt hébergé d’une pull request', () => {
  it('GitHub : organisation du panneau, ou nom complet de « Mon travail »', () => {
    const gh = account({});
    const fromPanel = prHosted(gh, 'paie-api', 'contoso')!;
    expect(fromPanel).toMatchObject({ owner: 'contoso', name: 'paie-api', project: null });
    expect(cloneUrlOf(fromPanel)).toBe('https://github.com/contoso/paie-api.git');
    expect(prHosted(gh, 'contoso/paie-api', null)).toEqual(fromPanel);
    expect(prHosted(gh, 'sans-proprietaire', null)).toBeNull();
  });

  it('GitLab : projet d’un sous-groupe', () => {
    const gl = account({ provider: 'gitlab', host: 'gitlab.example.com' });
    const hosted = prHosted(gl, 'paie/api', 'equipe')!;
    expect(hosted).toMatchObject({ owner: 'equipe/paie', name: 'api' });
    expect(cloneUrlOf(hosted)).toBe('https://gitlab.example.com/equipe/paie/api.git');
    expect(prHosted(gl, 'equipe/paie/api', null)).toEqual(hosted);
  });

  it('Azure DevOps : projet, organisation, serveur avec collection', () => {
    const cloud = account({ provider: 'azure', host: 'dev.azure.com', organization: 'contoso' });
    const hosted = prHosted(cloud, 'api', 'Mon Projet')!;
    expect(hosted).toMatchObject({ owner: 'contoso', project: 'Mon Projet', name: 'api' });
    expect(cloneUrlOf(hosted)).toBe('https://dev.azure.com/contoso/Mon%20Projet/_git/api');
    expect(prHosted(cloud, 'Mon Projet/api', null)).toEqual(hosted);
    const server = account({
      provider: 'azure',
      host: 'devops.local:8443',
      organization: 'tfs/DefaultCollection',
    });
    const onServer = prHosted(server, 'web', 'Paie')!;
    expect(onServer.host).toBe('devops.local');
    expect(cloneUrlOf(onServer)).toBe(
      'https://devops.local:8443/tfs/DefaultCollection/Paie/_git/web',
    );
  });
});
