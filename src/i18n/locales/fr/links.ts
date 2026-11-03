/** Liens et suivi de tickets. */
export const links = {
  title: 'Liens et tickets',
  auto: 'Références de l’hébergeur',
  autoDesc:
    'GitHub : #12, GH-12, propriétaire/dépôt#12 · GitLab : #12, !34 · Azure DevOps : AB#12, !34 · Bitbucket : #12. Les adresses web sont toujours cliquables.',
  trackers: 'Règles de suivi de tickets',
  trackersDesc:
    'Une expression régulière repère la référence ; l’URL du ticket reprend ses groupes ($1, $2…). La portée limite la règle aux dépôts dont le chemin ou l’URL de remote contient ce texte.',
  enabled: 'Active',
  name: 'Nom (Jira, Linear…)',
  pattern: 'Motif',
  url: 'URL du ticket',
  scope: 'Portée',
  scopePlaceholder: 'Tous les dépôts (ou : contoso, ~/travail…)',
  invalid: 'Expression régulière invalide.',
  add: 'Ajouter une règle',
  deleteTitle: 'Supprimer la règle « {name} » ?',
  deleteMessage: 'Ses références ne seront plus transformées en liens.',
  unnamed: 'sans nom',
  presets: 'Modèles…',
  test: 'Essai',
  sampleText: 'PROJ-42 : corrige le calcul (voir https://exemple.fr/doc)',
  deep: {
    invalidTitle: 'Lien gitsune:// refusé',
    invalid: {
      repo: 'Le dépôt doit être le chemin absolu d’un dossier local.',
      path: 'Chemin de fichier invalide : relatif au dépôt, sans « .. ».',
      sha: 'Identifiant de commit invalide.',
      line: 'Numéro de ligne invalide.',
      name: 'Nom de branche invalide.',
      message: 'Message de commit vide ou trop long.',
    },
    branchCurrent: 'Déjà sur la branche {name}',
    branchMissing: 'La branche {name} n’existe pas',
    switchTitle: 'Basculer sur la branche {name} ?',
    switchMessage: 'Un lien d’une autre application demande d’extraire la branche {name}.',
    switch: 'Basculer',
    replaceTitle: 'Remplacer le message de commit ?',
    replaceMessage:
      'Un lien d’une autre application propose un message. Le brouillon en cours (« {message} ») sera remplacé.',
    replace: 'Remplacer',
  },
};
