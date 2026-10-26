//! Issues et projets (tableaux) d'un dépôt hébergé : GitHub (Issues, Projects v2), GitLab
//! (issues, tableaux), Azure DevOps (éléments de travail d'Azure Boards, tableaux d'équipe)
//! et Bitbucket Cloud (issues, sans tableaux). Les fonctions de ce module aiguillent selon
//! l'hébergeur vers son module ; les types sont communs (le modèle est celui de GitHub,
//! complété par quelques champs propres aux autres hébergeurs).

use gitsune_core::types::{HostedRepo, ProviderKind, UnixTime};
use gitsune_core::Error;
use serde::{Deserialize, Serialize};

use super::{azure_issues, bitbucket_issues, github_issues, gitlab_issues, unsupported, PrFilter};
use crate::accounts::Account;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueUser {
    /// Identifiant chez l'hébergeur : login, nom d'utilisateur, adresse (Azure), UUID (Bitbucket).
    pub login: String,
    pub avatar_url: Option<String>,
    /// Nom affiché quand il diffère de l'identifiant (Azure, Bitbucket, GitLab).
    #[serde(default)]
    pub name: Option<String>,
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
    /// Type d'élément : `Bug`, `User Story`… (Azure), `bug`, `task`… (Bitbucket), `incident`
    /// (GitLab). `None` chez GitHub.
    #[serde(default)]
    pub work_item_type: Option<String>,
    /// État tel que nommé par l'hébergeur quand il est plus fin qu'ouverte/fermée (`Active`,
    /// `Resolved`… chez Azure, `new`, `on hold`… chez Bitbucket).
    #[serde(default)]
    pub state_name: Option<String>,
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
    /// Types d'élément proposés à la création (Azure, Bitbucket) ; vide : pas de choix.
    #[serde(default)]
    pub work_item_types: Vec<String>,
    /// Une seule personne assignée à la fois (Azure, Bitbucket).
    #[serde(default)]
    pub single_assignee: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct NewIssue {
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
    pub assignees: Vec<String>,
    /// Type d'élément (voir `IssueMeta::work_item_types`).
    pub work_item_type: Option<String>,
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
    /// Itération (titre), si le projet a un champ « Itération » (jalon chez GitLab).
    pub iteration: Option<String>,
    /// Type d'élément (Azure : `Bug`, `User Story`…).
    #[serde(default)]
    pub work_item_type: Option<String>,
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

/* ── Titres des issues citées par les commits ─────────────────────────────── */

/// Numéros demandés au plus par appel (colonne « Issues » du graphe).
pub const MAX_TITLES: usize = 50;

/// Titre et état d'une issue (ou d'une pull request) citée dans un message de commit.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IssueTitle {
    pub number: u64,
    pub title: String,
    /// « open », « closed », « merged » (pull request fusionnée).
    pub state: String,
    /// Le numéro désigne une pull request (GitHub : même numérotation que les issues).
    pub pull_request: bool,
    pub url: String,
    /// Type de work item (Azure Boards), sorte (Bitbucket).
    pub work_item_type: Option<String>,
}

impl IssueTitle {
    pub fn of(issue: &Issue) -> Self {
        Self {
            number: issue.number,
            title: issue.title.clone(),
            state: match issue.state {
                IssueState::Open => "open",
                IssueState::Closed => "closed",
            }
            .into(),
            pull_request: false,
            url: issue.url.clone(),
            work_item_type: issue.work_item_type.clone(),
        }
    }
}

/* ── Aiguillage selon l'hébergeur ─────────────────────────────────────────── */

pub fn supports_issues(provider: ProviderKind) -> bool {
    matches!(
        provider,
        ProviderKind::Github | ProviderKind::Gitlab | ProviderKind::Azure | ProviderKind::Bitbucket
    )
}

/// Tableaux (projets) : pas chez Bitbucket, dont le suivi d'issues n'en a pas.
pub fn supports_projects(provider: ProviderKind) -> bool {
    matches!(
        provider,
        ProviderKind::Github | ProviderKind::Gitlab | ProviderKind::Azure
    )
}

/// Appelle la fonction du module de l'hébergeur (mêmes arguments partout).
macro_rules! route {
    ($hosted:expr, $f:ident($($arg:expr),*)) => {
        match $hosted.provider {
            ProviderKind::Github => github_issues::$f($($arg),*).await,
            ProviderKind::Gitlab => gitlab_issues::$f($($arg),*).await,
            ProviderKind::Azure => azure_issues::$f($($arg),*).await,
            ProviderKind::Bitbucket => bitbucket_issues::$f($($arg),*).await,
            other => Err(unsupported(other)),
        }
    };
}

/// Titres et états des numéros donnés (ceux qui n'existent pas sont absents du résultat).
pub async fn issue_titles(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    numbers: &[u64],
) -> Result<Vec<IssueTitle>, Error> {
    if numbers.is_empty() {
        return Ok(Vec::new());
    }
    let numbers = &numbers[..numbers.len().min(MAX_TITLES)];
    route!(
        hosted,
        issue_titles(client, account, token, hosted, numbers)
    )
}

/// Issues et identifiant du compte chez l'hébergeur : `(issues, total, viewer)`.
pub async fn issues(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    query: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    route!(hosted, issues(client, account, token, hosted, query))
}

pub async fn issue_detail(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    route!(hosted, issue_detail(client, account, token, hosted, number))
}

pub async fn issue_meta(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    route!(hosted, issue_meta(client, account, token, hosted))
}

pub async fn create_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    route!(hosted, create_issue(client, account, token, hosted, issue))
}

pub async fn update_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    update: &IssueUpdate,
) -> Result<Issue, Error> {
    route!(
        hosted,
        update_issue(client, account, token, hosted, number, update)
    )
}

pub async fn comment_issue(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    route!(
        hosted,
        comment_issue(client, account, token, hosted, number, body)
    )
}

pub async fn projects(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<ProjectSummary>, Error> {
    match hosted.provider {
        ProviderKind::Github => github_issues::projects(client, account, token, hosted).await,
        ProviderKind::Gitlab => gitlab_issues::projects(client, account, token, hosted).await,
        ProviderKind::Azure => azure_issues::projects(client, account, token, hosted).await,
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
        ProviderKind::Gitlab => {
            gitlab_issues::project_board(client, account, token, hosted, project_id).await
        }
        ProviderKind::Azure => {
            azure_issues::project_board(client, account, token, hosted, project_id).await
        }
        other => Err(unsupported(other)),
    }
}

/// Change la colonne d'un élément (`option_id` absent : sans statut). Chez GitLab et Azure,
/// la colonne découle de l'élément lui-même (étiquette, état) : il est modifié en conséquence.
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
        ProviderKind::Gitlab => {
            gitlab_issues::move_project_item(client, account, token, hosted, target).await
        }
        ProviderKind::Azure => {
            azure_issues::move_project_item(client, account, token, hosted, target).await
        }
        other => Err(unsupported(other)),
    }
}

/// Ajoute une issue (ou une PR) à un projet ; renvoie l'identifiant du nouvel élément. Propre
/// à GitHub : ailleurs, un tableau montre d'office les issues de son périmètre.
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

/// Crée un projet lié au dépôt. Propre à GitHub : les tableaux GitLab et Azure se créent
/// chez l'hébergeur, avec leurs propres réglages.
pub async fn create_project(
    client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    title: &str,
) -> Result<ProjectSummary, Error> {
    match hosted.provider {
        ProviderKind::Github => {
            github_issues::create_project(client, account, token, hosted, title).await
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
