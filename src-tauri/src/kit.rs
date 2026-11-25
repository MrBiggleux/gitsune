//! Passerelle vers le kit du Bestiaire (sous-module `vendor/bestiaire`, docs/ARCHITECTURE.md) :
//! réglages du client HTTP de Gitsune, service IA (`bestiaire-ai`) avec le trousseau de
//! Gitsune, erreurs codées du kit converties en erreurs de Gitsune (que l'interface traduit
//! déjà), et conversion des types du kit vers ceux du contrat commun
//! des hébergeurs (mêmes noms, même sérialisation : camelCase, énumérations en kebab-case,
//! dates en secondes Unix ; les champs propres à Azure DevOps ou GitLab prennent leur valeur
//! par défaut).

use std::sync::Arc;

use bestiaire_ai::{Ai, AiClient};
use bestiaire_connectors::{Error as KitError, ErrorCode as Kit};
use bestiaire_net::{AppIdentity, ClientConfig};
use bestiaire_secrets::SecretError;
use gitsune_core::{err, Error, ErrorCode};
use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::secrets::SecretStore;

/// Identité de Gitsune pour les clients HTTP du kit (user agent `Gitsune/x.y.z`).
fn identity() -> AppIdentity {
    AppIdentity::new("Gitsune", env!("CARGO_PKG_VERSION"))
}

/// Client HTTP du kit avec l'identité de Gitsune.
pub fn client_config() -> ClientConfig {
    ClientConfig::new(identity())
}

/// Trousseau de Gitsune (service `gitsune`, avec son cache) prêté au kit : les clés d'API
/// restent rangées sous `ai:<fournisseur>`, celles déjà enregistrées sont lues telles quelles.
struct Secrets(Arc<dyn SecretStore>);

fn secret_error(e: Error) -> SecretError {
    SecretError::Unavailable(e.detail.unwrap_or_else(|| format!("{:?}", e.code)))
}

impl bestiaire_secrets::SecretStore for Secrets {
    fn get(&self, key: &str) -> Result<Option<String>, SecretError> {
        self.0.get(key).map_err(secret_error)
    }

    fn set(&self, key: &str, value: &str) -> Result<(), SecretError> {
        self.0.set(key, value).map_err(secret_error)
    }

    fn delete(&self, key: &str) -> Result<(), SecretError> {
        self.0.delete(key).map_err(secret_error)
    }
}

/// Service IA du kit (fournisseurs, flux annulables, Copilot CLI, clés au trousseau), sans
/// règle du poste : Gitsune n'en a pas.
pub fn ai(secrets: Arc<dyn SecretStore>) -> Result<Ai, Error> {
    let client = AiClient::new(identity()).map_err(ai_error)?;
    Ok(Ai::new(client, Arc::new(Secrets(secrets))).with_policy(ai_policy()))
}

/// Variable de la règle du poste pour l'IA (posée par l'administrateur : GPO, MDM, profil) :
/// `off` coupe toutes les fonctions IA (aides, assistant, serveur MCP), `local` ne permet que
/// le modèle local (ni agents de code, ni services en ligne).
pub const AI_POLICY_VARIABLE: &str = "GITSUNE_AI";

/// Règle du poste, lue dans l'environnement.
pub fn ai_policy() -> bestiaire_ai::Policy {
    bestiaire_ai::Policy::from_env(AI_POLICY_VARIABLE)
}

/// Agents de code (Copilot CLI, Claude Code, modèles en ligne) permis par la règle du poste ;
/// sinon `aiDisabled` (sujet : la variable).
pub fn check_agents(policy: bestiaire_ai::Policy) -> Result<(), Error> {
    if policy.disabled || policy.local_only {
        return Err(Error::new(ErrorCode::AiDisabled).subject(AI_POLICY_VARIABLE));
    }
    Ok(())
}

/// Erreur de la couche IA du kit → erreur de Gitsune : même sujet, même détail. Les codes
/// génériques renommés par le kit reprennent leur nom de Gitsune (`processFailed` →
/// `commandFailed`, `internal` → `task`, `aiKeystore` → `keyringUnavailable`) ; `aiProvider`
/// remplace `providerApi` pour les services d'IA.
pub fn ai_error(e: bestiaire_ai::Error) -> Error {
    use bestiaire_ai::ErrorCode as Ai;
    let code = match e.code {
        Ai::AiKeyMissing => ErrorCode::AiKeyMissing,
        Ai::AiKeyRejected => ErrorCode::AiKeyRejected,
        Ai::AiKeystore => ErrorCode::KeyringUnavailable,
        Ai::AiBusy => ErrorCode::AiBusy,
        Ai::AiContextExceeded => ErrorCode::AiContextExceeded,
        Ai::AiModelMissing => ErrorCode::AiModelMissing,
        Ai::AiServerUnreachable => ErrorCode::AiServerUnreachable,
        Ai::AiRefused => ErrorCode::AiRefused,
        Ai::CopilotMissing => ErrorCode::CopilotMissing,
        Ai::CopilotLogin => ErrorCode::CopilotLogin,
        Ai::ProcessFailed => ErrorCode::CommandFailed,
        Ai::Io => ErrorCode::Io,
        Ai::Internal => ErrorCode::Task,
        Ai::InvalidUrl => ErrorCode::InvalidUrl,
        Ai::Blocked => ErrorCode::Blocked,
        Ai::Timeout => ErrorCode::Timeout,
        Ai::Network => ErrorCode::Network,
        // Règle du poste (jamais : Gitsune n'en a pas) et demande impossible (paramètre non
        // pris en charge) : erreur du service, le code du kit reste lisible dans le détail.
        Ai::AiDisabled => ErrorCode::AiDisabled,
        Ai::AiProvider | Ai::InvalidInput => ErrorCode::AiProvider,
    };
    let mut out = Error::new(code);
    out.subject = e.subject;
    out.detail = match (e.code, e.detail) {
        (Ai::InvalidInput, Some(detail)) => Some(format!("{} : {detail}", e.code.as_str())),
        (Ai::InvalidInput, None) => Some(e.code.as_str().to_string()),
        (_, detail) => detail,
    };
    out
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
        Kit::TooLarge => ErrorCode::DownloadTooLarge,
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

    #[test]
    fn regle_du_poste() {
        use bestiaire_ai::{Error as AiError, ErrorCode as Ai, Policy};
        let e = ai_error(AiError::new(Ai::AiDisabled).subject(AI_POLICY_VARIABLE));
        assert_eq!(e.code, ErrorCode::AiDisabled);
        assert_eq!(e.subject.as_deref(), Some("GITSUNE_AI"));
        assert!(check_agents(Policy::parse(None)).is_ok());
        assert!(check_agents(Policy::parse(Some("on"))).is_ok());
        for value in ["off", "local", "0", "Disabled"] {
            let e = check_agents(Policy::parse(Some(value))).unwrap_err();
            assert_eq!(e.code, ErrorCode::AiDisabled, "{value}");
        }
    }

    #[test]
    fn erreurs_de_la_couche_ia() {
        use bestiaire_ai::{Error as AiError, ErrorCode as Ai};
        let e = ai_error(
            AiError::new(Ai::AiBusy)
                .subject("api.anthropic.com")
                .detail("529"),
        );
        assert_eq!(e.code, ErrorCode::AiBusy);
        assert_eq!(e.subject.as_deref(), Some("api.anthropic.com"));
        assert_eq!(e.detail.as_deref(), Some("529"));
        assert_eq!(
            ai_error(AiError::new(Ai::ProcessFailed)).code,
            ErrorCode::CommandFailed
        );
        let e = ai_error(
            AiError::new(Ai::InvalidInput)
                .subject("tools")
                .detail("copilot"),
        );
        assert_eq!(
            (e.code, e.detail.as_deref()),
            (ErrorCode::AiProvider, Some("invalidInput : copilot"))
        );
        // Chaque code du kit devient un code que l'interface traduit (français : référence).
        let messages = include_str!("../../src/i18n/locales/fr/errors.ts");
        for code in Ai::ALL {
            let converted = serde_json::to_value(ai_error(AiError::new(code)).code).unwrap();
            let key = format!("\n  {}:", converted.as_str().unwrap());
            assert!(messages.contains(&key), "{code:?} → {key}");
        }
    }

    #[test]
    fn trousseau_prete_au_kit() {
        use bestiaire_ai::Provider;
        let store = Arc::new(crate::secrets::MemoryStore::default());
        let ai = ai(store.clone()).unwrap();
        ai.set_key(Provider::Anthropic, Some(" sk-ant-test "))
            .unwrap();
        // Même nom qu'avant le kit : les clés déjà enregistrées restent lues.
        assert_eq!(
            store.get("ai:anthropic").unwrap().as_deref(),
            Some("sk-ant-test")
        );
        assert!(ai.key_status().unwrap().anthropic_key);
        ai.set_key(Provider::Anthropic, None).unwrap();
        assert_eq!(store.get("ai:anthropic").unwrap(), None);
    }

    /// Service IA de Gitsune de bout en bout contre un faux serveur local (API Chat
    /// Completions) : liste des modèles, texte en flux (accent coupé entre deux paquets),
    /// serveur arrêté.
    #[test]
    fn modele_local_de_bout_en_bout() {
        use std::io::{Read, Write};

        use bestiaire_ai::{Prompt, Provider, Target};

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming().take(2) {
                let mut stream = stream.unwrap();
                let mut request = [0u8; 4096];
                let n = stream.read(&mut request).unwrap();
                let request = String::from_utf8_lossy(&request[..n]).to_string();
                if request.starts_with("GET /v1/models") {
                    let body = r#"{"data":[{"id":"qwen3-8b"},{"id":"Gemma-3"}]}"#;
                    // `connection: close` : sans cela, le client garde la connexion et peut
                    // la réutiliser pour le POST suivant alors que ce serveur l'a refermée
                    // (« connection reset by peer », aléatoire sur la CI).
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    continue;
                }
                let _ = stream.write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n",
                );
                let event = "data: {\"choices\":[{\"delta\":{\"content\":\"fix: corrigé\"}}]}\n\n";
                let (a, b) = event.as_bytes().split_at(event.find('é').unwrap() + 1);
                let _ = stream.write_all(a);
                let _ = stream.flush();
                std::thread::sleep(std::time::Duration::from_millis(20));
                let _ = stream.write_all(b);
                let _ = stream.write_all(b"data: [DONE]\n\n");
            }
        });
        let ai = ai(Arc::new(crate::secrets::MemoryStore::default())).unwrap();
        let target = Target::new(Provider::Local, "qwen3-8b").endpoint(endpoint);
        let models = tauri::async_runtime::block_on(ai.models(&target, None)).unwrap();
        assert!(models.contains(&"qwen3-8b".to_string()) && models.len() == 2);
        let mut chunks = String::new();
        let text = tauri::async_runtime::block_on(ai.complete(
            "op",
            &target,
            &Prompt::new("s", "u").max_tokens(100),
            |t| chunks.push_str(t),
        ))
        .unwrap();
        assert_eq!(
            (text.text.as_str(), text.cancelled),
            ("fix: corrigé", false)
        );
        assert_eq!(chunks, "fix: corrigé");
        // Plus personne n'écoute : serveur injoignable.
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let gone = format!("http://{}/v1", closed.local_addr().unwrap());
        drop(closed);
        let target = Target::new(Provider::Local, "").endpoint(gone);
        let error = tauri::async_runtime::block_on(ai.models(&target, None)).unwrap_err();
        assert_eq!(ai_error(error).code, ErrorCode::AiServerUnreachable);
    }
}
