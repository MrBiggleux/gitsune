/** Opérations en cours sur un dépôt (une seule à la fois). */
export const operations = {
  busy: '{operation} en cours sur ce dépôt',
  busyHint: 'Attendez la fin de l’opération en cours avant d’en lancer une autre.',
  running: '{operation} en cours…',
  kinds: {
    fetch: 'Fetch',
    pull: 'Pull',
    push: 'Push',
    stash: 'Stash',
    checkout: 'Checkout',
    commit: 'Commit',
    merge: 'Fusion ou rebase',
    reset: 'Reset',
    discard: 'Abandon de modifications',
    prune: 'Nettoyage des branches',
    assistant: 'Travail de l’assistant',
  },
};
