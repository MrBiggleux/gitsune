import type { Messages } from '../../index';

export const operations: Messages['operations'] = {
  busy: '{operation} in progress on this repository',
  busyHint: 'Wait for the current operation to finish before starting another one.',
  running: '{operation} in progress…',
  kinds: {
    fetch: 'Fetch',
    pull: 'Pull',
    push: 'Push',
    stash: 'Stash',
    checkout: 'Checkout',
    commit: 'Commit',
    merge: 'Merge or rebase',
    reset: 'Reset',
    discard: 'Discarding changes',
    prune: 'Branch cleanup',
    assistant: 'Assistant’s work',
  },
};
