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
};
