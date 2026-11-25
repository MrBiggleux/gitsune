/**
 * Démo de l'état des hébergeurs : GitHub pendant un incident (comme le 25/11/2026 : Issues et
 * Pull Requests hors service, Actions perturbé), Azure DevOps en maintenance, les autres
 * opérationnels. Textes en anglais, comme publiés par les hébergeurs.
 */
import type { HostStatus, StatusSource } from '../types';

const NOW = Math.floor(Date.UTC(2026, 10, 25, 16, 25) / 1000);

const service = (name: string, health: HostStatus['health'] = 'operational') => ({
  name,
  health,
  regions: [],
});

const STATUSES: Record<StatusSource, HostStatus> = {
  github: {
    source: 'github',
    health: 'major-outage',
    summary: 'Partial System Outage',
    services: [
      service('Git Operations'),
      service('Webhooks', 'degraded'),
      service('API Requests', 'degraded'),
      service('Issues', 'major-outage'),
      service('Pull Requests', 'major-outage'),
      service('Actions', 'partial-outage'),
      service('Packages'),
      service('Pages'),
      service('Copilot'),
      service('Codespaces'),
    ],
    incidents: [
      {
        name: 'Investigating degraded experiences across GitHub products',
        impact: 'major-outage',
        stage: 'investigating',
        update:
          'We’ve updated our database load distribution and are starting to see recovery. We are continuing to monitor.',
        updatedAt: NOW - 6 * 60,
        url: 'https://www.githubstatus.com',
      },
    ],
    pageUrl: 'https://www.githubstatus.com',
    updatedAt: NOW - 6 * 60,
  },
  'azure-devops': {
    source: 'azure-devops',
    health: 'maintenance',
    summary: 'Service maintenance is in effect',
    services: [
      service('Core services'),
      service('Boards'),
      { name: 'Repos', health: 'maintenance', regions: ['EU'] },
      service('Pipelines'),
    ],
    incidents: [],
    pageUrl: 'https://status.dev.azure.com',
    updatedAt: NOW - 3600,
  },
  bitbucket: {
    source: 'bitbucket',
    health: 'operational',
    summary: 'All Systems Operational',
    services: [service('Website'), service('API'), service('Git via SSH'), service('Pipelines')],
    incidents: [],
    pageUrl: 'https://bitbucket.status.atlassian.com',
    updatedAt: NOW - 1800,
  },
  gitlab: {
    source: 'gitlab',
    health: 'operational',
    summary: 'Operational',
    services: [service('Website'), service('API'), service('Git Operations'), service('CI/CD')],
    incidents: [],
    pageUrl: 'https://status.gitlab.com',
    updatedAt: NOW - 7200,
  },
};

export const demoHostStatus = (source: StatusSource): HostStatus => STATUSES[source];
