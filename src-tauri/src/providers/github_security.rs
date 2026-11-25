//! Sécurité d'un dépôt GitHub (GitHub Advanced Security) par le module partagé du kit du
//! Bestiaire (`bestiaire_connectors::github`, partie `security`) : alertes code scanning d'une
//! référence (branche `refs/heads/…`, pull request `refs/pull/42/merge`, sinon la branche par
//! défaut) et détail d'une alerte (aide de la règle), alertes Dependabot et secret scanning
//! (jamais la valeur d'un secret). Lecture seule ; erreurs du kit converties (`kit::error`).
//!
//! Comparaison d'une branche avec la branche par défaut : alertes corrigées sur la branche
//! (`state` `fixed`), dependency review (dépendances ajoutées ou retirées, vulnérabilités).
//! Artefacts de GitHub Actions de la branche, et SARIF lus dans l'un d'eux (archive zip).
//!
//! Requêtes : des pages de 100 alertes, plafonnées ; rien n'est lu tant que la vue Sécurité
//! n'est pas ouverte, et l'interface garde les listes en cache par référence.

use bestiaire_analysis::sarif::SarifReport;
use bestiaire_connectors::github::{
    AlertKind, AlertQuery, Artifact, ArtifactList, CodeScanningAlert, CodeScanningAlertList,
    DependencyReview, SecurityAlertList,
};
use gitsune_core::types::HostedRepo;
use gitsune_core::{Error, ErrorCode};
use serde::Deserialize;

use super::github::{account_of, github, repo_of};
use crate::accounts::Account;
use crate::kit;

/// Pages de 100 alertes lues au plus par liste : 2 000 alertes ouvertes, bien au-delà de ce
/// qu'une liste à relire permet ; au-delà, la liste est marquée tronquée.
const MAX_PAGES: usize = 20;

/// Pages de 100 artefacts du dépôt lues pour trouver ceux d'une branche : les plus récents
/// d'abord, 300 suffisent pour les dernières exécutions.
const ARTIFACT_PAGES: usize = 3;

/// Artefact lu au plus (archive zip) : les SARIF d'une analyse tiennent en quelques Mo.
const ARTIFACT_MAX: usize = 200 * 1024 * 1024;

/// État des alertes code scanning demandées.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CodeAlertState {
    #[default]
    Open,
    /// Corrigées sur la référence (pour celles encore ouvertes sur la branche par défaut).
    Fixed,
}

/// Requête des alertes ouvertes, sur `reference` si elle est donnée.
fn open_alerts(reference: Option<&str>) -> AlertQuery {
    alerts(CodeAlertState::Open, reference)
}

/// Requête des alertes dans l'état `state`, sur `reference` si elle est donnée.
fn alerts(state: CodeAlertState, reference: Option<&str>) -> AlertQuery {
    AlertQuery {
        state: Some(
            match state {
                CodeAlertState::Open => "open",
                CodeAlertState::Fixed => "fixed",
            }
            .into(),
        ),
        reference: reference.filter(|r| !r.trim().is_empty()).map(Into::into),
        max_pages: Some(MAX_PAGES),
        ..AlertQuery::default()
    }
}

/// Alertes code scanning de `reference` (sinon la branche par défaut) dans l'état `state`.
pub async fn code_scanning_alerts(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    reference: Option<&str>,
    state: CodeAlertState,
) -> Result<CodeScanningAlertList, Error> {
    let gh = account_of(account, token)?;
    github()
        .code_scanning_alerts(&gh, &repo_of(hosted)?, &alerts(state, reference))
        .await
        .map_err(kit::error)
}

/// Détail d'une alerte code scanning, aide de la règle comprise.
pub async fn code_scanning_alert(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    number: u64,
) -> Result<CodeScanningAlert, Error> {
    let gh = account_of(account, token)?;
    github()
        .code_scanning_alert(&gh, &repo_of(hosted)?, number)
        .await
        .map_err(kit::error)
}

/// Alertes ouvertes Dependabot (branche par défaut) ou secret scanning (tout le dépôt).
pub async fn security_alerts(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    kind: AlertKind,
) -> Result<SecurityAlertList, Error> {
    let gh = account_of(account, token)?;
    github()
        .security_alerts(&gh, &repo_of(hosted)?, kind, &open_alerts(None))
        .await
        .map_err(kit::error)
}

/// Dependency review : dépendances ajoutées ou retirées de `base` à `head` (branches).
pub async fn dependency_review(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    base: &str,
    head: &str,
) -> Result<DependencyReview, Error> {
    let gh = account_of(account, token)?;
    github()
        .dependency_review(&gh, &repo_of(hosted)?, base, head)
        .await
        .map_err(kit::error)
}

/// Artefacts encore téléchargeables de `branch`, du plus récent au plus ancien (lus parmi
/// les derniers du dépôt : une seule liste, filtrée ici).
pub async fn branch_artifacts(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    branch: &str,
) -> Result<ArtifactList, Error> {
    let gh = account_of(account, token)?;
    let list = github()
        .artifacts(&gh, &repo_of(hosted)?, None, ARTIFACT_PAGES)
        .await
        .map_err(kit::error)?;
    Ok(of_branch(list, branch))
}

fn of_branch(list: ArtifactList, branch: &str) -> ArtifactList {
    let mut items: Vec<Artifact> = list
        .items
        .into_iter()
        .filter(|a| !a.expired && a.branch.as_deref() == Some(branch))
        .collect();
    items.sort_by_key(|a| std::cmp::Reverse(a.created_at));
    ArtifactList {
        items,
        truncated: list.truncated,
    }
}

/// Rapport des SARIF d'un artefact (`name` : son nom, pour les erreurs) : archive lue sous
/// `ARTIFACT_MAX` octets puis décompressée hors du fil de l'interface.
pub async fn artifact_sarif(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    id: u64,
    name: String,
) -> Result<SarifReport, Error> {
    let gh = account_of(account, token)?;
    let bytes = github()
        .download_artifact(&gh, &repo_of(hosted)?, id, ARTIFACT_MAX)
        .await
        .map_err(kit::error)
        .map_err(|e| {
            if e.code == ErrorCode::DownloadTooLarge {
                e.subject(name.clone())
                    .detail(format!("plus de {} Mo", ARTIFACT_MAX / (1024 * 1024)))
            } else {
                e
            }
        })?;
    tauri::async_runtime::spawn_blocking(move || crate::sarif::report_of_zip(&bytes, &name))
        .await
        .map_err(|e| gitsune_core::err!(ProviderApi).detail(e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alertes_ouvertes_de_la_reference() {
        let q = open_alerts(Some("refs/pull/42/merge"));
        assert_eq!(q.state.as_deref(), Some("open"));
        assert_eq!(q.reference.as_deref(), Some("refs/pull/42/merge"));
        assert_eq!(q.max_pages, Some(MAX_PAGES));
        // Sans référence (ou vide) : la branche par défaut.
        assert_eq!(open_alerts(None).reference, None);
        assert_eq!(open_alerts(Some("  ")).reference, None);
        let fixed = alerts(CodeAlertState::Fixed, Some("refs/heads/feature"));
        assert_eq!(fixed.state.as_deref(), Some("fixed"));
    }

    #[test]
    fn artefacts_de_la_branche_du_plus_recent() {
        let artifact = |id: u64, branch: &str, at: i64, expired: bool| Artifact {
            id,
            name: format!("a{id}"),
            size: 1,
            expired,
            created_at: Some(at),
            expires_at: None,
            run_id: None,
            branch: Some(branch.into()),
            head_sha: None,
        };
        let list = ArtifactList {
            items: vec![
                artifact(1, "main", 10, false),
                artifact(2, "feature", 20, false),
                artifact(3, "feature", 30, false),
                artifact(4, "feature", 40, true),
            ],
            truncated: true,
        };
        let kept = of_branch(list, "feature");
        assert_eq!(kept.items.iter().map(|a| a.id).collect::<Vec<_>>(), [3, 2]);
        assert!(kept.truncated);
    }
}
