//! Erreurs du moteur. Plutôt qu'un message dans une langue donnée, une erreur porte un
//! code stable que l'interface traduit (français, anglais, serbe), le sujet concerné
//! (branche, chemin, hôte…) et un détail technique éventuel (message de libgit2, HTTP…).
//! Sérialisée telle quelle pour Tauri : `{ code, subject?, detail? }`.

use std::fmt;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    /* Dépôt */
    NotARepo,
    BareRepo,
    AlreadyRepo,
    PathNotFound,
    /* Références et branches */
    RefNotFound,
    BranchNotFound,
    BranchExists,
    InvalidRefName,
    CurrentBranch,
    NotMerged,
    DetachedHead,
    UnbornHead,
    /* Index et commits */
    NothingToCommit,
    EmptyMessage,
    NoIdentity,
    HunkNotFound,
    NoLinesSelected,
    BranchCheckedOut,
    WorktreeLocked,
    WorktreeHasChanges,
    LinesUnsupported,
    FileNotInCommit,
    /// Commits d'une pull request absents de la copie (un fetch les apporte).
    MissingCommits,
    NothingToStash,
    /// Stash créé sans aucun des changements montrés par l'état : retiré, rien touché.
    StashEmpty,
    /// Signature du commit impossible (gpg, ssh-keygen) ; `subject` : le programme,
    /// `detail` : sa sortie d'erreur.
    SigningFailed,
    /* Opérations et conflits */
    Conflicts,
    /// Modifications locales (index ou copie de travail) que l'opération écraserait : rien
    /// n'est fait ; `subject` : les fichiers concernés, séparés par des virgules.
    LocalChangesWouldBeOverwritten,
    DirtyWorktree,
    DubiousOwnership,
    OperationInProgress,
    NoOperation,
    UnsupportedOperation,
    MergeCommit,
    /// Commit hors de l'historique de la branche courante (rebase interactif).
    NotInHistory,
    /// La branche a bougé depuis la préparation d'une opération (rebase interactif).
    HeadMoved,
    /// Trop de commits pour un rebase interactif (`subject` : le maximum).
    TooManyCommits,
    NotConflicted,
    InvalidSide,
    /* Remotes et réseau */
    NoUpstream,
    UpstreamGone,
    /// Pull en avance rapide seulement (`pull.ff=only`) alors que les branches ont divergé ;
    /// `subject` : la branche suivie.
    NotFastForward,
    NoRemote,
    AmbiguousRemote,
    RemoteNotFound,
    RemoteExists,
    Rejected,
    RejectedNonFastForward,
    StaleLease,
    AuthFailed,
    SshKey,
    /// Clé d'hôte SSH absente de `~/.ssh/known_hosts`, ou différente de celle qui y est
    /// notée ; `subject` : l'hôte.
    SshHostKey,
    Certificate,
    Network,
    /// Connexion coupée pendant un transfert (fin de flux inattendue, connexion
    /// réinitialisée) : souvent passager ; `subject` : l'hôte.
    TransportInterrupted,
    DestinationExists,
    /* Git Flow, LFS, outils */
    FlowNotEnabled,
    FlowSameBranches,
    FlowSupportFinish,
    NameRequired,
    InvalidPattern,
    GitUnavailable,
    LfsUnavailable,
    CommandFailed,
    TerminalNotFound,
    /* Hooks */
    HookFailed,
    HookExists,
    NoHooks,
    /* Clés SSH */
    InvalidKeyName,
    KeyExists,
    SshKeyFailed,
    /* Comptes, trousseau, hébergeurs */
    KeyringUnavailable,
    AccountNotFound,
    MissingToken,
    AccountLabelRequired,
    AccountHostRequired,
    AzureOrganizationRequired,
    /// Organisation Azure DevOps inexistante (ou mal orthographiée).
    AzureOrganizationNotFound,
    /// Mode de connexion impossible pour cet hôte (Entra ID sur un serveur local, compte
    /// Windows sur dev.azure.com) ; `subject` : le mode.
    AuthModeUnsupported,
    /// Compte Windows intégré demandé ailleurs que sous Windows.
    WindowsAuthUnsupported,
    /// Le serveur refuse le compte Windows de la session ; `subject` : l'hôte.
    WindowsAuthRejected,
    /// Adresse en clair (HTTP) refusée pour s'authentifier ; `subject` : l'adresse.
    InsecureUrl,
    /// Fichier exécutable (programme, script, raccourci) : jamais ouvert depuis Gitsune,
    /// seulement montré dans son dossier ; `subject` : le chemin.
    ExecutableFile,
    /// Aucun outil de fusion choisi (Réglages › Git).
    MergeToolNotSet,
    /// Programme non autorisé dans la confirmation du système ; `subject` : le programme.
    ProgramNotApproved,
    /// Demande abandonnée : une plus récente l'a remplacée (détail d'un autre commit
    /// sélectionné entre-temps) ; jamais montrée.
    Superseded,
    /// Mise à jour impossible (manifeste illisible, téléchargement, lancement) ; `detail`.
    UpdateFailed,
    /// Installateur téléchargé dont la taille ou l'empreinte SHA-256 ne correspond pas au
    /// manifeste ; `subject` : le fichier.
    UpdateChecksum,
    /// Signature de l'installateur absente ou invalide (clé publique de Gitsune).
    UpdateSignature,
    /// Connexion Microsoft expirée (code non saisi à temps, session révoquée) : se
    /// reconnecter ; `subject` : le compte.
    SignInExpired,
    /// Connexion Microsoft refusée par l'utilisateur ou l'administrateur.
    SignInDenied,
    /// Échec de la connexion Microsoft ; `detail` : la réponse du service.
    SignInFailed,
    /// Commentaire de revue (ou réponse) vide.
    EmptyComment,
    /// Approbation ou demande de changements sur sa propre pull request.
    OwnPullRequest,
    TokenRejected,
    Forbidden,
    ProviderNotFound,
    ProviderApi,
    Timeout,
    UnsupportedProvider,
    /// Le jeton n'a pas la portée (scope) requise ; `subject` : la portée, ex. `read:project`.
    MissingScope,
    /// Le suivi des issues est désactivé pour ce dépôt chez l'hébergeur ; `subject` : le dépôt.
    IssuesDisabled,
    /// Organisation GitHub protégée par SAML : le jeton doit y être autorisé ; `subject` :
    /// l'hôte, `detail` : l'adresse d'autorisation donnée par GitHub.
    SsoRequired,
    /// Limite de débit de l'hébergeur atteinte, même après les reprises ; `subject` : l'hôte,
    /// `detail` : le statut et le moment où réessayer (`retry-after`, `reset`).
    RateLimited,
    /// Adresse locale ou privée refusée (protection du client HTTP du kit) ; `subject` : l'hôte.
    /// Pour un serveur Jira du réseau local, cocher l'option du site.
    Blocked,
    /// Adresse web invalide (site Jira, hôte GitHub…) ; `subject` : l'adresse.
    InvalidUrl,
    /// Issue (ou ticket Jira) inexistante ou invisible pour ce compte ; `subject` :
    /// `propriétaire/dépôt#42` ou la clé du ticket.
    IssueNotFound,
    /// Pull request inexistante ou invisible pour ce compte ; `subject` : `propriétaire/dépôt#42`.
    PullRequestNotFound,
    /// Connexion par code GitHub : code expiré avant l'autorisation ; recommencer.
    DeviceCodeExpired,
    /// Connexion par code GitHub refusée sur la page de GitHub.
    AuthorizationDenied,
    /// Connexion par code indisponible : application OAuth de Gitsune non configurée, ou
    /// device flow désactivé dans ses réglages chez GitHub ; `subject` : l'identifiant client.
    DeviceFlowDisabled,
    /* Fichiers du dépôt (édition dans Gitsune) */
    /// Chemin hors de la copie de travail, dans `.git`, ou absolu ; `subject` : le chemin.
    UnsafePath,
    /// Fichier trop volumineux pour être édité ; `subject` : le chemin.
    FileTooLarge,
    /// Fichier SARIF illisible (pas du JSON, pas de liste `runs`, autre extension) ;
    /// `subject` : le fichier, `detail` : la cause.
    InvalidSarif,
    /// Téléchargement plus gros que la limite de Gitsune (artefact de GitHub Actions) ;
    /// `subject` : ce qui était lu, `detail` : la limite en octets.
    DownloadTooLarge,
    /// Fichier binaire (pas du texte UTF-8) ; `subject` : le chemin.
    NotText,
    /* Sources partagées (hooks, skills) */
    /// Source Git en canal « stable » sans tag de version `vX.Y.Z` ; `subject` : la source.
    NoRelease,
    /// Dossier source inaccessible (partage hors ligne, chemin supprimé) ; `subject` : le chemin.
    SourceUnavailable,
    /// Chemin déjà présent dans le dépôt, que Gitsune n'a pas créé ; `subject` : le chemin.
    ForeignPath,
    /// Fichier modifié depuis son déploiement (conflit à résoudre) ; `subject` : le chemin.
    LocallyModified,
    /// Balises de bloc géré mal formées (début sans fin…) ; `subject` : le fichier.
    ManagedBlock,
    /// `core.hooksPath` du dépôt pointe déjà vers un autre dossier ; `subject` : sa valeur.
    HooksPathInUse,
    /// Hooks globaux fournis par une source partagée : à modifier dans la source ;
    /// `subject` : la source.
    SourceHooks,
    /// Nom de skill refusé (lettres, chiffres, `.`, `_`, `-`) ; `subject` : le nom.
    InvalidSkillName,
    /// Skill déployée par une source partagée : à modifier dans la source ; `subject` : la
    /// source.
    SourceSkill,
    /* Aides IA */
    /// Aucune clé d'API pour ce fournisseur ; `subject` : le fournisseur (« Claude »).
    AiKeyMissing,
    /// Clé d'API refusée (absente, révoquée) ; `subject` : le fournisseur.
    AiKeyRejected,
    /// Service saturé ou limite de requêtes atteinte : réessayer plus tard ; `subject` : le
    /// fournisseur.
    AiBusy,
    /// Le modèle a refusé de répondre ; `subject` : la catégorie donnée par le service.
    AiRefused,
    /// Serveur de modèles local injoignable (LM Studio, Ollama… arrêté) ou adresse invalide ;
    /// `subject` : son adresse.
    AiServerUnreachable,
    /// Modèle inconnu du service, ou absent du serveur local (ni téléchargé ni chargé) ;
    /// `subject` : le modèle.
    AiModelMissing,
    /// Demande plus longue que la fenêtre de contexte du modèle ; `subject` : le modèle.
    AiContextExceeded,
    /// Autre erreur du service d'IA, ou réponse illisible ; `subject` : l'hôte ou le
    /// fournisseur, `detail` : le statut et le message du service.
    AiProvider,
    /// Fonctions IA coupées par la règle du poste (`GITSUNE_AI=off`, ou `local` pour une demande
    /// qui sort du poste) ; `subject` : la variable.
    AiDisabled,
    /// API des tâches de l'agent cloud de Copilot refusée (jeton, permission « Agent tasks »,
    /// agent non activé) ; `subject` : l'hôte, `detail` : le message de GitHub.
    AgentTasksDenied,
    /// Claude Code (CLI `claude`) introuvable.
    ClaudeMissing,
    /// GitHub Copilot CLI introuvable (non installée, ou hors du PATH).
    CopilotMissing,
    /// GitHub Copilot CLI sans connexion valide (`copilot login`).
    CopilotLogin,
    /* Génériques */
    Locked,
    AlreadyExists,
    NotFound,
    Io,
    Task,
    Git,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Error {
    pub code: ErrorCode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

pub type Result<T, E = Error> = std::result::Result<T, E>;

impl Error {
    pub fn new(code: ErrorCode) -> Self {
        Self {
            code,
            subject: None,
            detail: None,
        }
    }

    pub fn subject(mut self, subject: impl Into<String>) -> Self {
        self.subject = Some(subject.into());
        self
    }

    pub fn detail(mut self, detail: impl fmt::Display) -> Self {
        let text = detail.to_string();
        if !text.trim().is_empty() {
            self.detail = Some(text.trim().to_string());
        }
        self
    }
}

impl From<ErrorCode> for Error {
    fn from(code: ErrorCode) -> Self {
        Self::new(code)
    }
}

impl From<git2::Error> for Error {
    fn from(e: git2::Error) -> Self {
        use git2::{ErrorClass as C, ErrorCode as G};
        let code = match e.code() {
            G::Auth => ErrorCode::AuthFailed,
            G::Certificate => ErrorCode::Certificate,
            _ if is_interrupted(e.message()) => ErrorCode::TransportInterrupted,
            G::NotFound => ErrorCode::NotFound,
            G::Exists => ErrorCode::AlreadyExists,
            G::Conflict | G::Uncommitted | G::Modified => ErrorCode::DirtyWorktree,
            G::NotFastForward => ErrorCode::RejectedNonFastForward,
            G::UnbornBranch => ErrorCode::UnbornHead,
            G::Locked => ErrorCode::Locked,
            G::InvalidSpec => ErrorCode::InvalidRefName,
            G::Timeout => ErrorCode::Timeout,
            // Délai réseau dépassé côté SSH (libssh2) : « Timed out waiting on socket ».
            _ if e.message().to_ascii_lowercase().contains("timed out") => ErrorCode::Timeout,
            G::Owner => ErrorCode::DubiousOwnership,
            _ => match e.class() {
                C::Net | C::Ssh | C::Http | C::Ssl => ErrorCode::Network,
                C::Os => ErrorCode::Io,
                _ => ErrorCode::Git,
            },
        };
        Error::new(code).detail(e.message())
    }
}

/// Message d'une coupure de transfert (« early EOF », « unexpected EOF », connexion
/// réinitialisée, flux SSL fermé…) : le serveur, un proxy ou le réseau a interrompu
/// l'échange. Une nouvelle tentative suffit le plus souvent.
pub fn is_interrupted(message: &str) -> bool {
    let m = message.to_ascii_lowercase();
    [
        "eof",
        "end of file",
        "connection reset",
        "connection was reset",
        "connection closed",
        "connection aborted",
        "broken pipe",
        "unexpected disconnect",
        "remote end hung up",
        "failed to receive",
        "error receiving data",
        "socket closed",
    ]
    .iter()
    .any(|p| m.contains(p))
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::new(ErrorCode::Io).detail(e)
    }
}

impl std::error::Error for Error {}

/// Message français, pour les journaux et les tests (l'interface traduit le code).
impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = self.subject.as_deref().unwrap_or("");
        let message = match self.code {
            ErrorCode::NotARepo => format!("« {s} » n'est pas un dépôt Git"),
            ErrorCode::BareRepo => "dépôt sans copie de travail non pris en charge".into(),
            ErrorCode::AlreadyRepo => format!("« {s} » est déjà un dépôt Git"),
            ErrorCode::PathNotFound => format!("chemin introuvable « {s} »"),
            ErrorCode::RefNotFound => format!("référence introuvable « {s} »"),
            ErrorCode::BranchNotFound => format!("branche introuvable « {s} »"),
            ErrorCode::BranchExists => format!("la branche « {s} » existe déjà"),
            ErrorCode::InvalidRefName => format!("nom invalide « {s} »"),
            ErrorCode::CurrentBranch => format!("« {s} » est la branche courante"),
            ErrorCode::NotMerged => format!("la branche « {s} » n'est pas fusionnée"),
            ErrorCode::DetachedHead => "HEAD est détachée".into(),
            ErrorCode::UnbornHead => "le dépôt ne contient encore aucun commit".into(),
            ErrorCode::NothingToCommit => "rien à valider".into(),
            ErrorCode::EmptyMessage => "message de commit vide".into(),
            ErrorCode::NoIdentity => "identité Git manquante (user.name, user.email)".into(),
            ErrorCode::HunkNotFound => "bloc introuvable, le fichier a changé".into(),
            ErrorCode::NoLinesSelected => "aucune ligne modifiée choisie".into(),
            ErrorCode::BranchCheckedOut => format!("branche déjà extraite dans un worktree ({s})"),
            ErrorCode::WorktreeLocked => format!("le worktree « {s} » est verrouillé"),
            ErrorCode::WorktreeHasChanges => {
                format!("le worktree « {s} » a des modifications non commitées")
            }
            ErrorCode::LinesUnsupported => {
                format!("« {s} » ne s'indexe pas ligne par ligne (binaire, supprimé ou trop gros)")
            }
            ErrorCode::FileNotInCommit => format!("« {s} » n'est pas modifié par ce commit"),
            ErrorCode::MissingCommits => {
                "commits de la pull request absents de la copie (fetch nécessaire)".into()
            }
            ErrorCode::NothingToStash => "aucune modification à remiser".into(),
            ErrorCode::StashEmpty => {
                "le stash ne contenait aucune des modifications : retiré, rien n'a été touché"
                    .into()
            }
            ErrorCode::SigningFailed => format!("signature du commit impossible avec « {s} »"),
            ErrorCode::Conflicts => "des conflits restent à résoudre".into(),
            ErrorCode::DirtyWorktree => "des modifications locales seraient écrasées".into(),
            ErrorCode::LocalChangesWouldBeOverwritten => {
                format!("vos modifications locales seraient écrasées : {s}")
            }
            ErrorCode::OperationInProgress => "une opération est déjà en cours".into(),
            ErrorCode::NoOperation => "aucune opération en cours".into(),
            ErrorCode::UnsupportedOperation => {
                format!("opération « {s} » à terminer en ligne de commande")
            }
            ErrorCode::MergeCommit => format!("{s} impossible sur un commit de fusion"),
            ErrorCode::NotInHistory => {
                format!("{s} n'est pas dans l'historique de la branche courante")
            }
            ErrorCode::HeadMoved => "la branche a changé depuis la préparation".into(),
            ErrorCode::TooManyCommits => format!("plus de {s} commits"),
            ErrorCode::NotConflicted => format!("« {s} » n'est pas en conflit"),
            ErrorCode::InvalidSide => format!("côté inconnu « {s} »"),
            ErrorCode::NoUpstream => format!("la branche « {s} » ne suit aucune branche distante"),
            ErrorCode::UpstreamGone => format!("la branche suivie « {s} » n'existe plus"),
            ErrorCode::NotFastForward => {
                format!("« {s} » a divergé : avance rapide impossible (pull.ff=only)")
            }
            ErrorCode::NoRemote => "aucun remote".into(),
            ErrorCode::AmbiguousRemote => "plusieurs remotes : choisissez-en un".into(),
            ErrorCode::RemoteNotFound => format!("remote introuvable « {s} »"),
            ErrorCode::RemoteExists => format!("le remote « {s} » existe déjà"),
            ErrorCode::Rejected => "poussée refusée par le serveur".into(),
            ErrorCode::RejectedNonFastForward => {
                "refusé : la branche distante a des commits absents en local".into()
            }
            ErrorCode::StaleLease => "la branche distante a changé depuis la récupération".into(),
            ErrorCode::AuthFailed => format!("authentification refusée par « {s} »"),
            ErrorCode::SshKey => format!("aucune clé SSH acceptée par « {s} »"),
            ErrorCode::SshHostKey => {
                format!("clé d'hôte SSH de « {s} » inconnue ou modifiée (known_hosts)")
            }
            ErrorCode::Certificate => "certificat refusé".into(),
            ErrorCode::Network => "erreur réseau".into(),
            ErrorCode::TransportInterrupted => {
                format!("connexion à « {s} » interrompue pendant le transfert")
            }
            ErrorCode::DestinationExists => format!("le dossier « {s} » existe et n'est pas vide"),
            ErrorCode::FlowNotEnabled => "Git Flow n'est pas activé".into(),
            ErrorCode::FlowSameBranches => {
                "branches de production et de développement identiques".into()
            }
            ErrorCode::FlowSupportFinish => "une branche de support ne se termine pas".into(),
            ErrorCode::NameRequired => "nom requis".into(),
            ErrorCode::InvalidPattern => format!("motif invalide « {s} »"),
            ErrorCode::GitUnavailable => "Git introuvable".into(),
            ErrorCode::LfsUnavailable => "Git LFS introuvable".into(),
            ErrorCode::CommandFailed => format!("la commande « {s} » a échoué"),
            ErrorCode::TerminalNotFound => "aucun terminal trouvé".into(),
            ErrorCode::InvalidKeyName => format!("nom de clé invalide « {s} »"),
            ErrorCode::KeyExists => format!("la clé « {s} » existe déjà"),
            ErrorCode::SshKeyFailed => "création de la clé SSH impossible".into(),
            ErrorCode::KeyringUnavailable => "trousseau du système indisponible".into(),
            ErrorCode::AccountNotFound => format!("compte introuvable « {s} »"),
            ErrorCode::MissingToken => format!("aucun jeton pour le compte « {s} »"),
            ErrorCode::AccountLabelRequired => "nom du compte requis".into(),
            ErrorCode::AccountHostRequired => "hôte du serveur requis".into(),
            ErrorCode::AzureOrganizationRequired => "organisation Azure DevOps requise".into(),
            ErrorCode::EmptyComment => "commentaire vide".into(),
            ErrorCode::OwnPullRequest => {
                "impossible d'approuver ou de refuser sa propre pull request".into()
            }
            ErrorCode::AzureOrganizationNotFound => {
                format!("organisation Azure DevOps « {s} » introuvable")
            }
            ErrorCode::AuthModeUnsupported => {
                format!("mode de connexion « {s} » impossible pour ce serveur")
            }
            ErrorCode::WindowsAuthUnsupported => {
                "le compte Windows intégré n'est disponible que sous Windows".into()
            }
            ErrorCode::WindowsAuthRejected => {
                format!("compte Windows de la session refusé par « {s} »")
            }
            ErrorCode::InsecureUrl => format!("adresse non chiffrée refusée « {s} »"),
            ErrorCode::SignInExpired => {
                format!("connexion Microsoft expirée pour « {s} » : reconnectez-vous")
            }
            ErrorCode::SignInDenied => "connexion Microsoft refusée".into(),
            ErrorCode::UpdateFailed => "mise à jour impossible".into(),
            ErrorCode::ExecutableFile => format!("« {s} » est un programme : non ouvert"),
            ErrorCode::MergeToolNotSet => "aucun outil de fusion choisi".into(),
            ErrorCode::ProgramNotApproved => format!("programme non autorisé « {s} »"),
            ErrorCode::Superseded => "demande remplacée par une plus récente".into(),
            ErrorCode::UpdateChecksum => format!("empreinte incorrecte pour « {s} »"),
            ErrorCode::UpdateSignature => "signature de la mise à jour invalide".into(),
            ErrorCode::SignInFailed => "échec de la connexion Microsoft".into(),
            ErrorCode::TokenRejected => format!("jeton refusé par « {s} »"),
            ErrorCode::Forbidden => format!("accès refusé par « {s} »"),
            ErrorCode::ProviderNotFound => format!("introuvable chez « {s} »"),
            ErrorCode::ProviderApi => format!("erreur de l'hébergeur « {s} »"),
            ErrorCode::Timeout => "délai dépassé".into(),
            ErrorCode::UnsupportedProvider => format!("non pris en charge pour « {s} »"),
            ErrorCode::MissingScope => format!("portée « {s} » absente du jeton"),
            ErrorCode::IssuesDisabled => format!("suivi des issues désactivé pour « {s} »"),
            ErrorCode::SsoRequired => format!("autorisation SSO du jeton requise par « {s} »"),
            ErrorCode::RateLimited => format!("limite de débit atteinte chez « {s} »"),
            ErrorCode::Blocked => format!("adresse locale ou privée refusée « {s} »"),
            ErrorCode::InvalidUrl => format!("adresse invalide « {s} »"),
            ErrorCode::IssueNotFound => format!("issue introuvable « {s} »"),
            ErrorCode::PullRequestNotFound => format!("pull request introuvable « {s} »"),
            ErrorCode::DeviceCodeExpired => "code de connexion expiré".into(),
            ErrorCode::AuthorizationDenied => "connexion refusée sur la page de GitHub".into(),
            ErrorCode::DeviceFlowDisabled => "connexion par code indisponible".into(),
            ErrorCode::UnsafePath => format!("chemin non autorisé « {s} »"),
            ErrorCode::FileTooLarge => format!("fichier trop volumineux « {s} »"),
            ErrorCode::InvalidSarif => format!("fichier SARIF illisible « {s} »"),
            ErrorCode::DownloadTooLarge => format!("téléchargement trop volumineux « {s} »"),
            ErrorCode::NotText => format!("« {s} » n'est pas un fichier texte"),
            ErrorCode::NoRelease => format!("aucune version (tag vX.Y.Z) dans « {s} »"),
            ErrorCode::SourceUnavailable => format!("dossier source inaccessible « {s} »"),
            ErrorCode::ForeignPath => {
                format!("« {s} » existe déjà et n'a pas été créé par Gitsune")
            }
            ErrorCode::LocallyModified => format!("« {s} » a été modifié depuis son déploiement"),
            ErrorCode::ManagedBlock => format!("balises de bloc géré mal formées dans « {s} »"),
            ErrorCode::HooksPathInUse => format!("core.hooksPath pointe déjà vers « {s} »"),
            ErrorCode::SourceHooks => format!("hooks fournis par la source « {s} »"),
            ErrorCode::InvalidSkillName => format!("nom de skill refusé : « {s} »"),
            ErrorCode::SourceSkill => format!("skill fournie par la source « {s} »"),
            ErrorCode::AiKeyMissing => format!("aucune clé d'API pour {s}"),
            ErrorCode::AiKeyRejected => format!("clé d'API refusée par {s}"),
            ErrorCode::AiBusy => format!("{s} saturé ou limite de requêtes atteinte"),
            ErrorCode::AiRefused => format!("le modèle a refusé de répondre ({s})"),
            ErrorCode::AiServerUnreachable => format!("serveur de modèles injoignable : {s}"),
            ErrorCode::AiModelMissing => format!("modèle introuvable : {s}"),
            ErrorCode::AiContextExceeded => format!("demande trop longue pour le contexte de {s}"),
            ErrorCode::AiProvider => format!("erreur du service d'IA « {s} »"),
            ErrorCode::AiDisabled => format!("fonctions IA désactivées sur ce poste ({s})"),
            ErrorCode::AgentTasksDenied => format!("tâches de l'agent Copilot refusées par {s}"),
            ErrorCode::ClaudeMissing => "Claude Code (CLI claude) introuvable".to_string(),
            ErrorCode::CopilotMissing => "GitHub Copilot CLI introuvable".to_string(),
            ErrorCode::CopilotLogin => "GitHub Copilot CLI n'est pas connecté".to_string(),
            ErrorCode::Locked => "dépôt verrouillé (fichier .lock)".into(),
            ErrorCode::AlreadyExists => "existe déjà".into(),
            ErrorCode::HookFailed => format!("le hook « {s} » a refusé l'opération"),
            ErrorCode::HookExists => format!("hooks déjà présents et différents : {s}"),
            ErrorCode::NoHooks => format!("aucun hook dans « {s} »"),
            ErrorCode::DubiousOwnership => {
                format!("dossier « {s} » appartenant à un autre utilisateur (safe.directory)")
            }
            ErrorCode::NotFound => "introuvable".into(),
            ErrorCode::Io => "erreur d'entrée-sortie".into(),
            ErrorCode::Task => "tâche interrompue".into(),
            ErrorCode::Git => "erreur Git".into(),
        };
        f.write_str(&message)?;
        if let Some(detail) = &self.detail {
            write!(f, " : {detail}")?;
        }
        Ok(())
    }
}

/// Sortie anticipée : `bail!(Code)` ou `bail!(Code, sujet)`.
#[macro_export]
macro_rules! bail {
    ($code:ident) => {
        return Err($crate::error::Error::new($crate::error::ErrorCode::$code))
    };
    ($code:ident, $subject:expr) => {
        return Err($crate::error::Error::new($crate::error::ErrorCode::$code).subject($subject))
    };
}

/// Construit une erreur : `err!(Code)` ou `err!(Code, sujet)`.
#[macro_export]
macro_rules! err {
    ($code:ident) => {
        $crate::error::Error::new($crate::error::ErrorCode::$code)
    };
    ($code:ident, $subject:expr) => {
        $crate::error::Error::new($crate::error::ErrorCode::$code).subject($subject)
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialisation() {
        let e = Error::new(ErrorCode::BranchExists).subject("main");
        assert_eq!(
            serde_json::to_value(&e).unwrap(),
            serde_json::json!({"code": "branchExists", "subject": "main"})
        );
        let e: Error = git2::Error::from_str("boom").into();
        assert_eq!(e.code, ErrorCode::Git);
        assert_eq!(e.detail.as_deref(), Some("boom"));
        assert_eq!(
            serde_json::to_value(Error::new(ErrorCode::RejectedNonFastForward)).unwrap()["code"],
            "rejectedNonFastForward"
        );
        // Délai SSH dépassé (libssh2) : « délai dépassé », pas une erreur réseau vague.
        let e: Error = git2::Error::new(
            git2::ErrorCode::GenericError,
            git2::ErrorClass::Ssh,
            "failed to start SSH session: Timed out waiting on socket",
        )
        .into();
        assert_eq!(e.code, ErrorCode::Timeout);
    }
}
