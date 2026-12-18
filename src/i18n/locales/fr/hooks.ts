/** Hooks Git : déploiement depuis un dossier du dépôt ou extérieur, exécution au commit. */
export const hooks = {
  section: 'Hooks',
  intro:
    'Les hooks sont des scripts que Git lance à certains moments (avant un commit, avant un push…). Gitsune exécute ceux de ses propres opérations : commit (pre-commit, prepare-commit-msg, commit-msg, post-commit), fusion (pre-merge-commit, post-merge), rebase (pre-rebase, post-rewrite), checkout et clone (post-checkout), index (post-index-change), push (pre-push) et références (reference-transaction).',
  active: 'Hooks actifs',
  activeFrom: 'Dossier : {dir}',
  modeNone: 'Aucun hook actif',
  modeLinked: 'Liés à « {folder} » (core.hooksPath)',
  modeCopied: 'Copiés dans .git/hooks',
  notExecutable: 'non exécutable',
  notExecutableHint: 'Git ignore ce hook : rendez le fichier exécutable (chmod +x).',
  provided: 'Fournis par le dépôt',
  providedNone: 'Aucun dossier de hooks détecté (.githooks/, .husky/, scripts/git-hooks/…).',
  external: 'Dossier extérieur',
  externalHint: 'Des hooks partagés entre plusieurs dépôts, rangés ailleurs sur le disque.',
  pick: 'Choisir un dossier…',
  pickTitle: 'Dossier de hooks',
  link: 'Lier',
  linkHint: 'core.hooksPath pointe sur ce dossier : les hooks suivent les mises à jour du dépôt.',
  copy: 'Copier dans .git/hooks',
  copyHint: 'Copie figée : les hooks ne changent plus avec le dépôt.',
  current: 'actif',
  unset: 'Délier',
  unsetTitle: 'Délier les hooks ?',
  unsetMessage:
    'core.hooksPath est retiré de la configuration du dépôt : Git revient aux hooks de .git/hooks. Le dossier n’est pas modifié.',
  remove: 'Supprimer le hook',
  removeTitle: 'Supprimer le hook « {name} » ?',
  removeMessage: 'Le fichier est supprimé de .git/hooks.',
  overwriteTitle: 'Remplacer des hooks existants ?',
  overwriteMessage:
    'Des hooks différents existent déjà dans .git/hooks ({names}). Ils seront gardés en copie (.backup) puis remplacés.',
  overwrite: 'Remplacer',
  linked: 'Hooks liés',
  copied: { one: '{count} hook copié', other: '{count} hooks copiés' },
  unlinked: 'Hooks déliés',
  removed: 'Hook supprimé',
  /** Réglages › Hooks : onglets Globaux / Spécifiques (comme Réglages › Skills). */
  places: {
    global: 'Globaux',
    globalHint: 'tous les dépôts',
    repo: 'Spécifiques',
    repoHint: 'dépôts choisis',
  },
  placeIntro: {
    global:
      'Lancés par Gitsune dans tous vos dépôts, sans rien y écrire : le dossier de hooks globaux, qu’une source partagée peut fournir.',
    repo: 'Posés dans des dépôts choisis : liés à la copie de la source sans rien commiter (core.hooksPath, ils suivent ses mises à jour), ou copiés dans .githooks/ et partagés avec l’équipe par un commit. Un hook du dépôt remplace le hook global du même nom.',
  },
  repoDeploy: 'Choisir les dépôts…',
  repoDeployHint:
    'Vue Déploiements : une règle par espace de travail (tous ses dépôts), avec des exceptions par dépôt.',
  repoSingle:
    'Pour un seul dépôt : paramètres du dépôt › Assistants IA › « Depuis une source partagée… ».',
  failed: 'Opération sur les hooks impossible',
  security:
    'Un hook exécute du code sur votre machine : n’activez que ceux de dépôts de confiance.',
  suggest: 'Ce dépôt fournit des hooks dans {folder}',
  suggestHint: '{hooks} — à activer pour qu’ils s’exécutent à chaque commit.',
  suggestLink: 'Activer',
  suggestLater: 'Plus tard',
  suggestNever: 'Ne plus demander',
  cloneOption: 'Activer les hooks fournis par le dépôt',
  cloneHint: 'Lie un dossier .githooks/, .husky/… s’il existe. Les hooks exécutent du code.',
  skip: 'Sans hooks',
  skipHint: 'Commit sans pre-commit ni commit-msg (comme git commit --no-verify)',
  prePushRefused: 'Le hook pre-push a bloqué le push',
  prePushRefusedMessage:
    'Le hook a refusé l’envoi. Corrigez le problème signalé, ou poussez quand même sans exécuter le hook (--no-verify).',
  pushWithoutHooks: 'Push sans hooks',
  enable: 'Activer {name} dans Gitsune',
  disable: 'Désactiver {name} dans Gitsune',
  disabledBadge: 'désactivé',
  toggleHint:
    'Désactiver un hook l’ignore uniquement dans Gitsune (réglage local à ce poste) ; le fichier reste en place et git en ligne de commande l’exécute toujours.',
  refused: 'Le hook {name} a bloqué l’opération',
  refusedMessage:
    'Corrigez le problème signalé, ou continuez sans exécuter les hooks qui peuvent refuser (comme --no-verify).',
  continueWithoutHooks: 'Continuer sans hooks',
  unusedBadge: 'non lancé par Gitsune',
  unusedHint:
    'Ce hook concerne une opération que Gitsune ne fait pas (git am, gc, côté serveur…) : seul git en ligne de commande peut le lancer.',
  useGlobal: 'Utiliser les hooks globaux',
  globalBadge: 'global',
  globalHint: 'Hook global de Gitsune (Réglages → Hooks), appliqué à ce dépôt.',
  overridesBadge: 'remplace le global',
  overridesHint: 'Ce hook du dépôt est lancé à la place du hook global du même nom.',
  globalTitle: 'Hooks globaux',
  globalIntro:
    'Hooks appliqués à tous les dépôts dans Gitsune. Un hook du même nom dans un dépôt le remplace ; chaque dépôt peut aussi désactiver un hook ou ignorer les hooks globaux (paramètres du dépôt).',
  globalNone: 'Aucun dossier de hooks globaux',
  globalPick: 'Choisir un dossier…',
  globalCreate: 'Créer le dossier par défaut',
  globalOpen: 'Ouvrir le dossier',
  globalClear: 'Ne plus utiliser de hooks globaux',
  globalList: 'Hooks du dossier',
  globalEmpty:
    'Aucun hook dans ce dossier : créez-en un (« Nouveau hook ») ou ajoutez-y des scripts nommés pre-commit, commit-msg…',
  globalCliNote:
    'Ces hooks ne s’appliquent qu’aux opérations faites dans Gitsune : git en ligne de commande ne les connaît pas.',
  templates: {
    open: 'Modèles',
    title: 'Modèles de hooks',
    descNew: 'Choisissez un modèle : il fixe le hook et son script, à adapter ensuite.',
    descExisting: 'Modèles pour {hook}, ajoutés à la fin du script (chacun dans son bloc).',
    none: 'Aucun modèle pour {hook}.',
    close: 'Fermer les modèles',
    use: 'Utiliser',
    add: 'Ajouter',
    added: 'Modèle « {name} » ajouté : relisez-le, puis enregistrez.',
    exists: 'Le hook {hook} existe déjà : ouvrez-le pour y ajouter ce modèle.',
    config: 'Réglable :',
    categories: {
      dotnet: '.NET',
      messages: 'Messages de commit',
      quality: 'Qualité et sécurité',
      push: 'Push et équipe',
    },
    items: {
      sortUsings: {
        name: 'Trier les using C#',
        desc: 'Trie les directives using des fichiers .cs indexés (global, System, autres, static, alias) et retire les doublons : moins de conflits, et plus faciles à résoudre.',
      },
      sortCsproj: {
        name: 'Trier les éléments des projets .NET',
        desc: 'Trie les PackageReference, ProjectReference, Compile… des ItemGroup (.csproj, .props, .targets) par type puis par nom, doublons retirés ; un groupe aux éléments sur plusieurs lignes est laissé tel quel.',
      },
      dotnetFormat: {
        name: 'Vérifier la mise en forme (dotnet format)',
        desc: 'Refuse le commit si des fichiers C# indexés ne respectent pas le .editorconfig. Sans le SDK .NET, ne fait rien.',
      },
      ticketReference: {
        name: 'Référence de ticket en tête du message',
        desc: 'Le message doit commencer par une référence de ticket : ABC-123 (Jira), AB#123 (Azure Boards) ou #123 par défaut. Fusions, reverts et fixup! acceptés.',
      },
      ticketFromBranch: {
        name: 'Ticket tiré du nom de la branche',
        desc: 'Ajoute en tête du message la référence trouvée dans le nom de la branche (feature/ABC-123-… → « ABC-123 »), si elle n’y est pas déjà.',
      },
      conventionalCommits: {
        name: 'Conventional Commits',
        desc: 'Le résumé suit « type(portée): description » (feat, fix, docs, refactor…).',
      },
      diffCheck: {
        name: 'Espaces et marqueurs de conflit',
        desc: 'Refuse les espaces en fin de ligne et les marqueurs de conflit oubliés (git diff --check).',
      },
      largeFiles: {
        name: 'Fichiers trop gros',
        desc: 'Refuse les fichiers indexés de plus de 5 Mo, à suivre plutôt avec Git LFS.',
      },
      secrets: {
        name: 'Secrets dans le code',
        desc: 'Refuse les clés privées et jetons évidents (AWS, GitHub, Slack, Anthropic, OpenAI, Google) dans les lignes ajoutées.',
      },
      protectBranches: {
        name: 'Pas de push direct sur main',
        desc: 'Refuse de pousser sur main ou master : passez par une pull request.',
      },
      runTests: {
        name: 'Tests avant le push',
        desc: 'Lance les tests (npm test, dotnet test, cargo test, ou la commande réglée) et annule le push s’ils échouent.',
      },
      dependenciesChanged: {
        name: 'Dépendances modifiées par un pull',
        desc: 'Après une fusion ou un pull, signale les fichiers de dépendances modifiés (npm, NuGet, Cargo…) à restaurer.',
      },
    },
  },
  editor: {
    add: 'Nouveau hook',
    edit: 'Modifier {name}',
    view: 'Voir {name}',
    delete: 'Supprimer {name}',
    deleteTitle: 'Supprimer le hook global « {name} » ?',
    deleteMessage:
      'Le fichier est supprimé du dossier des hooks globaux : il ne s’exécute plus dans aucun dépôt.',
    deleted: 'Hook global supprimé',
    name: 'Hook',
    runByGitsune: 'Lancés par Gitsune',
    others: 'Autres (git en ligne de commande)',
    exists: 'existe déjà',
    save: 'Enregistrer',
    saved: 'Hook global enregistré',
    back: 'Retour à la liste',
    loading: 'Lecture du hook…',
    readOnlyBadge: 'lecture seule',
    readOnly:
      'Ces hooks viennent d’une source partagée : ils sont en lecture seule ici, modifiez-les dans la source.',
    discardTitle: 'Abandonner les modifications ?',
    discardMessage: 'Les modifications de « {name} » ne sont pas enregistrées.',
    discard: 'Abandonner',
    keys: '{complete} : propositions · {save} : enregistrer · Tab : indenter',
    executable: 'Enregistré exécutable (chmod +x).',
    label: 'Contenu du hook {name}',
    snippets: {
      if: 'condition',
      ifElse: 'condition avec sinon',
      for: 'boucle sur une liste',
      while: 'boucle tant que',
      case: 'choix selon un motif',
      function: 'fonction',
      stagedFiles: 'fichiers indexés (ajoutés, copiés, modifiés)',
      readInput: 'lire l’entrée standard ligne par ligne',
      fail: 'refuser l’opération avec un message',
    },
    variables: {
      gitDir: 'dossier .git du dépôt',
      indexFile: 'fichier d’index du dépôt',
      status: 'code de sortie de la dernière commande',
      count: 'nombre d’arguments',
      all: 'tous les arguments',
      script: 'chemin du hook',
    },
  },
  params: {
    'pre-commit': 'Aucun argument.\nUn code de sortie non nul annule le commit.',
    'prepare-commit-msg':
      '$1 : fichier du message, à modifier\n$2 : origine du message (message, template, merge, squash ou commit)\n$3 : commit d’origine (avec --amend)',
    'commit-msg': '$1 : fichier du message du commit\nUn code de sortie non nul annule le commit.',
    'post-commit': 'Aucun argument. Lancé après le commit : il ne peut pas l’annuler.',
    'pre-merge-commit': 'Aucun argument.\nUn code de sortie non nul annule le merge.',
    'post-merge': '$1 : 1 si le merge était un squash, sinon 0',
    'pre-rebase':
      '$1 : branche amont\n$2 : branche rebasée (vide : la branche courante)\nUn code de sortie non nul annule le rebase.',
    'post-rewrite':
      '$1 : commande à l’origine (amend ou rebase)\nEntrée standard : « <ancien sha> <nouveau sha> » par commit réécrit',
    'post-checkout':
      '$1 : HEAD précédent\n$2 : nouveau HEAD\n$3 : 1 pour un changement de branche, 0 pour des fichiers',
    'post-index-change':
      '$1 : 1 si la copie de travail a changé\n$2 : 1 si seuls des indicateurs de l’index ont changé',
    'pre-push':
      '$1 : nom du remote\n$2 : adresse du remote\nEntrée standard : « <réf locale> <sha local> <réf distante> <sha distant> » par référence\nUn code de sortie non nul annule le push.',
    'reference-transaction':
      '$1 : état (prepared, committed ou aborted)\nEntrée standard : « <ancien sha> <nouveau sha> <réf> » par référence\nUn code non nul à l’état prepared annule l’opération.',
    other: 'Hook non lancé par Gitsune : voir « git help githooks » pour ses arguments.',
  },
};
