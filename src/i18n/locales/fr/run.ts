/** Terminaux installés, scripts du dépôt (package.json, fichiers) et commandes personnalisées. */
export const run = {
  tools: {
    'windows-terminal': 'Windows Terminal',
    pwsh: 'PowerShell 7',
    'windows-powershell': 'Windows PowerShell',
    cmd: 'Invite de commandes',
    'git-bash': 'Git Bash',
    wsl: 'WSL',
    'vs-powershell': 'Developer PowerShell · {detail}',
    'vs-cmd': 'Invite de commandes développeur · {detail}',
    'mac-terminal': 'Terminal',
    iterm: 'iTerm',
    linux: '{detail}',
  },
  defaultTerminal: 'Terminal par défaut',
  runner: {
    label: 'Où l’exécuter',
    auto: 'Automatique ({name})',
    title:
      'Automatique : le shell qui convient au type du script (PowerShell pour un .ps1, cmd pour un .cmd), sinon celui des scripts du dépôt. Choisissez un autre profil au besoin, par exemple le Developer PowerShell de Visual Studio.',
  },
  defaultShell: 'Shell par défaut',
  installed: 'Terminaux installés',
  otherTerminals: 'Autres terminaux',
  terminalHint: 'Clic droit ou flèche : autres terminaux',
  terminalSettings: 'Réglages du terminal…',
  commands: 'Commandes et scripts',
  packageScripts: 'Scripts de package.json · {manager}',
  packageScriptsIn: 'Scripts de {dir}/package.json · {manager}',
  packagesTitle: 'Scripts de package.json',
  scriptFiles: 'Fichiers de script',
  repoRoot: 'Racine du dépôt',
  truncated: 'Dépôt très grand : liste partielle',
  allScripts: { one: '{count} script', other: '{count} scripts' },
  customCommands: 'Commandes personnalisées',
  empty: 'Ni script ni commande pour ce dépôt',
  manage: 'Gérer les commandes…',
  failed: 'Exécution de « {name} » impossible',
  loadFailed: 'Lecture des commandes impossible',
  saveFailed: 'Enregistrement de la commande impossible',
  options: {
    hide: 'Masquer du menu Commandes',
    show: 'Afficher dans le menu Commandes',
    admin: 'Exécuter en administrateur',
    adminOff: 'Ne plus exécuter en administrateur',
    sudo: 'Exécuter avec sudo (administrateur)',
    sudoOff: 'Ne plus exécuter avec sudo',
  },
  editor: {
    add: 'Nouvelle commande',
    name: 'Nom',
    namePlaceholder: 'Nom de la commande (ex. : Build Visual Studio)',
    profile: 'Exécuter dans',
    scope: 'Proposée dans',
    scopeRepo: 'Ce dépôt',
    scopeAll: 'Tous les dépôts',
    script: 'Script',
    scriptHint:
      'Exécuté dans le dossier du dépôt, dans un nouveau terminal qui reste ouvert. Gitsune fait confirmer chaque script nouveau ou modifié par une fenêtre du système. Ctrl+Entrée : enregistrer.',
    save: 'Enregistrer',
    run: 'Exécuter',
    edit: 'Modifier',
    delete: 'Supprimer',
    deleteTitle: 'Supprimer la commande',
    deleteMessage: 'Supprimer la commande « {name} » ?',
    moreLines: { one: '(+{count} ligne)', other: '(+{count} lignes)' },
    emptyRepo: 'Aucune commande propre à ce dépôt.',
    emptyGlobal: 'Aucune commande pour tous les dépôts.',
  },
  repo: {
    scriptsTitle: 'Scripts du dépôt',
    scriptsDesc:
      'Scripts des package.json (lancés avec npm, pnpm, Yarn ou Bun) et fichiers de script, exécutés dans un terminal ouvert dans leur dossier. Gitsune demande une confirmation la première fois qu’un script s’exécute, et à nouveau s’il change.',
    subfolders: 'Chercher aussi dans les sous-dossiers',
    subfoldersDesc:
      'Jusqu’à 6 niveaux, sans les fichiers ignorés par .gitignore, node_modules, les dossiers cachés ni les sous-modules.',
    files: 'Fichiers de script',
    filesDesc:
      'PowerShell (.ps1), invite de commandes (.cmd, .bat), shell (.sh), Node (.mjs, .cjs, .js) et Python (.py). Les .js et .py seulement à la racine ou dans un dossier scripts, tools, bin ou ci.',
    noScripts: 'Aucun script à la racine de ce dépôt.',
    noScriptsDeep: 'Aucun script dans ce dépôt.',
    optionsHint:
      'Œil : masquer un script du menu Commandes et de la palette. Bouclier : l’exécuter en administrateur (invite de Windows, ou sudo et votre mot de passe dans le terminal).',
    scriptProfile: 'Exécuter les scripts dans',
    scriptProfileDesc:
      'Developer PowerShell de Visual Studio, par exemple, pour un projet qui compile du code natif.',
    likeTerminal: 'Comme le terminal (Réglages)',
    commandsTitle: 'Commandes personnalisées',
    commandsDesc:
      'Vos propres scripts (variables d’environnement, compilation, plusieurs commandes à la suite), proposés dans le menu Commandes de la barre d’outils.',
    shared: {
      one: '{count} commande de tous les dépôts est aussi proposée ici.',
      other: '{count} commandes de tous les dépôts sont aussi proposées ici.',
    },
    sharedLink: 'Réglages › Terminal',
  },
  settings: {
    profile: 'Terminal',
    profileDesc:
      'Ouvert par le bouton Terminal et le raccourci ; les autres restent dans le menu du bouton.',
    missing: 'Terminal introuvable',
    missingDesc:
      'Ce terminal n’est plus installé : le bouton Terminal échouera tant qu’un autre n’est pas choisi.',
    commandsTitle: 'Commandes de tous les dépôts',
    commandsDesc:
      'Proposées dans le menu Commandes de chaque dépôt et exécutées dans son dossier. Les commandes propres à un dépôt se règlent dans ses paramètres.',
  },
};
