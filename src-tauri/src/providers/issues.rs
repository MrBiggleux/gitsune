//! Issues et projets (tableaux) d'un dépôt hébergé. Seul GitHub (Issues, Projects v2) est
//! pris en charge pour l'instant ; les autres hébergeurs répondent `supported: false`. Les
//! fonctions de ce module aiguillent selon l'hébergeur : Azure Boards ou les issues GitLab
//! s'ajouteront ici, avec leur propre module.

use gitsune_core::types::{HostedRepo, ProviderKind, UnixTime};
use gitsune_core::Error;
use serde::{Deserialize, Serialize};

use super::{github_issues, unsupported, PrFilter};
use crate::accounts::Account;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueUser {
    pub login: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueLabel {
    pub name: String,
    /// Couleur de l'hébergeur, en hexadécimal sans `#` (donnée, pas une couleur du thème).
    pub color: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum IssueState {
    #[default]
    Open,
    Closed,
}

/// Raison de la fermeture (ou de la réouverture) d'une issue.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum IssueStateReason {
    Completed,
    NotPlanned,
    Reopened,
    Duplicate,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    /// Identifiant global (nœud GraphQL) : sert à l'ajout à un projet.
    pub id: String,
    pub number: u64,
    pub title: String,
    pub state: IssueState,
    pub state_reason: Option<IssueStateReason>,
    pub author: Option<IssueUser>,
    pub labels: Vec<IssueLabel>,
    pub assignees: Vec<IssueUser>,
    pub comments: u64,
    pub milestone: Option<String>,
    pub url: String,
    pub created_at: UnixTime,
    pub updated_at: UnixTime,
    pub closed_at: Option<UnixTime>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueComment {
    pub id: String,
    pub author: Option<IssueUser>,
    pub body: String,
    pub url: String,
    pub created_at: UnixTime,
}

/// Pull request liée à une issue (qui la mentionne ou la fermera).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LinkedPullRequest {
    pub number: u64,
    pub title: String,
    pub url: String,
    /// « open », « merged », « closed ».
    pub state: String,
}

/// Place d'une issue dans un projet : l'élément et sa colonne (option du champ « Status »).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueProjectItem {
    pub item_id: String,
    pub project_id: String,
    pub project_number: u64,
    pub project_title: String,
    pub project_url: String,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueDetail {
    pub issue: Issue,
    pub body: String,
    pub comments: Vec<IssueComment>,
    pub linked_pull_requests: Vec<LinkedPullRequest>,
    pub projects: Vec<IssueProjectItem>,
    /// Projets illisibles (portée `read:project` absente…) : le reste du détail est là.
    pub projects_error: Option<Error>,
}

/// Issues à lister : état, étiquettes (toutes requises), filtres « moi », texte libre.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct IssueQuery {
    pub state: PrFilter,
    pub labels: Vec<String>,
    pub assigned_to_me: bool,
    pub created_by_me: bool,
    pub search: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueList {
    /// L'hébergeur du remote gère les issues (et un compte y est associé).
    pub supported: bool,
    pub hosted: Option<HostedRepo>,
    pub account_id: Option<String>,
    /// Identifiant du compte chez l'hébergeur (« Assignées à moi »).
    pub viewer: Option<String>,
    pub items: Vec<Issue>,
    /// Nombre total de résultats (la liste est limitée aux plus récents).
    pub total: u64,
    pub error: Option<Error>,
}

/// Choix possibles pour les sélecteurs : étiquettes du dépôt et personnes assignables.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueMeta {
    pub labels: Vec<IssueLabel>,
    pub assignees: Vec<IssueUser>,
    pub viewer: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct NewIssue {
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
}

/// Modification d'une issue : seuls les champs présents changent.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct IssueUpdate {
    pub title: Option<String>,
    pub body: Option<String>,
    pub state: Option<IssueState>,
    pub state_reason: Option<IssueStateReason>,
    pub labels: Option<Vec<String>>,
    pub assignees: Option<Vec<String>>,
}

/* ── Projets ──────────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub number: u64,
    pub title: String,
    pub url: String,
    /// Propriétaire (utilisateur ou organisation).
    pub owner: String,
    pub description: Option<String>,
    pub closed: bool,
    /// Projet lié au dépôt (sinon : un projet de son propriétaire).
    pub linked: bool,
    pub items: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectList {
    pub supported: bool,
    pub hosted: Option<HostedRepo>,
    pub account_id: Option<String>,
    pub items: Vec<ProjectSummary>,
    pub error: Option<Error>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ProjectFieldKind {
    SingleSelect,
    Iteration,
    #[default]
    Other,
}

/// Option d'un champ à choix unique, ou itération d'un champ « Itération ».
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectOption {
    pub id: String,
    pub name: String,
    /// Couleur nommée de l'hébergeur (`gray`, `blue`, `green`…), traduite en variable du thème.
    pub color: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectField {
    pub id: String,
    pub name: String,
    pub kind: ProjectFieldKind,
    pub options: Vec<ProjectOption>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ProjectItemKind {
    Issue,
    PullRequest,
    DraftIssue,
    /// Contenu inaccessible avec ce jeton (dépôt privé…).
    #[default]
    Redacted,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectItem {
    pub id: String,
    pub kind: ProjectItemKind,
    pub content_id: Option<String>,
    pub number: Option<u64>,
    pub title: String,
    pub url: Option<String>,
    /// « open », « closed », « merged », « draft » (PR brouillon) ; `None` pour un brouillon.
    pub state: Option<String>,
    /// `owner/nom` du dépôt du contenu.
    pub repository: Option<String>,
    pub labels: Vec<IssueLabel>,
    pub assignees: Vec<IssueUser>,
    /// Option du champ « Status » (colonne du tableau), `None` : sans statut.
    pub status: Option<String>,
    /// Itération (titre), si le projet a un champ « Itération ».
    pub iteration: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectBoard {
    pub project: ProjectSummary,
    /// Champ qui fait les colonnes : « Status », sinon le premier champ à choix unique.
    pub status_field: Option<ProjectField>,
    pub fields: Vec<ProjectField>,
    pub items: Vec<ProjectItem>,
    /// Le projet a plus d'éléments que ceux chargés.
    pub truncated: bool,
}

/* ── Aiguillage selon l'hébergeur ─────────────────────────────────────────── */

pub fn supports_issues(provider: ProviderKind) -> bool {
    matches!(provider, ProviderKind::Github)
}

/// Issues et identifiant du compte chez l'hébergeur : `(issues, total, viewer)`.
pub async fn issues(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    query: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    match hosted.provider {
        ProviderKind::Github => github_issues::issues(client, account, token, hosted, query).await,
        other => Err(unsupported(other)),
    }
}

pub async fn issue_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::issue_detail(client, account, token, hosted, number).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn issue_meta(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    match hosted.provider {
        ProviderKind::Github => github_issues::issue_meta(client, account, token, hosted).await,
        other => Err(unsupported(other)),
    }
}

pub async fn create_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::create_issue(client, account, token, hosted, issue).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn update_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    update: &IssueUpdate,
) -> Result<Issue, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::update_issue(client, account, token, hosted, number, update).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn comment_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::comment_issue(client, account, token, hosted, number, body).await
        }
        other => Err(unsupported(other)),
    }
}

pub async fn projects(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<ProjectSummary>, Error> {
    match hosted.provider {
        ProviderKind::Github => github_issues::projects(client, account, token, hosted).await,
        other => Err(unsupported(other)),
    }
}

pub async fn project_board(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    project_id: &str,
) -> Result<ProjectBoard, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::project_board(client, account, token, project_id).await
        }
        other => Err(unsupported(other)),
    }
}

/// Change la colonne d'un élément (`option_id` absent : sans statut).
pub async fn move_project_item(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    target: &ProjectItemMove,
) -> Result<(), Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::move_project_item(client, account, token, target).await
        }
        other => Err(unsupported(other)),
    }
}

/// Ajoute une issue (ou une PR) à un projet ; renvoie l'identifiant du nouvel élément.
pub async fn add_to_project(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    project_id: &str,
    content_id: &str,
) -> Result<String, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::add_to_project(client, account, token, project_id, content_id).await
        }
        other => Err(unsupported(other)),
    }
}

/// Déplacement d'un élément de projet vers une autre option d'un champ à choix unique.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectItemMove {
    pub project_id: String,
    pub item_id: String,
    pub field_id: String,
    pub option_id: Option<String>,
}
