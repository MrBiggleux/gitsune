/** État public des hébergeurs (pastille et détail du bouton de l'hébergeur). */
export const hostStatus = {
  title: 'État de {host}',
  open: 'État de {host}',
  loading: 'Lecture de la page de statut…',
  unavailable: 'État indisponible',
  refresh: 'Relire',
  incidents: 'Incidents en cours',
  services: 'Services touchés',
  allGood: 'Tous les services fonctionnent normalement.',
  checked: 'Vérifié {when}',
  page: 'Page de statut',
  health: {
    operational: 'Opérationnel',
    maintenance: 'Maintenance',
    degraded: 'Dégradé',
    partialOutage: 'Panne partielle',
    majorOutage: 'Panne majeure',
  },
  stages: {
    investigating: 'Analyse en cours',
    identified: 'Cause identifiée',
    monitoring: 'Sous surveillance',
    in_progress: 'En cours',
    scheduled: 'Prévue',
  },
  failureHint: '{host} signale un problème en ce moment : {state}.',
};
