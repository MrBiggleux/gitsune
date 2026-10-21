/** Fichiers d'exclusion (.gitignore, .git/info/exclude). */
export const gitignore = {
  menu: {
    add: 'Ajouter au .gitignore',
    folder: 'Ignorer tous les fichiers de {dir}',
    extension: 'Ignorer tous les fichiers *.{ext}',
    file: 'Ignorer {name}',
    custom: 'Motif personnalisé…',
  },
  target: 'Fichier',
  targets: {
    gitignore: '.gitignore',
    exclude: '.git/info/exclude',
  },
  targetHints: {
    gitignore: 'À la racine du dépôt, partagé avec les autres (à commiter).',
    exclude: 'Local à cette copie du dépôt, jamais partagé.',
  },
  dialog: {
    title: 'Ajouter au .gitignore',
    rules: 'Règles (motifs glob, une par ligne)',
    rulesHelp:
      '* : tout sauf « / » · ** : n’importe quels dossiers · / au début : depuis la racine · / à la fin : dossiers seulement · ! : réinclure · # : commentaire. Git n’accepte pas les expressions régulières.',
    placeholder: '*.log\n/build/\n!garder.log',
    submit: 'Ajouter',
  },
  preview: {
    title: 'Éléments ignorés',
    noRules: 'Saisissez des règles pour voir ce qu’elles ignoreraient.',
    empty: 'Aucun élément du dépôt ne correspond à ces règles.',
    loading: 'Recherche…',
    count: { one: '{count} élément', other: '{count} éléments' },
    files: { one: '{count} fichier', other: '{count} fichiers' },
    tracked: 'suivi',
    trackedHint: 'Déjà suivi : Git continuera de le suivre tant qu’il n’est pas retiré de l’index.',
    trackedCount: { one: 'dont {count} suivi', other: 'dont {count} suivis' },
    untrack: {
      one: 'Retirer l’élément suivi de l’index (git rm --cached)',
      other: 'Retirer les {count} éléments suivis de l’index (git rm --cached)',
    },
    truncated: 'Liste limitée aux {count} premiers éléments.',
  },
  added: {
    one: '{count} règle ajoutée à {file}',
    other: '{count} règles ajoutées à {file}',
  },
  alreadyThere: 'Ces règles sont déjà dans {file}',
  untracked: 'Retiré de l’index : pensez à commiter la suppression.',
  failed: 'Écriture de {file} impossible',
  settings: {
    section: '.gitignore',
    desc: 'Le fichier est modifié sur le disque, sans commit : le changement de .gitignore apparaîtra dans les modifications en cours.',
    save: 'Enregistrer',
    revert: 'Annuler les modifications',
    unsaved: 'Non enregistré',
    saved: '{file} enregistré',
    templates: 'Modèles',
    templateAdded: 'Modèle « {name} » ajouté à la fin',
    lines: { one: '{count} ligne', other: '{count} lignes' },
    loadFailed: 'Lecture de {file} impossible',
  },
};
