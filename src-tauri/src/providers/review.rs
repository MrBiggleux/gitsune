//! Revue de pull requests : détail d'une PR (fichiers, conversation, fils de discussion) et
//! actions de revue (commentaires, approbation, demande de changements, réponses,
//! résolution). Contrat indépendant de l'hébergeur ; GitHub d'abord (`github_review.rs`).

use gitsune_core::types::{HostedRepo, ProviderKind, UnixTime};
use gitsune_core::Error;
use serde::{Deserialize, Serialize};

use super::{azure_review, github_review, gitlab_review, unsupported, ReviewState, Reviewer};
use crate::accounts::Account;

/// Côté du diff visé par un commentaire de ligne : ancien (ligne supprimée ou contexte
/// d'avant) ou nouveau.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum DiffSide {
    Left,
    #[default]
    Right,
}

/// Fichier modifié par la PR, avec son patch unifié (absent : binaire ou trop gros).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrFile {
    pub path: String,
    pub previous_path: Option<String>,
    /// « added », « modified », « removed », « renamed »…
    pub status: String,
    pub additions: u64,
    pub deletions: u64,
    pub patch: Option<String>,
    /// État « vu » chez l'hébergeur (GitHub) ; `None` : l'hébergeur ne le suit pas, Gitsune
    /// le garde sur la machine.
    #[serde(default)]
    pub viewed: Option<FileViewed>,
}

/// Fichier marqué « vu » par le relecteur, ou modifié depuis (`Dismissed`, comme GitHub).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum FileViewed {
    Viewed,
    Unviewed,
    Dismissed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrComment {
    pub id: String,
    pub author: String,
    pub author_avatar: Option<String>,
    pub body: String,
    pub created_at: UnixTime,
    pub url: Option<String>,
}

/// Fil de discussion attaché à une ligne (ou une plage) d'un fichier.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrThread {
    pub id: String,
    pub path: String,
    /// Ligne visée dans le diff actuel (`None` : fil obsolète, le code a changé).
    pub line: Option<u64>,
    pub start_line: Option<u64>,
    /// Ligne d'origine, quand le fil est obsolète.
    pub original_line: Option<u64>,
    pub side: DiffSide,
    pub outdated: bool,
    pub resolved: bool,
    pub can_resolve: bool,
    pub can_reply: bool,
    pub comments: Vec<PrComment>,
}

/// Événement de la conversation : commentaire général ou revue (avec sa décision).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrEvent {
    pub id: String,
    /// « comment » ou « review ».
    pub kind: String,
    pub author: String,
    pub author_avatar: Option<String>,
    pub body: String,
    /// Décision d'une revue (approuvée, changements demandés, commentée).
    pub state: Option<ReviewState>,
    pub created_at: UnixTime,
    pub url: Option<String>,
}

/// Ce que l'hébergeur permet ici (l'interface masque le reste).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewFeatures {
    pub line_comments: bool,
    pub approve: bool,
    pub request_changes: bool,
    pub resolve_threads: bool,
    /// L'état « vu » des fichiers est tenu par l'hébergeur (GitHub), sinon par Gitsune.
    #[serde(default)]
    pub viewed_sync: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrDetail {
    pub id: String,
    pub number: u64,
    pub title: String,
    pub body: String,
    pub url: String,
    pub author: String,
    pub author_avatar: Option<String>,
    /// « open », « merged », « closed ».
    pub state: String,
    pub draft: bool,
    pub source_branch: String,
    pub target_branch: String,
    /// Commit relu : les commentaires de ligne s'y rattachent.
    pub head_sha: String,
    /// Commit de la branche visée d'où part le diff (vide si inconnu) : sert à calculer
    /// localement le diff d'un fichier que l'hébergeur ne donne pas (trop gros).
    #[serde(default)]
    pub base_sha: String,
    /// Compte connecté, et s'il est l'auteur (pas d'approbation de sa propre PR).
    pub viewer: String,
    pub viewer_is_author: bool,
    pub review: ReviewState,
    pub reviewers: Vec<Reviewer>,
    pub files: Vec<PrFile>,
    /// Liste des fichiers ou fils incomplète (très grosse PR).
    pub truncated: bool,
    /// Diff calculé localement (Azure DevOps) mais commits de la PR absents de la copie :
    /// un fetch les apporte.
    #[serde(default)]
    pub missing_commits: bool,
    /// Commits (cible, tête) dont calculer le diff dans la copie locale, quand l'hébergeur
    /// n'en fournit pas (Azure DevOps) ; lu par la commande, jamais envoyé à l'interface.
    #[serde(skip)]
    pub local_diff: Option<(String, String)>,
    pub events: Vec<PrEvent>,
    pub threads: Vec<PrThread>,
    pub features: ReviewFeatures,
}

/// Commentaire de ligne d'une revue en attente (`start_line` : début d'une plage).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NewReviewComment {
    pub path: String,
    pub line: u64,
    #[serde(default)]
    pub start_line: Option<u64>,
    #[serde(default)]
    pub side: DiffSide,
    /// Numéro de la même ligne de l'autre côté, pour une ligne de contexte (GitLab exige
    /// les deux numéros pour s'y attacher).
    #[serde(default)]
    pub other_line: Option<u64>,
    pub body: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ReviewEvent {
    Comment,
    Approve,
    RequestChanges,
}

/// Revue envoyée d'un bloc : décision, synthèse et commentaires de ligne en attente.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReviewSubmission {
    pub event: ReviewEvent,
    #[serde(default)]
    pub body: String,
    /// Commit relu (`head_sha` du détail) : refusé par l'hébergeur s'il a changé entre-temps.
    pub commit_id: String,
    #[serde(default)]
    pub comments: Vec<NewReviewComment>,
}

pub fn supports_review(provider: ProviderKind) -> bool {
    matches!(
        provider,
        ProviderKind::Github | ProviderKind::Gitlab | ProviderKind::Azure
    )
}

pub async fn pr_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<PrDetail, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_review::pr_detail(client, account, token, hosted, number).await
        }
        ProviderKind::Gitlab => {
            gitlab_review::pr_detail(client, account, token, hosted, number).await
        }
        ProviderKind::Azure => {
            azure_review::pr_detail(client, account, token, hosted, number).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn submit_review(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    review: &ReviewSubmission,
) -> Result<(), Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_review::submit_review(client, account, token, hosted, number, review).await
        }
        ProviderKind::Gitlab => {
            gitlab_review::submit_review(client, account, token, hosted, number, review).await
        }
        ProviderKind::Azure => {
            azure_review::submit_review(client, account, token, hosted, number, review).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn reply_thread(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    thread_id: &str,
    body: &str,
) -> Result<PrComment, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_review::reply_thread(client, account, token, thread_id, body).await
        }
        ProviderKind::Gitlab => {
            gitlab_review::reply_thread(client, account, token, hosted, number, thread_id, body)
                .await
        }
        ProviderKind::Azure => {
            azure_review::reply_thread(client, account, token, hosted, number, thread_id, body)
                .await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn resolve_thread(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    thread_id: &str,
    resolved: bool,
) -> Result<bool, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_review::resolve_thread(client, account, token, thread_id, resolved).await
        }
        ProviderKind::Gitlab => {
            gitlab_review::resolve_thread(
                client, account, token, hosted, number, thread_id, resolved,
            )
            .await
        }
        ProviderKind::Azure => {
            azure_review::resolve_thread(
                client, account, token, hosted, number, thread_id, resolved,
            )
            .await
        }
        other => Err(unsupported(other)),
    }
}

/// Marque un fichier « vu » (ou plus) chez l'hébergeur : GitHub seulement (`pr_id` : son
/// identifiant GraphQL) ; ailleurs, Gitsune garde cet état sur la machine.
pub async fn set_file_viewed(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    pr_id: &str,
    file: &str,
    viewed: bool,
) -> Result<(), Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_review::set_file_viewed(client, account, token, pr_id, file, viewed).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn comment_pr(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<PrEvent, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_review::comment_pr(client, account, token, hosted, number, body).await
        }
        ProviderKind::Gitlab => {
            gitlab_review::comment_pr(client, account, token, hosted, number, body).await
        }
        ProviderKind::Azure => {
            azure_review::comment_pr(client, account, token, hosted, number, body).await
        }
        other => Err(unsupported(other)),
    }
}
