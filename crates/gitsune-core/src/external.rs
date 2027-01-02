//! Git externe (celui du système, ou la distribution embarquée pour LFS) pour les transferts
//! lourds : clonage et récupération (donc la partie fetch du pull). Git résout les deltas sur
//! tous les cœurs et extrait les fichiers en parallèle, là où libgit2 n'a qu'un fil ; tout le
//! reste (historique, diff, index, commits, fusions) reste à libgit2 sur le même dépôt.
//!
//! Identifiants : Gitsune se lance lui-même comme programme de saisie (`GIT_ASKPASS`,
//! `SSH_ASKPASS` : `gitsune <question>`, reconnu à [`ASKPASS_ENV`], voir [`askpass_prompt`])
//! et répond par une liaison locale éphémère
//! ([`Askpass`]) avec une clé à usage unique ; aucun secret ne passe par l'environnement, les
//! arguments ni un fichier. Progression lue sur la sortie d'erreur de Git (`--progress`),
//! même phases que le moteur embarqué.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use rand_core::{OsRng, RngCore};

#[cfg(test)]
use crate::error::ErrorCode;
use crate::error::{Error, Result};
use crate::hosted::url_host;
use crate::lfs::GitRuntime;
use crate::remote::{done, name_from_url, CredentialProvider, Progress, ProgressFn, Throttle};
use crate::types::{CloneOptions, ProgressPhase};

/// Variable qui dit au programme de saisie où joindre l'opération : `adresse clé`.
pub const ASKPASS_ENV: &str = "GITSUNE_ASKPASS";
/// Argument qui lance Gitsune en programme de saisie à la main (Git et SSH ne l'ajoutent pas).
pub const ASKPASS_ARG: &str = "--askpass";

/// Question à laquelle répondre si ce processus est le programme de saisie, d'après ses
/// arguments (`args`, programme compris) et la présence de [`ASKPASS_ENV`].
///
/// Git et SSH lancent `GIT_ASKPASS` / `SSH_ASKPASS` tel quel, avec la question pour seul
/// argument (`gitsune "Username for 'https://github.com': "`) : impossible d'y ajouter
/// `--askpass`. On les reconnaît donc à la variable, posée seulement pour les commandes Git
/// d'une opération, et à cet argument unique ; `gitsune --askpass <question>` reste possible.
pub fn askpass_prompt(args: &[String], env_set: bool) -> Option<String> {
    match args.get(1..)? {
        [flag, rest @ ..] if flag == ASKPASS_ARG => Some(rest.join(" ")),
        [prompt] if env_set => Some(prompt.clone()),
        _ => None,
    }
}

/// Git externe prêt à l'emploi : la distribution ([`GitRuntime`]) et l'exécutable à donner à
/// Git comme programme de saisie (Gitsune lui-même).
#[derive(Debug, Clone)]
pub struct ExternalGit {
    runtime: GitRuntime,
    git: PathBuf,
    askpass: PathBuf,
}

/// Version de Git d'une distribution (`git --version`), pour les réglages.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalGitInfo {
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

impl ExternalGit {
    /// `None` sans Git trouvé (embarqué ou dans le PATH).
    pub fn new(runtime: &GitRuntime, askpass: PathBuf) -> Option<Self> {
        let git = runtime.git()?;
        Some(Self {
            runtime: runtime.clone(),
            git,
            askpass,
        })
    }

    pub fn info(runtime: &GitRuntime) -> ExternalGitInfo {
        let Some(git) = runtime.git() else {
            return ExternalGitInfo {
                available: false,
                path: None,
                version: None,
            };
        };
        let version = runtime
            .command(&git)
            .arg("--version")
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .map(|v| v.strip_prefix("git version ").unwrap_or(&v).to_string());
        ExternalGitInfo {
            available: true,
            path: Some(git.to_string_lossy().into_owned()),
            version,
        }
    }

    /// Commande Git avec les identifiants de l'opération : programme de saisie, clé SSH du
    /// compte (`GIT_SSH_COMMAND`), assistants d'identification de Git écartés quand Gitsune
    /// connaît un compte pour l'adresse (sinon ils répondent avant le programme de saisie).
    fn command(
        &self,
        askpass: &Askpass,
        creds: &dyn CredentialProvider,
        url: Option<&str>,
    ) -> Command {
        // URL de cette commande : Git ne cite que l'hôte dans ses questions.
        askpass.set_operation(url);
        let mut cmd = self.runtime.command(&self.git);
        cmd.env("GIT_ASKPASS", &self.askpass)
            .env("SSH_ASKPASS", &self.askpass)
            .env("SSH_ASKPASS_REQUIRE", "force")
            .env(ASKPASS_ENV, askpass.env_value())
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .env("LANG", "C")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        // Transport `ext::` (une commande quelconque dans l'URL d'un remote) : jamais, ni
        // pour une URL saisie, ni pour celle qu'un dépôt ouvert porte dans sa configuration.
        cmd.arg("-c").arg("protocol.ext.allow=never");
        if let Some(url) = url {
            if creds.https(url).is_some() {
                cmd.arg("-c").arg("credential.helper=");
            }
            if let Some((key, _)) = creds.ssh_key(url) {
                let key = key.to_string_lossy().replace('\\', "/");
                cmd.env(
                    "GIT_SSH_COMMAND",
                    format!("ssh -o IdentitiesOnly=yes -i \"{key}\""),
                );
            }
        }
        cmd
    }

    /// Clone dans `parent/<nom>` ; renvoie le chemin du dépôt. Sous-modules au mieux, comme le
    /// moteur embarqué : le dépôt est cloné même si l'un d'eux échoue.
    pub fn clone(
        &self,
        options: &CloneOptions,
        creds: &dyn CredentialProvider,
        progress: ProgressFn<'_>,
    ) -> Result<String> {
        let name = options
            .name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| name_from_url(&options.url));
        let dest = Path::new(&options.parent).join(name.trim());
        if dest.exists() && std::fs::read_dir(&dest)?.next().is_some() {
            bail!(DestinationExists, dest.to_string_lossy());
        }
        let created = !dest.exists();
        let url = options.url.trim();
        let result = Askpass::serve(creds, |askpass| {
            let mut cmd = self.command(askpass, creds, Some(url));
            cmd.arg("clone").arg("--progress");
            if let Some(branch) = options
                .branch
                .as_deref()
                .map(str::trim)
                .filter(|b| !b.is_empty())
            {
                cmd.arg("--branch").arg(branch);
            }
            cmd.arg("--").arg(url).arg(&dest);
            run(cmd, url, progress)?;
            if options.submodules {
                let mut sub = self.command(askpass, creds, None);
                sub.arg("-C").arg(&dest).args([
                    "submodule",
                    "update",
                    "--init",
                    "--recursive",
                    "--progress",
                ]);
                if let Err(e) = run(sub, url, progress) {
                    log::warn!("sous-modules de « {url} » : {e}");
                }
            }
            Ok(())
        });
        match result {
            Ok(()) => {
                done(progress);
                Ok(dest.to_string_lossy().into_owned())
            }
            Err(e) => {
                if created {
                    let _ = std::fs::remove_dir_all(&dest);
                }
                Err(e)
            }
        }
    }

    /// `git fetch <remote>` dans le dépôt `path` (tags selon la configuration, comme Git).
    pub fn fetch_remote(
        &self,
        path: &str,
        remote: &str,
        prune: bool,
        creds: &dyn CredentialProvider,
        progress: ProgressFn<'_>,
    ) -> Result<()> {
        let url = crate::remote::remote_urls(path)?
            .into_iter()
            .find(|(name, _)| name == remote)
            .and_then(|(_, urls)| urls.into_iter().next())
            .ok_or_else(|| err!(RemoteNotFound, remote))?;
        Askpass::serve(creds, |askpass| {
            let mut cmd = self.command(askpass, creds, Some(&url));
            cmd.arg("-C").arg(path).arg("fetch").arg("--progress");
            if prune {
                cmd.arg("--prune");
            }
            cmd.arg("--").arg(remote);
            run(cmd, &url, progress)
        })
    }
}

/// Lance Git, suit sa progression et traduit son échec ; `url` sert de sujet aux erreurs.
fn run(mut cmd: Command, url: &str, progress: ProgressFn<'_>) -> Result<()> {
    let mut child = cmd.spawn().map_err(|e| err!(GitUnavailable).detail(e))?;
    let stderr = child.stderr.take().expect("sortie d'erreur redirigée");
    let throttle = Throttle::new(progress);
    let mut tail: Vec<String> = Vec::new();
    for line in lines(stderr) {
        match parse_progress(&line) {
            Some(p) => throttle.emit(p.phase, p.current, p.total, p.bytes),
            None if !line.trim().is_empty() => {
                if tail.len() >= 12 {
                    tail.remove(0);
                }
                tail.push(line);
            }
            None => {}
        }
    }
    let status = child.wait()?;
    if status.success() {
        return Ok(());
    }
    Err(failure(url, &tail, status.code()))
}

/// Lignes de la sortie de Git : la progression se réécrit sur place (`\r`), chaque réécriture
/// est une ligne.
fn lines(stderr: impl Read) -> impl Iterator<Item = String> {
    let mut reader = BufReader::new(stderr);
    std::iter::from_fn(move || {
        let mut buf = Vec::new();
        loop {
            let mut byte = [0u8; 1];
            match reader.read(&mut byte) {
                Ok(0) => {
                    return (!buf.is_empty()).then(|| String::from_utf8_lossy(&buf).into_owned())
                }
                Ok(_) => {
                    if byte[0] == b'\r' || byte[0] == b'\n' {
                        if buf.is_empty() {
                            continue;
                        }
                        return Some(String::from_utf8_lossy(&buf).into_owned());
                    }
                    buf.push(byte[0]);
                }
                Err(_) => return None,
            }
        }
    })
}

/// Progression d'une ligne de Git : `Receiving objects:  45% (1234/2748), 1.20 MiB | 2.00
/// MiB/s`, `Resolving deltas: 12% (…)`, `Updating files: 50% (…)`, et les messages du serveur
/// (`remote: Counting objects: 12% (…)`, `remote: Enumerating objects: 123`).
pub fn parse_progress(line: &str) -> Option<Progress> {
    let line = line.trim();
    let server = line.strip_prefix("remote:").map(str::trim);
    let text = server.unwrap_or(line);
    let (label, rest) = text.split_once(':')?;
    let phase = match label.trim() {
        "Enumerating objects" | "Counting objects" | "Compressing objects" => {
            ProgressPhase::Counting
        }
        "Receiving objects" => ProgressPhase::Receiving,
        "Resolving deltas" => ProgressPhase::Resolving,
        "Updating files" | "Checking out files" => ProgressPhase::Checkout,
        "Writing objects" => ProgressPhase::Pushing,
        _ => return None,
    };
    let (current, total) = counts(rest).unwrap_or((0, 0));
    let bytes = rest
        .split_once("), ")
        .and_then(|(_, after)| after.split('|').next())
        .and_then(size_bytes)
        .unwrap_or(0);
    Some(Progress {
        phase,
        current,
        total,
        bytes,
    })
}

/// `(fait/total)` d'une ligne, sinon le nombre d'une énumération (`123, done.` : total inconnu).
fn counts(rest: &str) -> Option<(usize, usize)> {
    if let Some((_, tail)) = rest.split_once('(') {
        let inner = tail.split(')').next()?;
        if let Some((a, b)) = inner.split_once('/') {
            return Some((a.trim().parse().ok()?, b.trim().parse().ok()?));
        }
    }
    let count: usize = rest
        .trim()
        .split(|c: char| !c.is_ascii_digit())
        .next()?
        .parse()
        .ok()?;
    Some((count, 0))
}

/// `1.20 MiB` → octets.
fn size_bytes(text: &str) -> Option<usize> {
    let mut parts = text.split_whitespace();
    let value: f64 = parts.next()?.parse().ok()?;
    let unit = parts.next().unwrap_or("bytes");
    let factor = match unit {
        "bytes" | "B" => 1.0,
        "KiB" => 1024.0,
        "MiB" => 1024.0 * 1024.0,
        "GiB" => 1024.0 * 1024.0 * 1024.0,
        _ => return None,
    };
    Some((value * factor) as usize)
}

/// Erreur codée d'après les dernières lignes de Git (identification, réseau, dépôt absent,
/// dossier occupé), sinon `commandFailed` avec ces lignes en détail.
fn failure(url: &str, tail: &[String], code: Option<i32>) -> Error {
    let text = tail.join("\n");
    let lower = text.to_ascii_lowercase();
    let host = url_host(url).unwrap_or_else(|| url.to_string());
    let contains = |needles: &[&str]| needles.iter().any(|n| lower.contains(n));
    let error = if contains(&[
        "authentication failed",
        "could not read username",
        "could not read password",
        "permission denied (publickey",
        "terminal prompts disabled",
        "invalid username or token",
    ]) {
        err!(AuthFailed, host)
    } else if contains(&[
        "could not resolve host",
        "unable to access",
        "connection refused",
        "connection timed out",
        "network is unreachable",
        "early eof",
    ]) {
        err!(Network, host)
    } else if contains(&[
        "repository not found",
        "repository '",
        "does not appear to be a git repository",
    ]) {
        err!(NotFound, url)
    } else if contains(&["already exists and is not an empty directory"]) {
        err!(DestinationExists, url)
    } else {
        err!(CommandFailed, "git")
    };
    let detail = if text.is_empty() {
        format!(
            "code {}",
            code.map(|c| c.to_string()).unwrap_or_else(|| "?".into())
        )
    } else {
        text
    };
    error.detail(detail)
}

/* ── Programme de saisie ──────────────────────────────────────────────────── */

/// Liaison locale éphémère qui répond aux questions de Git et de SSH pendant une opération :
/// Gitsune (`--askpass`) s'y connecte avec la clé reçue dans l'environnement, envoie la
/// question, reçoit la réponse (identifiant, jeton, phrase de passe d'une clé).
struct Askpass {
    addr: SocketAddr,
    key: String,
    /// URL de la commande Git en cours (remote complet) : Git ne cite que l'hôte dans ses
    /// questions (`Username for 'https://github.com'`), or le compte se choisit par dépôt.
    operation: Mutex<Option<String>>,
}

impl Askpass {
    fn env_value(&self) -> String {
        format!("{} {}", self.addr, self.key)
    }

    fn set_operation(&self, url: Option<&str>) {
        if let Ok(mut operation) = self.operation.lock() {
            *operation = url.map(str::to_string);
        }
    }

    fn operation(&self) -> Option<String> {
        self.operation.lock().ok().and_then(|o| o.clone())
    }

    /// Sert les questions pendant `work`, puis s'arrête.
    fn serve<T>(
        creds: &dyn CredentialProvider,
        work: impl FnOnce(&Askpass) -> Result<T>,
    ) -> Result<T> {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let mut raw = [0u8; 24];
        OsRng.fill_bytes(&mut raw);
        let key: String = raw.iter().map(|b| format!("{b:02x}")).collect();
        let askpass = Askpass {
            addr: listener.local_addr()?,
            key: key.clone(),
            operation: Mutex::new(None),
        };
        let stop = AtomicBool::new(false);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                while !stop.load(Ordering::Relaxed) {
                    match listener.accept() {
                        Ok((stream, _)) => {
                            // Sous Windows, la connexion acceptée hérite du mode non bloquant de
                            // l'écoute : la lecture échouerait si la question n'est pas encore
                            // arrivée (réponse vide, identifiants vides pour Git).
                            if let Err(e) = stream.set_nonblocking(false) {
                                log::warn!("programme de saisie : {e}");
                                continue;
                            }
                            let operation = askpass.operation();
                            if let Err(e) = answer(stream, &key, creds, operation.as_deref()) {
                                log::warn!("programme de saisie : {e}");
                            }
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(40));
                        }
                        Err(e) => {
                            log::warn!("programme de saisie : {e}");
                            break;
                        }
                    }
                }
            });
            let result = work(&askpass);
            stop.store(true, Ordering::Relaxed);
            result
        })
    }
}

/// Répond à une connexion : `clé\n<question>` → réponse, ligne vide si inconnue.
fn answer(
    mut stream: TcpStream,
    key: &str,
    creds: &dyn CredentialProvider,
    operation: Option<&str>,
) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut request = String::new();
    stream.read_to_string(&mut request)?;
    let (given, prompt) = request.split_once('\n').unwrap_or((request.as_str(), ""));
    let reply = if given.trim() == key {
        resolve(prompt, creds, operation).unwrap_or_default()
    } else {
        log::warn!("programme de saisie : clé inconnue");
        String::new()
    };
    stream.write_all(reply.as_bytes())?;
    stream.write_all(b"\n")?;
    stream.shutdown(Shutdown::Write)?;
    Ok(())
}

/// Réponse à une question de Git ou de SSH : `Username for 'https://github.com': `,
/// `Password for 'https://moi@github.com': `, `Enter passphrase for key '/home/moi/.ssh/id': `.
/// `operation` : URL de la commande en cours, qui désigne le dépôt (et donc son compte)
/// quand la question porte sur le même hôte.
pub fn resolve(
    prompt: &str,
    creds: &dyn CredentialProvider,
    operation: Option<&str>,
) -> Option<String> {
    let quoted = prompt.split('\'').nth(1)?;
    let lower = prompt.trim_start().to_ascii_lowercase();
    let target = || {
        operation
            .filter(|url| same_origin(url, quoted))
            .unwrap_or(quoted)
    };
    if lower.starts_with("username for") {
        creds.https(target()).map(|(user, _)| user)
    } else if lower.starts_with("password for") {
        creds.https(target()).map(|(_, token)| token)
    } else if lower.contains("passphrase for key") {
        creds.ssh_passphrase(Path::new(quoted))
    } else {
        None
    }
}

/// Même protocole, hôte et port (identifiant `moi@` et chemin ignorés) : la question de Git
/// (`https://moi@github.com`) porte sur le remote de l'opération (`https://github.com/a/b.git`).
fn same_origin(a: &str, b: &str) -> bool {
    let origin = |url: &str| -> Option<(String, String)> {
        let (scheme, rest) = url.trim().split_once("://")?;
        let authority = rest.split('/').next()?;
        let host = authority.rsplit('@').next()?;
        Some((scheme.to_ascii_lowercase(), host.to_ascii_lowercase()))
    };
    matches!((origin(a), origin(b)), (Some(x), Some(y)) if x == y)
}

/// Côté programme de saisie (`gitsune <question>`, voir [`askpass_prompt`]) : pose la question à l'opération
/// en cours, d'après [`ASKPASS_ENV`] ; `None` hors d'une opération de Gitsune.
pub fn askpass_client(prompt: &str) -> Option<String> {
    let env = std::env::var(ASKPASS_ENV).ok()?;
    let (addr, key) = env.split_once(' ')?;
    ask(addr.parse().ok()?, key, prompt)
}

fn ask(addr: SocketAddr, key: &str, prompt: &str) -> Option<String> {
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(5)).ok()?;
    stream
        .set_read_timeout(Some(Duration::from_secs(30)))
        .ok()?;
    stream
        .write_all(format!("{key}\n{prompt}").as_bytes())
        .ok()?;
    stream.shutdown(Shutdown::Write).ok()?;
    let mut reply = String::new();
    BufReader::new(stream).read_line(&mut reply).ok()?;
    Some(reply.trim_end_matches(['\r', '\n']).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progression_de_git() {
        let p =
            parse_progress("Receiving objects:  45% (1234/2748), 1.20 MiB | 2.00 MiB/s").unwrap();
        assert_eq!(
            (p.phase, p.current, p.total, p.bytes),
            (ProgressPhase::Receiving, 1234, 2748, 1258291)
        );
        let p = parse_progress("Resolving deltas: 100% (10/10), done.").unwrap();
        assert_eq!(
            (p.phase, p.current, p.total),
            (ProgressPhase::Resolving, 10, 10)
        );
        let p = parse_progress("Updating files:  50% (2432/4864)").unwrap();
        assert_eq!((p.phase, p.current), (ProgressPhase::Checkout, 2432));
        let p = parse_progress("remote: Counting objects:  12% (1234/9999)").unwrap();
        assert_eq!((p.phase, p.total), (ProgressPhase::Counting, 9999));
        let p = parse_progress("remote: Enumerating objects: 423134, done.").unwrap();
        assert_eq!(
            (p.phase, p.current, p.total),
            (ProgressPhase::Counting, 423134, 0)
        );
        assert!(parse_progress("Cloning into 'x'...").is_none());
        assert!(parse_progress("fatal: Authentication failed for 'https://x/'").is_none());
        assert_eq!(size_bytes("3.5 KiB"), Some(3584));
    }

    #[test]
    fn erreurs_traduites() {
        let e = failure(
            "https://github.com/a/b.git",
            &["fatal: Authentication failed for 'https://github.com/a/b.git/'".into()],
            Some(128),
        );
        assert_eq!(e.code, ErrorCode::AuthFailed);
        assert_eq!(e.subject.as_deref(), Some("github.com"));
        let e = failure(
            "https://x/y",
            &["fatal: unable to access 'https://x/y': Could not resolve host: x".into()],
            None,
        );
        assert_eq!(e.code, ErrorCode::Network);
        let e = failure(
            "https://x/y",
            &["fatal: destination path 'y' already exists and is not an empty directory.".into()],
            None,
        );
        assert_eq!(e.code, ErrorCode::DestinationExists);
        let e = failure("u", &[], Some(1));
        assert_eq!(e.code, ErrorCode::CommandFailed);
        assert_eq!(e.detail.as_deref(), Some("code 1"));
    }

    struct Fixed;
    impl CredentialProvider for Fixed {
        fn https(&self, url: &str) -> Option<(String, String)> {
            url.contains("github.com")
                .then(|| ("moi".to_string(), "jeton".to_string()))
        }
        fn ssh_key(&self, _: &str) -> Option<(PathBuf, Option<String>)> {
            None
        }
        fn ssh_passphrase(&self, key: &Path) -> Option<String> {
            (key == Path::new("/home/moi/.ssh/id")).then(|| "phrase".to_string())
        }
    }

    #[test]
    fn questions_et_reponses() {
        assert_eq!(
            resolve("Username for 'https://github.com': ", &Fixed, None).as_deref(),
            Some("moi")
        );
        assert_eq!(
            resolve("Password for 'https://moi@github.com': ", &Fixed, None).as_deref(),
            Some("jeton")
        );
        assert_eq!(
            resolve(
                "Enter passphrase for key '/home/moi/.ssh/id': ",
                &Fixed,
                None
            )
            .as_deref(),
            Some("phrase")
        );
        assert_eq!(
            resolve("Username for 'https://gitlab.com': ", &Fixed, None),
            None
        );
        assert_eq!(resolve("Something else", &Fixed, None), None);
    }

    /// Un compte par dépôt sur le même hôte : seule l'URL complète désigne le bon.
    struct ParDepot;
    impl CredentialProvider for ParDepot {
        fn https(&self, url: &str) -> Option<(String, String)> {
            let token = if url.contains("/perso/") {
                "jeton-perso"
            } else {
                "jeton-defaut"
            };
            Some(("x-access-token".into(), token.into()))
        }
        fn ssh_key(&self, _: &str) -> Option<(PathBuf, Option<String>)> {
            None
        }
        fn ssh_passphrase(&self, _: &Path) -> Option<String> {
            None
        }
    }

    #[test]
    fn compte_du_depot_de_l_operation() {
        let remote = Some("https://github.com/perso/notes.git");
        // Git ne cite que l'hôte : l'URL de l'opération désigne le compte du dépôt.
        assert_eq!(
            resolve(
                "Password for 'https://x-access-token@github.com': ",
                &ParDepot,
                remote
            )
            .as_deref(),
            Some("jeton-perso")
        );
        assert_eq!(
            resolve("Password for 'https://github.com': ", &ParDepot, None).as_deref(),
            Some("jeton-defaut")
        );
        // Autre hôte, autre protocole ou autre port : la question elle-même.
        for prompt in [
            "Password for 'https://gitlab.com': ",
            "Password for 'http://github.com': ",
            "Password for 'https://github.com:8443': ",
        ] {
            assert_eq!(
                resolve(prompt, &ParDepot, remote).as_deref(),
                Some("jeton-defaut"),
                "{prompt}"
            );
        }
        assert!(same_origin(
            "HTTPS://GitHub.com/a/b",
            "https://moi@github.com"
        ));
        assert!(!same_origin("pas une url", "https://github.com"));
    }

    #[test]
    fn programme_de_saisie_reconnu() {
        let args = |list: &[&str]| list.iter().map(|a| a.to_string()).collect::<Vec<_>>();
        // Comme Git et SSH le lancent : la question pour seul argument, variable posée.
        let prompt = "Username for 'https://github.com': ";
        assert_eq!(
            askpass_prompt(&args(&["gitsune", prompt]), true).as_deref(),
            Some(prompt)
        );
        // Sans la variable : lancement ordinaire (lien, dossier à ouvrir…).
        assert_eq!(askpass_prompt(&args(&["gitsune", prompt]), false), None);
        assert_eq!(askpass_prompt(&args(&["gitsune"]), true), None);
        assert_eq!(askpass_prompt(&args(&["gitsune", "a", "b"]), true), None);
        // À la main.
        assert_eq!(
            askpass_prompt(&args(&["gitsune", "--askpass", "Password", "for"]), false).as_deref(),
            Some("Password for")
        );
    }

    #[test]
    fn liaison_locale_avec_cle() {
        Askpass::serve(&ParDepot, |askpass| {
            // URL de la commande en cours, reprise par les réponses.
            askpass.set_operation(Some("https://github.com/perso/notes.git"));
            assert_eq!(
                ask(
                    askpass.addr,
                    &askpass.key,
                    "Password for 'https://github.com': "
                )
                .as_deref(),
                Some("jeton-perso")
            );
            Ok(())
        })
        .unwrap();
        Askpass::serve(&Fixed, |askpass| {
            assert_eq!(
                ask(
                    askpass.addr,
                    &askpass.key,
                    "Password for 'https://github.com': "
                )
                .as_deref(),
                Some("jeton")
            );
            // Mauvaise clé : réponse vide, jamais le secret.
            assert_eq!(
                ask(askpass.addr, "0000", "Password for 'https://github.com': ").as_deref(),
                Some("")
            );
            Ok(())
        })
        .unwrap();
    }

    /// Clonage et récupération par le Git du système, s'il est installé (sinon le test passe).
    #[test]
    fn clone_et_fetch_par_git_externe() {
        let runtime = GitRuntime::new(None);
        let Some(ext) = ExternalGit::new(&runtime, PathBuf::from("/bin/true")) else {
            return;
        };
        let origin = tempfile::tempdir().unwrap();
        let bare = origin.path().join("depot.git");
        let st = |args: &[&str], dir: &Path| {
            let out = Command::new(runtime.git().unwrap())
                .args(args)
                .current_dir(dir)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stderr)
            );
        };
        st(&["init", "-q", "--bare", "depot.git"], origin.path());
        let work = origin.path().join("work");
        st(
            &["clone", "-q", bare.to_str().unwrap(), "work"],
            origin.path(),
        );
        st(
            &[
                "-c",
                "user.name=a",
                "-c",
                "user.email=a@b",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "un",
            ],
            &work,
        );
        st(&["push", "-q", "origin", "HEAD"], &work);

        let parent = tempfile::tempdir().unwrap();
        let phases = std::sync::Mutex::new(Vec::new());
        let progress = |p: Progress| phases.lock().unwrap().push(p.phase);
        let cloned = ext
            .clone(
                &CloneOptions {
                    url: bare.to_string_lossy().into_owned(),
                    parent: parent.path().to_string_lossy().into_owned(),
                    name: Some("clone".into()),
                    ..Default::default()
                },
                &Fixed,
                &progress,
            )
            .unwrap();
        assert!(Path::new(&cloned).join(".git").is_dir());
        assert_eq!(phases.lock().unwrap().last(), Some(&ProgressPhase::Done));

        st(
            &[
                "-c",
                "user.name=a",
                "-c",
                "user.email=a@b",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "deux",
            ],
            &work,
        );
        st(&["push", "-q", "origin", "HEAD"], &work);
        ext.fetch_remote(&cloned, "origin", true, &Fixed, &progress)
            .unwrap();
        let repo = git2::Repository::open(&cloned).unwrap();
        let tip = repo
            .refname_to_id("refs/remotes/origin/HEAD")
            .or_else(|_| repo.refname_to_id("refs/remotes/origin/master"))
            .or_else(|_| repo.refname_to_id("refs/remotes/origin/main"))
            .unwrap();
        assert_eq!(
            repo.find_commit(tip).unwrap().summary().unwrap(),
            Some("deux")
        );

        // Remote inconnu, dépôt absent : erreurs codées.
        assert_eq!(
            ext.fetch_remote(&cloned, "nulle-part", false, &Fixed, &progress)
                .unwrap_err()
                .code,
            ErrorCode::RemoteNotFound
        );
        let missing = ext.clone(
            &CloneOptions {
                url: origin
                    .path()
                    .join("absent.git")
                    .to_string_lossy()
                    .into_owned(),
                parent: parent.path().to_string_lossy().into_owned(),
                name: Some("absent".into()),
                ..Default::default()
            },
            &Fixed,
            &progress,
        );
        assert!(missing.is_err());
        assert!(!parent.path().join("absent").exists(), "dossier nettoyé");
    }
}
