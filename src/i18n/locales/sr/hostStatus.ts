import type { Messages } from '../../index';

export const hostStatus: Messages['hostStatus'] = {
  title: 'Stanje servisa {host}',
  open: 'Stanje servisa {host}',
  loading: 'Čitanje stranice stanja…',
  unavailable: 'Stanje nije dostupno',
  refresh: 'Ponovo učitaj',
  incidents: 'Tekući incidenti',
  services: 'Pogođeni servisi',
  allGood: 'Svi servisi rade normalno.',
  checked: 'Provereno {when}',
  page: 'Stranica stanja',
  health: {
    operational: 'Radi',
    maintenance: 'Održavanje',
    degraded: 'Usporeno',
    partialOutage: 'Delimičan prekid',
    majorOutage: 'Veliki prekid',
  },
  stages: {
    investigating: 'Istraživanje u toku',
    identified: 'Uzrok utvrđen',
    monitoring: 'Pod nadzorom',
    in_progress: 'U toku',
    scheduled: 'Zakazano',
  },
  failureHint: '{host} trenutno prijavljuje problem: {state}.',
};
