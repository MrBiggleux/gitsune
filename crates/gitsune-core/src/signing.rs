//! Signature des commits créés par Gitsune (`commit.gpgsign`), comme le fait Git :
//! le commit est d'abord écrit dans un tampon (`commit_create_buffer`), signé par le
//! programme du format choisi, puis enregistré avec sa signature (`commit_signed`) ; la
//! branche (ou HEAD détachée) est ensuite avancée.
//!
//! - OpenPGP (`gpg`) et X.509 (`gpgsm`) : `--status-fd=2 -bsau <clé>`, tampon sur l'entrée
//!   standard, signature sur la sortie ;
//! - SSH : `ssh-keygen -Y sign -n git -f <clé> <fichier>`, signature dans `<fichier>.sig`,
//!   exactement comme Git : les remplaçants de ssh-keygen (1Password `op-ssh-sign`,
//!   agents…) n'acceptent souvent que cette forme. Les fichiers temporaires sont écrits
//!   dans le dossier `.git` du dépôt plutôt que dans `%TEMP%` : sous Windows, un programme
//!   empaqueté (1Password du Microsoft Store, lancé par son alias `WindowsApps`) voit ses
//!   nouveaux fichiers sous `AppData` (dont `%TEMP%`) redirigés vers son dossier privé ; le
//!   `.sig` y serait introuvable. Programme content mais `.sig` absent (remplaçant qui écrit
//!   ailleurs, alias qui rend la main avant la fin, disque où l'application empaquetée
//!   n'écrit pas) : la signature est attendue un instant, prise sur la sortie standard si
//!   elle y est, puis un second essai a lieu dans le dossier temporaire du système, comme
//!   Git ; le dossier qui a marché est retenu pour la session.
//!
//! Les phrases de passe ne passent jamais par Gitsune : gpg les demande par son agent
//! (pinentry), ssh-keygen par l'agent SSH (clé chargée) ou son propre dialogue.

use std::io::Write;
use std::path::{Path, PathBuf};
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
    /// Dossier des fichiers temporaires (SSH) : le dossier `.git` du dépôt ; sans dossier,
    /// celui du système.
    pub dir: Option<PathBuf>,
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
    let mut signing = read_config(&config);
    signing.dir = Some(repo.path().to_path_buf());
    Some(signing)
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
        dir: None,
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
            let dir = config.dir.as_deref();
            let mut temp = None;
            match literal_ssh_key(&key) {
                // Clé publique en clair : la clé privée est dans l'agent SSH (`-U`).
                Some(public) => {
                    let file = tempfile_lite::TempFile::with(
                        dir,
                        ".pub",
                        format!("{}\n", public.trim()).as_bytes(),
                    )?;
                    args.extend(["-f".into(), file.path_string(), "-U".into()]);
                    temp = Some(file);
                }
                None => args.extend(["-f".into(), expand(&key).to_string_lossy().into_owned()]),
            }
            let file = tempfile_lite::TempFile::with(dir, ".buf", data)?;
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
    if config.format != SigningFormat::Ssh {
        return attempt(config, committer, data).map_err(Attempt::into_error);
    }
    // SSH : dossier du dépôt, puis dossier temporaire du système ; celui qui a marché pour ce
    // programme passe en premier.
    let mut places = vec![config.dir.clone()];
    if config.dir.is_some() {
        places.push(None);
    }
    if remembered_system(&config.program) {
        places.reverse();
    }
    let mut missing: Vec<PathBuf> = Vec::new();
    let mut code = 0;
    for dir in places {
        let tried = SigningConfig {
            dir: dir.clone(),
            ..config.clone()
        };
        match attempt(&tried, committer, data) {
            Ok(signature) => {
                remember_system(&config.program, config.dir.is_some() && dir.is_none());
                return Ok(signature);
            }
            Err(Attempt::Missing { sig, code: c }) => {
                missing.push(sig);
                code = c;
            }
            Err(Attempt::Failed(e)) => return Err(e),
        }
    }
    // Programme content mais signature absente partout : le dire (même message que Git), avec
    // les emplacements essayés.
    let mut detail = format!(
        "failed reading ssh signing data buffer from '{}'",
        missing
            .first()
            .map(|p| p.display().to_string())
            .unwrap_or_default()
    );
    for other in missing.iter().skip(1) {
        detail.push_str(&format!(", then '{}'", other.display()));
    }
    detail.push_str(&format!(" (code {code})"));
    Err(err!(SigningFailed, &config.program).detail(detail))
}

/// Issue d'un essai de signature.
enum Attempt {
    /// Programme content, mais aucune signature (ni `.sig`, ni sortie standard).
    Missing {
        sig: PathBuf,
        code: i32,
    },
    Failed(crate::Error),
}

impl Attempt {
    fn into_error(self) -> crate::Error {
        match self {
            Attempt::Failed(e) => e,
            // Seul SSH lit un `.sig` : ne se produit pas pour gpg.
            Attempt::Missing { sig, code } => err!(SigningFailed, "").detail(format!(
                "missing signature '{}' (code {code})",
                sig.display()
            )),
        }
    }
}

/// Programmes SSH dont la signature n'arrive que dans le dossier temporaire du système.
static SYSTEM_TEMP: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

fn remembered_system(program: &str) -> bool {
    SYSTEM_TEMP
        .lock()
        .map(|list| list.iter().any(|p| p == program))
        .unwrap_or(false)
}

fn remember_system(program: &str, system: bool) {
    if let Ok(mut list) = SYSTEM_TEMP.lock() {
        list.retain(|p| p != program);
        if system {
            list.push(program.to_string());
        }
    }
}

/// Attente d'un `.sig` écrit juste après la fin apparente du programme (alias `WindowsApps`
/// qui rend la main avant le vrai signeur).
const SIG_WAIT: std::time::Duration =
    std::time::Duration::from_millis(if cfg!(test) { 400 } else { 1500 });

/// En-tête d'une signature SSH (`ssh-keygen -Y sign`).
const SSH_SIGNATURE: &str = "-----BEGIN SSH SIGNATURE-----";

/// Un essai : le programme lancé une fois avec les fichiers de `config.dir`.
fn attempt(
    config: &SigningConfig,
    committer: &str,
    data: &[u8],
) -> std::result::Result<String, Attempt> {
    let command = sign_command(config, committer, data).map_err(Attempt::Failed)?;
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
    let failed =
        |detail: String| Attempt::Failed(err!(SigningFailed, &command.program).detail(detail));
    let mut child = cmd.spawn().map_err(|e| failed(e.to_string()))?;
    if let Some(mut stdin) = child.stdin.take() {
        // Programme qui s'arrête avant d'avoir tout lu : son code de sortie le dira.
        let _ = stdin.write_all(data);
    }
    let out = child
        .wait_with_output()
        .map_err(|e| failed(e.to_string()))?;
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let sig = command.data.as_ref().map(|file| file.sibling(".sig"));
    let signature = match &sig {
        Some(sig) => {
            let mut text = read_signature(sig);
            if text.trim().is_empty() && out.status.success() {
                let until = std::time::Instant::now() + SIG_WAIT;
                while text.trim().is_empty() && std::time::Instant::now() < until {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    text = read_signature(sig);
                }
            }
            // Remplaçant qui écrit la signature sur sa sortie (forme de `ssh-keygen` sur
            // l'entrée standard).
            if text.trim().is_empty() && stdout.contains(SSH_SIGNATURE) {
                text = stdout.clone();
            }
            text
        }
        None => stdout,
    }
    // Fins de ligne CRLF (Windows) retirées, comme Git : la signature entre telle quelle
    // dans l'objet commit.
    .replace("\r\n", "\n");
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
        let code = out.status.code().unwrap_or(-1);
        return Err(match &sig {
            _ if !detail.trim().is_empty() => failed(detail),
            Some(sig) if out.status.success() => Attempt::Missing {
                sig: sig.clone(),
                code,
            },
            _ => failed(format!("code {code}")),
        });
    }
    Ok(signature)
}

/// Contenu d'un `.sig` (vide s'il n'existe pas), supprimé une fois lu.
fn read_signature(sig: &Path) -> String {
    match std::fs::read_to_string(sig) {
        Ok(text) => {
            let _ = std::fs::remove_file(sig);
            text
        }
        Err(_) => String::new(),
    }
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
    let id = create_signed(repo, config, author, committer, message, tree, parents)?;
    let summary = message.lines().next().unwrap_or_default();
    let reflog = match parents.len() {
        0 => format!("commit (initial): {summary}"),
        1 => format!("commit: {summary}"),
        _ => format!("commit (merge): {summary}"),
    };
    update_head(repo, id, &reflog)?;
    Ok(id)
}

/// Commit signé créé sans toucher à aucune référence.
fn create_signed(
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
    Ok(repo.commit_signed(content, &signature, None)?)
}

/// Crée un commit (signé si le dépôt le demande) sans déplacer HEAD ni aucune branche :
/// pour une réécriture calculée en mémoire (rebase interactif), appliquée d'un coup.
pub fn create_commit(
    repo: &Repository,
    author: &Signature<'_>,
    committer: &Signature<'_>,
    message: &str,
    tree: &git2::Tree<'_>,
    parents: &[&git2::Commit<'_>],
) -> Result<Oid> {
    match config_of(repo) {
        Some(config) => create_signed(repo, &config, author, committer, message, tree, parents),
        None => Ok(repo.commit(None, author, committer, message, tree, parents)?),
    }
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
    let mut config = read_config(&repo.config()?.snapshot()?);
    config.dir = Some(repo.path().to_path_buf());
    let committer = repo.signature().map(|s| ident(&s)).unwrap_or_default();
    sign(&config, &committer, b"Gitsune : essai de signature\n").map(|_| ())
}

/// Fichier temporaire minimal (sans dépendance) : supprimé à la fin.
mod tempfile_lite {
    use std::path::{Path, PathBuf};

    pub struct TempFile(PathBuf);

    impl TempFile {
        /// Fichier créé dans `dir` (dossier temporaire du système sans dossier).
        pub fn with(dir: Option<&Path>, suffix: &str, content: &[u8]) -> crate::Result<Self> {
            use std::sync::atomic::{AtomicU64, Ordering};
            static N: AtomicU64 = AtomicU64::new(0);
            let dir = dir.map_or_else(std::env::temp_dir, Path::to_path_buf);
            let path = dir.join(format!(
                "gitsune-signing-{}-{}{suffix}",
                std::process::id(),
                N.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::write(&path, content)?;
            Ok(Self(path))
        }

        /// Chemin passé au programme ; sous Windows avec des `\\` (le dossier `.git` lu par
        /// libgit2 en a des `/`), la forme qu'attend un programme natif.
        pub fn path_string(&self) -> String {
            let text = self.0.to_string_lossy().into_owned();
            if cfg!(windows) {
                text.replace('/', "\\")
            } else {
                text
            }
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
            dir: None,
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
    fn fichiers_ssh_dans_le_dossier_du_depot() {
        let dir = tempfile::tempdir().unwrap();
        let mut c = config(SigningFormat::Ssh, Some("key::ssh-ed25519 AAAA test"));
        c.dir = Some(dir.path().to_path_buf());
        let command = sign_command(&c, "", b"x").unwrap();
        // Clé en clair et données : dans `.git`, pas dans `%TEMP%` (programmes empaquetés).
        assert!(PathBuf::from(&command.args[5]).starts_with(dir.path()));
        assert!(PathBuf::from(command.args.last().unwrap()).starts_with(dir.path()));
    }

    /// Faux ssh-keygen : script shell qui écrit (ou non) `<dernier argument>.sig`.
    #[cfg(unix)]
    fn fake_signer(dir: &std::path::Path, body: &str) -> SigningConfig {
        use std::os::unix::fs::PermissionsExt;
        let program = dir.join("faux-ssh-keygen");
        std::fs::write(
            &program,
            format!("#!/bin/sh\nfor last; do :; done\n{body}\n"),
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        SigningConfig {
            format: SigningFormat::Ssh,
            key: Some("/k/id_ed25519".into()),
            program: program.to_string_lossy().into_owned(),
            dir: Some(dir.to_path_buf()),
        }
    }

    #[cfg(unix)]
    #[test]
    fn signature_ssh_lue_a_cote_des_donnees() {
        let dir = tempfile::tempdir().unwrap();
        // Fins de ligne Windows : retirées comme le fait Git.
        let c = fake_signer(dir.path(), r#"printf 'SIG\r\nNATURE\r\n' > "$last.sig""#);
        assert_eq!(sign(&c, "", b"x").unwrap(), "SIG\nNATURE\n");
        // Rien ne reste dans le dossier du dépôt.
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("gitsune-signing-")
            })
            .collect();
        assert!(left.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn signature_ssh_absente_malgre_un_succes() {
        let dir = tempfile::tempdir().unwrap();
        let c = fake_signer(dir.path(), "exit 0");
        let e = sign(&c, "", b"x").unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::SigningFailed);
        let detail = e.detail.unwrap_or_default();
        assert!(
            detail.starts_with("failed reading ssh signing data buffer from '")
                && detail.contains(".buf.sig")
                && detail.ends_with("(code 0)"),
            "{detail}"
        );
        // Les deux emplacements essayés : dépôt, puis dossier temporaire du système.
        assert!(detail.contains("', then '"), "{detail}");
        // Sortie d'erreur du programme : préférée au message générique.
        let c = fake_signer(dir.path(), "echo 'agent refusé' >&2; exit 1");
        assert_eq!(
            sign(&c, "", b"x").unwrap_err().detail.as_deref(),
            Some("agent refusé")
        );
    }

    #[cfg(unix)]
    #[test]
    fn signature_ssh_en_retard_ou_sur_la_sortie() {
        let dir = tempfile::tempdir().unwrap();
        // Alias qui rend la main avant le vrai signeur : `.sig` écrit un peu après.
        let c = fake_signer(
            dir.path(),
            r#"(sleep 0.1; echo TARD > "$last.sig") & exit 0"#,
        );
        assert_eq!(sign(&c, "", b"x").unwrap(), "TARD\n");
        // Remplaçant qui écrit la signature sur sa sortie.
        let c = fake_signer(
            dir.path(),
            "printf -- '-----BEGIN SSH SIGNATURE-----\\nAAAA\\n-----END SSH SIGNATURE-----\\n'",
        );
        assert!(sign(&c, "", b"x")
            .unwrap()
            .starts_with("-----BEGIN SSH SIGNATURE-----\nAAAA"));
    }

    #[cfg(unix)]
    #[test]
    fn signature_ssh_dans_le_dossier_temporaire_si_le_depot_ne_convient_pas() {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().join("repo.git");
        std::fs::create_dir(&repo).unwrap();
        let calls = dir.path().join("appels");
        // Signeur qui n'écrit rien dans le dossier du dépôt (disque qu'il ne voit pas).
        let mut c = fake_signer(
            dir.path(),
            &format!(
                r#"echo x >> "{calls}"; case "$last" in "{repo}"*) exit 0;; esac; echo OK > "$last.sig""#,
                calls = calls.display(),
                repo = repo.display()
            ),
        );
        c.dir = Some(repo.clone());
        assert_eq!(sign(&c, "", b"x").unwrap(), "OK\n");
        let count = || std::fs::read_to_string(&calls).unwrap().lines().count();
        assert_eq!(count(), 2);
        // Retenu pour la session : un seul appel ensuite.
        assert_eq!(sign(&c, "", b"x").unwrap(), "OK\n");
        assert_eq!(count(), 3);
        // Aucun fichier laissé dans le dépôt.
        assert_eq!(std::fs::read_dir(&repo).unwrap().count(), 0);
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
            dir: None,
        };
        let e = sign(&c, "", b"x").unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::SigningFailed);
        assert_eq!(e.subject.as_deref(), Some("gitsune-programme-introuvable"));
    }
}
