//! Mises à jour de Gitsune depuis le site Bestiaire : le manifeste des téléchargements
//! (`telechargements/manifeste.json`) donne les versions publiées, leurs notes et leurs
//! fichiers (taille, SHA-256). Gitsune y cherche une version plus récente, télécharge
//! l'installateur de son système, en vérifie l'empreinte et, si une clé publique est compilée
//! (`GITSUNE_UPDATE_PUBKEY`), la signature minisign (`<installateur>.sig`, faite en CI par
//! `tauri signer sign`). L'installation ne lance que le fichier ainsi vérifié, gardé ici :
//! l'interface ne donne jamais de chemin.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use base64::Engine;
use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::providers::net_error;

/// Site des téléchargements (HTTPS seulement).
const SITE: &str = "https://bestiaire-apps.runasp.net";
/// Clé de l'application dans le manifeste.
const APP: &str = "gitsune";
/// Taille maximale d'un installateur (protection contre un manifeste aberrant).
const MAX_SIZE: u64 = 1024 * 1024 * 1024;

/// Clé publique minisign des mises à jour (sortie de `tauri signer generate`), compilée en
/// CI ; sans elle, seule l'empreinte SHA-256 du manifeste est vérifiée.
const PUBLIC_KEY: Option<&str> = option_env!("GITSUNE_UPDATE_PUBKEY");

/// Version plus récente disponible, telle que l'interface l'affiche.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub version: String,
    pub date: Option<String>,
    /// Notes de version (Markdown).
    pub notes: String,
    pub prerelease: bool,
    /// Installateur pour ce système ; `None` : rien à télécharger ici (page du site).
    pub file: Option<UpdateFile>,
    /// L'installateur sera vérifié par signature (clé compilée et `.sig` publié).
    pub signed: bool,
    /// Installation sur place (Windows, AppImage) ; sinon le fichier est ouvert.
    pub installs: bool,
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

/* ── Manifeste ───────────────────────────────────────────────────────────────── */

#[derive(Debug, Deserialize)]
struct Manifest {
    #[serde(default)]
    applications: std::collections::HashMap<String, ManifestApp>,
}

#[derive(Debug, Deserialize)]
struct ManifestApp {
    #[serde(default)]
    versions: Vec<ManifestVersion>,
}

#[derive(Debug, Clone, Deserialize)]
struct ManifestVersion {
    version: String,
    date: Option<String>,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    fichiers: Vec<ManifestFile>,
}

#[derive(Debug, Clone, Deserialize)]
struct ManifestFile {
    nom: String,
    chemin: String,
    os: Option<String>,
    arch: Option<String>,
    format: Option<String>,
    nature: Option<String>,
    taille: Option<u64>,
    sha256: Option<String>,
}

/// Version retenue par la dernière recherche, avec ses chemins sur le site.
#[derive(Debug, Clone)]
struct Candidate {
    version: String,
    file: ManifestFile,
    signature: Option<ManifestFile>,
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

/// Système et architecture de ce Gitsune, avec les noms du manifeste.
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
fn formats(os: &str) -> &'static [&'static str] {
    match os {
        "windows" => &["exe", "msi"],
        "macos" => &["dmg"],
        _ if appimage().is_some() => &["appimage"],
        _ => &["deb", "rpm", "appimage"],
    }
}

/// Architecture d'un fichier (`x86_64`, `amd64`, `aarch64` : noms usuels ramenés à ceux
/// du manifeste) ; absente : valable pour toutes.
fn arch_matches(file: &ManifestFile, arch: &str) -> bool {
    match file.arch.as_deref().map(str::to_ascii_lowercase).as_deref() {
        None | Some("") | Some("universal") => true,
        Some("x64" | "x86_64" | "amd64") => arch == "x64",
        Some("arm64" | "aarch64") => arch == "arm64",
        Some(_) => false,
    }
}

/// Installateur de ce système dans une version, et sa signature si elle est publiée.
fn pick_file(
    files: &[ManifestFile],
    os: &str,
    arch: &str,
) -> Option<(ManifestFile, Option<ManifestFile>)> {
    let format_of = |f: &ManifestFile| {
        f.format
            .clone()
            .unwrap_or_else(|| f.nom.rsplit('.').next().unwrap_or_default().to_string())
            .to_ascii_lowercase()
    };
    let chosen = formats(os).iter().find_map(|wanted| {
        files.iter().find(|f| {
            f.os.as_deref() == Some(os)
                && f.nature.as_deref().unwrap_or("installateur") == "installateur"
                && format_of(f) == *wanted
                && arch_matches(f, arch)
        })
    })?;
    let signature = files
        .iter()
        .find(|f| f.nom == format!("{}.sig", chosen.nom))
        .cloned();
    Some((chosen.clone(), signature))
}

/// Chemin du manifeste sûr : relatif, sous le dossier de l'application, sans `..`.
fn safe_path(chemin: &str) -> bool {
    !chemin.starts_with('/')
        && !chemin.contains('\\')
        && chemin.starts_with(&format!("{APP}/"))
        && chemin
            .split('/')
            .all(|s| !s.is_empty() && s != "." && s != "..")
}

/// Adresse d'un fichier du site (segments encodés, comme le fait le site).
fn file_url(chemin: &str) -> String {
    let encoded: Vec<String> = chemin
        .split('/')
        .map(crate::providers::azure::encode)
        .collect();
    format!("{SITE}/telechargements/{}", encoded.join("/"))
}

/// Version la plus récente au-delà de `current` : préversions si demandé, et toujours
/// celles de la version en cours de test (`0.5.0-beta.1` reçoit `0.5.0-beta.2`).
fn newest(
    versions: &[ManifestVersion],
    current: &semver::Version,
    prerelease: bool,
) -> Option<(semver::Version, ManifestVersion)> {
    versions
        .iter()
        .filter_map(|v| {
            Some((
                semver::Version::parse(v.version.trim_start_matches('v')).ok()?,
                v,
            ))
        })
        .filter(|(parsed, _)| {
            let same_core = (parsed.major, parsed.minor, parsed.patch)
                == (current.major, current.minor, current.patch);
            prerelease || parsed.pre.is_empty() || (!current.pre.is_empty() && same_core)
        })
        .filter(|(parsed, _)| parsed > current)
        .max_by(|(a, _), (b, _)| a.cmp(b))
        .map(|(parsed, v)| (parsed, v.clone()))
}

/// Cherche une version plus récente ; `None` : Gitsune est à jour.
pub async fn check(
    client: &reqwest::Client,
    prerelease: bool,
) -> Result<Option<UpdateInfo>, Error> {
    let response = client
        .get(format!("{SITE}/telechargements/manifeste.json"))
        .header("Cache-Control", "no-cache")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(net_error)?;
    let manifest: Manifest = crate::providers::check_status(response)
        .await?
        .json()
        .await
        .map_err(|e| err!(UpdateFailed).detail(e))?;
    let versions = manifest
        .applications
        .get(APP)
        .map(|a| a.versions.as_slice())
        .unwrap_or_default();
    let current = current_version();
    let Some((parsed, version)) = newest(versions, &current, prerelease) else {
        return Ok(None);
    };
    let (os, arch) = platform();
    let picked = pick_file(&version.fichiers, os, arch).filter(|(f, _)| safe_path(&f.chemin));
    let installs = os == "windows" || appimage().is_some();
    let info = UpdateInfo {
        current: current.to_string(),
        version: parsed.to_string(),
        date: version.date.clone(),
        notes: version.notes.clone().unwrap_or_default(),
        prerelease: !parsed.pre.is_empty(),
        file: picked.as_ref().map(|(f, _)| UpdateFile {
            name: f.nom.clone(),
            size: f.taille.unwrap_or(0),
        }),
        signed: PUBLIC_KEY.is_some() && picked.as_ref().is_some_and(|(_, s)| s.is_some()),
        installs: installs && picked.is_some(),
        page_url: format!("{SITE}/#/"),
    };
    if let Ok(mut last) = candidate().lock() {
        *last = picked.map(|(file, signature)| Candidate {
            version: info.version.clone(),
            file,
            signature: signature.filter(|s| safe_path(&s.chemin)),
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
    let expected_size = found.file.taille.unwrap_or(0);
    if expected_size > MAX_SIZE {
        bail!(UpdateFailed, "taille");
    }
    // Signature exigée dès qu'une clé est compilée : un fichier non signé est refusé.
    let signature = match (PUBLIC_KEY, &found.signature) {
        (Some(_), Some(sig)) => Some(
            client
                .get(file_url(&sig.chemin))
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
    let target = dir.join(sanitize(&found.file.nom));
    let partial = target.with_extension("part");
    let mut response = client
        .get(file_url(&found.file.chemin))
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
        bail!(UpdateChecksum, found.file.nom.clone());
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

    fn file(nom: &str, os: &str, arch: Option<&str>, nature: &str) -> ManifestFile {
        ManifestFile {
            nom: nom.into(),
            chemin: format!("gitsune/0.5.0/{nom}"),
            os: Some(os.into()),
            arch: arch.map(str::to_string),
            format: Some(nom.rsplit('.').next().unwrap().to_ascii_lowercase()),
            nature: Some(nature.into()),
            taille: Some(10),
            sha256: None,
        }
    }

    #[test]
    fn version_la_plus_recente() {
        let v = |version: &str| ManifestVersion {
            version: version.into(),
            date: None,
            notes: None,
            fichiers: Vec::new(),
        };
        let versions = [
            v("0.4.0"),
            v("0.6.0-beta.1"),
            v("0.5.0"),
            v("pas une version"),
        ];
        let current = semver::Version::parse("0.4.0").unwrap();
        assert_eq!(
            newest(&versions, &current, false).unwrap().0.to_string(),
            "0.5.0"
        );
        assert_eq!(
            newest(&versions, &current, true).unwrap().0.to_string(),
            "0.6.0-beta.1"
        );
        let latest = semver::Version::parse("0.6.0").unwrap();
        assert!(newest(&versions, &latest, true).is_none());
        // Préversion installée : les suivantes de la même version, puis la version finale.
        let beta = semver::Version::parse("0.6.0-beta.1").unwrap();
        let betas = [v("0.6.0-beta.2"), v("0.7.0-beta.1"), v("0.5.0")];
        assert_eq!(
            newest(&betas, &beta, false).unwrap().0.to_string(),
            "0.6.0-beta.2"
        );
        assert_eq!(
            newest(&[v("0.6.0-beta.2"), v("0.6.0")], &beta, false)
                .unwrap()
                .0
                .to_string(),
            "0.6.0"
        );
    }

    #[test]
    fn installateur_du_systeme() {
        let files = [
            file(
                "Gitsune_0.5.0_x64-setup.exe",
                "windows",
                Some("x64"),
                "installateur",
            ),
            file(
                "Gitsune_0.5.0_x64-setup.exe.sig",
                "windows",
                Some("x64"),
                "signature",
            ),
            file("Gitsune-0.5.0-portable.zip", "windows", None, "portable"),
            file(
                "Gitsune_0.5.0_aarch64.dmg",
                "macos",
                Some("aarch64"),
                "installateur",
            ),
        ];
        let (exe, sig) = pick_file(&files, "windows", "x64").unwrap();
        assert_eq!(exe.nom, "Gitsune_0.5.0_x64-setup.exe");
        assert_eq!(sig.unwrap().nom, "Gitsune_0.5.0_x64-setup.exe.sig");
        assert!(pick_file(&files, "windows", "arm64").is_none());
        let (dmg, none) = pick_file(&files, "macos", "arm64").unwrap();
        assert_eq!(dmg.nom, "Gitsune_0.5.0_aarch64.dmg");
        assert!(none.is_none());
    }

    #[test]
    fn chemins_et_noms_surs() {
        assert!(safe_path("gitsune/0.5.0/Gitsune setup.exe"));
        assert!(!safe_path("gitsune/../loginu/x.exe"));
        assert!(!safe_path("/gitsune/x.exe"));
        assert!(!safe_path("loginu/0.1.0/x.exe"));
        assert!(!safe_path("gitsune\\x.exe"));
        assert_eq!(
            file_url("gitsune/0.5.0/Gitsune 0.5.0.exe"),
            "https://bestiaire-apps.runasp.net/telechargements/gitsune/0.5.0/Gitsune%200.5.0.exe"
        );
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

    /// Extrait du vrai manifeste du site (champs inconnus ignorés, `historique` compris).
    #[test]
    fn manifeste_du_site() {
        let manifest: Manifest = serde_json::from_str(
            r##"{
              "genere": "2026-10-27T18:30:21.505Z",
              "applications": {
                "gitsune": {
                  "versions": [{
                    "version": "0.4.0", "date": "2026-10-26", "notes": "Nouveautés",
                    "fichiers": [{
                      "nom": "Gitsune_0.4.0_x64-setup.exe",
                      "chemin": "gitsune/0.4.0/Gitsune_0.4.0_x64-setup.exe",
                      "os": "windows", "arch": "x64", "format": "exe", "nature": "installateur",
                      "taille": 42553042, "modifie": 1793124941919,
                      "sha256": "7724a0cc51298470adfa444a5459f4d72db4c5f231a95d87b003cdc3cbd37875"
                    }]
                  }],
                  "historique": [{ "version": "0.4.0", "prerelease": false }]
                }
              }
            }"##,
        )
        .unwrap();
        let versions = &manifest.applications["gitsune"].versions;
        let older = semver::Version::parse("0.3.0").unwrap();
        let (version, found) = newest(versions, &older, false).unwrap();
        assert_eq!(version.to_string(), "0.4.0");
        let (exe, sig) = pick_file(&found.fichiers, "windows", "x64").unwrap();
        assert_eq!(exe.taille, Some(42553042));
        assert!(sig.is_none());
        assert!(safe_path(&exe.chemin));
    }
}
