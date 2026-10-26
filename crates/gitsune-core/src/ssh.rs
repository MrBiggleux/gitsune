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
        imported: false,
    }
}

/// Clé publique existante (`.pub`, ou la clé privée dont le `.pub` est à côté) : `path` est
/// la clé privée correspondante (même nom sans `.pub`), présente ou non (clé matérielle,
/// agent).
pub fn read_public(file: &Path) -> Result<SshKey> {
    let public_path = if file.extension().is_some_and(|e| e == "pub") {
        file.to_path_buf()
    } else {
        file.with_extension("pub")
    };
    if !public_path.is_file() {
        bail!(PathNotFound, public_path.to_string_lossy());
    }
    let public = PublicKey::read_openssh_file(&public_path)
        .map_err(|e| err!(SshKeyFailed, public_path.to_string_lossy()).detail(e))?;
    Ok(describe(&public_path.with_extension(""), &public))
}

/// Clés de ~/.ssh, puis celles ajoutées d'ailleurs (`imported`, chemins des `.pub`), sans
/// doublon ; une clé ajoutée devenue introuvable est omise.
pub fn list_keys_with(imported: &[PathBuf]) -> Result<Vec<SshKey>> {
    let mut keys = list_keys()?;
    for file in imported {
        if let Ok(mut key) = read_public(file) {
            if !keys.iter().any(|k| k.path == key.path) {
                key.imported = true;
                keys.push(key);
            }
        }
    }
    Ok(keys)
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

/// Supprime une clé : sa clé privée `private` et sa clé publique `private.pub`. Seule une
/// vraie paire est touchée : le `.pub` doit exister et être une clé publique OpenSSH (un
/// chemin quelconque n'est jamais supprimé).
pub fn delete_key(private: &Path) -> Result<()> {
    let public = PathBuf::from(format!("{}.pub", private.to_string_lossy()));
    if PublicKey::read_openssh_file(&public).is_err() {
        bail!(PathNotFound, public.to_string_lossy());
    }
    if private.is_file() {
        std::fs::remove_file(private)?;
    }
    std::fs::remove_file(&public)?;
    Ok(())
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
    fn suppression() {
        let dir = tempfile::tempdir().unwrap();
        let ssh = dir.path().join(".ssh");
        let key = generate_key_in(&ssh, "id_jetable", "", "").unwrap();
        // Un fichier qui n'est pas une clé n'est jamais supprimé.
        std::fs::write(ssh.join("notes"), "x").unwrap();
        assert!(delete_key(&ssh.join("notes")).is_err());
        assert!(ssh.join("notes").exists());

        delete_key(Path::new(&key.path)).unwrap();
        assert!(!Path::new(&key.path).exists());
        assert!(!ssh.join("id_jetable.pub").exists());
        assert!(list_keys_in(&ssh).is_empty());
    }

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

    #[test]
    fn cle_existante_ailleurs() {
        let dir = tempfile::tempdir().unwrap();
        let key = generate_key_in(dir.path(), "id_travail", "travail@exemple", "").unwrap();
        // Par le .pub ou par la clé privée : même clé, la privée en `path`.
        let by_pub = read_public(&dir.path().join("id_travail.pub")).unwrap();
        let by_private = read_public(&dir.path().join("id_travail")).unwrap();
        assert_eq!(by_pub, by_private);
        assert_eq!(by_pub.path, key.path);
        assert_eq!(by_pub.fingerprint, key.fingerprint);
        // Fichier qui n'est pas une clé, fichier absent.
        std::fs::write(dir.path().join("notes.pub"), "pas une clé").unwrap();
        assert!(read_public(&dir.path().join("notes.pub")).is_err());
        assert!(read_public(&dir.path().join("absente.pub")).is_err());
    }
}
