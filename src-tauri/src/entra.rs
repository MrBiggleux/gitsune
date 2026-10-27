//! Connexion Microsoft Entra ID (SSO) pour Azure DevOps Services : flux « code d'appareil »
//! (le code s'affiche dans Gitsune, l'utilisateur le saisit sur microsoft.com/devicelogin
//! avec son compte professionnel, MFA et accès conditionnel compris). Le jeton
//! d'actualisation va directement au trousseau ; les jetons d'accès (une heure) restent en
//! mémoire et sont renouvelés à la demande. Aucun jeton ne passe par l'interface.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::accounts::{Account, AccountStore};
use crate::providers::{net_error, text};
use crate::secrets::token_key;

/// Application cliente publique « Visual Studio », celle qu'utilise aussi Git Credential
/// Manager pour Azure Repos : autorisée d'office dans les tenants qui utilisent Azure DevOps.
const CLIENT_ID: &str = "872cd9fa-d31f-45e0-9eab-6e460a02d1f1";
/// Ressource Azure DevOps, et un jeton d'actualisation (`offline_access`).
const SCOPE: &str = "499b84ac-1321-427f-aa17-267ca6975798/.default offline_access";
const LOGIN: &str = "https://login.microsoftonline.com";
/// Tenant par défaut (comptes professionnels de n'importe quel tenant).
const ANY_TENANT: &str = "organizations";
/// Jeton d'accès renouvelé un peu avant son expiration.
const MARGIN: Duration = Duration::from_secs(300);

/// Code à saisir dans le navigateur (ce que l'interface affiche).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    /// Identifiant de la connexion en cours (attente, enregistrement du compte).
    pub flow_id: String,
    pub user_code: String,
    pub verification_uri: String,
    /// Validité du code (secondes).
    pub expires_in: u64,
}

struct Flow {
    device_code: String,
    tenant: String,
    interval: Duration,
    expires: Instant,
    /// Une fois connecté : jeton d'actualisation et jeton d'accès.
    done: Option<Tokens>,
}

#[derive(Clone)]
struct Tokens {
    refresh: String,
    access: String,
    expires: Instant,
}

/// Connexions en cours ou terminées, pas encore enregistrées dans un compte.
fn flows() -> &'static Mutex<HashMap<String, Flow>> {
    static FLOWS: OnceLock<Mutex<HashMap<String, Flow>>> = OnceLock::new();
    FLOWS.get_or_init(Default::default)
}

/// Jetons d'accès des comptes (identifiant du compte → jeton, expiration).
fn cache() -> &'static Mutex<HashMap<String, (String, Instant)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (String, Instant)>>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

/// Tenant de l'organisation : Azure DevOps l'indique sans authentification
/// (`X-VSS-ResourceTenant`). Organisation adossée à des comptes Microsoft personnels (tenant
/// nul) ou réponse illisible : n'importe quel tenant.
async fn tenant_of(client: &reqwest::Client, org: &str) -> String {
    let url = format!(
        "{}/_apis/connectionData",
        crate::providers::azure::base(crate::providers::azure::CLOUD, org)
    );
    let Ok(response) = client.head(&url).send().await else {
        return ANY_TENANT.into();
    };
    let tenant = response
        .headers()
        .get("x-vss-resourcetenant")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .unwrap_or_default()
        .to_string();
    if is_tenant_id(&tenant) && tenant.chars().any(|c| c != '0' && c != '-') {
        tenant
    } else {
        ANY_TENANT.into()
    }
}

/// Identifiant de tenant (GUID) : écrit tel quel dans l'adresse de connexion.
fn is_tenant_id(value: &str) -> bool {
    value.len() == 36
        && value.chars().enumerate().all(|(i, c)| {
            matches!(i, 8 | 13 | 18 | 23) == (c == '-') && (c == '-' || c.is_ascii_hexdigit())
        })
}

fn safe_tenant(tenant: Option<&str>) -> &str {
    match tenant {
        Some(t) if is_tenant_id(t) => t,
        _ => ANY_TENANT,
    }
}

async fn post(client: &reqwest::Client, url: &str, form: &[(&str, &str)]) -> Result<Value, Error> {
    let response = client
        .post(url)
        .form(form)
        .send()
        .await
        .map_err(net_error)?;
    response
        .json()
        .await
        .map_err(|e| err!(SignInFailed).detail(e))
}

/// Erreur du service de connexion : message lisible (`error_description`, première ligne).
fn service_error(body: &Value) -> Error {
    let detail = text(&body["error_description"])
        .and_then(|d| d.lines().next().map(str::to_string))
        .unwrap_or_else(|| text(&body["error"]).unwrap_or_default());
    err!(SignInFailed).detail(detail)
}

/// Démarre une connexion pour l'organisation donnée : code à afficher.
pub async fn start(client: &reqwest::Client, org: &str) -> Result<DeviceCode, Error> {
    let org = org.trim();
    if org.is_empty() {
        bail!(AzureOrganizationRequired);
    }
    let tenant = tenant_of(client, org).await;
    let body = post(
        client,
        &format!("{LOGIN}/{tenant}/oauth2/v2.0/devicecode"),
        &[("client_id", CLIENT_ID), ("scope", SCOPE)],
    )
    .await?;
    let (Some(device_code), Some(user_code)) =
        (text(&body["device_code"]), text(&body["user_code"]))
    else {
        return Err(service_error(&body));
    };
    let expires_in = body["expires_in"].as_u64().unwrap_or(900);
    let flow_id = uuid::Uuid::new_v4().to_string();
    let flow = Flow {
        device_code,
        tenant,
        interval: Duration::from_secs(body["interval"].as_u64().unwrap_or(5).max(1)),
        expires: Instant::now() + Duration::from_secs(expires_in),
        done: None,
    };
    let mut all = flows().lock().map_err(|e| err!(Task).detail(e))?;
    // Connexions abandonnées (expirées) oubliées au passage.
    all.retain(|_, f| f.done.is_some() || f.expires > Instant::now());
    all.insert(flow_id.clone(), flow);
    Ok(DeviceCode {
        flow_id,
        user_code,
        verification_uri: text(&body["verification_uri"])
            .unwrap_or_else(|| "https://microsoft.com/devicelogin".into()),
        expires_in,
    })
}

/// Attend que l'utilisateur ait saisi le code (interrogation au rythme demandé par le
/// service) et rend le jeton d'accès, pour vérifier le compte. Une connexion annulée
/// (`cancel`) s'arrête au tour suivant.
pub async fn wait(client: &reqwest::Client, flow_id: &str) -> Result<String, Error> {
    loop {
        let (device_code, tenant, interval, expires) = {
            let all = flows().lock().map_err(|e| err!(Task).detail(e))?;
            let Some(flow) = all.get(flow_id) else {
                bail!(SignInExpired, "Microsoft");
            };
            if let Some(done) = &flow.done {
                return Ok(done.access.clone());
            }
            (
                flow.device_code.clone(),
                flow.tenant.clone(),
                flow.interval,
                flow.expires,
            )
        };
        if Instant::now() > expires {
            cancel(flow_id);
            bail!(SignInExpired, "Microsoft");
        }
        tokio::time::sleep(interval).await;
        let body = post(
            client,
            &format!("{LOGIN}/{tenant}/oauth2/v2.0/token"),
            &[
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("client_id", CLIENT_ID),
                ("device_code", &device_code),
            ],
        )
        .await?;
        match body["error"].as_str() {
            None => {
                let tokens = tokens_of(&body, None)?;
                let access = tokens.access.clone();
                let mut all = flows().lock().map_err(|e| err!(Task).detail(e))?;
                match all.get_mut(flow_id) {
                    Some(flow) => flow.done = Some(tokens),
                    None => bail!(SignInExpired, "Microsoft"),
                }
                return Ok(access);
            }
            Some("authorization_pending") => {}
            Some("slow_down") => {
                if let Some(flow) = flows()
                    .lock()
                    .ok()
                    .as_mut()
                    .and_then(|a| a.get_mut(flow_id))
                {
                    flow.interval += Duration::from_secs(5);
                }
            }
            Some("authorization_declined") | Some("access_denied") => {
                cancel(flow_id);
                bail!(SignInDenied);
            }
            Some("expired_token") | Some("code_expired") => {
                cancel(flow_id);
                bail!(SignInExpired, "Microsoft");
            }
            Some(_) => {
                cancel(flow_id);
                return Err(service_error(&body));
            }
        }
    }
}

/// Abandonne une connexion en cours (ou terminée mais pas enregistrée).
pub fn cancel(flow_id: &str) {
    if let Ok(mut all) = flows().lock() {
        all.remove(flow_id);
    }
}

/// Jetons d'une connexion terminée, pour l'enregistrer dans un compte : jeton
/// d'actualisation, tenant, et le jeton d'accès (gardé en mémoire pour ce compte).
pub fn take(flow_id: &str) -> Result<(String, String, String, Instant), Error> {
    let mut all = flows().lock().map_err(|e| err!(Task).detail(e))?;
    let Some(Flow {
        done: Some(tokens),
        tenant,
        ..
    }) = all.remove(flow_id)
    else {
        bail!(SignInExpired, "Microsoft");
    };
    Ok((tokens.refresh, tenant, tokens.access, tokens.expires))
}

/// Jeton d'accès d'une connexion terminée (vérification du compte avant enregistrement).
pub fn pending_access(flow_id: &str) -> Option<String> {
    flows()
        .lock()
        .ok()?
        .get(flow_id)?
        .done
        .as_ref()
        .map(|t| t.access.clone())
}

/// Garde le jeton d'accès d'un compte qui vient d'être enregistré.
pub fn remember(account_id: &str, access: String, expires: Instant) {
    if let Ok(mut cache) = cache().lock() {
        cache.insert(account_id.to_string(), (access, expires));
    }
}

/// Oublie le jeton d'accès d'un compte (compte modifié, supprimé, jeton refusé).
pub fn forget(account_id: &str) {
    if let Ok(mut cache) = cache().lock() {
        cache.remove(account_id);
    }
}

fn tokens_of(body: &Value, previous_refresh: Option<&str>) -> Result<Tokens, Error> {
    let Some(access) = text(&body["access_token"]) else {
        return Err(service_error(body));
    };
    let refresh = text(&body["refresh_token"])
        .or_else(|| previous_refresh.map(str::to_string))
        .ok_or_else(|| err!(SignInFailed).detail("aucun jeton d'actualisation"))?;
    let expires_in = body["expires_in"].as_u64().unwrap_or(3600);
    Ok(Tokens {
        refresh,
        access,
        expires: Instant::now() + Duration::from_secs(expires_in),
    })
}

/// Jeton d'accès d'un compte Entra : celui en mémoire s'il est encore valable, sinon un
/// nouveau obtenu avec le jeton d'actualisation (`refresh`, lu dans le trousseau). Le
/// jeton d'actualisation renouvelé par le service remplace l'ancien dans le trousseau.
pub async fn access_token(
    client: &reqwest::Client,
    store: &AccountStore,
    account: &Account,
    refresh: &str,
) -> Result<String, Error> {
    if let Some((access, expires)) = cache()
        .lock()
        .ok()
        .and_then(|c| c.get(&account.id).cloned())
    {
        if expires > Instant::now() + MARGIN {
            return Ok(access);
        }
    }
    let tenant = safe_tenant(account.tenant.as_deref());
    let body = post(
        client,
        &format!("{LOGIN}/{tenant}/oauth2/v2.0/token"),
        &[
            ("grant_type", "refresh_token"),
            ("client_id", CLIENT_ID),
            ("refresh_token", refresh),
            ("scope", SCOPE),
        ],
    )
    .await?;
    if let Some(code) = body["error"].as_str() {
        forget(&account.id);
        // Jeton révoqué, expiré (inactivité), mot de passe changé, MFA à refaire…
        return Err(
            if code == "invalid_grant" || code == "interaction_required" {
                err!(SignInExpired, &account.label)
            } else {
                service_error(&body)
            },
        );
    }
    let tokens = tokens_of(&body, Some(refresh))?;
    if tokens.refresh != refresh {
        store
            .secrets
            .set(&token_key(&account.id), &tokens.refresh)?;
    }
    remember(&account.id, tokens.access.clone(), tokens.expires);
    Ok(tokens.access)
}

/// Version bloquante, pour Git (rappel d'identifiants, dans un fil d'opération) : sur un
/// fil à part, qui n'est pas celui d'un runtime.
pub fn access_token_blocking(store: &AccountStore, account: &Account) -> Option<String> {
    if let Some((access, expires)) = cache()
        .lock()
        .ok()
        .and_then(|c| c.get(&account.id).cloned())
    {
        if expires > Instant::now() + MARGIN {
            return Some(access);
        }
    }
    let refresh = store.token(account).ok()??;
    std::thread::scope(|scope| {
        scope
            .spawn(|| {
                tauri::async_runtime::block_on(async {
                    let client = reqwest::Client::new();
                    access_token(&client, store, account, &refresh).await.ok()
                })
            })
            .join()
            .ok()
            .flatten()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn tenant() {
        assert!(is_tenant_id("72f988bf-86f1-41af-91ab-2d7cd011db47"));
        assert!(!is_tenant_id("organizations"));
        assert!(!is_tenant_id("72f988bf-86f1-41af-91ab-2d7cd011db4/"));
        assert_eq!(safe_tenant(Some("../common")), ANY_TENANT);
        assert_eq!(
            safe_tenant(Some("72f988bf-86f1-41af-91ab-2d7cd011db47")),
            "72f988bf-86f1-41af-91ab-2d7cd011db47"
        );
    }

    #[test]
    fn jetons() {
        let tokens = tokens_of(
            &json!({ "access_token": "eyJa.b.c", "refresh_token": "r2", "expires_in": 3599 }),
            Some("r1"),
        )
        .unwrap();
        assert_eq!(tokens.refresh, "r2");
        // Pas de nouveau jeton d'actualisation : l'ancien reste valable.
        let kept = tokens_of(&json!({ "access_token": "eyJa.b.c" }), Some("r1")).unwrap();
        assert_eq!(kept.refresh, "r1");
        // `Tokens` n'implémente pas `Debug` (jamais de jeton dans un journal) : pas d'`unwrap_err`.
        let Err(error) = tokens_of(
            &json!({ "error": "invalid_grant", "error_description": "AADSTS70043: expiré\nTrace" }),
            None,
        ) else {
            panic!("erreur attendue");
        };
        assert_eq!(error.code, gitsune_core::ErrorCode::SignInFailed);
        assert_eq!(error.detail.as_deref(), Some("AADSTS70043: expiré"));
    }
}
