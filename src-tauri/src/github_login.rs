//! Connexion par code GitHub (OAuth « device flow ») par le kit du Bestiaire
//! (`bestiaire_connectors::github::device`) : Gitsune affiche un code, l'utilisateur l'entre
//! sur github.com/login/device et Gitsune reçoit un jeton OAuth, avec les portées de
//! `providers::github::SCOPES`. Aucun secret client sur le poste : seul l'identifiant
//! (public) de l'application OAuth de Gitsune est envoyé. Le jeton reste dans le moteur
//! jusqu'à l'enregistrement du compte, puis va au trousseau comme un jeton personnel ; il ne
//! passe jamais par l'interface. Même déroulé que la connexion Microsoft (`entra.rs`).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use bestiaire_connectors::github::{DeviceCode, GitHubAccount, GitHubAuth, GITHUB_COM};
use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;

use crate::kit;
use crate::providers::github::{github, SCOPES};

/// Identifiant client de l'application OAuth de Gitsune sur github.com, device flow activé
/// (github.com › Settings › Developer settings › OAuth Apps › Gitsune : « Enable Device
/// Flow » ; aucune adresse de rappel ni secret client utilisés).
///
/// TODO(auteur) : créer l'application OAuth de Gitsune et coller ici son identifiant client
/// (`Ov23li…`, public : il peut figurer dans le dépôt). Tant qu'il manque, le bouton
/// « Se connecter avec GitHub » est masqué et seul le jeton personnel est proposé.
const CLIENT_ID: Option<&str> = None;

/// Code à saisir sur la page de GitHub (ce que l'interface affiche).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceLogin {
    /// Identifiant de la connexion en cours (attente, enregistrement du compte).
    pub flow_id: String,
    pub user_code: String,
    pub verification_uri: String,
    /// Validité du code (secondes).
    pub expires_in: u64,
}

struct Flow {
    account: GitHubAccount,
    code: DeviceCode,
    cancel: Arc<Notify>,
    /// Jeton obtenu, en attente de l'enregistrement du compte.
    token: Option<String>,
}

fn flows() -> &'static Mutex<HashMap<String, Flow>> {
    static FLOWS: OnceLock<Mutex<HashMap<String, Flow>>> = OnceLock::new();
    FLOWS.get_or_init(Default::default)
}

/// La connexion par code est-elle proposée (application OAuth configurée) ?
pub fn available() -> bool {
    client_id().is_some()
}

fn client_id() -> Option<&'static str> {
    CLIENT_ID.filter(|id| !id.trim().is_empty())
}

/// Demande un code à GitHub. github.com seulement : un GitHub Enterprise Server aurait besoin
/// de sa propre application OAuth (jeton personnel dans ce cas).
pub async fn start(host: &str) -> Result<DeviceLogin, Error> {
    let Some(client_id) = client_id() else {
        bail!(DeviceFlowDisabled);
    };
    let account = GitHubAccount::new(host, GitHubAuth::None).map_err(kit::error)?;
    if account.host != GITHUB_COM {
        bail!(AuthModeUnsupported, "device");
    }
    let code = github()
        .device_start(&account, client_id, &SCOPES)
        .await
        .map_err(kit::error)?;
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let flow_id = format!("github-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let shown = DeviceLogin {
        flow_id: flow_id.clone(),
        user_code: code.user_code.clone(),
        verification_uri: code.verification_uri.clone(),
        expires_in: code.expires_in,
    };
    let flow = Flow {
        account,
        code,
        cancel: Arc::new(Notify::new()),
        token: None,
    };
    flows()
        .lock()
        .map_err(|e| err!(Task).detail(e))?
        .insert(flow_id, flow);
    Ok(shown)
}

/// Attend que l'utilisateur entre le code (au rythme demandé par GitHub) ; rend le jeton,
/// gardé aussi dans la connexion jusqu'à l'enregistrement du compte (`take`).
pub async fn wait(flow_id: &str) -> Result<String, Error> {
    let (account, code, cancel) = {
        let all = flows().lock().map_err(|e| err!(Task).detail(e))?;
        let flow = all.get(flow_id).ok_or_else(|| err!(DeviceCodeExpired))?;
        (flow.account.clone(), flow.code.clone(), flow.cancel.clone())
    };
    let client_id = client_id().ok_or_else(|| err!(DeviceFlowDisabled))?;
    let result = github()
        .device_wait(&account, client_id, &code, Some(&cancel))
        .await
        .map_err(kit::error);
    let mut all = flows().lock().map_err(|e| err!(Task).detail(e))?;
    match result {
        Ok(token) => {
            if let Some(flow) = all.get_mut(flow_id) {
                flow.token = Some(token.token.clone());
            }
            Ok(token.token)
        }
        Err(error) => {
            all.remove(flow_id);
            Err(error)
        }
    }
}

/// Abandonne une connexion (dialogue fermé, code expiré) : `wait` rend une erreur jamais
/// montrée (`superseded`).
pub fn cancel(flow_id: &str) {
    if let Ok(mut all) = flows().lock() {
        if let Some(flow) = all.remove(flow_id) {
            flow.cancel.notify_one();
        }
    }
}

/// Jeton d'une connexion terminée, pour l'enregistrer dans un compte.
pub fn take(flow_id: &str) -> Result<String, Error> {
    let mut all = flows().lock().map_err(|e| err!(Task).detail(e))?;
    match all.remove(flow_id).and_then(|flow| flow.token) {
        Some(token) => Ok(token),
        None => bail!(DeviceCodeExpired),
    }
}

/// Jeton d'une connexion terminée (vérification du compte avant enregistrement).
pub fn pending(flow_id: &str) -> Option<String> {
    flows().lock().ok()?.get(flow_id)?.token.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sans_application_oauth() {
        // Identifiant client à fournir par l'auteur : en attendant, pas de connexion par code.
        assert_eq!(available(), client_id().is_some());
        assert!(take("inconnue").is_err());
        assert_eq!(pending("inconnue"), None);
        cancel("inconnue");
    }
}
