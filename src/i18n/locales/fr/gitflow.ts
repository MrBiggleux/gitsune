/** Git Flow (paramètres du dépôt › Git Flow). */
export const gitflow = {
  on: 'Activé',
  off: 'Désactivé',
  start: 'Démarrer une branche…',
  loadFailed: 'Lecture de la configuration Git Flow impossible',
  branchesTitle: 'Branches permanentes',
  masterDesc: 'Versions publiées : reçoit les releases et les hotfixes, avec leur tag.',
  developDesc: 'Intégration du travail en cours : reçoit features, bugfixes, releases et hotfixes.',
  missingBranch: 'Branche absente : elle sera créée depuis {base}.',
  sameBranches: 'Les branches de production et de développement doivent être différentes.',
  prefixesTitle: 'Préfixes des branches',
  finishTitle: 'Fin des branches',
  keep: 'Garder les branches terminées',
  keepDesc:
    'Sinon, une branche est supprimée après son merge (gitflow.<type>.finish.keep). Modifiable à chaque fin.',
  tag: 'Taguer les releases et hotfixes',
  tagDesc:
    'Message du tag prérempli à la fin d’une release ou d’un hotfix (gitflow.<type>.finish.notag).',
  active: { one: 'Branche en cours ({count})', other: 'Branches en cours ({count})' },
  save: 'Enregistrer',
  saved: 'Configuration Git Flow enregistrée',
  saveFailed: 'Enregistrement de la configuration Git Flow impossible',
  disable: 'Désactiver Git Flow',
  disableTitle: 'Désactiver Git Flow ?',
  disableMessage:
    'La configuration gitflow.* est retirée de ce dépôt. Les branches (production, développement, branches en cours) restent intactes.',
  disabled: 'Git Flow désactivé',
  disableFailed: 'Désactivation de Git Flow impossible',
  compat: 'gitflow.* dans .git/config, compatible git flow (AVH)',
};
