/** Aides IA : réglages (fournisseur, modèle, clé) et rédaction des messages de commit. */
export const assist = {
  intro:
    'Gitsune peut rédiger vos messages de commit, expliquer un commit, relire vos modifications avant le commit, proposer la résolution de conflits et écrire vos hooks et vos skills, avec le modèle de votre choix. Rien n’est envoyé tant que vous ne le demandez pas, et seulement ce qui sert à la demande (diff indexé, commit, conflits ou script).',
  provider: 'Fournisseur',
  enabled: 'Fonctions IA',
  enabledDesc:
    'Aides IA, éditeurs de skills et des fichiers d’assistants. Désactivées, rien de ce qui touche à l’IA n’apparaît dans Gitsune et rien n’est envoyé (réglage par défaut).',
  providerDesc: 'Le fournisseur reçoit seulement ce que vous lui demandez de traiter.',
  providers: {
    anthropic: 'Claude (Anthropic)',
    openai: 'ChatGPT (OpenAI)',
    gemini: 'Gemini (Google)',
    copilot: 'GitHub Copilot',
    local: 'Modèle local',
    compatible: 'Point d’accès compatible OpenAI',
  },
  model: 'Modèle',
  modelDesc:
    'Prix par million de jetons (entrée / sortie), facturés par le fournisseur sur votre compte. Un message de commit en utilise quelques milliers.',
  modelHints: {
    fast: 'Le plus rapide et le moins cher',
    balanced: 'Rapide et plus fin',
    capable: 'Le plus capable',
  },
  key: 'Clé d’API',
  keyDesc: 'Rangée dans le trousseau du système, jamais dans un fichier.',
  keyNotes: {
    openai: 'Clé de l’API d’OpenAI, facturée à l’usage : un abonnement ChatGPT ne la fournit pas.',
    gemini:
      'Clé de l’API Gemini, créée dans Google AI Studio. Prix de lancement : Google les relève fin 2026 (Flash et Argon).',
  },
  keySaved: 'Clé enregistrée dans le trousseau',
  createKey: 'Créer une clé',
  save: 'Enregistrer',
  verify: 'Vérifier',
  remove: 'Supprimer la clé',
  verified: 'Clé valide',
  saved: 'Clé enregistrée',
  removed: 'Clé supprimée',
  checkFailed: 'Clé non vérifiée',
  saveFailed: 'Enregistrement de la clé impossible',
  commit: {
    generate: 'Rédiger le message avec l’IA',
    stop: 'Rédaction en cours : cliquer pour arrêter',
    setup: 'Aides IA à configurer (Réglages › IA)',
    nothingStaged: 'Indexez d’abord des modifications',
    failed: 'Rédaction du message impossible',
    replaceTitle: 'Remplacer le message ?',
    replaceMessage: 'Le message déjà saisi sera remplacé par celui que propose l’IA.',
    replace: 'Remplacer',
    truncated: {
      one: 'Diff trop long : {count} fichier n’a été envoyé qu’en résumé ({files})',
      other: 'Diff trop long : {count} fichiers n’ont été envoyés qu’en résumé ({files})',
    },
  },
  local: {
    server: 'Serveur',
    serverDesc:
      'Logiciel qui fait tourner le modèle sur votre machine. Démarrez son serveur local (LM Studio : onglet Developer › Start Server ; Ollama : lancé avec l’application).',
    custom: 'Autre (adresse à saisir)',
    url: 'Adresse de l’API',
    checking: 'Connexion au serveur…',
    reachable: {
      one: 'Serveur joignable : {count} modèle disponible',
      other: 'Serveur joignable : {count} modèles disponibles',
    },
    connected: {
      one: 'Serveur local joignable : {count} modèle',
      other: 'Serveur local joignable : {count} modèles',
    },
    test: 'Tester',
    download: 'Télécharger {name}',
    modelDesc: 'Modèle téléchargé sur le serveur, à choisir dans la liste ou à saisir.',
    modelPlaceholder: 'Choisissez un modèle',
    noModels:
      'Aucun modèle sur ce serveur : téléchargez-en un (par exemple Qwen3 ou Gemma 3), puis cliquez sur « Tester ».',
    unknownModel:
      'Ce modèle n’est pas proposé par le serveur : choisissez-en un dans la liste (ou chargez-le dans le serveur).',
    note: 'Rien ne quitte votre machine et aucune clé n’est nécessaire. Un modèle local est plus lent et moins précis qu’un modèle en ligne : Gitsune lui envoie un diff plus court, et une fenêtre de contexte d’au moins 8 000 jetons (réglage du serveur) est conseillée.',
  },
  compatible: {
    urlDesc:
      'Point d’accès « Chat Completions » compatible OpenAI (Azure OpenAI, Mistral, OpenRouter, une passerelle d’entreprise…), avec votre clé personnelle.',
    examples: 'Exemples : {list}',
    connected: {
      one: 'Point d’accès joignable : {count} modèle',
      other: 'Point d’accès joignable : {count} modèles',
    },
    testFailed: 'Test du point d’accès impossible',
    modelDesc:
      'Nom du modèle chez ce fournisseur ; « Tester » liste ceux qu’il propose (et vérifie la clé).',
    note: 'La demande part vers cette adresse avec votre clé, rangée dans le trousseau du système. Les prix et la conservation des données sont ceux de ce fournisseur.',
  },
  mcp: {
    title: 'Serveur MCP',
    enabled: 'Serveur MCP de Gitsune',
    enabledDesc:
      'Permet à Claude Code, GitHub Copilot, VS Code… de consulter les dépôts connus de Gitsune (noms et étiquettes que vous leur avez donnés, état, branches, derniers commits), en lecture seule. Désactivé, le serveur refuse de démarrer.',
    add: 'Ajouter à un assistant',
    copy: 'Copier',
    copied: 'Configuration copiée',
    tools: 'Outils (lecture seule) :',
    targets: {
      claude: {
        name: 'Claude Code',
        desc: 'Commande à lancer une fois dans un terminal : le serveur est alors disponible dans tous vos projets.',
      },
      copilot: {
        name: 'GitHub Copilot CLI',
        desc: 'À placer dans ~/.copilot/mcp-config.json (ou à ajouter avec /mcp add dans Copilot CLI).',
      },
      vscode: {
        name: 'VS Code (Copilot)',
        desc: 'À placer dans le fichier mcp.json de VS Code (commande « MCP: Open User Configuration ») ou dans .vscode/mcp.json.',
      },
      other: {
        name: 'Autres (Claude Desktop, Cursor…)',
        desc: 'Format « mcpServers » commun à la plupart des clients MCP.',
      },
    },
  },
  copilot: {
    cli: 'GitHub Copilot CLI',
    detecting: 'Recherche de la CLI…',
    installed: 'Version {version} installée : Gitsune la lance pour chaque demande.',
    missing: 'Introuvable : installez-la, puis cliquez sur « Rechercher ».',
    install: 'Installer',
    detect: 'Rechercher',
    login: 'Connexion',
    loginDesc:
      'Avec votre compte GitHub et son abonnement Copilot (personnel ou d’entreprise) : Gitsune ne voit aucun jeton. Une session de GitHub CLI (gh) convient aussi.',
    loginButton: 'Se connecter',
    switchAccount: 'Changer de compte',
    connected: 'Connectée',
    disconnected: 'Non connectée',
    notConnected: 'Aucune connexion trouvée.',
    viaLogin:
      'Connectée à GitHub en tant que @{login} (copilot login) ; en cas de jeton expiré, Gitsune vous le dira à la première demande.',
    viaConfig: 'Connectée à GitHub (jeton dans la configuration de Copilot CLI).',
    viaGh: 'Connectée par la session de GitHub CLI (gh) en tant que @{login}.',
    viaEnv:
      'Identifiée par la variable d’environnement {variable}, qui passe avant tout compte connecté.',
    loggingIn: 'En attente de l’autorisation…',
    deviceTitle: 'Saisissez ce code sur GitHub',
    deviceHint:
      'Code copié et page de GitHub ouverte : collez-le, puis autorisez GitHub Copilot CLI. Gitsune se met à jour une fois l’accès accordé.',
    copyCode: 'Copier le code',
    codeCopied: 'Code copié',
    openDevice: 'Ouvrir GitHub',
    loggedIn: 'GitHub Copilot CLI connectée',
    loginFailed: 'Connexion impossible : lancez « copilot login --device-code » dans un terminal',
    modelDesc:
      '« auto » laisse Copilot choisir ; sinon, un modèle de votre abonnement (la commande /model de la CLI les liste).',
    note: 'Chaque demande compte dans l’usage de votre abonnement Copilot. Le modèle n’a accès à aucun outil : il ne lit ni ne modifie rien sur votre machine.',
  },
  explain: {
    action: 'Expliquer avec l’IA',
    title: 'Explication de l’IA',
    stop: 'Arrêter',
    again: 'Expliquer à nouveau',
    close: 'Fermer l’explication',
    writing: 'Lecture du commit…',
    failed: 'Explication du commit impossible',
    truncated: {
      one: '{count} fichier n’a été lu qu’en résumé (commit trop long).',
      other: '{count} fichiers n’ont été lus qu’en résumé (commit trop long).',
    },
  },
  branch: {
    action: 'Expliquer avec l’IA',
    title: 'Branche {branch}',
    subtitle: 'Comparée à {base}',
    noBase: 'Derniers commits de la branche',
    writing: 'Lecture de la branche…',
    note: 'Les commits de la branche et son diff depuis l’ancêtre commun sont envoyés au modèle choisi.',
    failed: 'Explication de la branche impossible',
    truncated: {
      one: '{count} fichier n’a été lu qu’en résumé (diff trop long).',
      other: '{count} fichiers n’ont été lus qu’en résumé (diff trop long).',
    },
  },
  review: {
    action: 'Relire avec l’IA',
    title: 'Revue de l’IA',
    subtitle: '{count} fichiers indexés',
    stop: 'Arrêter',
    again: 'Relire à nouveau',
    writing: 'Relecture des modifications indexées…',
    nothingStaged: 'Indexez d’abord des modifications',
    failed: 'Revue impossible',
    note: 'Seul le diff indexé est envoyé à Claude. Ses remarques sont des pistes : vérifiez-les avant de corriger.',
    truncated: {
      one: '{count} fichier n’a été relu qu’en résumé (diff trop long) : {files}',
      other: '{count} fichiers n’ont été relus qu’en résumé (diff trop long) : {files}',
    },
  },
  conflicts: {
    action: 'Proposer avec l’IA',
    actionTitle: 'Claude propose une résolution pour chaque conflit du fichier',
    stop: 'Arrêter',
    choice: 'IA',
    choiceTitle: 'Garder la proposition de l’IA',
    acceptAll: 'Garder les propositions de l’IA',
    proposal: 'Proposition de l’IA',
    writing: 'Analyse des conflits…',
    failed: 'Proposition de résolution impossible',
    none: 'Aucune proposition exploitable reçue',
    omitted: {
      one: '{count} conflit trop long n’a pas été envoyé : à résoudre à la main.',
      other: '{count} conflits trop longs n’ont pas été envoyés : à résoudre à la main.',
    },
  },
  write: {
    generate: 'Rédiger',
    stop: 'Arrêter',
    close: 'Fermer l’aide IA',
    writing: 'Rédaction en cours…',
    setup: 'Les aides IA ne sont pas encore configurées (fournisseur et clé d’API).',
    openSettings: 'Ouvrir Réglages › IA',
  },
  hook: {
    open: 'Rédiger avec l’IA',
    title: 'Que doit faire ce hook ?',
    placeholder:
      'Ex. : refuser le commit si un fichier indexé contient « console.log » — ou, pour un script existant : ajoute une vérification du format du message',
    desc: 'Le script actuel et votre demande sont envoyés au modèle choisi. Sa proposition remplace le contenu de l’éditeur : relisez-la avant d’enregistrer.',
    proposed: 'Script proposé par l’IA : relisez-le avant d’enregistrer.',
    undo: 'Revenir au script précédent',
    failed: 'Rédaction du script impossible',
  },
  doc: {
    open: 'Rédiger avec l’IA',
    skillTitle: 'Que doit faire cette skill ?',
    skillPlaceholder:
      'Ex. : relire une pull request selon nos conventions (tests, nommage, sécurité) — ou, pour une skill existante : ajoute un exemple',
    fileTitle: 'Que doit dire ce fichier ?',
    filePlaceholder:
      'Ex. : décrire les commandes de build et de test, et nos conventions de nommage — ou : raccourcis cette section',
    desc: 'Le contenu actuel et votre demande sont envoyés au modèle choisi. Sa proposition remplace le texte de l’éditeur : relisez-la avant d’enregistrer.',
    proposed: 'Texte proposé par l’IA : relisez-le avant d’enregistrer.',
    undo: 'Revenir au texte précédent',
    failed: 'Rédaction impossible',
  },
};
