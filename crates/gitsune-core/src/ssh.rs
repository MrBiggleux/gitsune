//! Clés SSH de l'utilisateur (~/.ssh) : liste et création de clés ed25519.

use std::path::{Path, PathBuf};

use ssh_key::{rand_core::OsRng, Algorithm, HashAlg, LineEnding, PrivateKey, PublicKey};

use crate::error::Result;
use crate::types::SshKey;

pub fn ssh_dir() -> Result<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(|h| PathBuf::from(h).join(".ssh"))
        .ok_or_else(|| err!(PathNotFound, "~"))
}

fn describe(private: &Path, public: &PublicKey) -> SshKey {
    SshKey {
        path: private.to_string_lossy().into_owned(),
        public_key: public.to_openssh().unwrap_or_default(),
        kind: public.algorithm().as_str().to_string(),
        comment: public.comment().to_string(),
        fingerprint: public.fingerprint(HashAlg::Sha256).to_string(),
    }
}

/// Clés publiques de `dir` (fichiers `*.pub` lisibles) ; `path` est la clé privée.
pub fn list_keys_in(dir: &Path) -> Vec<SshKey> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut keys: Vec<SshKey> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "pub"))
        .filter_map(|p| {
            let public = PublicKey::read_openssh_file(&p).ok()?;
            Some(describe(&p.with_extension(""), &public))
        })
        .collect();
    keys.sort_by(|a, b| a.path.cmp(&b.path));
    keys
}

pub fn list_keys() -> Result<Vec<SshKey>> {
    Ok(list_keys_in(&ssh_dir()?))
}

/// Crée une clé ed25519 `dir/name` (+ `.pub`), chiffrée si une phrase de passe est donnée.
pub fn generate_key_in(dir: &Path, name: &str, comment: &str, passphrase: &str) -> Result<SshKey> {
    let name = name.trim();
    if name.is_empty()
        || name.contains(['/', '\\'])
        || name.starts_with('.')
        || name.ends_with(".pub")
    {
        bail!(InvalidKeyName, name);
    }
    let path = dir.join(name);
    if path.exists() || path.with_extension("pub").exists() {
        bail!(KeyExists, path.to_string_lossy());
    }
    if !dir.exists() {
        std::fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
        }
    }
    let mut key = PrivateKey::random(&mut OsRng, Algorithm::Ed25519)
        .map_err(|e| err!(SshKeyFailed).detail(e))?;
    key.set_comment(comment.trim());
    let public = key.public_key().clone();
    let key = if passphrase.is_empty() {
        key
    } else {
        key.encrypt(&mut OsRng, passphrase)
            .map_err(|e| err!(SshKeyFailed).detail(e))?
    };
    // Permissions 600 sous Unix (écrites par ssh-key).
    key.write_openssh_file(&path, LineEnding::LF)
        .map_err(|e| err!(SshKeyFailed).detail(e))?;
    std::fs::write(
        path.with_extension("pub"),
        format!(
            "{}\n",
            public
                .to_openssh()
                .map_err(|e| err!(SshKeyFailed).detail(e))?
        ),
    )?;
    Ok(describe(&path, &public))
}

pub fn generate_key(name: &str, comment: &str, passphrase: &str) -> Result<SshKey> {
    generate_key_in(&ssh_dir()?, name, comment, passphrase)
}

/// Clé publique (format OpenSSH) associée à une clé privée.
pub fn public_key_of(private: &str) -> Result<String> {
    let public = Path::new(private).with_extension("pub");
    let path = if Path::new(private).extension().is_some_and(|e| e == "pub") {
        PathBuf::from(private)
    } else {
        public
    };
    let text =
        std::fs::read_to_string(&path).map_err(|_| err!(PathNotFound, path.to_string_lossy()))?;
    Ok(text.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creation_et_liste() {
        let dir = tempfile::tempdir().unwrap();
        let ssh = dir.path().join(".ssh");
        let key = generate_key_in(&ssh, "id_test", "moi@exemple", "secret").unwrap();
        assert_eq!(key.kind, "ssh-ed25519");
        assert_eq!(key.comment, "moi@exemple");
        assert!(key.fingerprint.starts_with("SHA256:"));
        assert!(key.public_key.starts_with("ssh-ed25519 "));
        let private = PrivateKey::read_openssh_file(&ssh.join("id_test")).unwrap();
        assert!(private.is_encrypted());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(ssh.join("id_test"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(
                mode & 0o077,
                0,
                "clé privée lisible par d'autres : {mode:o}"
            );
        }
        let keys = list_keys_in(&ssh);
        assert_eq!(keys.len(), 1);
        assert_eq!(keys[0].path, ssh.join("id_test").to_string_lossy());
        assert!(generate_key_in(&ssh, "id_test", "", "").is_err());
        assert!(generate_key_in(&ssh, "../x", "", "").is_err());
        assert_eq!(public_key_of(&keys[0].path).unwrap(), key.public_key);
    }
}
