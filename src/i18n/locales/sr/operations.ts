import type { Messages } from '../../index';

export const operations: Messages['operations'] = {
  busy: '{operation} je u toku u ovom repozitorijumu',
  busyHint: 'Sačekajte da se trenutna operacija završi pre pokretanja druge.',
  running: '{operation} je u toku…',
  kinds: {
    fetch: 'Fetch',
    pull: 'Pull',
    push: 'Push',
    stash: 'Stash',
    checkout: 'Checkout',
    commit: 'Commit',
    merge: 'Spajanje ili rebase',
    reset: 'Reset',
    discard: 'Odbacivanje izmena',
    prune: 'Čišćenje grana',
    assistant: 'Rad asistenta',
  },
};
