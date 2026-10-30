//! Connecteur Jira facultatif (repris d'Inkoi) : titre, statut, type, priorité et personne
//! assignée des tickets cités dans les commits (`PROJ-123`), au lieu d'un simple lien.
//!
//! Jira Cloud (adresse e-mail + jeton d'API) et Jira Server / Data Center (jeton d'accès
//! personnel, identifiant + mot de passe, ou lecture anonyme). Les sites (sans secret) sont
//! gardés par l'interface ; le jeton va au trousseau du système, jamais à l'interface. Les
//! tickets sont demandés par lots (`key in (…)`, une requête pour tous ceux d'un écran).

use reqwest::{StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use gitsune_core::{err, Error};

/// Clés par requête : bien au-delà d'un écran du graphe, sous la limite de Jira Cloud.
const BATCH_SIZE: usize = 100;
/// Champs demandés : ce qu'affichent la pastille et sa carte, rien de plus.
const FIELDS: &str = "summary,status,issuetype,priority,assignee,updated";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Deployment {
    #[default]
    Cloud,
    /// Jira Server ou Data Center, hébergé par l'entreprise.
    Server,
}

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

/// Site Jira tel que l'interface le connaît (sans secret).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JiraSite {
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
}

impl JiraSite {
    fn label(&self) -> String {
        if self.name.trim().is_empty() {
            self.base_url.clone()
        } else {
            self.name.clone()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JiraStatus {
    pub name: String,
    /// `new` (à faire), `indeterminate` (en cours) ou `done` (terminé) : sert à la couleur.
    pub category: String,
}

/// Ticket simplifié, identique pour Cloud et auto-hébergé.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JiraIssue {
    pub key: String,
    /// Adresse du ticket dans Jira (`…/browse/KEY`).
    pub url: String,
    pub summary: String,
    pub status: Option<JiraStatus>,
    pub issue_type: Option<String>,
    pub priority: Option<String>,
    pub assignee: Option<String>,
    pub updated: Option<String>,
}

/// Résultat d'un test de connexion.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JiraTest {
    pub server_title: Option<String>,
    pub version: Option<String>,
    /// Nom affiché du compte connecté (absent en lecture anonyme).
    pub user: Option<String>,
}

/// Clé du jeton d'un site dans le trousseau.
pub fn token_key(site_id: &str) -> String {
    format!("jira:{site_id}:token")
}

/// `acme.atlassian.net/` → `https://acme.atlassian.net` ; seules les adresses http(s) sont admises.
pub fn normalize_base_url(input: &str) -> Result<String, Error> {
    let trimmed = input.trim();
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_owned()
    } else {
        format!("https://{trimmed}")
    };
    let url = Url::parse(&with_scheme).map_err(|_| err!(InvalidUrl, input))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(err!(InvalidUrl, input));
    }
    Ok(format!(
        "{}{}",
        url.origin().ascii_serialization(),
        url.path().trim_end_matches('/')
    ))
}

/// Clé de ticket normalisée en majuscules (`HHH-1`, `ABC2-42`, `MY_PROJ-7`), ou `None`.
pub fn parse_key(input: &str) -> Option<String> {
    let key = input.trim().to_ascii_uppercase();
    let (project, number) = key.split_once('-')?;
    let mut chars = project.chars();
    let valid_project = chars.next().is_some_and(|c| c.is_ascii_uppercase())
        && chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
    let valid_number = !number.is_empty() && number.chars().all(|c| c.is_ascii_digit());
    (valid_project && valid_number).then_some(key)
}

fn text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// Ticket d'une réponse JSON de Jira (`/issue/KEY` ou résultat de recherche).
fn issue_of(json: &Value, base_url: &str) -> Option<JiraIssue> {
    let key = text(&json["key"])?;
    let fields = &json["fields"];
    Some(JiraIssue {
        url: format!("{base_url}/browse/{key}"),
        summary: text(&fields["summary"]).unwrap_or_default(),
        status: text(&fields["status"]["name"]).map(|name| JiraStatus {
            name,
            category: text(&fields["status"]["statusCategory"]["key"])
                .unwrap_or_else(|| "new".into()),
        }),
        issue_type: text(&fields["issuetype"]["name"]),
        priority: text(&fields["priority"]["name"]),
        assignee: text(&fields["assignee"]["displayName"])
            .or_else(|| text(&fields["assignee"]["name"])),
        updated: text(&fields["updated"]),
        key,
    })
}

/// Clés citées dans les erreurs JQL de Jira : « An issue with key 'PAY-404' does not exist
/// for field 'key'. », ou « La valeur 'PAY-404' n'existe pas… » selon la langue.
fn missing_keys(body: &Value) -> Vec<String> {
    body["errorMessages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .flat_map(|message| {
            message
                .split(['\'', '"', '«', '»', ' '])
                .filter_map(parse_key)
        })
        .collect()
}

/// Erreur lisible d'une réponse HTTP en échec.
fn http_error(site: &JiraSite, status: StatusCode, body: &Value) -> Error {
    let detail = body["errorMessages"][0].as_str().map(str::to_owned);
    let error = match status {
        StatusCode::UNAUTHORIZED => err!(TokenRejected, site.label()),
        StatusCode::FORBIDDEN => err!(Forbidden, site.label()),
        StatusCode::NOT_FOUND => err!(ProviderNotFound, site.label()),
        other => err!(ProviderApi, site.label()).detail(other),
    };
    match detail {
        Some(detail) => error.detail(detail),
        None => error,
    }
}

/// Requête GET : le statut et le corps ; n'échoue que si Jira est injoignable.
async fn send(
    http: &reqwest::Client,
    site: &JiraSite,
    token: Option<&str>,
    path: &str,
    query: &[(&str, &str)],
) -> Result<(StatusCode, Value), Error> {
    let base = normalize_base_url(&site.base_url)?;
    let mut url = Url::parse(&format!("{base}{path}")).map_err(|_| err!(InvalidUrl, &base))?;
    url.query_pairs_mut().extend_pairs(query);
    let mut request = http
        .get(url)
        .header(reqwest::header::ACCEPT, "application/json");
    request = match (site.auth, token.filter(|t| !t.is_empty())) {
        (AuthKind::None, _) => request,
        (AuthKind::Basic, Some(token)) => request.basic_auth(&site.username, Some(token)),
        (AuthKind::Bearer, Some(token)) => request.bearer_auth(token),
        (_, None) => return Err(err!(MissingToken, site.label())),
    };
    let response = request
        .send()
        .await
        .map_err(|e| err!(Network, site.label()).detail(e))?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    Ok((status, body))
}

async fn get(
    http: &reqwest::Client,
    site: &JiraSite,
    token: Option<&str>,
    path: &str,
    query: &[(&str, &str)],
) -> Result<Value, Error> {
    let (status, body) = send(http, site, token, path, query).await?;
    if status.is_success() {
        Ok(body)
    } else {
        Err(http_error(site, status, &body))
    }
}

/// Tickets `requested` d'un site, par lots de [`BATCH_SIZE`] ; les clés invalides, supprimées
/// ou invisibles pour ce compte sont omises.
pub async fn issues(
    http: &reqwest::Client,
    site: &JiraSite,
    token: Option<&str>,
    requested: &[String],
) -> Result<Vec<JiraIssue>, Error> {
    let mut keys: Vec<String> = Vec::new();
    for key in requested.iter().filter_map(|k| parse_key(k)) {
        if !keys.contains(&key) {
            keys.push(key);
        }
    }
    let base = normalize_base_url(&site.base_url)?;
    let mut found = Vec::new();
    for chunk in keys.chunks(BATCH_SIZE) {
        found.extend(batch(http, site, token, &base, chunk).await?);
    }
    Ok(found)
}

async fn batch(
    http: &reqwest::Client,
    site: &JiraSite,
    token: Option<&str>,
    base: &str,
    keys: &[String],
) -> Result<Vec<JiraIssue>, Error> {
    let mut keys = keys.to_vec();
    // Jira Cloud refuse toute la requête si une clé n'existe pas (ou est invisible) : les
    // clés citées dans l'erreur sont retirées et la requête relancée une fois.
    for attempt in 0..2 {
        if keys.is_empty() {
            return Ok(Vec::new());
        }
        let jql = format!("key in ({})", keys.join(", "));
        let limit = keys.len().to_string();
        let mut params = vec![
            ("jql", jql.as_str()),
            ("maxResults", limit.as_str()),
            ("fields", FIELDS),
        ];
        let path = match site.deployment {
            Deployment::Cloud => "/rest/api/3/search/jql",
            Deployment::Server => {
                // Auto-hébergé : une clé inconnue devient un simple avertissement.
                params.push(("validateQuery", "warn"));
                "/rest/api/2/search"
            }
        };
        let (status, body) = send(http, site, token, path, &params).await?;
        if status.is_success() {
            return Ok(body["issues"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|issue| issue_of(issue, base))
                .collect());
        }
        if status == StatusCode::BAD_REQUEST && attempt == 0 {
            let missing = missing_keys(&body);
            if !missing.is_empty() {
                keys.retain(|k| !missing.contains(k));
                continue;
            }
        }
        return Err(http_error(site, status, &body));
    }
    Ok(Vec::new())
}

/// Tickets en cours au plus, pour « Mon travail ».
const MY_ISSUES: usize = 50;

/// Tickets assignés au compte connecté et pas encore terminés, du plus récemment modifié
/// au plus ancien (« Mon travail »). Vide en lecture anonyme : aucun compte à qui assigner.
pub async fn my_issues(
    http: &reqwest::Client,
    site: &JiraSite,
    token: Option<&str>,
) -> Result<Vec<JiraIssue>, Error> {
    if site.auth == AuthKind::None {
        return Ok(Vec::new());
    }
    let base = normalize_base_url(&site.base_url)?;
    let jql = "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC";
    let limit = MY_ISSUES.to_string();
    let params = [
        ("jql", jql),
        ("maxResults", limit.as_str()),
        ("fields", FIELDS),
    ];
    let path = match site.deployment {
        Deployment::Cloud => "/rest/api/3/search/jql",
        Deployment::Server => "/rest/api/2/search",
    };
    let body = get(http, site, token, path, &params).await?;
    Ok(body["issues"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|issue| issue_of(issue, &base))
        .collect())
}

/// Vérifie l'adresse et les identifiants : titre et version du serveur, compte connecté.
pub async fn test(
    http: &reqwest::Client,
    site: &JiraSite,
    token: Option<&str>,
) -> Result<JiraTest, Error> {
    let info = get(http, site, token, "/rest/api/2/serverInfo", &[]).await?;
    let user = if site.auth == AuthKind::None {
        None
    } else {
        let me = get(http, site, token, "/rest/api/2/myself", &[]).await?;
        text(&me["displayName"])
    };
    Ok(JiraTest {
        server_title: text(&info["serverTitle"]),
        version: text(&info["version"]),
        user,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn adresses_et_cles() {
        assert_eq!(
            normalize_base_url("acme.atlassian.net/").unwrap(),
            "https://acme.atlassian.net"
        );
        assert_eq!(
            normalize_base_url("https://issues.apache.org/jira/").unwrap(),
            "https://issues.apache.org/jira"
        );
        assert!(normalize_base_url("file:///etc/passwd").is_err());
        assert!(normalize_base_url("").is_err());
        assert_eq!(parse_key(" gsn-42 ").as_deref(), Some("GSN-42"));
        assert_eq!(parse_key("MY_PROJ-7").as_deref(), Some("MY_PROJ-7"));
        assert_eq!(parse_key("2FA-1"), None);
        assert_eq!(parse_key("GSN-"), None);
        assert_eq!(parse_key("GSN-4a"), None);
    }

    #[test]
    fn ticket_et_cles_manquantes() {
        let issue = issue_of(
            &json!({
                "key": "GSN-42",
                "fields": {
                    "summary": "Graphe : voies",
                    "status": { "name": "En cours", "statusCategory": { "key": "indeterminate" } },
                    "issuetype": { "name": "Bug" },
                    "priority": { "name": "High" },
                    "assignee": { "displayName": "Ada Lovelace" },
                    "updated": "2026-10-30T10:00:00.000+0100"
                }
            }),
            "https://acme.atlassian.net",
        )
        .unwrap();
        assert_eq!(issue.url, "https://acme.atlassian.net/browse/GSN-42");
        assert_eq!(issue.status.unwrap().category, "indeterminate");
        assert_eq!(issue.assignee.as_deref(), Some("Ada Lovelace"));
        // Ticket non assigné : pas de personne.
        let bare = issue_of(&json!({ "key": "GSN-1", "fields": {} }), "https://x").unwrap();
        assert_eq!(bare.assignee, None);
        assert_eq!(bare.status, None);
        assert_eq!(
            missing_keys(&json!({ "errorMessages": [
                "An issue with key 'PAY-404' does not exist for field 'key'.",
                "La valeur « OPS-9 » n'existe pas pour le champ « key »."
            ]})),
            ["PAY-404", "OPS-9"]
        );
    }
}
