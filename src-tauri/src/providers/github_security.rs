//! Sécurité d'un dépôt GitHub (GitHub Advanced Security) par le module partagé du kit du
//! Bestiaire (`bestiaire_connectors::github`, partie `security`) : alertes code scanning d'une
//! référence (branche `refs/heads/…`, pull request `refs/pull/42/merge`, sinon la branche par
//! défaut) et détail d'une alerte (aide de la règle), alertes Dependabot et secret scanning
//! (jamais la valeur d'un secret). Lecture seule ; erreurs du kit converties (`kit::error`).
//!
//! Requêtes : des pages de 100 alertes, plafonnées ; rien n'est lu tant que la vue Sécurité
//! n'est pas ouverte, et l'interface garde les listes en cache par référence.

use bestiaire_connectors::github::{
    AlertKind, AlertQuery, CodeScanningAlert, CodeScanningAlertList, SecurityAlertList,
};
use gitsune_core::types::HostedRepo;
use gitsune_core::Error;

use super::github::{account_of, github, repo_of};
use crate::accounts::Account;
use crate::kit;

/// Pages de 100 alertes lues au plus par liste : 2 000 alertes ouvertes, bien au-delà de ce
/// qu'une liste à relire permet ; au-delà, la liste est marquée tronquée.
const MAX_PAGES: usize = 20;

/// Requête des alertes ouvertes, sur `reference` si elle est donnée.
fn open_alerts(reference: Option<&str>) -> AlertQuery {
    AlertQuery {
        state: Some("open".into()),
        reference: reference.filter(|r| !r.trim().is_empty()).map(Into::into),
        max_pages: Some(MAX_PAGES),
        ..AlertQuery::default()
    }
}

/// Alertes code scanning ouvertes de `reference` (sinon la branche par défaut).
pub async fn code_scanning_alerts(
    account: &Account,
    token: &str,
    hosted: &HostedRepo,
    reference: Option<&str>,
) -> Result<CodeScanningAlertList, Error> {
    let gh = account_of(account, token)?;
    github()
        .code_scanning_alerts(&gh, &repo_of(hosted)?, &open_alerts(reference))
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
    }
}
