//! Fournisseur GitHub Copilot : la demande passe par GitHub Copilot CLI (`copilot`),
//! installée et connectée par l'utilisateur (`copilot login`, ou la session de `gh`). Gitsune
//! ne voit aucun jeton : la CLI s'authentifie seule, et l'usage est décompté de l'abonnement
//! Copilot de l'utilisateur (ou de son entreprise).
//!
//! Mode non interactif, sans aucun outil (`--available-tools none`) : le modèle ne peut ni
//! lire, ni écrire, ni lancer de commande ; il répond seulement. La demande est passée sur
//! l'entrée standard (pas de limite de longueur de la ligne de commande sous Windows), la
//! réponse lue au fil de l'eau sur la sortie (`-s` : la réponse seule).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use gitsune_core::{err, Error};
use serde::Serialize;

use crate::ai::{AiText, Prompt};

/// Délai maximal d'une demande (au-delà, la CLI est arrêtée).
const TIMEOUT: Duration = Duration::from_secs(300);

#[cfg(windows)]
const NAMES: &[&str] = &["copilot.exe", "copilot.cmd"];
#[cfg(not(windows))]
const NAMES: &[&str] = &["copilot"];

/// Dossiers où chercher la CLI en plus du PATH : une application lancée depuis le Finder
/// (macOS) ou un raccourci n'hérite pas du PATH du terminal (Homebrew, npm…).
fn extra_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(Path::new(&appdata).join("npm"));
        }
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local = Path::new(&local);
            dirs.push(local.join("Microsoft").join("WinGet").join("Links"));
            dirs.push(local.join("Programs").join("GitHub Copilot CLI"));
        }
    } else {
        dirs.push("/opt/homebrew/bin".into());
        dirs.push("/usr/local/bin".into());
        if let Some(home) = &home {
            dirs.push(home.join(".local/bin"));
            dirs.push(home.join(".npm-global/bin"));
            dirs.push(home.join(".volta/bin"));
        }
    }
    dirs
}

/// PATH donné à la CLI : celui de Gitsune, complété des dossiers usuels (la version npm
/// de la CLI a besoin de `node`, souvent rangé à côté).
pub(crate) fn search_path() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    for dir in extra_dirs() {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    dirs
}

/// Chemin de la CLI, si elle est installée.
pub fn program() -> Option<PathBuf> {
    search_path()
        .into_iter()
        .flat_map(|dir| NAMES.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    if let Ok(path) = std::env::join_paths(search_path()) {
        cmd.env("PATH", path);
    }
    cmd.env("NO_COLOR", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW : pas de console qui s'affiche
    }
    cmd
}

/// État de la CLI pour les réglages : installée ou non, sa version et sa connexion.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotStatus {
    pub installed: bool,
    pub version: Option<String>,
    /// Identification que la CLI utilisera (`None` : aucune trouvée, connexion à faire).
    pub auth: Option<CopilotAuth>,
}

/// D'où la CLI tire son identification, dans son ordre de recherche.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CopilotAuthSource {
    /// Variable d'environnement (`COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`).
    Env,
    /// Compte connecté par `copilot login` (jeton dans le trousseau du système).
    Login,
    /// Session de GitHub CLI (`gh auth login`).
    Gh,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopilotAuth {
    pub source: CopilotAuthSource,
    /// Identifiant GitHub, s'il est connu.
    pub login: Option<String>,
    /// Hôte (`https://github.com`, GHE…) ou nom de la variable d'environnement.
    pub detail: Option<String>,
}

/// Variables lues par la CLI avant tout (la première non vide l'emporte).
const TOKEN_VARS: [&str; 3] = ["COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];

/// Compte retenu par `copilot login` d'après `config.json` : le dernier connecté s'il est
/// toujours dans la liste des comptes, sinon le premier ; ou un jeton rangé dans le
/// fichier faute de trousseau. Le jeton lui-même n'est jamais lu.
fn login_from_config(text: &str) -> Option<CopilotAuth> {
    // Le fichier peut commencer par des lignes de commentaire (`//`).
    let json: String = text
        .lines()
        .filter(|l| !l.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n");
    let value: serde_json::Value = serde_json::from_str(&json).ok()?;
    let user = |v: &serde_json::Value| {
        let login = v["login"].as_str().filter(|s| !s.trim().is_empty())?;
        Some((login.to_string(), v["host"].as_str().map(str::to_string)))
    };
    let users: Option<Vec<(String, Option<String>)>> = value["logged_in_users"]
        .as_array()
        .map(|list| list.iter().filter_map(user).collect());
    let last = user(&value["last_logged_in_user"]);
    let chosen = match (&users, last) {
        (Some(users), Some(last)) if users.iter().any(|u| u.0 == last.0) => Some(last),
        (Some(users), _) => users.first().cloned(),
        (None, last) => last,
    };
    if let Some((login, host)) = chosen {
        return Some(CopilotAuth {
            source: CopilotAuthSource::Login,
            login: Some(login),
            detail: host,
        });
    }
    let has_tokens = match &value["copilot_tokens"] {
        serde_json::Value::String(s) => !s.trim().is_empty(),
        serde_json::Value::Object(o) => !o.is_empty(),
        _ => false,
    };
    has_tokens.then_some(CopilotAuth {
        source: CopilotAuthSource::Login,
        login: None,
        detail: None,
    })
}

/// Compte de GitHub CLI pour github.com d'après `hosts.yml` (seule la ligne `user:` est
/// lue : un éventuel jeton du fichier est ignoré).
fn login_from_gh_hosts(text: &str) -> Option<CopilotAuth> {
    let mut in_github = false;
    for line in text.lines() {
        if !line.starts_with(' ') && !line.starts_with('\t') {
            in_github = line.trim_end() == "github.com:";
            continue;
        }
        if in_github {
            if let Some(user) = line.trim().strip_prefix("user:") {
                let user = user.trim().trim_matches(['"', '\'']);
                if !user.is_empty() {
                    return Some(CopilotAuth {
                        source: CopilotAuthSource::Gh,
                        login: Some(user.to_string()),
                        detail: Some("github.com".into()),
                    });
                }
            }
        }
    }
    None
}

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Fichier de configuration de Copilot CLI (`COPILOT_HOME`, sinon `~/.copilot`).
fn copilot_config() -> Option<PathBuf> {
    let dir = std::env::var_os("COPILOT_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| home().map(|h| h.join(".copilot")))?;
    Some(dir.join("config.json"))
}

/// `hosts.yml` de GitHub CLI (`GH_CONFIG_DIR`, sinon son dossier de configuration).
fn gh_hosts() -> Option<PathBuf> {
    let env = |name: &str| {
        std::env::var_os(name)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    let dir = env("GH_CONFIG_DIR").or_else(|| {
        if cfg!(windows) {
            env("APPDATA").map(|d| d.join("GitHub CLI"))
        } else {
            env("XDG_CONFIG_HOME")
                .map(|d| d.join("gh"))
                .or_else(|| home().map(|h| h.join(".config").join("gh")))
        }
    })?;
    Some(dir.join("hosts.yml"))
}

/// Identification que la CLI utilisera, dans son ordre de recherche ; locale, sans réseau
/// ni requête facturée (elle ne dit pas si le jeton est encore accepté).
pub fn auth() -> Option<CopilotAuth> {
    if let Some(var) = TOKEN_VARS
        .iter()
        .find(|v| std::env::var_os(v).is_some_and(|x| !x.is_empty()))
    {
        return Some(CopilotAuth {
            source: CopilotAuthSource::Env,
            login: None,
            detail: Some((*var).to_string()),
        });
    }
    let read = |path: Option<PathBuf>| path.and_then(|p| std::fs::read_to_string(p).ok());
    read(copilot_config())
        .and_then(|text| login_from_config(&text))
        .or_else(|| read(gh_hosts()).and_then(|text| login_from_gh_hosts(&text)))
}

/// Cherche la CLI et lit sa version (rapide, sans réseau ni requête facturée).
pub fn status() -> CopilotStatus {
    let Some(program) = program() else {
        return CopilotStatus::default();
    };
    let version = command(&program)
        .arg("--version")
        .stdin(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            let text = String::from_utf8_lossy(&o.stdout).into_owned();
            text.split_whitespace()
                .find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()))
                .map(|v| v.trim_end_matches('.').to_string())
        });
    CopilotStatus {
        installed: true,
        version,
        auth: auth(),
    }
}

/// Connexion de la CLI au compte GitHub : `copilot login` ouvre le navigateur et attend
/// l'autorisation (au plus `TIMEOUT`).
pub fn login() -> Result<(), Error> {
    let program = program().ok_or_else(|| err!(CopilotMissing))?;
    let mut child = command(&program)
        .args(["login", "--web-flow"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| err!(CommandFailed, "copilot login").detail(e.to_string()))?;
    let started = Instant::now();
    loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|e| err!(Io).detail(e.to_string()))?
        {
            if status.success() {
                return Ok(());
            }
            let mut detail = String::new();
            if let Some(mut stderr) = child.stderr.take() {
                let _ = stderr.read_to_string(&mut detail);
            }
            return Err(err!(CommandFailed, "copilot login").detail(detail.trim().to_string()));
        }
        if started.elapsed() > TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return Err(err!(CommandFailed, "copilot login").detail("délai dépassé"));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

/// Texte envoyé à la CLI : la consigne puis la demande. La CLI garde sa propre consigne
/// d'agent ; la nôtre, dans le message, lui dit de répondre directement.
pub fn prompt_text(prompt: &Prompt) -> String {
    format!(
        "<instructions>\n{}\n\nYou have no tools: answer directly with the requested output \
         only, whatever its length.\n</instructions>\n\n{}\n",
        prompt.system, prompt.user
    )
}

/// Erreur d'après la sortie d'erreur de la CLI.
fn failure(stderr: &str) -> Error {
    let text = stderr.trim();
    let lower = text.to_lowercase();
    if lower.contains("no authentication information")
        || lower.contains("could not be validated")
        || lower.contains("/login")
        || lower.contains("not authenticated")
    {
        return err!(CopilotLogin).detail(text.to_string());
    }
    if lower.contains("rate limit") || lower.contains("quota") {
        return err!(AiBusy, "GitHub Copilot").detail(text.to_string());
    }
    err!(ProviderApi, "GitHub Copilot").detail(text.to_string())
}

/// Ajoute à `pending` les octets lus et rend le texte complet (un caractère UTF-8 coupé
/// entre deux lectures attend la suivante).
fn take_text(pending: &mut Vec<u8>, bytes: &[u8]) -> String {
    pending.extend_from_slice(bytes);
    let valid = match std::str::from_utf8(pending) {
        Ok(_) => pending.len(),
        Err(e) if e.error_len().is_none() => e.valid_up_to(),
        // Octets invalides : remplacés, rien n'est retenu.
        Err(_) => pending.len(),
    };
    let text = String::from_utf8_lossy(&pending[..valid]).into_owned();
    pending.drain(..valid);
    text
}

/// Envoie `prompt` à Copilot (`model` : `auto` ou vide pour laisser Copilot choisir) ;
/// `on_text` reçoit chaque morceau de texte. Bloquant : à lancer hors du fil principal.
pub fn complete(
    model: &str,
    prompt: &Prompt,
    cancel: Arc<AtomicBool>,
    mut on_text: impl FnMut(&str),
) -> Result<AiText, Error> {
    let program = program().ok_or_else(|| err!(CopilotMissing))?;
    // Dossier de travail vide : rien du dépôt n'est chargé (instructions, skills…).
    let work = std::env::temp_dir().join("gitsune-copilot");
    std::fs::create_dir_all(&work).map_err(|e| err!(Io).detail(e.to_string()))?;
    let mut cmd = command(&program);
    cmd.args([
        "-s",
        "--no-color",
        "--stream",
        "on",
        "--available-tools",
        "none",
        "--no-custom-instructions",
        "--disable-builtin-mcps",
        "--no-ask-user",
        "--log-level",
        "none",
    ]);
    let model = model.trim();
    if !model.is_empty() && model != "auto" {
        cmd.args(["--model", model]);
    }
    let mut child: Child = cmd
        .current_dir(&work)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| err!(CommandFailed, "copilot").detail(e.to_string()))?;

    // Entrée et sortie d'erreur dans leurs fils : une longue demande ne bloque pas la
    // lecture de la réponse (tampons des tubes limités).
    let input = prompt_text(prompt);
    let mut stdin = child.stdin.take();
    let writer = std::thread::spawn(move || {
        if let Some(stdin) = stdin.as_mut() {
            let _ = stdin.write_all(input.as_bytes());
        }
        drop(stdin);
    });
    let mut stderr = child.stderr.take();
    let errors = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(stderr) = stderr.as_mut() {
            let _ = stderr.read_to_string(&mut text);
        }
        text
    });
    let mut stdout = child.stdout.take().ok_or_else(|| err!(Io))?;

    // Surveillance : annulation demandée ou délai dépassé, la CLI est arrêtée (la lecture
    // de la sortie se termine alors d'elle-même).
    let child = Arc::new(Mutex::new(child));
    let done = Arc::new(AtomicBool::new(false));
    let stopped = Arc::new(AtomicBool::new(false));
    let watcher = {
        let child = child.clone();
        let done = done.clone();
        let stopped = stopped.clone();
        let cancel = cancel.clone();
        let started = Instant::now();
        std::thread::spawn(move || {
            while !done.load(Ordering::Relaxed) {
                if cancel.load(Ordering::Relaxed) || started.elapsed() > TIMEOUT {
                    stopped.store(true, Ordering::Relaxed);
                    if let Ok(mut child) = child.lock() {
                        let _ = child.kill();
                    }
                    break;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        })
    };

    let mut out = AiText::default();
    let mut pending = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        match stdout.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                let text = take_text(&mut pending, &buf[..n]);
                if !text.is_empty() {
                    out.text.push_str(&text);
                    on_text(&text);
                }
            }
        }
    }
    let status = child
        .lock()
        .map_err(|e| err!(Task).detail(e.to_string()))?
        .wait()
        .map_err(|e| err!(Io).detail(e.to_string()))?;
    done.store(true, Ordering::Relaxed);
    let _ = watcher.join();
    let _ = writer.join();
    let stderr = errors.join().unwrap_or_default();
    if stopped.load(Ordering::Relaxed) {
        out.cancelled = cancel.load(Ordering::Relaxed);
        if !out.cancelled {
            return Err(err!(AiBusy, "GitHub Copilot").detail("délai dépassé"));
        }
        return Ok(out);
    }
    if !status.success() {
        return Err(failure(&stderr));
    }
    // `-s` termine la réponse par une fin de ligne.
    let trimmed = out.text.trim_end().len();
    out.text.truncate(trimmed);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texte_coupe_entre_deux_lectures() {
        let mut pending = Vec::new();
        let bytes = "é".as_bytes();
        assert_eq!(take_text(&mut pending, &[b'a', bytes[0]]), "a");
        assert_eq!(take_text(&mut pending, &bytes[1..]), "é");
        assert!(pending.is_empty());
    }

    #[test]
    fn erreurs_de_la_cli() {
        assert_eq!(
            failure("Error: No authentication information found.").code,
            gitsune_core::ErrorCode::CopilotLogin
        );
        assert_eq!(
            failure("Error: model unknown").code,
            gitsune_core::ErrorCode::ProviderApi
        );
    }

    #[test]
    fn demande_envoyee() {
        let text = prompt_text(&Prompt {
            system: "Sois bref.".into(),
            user: "<diff>\n+a\n</diff>".into(),
            max_tokens: 10,
            effort: "low",
        });
        assert!(text.starts_with("<instructions>\nSois bref."));
        assert!(text.ends_with("<diff>\n+a\n</diff>\n"));
    }

    #[test]
    fn compte_de_copilot_login() {
        let config = r#"// Fichier de Copilot CLI
{
  "banner": "never",
  "last_logged_in_user": { "host": "https://github.com", "login": "MrBiggleux" },
  "logged_in_users": [
    { "host": "https://github.com", "login": "autre" },
    { "host": "https://github.com", "login": "MrBiggleux" }
  ]
}"#;
        let auth = login_from_config(config).unwrap();
        assert_eq!(auth.source, CopilotAuthSource::Login);
        assert_eq!(auth.login.as_deref(), Some("MrBiggleux"));
        // Déconnecté : le dernier compte n'est plus dans la liste.
        let logged_out =
            r#"{ "last_logged_in_user": { "login": "MrBiggleux" }, "logged_in_users": [] }"#;
        assert_eq!(login_from_config(logged_out), None);
        // Jeton rangé dans le fichier faute de trousseau.
        let file_token = r#"{ "copilot_tokens": { "https://github.com:moi": "…" } }"#;
        assert_eq!(login_from_config(file_token).unwrap().login, None);
        assert_eq!(login_from_config(r#"{ "theme": "dark" }"#), None);
        assert_eq!(login_from_config("pas du json"), None);
    }

    #[test]
    fn session_de_github_cli() {
        let hosts = "github.example.com:\n    user: pro\ngithub.com:\n    git_protocol: https\n    users:\n        moi:\n    user: moi\n";
        let auth = login_from_gh_hosts(hosts).unwrap();
        assert_eq!(
            (auth.source, auth.login.as_deref()),
            (CopilotAuthSource::Gh, Some("moi"))
        );
        assert_eq!(
            login_from_gh_hosts("github.example.com:\n    user: pro\n"),
            None
        );
    }
}
