/** Identité Git : auteur global et surcharge par dépôt. */
export const identity = {
  name: 'Nom',
  email: 'Adresse e-mail',
  namePlaceholder: 'Prénom Nom',
  emailPlaceholder: 'prenom@exemple.fr',
  invalidEmail: 'Adresse e-mail invalide.',
  save: 'Enregistrer',
  saved: 'Identité enregistrée',
  saveFailed: 'Impossible d’enregistrer l’identité',
  globalTitle: 'Auteur global',
  globalDesc:
    'Nom et adresse de vos commits dans tous les dépôts (git config --global, écrit dans ~/.gitconfig).',
  emailHint:
    'Sur GitHub, l’adresse « noreply » de votre compte garde votre adresse personnelle privée.',
  repoSettings: 'Paramètres du dépôt',
  repoSettingsEllipsis: 'Paramètres du dépôt…',
  groups: {
    access: 'Identité et accès',
    git: 'Git',
    ai: 'IA',
  },
  sections: {
    identity: 'Identité',
    remotes: 'Remotes et comptes',
    hooks: 'Hooks',
    gitignore: '.gitignore',
    ai: 'Assistants IA',
  },
  repoTitle: 'Auteur des commits',
  commitsAs: 'Les commits de ce dépôt sont signés',
  source: {
    local: 'Propre au dépôt',
    global: 'Auteur global',
    none: 'Non défini',
  },
  override: 'Identité propre à ce dépôt',
  overrideDesc:
    'Remplace l’auteur global pour ce dépôt seulement (user.name et user.email dans .git/config). Pratique pour un dépôt professionnel sur une machine personnelle, ou l’inverse.',
  overrideRemoved: 'Ce dépôt utilise de nouveau l’auteur global',
  editGlobal: 'Modifier l’auteur global…',
  missing: 'Aucune identité Git : renseignez un nom et une adresse pour pouvoir commiter.',
  missingShort: 'Identité Git manquante : cliquez pour la définir',
  commitAs: 'Commit en tant que',
  change: 'Changer l’auteur des commits de ce dépôt',
};
