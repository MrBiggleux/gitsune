import type { Messages } from '../../index';

export const hostStatus: Messages['hostStatus'] = {
  title: '{host} status',
  open: '{host} status',
  loading: 'Reading the status page…',
  unavailable: 'Status unavailable',
  refresh: 'Reload',
  incidents: 'Ongoing incidents',
  services: 'Affected services',
  allGood: 'All services are operating normally.',
  checked: 'Checked {when}',
  page: 'Status page',
  health: {
    operational: 'Operational',
    maintenance: 'Maintenance',
    degraded: 'Degraded',
    partialOutage: 'Partial outage',
    majorOutage: 'Major outage',
  },
  stages: {
    investigating: 'Investigating',
    identified: 'Identified',
    monitoring: 'Monitoring',
    in_progress: 'In progress',
    scheduled: 'Scheduled',
  },
  failureHint: '{host} is reporting a problem right now: {state}.',
};
