//! Passerelle vers le kit du Bestiaire (sous-module `vendor/bestiaire`, docs/ARCHITECTURE.md) :
//! réglages du client HTTP de Gitsune, erreurs codées du kit converties en erreurs de Gitsune
//! (que l'interface traduit déjà), et conversion des types du kit vers ceux du contrat commun
//! des hébergeurs (mêmes noms, même sérialisation : camelCase, énumérations en kebab-case,
//! dates en secondes Unix ; les champs propres à Azure DevOps ou GitLab prennent leur valeur
//! par défaut).

use bestiaire_connectors::{Error as KitError, ErrorCode as Kit};
use bestiaire_net::{AppIdentity, ClientConfig};
use gitsune_core::{err, Error, ErrorCode};
use serde::de::DeserializeOwned;
use serde::Serialize;

/// Client HTTP du kit avec l'identité de Gitsune (user agent `Gitsune/x.y.z`).
pub fn client_config() -> ClientConfig {
    ClientConfig::new(AppIdentity::new("Gitsune", env!("CARGO_PKG_VERSION")))
}

/// Erreur du kit → erreur de Gitsune : même sujet, même détail. Les codes renommés par le kit
/// reprennent leur nom de Gitsune (`notFound` → `providerNotFound`, `api` → `providerApi`…).
pub fn error(e: KitError) -> Error {
    let code = match e.code {
        Kit::TokenRejected => ErrorCode::TokenRejected,
        Kit::Forbidden => ErrorCode::Forbidden,
        Kit::NotFound | Kit::PageNotFound => ErrorCode::ProviderNotFound,
        Kit::IssueNotFound => ErrorCode::IssueNotFound,
        Kit::PullRequestNotFound => ErrorCode::PullRequestNotFound,
        Kit::Timeout => ErrorCode::Timeout,
        Kit::Network => ErrorCode::Network,
        Kit::RateLimited => ErrorCode::RateLimited,
        Kit::Blocked => ErrorCode::Blocked,
        Kit::InvalidUrl | Kit::InvalidReference | Kit::UnrecognizedUrl | Kit::ShortLink => {
            ErrorCode::InvalidUrl
        }
        Kit::MissingScope => ErrorCode::MissingScope,
        Kit::SsoRequired => ErrorCode::SsoRequired,
        Kit::OwnPullRequest => ErrorCode::OwnPullRequest,
        Kit::DeviceCodeExpired => ErrorCode::DeviceCodeExpired,
        Kit::AuthorizationDenied => ErrorCode::AuthorizationDenied,
        Kit::DeviceFlowDisabled => ErrorCode::DeviceFlowDisabled,
        Kit::KeyringUnavailable => ErrorCode::KeyringUnavailable,
        Kit::AccountRequired => ErrorCode::MissingToken,
        Kit::NoSite | Kit::UnknownSite | Kit::SiteNotConfigured => ErrorCode::AccountNotFound,
        // Connexion abandonnée (dialogue fermé) : jamais montrée.
        Kit::Cancelled => ErrorCode::Superseded,
        Kit::UnknownConnector
        | Kit::Disabled
        | Kit::UnknownAction
        | Kit::NotConfigurable
        | Kit::InvalidInput
        | Kit::DuplicateSite
        | Kit::UnexpectedResponse
        | Kit::Api
        | Kit::Failed => ErrorCode::ProviderApi,
    };
    let mut out = Error::new(code);
    out.subject = e.subject;
    // Paramètre refusé par le kit : son nom reste lisible dans le détail.
    out.detail = match (e.code, e.detail) {
        (Kit::InvalidInput, Some(detail)) => Some(format!("{} : {detail}", e.code.as_str())),
        (Kit::InvalidInput, None) => Some(e.code.as_str().to_string()),
        (_, detail) => detail,
    };
    out
}

/// Type du kit → type de Gitsune de même forme (sérialisation commune). Ne doit contenir
/// aucune erreur du kit : ses codes ne sont pas tous ceux de Gitsune (voir [`error`]).
pub fn convert<T: Serialize, U: DeserializeOwned>(value: T) -> Result<U, Error> {
    serde_json::to_value(value)
        .and_then(serde_json::from_value)
        .map_err(|e| err!(ProviderApi, "bestiaire").detail(e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn erreurs_du_kit() {
        let e = error(
            KitError::new(Kit::NotFound)
                .subject("github.com")
                .detail("404 Not Found"),
        );
        assert_eq!(e.code, ErrorCode::ProviderNotFound);
        assert_eq!(e.subject.as_deref(), Some("github.com"));
        assert_eq!(e.detail.as_deref(), Some("404 Not Found"));
        assert_eq!(error(KitError::new(Kit::Api)).code, ErrorCode::ProviderApi);
        assert_eq!(
            error(KitError::new(Kit::SsoRequired)).code,
            ErrorCode::SsoRequired
        );
        assert_eq!(
            error(KitError::invalid_input("repo")).detail.as_deref(),
            Some("invalidInput")
        );
        // Même forme JSON que les erreurs de Gitsune.
        let json = serde_json::to_value(error(
            KitError::new(Kit::MissingScope).subject("read:project"),
        ))
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "missingScope", "subject": "read:project" })
        );
    }
}
