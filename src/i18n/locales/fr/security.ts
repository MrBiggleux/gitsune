/** Vue Sécurité : GitHub Advanced Security (code scanning, Dependabot, secrets) et SARIF. */
export const security = {
  back: 'Retour au graphe',
  title: 'Sécurité',
  palette: 'Sécurité : alertes GitHub (code scanning, Dependabot, secrets) et fichiers SARIF',
  toolbarTitle:
    'Sécurité : alertes GitHub Advanced Security (code scanning, Dependabot, secrets) et fichiers SARIF',
  refresh: 'Actualiser',
  openOnGitHub: 'Ouvrir sur GitHub',
  sections: {
    code: 'Code scanning',
    dependabot: 'Dependabot',
    secrets: 'Secrets',
    sarif: 'Fichier SARIF',
  },
  scope: {
    branch: 'Cette branche',
    pr: 'Sa PR #{number}',
    noPr: 'Sa PR',
    default: 'Branche par défaut',
    branchHint: 'Analyses de « {branch} » (refs/heads/{branch})',
    prHint: 'Analyses de la pull request #{number} (fusionnée à sa branche cible)',
    noPrHint: 'Aucune pull request ouverte pour cette branche',
    defaultHint: 'Analyses de la branche par défaut du dépôt',
  },
  compare: {
    all: 'Toutes',
    introduced: 'Introduites ({count})',
    fixed: 'Corrigées ({count})',
    allHint: 'Toutes les alertes ouvertes de cette référence',
    introducedHint:
      'Alertes ouvertes ici mais pas sur la branche par défaut : apportées par la branche',
    fixedHint:
      'Alertes encore ouvertes sur la branche par défaut mais corrigées ici : la branche les fait disparaître',
  },
  status: {
    introduced: 'Nouvelle',
    fixed: 'Corrigée',
    added: 'Ajoutée',
    removed: 'Retirée',
    introducedHint: 'Introduite par la branche : absente de la branche par défaut',
    fixedHint: 'Corrigée par la branche : encore ouverte sur la branche par défaut',
    addedHint: 'Dépendance ajoutée (ou mise à jour) par la branche',
    removedHint: 'Dépendance retirée (ou remplacée) par la branche',
  },
  review: {
    alerts: 'Alertes',
    alertsHint: 'Alertes Dependabot de la branche par défaut',
    changes: 'Changements de la branche',
    changesHint: 'Dependency review : dépendances ajoutées ou retirées de {base} à {head}',
    sameBranch:
      'Dependency review : la branche courante est la branche principale, rien à comparer.',
    snapshots:
      'Comparaison incomplète : il manque des données du graphe de dépendances (snapshots) pour l’une des branches. Réessayez après la prochaine analyse.',
    unavailable: 'Dependency review indisponible pour cette branche.',
    unavailableHint:
      'La branche doit être publiée sur GitHub, et le graphe de dépendances activé sur le dépôt (Settings › Code security).',
    advisories: 'Vulnérabilités connues',
    noAdvisory: 'Aucune vulnérabilité connue pour cette version.',
    removedHint:
      'Retirée par la branche : la version remplaçante, s’il y en a une, est listée à part.',
  },
  ci: {
    title: 'Artefacts de la CI ({branch})',
    none: 'Aucun artefact téléchargeable pour cette branche (GitHub les garde 90 jours par défaut).',
    open: 'Lire les fichiers SARIF de cet artefact',
    artifactHint: 'Artefact de GitHub Actions (exécution {run})',
  },
  marks: {
    label: {
      one: '{count} problème de sécurité sur cette ligne',
      other: '{count} problèmes de sécurité sur cette ligne',
    },
    open: 'Cliquer pour l’ouvrir dans la vue Sécurité',
  },
  group: {
    severity: 'Sévérité',
    rule: 'Règle',
    file: 'Fichier',
  },
  severity: {
    critical: 'Critique',
    high: 'Élevée',
    medium: 'Moyenne',
    low: 'Faible',
    note: 'Note',
  },
  problems: { one: '{count} problème', other: '{count} problèmes' },
  truncated: 'Liste partielle : seules les premières alertes sont lues.',
  empty: {
    code: 'Aucune alerte code scanning ouverte pour cette référence.',
    dependabot: 'Aucune alerte Dependabot ouverte.',
    secrets: 'Aucun secret exposé signalé.',
    sarif: 'Aucun résultat dans ce fichier.',
    introduced: 'La branche n’introduit aucune alerte.',
    fixed: 'La branche ne corrige aucune alerte de la branche par défaut.',
    review: 'La branche ne change aucune dépendance.',
  },
  pick: 'Choisissez un problème pour en voir le détail.',
  detail: {
    rule: 'Règle',
    location: 'Emplacement',
    openAt: '{path}, ligne {line}',
    notInRepo: 'Fichier hors du dépôt : {path}',
    openHint: 'Ouvrir le fichier à cette ligne (blame)',
    flow: 'Chemin des données',
    flowCount: { one: '{count} étape', other: '{count} étapes' },
    help: 'Aide de la règle',
    loadingHelp: 'Chargement de l’aide…',
    noHelp: 'Pas d’aide pour cette règle.',
    manifest: 'Manifeste',
    dependabotHint:
      'Dependabot surveille les dépendances de la branche par défaut. Versions touchées et version corrigée : voir l’alerte sur GitHub.',
    secretHint: 'Gitsune ne lit jamais la valeur d’un secret : voir l’alerte sur GitHub.',
  },
  errors: {
    forbidden: 'GitHub refuse l’accès à ces alertes.',
    hintGhas:
      'GitHub Advanced Security (Code Security, Secret Protection) n’est peut-être pas activé sur ce dépôt.',
    hintScope:
      'Le jeton doit avoir la portée « security_events » (jeton classique), ou la permission de lecture de ces alertes (jeton à granularité fine) : Réglages › Comptes.',
    hintRole:
      'Certaines alertes sont réservées aux administrateurs du dépôt (souvent le secret scanning).',
    noAnalysis: 'Aucune analyse code scanning pour cette référence.',
    noAnalysisHint:
      'CodeQL en configuration par défaut n’analyse que la branche par défaut, les branches protégées et les pull requests vers elles : choisissez « Sa PR » ou « Branche par défaut », ou ouvrez le fichier SARIF produit par votre CI.',
    accounts: 'Comptes…',
    retry: 'Réessayer',
  },
  sarif: {
    lead: 'Résultats d’une analyse faite ailleurs (CodeQL ou un autre outil, en CI le plus souvent) : utile tant que GitHub Advanced Security n’est pas activé sur le dépôt.',
    open: 'Ouvrir un fichier SARIF…',
    change: 'Autre fichier…',
    pickTitle: 'Fichier SARIF',
    recent: 'Ouverts récemment',
    forget: 'Retirer de la liste',
    close: 'Fermer ce rapport',
    tools: 'Outils : {tools}',
    failed: 'Lecture du fichier SARIF impossible',
  },
  unsupported:
    'Code scanning, Dependabot et secret scanning viennent de GitHub Advanced Security : ce dépôt n’est pas hébergé sur GitHub. Un fichier SARIF peut quand même être ouvert.',
};
