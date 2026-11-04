//! Comptes (GitHub, Azure DevOps, GitLab…) : métadonnées dans `accounts.json` (dossier de
//! configuration de l'application), secrets dans le trousseau du système.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use gitsune_core::hosted::{parse_remote_url, url_host};
use gitsune_core::types::ProviderKind;
use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};

use crate::secrets::{passphrase_key, ssh_key_passphrase_key, token_key, SecretStore};

/// Façon de s'authentifier auprès de l'hébergeur.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AccountAuth {
    /// Jeton personnel (PAT) rangé dans le trousseau.
    #[default]
    Token,
    /// Azure DevOps Services : connexion Microsoft Entra ID (SSO, code à saisir dans le
    /// navigateur). Le trousseau garde le jeton d'actualisation ; les jetons d'accès, d'une
    /// heure, restent en mémoire.
    Entra,
    /// Azure DevOps Server : compte Windows de la session (Kerberos / NTLM), sans secret.
    Windows,
}

/// Jeton de remplacement d'un compte Windows : jamais envoyé, il fait passer la requête
/// par WinHTTP avec l'identité de la session (`providers::azure::execute`).
pub const WINDOWS_AUTH: &str = "\u{1}windows-integrated";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub provider: ProviderKind,
    pub label: String,
    pub host: String,
    pub username: String,
    pub email: Option<String>,
    /// Azure DevOps : organisation (dev.azure.com) ou chemin de la collection sur un
    /// serveur (`tfs/DefaultCollection`).
    pub organization: Option<String>,
    #[serde(default)]
    pub auth: AccountAuth,
    /// Tenant Entra ID de l'organisation (connexion Microsoft), trouvé à la connexion.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tenant: Option<String>,
    /// Filtre des noms de dépôts (`equipe-*  !*-legacy`) : dépôts proposés au clone,
    /// pull requests de l'organisation. Sans effet sur l'accès (ce n'est pas une sécurité).
    #[serde(default)]
    pub repo_filter: Option<String>,
    pub ssh_key_path: Option<String>,
    pub avatar_url: Option<String>,
    /// Copie de l'état du trousseau, pour ne pas l'interroger à chaque affichage.
    #[serde(default)]
    pub has_token: bool,
    #[serde(default)]
    pub has_ssh_passphrase: bool,
    /// Compte par défaut pour son hôte : utilisé quand aucun compte n'est choisi pour le
    /// dépôt et qu'aucun ne correspond à son propriétaire (au plus un par hôte).
    #[serde(default)]
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    pub id: Option<String>,
    pub provider: ProviderKind,
    pub label: String,
    pub host: String,
    pub username: String,
    pub email: Option<String>,
    pub organization: Option<String>,
    #[serde(default)]
    pub auth: AccountAuth,
    /// Connexion Microsoft terminée (`entra_wait`) dont le jeton est à enregistrer : le
    /// jeton lui-même ne passe jamais par l'interface.
    #[serde(default)]
    pub entra_flow: Option<String>,
    /// Connexion par code GitHub terminée (`github_device_wait`) dont le jeton OAuth est à
    /// enregistrer comme jeton du compte ; le jeton ne passe jamais par l'interface.
    #[serde(default)]
    pub device_flow: Option<String>,
    /// Tenant de cette connexion (renseigné par le moteur, jamais par l'interface).
    #[serde(skip_deserializing, default)]
    pub tenant: Option<String>,
    #[serde(default)]
    pub repo_filter: Option<String>,
    pub ssh_key_path: Option<String>,
    /// `None` : inchangé ; chaîne vide : supprimé.
    pub token: Option<String>,
    pub ssh_passphrase: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountCheck {
    pub ok: bool,
    pub username: Option<String>,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    /// Adresse publique du compte (préremplit l'adresse des commits).
    pub email: Option<String>,
    pub error: Option<Error>,
    /// Portées utiles à Gitsune que le jeton n'a pas (jeton classique GitHub : lues dans
    /// `X-OAuth-Scopes` ; vide si on ne peut pas le savoir, jeton à granularité fine compris).
    #[serde(default)]
    pub missing_scopes: Vec<String>,
}

pub fn default_host(provider: ProviderKind) -> &'static str {
    match provider {
        ProviderKind::Github => "github.com",
        ProviderKind::Azure => "dev.azure.com",
        ProviderKind::Gitlab => "gitlab.com",
        ProviderKind::Bitbucket => "bitbucket.org",
        ProviderKind::Generic => "",
    }
}

/// Hôte normalisé : Azure DevOps a plusieurs noms (visualstudio.com, ssh.dev.azure.com).
fn normalize_host(host: &str) -> String {
    let host = host.trim().to_ascii_lowercase();
    let host = host
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/')
        .to_string();
    if host == "ssh.dev.azure.com"
        || host == "vs-ssh.visualstudio.com"
        || host.ends_with(".visualstudio.com")
    {
        "dev.azure.com".into()
    } else {
        host
    }
}

pub struct AccountStore {
    file: PathBuf,
    accounts: Mutex<Vec<Account>>,
    pub secrets: Arc<dyn SecretStore>,
}

impl AccountStore {
    pub fn load(file: PathBuf, secrets: Arc<dyn SecretStore>) -> Self {
        let accounts = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            file,
            accounts: Mutex::new(accounts),
            secrets,
        }
    }

    pub fn list(&self) -> Vec<Account> {
        self.accounts.lock().map(|a| a.clone()).unwrap_or_default()
    }

    pub fn get(&self, id: &str) -> Result<Account, Error> {
        self.list()
            .into_iter()
            .find(|a| a.id == id)
            .ok_or_else(|| err!(AccountNotFound, id))
    }

    fn persist(&self, accounts: &[Account]) -> Result<(), Error> {
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(accounts).map_err(|e| err!(Io).detail(e))?;
        std::fs::write(&self.file, text)?;
        Ok(())
    }

    pub fn save(&self, input: AccountInput) -> Result<Account, Error> {
        let label = input.label.trim();
        if label.is_empty() {
            bail!(AccountLabelRequired);
        }
        let host = if input.host.trim().is_empty() {
            default_host(input.provider).to_string()
        } else {
            normalize_host(&input.host)
        };
        if host.is_empty() {
            bail!(AccountHostRequired);
        }
        if input.provider == ProviderKind::Azure
            && input
                .organization
                .as_deref()
                .is_none_or(|o| o.trim().is_empty())
        {
            bail!(AzureOrganizationRequired);
        }
        check_auth(input.provider, &host, input.auth)?;
        let mut accounts = self.accounts.lock().map_err(|e| err!(Task).detail(e))?;
        let existing = input
            .id
            .as_ref()
            .and_then(|id| accounts.iter().position(|a| &a.id == id));
        let previous = existing.map(|i| accounts[i].clone());
        let id = previous
            .as_ref()
            .map(|a| a.id.clone())
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

        let mut has_token = previous.as_ref().is_some_and(|a| a.has_token);
        // Autre hôte ou autre hébergeur : le jeton enregistré n'y est jamais envoyé (faute
        // de frappe, adresse suggérée…), il faut le saisir à nouveau.
        // Changer de mode de connexion demande aussi le nouveau secret.
        let moved = previous.as_ref().is_some_and(|p| {
            p.host != host || p.provider != input.provider || p.auth != input.auth
        });
        if moved
            && has_token
            && input.auth != AccountAuth::Windows
            && input.token.as_deref().is_none_or(|t| t.trim().is_empty())
        {
            bail!(MissingToken, label);
        }
        if input.auth == AccountAuth::Windows {
            // Aucun secret : la session Windows suffit.
            self.secrets.delete(&token_key(&id))?;
            has_token = true;
        } else if let Some(token) = &input.token {
            if token.trim().is_empty() {
                self.secrets.delete(&token_key(&id))?;
                has_token = false;
            } else {
                self.secrets.set(&token_key(&id), token.trim())?;
                has_token = true;
            }
        }
        let mut has_pass = previous.as_ref().is_some_and(|a| a.has_ssh_passphrase);
        if let Some(pass) = &input.ssh_passphrase {
            if pass.is_empty() {
                self.secrets.delete(&passphrase_key(&id))?;
                has_pass = false;
            } else {
                self.secrets.set(&passphrase_key(&id), pass)?;
                has_pass = true;
            }
        }
        let clean = |s: Option<String>| s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        let account = Account {
            id: id.clone(),
            provider: input.provider,
            label: label.to_string(),
            host,
            username: input.username.trim().to_string(),
            email: clean(input.email),
            organization: clean(input.organization),
            auth: input.auth,
            tenant: match input.auth {
                AccountAuth::Entra => input
                    .tenant
                    .clone()
                    .or_else(|| previous.as_ref().and_then(|a| a.tenant.clone())),
                _ => None,
            },
            repo_filter: clean(input.repo_filter),
            ssh_key_path: clean(input.ssh_key_path),
            is_default: previous.as_ref().is_some_and(|a| a.is_default),
            avatar_url: previous.and_then(|a| a.avatar_url),
            has_token,
            has_ssh_passphrase: has_pass,
        };
        // Changement d'hôte : il peut déjà avoir un compte par défaut.
        let account = Account {
            is_default: account.is_default
                && !accounts
                    .iter()
                    .any(|a| a.id != id && a.is_default && a.host == account.host),
            ..account
        };
        match existing {
            Some(i) => accounts[i] = account.clone(),
            None => accounts.push(account.clone()),
        }
        self.persist(&accounts)?;
        Ok(account)
    }

    /// Compte tel qu'il serait enregistré, et son jeton (celui saisi, sinon celui du
    /// trousseau pour un compte existant) : vérification avant l'enregistrement.
    pub fn preview(&self, input: &AccountInput) -> Result<(Account, String), Error> {
        let previous = input.id.as_deref().and_then(|id| self.get(id).ok());
        let host = if input.host.trim().is_empty() {
            default_host(input.provider).to_string()
        } else {
            normalize_host(&input.host)
        };
        if host.is_empty() {
            bail!(AccountHostRequired);
        }
        let clean = |s: &Option<String>| {
            s.as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(str::to_string)
        };
        let label = input.label.trim();
        let account = Account {
            id: previous.as_ref().map(|a| a.id.clone()).unwrap_or_default(),
            provider: input.provider,
            label: if label.is_empty() {
                input.username.trim().to_string()
            } else {
                label.to_string()
            },
            host,
            username: input.username.trim().to_string(),
            email: clean(&input.email),
            organization: clean(&input.organization),
            auth: input.auth,
            tenant: input.tenant.clone(),
            repo_filter: clean(&input.repo_filter),
            ssh_key_path: clean(&input.ssh_key_path),
            avatar_url: None,
            has_token: true,
            has_ssh_passphrase: false,
            is_default: false,
        };
        check_auth(account.provider, &account.host, account.auth)?;
        if account.auth == AccountAuth::Windows {
            return Ok((account, WINDOWS_AUTH.to_string()));
        }
        let token = match input.token.as_deref().map(str::trim) {
            Some(token) if !token.is_empty() => token.to_string(),
            _ => match &previous {
                // Jeton du trousseau : seulement pour le même hôte, le même hébergeur et le
                // même mode de connexion.
                Some(previous)
                    if previous.host == account.host
                        && previous.provider == account.provider
                        && previous.auth == account.auth =>
                {
                    self.require_token(previous)?
                }
                _ => bail!(MissingToken, &account.label),
            },
        };
        Ok((account, token))
    }

    /// Fait d'un compte le compte par défaut de son hôte (les autres comptes de cet hôte
    /// ne le sont plus), ou lui retire ce rôle.
    pub fn set_default(&self, id: &str, is_default: bool) -> Result<(), Error> {
        let mut accounts = self.accounts.lock().map_err(|e| err!(Task).detail(e))?;
        let host = accounts
            .iter()
            .find(|a| a.id == id)
            .map(|a| a.host.clone())
            .ok_or_else(|| err!(AccountNotFound, id))?;
        for a in accounts.iter_mut().filter(|a| a.host == host) {
            a.is_default = is_default && a.id == id;
        }
        self.persist(&accounts)?;
        Ok(())
    }

    /// Filtre des noms de dépôts du compte (vide : aucun).
    pub fn set_repo_filter(&self, id: &str, filter: &str) -> Result<Account, Error> {
        let mut accounts = self.accounts.lock().map_err(|e| err!(Task).detail(e))?;
        let account = accounts
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| err!(AccountNotFound, id))?;
        account.repo_filter = Some(filter.trim().to_string()).filter(|f| !f.is_empty());
        let updated = account.clone();
        self.persist(&accounts)?;
        Ok(updated)
    }

    pub fn delete(&self, id: &str) -> Result<(), Error> {
        let mut accounts = self.accounts.lock().map_err(|e| err!(Task).detail(e))?;
        accounts.retain(|a| a.id != id);
        self.persist(&accounts)?;
        drop(accounts);
        self.secrets.delete(&token_key(id))?;
        self.secrets.delete(&passphrase_key(id))?;
        Ok(())
    }

    /// Mémorise l'avatar renvoyé par l'hébergeur.
    pub fn set_avatar(&self, id: &str, avatar: Option<String>) -> Result<(), Error> {
        let mut accounts = self.accounts.lock().map_err(|e| err!(Task).detail(e))?;
        if let Some(a) = accounts.iter_mut().find(|a| a.id == id) {
            if a.avatar_url != avatar {
                a.avatar_url = avatar;
                self.persist(&accounts)?;
            }
        }
        Ok(())
    }

    pub fn token(&self, account: &Account) -> Result<Option<String>, Error> {
        if !account.has_token {
            return Ok(None);
        }
        self.secrets.get(&token_key(&account.id))
    }

    /// Secret du trousseau : le jeton, le jeton d'actualisation d'un compte Entra (à
    /// échanger, `entra::access_token`) ou `WINDOWS_AUTH` pour un compte Windows.
    pub fn require_token(&self, account: &Account) -> Result<String, Error> {
        if account.auth == AccountAuth::Windows {
            return Ok(WINDOWS_AUTH.to_string());
        }
        self.token(account)?
            .ok_or_else(|| err!(MissingToken, &account.label))
    }

    /// Clé SSH supprimée : les comptes qui l'utilisaient n'en ont plus (Gitsune essaiera
    /// l'agent et les clés usuelles), et sa phrase de passe quitte le trousseau. Rend les
    /// comptes concernés.
    pub fn forget_ssh_key(&self, path: &str) -> Result<Vec<Account>, Error> {
        let mut accounts = self.accounts.lock().map_err(|e| err!(Task).detail(e))?;
        let mut changed = Vec::new();
        for a in accounts.iter_mut() {
            if a.ssh_key_path.as_deref() == Some(path) {
                a.ssh_key_path = None;
                changed.push(a.clone());
            }
        }
        if !changed.is_empty() {
            self.persist(&accounts)?;
        }
        drop(accounts);
        self.set_key_passphrase(Path::new(path), "")?;
        Ok(changed)
    }

    /// Mémorise la phrase de passe d'une clé SSH (hors compte).
    pub fn set_key_passphrase(&self, path: &Path, passphrase: &str) -> Result<(), Error> {
        let key = ssh_key_passphrase_key(&path.to_string_lossy());
        if passphrase.is_empty() {
            self.secrets.delete(&key)
        } else {
            self.secrets.set(&key, passphrase)
        }
    }
}

/// Entra ID n'existe que pour dev.azure.com, le compte Windows que pour un serveur local.
fn check_auth(provider: ProviderKind, host: &str, auth: AccountAuth) -> Result<(), Error> {
    let cloud = host == crate::providers::azure::CLOUD;
    match auth {
        AccountAuth::Token => Ok(()),
        AccountAuth::Entra if provider == ProviderKind::Azure && cloud => Ok(()),
        AccountAuth::Windows if provider == ProviderKind::Azure && !cloud => Ok(()),
        AccountAuth::Entra => Err(err!(AuthModeUnsupported, "Microsoft Entra ID")),
        AccountAuth::Windows => Err(err!(AuthModeUnsupported, "Windows")),
    }
}

/// Hôte sans port (`tfs.contoso.local:8443` → `tfs.contoso.local`).
fn bare_host(host: &str) -> &str {
    host.split(':').next().unwrap_or(host)
}

/// Compte à utiliser pour une URL de remote, parmi ceux de son hôte : celui choisi pour le
/// dépôt, sinon (Azure DevOps) celui de l'organisation, celui dont l'utilisateur est le
/// propriétaire du dépôt, le compte par défaut de l'hôte, et enfin le premier. Un compte
/// choisi d'un autre hôte est ignoré : son jeton ne doit pas partir ailleurs.
pub fn account_for_url(accounts: &[Account], url: &str, explicit: Option<&str>) -> Option<Account> {
    let host = normalize_host(&url_host(url)?);
    let hosted = parse_remote_url(url);
    let candidates: Vec<&Account> = accounts
        .iter()
        .filter(|a| bare_host(&normalize_host(&a.host)) == host)
        .collect();
    let pick = |found: Option<&&Account>| found.map(|a| (*a).clone());
    if let Some(id) = explicit {
        if let Some(a) = pick(candidates.iter().find(|a| a.id == id)) {
            return Some(a);
        }
    }
    if let Some(org) = hosted
        .as_ref()
        .filter(|h| h.provider == ProviderKind::Azure)
        .map(|h| h.owner.to_ascii_lowercase())
    {
        if let Some(a) = pick(candidates.iter().find(|a| {
            a.organization
                .as_deref()
                .is_some_and(|o| o.to_ascii_lowercase() == org)
        })) {
            return Some(a);
        }
    }
    // Préfère un compte dont l'utilisateur correspond au propriétaire du dépôt.
    if let Some(owner) = hosted.as_ref().map(|h| h.owner.to_ascii_lowercase()) {
        if let Some(a) = pick(
            candidates
                .iter()
                .find(|a| a.username.to_ascii_lowercase() == owner),
        ) {
            return Some(a);
        }
    }
    pick(candidates.iter().find(|a| a.is_default)).or_else(|| pick(candidates.first()))
}

/// Nom d'utilisateur HTTPS attendu par l'hébergeur avec un jeton.
pub fn https_username(account: &Account) -> String {
    match account.provider {
        ProviderKind::Github => "x-access-token".into(),
        ProviderKind::Gitlab => "oauth2".into(),
        ProviderKind::Azure => {
            if account.username.is_empty() {
                "pat".into()
            } else {
                account.username.clone()
            }
        }
        _ => account.username.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets::MemoryStore;

    fn input(provider: ProviderKind, label: &str) -> AccountInput {
        AccountInput {
            id: None,
            provider,
            label: label.into(),
            host: String::new(),
            username: "moi".into(),
            email: None,
            organization: None,
            auth: AccountAuth::Token,
            entra_flow: None,
            device_flow: None,
            tenant: None,
            repo_filter: None,
            ssh_key_path: None,
            token: Some("secret".into()),
            ssh_passphrase: None,
        }
    }

    #[test]
    fn enregistrement_secrets_et_association() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("accounts.json");
        let store = AccountStore::load(file.clone(), Arc::new(MemoryStore::default()));
        let perso = store.save(input(ProviderKind::Github, "Perso")).unwrap();
        assert_eq!(perso.host, "github.com");
        assert!(perso.has_token);
        let mut pro_input = input(ProviderKind::Github, "Pro");
        pro_input.username = "Entreprise".into();
        let pro = store.save(pro_input).unwrap();
        assert!(store
            .save(AccountInput {
                organization: None,
                repo_filter: None,
                ..input(ProviderKind::Azure, "Azure")
            })
            .is_err());
        let azure = store
            .save(AccountInput {
                organization: Some("org".into()),
                repo_filter: None,
                ..input(ProviderKind::Azure, "Azure")
            })
            .unwrap();

        // Le jeton n'est jamais écrit dans le fichier.
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(!text.contains("secret"));
        assert_eq!(store.token(&perso).unwrap().as_deref(), Some("secret"));

        let accounts = store.list();
        let pick = |url: &str| account_for_url(&accounts, url, None).map(|a| a.label);
        assert_eq!(
            pick("https://github.com/moi/x.git").as_deref(),
            Some("Perso")
        );
        assert_eq!(
            pick("git@github.com:entreprise/x.git").as_deref(),
            Some("Pro")
        );
        assert_eq!(
            pick("https://org.visualstudio.com/P/_git/r").as_deref(),
            Some("Azure")
        );
        assert_eq!(pick("https://gitlab.com/a/b.git"), None);
        assert_eq!(
            account_for_url(&accounts, "https://github.com/moi/x", Some(&pro.id)).map(|a| a.id),
            Some(pro.id.clone())
        );
        // Un compte choisi d'un autre hôte est ignoré.
        assert_eq!(
            account_for_url(&accounts, "https://github.com/moi/x", Some(&azure.id))
                .map(|a| a.label)
                .as_deref(),
            Some("Perso")
        );
        // Compte par défaut : après le propriétaire, avant le premier venu.
        store.set_default(&pro.id, true).unwrap();
        let accounts = store.list();
        let pick = |url: &str| account_for_url(&accounts, url, None).map(|a| a.label);
        assert_eq!(pick("https://github.com/contoso/x").as_deref(), Some("Pro"));
        assert_eq!(pick("https://github.com/moi/x").as_deref(), Some("Perso"));
        store.set_default(&perso.id, true).unwrap();
        let defaults: Vec<_> = store.list().into_iter().filter(|a| a.is_default).collect();
        assert_eq!(defaults.len(), 1);
        assert_eq!(defaults[0].id, perso.id);
        store.set_default(&perso.id, false).unwrap();
        assert!(store.list().iter().all(|a| !a.is_default));

        // Vérification avant enregistrement : jeton saisi, sinon celui du trousseau.
        let (preview, token) = store
            .preview(&AccountInput {
                token: Some("tout-neuf".into()),
                ..input(ProviderKind::Gitlab, "")
            })
            .unwrap();
        assert_eq!(
            (preview.host.as_str(), preview.label.as_str()),
            ("gitlab.com", "moi")
        );
        assert_eq!(token, "tout-neuf");
        assert!(store
            .preview(&AccountInput {
                token: None,
                ..input(ProviderKind::Github, "x")
            })
            .is_err());
        let (_, token) = store
            .preview(&AccountInput {
                id: Some(pro.id.clone()),
                token: None,
                ..input(ProviderKind::Github, "Pro")
            })
            .unwrap();
        assert_eq!(token, "secret");

        // Mise à jour sans toucher au jeton, puis suppression du jeton.
        let updated = store
            .save(AccountInput {
                id: Some(perso.id.clone()),
                token: None,
                ..input(ProviderKind::Github, "Perso 2")
            })
            .unwrap();
        assert!(updated.has_token);
        let updated = store
            .save(AccountInput {
                id: Some(perso.id.clone()),
                token: Some(String::new()),
                ..input(ProviderKind::Github, "Perso 2")
            })
            .unwrap();
        assert!(!updated.has_token);
        assert_eq!(store.token(&updated).unwrap(), None);

        store.delete(&azure.id).unwrap();
        let reloaded = AccountStore::load(file, Arc::new(MemoryStore::default()));
        assert_eq!(reloaded.list().len(), 2);
        assert_eq!(https_username(&perso), "x-access-token");
    }

    /// Modes de connexion Azure DevOps : Entra pour dev.azure.com, Windows pour un serveur
    /// (sans secret), et un changement de mode qui redemande le secret.
    #[test]
    fn modes_de_connexion_azure() {
        let store = AccountStore::load(
            tempfile::tempdir().unwrap().path().join("accounts.json"),
            Arc::new(MemoryStore::default()),
        );
        let mut server = input(ProviderKind::Azure, "Serveur");
        server.host = "devops.contoso.local:8443".into();
        server.organization = Some("tfs/DefaultCollection".into());
        server.auth = AccountAuth::Entra;
        let refused = store.save(server.clone()).unwrap_err();
        assert_eq!(refused.code, gitsune_core::ErrorCode::AuthModeUnsupported);
        server.auth = AccountAuth::Windows;
        server.token = None;
        let saved = store.save(server).unwrap();
        assert!(saved.has_token, "aucun secret à saisir");
        assert_eq!(store.require_token(&saved).unwrap(), WINDOWS_AUTH);
        assert_eq!(store.token(&saved).unwrap(), None, "rien dans le trousseau");
        // Le compte s'applique aux remotes du serveur, quel que soit le port.
        let url = "https://devops.contoso.local:8443/tfs/DefaultCollection/Paie/_git/api";
        assert_eq!(
            account_for_url(&store.list(), url, None).map(|a| a.id),
            Some(saved.id.clone())
        );

        let mut cloud = input(ProviderKind::Azure, "Cloud");
        cloud.organization = Some("contoso".into());
        cloud.auth = AccountAuth::Windows;
        assert_eq!(
            store.save(cloud.clone()).unwrap_err().code,
            gitsune_core::ErrorCode::AuthModeUnsupported
        );
        cloud.auth = AccountAuth::Token;
        let pat = store.save(cloud.clone()).unwrap();
        // Passer en connexion Microsoft sans s'être connecté : le PAT ne sert pas de jeton.
        let switched = AccountInput {
            id: Some(pat.id.clone()),
            auth: AccountAuth::Entra,
            token: None,
            ..cloud
        };
        assert_eq!(
            store.save(switched).unwrap_err().code,
            gitsune_core::ErrorCode::MissingToken
        );
    }
}
