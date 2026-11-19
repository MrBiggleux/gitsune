/** Vue « Déploiements » : sources partagées déployées par espace de travail. */
export const deployments = {
  title: 'Déploiements',
  back: 'Retour à l’accueil',
  open: 'Déployer des sources…',
  openHint: 'Skills, instructions et hooks d’équipe par espace de travail',
  palette: 'Déploiements des sources partagées',
  settingsLink: 'Gérer les déploiements par espace de travail',
  source: 'Source',
  layoutTree: 'Arbre',
  layoutMatrix: 'Vue d’ensemble',
  noSource: 'Aucune source partagée installée',
  noSourceBody:
    'Ajoutez une source (dépôt Git ou dossier d’équipe) dans les réglages : ses skills, instructions et hooks pourront ensuite être déployés dans vos espaces de travail.',
  openSettings: 'Ouvrir les réglages des sources',
  noItems: 'Cette source ne propose rien à déployer dans un dépôt.',
  noRepos: 'Aucun dépôt',
  noReposBody:
    'Ajoutez un espace de travail sur l’accueil, ou ouvrez un dépôt : il apparaîtra ici.',
  outside: 'Dépôts hors espace',
  filter: 'Filtrer les dépôts',
  includeAll: 'Déployer dans tous les dépôts de « {name} »',
  include: 'Inclure ce dépôt',
  itemsCount: { one: '{count} élément choisi', other: '{count} éléments choisis' },
  excluded: 'exclu',
  pendingHint: 'Changements à appliquer',
  pendingBadge: {
    one: '{count} dépôt a des déploiements en attente (rien n’est appliqué sans vous)',
    other: '{count} dépôts ont des déploiements en attente (rien n’est appliqué sans vous)',
  },
  selectHint: 'Choisissez un espace de travail ou un dépôt dans la liste.',
  workspaceScope: {
    one: 'S’applique au dépôt de l’espace, et à ceux qui y seront ajoutés.',
    other: 'S’applique aux {count} dépôts de l’espace, et à ceux qui y seront ajoutés.',
  },
  soloScope: 'Dépôt hors espace de travail : la règle ne vaut que pour lui.',
  inWorkspace: 'Espace {name}',
  repoInherits: 'Hérite de son espace : cochez ou décochez un élément pour faire une exception.',
  repoExcluded: 'Exclu : les règles n’y déploient rien.',
  reset: 'Revenir à l’héritage',
  tags: { inherited: 'hérité', added: 'ajouté ici', removed: 'retiré ici' },
  optionsInherited:
    'Réglages de l’espace : skills vers {targets}, instructions dans {instructions}, mode {mode}.',
  modeForced: '{target} : toujours dans ce mode, quel que soit le choix ci-dessus.',
  matrix: {
    workspaceCell: 'Pour tous les dépôts de l’espace',
    chosen: 'choisi pour l’espace',
    inherited: 'hérité',
    added: 'ajouté au dépôt',
    removed: 'retiré du dépôt',
    excluded: 'dépôt exclu',
    none: 'non déployé',
  },
  plan: {
    title: 'Plan',
    thisRepo: 'À appliquer dans ce dépôt',
    empty: 'Rien à changer : les dépôts suivent les règles.',
    add: { one: '{count} ajout', other: '{count} ajouts' },
    remove: { one: '{count} retrait', other: '{count} retraits' },
    keptCount: {
      one: '{count} élément modifié laissé en place',
      other: '{count} éléments modifiés laissés en place',
    },
    kept: 'modifié dans le dépôt : laissé en place',
    keptHint:
      'Modifié dans le dépôt depuis son déploiement : Gitsune ne le retire pas. Réglez-le depuis la page « Assistants IA » du dépôt.',
    errors: { one: '{count} dépôt illisible', other: '{count} dépôts illisibles' },
    onBranch: 'Sur une nouvelle branche',
    onBranchHint:
      'Les fichiers partagés sont écrits sur {name}, créée dans chaque dépôt concerné (ou reprise si elle existe déjà), et attendent un commit.',
    commitHint: 'Les fichiers partagés sont écrits sur la branche actuelle et attendent un commit.',
    apply: { one: 'Appliquer à {count} dépôt', other: 'Appliquer à {count} dépôts' },
  },
  reposCount: { one: '{count} dépôt', other: '{count} dépôts' },
  applied: 'Déploiements appliqués dans {repos} (+{added}, −{removed})',
  appliedWithErrors: {
    one: '{count} opération de déploiement a échoué',
    other: '{count} opérations de déploiement ont échoué',
  },
  applyFailed: 'Application des déploiements impossible',
  saveFailed: 'Enregistrement de la règle impossible',
  /** Page « Assistants IA » d'un dépôt : élément posé par une règle. */
  repoPage: {
    origin: 'Origine',
    byRule: 'Posé par une règle de déploiement',
    manual: 'Déployé à la main',
    state: {
      inherited: 'Hérité de l’espace {name}',
      added: 'Ajouté pour ce dépôt (espace {name})',
      removed: 'Retiré pour ce dépôt (espace {name})',
      excluded: 'Dépôt exclu de l’espace {name}',
      absent: 'L’espace {name} ne le demande plus',
    },
    solo: 'Règle propre à ce dépôt',
    noRule: 'Aucune règle ne couvre plus ce dépôt',
    replayHint:
      'Le retirer ici ne suffit pas : le prochain « Appliquer » de la vue Déploiements le remettra, sauf si vous faites une exception pour ce dépôt (décocher l’élément, ou exclure le dépôt).',
    notWantedHint:
      'La règle ne le demande plus ici : le prochain « Appliquer » de la vue Déploiements le retirera, sauf s’il a été modifié dans le dépôt.',
    noRuleHint:
      'Il reste en place tant que vous ne le retirez pas ; un espace retiré ou pas encore parcouru peut aussi en être la cause.',
    openView: 'Ouvrir dans Déploiements',
  },
};
