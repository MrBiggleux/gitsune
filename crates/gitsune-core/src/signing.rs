//! Signature des commits créés par Gitsune (`commit.gpgsign`), comme le fait Git :
//! le commit est d'abord écrit dans un tampon (`commit_create_buffer`), signé par le
//! programme du format choisi, puis enregistré avec sa signature (`commit_signed`) ; la
//! branche (ou HEAD détachée) est ensuite avancée.
//!
//! - OpenPGP (`gpg`) et X.509 (`gpgsm`) : `--status-fd=2 -bsau <clé>`, tampon sur l'entrée
//!   standard, signature sur la sortie ;
//! - SSH : `ssh-keygen -Y sign -n git -f <clé> <fichier>`, signature dans `<fichier>.sig`,
//!   exactement comme Git : les remplaçants de ssh-keygen (1Password `op-ssh-sign`,
//!   agents…) n'acceptent souvent que cette forme.
//!
//! Les phrases de passe ne passent jamais par Gitsune : gpg les demande par son agent
//! (pinentry), ssh-keygen par l'agent SSH (clé chargée) ou son propre dialogue.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use git2::{Config, Oid, Repository, Signature};

use crate::error::Result;
use crate::repo_settings::program_key;
use crate::types::{SigningFormat, SigningKey};

/// Réglages de signature qui s'appliquent (tous les niveaux de configuration).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SigningConfig {
    pub format: SigningFormat,
    /// `user.signingkey` ; sans clé : l'identité du committer (OpenPGP), comme Git.
    pub key: Option<String>,
    pub program: String,
}

fn get(config: &Config, key: &str) -> Option<String> {
    config
        .get_string(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Réglages de signature d'un dépôt, s'il faut signer (`commit.gpgsign`).
pub fn config_of(repo: &Repository) -> Option<SigningConfig> {
    let config = repo.config().and_then(|mut c| c.snapshot()).ok()?;
    if !config.get_bool("commit.gpgsign").unwrap_or(false) {
        return None;
    }
    Some(read_config(&config))
}

/// Réglages de signature d'une configuration, même si la signature n'est pas activée.
pub fn read_config(config: &Config) -> SigningConfig {
    let format = match get(config, "gpg.format").as_deref() {
        Some("ssh") => SigningFormat::Ssh,
        Some("x509") => SigningFormat::X509,
        _ => SigningFormat::Openpgp,
    };
    let program = get(config, program_key(format))
        // Ancien nom, toujours lu par Git pour OpenPGP.
        .or_else(|| {
            (format == SigningFormat::Openpgp)
                .then(|| get(config, "gpg.openpgp.program"))
                .flatten()
        })
        .unwrap_or_else(|| default_program(format).to_string());
    SigningConfig {
        format,
        key: get(config, "user.signingkey"),
        program,
    }
}

pub fn default_program(format: SigningFormat) -> &'static str {
    match format {
        SigningFormat::Openpgp => "gpg",
        SigningFormat::Ssh => "ssh-keygen",
        SigningFormat::X509 => "gpgsm",
    }
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Chemin d'une clé (`~/…` développé).
fn expand(raw: &str) -> PathBuf {
    match raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        Some(rest) => home().map(|h| h.join(rest)).unwrap_or_else(|| raw.into()),
        None => PathBuf::from(raw),
    }
}

/// Clé SSH donnée en clair (`ssh-ed25519 AAAA…` ou `key::…`) plutôt que par un chemin.
fn literal_ssh_key(key: &str) -> Option<&str> {
    if let Some(rest) = key.strip_prefix("key::") {
        return Some(rest);
    }
    (key.starts_with("ssh-") || key.starts_with("ecdsa-") || key.starts_with("sk-")).then_some(key)
}

/// Commande de signature et fichiers temporaires éventuels (clé publique SSH en clair,
/// données à signer pour SSH), gardés jusqu'à la fin de la commande.
pub struct SignCommand {
    pub program: String,
    pub args: Vec<String>,
    _key: Option<tempfile_lite::TempFile>,
    /// SSH : fichier des données ; la signature est écrite à côté (`.sig`).
    data: Option<tempfile_lite::TempFile>,
}

/// Commande qui signe `data`. OpenPGP, X.509 : données sur l'entrée standard, signature
/// (armure ASCII) sur la sortie standard ; SSH : fichier en dernier argument, signature
/// dans `<fichier>.sig`. `committer` : identité par défaut (OpenPGP).
pub fn sign_command(config: &SigningConfig, committer: &str, data: &[u8]) -> Result<SignCommand> {
    let program = config.program.clone();
    match config.format {
        SigningFormat::Openpgp | SigningFormat::X509 => {
            let key = config.key.clone().unwrap_or_else(|| committer.to_string());
            Ok(SignCommand {
                program,
                args: vec!["--status-fd=2".into(), "-bsau".into(), key],
                _key: None,
                data: None,
            })
        }
        SigningFormat::Ssh => {
            let key = config
                .key
                .clone()
                .ok_or_else(|| err!(SigningFailed, &program).detail("user.signingkey"))?;
            let mut args: Vec<String> = vec!["-Y".into(), "sign".into(), "-n".into(), "git".into()];
            let mut temp = None;
            match literal_ssh_key(&key) {
                // Clé publique en clair : la clé privée est dans l'agent SSH (`-U`).
                Some(public) => {
                    let file = tempfile_lite::TempFile::with(
                        ".pub",
                        format!("{}\n", public.trim()).as_bytes(),
                    )?;
                    args.extend(["-f".into(), file.path_string(), "-U".into()]);
                    temp = Some(file);
                }
                None => args.extend(["-f".into(), expand(&key).to_string_lossy().into_owned()]),
            }
            let file = tempfile_lite::TempFile::with(".buf", data)?;
            args.push(file.path_string());
            Ok(SignCommand {
                program,
                args,
                _key: temp,
                data: Some(file),
            })
        }
    }
}

/// Signe `data` ; erreur `signingFailed` (sortie d'erreur du programme en détail).
pub fn sign(config: &SigningConfig, committer: &str, data: &[u8]) -> Result<String> {
    let command = sign_command(config, committer, data)?;
    let mut cmd = Command::new(&command.program);
    cmd.args(&command.args)
        .stdin(if command.data.is_some() {
            Stdio::null()
        } else {
            Stdio::piped()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let failed = |detail: String| err!(SigningFailed, &command.program).detail(detail);
    let mut child = cmd.spawn().map_err(|e| failed(e.to_string()))?;
    if let Some(mut stdin) = child.stdin.take() {
        // Programme qui s'arrête avant d'avoir tout lu : son code de sortie le dira.
        let _ = stdin.write_all(data);
    }
    let out = child
        .wait_with_output()
        .map_err(|e| failed(e.to_string()))?;
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    let signature = match &command.data {
        Some(file) => {
            let sig = file.sibling(".sig");
            let text = std::fs::read_to_string(&sig).unwrap_or_default();
            let _ = std::fs::remove_file(&sig);
            text
        }
        None => String::from_utf8_lossy(&out.stdout).into_owned(),
    };
    // gpg : Git exige aussi la ligne d'état « SIG_CREATED ».
    let created = match config.format {
        SigningFormat::Ssh => true,
        _ => stderr.contains("[GNUPG:] SIG_CREATED "),
    };
    if !out.status.success() || !created || signature.trim().is_empty() {
        let detail = stderr
            .lines()
            .filter(|l| !l.starts_with("[GNUPG:]"))
            .collect::<Vec<_>>()
            .join("\n");
        return Err(failed(if detail.trim().is_empty() {
            format!("code {}", out.status.code().unwrap_or(-1))
        } else {
            detail
        }));
    }
    Ok(signature)
}

/// Identité « Nom <adresse> » d'une signature Git.
fn ident(sig: &Signature<'_>) -> String {
    format!(
        "{} <{}>",
        String::from_utf8_lossy(sig.name_bytes()),
        String::from_utf8_lossy(sig.email_bytes())
    )
}

/// Crée un commit, signé si le dépôt le demande, et avance HEAD (sa branche, ou HEAD
/// détachée ; la branche est créée si elle n'existe pas encore). Sans signature, c'est
/// exactement `repo.commit(Some("HEAD"), …)`.
pub fn commit(
    repo: &Repository,
    author: &Signature<'_>,
    committer: &Signature<'_>,
    message: &str,
    tree: &git2::Tree<'_>,
    parents: &[&git2::Commit<'_>],
) -> Result<Oid> {
    let Some(config) = config_of(repo) else {
        return Ok(repo.commit(Some("HEAD"), author, committer, message, tree, parents)?);
    };
    commit_signed_with(repo, &config, author, committer, message, tree, parents)
}

/// Comme [`commit`], en remplaçant HEAD (amend) : parents donnés, sans vérifier que le
/// premier est le sommet actuel.
pub fn commit_signed_with(
    repo: &Repository,
    config: &SigningConfig,
    author: &Signature<'_>,
    committer: &Signature<'_>,
    message: &str,
    tree: &git2::Tree<'_>,
    parents: &[&git2::Commit<'_>],
) -> Result<Oid> {
    let buffer = repo.commit_create_buffer(author, committer, message, tree, parents)?;
    let signature = sign(config, &ident(committer), &buffer)?;
    let content =
        std::str::from_utf8(&buffer).map_err(|e| err!(SigningFailed, &config.program).detail(e))?;
    let id = repo.commit_signed(content, &signature, None)?;
    let summary = message.lines().next().unwrap_or_default();
    let reflog = match parents.len() {
        0 => format!("commit (initial): {summary}"),
        1 => format!("commit: {summary}"),
        _ => format!("commit (merge): {summary}"),
    };
    update_head(repo, id, &reflog)?;
    Ok(id)
}

/// Avance HEAD vers `id` : la branche pointée (créée si besoin), sinon HEAD détachée.
pub fn update_head(repo: &Repository, id: Oid, reflog: &str) -> Result<()> {
    let head = repo.find_reference("HEAD")?;
    match head.symbolic_target()? {
        Some(branch) => {
            let branch = branch.to_string();
            repo.reference(&branch, id, true, reflog)?;
        }
        None => repo.set_head_detached(id)?,
    }
    Ok(())
}

/// Amend signé ou non : remplace HEAD par un commit de même auteur et mêmes parents.
pub fn amend(
    repo: &Repository,
    head: &git2::Commit<'_>,
    committer: &Signature<'_>,
    message: &str,
    tree: &git2::Tree<'_>,
) -> Result<Oid> {
    let Some(config) = config_of(repo) else {
        return Ok(head.amend(
            Some("HEAD"),
            None,
            Some(committer),
            None,
            Some(message),
            Some(tree),
        )?);
    };
    let parents: Vec<git2::Commit<'_>> = head.parents().collect();
    let refs: Vec<&git2::Commit<'_>> = parents.iter().collect();
    let buffer = repo.commit_create_buffer(&head.author(), committer, message, tree, &refs)?;
    let signature = sign(&config, &ident(committer), &buffer)?;
    let content =
        std::str::from_utf8(&buffer).map_err(|e| err!(SigningFailed, &config.program).detail(e))?;
    let id = repo.commit_signed(content, &signature, None)?;
    let summary = message.lines().next().unwrap_or_default();
    update_head(repo, id, &format!("commit (amend): {summary}"))?;
    Ok(id)
}

/* ── Clés disponibles et essai ─────────────────────────────────────────── */

/// Clés secrètes OpenPGP de `gpg --list-secret-keys --with-colons` (sortie à analyser).
pub fn parse_gpg_keys(output: &str) -> Vec<SigningKey> {
    let mut keys = Vec::new();
    let mut current: Option<(String, bool)> = None;
    for line in output.lines() {
        let fields: Vec<&str> = line.split(':').collect();
        match fields.first().copied() {
            Some("sec") => {
                // Clé révoquée (r) ou expirée (e) : inutilisable.
                let usable = !matches!(fields.get(1).copied(), Some("r" | "e"));
                current = fields
                    .get(4)
                    .filter(|id| !id.is_empty())
                    .map(|id| (id.to_string(), usable));
            }
            Some("uid") => {
                if let Some((id, usable)) = current.take() {
                    if usable {
                        let label = fields.get(9).copied().unwrap_or_default();
                        keys.push(SigningKey {
                            format: SigningFormat::Openpgp,
                            id,
                            label: unescape_colons(label),
                        });
                    }
                }
            }
            _ => {}
        }
    }
    keys
}

/// `gpg --with-colons` échappe certains caractères (`\x3a` pour `:`).
fn unescape_colons(text: &str) -> String {
    text.replace("\\x3a", ":").replace("\\x5c", "\\")
}

/// Clés de signature trouvées : OpenPGP (`gpg`, s'il est installé) et SSH (`~/.ssh`).
pub fn signing_keys(path: Option<&str>) -> Vec<SigningKey> {
    let program = path
        .and_then(|p| crate::repo::open(p).ok())
        .and_then(|r| r.config().and_then(|mut c| c.snapshot()).ok())
        .or_else(|| Config::open_default().and_then(|mut c| c.snapshot()).ok())
        .and_then(|c| get(&c, "gpg.program"))
        .unwrap_or_else(|| "gpg".into());
    let mut cmd = Command::new(&program);
    cmd.args(["--list-secret-keys", "--with-colons"])
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut keys = cmd
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| parse_gpg_keys(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or_default();
    keys.extend(
        crate::ssh::list_keys()
            .unwrap_or_default()
            .into_iter()
            .map(|k| SigningKey {
                format: SigningFormat::Ssh,
                id: k.path,
                label: if k.comment.is_empty() {
                    k.kind
                } else {
                    format!("{} · {}", k.comment, k.kind)
                },
            }),
    );
    keys
}

/// Essaie de signer un court texte avec les réglages du dépôt (même si `commit.gpgsign`
/// n'est pas activé) : `Ok` si la signature est produite.
pub fn test_signing(path: &str) -> Result<()> {
    let repo = crate::repo::open(path)?;
    let config = read_config(&repo.config()?.snapshot()?);
    let committer = repo.signature().map(|s| ident(&s)).unwrap_or_default();
    sign(&config, &committer, b"Gitsune : essai de signature\n").map(|_| ())
}

/// Fichier temporaire minimal (sans dépendance) : supprimé à la fin.
mod tempfile_lite {
    use std::path::PathBuf;

    pub struct TempFile(PathBuf);

    impl TempFile {
        pub fn with(suffix: &str, content: &[u8]) -> crate::Result<Self> {
            use std::sync::atomic::{AtomicU64, Ordering};
            static N: AtomicU64 = AtomicU64::new(0);
            let path = std::env::temp_dir().join(format!(
                "gitsune-signing-{}-{}{suffix}",
                std::process::id(),
                N.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::write(&path, content)?;
            Ok(Self(path))
        }

        pub fn path_string(&self) -> String {
            self.0.to_string_lossy().into_owned()
        }

        /// Fichier voisin (`<fichier><suffixe>`).
        pub fn sibling(&self, suffix: &str) -> PathBuf {
            let mut name = self.0.clone().into_os_string();
            name.push(suffix);
            PathBuf::from(name)
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(format: SigningFormat, key: Option<&str>) -> SigningConfig {
        SigningConfig {
            format,
            key: key.map(str::to_string),
            program: default_program(format).into(),
        }
    }

    #[test]
    fn commande_openpgp() {
        let c = sign_command(
            &config(SigningFormat::Openpgp, Some("ABCDEF0123456789")),
            "A <a@b>",
            b"x",
        )
        .unwrap();
        assert_eq!(c.program, "gpg");
        assert_eq!(c.args, ["--status-fd=2", "-bsau", "ABCDEF0123456789"]);
        // Sans clé : l'identité du committer, comme Git.
        let c = sign_command(&config(SigningFormat::Openpgp, None), "A <a@b>", b"x").unwrap();
        assert_eq!(c.args[2], "A <a@b>");
        let c = sign_command(&config(SigningFormat::X509, None), "A <a@b>", b"x").unwrap();
        assert_eq!(c.program, "gpgsm");
    }

    #[test]
    fn commande_ssh() {
        let c = sign_command(
            &config(SigningFormat::Ssh, Some("/k/id_ed25519")),
            "",
            b"tampon",
        )
        .unwrap();
        assert_eq!(c.program, "ssh-keygen");
        assert_eq!(
            c.args[..6],
            ["-Y", "sign", "-n", "git", "-f", "/k/id_ed25519"]
        );
        // Données dans un fichier, en dernier argument (comme Git).
        let data = PathBuf::from(&c.args[6]);
        assert_eq!(std::fs::read(&data).unwrap(), b"tampon");
        drop(c);
        assert!(!data.exists());
        // Clé publique en clair : fichier temporaire et agent SSH.
        let c = sign_command(
            &config(SigningFormat::Ssh, Some("key::ssh-ed25519 AAAA test")),
            "",
            b"x",
        )
        .unwrap();
        assert_eq!(c.args[6], "-U");
        let file = PathBuf::from(&c.args[5]);
        assert!(std::fs::read_to_string(&file)
            .unwrap()
            .starts_with("ssh-ed25519 AAAA"));
        drop(c);
        assert!(!file.exists());
        // Sans clé : erreur explicite.
        let e = sign_command(&config(SigningFormat::Ssh, None), "", b"x")
            .err()
            .unwrap();
        assert_eq!(e.code, crate::ErrorCode::SigningFailed);
    }

    #[test]
    fn cles_gpg() {
        let out = "sec:u:255:22:0123456789ABCDEF:1700000000:::u:::scESC:::+:::23::0:\n\
fpr:::::::::AAAA0123456789ABCDEF:\n\
uid:u::::1700000000::HASH::Ada Lovelace <ada@exemple.fr>::::::::::0:\n\
ssb:u:255:18:FEDCBA9876543210:1700000000::::::e:::+:::23:\n\
sec:e:255:22:1111111111111111:1600000000:1650000000::u:::sc:::+:::23::0:\n\
uid:e::::1600000000::HASH::Ancienne \\x3a clé <old@exemple.fr>::::::::::0:\n";
        let keys = parse_gpg_keys(out);
        assert_eq!(keys.len(), 1);
        assert_eq!(keys[0].id, "0123456789ABCDEF");
        assert_eq!(keys[0].label, "Ada Lovelace <ada@exemple.fr>");
    }

    #[test]
    fn programme_echoue() {
        let c = SigningConfig {
            format: SigningFormat::Openpgp,
            key: Some("x".into()),
            program: "gitsune-programme-introuvable".into(),
        };
        let e = sign(&c, "", b"x").unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::SigningFailed);
        assert_eq!(e.subject.as_deref(), Some("gitsune-programme-introuvable"));
    }
}
