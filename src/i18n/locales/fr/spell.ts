/** Vérification orthographique des messages de commit. */
export const spell = {
  title: 'Orthographe',
  enabled: 'Vérifier l’orthographe',
  enabledDesc:
    'Souligne les mots inconnus du message de commit. Le code (`…`), les URL, les chemins, les identifiants et les références de tickets sont ignorés. Tout reste sur l’ordinateur.',
  languages: 'Langues vérifiées',
  repoLanguages: 'Langues de ce dépôt',
  languagesDesc: 'Un mot est accepté s’il existe dans l’une des langues choisies.',
  dictionary: 'Dictionnaire personnel',
  dictionaryDesc: 'Mots toujours acceptés (noms de projets, jargon…).',
  dictionaryEmpty:
    'Aucun mot pour l’instant : clic droit sur un mot souligné, « Ajouter au dictionnaire ».',
  addPlaceholder: 'Ajouter un mot…',
  add: 'Ajouter',
  remove: 'Retirer {word}',
  addWord: 'Ajouter au dictionnaire',
  ignore: 'Ignorer',
  noSuggestion: 'Aucune suggestion',
  enable: 'Activer la vérification',
  disable: 'Désactiver la vérification',
  button: 'Orthographe : langues vérifiées',
};
