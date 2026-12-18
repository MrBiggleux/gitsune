/** Sources partagées : hooks et skills d'équipe (dépôt Git ou dossier). */
export const sources = {
  section: 'Sources partagées',
  title: 'Sources partagées',
  intro: {
    hooks:
      'Un dépôt Git ou un dossier (partage réseau compris) qui fournit des hooks à toute l’équipe : un dépôt dédié aux hooks, ou un dépôt commun hooks et skills. Gitsune en garde une copie locale et la tient à jour.',
    skills:
      'Un dépôt Git ou un dossier (partage réseau compris) qui fournit des skills à toute l’équipe : un dépôt dédié aux skills, ou un dépôt commun hooks et skills. Gitsune en garde une copie locale, la tient à jour et déploie ses skills ci-dessous.',
  },
  add: 'Ajouter une source',
  checkAll: 'Tout vérifier',
  checking: 'Vérification…',
  checkEvery: 'Vérifier les mises à jour',
  checkEveryDesc: 'Au démarrage, puis à cet intervalle ; « Vérifier » le fait à la demande.',
  hours: {
    '0': 'Au démarrage seulement',
    '1': 'Toutes les heures',
    '3': 'Toutes les 3 heures',
    '6': 'Toutes les 6 heures',
    '12': 'Toutes les 12 heures',
    '24': 'Une fois par jour',
  },
  emptyTitle: 'Aucune source partagée',
  emptyBody: {
    hooks:
      'Ajoutez le dépôt ou le dossier où votre équipe range ses hooks. Organisation attendue (hooks à la racine, ou dans hooks/) :',
    skills:
      'Ajoutez le dépôt ou le dossier où votre équipe range ses skills. Organisation attendue (skills à la racine, dans skills/, ou comme dans un projet : .claude/skills/, .github/skills/, instructions dans .github/instructions/) :',
  },
  emptyTree: {
    hooks: `equipe-hooks/
├─ commit-msg
├─ pre-push
└─ lib/                     (scripts d’appoint : dans hooks/ seulement)`,
    skills: `equipe-skills/
├─ revue-de-code/
│  └─ SKILL.md
└─ release/
   ├─ SKILL.md
   └─ modele.md`,
  },
  kind: { git: 'Dépôt Git', folder: 'Dossier' },
  scope: {
    all: 'Hooks et skills (dépôt commun)',
    hooks: 'Hooks seulement (dépôt dédié)',
    skills: 'Skills seulement (dépôt dédié)',
    allShort: 'Hooks et skills',
  },
  scopeAllHint:
    'Dépôt commun : ses hooks sont dans l’onglet Hooks, ses skills dans l’onglet Skills.',
  scopeDesc: 'Le reste du contenu de la source est ignoré : ni proposé aux dépôts, ni déployé.',
  recursiveLabel: 'Inclure les sous-dossiers',
  recursiveDesc:
    'Skills rangées par thème (dotnet/revue/SKILL.md) : cherchées à toute profondeur dans les dossiers de skills, et non à leur premier niveau seulement. Chaque skill garde le nom de son dossier.',
  form: {
    scope: 'Contenu utilisé',
    recursive: 'Sous-dossiers',
    from: 'Dépôt',
    fromAccounts: 'Depuis mes comptes',
    fromUrl: 'Par son URL',
    repository: 'Dépôt de vos comptes',
    searchRepos: 'Rechercher un dépôt…',
    loadingRepos: 'Lecture des dépôts du compte…',
    noRepos: 'Aucun dépôt ne correspond.',
    private: 'privé',
    title: 'Nouvelle source',
    kind: 'Type',
    url: 'URL du dépôt',
    urlPlaceholder: 'https://github.com/equipe/skills.git',
    folder: 'Dossier',
    folderPlaceholder: 'C:\\Partage\\skills, \\\\serveur\\partage\\skills ou /srv/skills',
    pickFolder: 'Choisir un dossier',
    name: 'Nom (facultatif)',
    channel: 'Suivre',
    branch: 'Branche (vide : branche par défaut)',
    account: 'Compte',
    policy: 'Mises à jour',
    policyDefault: 'Proposées (par défaut)',
    submit: 'Ajouter',
    adding: 'Installation…',
    cancel: 'Annuler',
  },
  channel: {
    stable: 'Tags',
    continuous: 'Branche',
    stableShort: 'suit les tags',
    continuousShort: 'suit la branche',
  },
  channelDesc: {
    stable: 'Mise à jour à chaque nouveau tag vX.Y.Z (le plus récent).',
    continuous:
      'Mise à jour à chaque commit poussé sur la branche, sans tag. Un dépôt sans tag vX.Y.Z suit d’office sa branche par défaut.',
  },
  branchTitle: 'Branche suivie',
  branchDesc: 'Vide : branche par défaut du dépôt. Changer de branche vérifie aussitôt.',
  review: {
    title: 'Cette version élargit ce que la source peut faire',
    hint: 'Elle n’a pas été appliquée d’office : relisez ces changements avant « Mettre à jour ».',
    badge: { one: 'Mise à jour à valider', other: '{count} mises à jour à valider' },
    badgeTitle:
      'Retenues : elles élargissent ce que la source peut faire. Cliquer pour les relire.',
  },
  policy: {
    auto: 'Automatiques',
    prompt: 'Proposées',
    autoDesc:
      'Appliquées dès qu’elles sont trouvées, puis signalées avec ce qu’elles ajoutent. Une version qui ajoute un hook (lancé à chaque commit) est toujours proposée, avec le détail ; pour les skills, choisissez ci-dessous ce qui s’applique sans validation.',
    promptDesc: 'Signalées : vous relisez le journal puis « Mettre à jour ».',
  },
  accept: {
    skills: 'Appliquer les nouvelles skills',
    skillsDesc: 'Une skill est un texte lu par l’assistant : ajoutée d’office, puis signalée.',
    tools: 'Appliquer les outils autorisés modifiés',
    toolsDesc:
      'Une skill qui change ses outils autorisés (allowed-tools) peut lancer d’autres outils sans vous demander.',
    executables: 'Appliquer les nouveaux exécutables',
    executablesDesc:
      'Scripts et programmes fournis avec les skills, que l’assistant peut lancer. Désactivé : la version est retenue.',
  },
  signedTags: 'Exiger des tags signés',
  signedTagsSoon: 'Pas encore pris en charge : la signature des tags n’est pas vérifiée.',
  status: {
    'up-to-date': 'À jour',
    'update-available': 'Mise à jour disponible',
    error: 'Erreur',
    conflict: 'Conflit',
    'not-installed': 'Non installée',
  },
  version: 'Version {version}',
  noVersion: 'Aucune version installée',
  lastCheck: 'Vérifiée {time}',
  neverChecked: 'Jamais vérifiée',
  available: '{version} disponible',
  changelog: 'Changements',
  changelogEmpty: 'Contenu du dossier modifié.',
  changelogMore: 'et d’autres changements…',
  check: 'Vérifier',
  update: 'Mettre à jour',
  updateTo: 'Mettre à jour vers {version}',
  rollback: 'Revenir à {version}',
  remove: 'Retirer',
  removeTitle: 'Retirer la source « {name} » ?',
  removeMessage:
    'Sa copie locale est supprimée, ainsi que les skills que Gitsune a déployées pour elle. Les dossiers que Gitsune n’a pas créés ne sont pas touchés.',
  settings: 'Réglages',
  content: 'Contenu',
  hooksTitle: 'Hooks',
  hooksNone: 'Aucun hook',
  useHooks: 'Utiliser comme hooks globaux',
  usedHooks: 'Hooks globaux de Gitsune',
  stopHooks: 'Ne plus utiliser',
  useHooksDone: 'Les hooks de « {name} » servent de hooks globaux',
  skillsTitle: 'Skills',
  skillsNone: 'Aucune skill',
  skillInclude: 'Déployer la skill « {name} »',
  instructions:
    '{count} fichier(s) d’instructions : à déployer depuis la page « Assistants IA » d’un dépôt',
  targetsTitle: 'Déployer dans',
  targetsDesc:
    'Dossiers de l’utilisateur : ces skills s’appliquent dans tous les dépôts, sans rien y écrire. Lien (ou jonction sous Windows), sinon copie.',
  target: {
    claude: 'Claude',
    copilot: 'GitHub Copilot',
    agents: 'Agents (commun)',
  },
  deploy: {
    ok: 'Déployée',
    modified: 'Copie modifiée sur place',
    kept: 'Copie gardée (plus mise à jour)',
    foreign:
      'Un dossier « {skill} » existe déjà dans {dir} : il n’a pas été créé par Gitsune, il n’est pas touché.',
    orphan: 'Retirée de la source, mais la copie a été modifiée : laissée en place.',
    failed: 'Déploiement impossible',
    keepMine: 'Garder le mien',
    replace: 'Remplacer',
    mode: { link: 'lien', junction: 'jonction', copy: 'copie' },
  },
  failed: {
    add: 'Impossible d’ajouter la source',
    check: 'Vérification de « {name} » impossible',
    update: 'Mise à jour de « {name} » impossible',
    action: 'Action sur la source impossible',
  },
  notify: {
    review: '« {name} » : {version} à valider (droits élargis)',
    available: '« {name} » : {version} disponible',
    applied: '« {name} » mise à jour vers {version}',
    upToDate: 'Sources partagées à jour',
    added: 'Source « {name} » ajoutée',
    followsBranch: '« {name} » n’a aucun tag vX.Y.Z : elle suit sa branche par défaut',
  },
  /** Éléments déployés dans un dépôt (page « Assistants IA », bandeau du dépôt). */
  repo: {
    group: 'Sources partagées',
    addFromSource: 'Depuis une source partagée…',
    deployTitle: 'Déployer depuis une source partagée',
    source: 'Source',
    noOffers:
      'Aucune source partagée avec du contenu. Ajoutez-en une dans Paramètres › Sources partagées.',
    kinds: { skill: 'Skills', instruction: 'Instructions', hooks: 'Hooks' },
    alreadyDeployed: 'déjà déployé',
    skillTargets: 'Skills pour',
    instructionTarget: 'Instructions dans',
    targets: {
      claude: 'Claude (.claude/skills)',
      copilot: 'GitHub Copilot (.github/skills)',
      hooks: 'Hooks du dépôt',
      'agents-md': 'AGENTS.md (bloc géré)',
      'claude-md': 'CLAUDE.md (bloc géré)',
      'claude-local-md': 'CLAUDE.local.md (bloc géré, personnel)',
      'copilot-instructions': '.github/copilot-instructions.md (bloc géré)',
      'copilot-file': 'Fichier Copilot (.github/instructions)',
    },
    targetHints: {
      claude: 'Dossier de skills lu par Claude Code.',
      copilot: 'Dossier de skills lu par GitHub Copilot.',
      hooks: 'Partagé : copiés dans .githooks ; local : core.hooksPath vers la copie de la source.',
      'agents-md':
        'Un bloc balisé est ajouté à la fin du fichier ; le reste du fichier n’est jamais touché.',
      'claude-md':
        'Un bloc balisé est ajouté à la fin du fichier ; le reste du fichier n’est jamais touché.',
      'claude-local-md': 'Fichier personnel de Claude Code, jamais commité.',
      'copilot-instructions':
        'Un bloc balisé est ajouté à la fin du fichier ; le reste du fichier n’est jamais touché.',
      'copilot-file':
        'Un fichier entier <source>-<nom>.instructions.md, avec son motif applyTo (par défaut **).',
    },
    mode: { local: 'Local', shared: 'Partagé' },
    modeLong: { local: 'Local, pour vous seul', shared: 'Partagé avec l’équipe (commité)' },
    modeHint: {
      local:
        'Pour vous seul : lien vers la copie de la source (jonction sous Windows, sinon copie), exclu de Git par .git/info/exclude.',
      shared:
        'Fichiers réels, à commiter pour toute l’équipe. Les mises à jour de la source sont proposées, jamais appliquées sans votre accord.',
    },
    modeForced: '{target} : toujours en mode {mode}.',
    toDeploy: { one: '{count} élément à déployer', other: '{count} éléments à déployer' },
    deploy: 'Déployer',
    deployed: { one: '{count} élément déployé', other: '{count} éléments déployés' },
    deployFailed: 'Déploiement de « {item} » impossible',
    facts: { source: 'Source', target: 'Destination', mode: 'Mode', files: 'Fichiers' },
    status: {
      'up-to-date': 'à jour',
      'update-available': 'mise à jour',
      modified: 'modifié',
      missing: 'absent',
      orphan: 'retiré de la source',
      'source-missing': 'source retirée',
    },
    statusHint: {
      missing:
        'Les fichiers déployés ont disparu du dépôt. « Prendre la nouvelle version » les réécrit ; « Retirer » oublie l’élément.',
      orphan:
        'Cet élément n’existe plus dans la source. Les fichiers restent tels quels ; « Retirer » les supprime s’ils n’ont pas été modifiés.',
      'source-missing':
        'La source n’est plus installée (Paramètres › Sources partagées). Les fichiers restent tels quels.',
    },
    versionIgnored: 'version ignorée',
    blockBadge: 'bloc géré : {key} {version}',
    blockTitle:
      'Bloc entre les balises <!-- gitsune:begin … --> et <!-- gitsune:end … --> : Gitsune le remplace à chaque mise à jour de la source.',
    fileTitle: 'Déployé depuis la source partagée « {name} »',
    upToDate:
      'À jour. Une nouvelle version de la source sera proposée ici et dans le bandeau du dépôt.',
    upToDateLocal:
      'À jour. Les copies locales sont rafraîchies d’office à chaque mise à jour de la source.',
    updateAvailable: '{version} disponible (installée : {installed})',
    sharedHint:
      'Fichiers partagés : rien n’est modifié sans votre accord. Après « Appliquer », les changements attendent un commit.',
    localHint: 'Copie locale : elle sera rafraîchie à la prochaine réévaluation.',
    conflictTitle: 'Modifié dans le dépôt, et {version} disponible',
    conflictHint:
      'Modifications locales dans : {files}. Choisissez la version à garder ; rien n’est écrasé sans votre accord.',
    modifiedTitle: 'Modifié depuis son déploiement',
    modifiedHint:
      'Modifications locales dans : {files}. La prochaine mise à jour de la source vous demandera quelle version garder.',
    keepMine: 'Garder le mien',
    take: 'Prendre la nouvelle version',
    restore: 'Restaurer la version de la source',
    takeTitle: 'Remplacer « {item} » par la version de la source ?',
    takeMessage:
      'Vos modifications dans {files} sont remplacées (elles restent dans l’historique Git si elles ont été commitées).',
    keptMine: '« {item} » : votre version est gardée',
    tookIncoming: '« {item} » : nouvelle version appliquée',
    showDiff: 'Voir le diff',
    hideDiff: 'Masquer le diff',
    diffLegend: ' — « − » : le dépôt, « + » : {version}',
    diffNone: 'Aucune différence avec la source.',
    diffFailed: 'Comparaison impossible',
    remove: 'Retirer',
    removeTitle: 'Retirer « {item} » du dépôt ?',
    removeShared:
      'Les fichiers déployés sont supprimés s’ils n’ont pas été modifiés (bloc géré : seul le bloc est retiré). La suppression apparaît dans les modifications.',
    removeLocal: 'La copie ou le lien local est supprimé, ainsi que son exclusion de Git.',
    removed: '« {item} » retiré du dépôt',
    failed: 'Action sur les sources du dépôt impossible',
    banner: 'Mises à jour disponibles de « {name} » {version} : {items}',
    items: { one: '{count} élément', other: '{count} éléments' },
    bannerConflicts: {
      one: 'dont {count} modifié dans le dépôt, à résoudre',
      other: 'dont {count} modifiés dans le dépôt, à résoudre',
    },
    see: 'Voir',
    apply: 'Appliquer',
    applyOptions: 'Autres façons d’appliquer',
    applyOnBranch: 'Appliquer sur une nouvelle branche ({branch})',
    resolve: 'Résoudre…',
    later: 'Plus tard',
    ignore: 'Ignorer cette version',
    applied: {
      one: '« {name} » {version} : {count} élément mis à jour',
      other: '« {name} » {version} : {count} éléments mis à jour',
    },
    appliedHint: 'Les fichiers modifiés attendent un commit.',
    conflictsLeft: {
      one: '{count} élément modifié dans le dépôt n’a pas été mis à jour',
      other: '{count} éléments modifiés dans le dépôt n’ont pas été mis à jour',
    },
    conflictsHint: 'Choisissez la version à garder dans Paramètres du dépôt › Assistants IA.',
    editBlockWarning:
      'Vous modifiez le bloc géré {keys} : la prochaine mise à jour de la source vous demandera quelle version garder.',
    editFileWarning:
      'Fichier déployé depuis « {name} » : le modifier créera un conflit à la prochaine mise à jour de la source.',
    usedIn: 'Utilisée dans',
    usedInNone: 'Aucun dépôt ouvert ou récent n’utilise cette source.',
    usedInPending: { one: '{count} mise à jour', other: '{count} mises à jour' },
    usedInConflicts: { one: '{count} conflit', other: '{count} conflits' },
    openRepoAi: 'Ouvrir les assistants IA de {name}',
  },
  globalSkills: 'Skills globales (tous les dépôts) : {names}',
  globalSkillsHint: 'Déployées depuis les sources partagées (Paramètres › Sources partagées).',
  hooksFromSource: 'Hooks d’une source partagée',
  hooksFromSourceNone: 'Aucune source avec des hooks',
  hooksFromSourceHint:
    'Le dossier global pointe vers la copie locale de la source : la mettre à jour met les hooks à jour.',
};
