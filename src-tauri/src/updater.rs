//! Mises à jour de Gitsune depuis les releases GitHub du dépôt (public : API lue sans jeton).
//! Gitsune y cherche une version plus récente qui fournit un installateur pour son système
//! (macOS et Linux sont compilés à la demande, après Windows : une release sans leur
//! installateur n'est pas proposée sur ces systèmes), télécharge l'installateur, en vérifie la
//! taille et l'empreinte SHA-256 (`digest` de l'asset) et, si une clé publique est compilée
//! (`GITSUNE_UPDATE_PUBKEY`), la signature minisign (`<installateur>.sig`, faite en CI par
//! `tauri signer sign` ; une release dont la signature n'est pas encore jointe n'est pas
//! proposée). Les notes viennent du `CHANGELOG.md` du tag, ou de sa traduction
//! (`src/help/changelog/<langue>.md`). L'installation ne lance que le fichier ainsi vérifié,
//! gardé ici : l'interface ne donne jamais de chemin.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use base64::Engine;
use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::providers::net_error;

/// Dépôt GitHub des releases de Gitsune.
const REPO: &str = "MrBiggleux/gitsune";
/// API GitHub (lecture publique : 60 requêtes par heure et par adresse, une par recherche).
const API: &str = "https://api.github.com";
/// Fichiers bruts du dépôt, pour les notes de version d'un tag.
const RAW: &str = "https://raw.githubusercontent.com";
/// Releases lues par recherche (les plus récentes d'abord).
const RELEASES_PER_PAGE: u32 = 30;
/// Taille maximale d'un installateur (protection contre une release aberrante).
const MAX_SIZE: u64 = 1024 * 1024 * 1024;

/// Clé publique minisign des mises à jour (sortie de `tauri signer generate`), compilée en
/// CI ; sans elle, seule l'empreinte SHA-256 de la release est vérifiée.
const PUBLIC_KEY: Option<&str> = option_env!("GITSUNE_UPDATE_PUBKEY");

/// Version plus récente disponible, telle que l'interface l'affiche.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub version: String,
    pub date: Option<String>,
    /// Notes des versions apportées (Markdown).
    pub notes: String,
    pub prerelease: bool,
    /// Installateur pour ce système.
    pub file: Option<UpdateFile>,
    /// L'installateur sera vérifié par signature (clé compilée et `.sig` publié).
    pub signed: bool,
    /// Installation sur place (Windows, AppImage) ; sinon le fichier est ouvert.
    pub installs: bool,
    /// Page de la release sur GitHub.
    pub page_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFile {
    pub name: String,
    pub size: u64,
}

/// Issue de l'installation.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum InstallOutcome {
    /// L'installateur est lancé et Gitsune se ferme (puis redémarre).
    Restarting,
    /// Le fichier est ouvert par le système (image disque, paquet) : à installer à la main.
    Opened,
}

/* ── Releases GitHub ─────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Debug, Clone, Deserialize)]
struct Asset {
    name: String,
    #[serde(default)]
    size: u64,
    /// Empreinte calculée par GitHub (`sha256:<hex>`).
    #[serde(default)]
    digest: Option<String>,
    browser_download_url: String,
}

/// Fichier d'une release, reconnu d'après son nom (convention des installateurs de Tauri).
#[derive(Debug, Clone, PartialEq, Eq)]
struct ReleaseFile {
    name: String,
    url: String,
    os: &'static str,
    /// `x64` ou `arm64` ; `None` : non précisée (valable pour toutes).
    arch: Option<&'static str>,
    format: &'static str,
    /// Signature minisign (`<installateur>.sig`) plutôt qu'installateur.
    signature: bool,
    size: u64,
    sha256: Option<String>,
}

/// Installateur ou signature reconnu dans un asset ; le reste (archive de mise à jour
/// macOS `.app.tar.gz`, manifestes…) est ignoré.
fn release_file(asset: &Asset) -> Option<ReleaseFile> {
    let lower = asset.name.to_ascii_lowercase();
    let (signature, base) = match lower.strip_suffix(".sig") {
        Some(base) => (true, base),
        None => (false, lower.as_str()),
    };
    let (os, format) = [
        (".exe", "windows", "exe"),
        (".msi", "windows", "msi"),
        (".dmg", "macos", "dmg"),
        (".appimage", "linux", "appimage"),
        (".deb", "linux", "deb"),
        (".rpm", "linux", "rpm"),
    ]
    .into_iter()
    .find(|(ext, _, _)| base.ends_with(ext))
    .map(|(_, os, format)| (os, format))?;
    let arch = if base.contains("aarch64") || base.contains("arm64") {
        Some("arm64")
    } else if base.contains("x64") || base.contains("x86_64") || base.contains("amd64") {
        Some("x64")
    } else {
        None
    };
    Some(ReleaseFile {
        name: asset.name.clone(),
        url: asset.browser_download_url.clone(),
        os,
        arch,
        format,
        signature,
        size: asset.size,
        sha256: asset
            .digest
            .as_deref()
            .and_then(|d| d.strip_prefix("sha256:"))
            .map(str::to_string),
    })
}

/// Version retenue par la dernière recherche, avec les adresses de ses fichiers.
#[derive(Debug, Clone)]
struct Candidate {
    version: String,
    file: ReleaseFile,
    signature: Option<ReleaseFile>,
}

fn candidate() -> &'static Mutex<Option<Candidate>> {
    static LAST: OnceLock<Mutex<Option<Candidate>>> = OnceLock::new();
    LAST.get_or_init(Default::default)
}

/// Installateur téléchargé et vérifié, prêt à être lancé.
fn ready() -> &'static Mutex<Option<(String, PathBuf)>> {
    static READY: OnceLock<Mutex<Option<(String, PathBuf)>>> = OnceLock::new();
    READY.get_or_init(Default::default)
}

fn current_version() -> semver::Version {
    semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap_or(semver::Version::new(0, 0, 0))
}

/// Système et architecture de ce Gitsune.
fn platform() -> (&'static str, &'static str) {
    let os = match std::env::consts::OS {
        "windows" => "windows",
        "macos" => "macos",
        _ => "linux",
    };
    let arch = match std::env::consts::ARCH {
        "aarch64" => "arm64",
        _ => "x64",
    };
    (os, arch)
}

/// Lancé depuis une AppImage (Linux) : elle peut être remplacée sur place.
fn appimage() -> Option<PathBuf> {
    std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .filter(|p| p.is_file())
}

/// Formats acceptés pour ce système, par ordre de préférence.
fn formats(os: &str, appimage: bool) -> &'static [&'static str] {
    match os {
        "windows" => &["exe", "msi"],
        "macos" => &["dmg"],
        _ if appimage => &["appimage"],
        _ => &["deb", "rpm", "appimage"],
    }
}

/// Installateur de ce système dans une release, et sa signature si elle est publiée.
fn pick_file(
    files: &[ReleaseFile],
    os: &str,
    arch: &str,
    appimage: bool,
) -> Option<(ReleaseFile, Option<ReleaseFile>)> {
    let chosen = formats(os, appimage).iter().find_map(|wanted| {
        files.iter().find(|f| {
            !f.signature
                && f.os == os
                && f.format == *wanted
                && f.arch.is_none_or(|a| a == arch)
                && safe_url(&f.url)
        })
    })?;
    let signature = files
        .iter()
        .find(|f| f.signature && f.name == format!("{}.sig", chosen.name) && safe_url(&f.url))
        .cloned();
    Some((chosen.clone(), signature))
}

/// Adresse de téléchargement sûre : un asset d'une release de ce dépôt, en HTTPS.
fn safe_url(url: &str) -> bool {
    url.strip_prefix(&format!("https://github.com/{REPO}/releases/download/"))
        .is_some_and(|rest| {
            rest.split('/').count() == 2
                && rest
                    .split('/')
                    .all(|s| !s.is_empty() && s != "." && s != "..")
        })
}

/// Releases plus récentes que `current`, de la plus récente à la plus ancienne : préversions
/// si demandé, et toujours celles de la version en cours de test (`0.5.0-beta.1` reçoit
/// `0.5.0-beta.2`). Brouillons et tags qui ne sont pas des versions (`vX.Y.Z`) ignorés.
fn newer(
    releases: &[Release],
    current: &semver::Version,
    prerelease: bool,
) -> Vec<(semver::Version, Release)> {
    let mut found: Vec<(semver::Version, Release)> = releases
        .iter()
        .filter(|r| !r.draft)
        .filter_map(|r| {
            let tag = r.tag_name.strip_prefix('v')?;
            Some((semver::Version::parse(tag).ok()?, r.clone()))
        })
        .filter(|(parsed, release)| {
            let same_core = (parsed.major, parsed.minor, parsed.patch)
                == (current.major, current.minor, current.patch);
            let pre = !parsed.pre.is_empty() || release.prerelease;
            prerelease || !pre || (!current.pre.is_empty() && same_core)
        })
        .filter(|(parsed, _)| parsed > current)
        .collect();
    found.sort_by(|(a, _), (b, _)| b.cmp(a));
    found
}

/// Version d'un titre de section du changelog (`## [0.10.0](…) (date)` ou `## 0.10.0`).
fn heading_version(line: &str) -> Option<semver::Version> {
    let rest = line.strip_prefix("## ")?.trim_start_matches('[');
    let end = rest.find([']', ' ', '(']).unwrap_or(rest.len());
    semver::Version::parse(rest[..end].trim_start_matches('v')).ok()
}

/// Élément sans les références de release-please (`([#22](…))`, `([61d4a4a](…))`).
fn clean_item(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(start) = rest.find(" ([") {
        let tail = &rest[start + 2..];
        // `[texte](adresse)` suivi de `)` : une référence entière.
        let end = tail
            .find("](")
            .and_then(|i| tail[i..].find(')').map(|j| i + j + 1))
            .filter(|&k| tail[k..].starts_with(')'));
        out.push_str(&rest[..start]);
        match end {
            Some(k) => rest = &tail[k + 1..],
            None => {
                out.push_str(" ([");
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out.trim_end().to_string()
}

/// Sections du changelog par version (`Version` → texte Markdown nettoyé, sans le titre).
fn changelog_sections(markdown: &str) -> Vec<(semver::Version, String)> {
    let mut out: Vec<(semver::Version, String)> = Vec::new();
    for line in markdown.lines() {
        if line.starts_with("## ") {
            if let Some(version) = heading_version(line) {
                out.push((version, String::new()));
            }
            continue;
        }
        let Some((_, text)) = out.last_mut() else {
            continue;
        };
        let line = if line.trim_start().starts_with(['*', '-']) {
            clean_item(line)
        } else {
            line.trim_end().to_string()
        };
        // Une seule ligne vide à la suite (release-please en met deux avant les sections).
        if line.is_empty() && (text.is_empty() || text.ends_with("\n\n")) {
            continue;
        }
        text.push_str(&line);
        text.push('\n');
    }
    for (_, text) in &mut out {
        *text = text.trim().to_string();
    }
    out
}

/// Notes des versions de `from` (exclue) à `to` (comprise), la plus récente d'abord :
/// la traduction de chaque version, sinon le texte français. Titre de version seulement
/// s'il y en a plusieurs.
fn notes_between(
    french: &str,
    translated: Option<&str>,
    from: &semver::Version,
    to: &semver::Version,
) -> String {
    let translated = translated.map(changelog_sections).unwrap_or_default();
    let mut sections: Vec<(semver::Version, String)> = changelog_sections(french)
        .into_iter()
        .filter(|(v, _)| v > from && v <= to)
        .map(|(v, text)| {
            let text = translated
                .iter()
                .find(|(t, body)| *t == v && !body.is_empty())
                .map_or(text, |(_, body)| body.clone());
            (v, text)
        })
        .filter(|(_, text)| !text.is_empty())
        .collect();
    sections.sort_by(|(a, _), (b, _)| b.cmp(a));
    if sections.len() == 1 {
        return sections.remove(0).1;
    }
    sections
        .into_iter()
        .map(|(v, text)| format!("## {v}\n\n{text}"))
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// Fichier texte du dépôt au tag donné (`None` : absent ou illisible).
async fn raw_file(client: &reqwest::Client, tag: &str, path: &str) -> Option<String> {
    let response = client
        .get(format!("{RAW}/{REPO}/{tag}/{path}"))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    response.text().await.ok()
}

/// Notes de la mise à jour dans la langue de l'interface (`fr`, `en`, `sr`) ; vides si le
/// changelog ne peut pas être lu (la recherche aboutit quand même).
async fn release_notes(
    client: &reqwest::Client,
    tag: &str,
    language: &str,
    from: &semver::Version,
    to: &semver::Version,
) -> String {
    let Some(french) = raw_file(client, tag, "CHANGELOG.md").await else {
        return String::new();
    };
    let translated = match language {
        "en" | "sr" => raw_file(client, tag, &format!("src/help/changelog/{language}.md")).await,
        _ => None,
    };
    notes_between(&french, translated.as_deref(), from, to)
}

/// Cherche une version plus récente qui fournit un installateur pour ce système ; `None` :
/// Gitsune est à jour. `language` : langue des notes de version.
pub async fn check(
    client: &reqwest::Client,
    prerelease: bool,
    language: &str,
) -> Result<Option<UpdateInfo>, Error> {
    let response = client
        .get(format!(
            "{API}/repos/{REPO}/releases?per_page={RELEASES_PER_PAGE}"
        ))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(net_error)?;
    let releases: Vec<Release> = crate::providers::check_status(response)
        .await?
        .json()
        .await
        .map_err(|e| err!(UpdateFailed).detail(e))?;
    let current = current_version();
    let (os, arch) = platform();
    let appimage = appimage().is_some();
    // La plus récente qui a un installateur ici (macOS et Linux arrivent après Windows).
    let Some((parsed, release, (file, signature))) = newer(&releases, &current, prerelease)
        .into_iter()
        .find_map(|(parsed, release)| {
            let files: Vec<ReleaseFile> = release.assets.iter().filter_map(release_file).collect();
            let picked = pick_file(&files, os, arch, appimage)?;
            // Clé compilée : une release dont la signature n'est pas encore jointe attend.
            if PUBLIC_KEY.is_some() && picked.1.is_none() {
                return None;
            }
            Some((parsed, release, picked))
        })
    else {
        return Ok(None);
    };
    let notes = release_notes(client, &release.tag_name, language, &current, &parsed).await;
    let installs = os == "windows" || appimage;
    let page_url = if release
        .html_url
        .starts_with(&format!("https://github.com/{REPO}/releases/"))
    {
        release.html_url.clone()
    } else {
        format!("https://github.com/{REPO}/releases")
    };
    let info = UpdateInfo {
        current: current.to_string(),
        version: parsed.to_string(),
        date: release
            .published_at
            .as_deref()
            .and_then(|d| d.get(..10))
            .map(str::to_string),
        notes,
        prerelease: !parsed.pre.is_empty() || release.prerelease,
        file: Some(UpdateFile {
            name: file.name.clone(),
            size: file.size,
        }),
        signed: PUBLIC_KEY.is_some() && signature.is_some(),
        installs,
        page_url,
    };
    if let Ok(mut last) = candidate().lock() {
        *last = Some(Candidate {
            version: info.version.clone(),
            file,
            signature,
        });
    }
    Ok(Some(info))
}

/// Dossier des téléchargements de mise à jour.
fn download_dir(version: &str) -> PathBuf {
    std::env::temp_dir().join("gitsune-update").join(version)
}

/// Vérifie la signature minisign (`.sig` de `tauri signer sign` : fichier de signature
/// encodé en base64) avec la clé publique compilée.
fn verify_signature(data: &[u8], signature_b64: &str, public_key_b64: &str) -> Result<(), Error> {
    let decode = |text: &str| {
        base64::engine::general_purpose::STANDARD
            .decode(text.trim())
            .ok()
            .and_then(|b| String::from_utf8(b).ok())
    };
    let key = decode(public_key_b64)
        .and_then(|k| minisign_verify::PublicKey::decode(&k).ok())
        .ok_or_else(|| err!(UpdateSignature).detail("clé publique illisible"))?;
    let signature = decode(signature_b64)
        .and_then(|s| minisign_verify::Signature::decode(&s).ok())
        .ok_or_else(|| err!(UpdateSignature).detail("signature illisible"))?;
    key.verify(data, &signature, false)
        .map_err(|e| err!(UpdateSignature).detail(e))
}

/// Télécharge l'installateur de `version` (celle de la dernière recherche), en vérifie la
/// taille, l'empreinte et la signature, et le garde prêt pour `install`.
pub async fn download(
    client: &reqwest::Client,
    version: &str,
    progress: impl Fn(u64, u64),
) -> Result<(), Error> {
    let found = candidate()
        .lock()
        .map_err(|e| err!(Task).detail(e))?
        .clone()
        .filter(|c| c.version == version)
        .ok_or_else(|| err!(UpdateFailed).detail("version inconnue : relancez la recherche"))?;
    let expected_size = found.file.size;
    if expected_size > MAX_SIZE {
        bail!(UpdateFailed, "taille");
    }
    // Signature exigée dès qu'une clé est compilée : un fichier non signé est refusé.
    let signature = match (PUBLIC_KEY, &found.signature) {
        (Some(_), Some(sig)) => Some(
            client
                .get(&sig.url)
                .timeout(Duration::from_secs(30))
                .send()
                .await
                .map_err(net_error)?
                .error_for_status()
                .map_err(net_error)?
                .text()
                .await
                .map_err(net_error)?,
        ),
        (Some(_), None) => bail!(UpdateSignature, "signature absente"),
        (None, _) => None,
    };

    let dir = download_dir(version);
    std::fs::create_dir_all(&dir)?;
    let target = dir.join(sanitize(&found.file.name));
    let partial = target.with_extension("part");
    let mut response = client
        .get(&found.file.url)
        .send()
        .await
        .map_err(net_error)?
        .error_for_status()
        .map_err(net_error)?;
    let total = response.content_length().unwrap_or(expected_size);
    let mut out = std::fs::File::create(&partial)?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    while let Some(chunk) = response.chunk().await.map_err(net_error)? {
        received += chunk.len() as u64;
        if received > MAX_SIZE {
            bail!(UpdateFailed, "taille");
        }
        hasher.update(&chunk);
        out.write_all(&chunk)?;
        progress(received, total);
    }
    out.flush()?;
    drop(out);
    let digest = format!("{:x}", hasher.finalize());
    let size_ok = expected_size == 0 || received == expected_size;
    let hash_ok = found
        .file
        .sha256
        .as_deref()
        .is_none_or(|h| h.eq_ignore_ascii_case(&digest));
    if !size_ok || !hash_ok {
        let _ = std::fs::remove_file(&partial);
        bail!(UpdateChecksum, found.file.name.clone());
    }
    if let (Some(key), Some(sig)) = (PUBLIC_KEY, signature) {
        let data = std::fs::read(&partial)?;
        if let Err(e) = verify_signature(&data, &sig, key) {
            let _ = std::fs::remove_file(&partial);
            return Err(e);
        }
    }
    std::fs::rename(&partial, &target)?;
    *ready().lock().map_err(|e| err!(Task).detail(e))? = Some((version.to_string(), target));
    Ok(())
}

/// Nom de fichier sûr (dernier segment, sans séparateur).
fn sanitize(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let clean: String = base
        .chars()
        .map(|c| if c.is_control() || c == ':' { '_' } else { c })
        .collect();
    if clean.is_empty() || clean == "." || clean == ".." {
        "gitsune-update".into()
    } else {
        clean
    }
}

/// Lance l'installateur téléchargé. Windows : installateur NSIS en mode passif (`/P`,
/// barre de progression seule) qui relance Gitsune (`/R`), ou MSI avec `msiexec /passive` ;
/// Gitsune se ferme ensuite. AppImage : remplacée sur place puis relancée. Image disque
/// (macOS) ou paquet (Linux) : ouvert par le système.
pub fn install(app: &tauri::AppHandle) -> Result<InstallOutcome, Error> {
    let (_, path) = ready()
        .lock()
        .map_err(|e| err!(Task).detail(e))?
        .clone()
        .ok_or_else(|| err!(UpdateFailed).detail("aucune mise à jour téléchargée"))?;
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "exe" => {
            spawn_detached(std::process::Command::new(&path).args(["/P", "/R"]))?;
            restart_soon(app);
            Ok(InstallOutcome::Restarting)
        }
        "msi" => {
            spawn_detached(
                std::process::Command::new("msiexec")
                    .arg("/i")
                    .arg(&path)
                    .arg("/passive"),
            )?;
            restart_soon(app);
            Ok(InstallOutcome::Restarting)
        }
        "appimage" => {
            let current = appimage().ok_or_else(|| err!(UpdateFailed).detail("AppImage"))?;
            replace_appimage(&path, &current)?;
            spawn_detached(&mut std::process::Command::new(&current))?;
            restart_soon(app);
            Ok(InstallOutcome::Restarting)
        }
        _ => {
            tauri_plugin_opener::open_path(&path, None::<&str>)
                .map_err(|e| err!(UpdateFailed).detail(e))?;
            Ok(InstallOutcome::Opened)
        }
    }
}

/// Remplace l'AppImage en cours (copie à côté, droits d'exécution, puis renommage).
fn replace_appimage(new: &Path, current: &Path) -> Result<(), Error> {
    let staged = current.with_extension("new");
    std::fs::copy(new, &staged)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&staged, current)?;
    Ok(())
}

fn spawn_detached(command: &mut std::process::Command) -> Result<(), Error> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS : l'installateur survit à la fermeture de Gitsune.
        command.creation_flags(0x0000_0008);
    }
    command
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| err!(UpdateFailed).detail(e))
}

/// Ferme Gitsune un instant après (le temps de répondre à l'interface).
fn restart_soon(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(800));
        app.exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset(name: &str) -> Asset {
        Asset {
            name: name.into(),
            size: 10,
            digest: Some(format!("sha256:{}", "ab".repeat(32))),
            browser_download_url: format!(
                "https://github.com/{REPO}/releases/download/v0.5.0/{name}"
            ),
        }
    }

    fn release(tag: &str, prerelease: bool, assets: &[&str]) -> Release {
        Release {
            tag_name: tag.into(),
            html_url: format!("https://github.com/{REPO}/releases/tag/{tag}"),
            published_at: Some("2026-12-18T10:00:00Z".into()),
            prerelease,
            draft: false,
            assets: assets.iter().map(|n| asset(n)).collect(),
        }
    }

    fn versions(found: &[(semver::Version, Release)]) -> Vec<String> {
        found.iter().map(|(v, _)| v.to_string()).collect()
    }

    #[test]
    fn versions_plus_recentes() {
        let releases = [
            release("v0.4.0", false, &[]),
            release("v0.6.0-beta.1", true, &[]),
            release("v0.5.0", false, &[]),
            release("kit-v1.0.0", false, &[]),
            Release {
                draft: true,
                ..release("v0.9.0", false, &[])
            },
        ];
        let current = semver::Version::parse("0.4.0").unwrap();
        assert_eq!(versions(&newer(&releases, &current, false)), ["0.5.0"]);
        assert_eq!(
            versions(&newer(&releases, &current, true)),
            ["0.6.0-beta.1", "0.5.0"]
        );
        let latest = semver::Version::parse("0.6.0").unwrap();
        assert!(newer(&releases, &latest, true).is_empty());
        // Préversion installée : les suivantes de la même version, puis la version finale.
        let beta = semver::Version::parse("0.6.0-beta.1").unwrap();
        let betas = [
            release("v0.6.0-beta.2", true, &[]),
            release("v0.7.0-beta.1", true, &[]),
            release("v0.5.0", false, &[]),
        ];
        assert_eq!(versions(&newer(&betas, &beta, false)), ["0.6.0-beta.2"]);
        let final_ = [
            release("v0.6.0-beta.2", true, &[]),
            release("v0.6.0", false, &[]),
        ];
        assert_eq!(
            versions(&newer(&final_, &beta, false)),
            ["0.6.0", "0.6.0-beta.2"]
        );
    }

    #[test]
    fn fichiers_reconnus_par_leur_nom() {
        let names = [
            "Gitsune_0.8.0_x64-setup.exe",
            "Gitsune_0.8.0_x64-setup.exe.sig",
            "Gitsune_0.8.0_x64_en-US.msi",
            "Gitsune_0.8.0_aarch64.dmg",
            "Gitsune_0.8.0_aarch64.app.tar.gz",
            "Gitsune_0.8.0_amd64.AppImage",
            "Gitsune_0.8.0_amd64.deb",
            "Gitsune-0.8.0-1.x86_64.rpm",
            "Gitsune_0.8.0_aarch64.AppImage",
            "Gitsune_0.8.0_arm64.deb",
            "Gitsune-0.8.0-1.aarch64.rpm",
            "latest.json",
        ];
        let files: Vec<ReleaseFile> = names
            .iter()
            .map(|n| asset(n))
            .filter_map(|a| release_file(&a))
            .collect();
        assert_eq!(files.len(), 10, "ni archive macOS ni manifeste");
        let (exe, sig) = pick_file(&files, "windows", "x64", false).unwrap();
        assert_eq!(exe.name, "Gitsune_0.8.0_x64-setup.exe");
        assert_eq!(exe.sha256.as_deref(), Some("ab".repeat(32).as_str()));
        assert_eq!(sig.unwrap().name, "Gitsune_0.8.0_x64-setup.exe.sig");
        assert!(pick_file(&files, "windows", "arm64", false).is_none());
        let (dmg, none) = pick_file(&files, "macos", "arm64", false).unwrap();
        assert_eq!(dmg.name, "Gitsune_0.8.0_aarch64.dmg");
        assert!(none.is_none());
        assert!(pick_file(&files, "macos", "x64", false).is_none());
        assert_eq!(
            pick_file(&files, "linux", "x64", false).unwrap().0.format,
            "deb"
        );
        assert_eq!(
            pick_file(&files, "linux", "x64", true).unwrap().0.format,
            "appimage"
        );
        let linux = |arch, appimage| pick_file(&files, "linux", arch, appimage).unwrap().0.name;
        assert_eq!(linux("x64", false), "Gitsune_0.8.0_amd64.deb");
        assert_eq!(linux("arm64", false), "Gitsune_0.8.0_arm64.deb");
        assert_eq!(linux("arm64", true), "Gitsune_0.8.0_aarch64.AppImage");
    }

    #[test]
    fn adresses_et_noms_surs() {
        assert!(safe_url(&format!(
            "https://github.com/{REPO}/releases/download/v0.9.0/Gitsune_0.9.0_x64-setup.exe"
        )));
        assert!(!safe_url(
            "https://github.com/autre/depot/releases/download/v0.9.0/x.exe"
        ));
        assert!(!safe_url(&format!(
            "http://github.com/{REPO}/releases/download/v0.9.0/x.exe"
        )));
        assert!(!safe_url(&format!(
            "https://github.com/{REPO}/releases/download/../x.exe"
        )));
        assert!(!safe_url(&format!(
            "https://github.com/{REPO}/releases/download/v0.9.0/a/b.exe"
        )));
        // Asset hors du dépôt : jamais retenu.
        let mut foreign = asset("Gitsune_0.9.0_x64-setup.exe");
        foreign.browser_download_url = "https://exemple.org/Gitsune_0.9.0_x64-setup.exe".into();
        let files: Vec<ReleaseFile> = release_file(&foreign).into_iter().collect();
        assert!(pick_file(&files, "windows", "x64", false).is_none());
        assert_eq!(sanitize("../../evil.exe"), "evil.exe");
        assert_eq!(sanitize(".."), "gitsune-update");
    }

    /// Clé de test et signature produites par `tauri signer` (minisign), sur « gitsune ».
    #[test]
    fn signature_minisign() {
        const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDAyNDI2RDk2M0NFOUIyNzQKUldSMHN1azhsbTFDQXRSbHJsbkplSHUvUmJWV0JPSGc3ejB1WllXRU5JbFBhSkRrWm5KSXdJVlQK";
        const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSMHN1azhsbTFDQW1wVnJIWWVzc2h3VzY3cnFLdXdqd0kxemRLZmt5NXg4eFp4Y1FKVytweTdxd0RoSTE3YUFXU2ZQWXQ3bXRHWE1Sd21pTTk0S3VaQ2JGYW1vQ1NYaVFZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkzMTI2NTYxCWZpbGU6ZGF0YS50eHQKZms2bjU3NDBjYVBpTHM5VnEyS2NDdWZrenZzMWsydGtoeVZ0QlpUd2Y5NTJKS3k4QzM0em1ERkhMUEpjMlFBNkplSnhPeUtVekJrRlUvK1RGMmdZQkE9PQo=";
        assert!(verify_signature(b"gitsune", SIG, KEY).is_ok());
        let altered = verify_signature(b"gitsunf", SIG, KEY).unwrap_err();
        assert_eq!(altered.code, gitsune_core::ErrorCode::UpdateSignature);
        let unreadable = verify_signature(b"x", "pas du base64 !", "pas une clé").unwrap_err();
        assert_eq!(unreadable.code, gitsune_core::ErrorCode::UpdateSignature);
    }

    /// Extrait d'une vraie réponse de l'API (champs inconnus ignorés).
    #[test]
    fn reponse_de_l_api() {
        let releases: Vec<Release> = serde_json::from_str(&format!(
            r##"[{{
              "url": "https://api.github.com/repos/{REPO}/releases/1",
              "html_url": "https://github.com/{REPO}/releases/tag/v0.9.0",
              "tag_name": "v0.9.0", "name": "v0.9.0", "draft": false, "prerelease": false,
              "published_at": "2026-12-11T11:10:37Z", "body": "",
              "assets": [{{
                "name": "Gitsune_0.9.0_x64-setup.exe", "content_type": "application/x-msdownload",
                "size": 45440654,
                "digest": "sha256:1a0a37ade9aae5ede6f526766bf7799b09f5722c59e47207e78ebdd06c7850fd",
                "browser_download_url": "https://github.com/{REPO}/releases/download/v0.9.0/Gitsune_0.9.0_x64-setup.exe"
              }}]
            }}]"##
        ))
        .unwrap();
        let older = semver::Version::parse("0.8.0").unwrap();
        let found = newer(&releases, &older, false);
        assert_eq!(versions(&found), ["0.9.0"]);
        let files: Vec<ReleaseFile> = found[0].1.assets.iter().filter_map(release_file).collect();
        let (exe, sig) = pick_file(&files, "windows", "x64", false).unwrap();
        assert_eq!(exe.size, 45440654);
        assert!(exe.sha256.as_deref().unwrap().starts_with("1a0a37ad"));
        assert!(sig.is_none());
        // Pas d'installateur macOS dans cette release (compilé plus tard) : rien à proposer.
        assert!(pick_file(&files, "macos", "arm64", false).is_none());
    }

    #[test]
    fn notes_des_versions_apportees() {
        let french = "# Changelog\n\n\
            ## [0.10.0](https://github.com/x/compare/v0.9.0...v0.10.0) (2026-12-18)\n\n\n\
            ### ✨ Nouveautés\n\n\
            * **sources:** pastille ([#119](https://github.com/x/issues/119)) ([7bf6ac4](https://github.com/x/commit/7bf6ac4))\n\n\
            ## [0.9.0](https://github.com/x/compare/v0.8.0...v0.9.0) (2026-12-11)\n\n\n\
            ### 🐛 Corrections\n\n\
            * **moteur:** index.lock ([#111](https://github.com/x/issues/111)) ([7fd2f5f](https://github.com/x/commit/7fd2f5f))\n\n\
            ## [0.8.0](https://github.com/x/compare/v0.7.1...v0.8.0) (2026-12-02)\n\n\
            ### ✨ Nouveautés\n\n* ancienne\n";
        let english =
            "# Changelog (English)\n\n## 0.9.0\n\n### 🐛 Fixes\n\n- **engine:** index.lock\n";
        let v = |s: &str| semver::Version::parse(s).unwrap();
        // Une seule version : sans titre, références retirées.
        assert_eq!(
            notes_between(french, None, &v("0.9.0"), &v("0.10.0")),
            "### ✨ Nouveautés\n\n* **sources:** pastille"
        );
        // Plusieurs : la plus récente d'abord, traduction quand elle existe, sinon le français.
        assert_eq!(
            notes_between(french, Some(english), &v("0.8.0"), &v("0.10.0")),
            "## 0.10.0\n\n### ✨ Nouveautés\n\n* **sources:** pastille\n\n\
             ## 0.9.0\n\n### 🐛 Fixes\n\n- **engine:** index.lock"
        );
        assert_eq!(notes_between("", None, &v("0.8.0"), &v("0.10.0")), "");
        assert_eq!(
            clean_item("* texte (sans lien) fin"),
            "* texte (sans lien) fin"
        );
    }
}
