/** Erreurs du moteur, par code (voir crates/gitsune-core/src/error.rs). */
export const errors = {
  unknown: 'Erreur inattendue.',
  withDetail: '{message} ({detail})',
  // Dépôt
  notARepo: '« {subject} » n’est pas un dépôt Git.',
  bareRepo: 'Les dépôts sans copie de travail ne sont pas pris en charge ({subject}).',
  alreadyRepo: '« {subject} » est déjà un dépôt Git.',
  pathNotFound: 'Chemin introuvable : {subject}.',
  // Branches et références
  refNotFound: 'Référence introuvable : {subject}.',
  branchNotFound: 'La branche « {subject} » est introuvable.',
  branchExists: 'La branche « {subject} » existe déjà.',
  invalidRefName: 'Nom invalide : « {subject} ».',
  currentBranch: 'Impossible de supprimer « {subject} » : c’est la branche courante.',
  notMerged: 'La branche « {subject} » n’est pas mergée dans la branche courante.',
  detachedHead: 'HEAD est détachée : extrayez d’abord une branche.',
  unbornHead: 'Le dépôt ne contient encore aucun commit.',
  // Commits et index
  nothingToCommit: 'Rien à commiter : faites d’abord un stage de vos modifications.',
  emptyMessage: 'Le message du commit est vide.',
  noIdentity:
    'Identité Git manquante : renseignez votre nom et votre adresse (user.name, user.email).',
  hunkNotFound: 'Bloc introuvable : le fichier a changé, rafraîchissez l’affichage.',
  branchCheckedOut: 'Branche déjà extraite dans une autre copie de travail ({subject}).',
  worktreeLocked: 'Le worktree « {subject} » est verrouillé : déverrouillez-le d’abord.',
  worktreeHasChanges: 'Le worktree « {subject} » a des modifications non commitées.',
  noLinesSelected: 'Aucune ligne modifiée choisie.',
  linesUnsupported:
    '« {subject} » ne s’indexe pas ligne par ligne (fichier binaire, supprimé ou trop gros) : indexez-le en entier.',
  fileNotInCommit: '« {subject} » n’est pas modifié par ce commit.',
  missingCommits: 'Commits de la pull request absents de votre copie : faites un fetch.',
  nothingToStash: 'Aucune modification à stasher.',
  stashEmpty:
    'Le stash ne contenait aucune des modifications en cours : il a été retiré, et rien n’a été touché dans la copie de travail.',
  // Opérations et conflits
  conflicts: 'Des conflits restent à résoudre.',
  localChangesWouldBeOverwritten:
    'Vos modifications locales seraient écrasées : {subject}. Commitez-les ou remisez-les (stash).',
  dirtyWorktree:
    'Des modifications locales seraient écrasées : faites d’abord un commit ou un stash.',
  operationInProgress: 'Une opération est déjà en cours : terminez-la ou annulez-la.',
  noOperation: 'Aucune opération en cours.',
  unsupportedOperation:
    'Cette opération ({subject}) a été démarrée par un autre outil : terminez-la en ligne de commande.',
  mergeCommit: '{subject} impossible sur un commit de merge.',
  notInHistory:
    'Le commit {subject} n’est pas dans l’historique de la branche courante (en suivant les premiers parents).',
  tooManyCommits:
    'Plus de {subject} commits à réécrire : choisissez un commit plus récent, ou faites un rebase ordinaire.',
  headMoved: 'La branche a changé entre-temps : rouvrez le rebase interactif.',
  notConflicted: '« {subject} » n’est pas en conflit.',
  invalidSide: 'Côté inconnu : {subject}.',
  // Remotes et réseau
  noUpstream: 'La branche « {subject} » ne suit aucune branche distante : faites d’abord un push.',
  upstreamGone: 'La branche suivie « {subject} » n’existe plus sur le serveur.',
  notFastForward:
    '« {subject} » a divergé de la branche locale : le pull en avance rapide seulement (pull.ff=only) ne fusionne ni ne rebase. Choisissez Pull (fusion) ou Pull (rebase).',
  noRemote: 'Aucun remote : ajoutez-en un.',
  ambiguousRemote: 'Plusieurs remotes : choisissez celui à utiliser.',
  dubiousOwnership:
    'Ce dossier appartient à un autre utilisateur : Git refuse de l’ouvrir par sécurité ({subject}).',
  remoteNotFound: 'Remote introuvable : {subject}.',
  remoteExists: 'Le remote {subject} existe déjà.',
  rejected: 'Push refusé par le serveur.',
  rejectedNonFastForward:
    'Refusé : la branche distante contient des commits absents en local (faites d’abord un pull).',
  staleLease:
    'La branche distante a changé depuis le dernier fetch : faites un fetch avant de forcer.',
  authFailed: 'Authentification refusée par {subject} : ajoutez un compte avec un jeton.',
  sshKey:
    'Aucune clé SSH acceptée par {subject} : ajoutez votre clé à l’agent SSH ou associez-la à un compte.',
  sshHostKey:
    'Clé d’hôte SSH de {subject} inconnue ou modifiée : connectez-vous une fois depuis un terminal (`ssh -T git@{subject}`) pour l’enregistrer dans ~/.ssh/known_hosts, après avoir vérifié son empreinte.',
  certificate: 'Certificat refusé ({subject}).',
  network: 'Erreur réseau ({subject}).',
  transportInterrupted:
    'La connexion à {subject} a été coupée pendant le transfert (fin de flux inattendue). C’est souvent passager (réseau, VPN, proxy) : réessayez.',
  destinationExists: 'Le dossier « {subject} » existe déjà et n’est pas vide.',
  // Git Flow, LFS, outils
  flowNotEnabled: 'Git Flow n’est pas activé dans ce dépôt.',
  flowSameBranches: 'Les branches de production et de développement doivent être différentes.',
  flowSupportFinish: 'Une branche de support ne se termine pas.',
  nameRequired: 'Indiquez un nom.',
  invalidPattern: 'Motif invalide : « {subject} ».',
  gitUnavailable: 'Git est introuvable : Git LFS en a besoin (embarqué ou installé).',
  lfsUnavailable: 'Git LFS est introuvable.',
  hookFailed: 'Le hook {subject} a refusé l’opération.',
  hookExists: 'Des hooks différents existent déjà : {subject}.',
  noHooks: 'Aucun hook dans « {subject} ».',
  commandFailed: 'La commande « {subject} » a échoué.',
  terminalNotFound:
    'Aucun terminal trouvé : indiquez sa commande dans les réglages (Git › Terminal).',
  // Clés SSH
  invalidKeyName: 'Nom de clé invalide : « {subject} ».',
  keyExists: 'La clé « {subject} » existe déjà.',
  sshKeyFailed: 'Impossible de créer la clé SSH.',
  signingFailed:
    'Impossible de signer le commit avec {subject}. Vérifiez la clé de signature (paramètres du dépôt › Signature).',
  // Comptes et hébergeurs
  keyringUnavailable: 'Le trousseau du système est indisponible.',
  accountNotFound: 'Compte introuvable : {subject}.',
  missingToken: 'Aucun jeton pour le compte « {subject} » : ajoutez-en un.',
  accountLabelRequired: 'Donnez un nom au compte.',
  accountHostRequired: 'Indiquez l’hôte du serveur Git.',
  emptyComment: 'Le commentaire est vide.',
  ownPullRequest:
    'Vous ne pouvez ni approuver ni demander des changements sur votre propre pull request : commentez-la.',
  azureOrganizationRequired: 'Indiquez l’organisation Azure DevOps.',
  azureOrganizationNotFound:
    'L’organisation Azure DevOps « {subject} » n’existe pas : vérifiez son nom (celui de l’adresse dev.azure.com/…).',
  authModeUnsupported:
    'Ce mode de connexion n’est pas possible ici : Microsoft Entra ID pour dev.azure.com, compte Windows pour un Azure DevOps Server.',
  windowsAuthUnsupported:
    'Le compte Windows intégré n’est disponible que sous Windows : utilisez un jeton personnel (PAT) sur ce système.',
  windowsAuthRejected:
    '{subject} refuse votre compte Windows : vérifiez vos droits sur le serveur, ou utilisez un jeton personnel (PAT).',
  insecureUrl: 'Adresse non chiffrée refusée ({subject}) : le serveur doit être joint en HTTPS.',
  signInExpired:
    'Connexion Microsoft expirée pour « {subject} » : reconnectez le compte (Comptes › Se connecter avec Microsoft).',
  signInDenied: 'Connexion Microsoft refusée (par vous ou par l’administrateur du tenant).',
  signInFailed: 'La connexion Microsoft a échoué.',
  updateFailed: 'La mise à jour a échoué.',
  updateChecksum:
    'Le fichier téléchargé ({subject}) ne correspond pas à celui publié : il n’a pas été installé.',
  updateSignature:
    'La signature de la mise à jour est absente ou invalide : elle n’a pas été installée.',
  executableFile:
    '« {subject} » est un programme : Gitsune ne l’ouvre pas, il peut seulement le montrer dans son dossier.',
  mergeToolNotSet: 'Aucun outil de fusion choisi : Réglages › Git.',
  programNotApproved:
    'Programme non autorisé ({subject}) : acceptez-le dans la confirmation du système, ou changez-le dans les Réglages.',
  superseded: 'Demande remplacée par une plus récente.',
  tokenRejected: 'Jeton refusé par {subject} : il est invalide ou expiré.',
  forbidden: 'Accès refusé par {subject} : les droits du jeton sont insuffisants.',
  providerNotFound:
    'Introuvable chez {subject} : vérifiez l’hôte, l’organisation ou les droits du jeton.',
  invalidUrl: 'Adresse invalide : « {subject} ».',
  ssoRequired:
    'Organisation protégée par SAML ({subject}) : autorisez le jeton pour cette organisation (GitHub › Settings › Tokens › Configure SSO), puis réessayez.',
  rateLimited: 'Limite de requêtes atteinte chez {subject} : réessayez dans quelques minutes.',
  blocked:
    'Adresse locale ou privée refusée ({subject}) : pour un serveur du réseau local, cochez « Serveur du réseau local » dans ses réglages.',
  issueNotFound: '{subject} est introuvable, ou invisible pour ce compte.',
  pullRequestNotFound: 'Pull request {subject} introuvable, ou invisible pour ce compte.',
  deviceCodeExpired: 'Le code de connexion a expiré : recommencez.',
  authorizationDenied: 'Connexion refusée sur la page de GitHub.',
  deviceFlowDisabled: 'Connexion par code indisponible : utilisez un jeton d’accès personnel.',
  providerApi: 'Erreur de l’hébergeur {subject}.',
  timeout: '{subject} ne répond pas (délai dépassé).',
  unsupportedProvider: 'Fonction non prise en charge pour {subject}.',
  missingScope: 'Le jeton n’a pas la portée « {subject} » requise.',
  issuesDisabled:
    'Le suivi des issues est désactivé pour {subject} : activez-le dans les réglages du dépôt chez l’hébergeur.',
  // Génériques
  unsafePath:
    'Chemin non autorisé : {subject} (il doit rester dans la copie de travail, hors de .git).',
  fileTooLarge: 'Fichier trop volumineux pour être modifié ici : {subject}.',
  invalidSarif: 'Fichier SARIF illisible : {subject}',
  downloadTooLarge: 'Téléchargement trop volumineux : {subject}',
  notText: '{subject} n’est pas un fichier texte.',
  noRelease:
    'Aucune version publiée dans « {subject} » : il faut un tag vX.Y.Z (ou choisissez le canal continu).',
  sourceUnavailable:
    'Dossier source inaccessible : {subject}. La dernière copie locale reste utilisée.',
  foreignPath: '« {subject} » existe déjà et n’a pas été créé par Gitsune : il n’est pas touché.',
  locallyModified:
    '« {subject} » a été modifié depuis son déploiement : choisissez d’abord la version à garder.',
  managedBlock:
    'Balises de bloc géré mal formées dans « {subject} » (<!-- gitsune:begin … --> sans fin…) : corrigez-les à la main.',
  hooksPathInUse:
    'core.hooksPath pointe déjà vers « {subject} » : retirez ce réglage (Paramètres du dépôt › Hooks) ou déployez les hooks en mode partagé.',
  invalidSkillName:
    'Nom de skill refusé : « {subject} » (lettres minuscules, chiffres et tirets, 64 caractères au plus).',
  sourceSkill:
    'Cette skill vient de la source partagée « {subject} » : modifiez-la dans la source.',
  sourceHooks:
    'Ces hooks viennent de la source partagée « {subject} » : modifiez-les dans la source.',
  aiKeyMissing: 'Aucune clé d’API pour {subject} : ajoutez-la dans Réglages › IA.',
  aiKeyRejected: 'Clé d’API refusée par {subject} : vérifiez-la dans Réglages › IA.',
  aiBusy: '{subject} est saturé ou la limite de requêtes est atteinte : réessayez dans un instant.',
  aiRefused: 'Le modèle a refusé de répondre ({subject}).',
  aiServerUnreachable:
    'Le serveur de modèles local ne répond pas à « {subject} » : démarrez-le (LM Studio : Developer › Start Server ; Ollama : lancez l’application) ou corrigez l’adresse dans Réglages › IA.',
  aiModelMissing:
    'Modèle « {subject} » introuvable : choisissez-en un autre dans Réglages › IA (serveur local : téléchargez-le ou chargez-le).',
  aiContextExceeded:
    'La demande dépasse la fenêtre de contexte de {subject} : envoyez moins de modifications, ou augmentez-la dans le serveur local (LM Studio : Context Length ; Ollama : num_ctx).',
  aiProvider: 'Erreur du service d’IA {subject}.',
  aiDisabled:
    'Fonctions IA désactivées sur ce poste par la règle {subject} (posée par votre administrateur ; `local` ne permet que le modèle local, sans agents de code).',
  agentTasksDenied:
    'GitHub refuse l’accès aux tâches de l’agent Copilot ({subject}) : il faut un jeton à granularité fine (ou d’application GitHub) avec la permission « Agent tasks », un abonnement Copilot qui inclut l’agent cloud, et l’agent activé pour ce dépôt.',
  claudeMissing:
    'Claude Code est introuvable : installez la CLI `claude` (claude.ai/code), connectez-la avec `claude auth login`, puis réessayez.',
  copilotMissing:
    'GitHub Copilot CLI est introuvable : installez-la (voir Réglages › IA), puis relancez Gitsune.',
  copilotLogin:
    'GitHub Copilot CLI n’est pas connectée à votre compte : utilisez « Se connecter » dans Réglages › IA, ou lancez `copilot login` dans un terminal.',
  locked: 'Le dépôt est verrouillé par un autre programme (fichier .lock).',
  alreadyExists: 'Existe déjà.',
  notFound: 'Introuvable.',
  io: 'Erreur d’entrée-sortie.',
  task: 'Tâche interrompue.',
  git: 'Erreur Git.',
};
