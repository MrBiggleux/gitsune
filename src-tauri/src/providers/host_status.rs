//! État public des hébergeurs (GitHub, Bitbucket, Azure DevOps, GitLab.com) par le module
//! partagé du kit du Bestiaire (`bestiaire_connectors::status`) : pages de statut lues sans
//! compte ni jeton (aucune donnée du dépôt ni de l'utilisateur envoyée). L'interface espace
//! les lectures (quelques minutes, seulement quand un dépôt de l'hébergeur est affiché).

use std::sync::OnceLock;

use bestiaire_connectors::status::{HostStatus, StatusClient, StatusSource};
use gitsune_core::Error;

use crate::kit;

/// Client partagé (pool de connexions gardé d'une lecture à l'autre).
fn client() -> Result<&'static StatusClient, Error> {
    static CLIENT: OnceLock<StatusClient> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let client = StatusClient::new(kit::client_config()).map_err(kit::error)?;
    Ok(CLIENT.get_or_init(|| client))
}

/// État de l'hébergeur `source`.
pub async fn host_status(source: StatusSource) -> Result<HostStatus, Error> {
    client()?.status(source).await.map_err(kit::error)
}
