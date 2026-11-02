//! Identifiants des opérations réseau, tirés des comptes et du trousseau.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use gitsune_core::CredentialProvider;

use crate::accounts::{account_for_url, https_username, Account, AccountAuth, AccountStore};
use crate::secrets::{passphrase_key, ssh_key_passphrase_key};

pub struct AppCredentials {
    store: Arc<AccountStore>,
    accounts: Vec<Account>,
    explicit: Option<String>,
    /// Compte choisi pour chaque URL de remote (normalisée) : prime sur `explicit`.
    by_url: Vec<(String, String)>,
}

/// URL comparable : sans identifiant (`user@`), casse, `/` ni `.git` finaux.
fn normalize_url(url: &str) -> String {
    let url = url.trim().to_ascii_lowercase();
    let url = match url.split_once("://") {
        Some((scheme, rest)) => {
            let rest = match rest.split_once('/') {
                Some((authority, path)) => {
                    let host = authority.rsplit('@').next().unwrap_or(authority);
                    format!("{host}/{path}")
                }
                None => rest.rsplit('@').next().unwrap_or(rest).to_string(),
            };
            format!("{scheme}://{rest}")
        }
        None => url,
    };
    let url = url.trim_end_matches('/');
    url.strip_suffix(".git").unwrap_or(url).to_string()
}

impl AppCredentials {
    /// `explicit` : compte choisi pour ce dépôt (sinon : d'après l'hôte de l'URL).
    pub fn new(store: Arc<AccountStore>, explicit: Option<String>) -> Self {
        Self {
            accounts: store.list(),
            store,
            explicit,
            by_url: Vec::new(),
        }
    }

    /// Comptes choisis par remote (nom → compte), reportés sur leurs URL (`remotes` : nom et
    /// URL de chaque remote du dépôt).
    pub fn with_remotes(
        mut self,
        remotes: &[(String, Vec<String>)],
        chosen: &BTreeMap<String, String>,
    ) -> Self {
        self.by_url = remotes
            .iter()
            .filter_map(|(name, urls)| chosen.get(name).map(|id| (urls, id)))
            .flat_map(|(urls, id)| urls.iter().map(|u| (normalize_url(u), id.clone())))
            .collect();
        self
    }

    pub fn account(&self, url: &str) -> Option<Account> {
        let target = normalize_url(url);
        let chosen = self
            .by_url
            .iter()
            .find(|(u, _)| target == *u || target.starts_with(&format!("{u}/")))
            .map(|(_, id)| id.as_str());
        account_for_url(&self.accounts, url, chosen.or(self.explicit.as_deref()))
    }
}

impl CredentialProvider for AppCredentials {
    fn https(&self, url: &str) -> Option<(String, String)> {
        // Jamais de jeton pour une URL en clair (HTTP) ou un autre protocole.
        if !gitsune_core::remote::is_https(url) {
            return None;
        }
        let account = self.account(url)?;
        let token = match account.auth {
            // Compte Windows : rien à fournir, libgit2 (WinHTTP) propose alors l'identité de la
            // session (`CredentialType::DEFAULT`).
            AccountAuth::Windows => return None,
            // Connexion Microsoft : jeton d'accès Entra en guise de mot de passe.
            AccountAuth::Entra => crate::entra::access_token_blocking(&self.store, &account)?,
            AccountAuth::Token => self.store.token(&account).ok()??,
        };
        Some((https_username(&account), token))
    }

    fn ssh_key(&self, url: &str) -> Option<(PathBuf, Option<String>)> {
        let account = self.account(url)?;
        let key = PathBuf::from(account.ssh_key_path.as_ref()?);
        let passphrase = if account.has_ssh_passphrase {
            self.store
                .secrets
                .get(&passphrase_key(&account.id))
                .ok()
                .flatten()
        } else {
            None
        };
        // Sinon, celle enregistrée pour la clé elle-même (clé créée par Gitsune).
        let passphrase = passphrase.or_else(|| self.ssh_passphrase(&key));
        Some((key, passphrase))
    }

    fn ssh_passphrase(&self, key: &Path) -> Option<String> {
        self.store
            .secrets
            .get(&ssh_key_passphrase_key(&key.to_string_lossy()))
            .ok()
            .flatten()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::accounts::AccountInput;
    use crate::secrets::MemoryStore;
    use gitsune_core::types::ProviderKind;

    fn account(store: &AccountStore, label: &str, username: &str, token: &str) -> Account {
        store
            .save(AccountInput {
                id: None,
                provider: ProviderKind::Github,
                label: label.into(),
                host: String::new(),
                username: username.into(),
                email: None,
                organization: None,
                auth: Default::default(),
                entra_flow: None,
                device_flow: None,
                tenant: None,
                repo_filter: None,
                ssh_key_path: None,
                token: Some(token.into()),
                ssh_passphrase: None,
            })
            .unwrap()
    }

    #[test]
    fn chaque_remote_avec_son_compte() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(AccountStore::load(
            dir.path().join("accounts.json"),
            Arc::new(MemoryStore::default()),
        ));
        let perso = account(&store, "Perso", "moi", "jeton-perso");
        let pro = account(&store, "Pro", "moi-pro", "jeton-pro");
        let remotes = vec![
            (
                "origin".to_string(),
                vec!["git@github.com:moi/depot.git".to_string()],
            ),
            (
                "entreprise".to_string(),
                vec!["https://user@GitHub.com/contoso/depot.git/".to_string()],
            ),
        ];
        let chosen = BTreeMap::from([
            ("origin".to_string(), perso.id.clone()),
            ("entreprise".to_string(), pro.id.clone()),
        ]);
        // Opération lancée avec le compte d'origin : l'autre remote garde le sien.
        let creds = AppCredentials::new(store.clone(), Some(perso.id.clone()))
            .with_remotes(&remotes, &chosen);
        let https = creds.https("https://github.com/contoso/depot");
        assert_eq!(https.map(|(_, token)| token).as_deref(), Some("jeton-pro"));
        assert_eq!(
            creds.account("git@github.com:moi/depot.git").map(|a| a.id),
            Some(perso.id.clone())
        );
        // URL inconnue : le compte de l'opération.
        assert_eq!(
            creds
                .account("https://github.com/autre/x.git")
                .map(|a| a.id),
            Some(perso.id)
        );
    }
}
