//! Identifiants des opérations réseau, tirés des comptes et du trousseau.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use gitsune_core::CredentialProvider;

use crate::accounts::{account_for_url, https_username, Account, AccountStore};
use crate::secrets::{passphrase_key, ssh_key_passphrase_key};

pub struct AppCredentials {
    store: Arc<AccountStore>,
    accounts: Vec<Account>,
    explicit: Option<String>,
}

impl AppCredentials {
    /// `explicit` : compte choisi pour ce dépôt (sinon : d'après l'hôte de l'URL).
    pub fn new(store: Arc<AccountStore>, explicit: Option<String>) -> Self {
        Self {
            accounts: store.list(),
            store,
            explicit,
        }
    }

    pub fn account(&self, url: &str) -> Option<Account> {
        account_for_url(&self.accounts, url, self.explicit.as_deref())
    }
}

impl CredentialProvider for AppCredentials {
    fn https(&self, url: &str) -> Option<(String, String)> {
        let account = self.account(url)?;
        let token = self.store.token(&account).ok()??;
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
