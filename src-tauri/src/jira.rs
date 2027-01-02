//! Jira facultatif par le module partagé du kit du Bestiaire (`bestiaire_connectors::jira`) :
//! titre, statut, type, priorité et personne assignée des tickets cités dans les commits
//! (`PROJ-123`), et « Mon travail » (tickets assignés et pas encore terminés).
//!
//! Jira Cloud (adresse e-mail + jeton d'API) et Jira Server / Data Center (jeton d'accès
//! personnel, identifiant + mot de passe, ou lecture anonyme), hébergement choisi par
//! l'utilisateur. Les sites (sans secret) sont gardés par l'interface ; le jeton va au
//! trousseau du système (`jira:<site>:token`), jamais à l'interface, et n'est envoyé qu'à
//! l'adresse pour laquelle il a été saisi (`jira:<site>:origin`). Le kit demande les
//! tickets d'un écran par lots (`key in (…)`), retire les clés inconnues et reprend sur 429.
//! Un serveur du réseau local, ou un site joint à travers un VPN ou un proxy d'entreprise qui
//! répond par une adresse privée (Zscaler…), doit être déclaré comme tel (`localNetwork`) ;
//! un site déclaré auto-hébergé qui est en fait Jira Cloud (recherche 410) est reconnu par
//! le kit, qui passe à l'API de Cloud.

use std::sync::{Mutex, OnceLock};

use bestiaire_connectors::atlassian::{normalize_base_url, AtlassianAuth, Deployment};
use bestiaire_connectors::jira::{JiraConnector, JiraIssue, JiraSite};
use bestiaire_connectors::Connector;
use gitsune_core::{err, Error};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::kit;
use crate::secrets::SecretStore;

/// Tickets de « Mon travail » au plus, par site.
const MY_ISSUES: usize = 50;

/// Authentification d'un site, telle que l'interface la choisit (le secret est à part).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthKind {
    /// Instance publique, lisible sans compte.
    None,
    /// Cloud : adresse e-mail et jeton d'API ; auto-hébergé : identifiant et mot de passe.
    #[default]
    Basic,
    /// Auto-hébergé : jeton d'accès personnel (Jira 8.14 et suivants).
    Bearer,
}

/// Site Jira tel que l'interface le garde (Réglages › Liens et tickets), sans secret ; les
/// autres champs de l'interface (projets, portée) sont ignorés ici.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteInput {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub base_url: String,
    #[serde(default)]
    pub deployment: Deployment,
    #[serde(default)]
    pub auth: AuthKind,
    /// Adresse e-mail (Cloud) ou identifiant (auto-hébergé) de l'authentification `basic`.
    #[serde(default)]
    pub username: String,
    /// Serveur du réseau local (Data Center interne) ou joint par un proxy d'entreprise,
    /// déclaré par l'utilisateur.
    #[serde(default)]
    pub local_network: bool,
}

impl SiteInput {
    /// Site du kit (adresse normalisée), avec le jeton lu dans le trousseau.
    fn to_kit(&self, token: Option<String>) -> Result<JiraSite, Error> {
        let token = token.unwrap_or_default();
        Ok(JiraSite {
            id: self.id.clone(),
            name: self.name.trim().to_string(),
            base_url: normalize_base_url(&self.base_url).map_err(kit::error)?,
            deployment: self.deployment,
            auth: match self.auth {
                AuthKind::None => AtlassianAuth::None,
                AuthKind::Basic => AtlassianAuth::Basic {
                    username: self.username.trim().to_string(),
                    token,
                },
                AuthKind::Bearer => AtlassianAuth::Bearer { token },
            },
            default_project: None,
            local_network: self.local_network,
        })
    }
}

/// Connecteur Jira du kit, partagé : il garde les sites déjà demandés (avec leur jeton), mis
/// à jour à chaque appel sous `lock` (deux appels simultanés n'effacent pas le site de l'autre).
struct Jira {
    connector: JiraConnector,
    lock: Mutex<()>,
}

fn jira() -> &'static Jira {
    static JIRA: OnceLock<Jira> = OnceLock::new();
    JIRA.get_or_init(|| Jira {
        connector: JiraConnector::new(kit::client_config()),
        lock: Mutex::new(()),
    })
}

/// Ajoute ou remplace le site dans le connecteur (adresse normalisée, identifiants à jour).
fn use_site(site: &SiteInput, token: Option<String>) -> Result<(), Error> {
    let jira = jira();
    let _guard = jira.lock.lock().map_err(|e| err!(Task).detail(e))?;
    let wanted = site.to_kit(token)?;
    let mut sites = jira.connector.sites();
    match sites.iter_mut().find(|s| s.id == wanted.id) {
        Some(slot) if *slot == wanted => return Ok(()),
        Some(slot) => *slot = wanted,
        None => sites.push(wanted),
    }
    jira.connector
        .configure(json!({ "sites": sites }))
        .map_err(kit::error)?;
    Ok(())
}

/// Clé du jeton d'un site dans le trousseau.
pub fn token_key(site_id: &str) -> String {
    format!("jira:{site_id}:token")
}

/// Clé de l'origine (schéma, hôte, port) pour laquelle le jeton d'un site a été saisi.
pub fn origin_key(site_id: &str) -> String {
    format!("jira:{site_id}:origin")
}

/// Origine de l'adresse d'un site (`https://acme.atlassian.net`) ; `None` : illisible.
fn origin_of(base_url: &str) -> Option<String> {
    let normal = normalize_base_url(base_url).ok()?;
    let origin = reqwest::Url::parse(&normal).ok()?.origin();
    origin.is_tuple().then(|| origin.ascii_serialization())
}

/// Enregistre le jeton d'un site, lié à l'origine de `base_url` ; `None` (ou vide) le retire.
pub fn save_token(
    secrets: &dyn SecretStore,
    site_id: &str,
    base_url: &str,
    token: Option<&str>,
) -> Result<(), Error> {
    match token.map(str::trim).filter(|t| !t.is_empty()) {
        Some(token) => {
            let origin = origin_of(base_url).ok_or_else(|| err!(InvalidUrl, base_url))?;
            secrets.set(&token_key(site_id), token)?;
            secrets.set(&origin_key(site_id), &origin)
        }
        None => {
            secrets.delete(&token_key(site_id))?;
            secrets.delete(&origin_key(site_id))
        }
    }
}

/// Jeton du site pour l'adresse `base_url`. L'adresse est fournie par l'interface à chaque
/// appel : le jeton n'en sort que vers l'origine pour laquelle il a été saisi (modifier
/// l'adresse d'un site, même le temps de la frappe, l'enverrait sinon à un autre hôte). Un
/// jeton d'avant ce contrôle est lié à l'adresse de sa première utilisation.
pub fn token_for(
    secrets: &dyn SecretStore,
    site_id: &str,
    base_url: &str,
) -> Result<Option<String>, Error> {
    let Some(token) = secrets.get(&token_key(site_id))? else {
        return Ok(None);
    };
    let origin = origin_of(base_url).ok_or_else(|| err!(InvalidUrl, base_url))?;
    match secrets.get(&origin_key(site_id))? {
        Some(saved) if saved == origin => Ok(Some(token)),
        Some(_) => {
            let host = origin.split("://").last().unwrap_or(&origin).to_string();
            Err(err!(MissingToken, host))
        }
        None => {
            secrets.set(&origin_key(site_id), &origin)?;
            Ok(Some(token))
        }
    }
}

/// Vérifie l'adresse puis les identifiants : `{ serverTitle, version, deploymentType, user }`.
pub async fn test(site: &SiteInput, token: Option<String>) -> Result<Value, Error> {
    use_site(site, token)?;
    jira()
        .connector
        .test(Some(&site.id))
        .await
        .map_err(kit::error)
}

/// Tickets d'un site cités dans les commits, en une requête par lot de clés ; les tickets
/// supprimés ou invisibles pour ce compte sont omis.
pub async fn issues(
    site: &SiteInput,
    token: Option<String>,
    keys: &[String],
) -> Result<Vec<JiraIssue>, Error> {
    if keys.is_empty() {
        return Ok(Vec::new());
    }
    use_site(site, token)?;
    jira()
        .connector
        .issues(keys, Some(&site.id))
        .await
        .map_err(kit::error)
}

/// Tickets assignés au compte connecté et pas encore terminés, les plus récents d'abord ;
/// vide en lecture anonyme.
pub async fn my_issues(site: &SiteInput, token: Option<String>) -> Result<Vec<JiraIssue>, Error> {
    use_site(site, token)?;
    let list = jira()
        .connector
        .my_issues(Some(&site.id), MY_ISSUES)
        .await
        .map_err(kit::error)?;
    Ok(list.issues)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site(auth: AuthKind) -> SiteInput {
        serde_json::from_value(json!({
            "id": "acme", "name": " Acme ", "baseUrl": "acme.atlassian.net/",
            "deployment": "cloud", "auth": auth_name(auth), "username": "moi@acme.fr",
            // Champs propres à l'interface, ignorés.
            "enabled": true, "projects": ["GSN"], "scope": "", "hasToken": true
        }))
        .unwrap()
    }

    fn auth_name(auth: AuthKind) -> &'static str {
        match auth {
            AuthKind::None => "none",
            AuthKind::Basic => "basic",
            AuthKind::Bearer => "bearer",
        }
    }

    #[test]
    fn site_de_l_interface_pour_le_kit() {
        let kit = site(AuthKind::Basic).to_kit(Some("secret".into())).unwrap();
        assert_eq!(kit.name, "Acme");
        assert_eq!(kit.base_url, "https://acme.atlassian.net");
        assert_eq!(
            kit.auth,
            AtlassianAuth::Basic {
                username: "moi@acme.fr".into(),
                token: "secret".into()
            }
        );
        assert!(!kit.local_network);
        assert_eq!(
            site(AuthKind::None).to_kit(Some("x".into())).unwrap().auth,
            AtlassianAuth::None
        );
        assert_eq!(token_key("acme"), "jira:acme:token");
    }

    /// Le jeton ne sort que pour l'origine où il a été saisi ; un jeton plus ancien (sans
    /// origine notée) est lié à sa première adresse.
    #[test]
    fn jeton_lie_a_l_adresse_du_site() {
        let secrets = crate::secrets::MemoryStore::default();
        save_token(&secrets, "acme", "acme.atlassian.net/", Some(" secret ")).unwrap();
        let token = |url: &str| token_for(&secrets, "acme", url);
        assert_eq!(
            token("https://acme.atlassian.net").unwrap().as_deref(),
            Some("secret")
        );
        // Même origine, chemin différent : toujours le même site.
        assert_eq!(
            token("acme.atlassian.net/jira/").unwrap().as_deref(),
            Some("secret")
        );
        // Autre hôte, autre schéma, autre port : refusé, le jeton ne part pas.
        for other in [
            "https://evil.example",
            "http://acme.atlassian.net",
            "acme.atlassian.net:8443",
            "acme.atlassian.ne",
        ] {
            let error = token(other).unwrap_err();
            assert_eq!(error.code, gitsune_core::ErrorCode::MissingToken, "{other}");
        }
        assert_eq!(
            token("").unwrap_err().code,
            gitsune_core::ErrorCode::InvalidUrl
        );
        // Retiré : ni jeton ni origine.
        save_token(&secrets, "acme", "", None).unwrap();
        assert_eq!(token("https://acme.atlassian.net").unwrap(), None);
        assert_eq!(secrets.get(&origin_key("acme")).unwrap(), None);

        // Jeton d'une version précédente : lié à la première adresse utilisée.
        secrets.set(&token_key("vieux"), "t").unwrap();
        assert_eq!(
            token_for(&secrets, "vieux", "jira.exemple.fr")
                .unwrap()
                .as_deref(),
            Some("t")
        );
        assert!(token_for(&secrets, "vieux", "autre.exemple.fr").is_err());
        assert_eq!(
            token_for(&secrets, "inconnu", "jira.exemple.fr").unwrap(),
            None
        );
    }

    #[test]
    fn sites_ajoutes_et_remplaces() {
        use_site(&site(AuthKind::Bearer), Some("a".into())).unwrap();
        use_site(&site(AuthKind::Bearer), Some("b".into())).unwrap();
        let sites: Vec<_> = jira()
            .connector
            .sites()
            .into_iter()
            .filter(|s| s.id == "acme")
            .collect();
        assert_eq!(sites.len(), 1);
        // Adresse normalisée par le kit, jeton à jour.
        assert_eq!(sites[0].base_url, "https://acme.atlassian.net");
        assert_eq!(sites[0].auth.token(), Some("b"));
        let bad = SiteInput {
            base_url: "file:///etc".into(),
            id: "x".into(),
            ..site(AuthKind::None)
        };
        assert_eq!(
            use_site(&bad, None).unwrap_err().code,
            gitsune_core::ErrorCode::InvalidUrl
        );
    }
}
