//! Remotes et réseau : récupération, tirage, poussée, clonage, avec authentification
//! (agent SSH, clés, jetons HTTPS) et progression.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use git2::{
    build::{CheckoutBuilder, RepoBuilder},
    Cred, CredentialType, FetchPrune, ProxyOptions, RemoteCallbacks, Repository,
};

use crate::error::{Error, ErrorCode, Result};
use crate::external::ExternalGit;
use crate::hosted::url_host;
use crate::ops::{merge_in, rebase_in};
use crate::repo::{self, open};
use crate::types::{
    CloneOptions, FetchOptions, MergeOptions, MergeOutcome, ProgressPhase, PullOptions,
    PushOptions, RebaseOutcome, RemoteCheck,
};

/// Identifiants fournis par l'application (comptes, trousseau).
pub trait CredentialProvider: Send + Sync {
    /// Utilisateur et jeton HTTPS pour cette URL.
    fn https(&self, url: &str) -> Option<(String, String)>;
    /// Clé SSH propre au compte associé à cette URL, et sa phrase de passe.
    fn ssh_key(&self, url: &str) -> Option<(PathBuf, Option<String>)>;
    /// Phrase de passe connue pour une clé (clés usuelles de ~/.ssh).
    fn ssh_passphrase(&self, key: &Path) -> Option<String>;
}

/// Aucun identifiant : agent SSH, clés sans phrase de passe et assistants de Git seulement.
pub struct NoCredentials;

impl CredentialProvider for NoCredentials {
    fn https(&self, _: &str) -> Option<(String, String)> {
        None
    }
    fn ssh_key(&self, _: &str) -> Option<(PathBuf, Option<String>)> {
        None
    }
    fn ssh_passphrase(&self, _: &Path) -> Option<String> {
        None
    }
}

/// Avancement d'une opération réseau.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub phase: ProgressPhase,
    pub current: usize,
    pub total: usize,
    pub bytes: usize,
}

pub type ProgressFn<'a> = &'a (dyn Fn(Progress) + Sync);

/// État partagé par les rappels d'une opération réseau : progression (au plus un
/// évènement toutes les 80 ms par phase) et cause précise d'un échec d'authentification,
/// que libgit2 ne sait transmettre que sous forme de texte.
pub(crate) struct Throttle<'a> {
    report: ProgressFn<'a>,
    last: RefCell<Option<(ProgressPhase, Instant)>>,
    failure: RefCell<Option<Error>>,
    host: RefCell<Option<String>>,
}

impl<'a> Throttle<'a> {
    pub(crate) fn new(report: ProgressFn<'a>) -> Self {
        Self {
            report,
            last: RefCell::new(None),
            failure: RefCell::new(None),
            host: RefCell::new(None),
        }
    }

    /// Hôte de l'opération, connu d'avance : une erreur levée avant tout rappel (défi
    /// d'identification illisible pour WinHTTP, réseau) le nomme quand même.
    pub(crate) fn know_host(&self, url: &str) {
        *self.host.borrow_mut() = Some(url_host(url).unwrap_or_else(|| url.to_string()));
    }

    /// Note la cause d'un échec et renvoie l'erreur à donner à libgit2.
    fn fail(&self, error: Error) -> git2::Error {
        let message = error.to_string();
        *self.failure.borrow_mut() = Some(error);
        git2::Error::from_str(&message)
    }

    /// Erreur à remonter : la cause notée par un rappel, sinon celle de libgit2 (avec
    /// l'hôte pour les erreurs d'authentification et de réseau).
    pub(crate) fn error(&self, e: git2::Error) -> Error {
        if let Some(failure) = self.failure.borrow_mut().take() {
            return failure;
        }
        let message = e.message().to_ascii_lowercase();
        let auth_scheme = message.contains("auth scheme");
        // libgit2 refuse la clé d'un hôte SSH absent de ~/.ssh/known_hosts (ou qui a changé)
        // avec un simple « certificat » : le dire, avec le remède.
        let host_key = e.code() == git2::ErrorCode::Certificate && message.contains("ssh hostkey");
        let mut error = Error::from(e);
        if host_key {
            error.code = ErrorCode::SshHostKey;
        }
        // Erreur « système » pendant un échange réseau : sous Windows, le transport WinHTTP
        // remonte ses échecs ainsi (« Input/output error ») ; c'est bien le réseau, ou
        // l'identification quand il n'a pas su lire les schémas proposés par le serveur ou
        // un proxy (« failed to parse supported auth schemes »).
        if error.code == ErrorCode::Io {
            error.code = if auth_scheme {
                ErrorCode::AuthFailed
            } else {
                ErrorCode::Network
            };
        }
        if error.subject.is_none()
            && matches!(
                error.code,
                ErrorCode::AuthFailed
                    | ErrorCode::Network
                    | ErrorCode::Certificate
                    | ErrorCode::SshHostKey
                    | ErrorCode::TransportInterrupted
                    | ErrorCode::Timeout
            )
        {
            error.subject = self.host.borrow().clone();
        }
        error
    }

    pub(crate) fn emit(&self, phase: ProgressPhase, current: usize, total: usize, bytes: usize) {
        let now = Instant::now();
        let mut last = self.last.borrow_mut();
        let due = match *last {
            Some((p, t)) => p != phase || current >= total || now - t >= Duration::from_millis(80),
            None => true,
        };
        if due {
            *last = Some((phase, now));
            (self.report)(Progress {
                phase,
                current,
                total,
                bytes,
            });
        }
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Un agent SSH semble disponible (sinon libssh2 échoue au lieu de passer à la suite).
fn agent_available() -> bool {
    if cfg!(windows) {
        Path::new(r"\\.\pipe\openssh-ssh-agent").exists()
    } else {
        std::env::var_os("SSH_AUTH_SOCK").is_some_and(|s| !s.is_empty())
    }
}

/// La clé privée est chiffrée par une phrase de passe.
fn key_is_encrypted(path: &Path) -> bool {
    match ssh_key::PrivateKey::read_openssh_file(path) {
        Ok(key) => key.is_encrypted(),
        // Ancien format PEM : l'en-tête le dit.
        Err(_) => std::fs::read_to_string(path)
            .map(|s| s.contains("ENCRYPTED"))
            .unwrap_or(false),
    }
}

/// Clés de ~/.ssh essayées en plus de celle du compte : un serveur SSH coupe la connexion
/// après quelques échecs (« Too many authentication failures »), d'où une limite.
const MAX_SSH_KEYS: usize = 5;

/// Clés privées de `dir` qui ont leur `.pub` à côté : les noms usuels d'abord
/// (`id_ed25519`, `id_ecdsa`, `id_rsa`), puis les autres, la plus récente en tête (celle
/// qu'on vient de créer, `id_ed25519_gitsune` par exemple).
pub(crate) fn ssh_dir_keys(dir: &Path) -> Vec<PathBuf> {
    const USUAL: [&str; 3] = ["id_ed25519", "id_ecdsa", "id_rsa"];
    let mut others: Vec<(std::time::SystemTime, PathBuf)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let public = entry.path();
            if public.extension().is_none_or(|e| e != "pub") {
                return None;
            }
            let private = public.with_extension("");
            let name = private.file_name()?.to_str()?;
            if USUAL.contains(&name) || !private.is_file() {
                return None;
            }
            let modified = private.metadata().and_then(|m| m.modified()).ok()?;
            Some((modified, private))
        })
        .collect();
    others.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    USUAL
        .iter()
        .map(|name| dir.join(name))
        .filter(|path| path.is_file())
        .chain(others.into_iter().map(|(_, path)| path))
        .collect()
}

/// Clés à essayer, dans l'ordre : celle du compte, puis celles de ~/.ssh utilisables (sans
/// phrase de passe, ou dont la phrase est connue), au plus [`MAX_SSH_KEYS`].
fn ssh_candidates(creds: &dyn CredentialProvider, url: &str) -> Vec<(PathBuf, Option<String>)> {
    let mut out = Vec::new();
    if let Some((key, passphrase)) = creds.ssh_key(url) {
        out.push((key, passphrase));
    }
    let Some(home) = home_dir() else {
        return out;
    };
    let mut added = 0;
    for path in ssh_dir_keys(&home.join(".ssh")) {
        if added == MAX_SSH_KEYS {
            break;
        }
        if out.iter().any(|(p, _)| *p == path) {
            continue;
        }
        let passphrase = creds.ssh_passphrase(&path);
        if passphrase.is_some() || !key_is_encrypted(&path) {
            out.push((path, passphrase));
            added += 1;
        }
    }
    out
}

/// Clés essayées, pour le détail de l'erreur : noms de fichiers (et `ssh-agent`), sans
/// texte à traduire ; vide si aucune.
fn tried_keys(keys: &[(PathBuf, Option<String>)], agent: bool) -> String {
    let names = keys
        .iter()
        .filter_map(|(path, _)| path.file_name().map(|n| n.to_string_lossy().into_owned()));
    agent
        .then(|| "ssh-agent".to_string())
        .into_iter()
        .chain(names)
        .collect::<Vec<_>>()
        .join(", ")
}

/// Délai d'établissement d'une connexion (TCP) à un serveur.
const CONNECT_TIMEOUT_MS: i32 = 15_000;
/// Silence maximal d'un serveur pendant un échange (SSH compris) : au-delà, l'opération
/// échoue au lieu d'attendre indéfiniment. Les serveurs Git envoient leur progression
/// pendant qu'ils préparent les objets ; une minute et demie sans rien est une panne.
const READ_TIMEOUT_MS: i32 = 90_000;

/// Délais réseau de libgit2, réglés une fois pour tout le processus. Sans eux, un serveur
/// qui accepte la connexion sans jamais répondre (pare-feu, VPN à moitié coupé, serveur SSH
/// figé) bloquait la récupération, et avec elle le fetch automatique, indéfiniment.
pub(crate) fn network_timeouts() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        // SAFETY: réglages globaux de libgit2, faits une seule fois (`Once`) avant l'échange
        // réseau qui les demande ; ils ne touchent à aucune donnée partagée par ailleurs.
        unsafe {
            if let Err(e) =
                git2::opts::set_server_connect_timeout_in_milliseconds(CONNECT_TIMEOUT_MS)
            {
                log::warn!("délai de connexion non réglé : {e}");
            }
            if let Err(e) = git2::opts::set_server_timeout_in_milliseconds(READ_TIMEOUT_MS) {
                log::warn!("délai de lecture non réglé : {e}");
            }
        }
    });
}

/// Rappels libgit2 : authentification (avec un nombre d'essais borné) et progression.
pub(crate) fn callbacks<'a>(
    creds: &'a dyn CredentialProvider,
    throttle: &'a Throttle<'a>,
) -> RemoteCallbacks<'a> {
    network_timeouts();
    let mut cb = RemoteCallbacks::new();
    let mut ssh_step = 0usize;
    let mut ssh_keys: Option<Vec<(PathBuf, Option<String>)>> = None;
    let mut https_step = 0usize;
    cb.credentials(move |url, username, allowed| {
        let user = username.unwrap_or("git");
        let host = url_host(url).unwrap_or_else(|| url.to_string());
        *throttle.host.borrow_mut() = Some(host.clone());
        if allowed.contains(CredentialType::USERNAME) {
            return Cred::username(user);
        }
        if allowed.contains(CredentialType::SSH_KEY) {
            let keys = ssh_keys.get_or_insert_with(|| ssh_candidates(creds, url));
            let use_agent = agent_available();
            let step = ssh_step;
            ssh_step += 1;
            if use_agent && step == 0 {
                return Cred::ssh_key_from_agent(user);
            }
            let index = step - usize::from(use_agent);
            if let Some((key, passphrase)) = keys.get(index) {
                let public = key.with_extension("pub");
                let public = public.is_file().then_some(public);
                return Cred::ssh_key(user, public.as_deref(), key, passphrase.as_deref());
            }
            return Err(throttle.fail(err!(SshKey, host).detail(tried_keys(keys, use_agent))));
        }
        if allowed.contains(CredentialType::USER_PASS_PLAINTEXT) {
            let step = https_step;
            https_step += 1;
            // Jamais de jeton en clair : une URL `http://` (sous-module, lien reçu…) n'en reçoit pas.
            if step == 0 && is_https(url) {
                if let Some((user, token)) = creds.https(url) {
                    return Cred::userpass_plaintext(&user, &token);
                }
                https_step += 1;
            }
            if https_step <= 2 {
                // Assistants d'identification de Git (Git Credential Manager…), s'il y en a.
                if let Ok(config) = git2::Config::open_default() {
                    if let Ok(cred) = Cred::credential_helper(&config, url, username) {
                        https_step = 3;
                        return Ok(cred);
                    }
                }
            }
            return Err(throttle.fail(err!(AuthFailed, host)));
        }
        if allowed.contains(CredentialType::DEFAULT) {
            return Cred::default();
        }
        Err(throttle.fail(err!(AuthFailed, host)))
    });
    cb.transfer_progress(move |p| {
        if p.received_objects() < p.total_objects() {
            throttle.emit(
                ProgressPhase::Receiving,
                p.received_objects(),
                p.total_objects(),
                p.received_bytes(),
            );
        } else {
            throttle.emit(
                ProgressPhase::Resolving,
                p.indexed_deltas(),
                p.total_deltas(),
                p.received_bytes(),
            );
        }
        true
    });
    cb.pack_progress(move |_, current, total| {
        throttle.emit(ProgressPhase::Counting, current, total, 0);
    });
    // Avant le premier objet reçu, le serveur énumère et compresse les objets (plusieurs
    // secondes, voire dizaines, sur un long historique) : il le dit sur la voie annexe
    // (« Enumerating objects: 12345 », « Counting objects: 12% (…) », « Compressing
    // objects: … ») ; sans cela l'interface ne montre rien pendant cette attente.
    cb.sideband_progress(move |data| {
        if let Some((current, total)) = sideband_counts(data) {
            throttle.emit(ProgressPhase::Counting, current, total, 0);
        }
        true
    });
    cb.push_transfer_progress(move |current, total, bytes| {
        throttle.emit(ProgressPhase::Pushing, current, total, bytes);
    });
    cb
}

/// Avancement lu dans un message de la voie annexe du serveur : « (fait/total) » du dernier
/// message, sinon le nombre d'une énumération (« Enumerating objects: 12345 », total inconnu).
pub(crate) fn sideband_counts(data: &[u8]) -> Option<(usize, usize)> {
    let text = String::from_utf8_lossy(data);
    let message = text
        .split(['\r', '\n'])
        .map(str::trim)
        .rfind(|m| !m.is_empty())?;
    let number = |s: &str| s.trim().parse::<usize>().ok();
    if let Some((_, tail)) = message.rsplit_once('(') {
        let inner = tail.split(')').next()?;
        if let Some((done, total)) = inner.split_once('/') {
            return Some((number(done)?, number(total)?));
        }
    }
    let (_, tail) = message.split_once(':')?;
    let count = tail
        .trim()
        .split(|c: char| !c.is_ascii_digit())
        .next()
        .and_then(number)?;
    Some((count, 0))
}

/// En-tête d'identification envoyé d'emblée pour une URL HTTPS dont un compte connaît le
/// jeton : la requête n'attend pas le défi « 401 » du serveur pour s'identifier. Sous
/// Windows, le transport WinHTTP de libgit2 échoue parfois à lire les schémas proposés dans
/// ce défi, par le serveur ou un proxy d'entreprise (« failed to parse supported auth
/// schemes : The operation identifier is not valid ») ; l'identification directe l'évite, et
/// économise un aller-retour. Jamais pour une autre URL que celle du compte (le fournisseur
/// ne répond que pour l'hôte du compte), jamais en clair (HTTP).
/// URL chiffrée (HTTPS) : seule à pouvoir recevoir un jeton.
pub fn is_https(url: &str) -> bool {
    url.trim()
        .get(..8)
        .is_some_and(|scheme| scheme.eq_ignore_ascii_case("https://"))
}

pub(crate) fn auth_header(creds: &dyn CredentialProvider, url: &str) -> Option<String> {
    use base64::Engine;
    if !is_https(url) {
        return None;
    }
    let (user, token) = creds.https(url)?;
    let pair = base64::engine::general_purpose::STANDARD.encode(format!("{user}:{token}"));
    Some(format!("Authorization: Basic {pair}"))
}

pub(crate) fn fetch_options<'a>(
    creds: &'a dyn CredentialProvider,
    throttle: &'a Throttle<'a>,
    url: Option<&str>,
) -> git2::FetchOptions<'a> {
    let mut fo = git2::FetchOptions::new();
    if let Some(url) = url {
        throttle.know_host(url);
    }
    fo.remote_callbacks(callbacks(creds, throttle));
    if let Some(header) = url.and_then(|u| auth_header(creds, u)) {
        // Seul un octet nul dans l'en-tête le refuserait.
        let _ = fo.custom_headers(&[&header]);
        // libgit2 renvoie les en-têtes ajoutés après une redirection, même vers un autre
        // site : le jeton partirait chez l'hôte de destination. Les redirections sur le même
        // hôte (dépôt renommé chez GitHub) restent suivies.
        fo.follow_redirects(git2::RemoteRedirect::None);
    }
    let mut proxy = ProxyOptions::new();
    proxy.auto();
    fo.proxy_options(proxy);
    fo.download_tags(git2::AutotagOption::Auto);
    fo
}

/* ── Remotes ──────────────────────────────────────────────────────────────── */

pub fn add_remote(path: &str, name: &str, url: &str) -> Result<()> {
    let repo = open(path)?;
    let name = name.trim();
    if !git2::Remote::is_valid_name(name) {
        bail!(InvalidRefName, name);
    }
    repo.remote(name, url.trim())?;
    Ok(())
}

pub fn remove_remote(path: &str, name: &str) -> Result<()> {
    let repo = open(path)?;
    repo.remote_delete(name)?;
    // Le remote principal supprimé : la règle par défaut reprend (`origin`, sinon le premier).
    if crate::repo::primary_remote(&repo).as_deref() == Some(name) {
        clear_primary(&repo)?;
    }
    Ok(())
}

/// Choisit le remote principal (`None` : règle par défaut, `origin` puis le premier hébergé).
pub fn set_primary_remote(path: &str, name: Option<&str>) -> Result<()> {
    let repo = open(path)?;
    match name.map(str::trim).filter(|n| !n.is_empty()) {
        Some(name) => {
            repo.find_remote(name)
                .map_err(|_| err!(RemoteNotFound, name))?;
            repo.config()?
                .open_level(git2::ConfigLevel::Local)?
                .set_str(crate::repo::PRIMARY_REMOTE, name)?;
        }
        None => clear_primary(&repo)?,
    }
    Ok(())
}

/// Retire le remote principal choisi (clé absente : rien à faire).
fn clear_primary(repo: &git2::Repository) -> Result<()> {
    match repo
        .config()?
        .open_level(git2::ConfigLevel::Local)?
        .remove(crate::repo::PRIMARY_REMOTE)
    {
        Err(e) if e.code() != git2::ErrorCode::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Modifie un remote : nom, URL et URL d'envoi (`None` ou vide : la même que l'URL).
pub fn update_remote(
    path: &str,
    name: &str,
    new_name: &str,
    url: &str,
    push_url: Option<&str>,
) -> Result<()> {
    let repo = open(path)?;
    repo.find_remote(name)
        .map_err(|_| err!(RemoteNotFound, name))?;
    let new_name = new_name.trim();
    if new_name != name {
        if !git2::Remote::is_valid_name(new_name) {
            bail!(InvalidRefName, new_name);
        }
        if repo.find_remote(new_name).is_ok() {
            bail!(RemoteExists, new_name);
        }
        // Renomme aussi les branches de suivi et la configuration des branches locales.
        // libgit2 recopie la section du remote sans échapper les « \\ » : une URL qui est
        // un chemin Windows rendrait la configuration illisible. Les URL sont retirées le
        // temps du renommage, puis réécrites (bien échappées) juste après.
        let remote = repo.find_remote(name)?;
        let (old_url, old_push) = (
            remote.url().ok().map(str::to_string),
            remote.pushurl().ok().flatten().map(str::to_string),
        );
        drop(remote);
        let mut config = repo.config()?;
        repo.remote_set_url(name, "gitsune-renommage")?;
        if old_push.is_some() {
            config.remove_multivar(&format!("remote.{name}.pushurl"), ".*")?;
        }
        if let Err(e) = repo.remote_rename(name, new_name) {
            // Échec : le remote garde son nom et ses URL.
            if let Some(url) = &old_url {
                let _ = repo.remote_set_url(name, url);
            }
            if let Some(push) = &old_push {
                let _ = repo.remote_set_pushurl(name, Some(push));
            }
            return Err(e.into());
        }
        // Le remote principal garde ce rôle sous son nouveau nom.
        if crate::repo::primary_remote(&repo).as_deref() == Some(name) {
            set_primary_remote(path, Some(new_name))?;
        }
    }
    repo.remote_set_url(new_name, url.trim())?;
    let push = push_url.map(str::trim).filter(|u| !u.is_empty());
    let current = repo
        .find_remote(new_name)?
        .pushurl()
        .ok()
        .flatten()
        .map(str::to_string);
    if current.as_deref() != push {
        match push {
            Some(push) => repo.remote_set_pushurl(new_name, Some(push))?,
            // Supprime `remote.<nom>.pushurl` (git2 n'accepte pas `None` sans entrée).
            None => {
                let mut config = repo.config()?;
                config.remove_multivar(&format!("remote.{new_name}.pushurl"), ".*")?;
            }
        }
    }
    Ok(())
}

/// URL de chaque remote (`url` et `pushurl`), pour retrouver le compte choisi pour lui.
pub fn remote_urls(path: &str) -> Result<Vec<(String, Vec<String>)>> {
    let repo = open(path)?;
    let names = repo::strings(&repo.remotes()?);
    Ok(names
        .into_iter()
        .filter_map(|name| {
            let remote = repo.find_remote(&name).ok()?;
            let urls = [remote.url().ok(), remote.pushurl().ok().flatten()]
                .into_iter()
                .flatten()
                .map(str::to_string)
                .collect();
            Some((name, urls))
        })
        .collect())
}

/// Vérifie l'accès à `url` avec les identifiants de l'opération (comme `git ls-remote`) :
/// connexion et identification, liste des références, aucun objet téléchargé ni référence
/// écrite. Passe par une récupération à vide d'un remote anonyme : elle seule envoie
/// l'en-tête d'identification d'emblée (voir [`auth_header`]).
pub fn verify_remote(
    path: &str,
    url: &str,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<RemoteCheck> {
    let repo = open(path)?;
    let url = url.trim();
    let mut remote = repo.remote_anonymous(url)?;
    let throttle = Throttle::new(progress);
    let mut fo = fetch_options(creds, &throttle, Some(url));
    fo.update_fetchhead(false);
    fo.download_tags(git2::AutotagOption::None);
    // Une référence qui ne peut pas exister : rien à négocier, donc rien à télécharger.
    remote
        .download(&["refs/gitsune/verification-sans-objet"], Some(&mut fo))
        .map_err(|e| throttle.error(e))?;
    let heads = remote.list().map_err(|e| throttle.error(e))?;
    let count = |prefix: &str| {
        heads
            .iter()
            .filter(|h| h.name().starts_with(prefix) && !h.name().ends_with("^{}"))
            .count()
    };
    let check = RemoteCheck {
        branches: count("refs/heads/"),
        tags: count("refs/tags/"),
        default_branch: remote.default_branch().ok().and_then(|b| {
            b.as_str()
                .ok()
                .map(|s| s.trim_start_matches("refs/heads/").to_string())
        }),
    };
    let _ = remote.disconnect();
    Ok(check)
}

/* ── Récupération et tirage ───────────────────────────────────────────────── */

fn fetch_remote(
    repo: &Repository,
    name: &str,
    prune: bool,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    let mut remote = repo
        .find_remote(name)
        .map_err(|_| err!(RemoteNotFound, name))?;
    // Une coupure en plein transfert (« early EOF », connexion réinitialisée, délai
    // dépassé) est souvent passagère : une seconde tentative, après une courte pause.
    let mut attempt = 1;
    loop {
        let throttle = Throttle::new(progress);
        let url = remote.url().ok().map(str::to_string);
        let mut fo = fetch_options(creds, &throttle, url.as_deref());
        if prune {
            fo.prune(FetchPrune::On);
        }
        let error = match remote.fetch(&[] as &[&str], Some(&mut fo), Some("fetch")) {
            Ok(()) => {
                if attempt > 1 {
                    log::info!("fetch « {name} » : réussi à la tentative {attempt}");
                }
                return Ok(());
            }
            Err(e) => throttle.error(e),
        };
        let transient = matches!(
            error.code,
            ErrorCode::TransportInterrupted | ErrorCode::Timeout
        );
        log::warn!(
            "fetch « {name} » : tentative {attempt} en échec ({}){}",
            error,
            error
                .detail
                .as_deref()
                .map(|d| format!(" : {d}"))
                .unwrap_or_default()
        );
        if !transient || attempt >= FETCH_ATTEMPTS {
            return Err(error);
        }
        attempt += 1;
        std::thread::sleep(RETRY_DELAY);
    }
}

/// Tentatives d'une récupération coupée en plein transfert, et pause entre les deux.
const FETCH_ATTEMPTS: u32 = 2;
const RETRY_DELAY: Duration = Duration::from_millis(1500);

pub fn fetch(
    path: &str,
    options: &FetchOptions,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    fetch_with(path, options, creds, progress, None)
}

/// Comme [`fetch`], par le Git externe s'il est donné (`external`).
pub fn fetch_with(
    path: &str,
    options: &FetchOptions,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
    external: Option<&ExternalGit>,
) -> Result<()> {
    let repo = open(path)?;
    let names: Vec<String> = match &options.remote {
        Some(name) => vec![name.clone()],
        None => repo::strings(&repo.remotes()?),
    };
    let result = fetch_each(&repo, &names, options.prune, creds, progress, external);
    done(progress);
    result
}

/// Un remote, par le moteur embarqué ou le Git externe.
fn fetch_one(
    repo: &Repository,
    name: &str,
    prune: bool,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
    external: Option<&ExternalGit>,
) -> Result<()> {
    match external {
        Some(git) => {
            let path = repo::workdir(repo)?.to_string_lossy().into_owned();
            git.fetch_remote(&path, name, prune, creds, progress)
        }
        None => fetch_remote(repo, name, prune, creds, progress),
    }
}

/// Récupère chacun des remotes `names`, même quand l'un d'eux échoue (hôte SSH injoignable,
/// clé refusée…) : les autres sont tout de même à jour. Renvoie la première erreur, avec le
/// nom de son remote quand il y en a plusieurs.
fn fetch_each(
    repo: &Repository,
    names: &[String],
    prune: bool,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
    external: Option<&ExternalGit>,
) -> Result<()> {
    let mut first: Option<Error> = None;
    for name in names {
        if let Err(mut error) = fetch_one(repo, name, prune, creds, progress, external) {
            if names.len() > 1 {
                error.detail = Some(match error.detail.take() {
                    Some(detail) => format!("« {name} » : {detail}"),
                    None => format!("« {name} »"),
                });
            }
            first.get_or_insert(error);
        }
    }
    first.map_or(Ok(()), Err)
}

pub(crate) fn done(progress: ProgressFn<'_>) {
    progress(Progress {
        phase: ProgressPhase::Done,
        current: 1,
        total: 1,
        bytes: 0,
    });
}

/// Branche courante et sa branche suivie (`refs/remotes/origin/x`) avec le remote.
fn current_upstream(repo: &Repository) -> Result<(String, String, String)> {
    let head = repo.head()?;
    if !head.is_branch() {
        bail!(DetachedHead);
    }
    let refname = head.name()?.to_string();
    let branch = refname.trim_start_matches("refs/heads/").to_string();
    let upstream = repo
        .branch_upstream_name(&refname)
        .ok()
        .and_then(|b| b.as_str().ok().map(str::to_string))
        .ok_or_else(|| err!(NoUpstream, &branch))?;
    let remote = repo
        .branch_upstream_remote(&refname)
        .ok()
        .and_then(|b| b.as_str().ok().map(str::to_string))
        .ok_or_else(|| err!(NoUpstream, &branch))?;
    Ok((branch, upstream, remote))
}

pub fn pull(
    path: &str,
    options: &PullOptions,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<MergeOutcome> {
    pull_with(path, options, creds, progress, None)
}

/// Comme [`pull`] ; la récupération passe par le Git externe s'il est donné, la fusion ou le
/// rebase restent à libgit2.
pub fn pull_with(
    path: &str,
    options: &PullOptions,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
    external: Option<&ExternalGit>,
) -> Result<MergeOutcome> {
    let repo = open(path)?;
    let (branch, upstream, upstream_remote) = current_upstream(&repo)?;
    let remote = options.remote.clone().unwrap_or(upstream_remote);
    // Le remote de la branche suivie d'abord : sans lui, pas de pull. Avec « fetch de tous
    // les remotes », un autre remote en échec (SSH injoignable…) n'empêche pas le pull.
    fetch_one(
        &repo,
        &remote,
        options.fetch_all && options.prune,
        creds,
        progress,
        external,
    )?;
    if options.fetch_all {
        let others: Vec<String> = repo::strings(&repo.remotes()?)
            .into_iter()
            .filter(|name| *name != remote)
            .collect();
        if let Err(error) = fetch_each(&repo, &others, options.prune, creds, progress, external) {
            log::warn!("pull : autre remote non récupéré ({error})");
        }
    }
    done(progress);
    let Ok(upstream_id) = repo.refname_to_id(&upstream) else {
        bail!(UpstreamGone, upstream.trim_start_matches("refs/remotes/"));
    };
    // `pull.ff=only` : avance rapide, ou rien ; jamais de fusion ni de rebase.
    if options.ff_only {
        if let Some(head) = repo::head_commit(&repo)?.map(|c| c.id()) {
            if head == upstream_id || repo.graph_descendant_of(head, upstream_id)? {
                return Ok(MergeOutcome::UpToDate);
            }
            if !repo.graph_descendant_of(upstream_id, head)? {
                bail!(NotFastForward, upstream.trim_start_matches("refs/remotes/"));
            }
        }
    }
    if options.rebase && !options.ff_only {
        return Ok(match rebase_in(&repo, &upstream)? {
            RebaseOutcome::UpToDate => MergeOutcome::UpToDate,
            RebaseOutcome::Done => MergeOutcome::Merged,
            RebaseOutcome::Conflicts => MergeOutcome::Conflicts,
        });
    }
    let short = upstream.trim_start_matches("refs/remotes/").to_string();
    let message = format!("Merge remote-tracking branch '{short}' into {branch}");
    merge_in(
        &repo,
        &upstream,
        &MergeOptions {
            no_fast_forward: false,
            message: Some(message),
            no_verify: options.no_verify,
        },
    )
}

/* ── Poussée ──────────────────────────────────────────────────────────────── */

/// Remote par défaut : celui de la branche suivie, sinon `origin`, sinon le seul remote.
fn default_remote(repo: &Repository, refname: &str) -> Result<String> {
    if let Some(name) = repo
        .branch_upstream_remote(refname)
        .ok()
        .and_then(|b| b.as_str().ok().map(str::to_string))
    {
        return Ok(name);
    }
    let names = repo::strings(&repo.remotes()?);
    if names.iter().any(|n| n == "origin") {
        return Ok("origin".into());
    }
    match names.as_slice() {
        [only] => Ok(only.clone()),
        [] => bail!(NoRemote),
        _ => bail!(AmbiguousRemote),
    }
}

fn push_refspecs(
    repo: &Repository,
    remote_name: &str,
    refspecs: &[String],
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    let throttle = Throttle::new(progress);
    let mut remote = repo.find_remote(remote_name)?;
    let rejected = RefCell::new(Vec::<String>::new());
    let mut cb = callbacks(creds, &throttle);
    cb.push_update_reference(|refname, status| {
        if let Some(status) = status {
            rejected.borrow_mut().push(format!("{refname} : {status}"));
        }
        Ok(())
    });
    let mut po = git2::PushOptions::new();
    po.remote_callbacks(cb);
    let push_url = remote
        .pushurl()
        .ok()
        .flatten()
        .or_else(|| remote.url().ok())
        .map(str::to_string);
    if let Some(url) = &push_url {
        throttle.know_host(url);
    }
    if let Some(header) = push_url.and_then(|u| auth_header(creds, &u)) {
        po.custom_headers(&[&header])?;
        // Comme pour la récupération : pas de redirection vers un autre site avec le jeton.
        po.follow_redirects(git2::RemoteRedirect::None);
    }
    let mut proxy = ProxyOptions::new();
    proxy.auto();
    po.proxy_options(proxy);
    let result = remote.push(refspecs, Some(&mut po));
    drop(po);
    result.map_err(|e| throttle.error(e))?;
    let rejected = rejected.into_inner();
    if !rejected.is_empty() {
        return Err(err!(Rejected).detail(rejected.join(" ; ")));
    }
    Ok(())
}

/// Identifiant de `refname` sur le serveur (`None` : absente).
/// Commit visé par `refname` sur le serveur (`None` : absente), lu dans la liste des
/// références que le remote annonce. Comme [`verify_remote`], par une récupération à vide :
/// une simple connexion (`connect_auth`) ne sait pas envoyer l'en-tête d'identification
/// d'emblée, et le transport WinHTTP de libgit2 échoue alors parfois à lire le défi du
/// serveur (« failed to parse supported auth schemes ») : suppression d'un tag distant et
/// vérification du « lease » d'un push refusées sous Windows alors que fetch et push
/// passaient. Adresse de push du remote si elle est distincte.
fn remote_ref_id(
    repo: &Repository,
    remote_name: &str,
    refname: &str,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<Option<git2::Oid>> {
    let throttle = Throttle::new(progress);
    let named = repo.find_remote(remote_name)?;
    let push_url = named.pushurl().ok().flatten().map(str::to_string);
    let mut remote = match &push_url {
        Some(url) => repo.remote_anonymous(url)?,
        None => named,
    };
    let url = push_url.or_else(|| remote.url().ok().map(str::to_string));
    let mut fo = fetch_options(creds, &throttle, url.as_deref());
    fo.update_fetchhead(false);
    fo.download_tags(git2::AutotagOption::None);
    // Une référence qui ne peut pas exister : rien à négocier, donc rien à télécharger.
    remote
        .download(&["refs/gitsune/verification-sans-objet"], Some(&mut fo))
        .map_err(|e| throttle.error(e))?;
    let id = remote
        .list()
        .map_err(|e| throttle.error(e))?
        .iter()
        .find(|h| h.name() == refname)
        .map(|h| h.oid());
    let _ = remote.disconnect();
    Ok(id)
}

/// Ce qu'un push enverra : branche locale, remote, branche distante et refspecs.
pub(crate) struct PushPlan {
    pub branch: String,
    pub refname: String,
    pub local: git2::Oid,
    pub remote_name: String,
    /// Référence visée sur le serveur (`refs/heads/x`).
    pub target: String,
    /// Branche de suivi locale (`refs/remotes/origin/x`).
    pub tracking: String,
    pub has_upstream: bool,
    /// Tags poussés avec la branche (option `tags`).
    pub tags: Vec<String>,
}

pub(crate) fn push_plan(repo: &Repository, options: &PushOptions) -> Result<PushPlan> {
    let branch = match &options.branch {
        Some(b) => b.clone(),
        None => repo::head_info(repo)?
            .branch
            .filter(|_| !repo.head_detached().unwrap_or(false))
            .ok_or_else(|| err!(DetachedHead))?,
    };
    let refname = format!("refs/heads/{branch}");
    let local = repo
        .refname_to_id(&refname)
        .map_err(|_| err!(BranchNotFound, &branch))?;
    let remote_name = match &options.remote {
        Some(r) => r.clone(),
        None => default_remote(repo, &refname)?,
    };
    let has_upstream = repo.branch_upstream_name(&refname).is_ok();
    // Nom de la branche sur le serveur : celui de la branche suivie s'il est sur ce remote.
    let target = repo
        .branch_upstream_remote(&refname)
        .ok()
        .and_then(|r| r.as_str().ok().map(str::to_string))
        .filter(|r| *r == remote_name)
        .and_then(|_| repo.branch_upstream_merge(&refname).ok())
        .and_then(|b| b.as_str().ok().map(str::to_string))
        .unwrap_or_else(|| refname.clone());
    let short_target = target.trim_start_matches("refs/heads/").to_string();
    let tracking = format!("refs/remotes/{remote_name}/{short_target}");
    let tags = if options.tags {
        repo::strings(&repo.tag_names(None)?)
    } else {
        Vec::new()
    };
    Ok(PushPlan {
        branch,
        refname,
        local,
        remote_name,
        target,
        tracking,
        has_upstream,
        tags,
    })
}

pub fn push(
    path: &str,
    options: &PushOptions,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    let repo = open(path)?;
    let PushPlan {
        branch,
        refname,
        local,
        remote_name,
        target,
        tracking,
        has_upstream,
        tags,
    } = push_plan(&repo, options)?;
    let short_target = target.trim_start_matches("refs/heads/").to_string();

    if options.force {
        // Équivalent de --force-with-lease : le serveur doit être là où on l'a vu.
        let expected = repo.refname_to_id(&tracking).ok();
        let actual = remote_ref_id(&repo, &remote_name, &target, creds, progress)?;
        if actual.is_some() && actual != expected {
            bail!(StaleLease);
        }
    }

    let mut refspecs = vec![format!(
        "{}{refname}:{target}",
        if options.force { "+" } else { "" }
    )];
    for tag in &tags {
        refspecs.push(format!("refs/tags/{tag}:refs/tags/{tag}"));
    }
    push_refspecs(&repo, &remote_name, &refspecs, creds, progress)?;

    repo.reference(&tracking, local, true, "push")?;
    if !has_upstream {
        let mut b = repo.find_branch(&branch, git2::BranchType::Local)?;
        b.set_upstream(Some(&format!("{remote_name}/{short_target}")))?;
    }
    done(progress);
    Ok(())
}

pub fn delete_remote_branch(
    path: &str,
    remote: &str,
    branch: &str,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    let repo = open(path)?;
    let branch = branch.strip_prefix(&format!("{remote}/")).unwrap_or(branch);
    push_refspecs(
        &repo,
        remote,
        &[format!(":refs/heads/{branch}")],
        creds,
        progress,
    )?;
    if let Ok(mut r) = repo.find_reference(&format!("refs/remotes/{remote}/{branch}")) {
        r.delete()?;
    }
    Ok(())
}

/// Supprime le tag `tag` sur `remote` ; `false` s'il n'y était pas (jamais poussé) : rien
/// n'est alors envoyé, le serveur refuserait la suppression d'une référence absente.
pub fn delete_remote_tag(
    path: &str,
    remote: &str,
    tag: &str,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<bool> {
    let repo = open(path)?;
    let refname = format!("refs/tags/{tag}");
    if remote_ref_id(&repo, remote, &refname, creds, progress)?.is_none() {
        return Ok(false);
    }
    push_refspecs(&repo, remote, &[format!(":{refname}")], creds, progress)?;
    Ok(true)
}

/* ── Clonage ──────────────────────────────────────────────────────────────── */

/// Nom de dossier déduit de l'URL (`https://…/depot.git` → `depot`).
pub fn name_from_url(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches(['/', '\\']);
    let last = trimmed.rsplit(['/', '\\', ':']).next().unwrap_or(trimmed);
    let name = last.strip_suffix(".git").unwrap_or(last);
    // `.` et `..` ne nomment pas un dossier à créer (`https://hôte/..`).
    if name.is_empty() || name == "." || name == ".." {
        "depot".into()
    } else {
        name.to_string()
    }
}

/// Clone dans `parent/<nom>` ; renvoie le chemin du dépôt.
pub fn clone(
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
    let throttle = Throttle::new(progress);
    let fo = fetch_options(creds, &throttle, Some(options.url.trim()));
    let mut co = CheckoutBuilder::new();
    co.progress(|_, current, total| {
        throttle.emit(ProgressPhase::Checkout, current, total, 0);
    });
    let mut builder = RepoBuilder::new();
    builder.fetch_options(fo).with_checkout(co);
    if let Some(branch) = options
        .branch
        .as_deref()
        .map(str::trim)
        .filter(|b| !b.is_empty())
    {
        builder.branch(branch)?;
    }
    let result = builder.clone(options.url.trim(), &dest);
    match result {
        Ok(_) => {
            let dest = dest.to_string_lossy().into_owned();
            // Sous-modules : au mieux. Le dépôt est cloné même si l'un d'eux échoue (droits,
            // réseau) ; il reste « non initialisé » et se met à jour depuis l'interface.
            if options.submodules {
                let _ = crate::submodule::update(&dest, None, true, true, creds, progress);
            }
            done(progress);
            Ok(dest)
        }
        Err(e) => {
            if created {
                let _ = std::fs::remove_dir_all(&dest);
            }
            Err(throttle.error(e))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Clé factice : fichier privé et son `.pub` (le contenu n'est pas lu ici).
    fn key(dir: &Path, name: &str) {
        std::fs::write(dir.join(name), "privée").unwrap();
        std::fs::write(dir.join(format!("{name}.pub")), "publique").unwrap();
    }

    /// Remote principal : choisi, suivi au renommage, oublié à la suppression ; il passe
    /// avant `origin` pour l'hébergeur.
    #[test]
    fn remote_principal() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_str().unwrap();
        git2::Repository::init(path).unwrap();
        add_remote(
            path,
            "origin",
            "https://dev.azure.com/org/projet/_git/depot",
        )
        .unwrap();
        add_remote(path, "github", "https://github.com/moi/depot.git").unwrap();
        let main = |path: &str| {
            let remotes = crate::repo::remotes(&open(path).unwrap()).unwrap();
            crate::repo::main_hosted(&remotes).map(|r| r.name.clone())
        };
        assert_eq!(main(path).as_deref(), Some("origin"));

        set_primary_remote(path, Some("github")).unwrap();
        assert_eq!(main(path).as_deref(), Some("github"));
        assert!(set_primary_remote(path, Some("absent")).is_err());

        update_remote(
            path,
            "github",
            "gh",
            "https://github.com/moi/depot.git",
            None,
        )
        .unwrap();
        assert_eq!(main(path).as_deref(), Some("gh"));
        let remotes = crate::repo::remotes(&open(path).unwrap()).unwrap();
        assert!(remotes.iter().any(|r| r.name == "gh" && r.primary));

        remove_remote(path, "gh").unwrap();
        assert_eq!(crate::repo::primary_remote(&open(path).unwrap()), None);
        assert_eq!(main(path).as_deref(), Some("origin"));
        // Retirer un choix absent n'est pas une erreur.
        set_primary_remote(path, None).unwrap();
    }

    #[test]
    fn cles_de_ssh_dir() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        key(d, "id_travail");
        std::thread::sleep(std::time::Duration::from_millis(20));
        key(d, "id_ed25519_gitsune");
        key(d, "id_rsa");
        // Sans `.pub` (ou fichiers étrangers) : ignorés.
        std::fs::write(d.join("id_orpheline"), "privée").unwrap();
        std::fs::write(d.join("known_hosts"), "").unwrap();
        std::fs::write(d.join("config"), "").unwrap();
        let names: Vec<String> = ssh_dir_keys(d)
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        // Noms usuels d'abord, puis la plus récente.
        assert_eq!(names, ["id_rsa", "id_ed25519_gitsune", "id_travail"]);
        assert!(ssh_dir_keys(&d.join("absent")).is_empty());
    }

    /// libssh2 sait utiliser les clés ed25519 (celles que crée Gitsune) : sous Windows, il
    /// faut OpenSSL, WinCNG ne les connaît pas (Cargo.toml).
    #[test]
    fn libssh2_ed25519() {
        use std::ffi::{c_char, CStr};
        libssh2_sys::init();
        let names: Vec<String> = unsafe {
            let session =
                libssh2_sys::libssh2_session_init_ex(None, None, None, std::ptr::null_mut());
            assert!(!session.is_null());
            let mut algs: *mut *const c_char = std::ptr::null_mut();
            let count = libssh2_sys::libssh2_session_supported_algs(
                session,
                libssh2_sys::LIBSSH2_METHOD_HOSTKEY,
                &mut algs,
            );
            assert!(count > 0, "libssh2_session_supported_algs : {count}");
            let names = (0..count as usize)
                .map(|i| CStr::from_ptr(*algs.add(i)).to_string_lossy().into_owned())
                .collect();
            libssh2_sys::libssh2_free(session, algs.cast());
            libssh2_sys::libssh2_session_free(session);
            names
        };
        assert!(names.iter().any(|n| n == "ssh-ed25519"), "{names:?}");
    }

    #[test]
    fn avancement_de_la_voie_annexe() {
        assert_eq!(
            sideband_counts(b"Counting objects:  12% (1234/9999)\r"),
            Some((1234, 9999))
        );
        assert_eq!(
            sideband_counts(
                b"Compressing objects:   3% (10/300)\rCompressing objects:   4% (12/300)\r"
            ),
            Some((12, 300))
        );
        assert_eq!(
            sideband_counts(b"Enumerating objects: 423134, done.\n"),
            Some((423134, 0))
        );
        assert_eq!(sideband_counts(b"Total 423134 (delta 1), reused 0\n"), None);
        assert_eq!(sideband_counts(b"\r\n"), None);
    }

    #[test]
    fn detail_des_cles_essayees() {
        let keys = vec![
            (PathBuf::from("/h/.ssh/id_ed25519_gitsune"), None),
            (PathBuf::from("/h/.ssh/id_rsa"), Some("phrase".into())),
        ];
        assert_eq!(
            tried_keys(&keys, true),
            "ssh-agent, id_ed25519_gitsune, id_rsa"
        );
        assert_eq!(tried_keys(&[], false), "");
    }
}
