//! Issues et projets (v2) de GitHub par le module partagé du kit du Bestiaire
//! (`bestiaire_connectors::github`) : recherche, détail avec PR liées et projets, titres de
//! plusieurs numéros en une requête à alias, création, modification, commentaires ; projets du
//! dépôt et de son propriétaire, tableau, déplacement, ajout, création. Enveloppe seulement :
//! types et erreurs du kit convertis vers le contrat commun (`issues.rs`).
//!
//! `_client` : client des autres hébergeurs, inutile ici (le kit a le sien) ; gardé pour
//! l'aiguillage commun (`route!`).

use gitsune_core::types::HostedRepo;
use gitsune_core::Error;

use super::github::{account_of, github, repo_of};
use super::{
    Issue, IssueComment, IssueDetail, IssueMeta, IssueQuery, IssueTitle, IssueUpdate, NewIssue,
    ProjectBoard, ProjectItemMove, ProjectSummary,
};
use crate::accounts::Account;
use crate::kit;

/// Issues du dépôt (50 plus récentes) selon le filtre, leur nombre total et le compte connecté.
pub async fn issues(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    q: &IssueQuery,
) -> Result<(Vec<Issue>, u64, Option<String>), Error> {
    let gh = account_of(account, token)?;
    let list = github()
        .issues(&gh, &repo_of(hosted)?, &kit::convert(q)?)
        .await
        .map_err(kit::error)?;
    Ok((kit::convert(list.items)?, list.total, list.viewer))
}

/// Titres d'issues ou de pull requests : une seule requête, un alias par numéro (un numéro
/// inconnu est omis, les autres restent lus).
pub async fn issue_titles(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    numbers: &[u64],
) -> Result<Vec<IssueTitle>, Error> {
    let gh = account_of(account, token)?;
    let titles = github()
        .issue_titles(&gh, &repo_of(hosted)?, numbers)
        .await
        .map_err(kit::error)?;
    kit::convert(titles)
}

/// Détail d'une issue : corps, commentaires, PR liées et projets (un refus de lire les
/// projets, faute de portée `read:project`, n'empêche pas le reste : `projectsError`).
pub async fn issue_detail(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<IssueDetail, Error> {
    let gh = account_of(account, token)?;
    let mut detail = github()
        .issue(&gh, &repo_of(hosted)?, number)
        .await
        .map_err(kit::error)?;
    let projects_error = detail.projects_error.take().map(kit::error);
    let mut ours: IssueDetail = kit::convert(detail)?;
    ours.projects_error = projects_error;
    Ok(ours)
}

/// Étiquettes du dépôt, personnes assignables et compte connecté.
pub async fn issue_meta(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<IssueMeta, Error> {
    let gh = account_of(account, token)?;
    let meta = github()
        .issue_meta(&gh, &repo_of(hosted)?)
        .await
        .map_err(kit::error)?;
    kit::convert(meta)
}

pub async fn create_issue(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    issue: &NewIssue,
) -> Result<Issue, Error> {
    let gh = account_of(account, token)?;
    let created = github()
        .create_issue(&gh, &repo_of(hosted)?, &kit::convert(issue)?)
        .await
        .map_err(kit::error)?;
    kit::convert(created)
}

pub async fn update_issue(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    update: &IssueUpdate,
) -> Result<Issue, Error> {
    let gh = account_of(account, token)?;
    let updated = github()
        .update_issue(&gh, &repo_of(hosted)?, number, &kit::convert(update)?)
        .await
        .map_err(kit::error)?;
    kit::convert(updated)
}

pub async fn comment_issue(
    _client: &reqwest::Client,
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
    body: &str,
) -> Result<IssueComment, Error> {
    let gh = account_of(account, token)?;
    let comment = github()
        .comment_issue(&gh, &repo_of(hosted)?, number, body)
        .await
        .map_err(kit::error)?;
    kit::convert(comment)
}

/* ── Projets (v2) ─────────────────────────────────────────────────────────── */

/// Projets liés au dépôt, puis ceux de son propriétaire (organisation ou compte).
pub async fn projects(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
) -> Result<Vec<ProjectSummary>, Error> {
    let gh = account_of(account, token)?;
    let list = github()
        .projects(&gh, &repo_of(hosted)?)
        .await
        .map_err(kit::error)?;
    kit::convert(list)
}

/// Champs, colonnes (champ « Status ») et éléments d'un projet.
pub async fn project_board(
    account: &Account,
    token: &str,
    project_id: &str,
) -> Result<ProjectBoard, Error> {
    let gh = account_of(account, token)?;
    let board = github()
        .project_board(&gh, project_id)
        .await
        .map_err(kit::error)?;
    kit::convert(board)
}

pub async fn move_project_item(
    account: &Account,
    token: &str,
    target: &ProjectItemMove,
) -> Result<(), Error> {
    let gh = account_of(account, token)?;
    github()
        .move_project_item(&gh, &kit::convert(target)?)
        .await
        .map_err(kit::error)
}

/// Ajoute une issue ou une PR (`content_id` : son identifiant GraphQL) à un projet ; rend
/// l'identifiant de l'élément créé.
pub async fn add_to_project(
    account: &Account,
    token: &str,
    project_id: &str,
    content_id: &str,
) -> Result<String, Error> {
    let gh = account_of(account, token)?;
    github()
        .add_to_project(&gh, project_id, content_id)
        .await
        .map_err(kit::error)
}

/// Crée un projet chez le propriétaire du dépôt et le lie au dépôt.
pub async fn create_project(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    title: &str,
) -> Result<ProjectSummary, Error> {
    let gh = account_of(account, token)?;
    let project = github()
        .create_project(&gh, &repo_of(hosted)?, title)
        .await
        .map_err(kit::error)?;
    kit::convert(project)
}
