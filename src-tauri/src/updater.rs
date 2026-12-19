//! Mises à jour de Gitsune depuis les releases GitHub du dépôt (public : API lue sans jeton).
//!
//! Recherche : la version plus récente la plus haute (préversions si demandé) dont
//! `latest.json` fournit un paquet pour ce système et ce type d'installation ; les
//! installateurs de chaque système arrivent l'un après l'autre, une release qui n'a pas encore
//! le sien n'est pas proposée. Les notes viennent du `CHANGELOG.md` du tag (en anglais), ou de
//! sa traduction (`src/help/changelog/<langue>.md`, `fr` et `sr`).
//!
//! Téléchargement et installation par `tauri-plugin-updater`, comme Datanuki : le paquet n'est
//! gardé que si sa signature correspond à la clé publique de tauri.conf.json, puis installé sur
//! place (Windows, macOS, AppImage, deb et rpm) et Gitsune redémarre. L'interface ne donne
//! jamais d'adresse ni de chemin.

use std::sync::Mutex;
use std::time::Duration;

use gitsune_core::{err, Error};
use serde::{Deserialize, Serialize};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::providers::net_error;

/// Dépôt GitHub des releases de Gitsune.
const REPO: &str = "MrBiggleux/gitsune";
/// API GitHub (lecture publique : 60 requêtes par heure et par adresse, une par recherche).
const API: &str = "https://api.github.com";
/// Fichiers bruts du dépôt, pour les notes de version d'un tag.
const RAW: &str = "https://raw.githubusercontent.com";
/// Releases lues par recherche (les plus récentes d'abord).
const RELEASES_PER_PAGE: u32 = 30;
/// Manifeste des paquets de chaque système et de leurs signatures, joint à chaque release.
const MANIFEST: &str = "latest.json";
/// Délai de lecture d'un manifeste.
const MANIFEST_TIMEOUT: Duration = Duration::from_secs(30);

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
    /// Paquet pour ce système.
    pub file: UpdateFile,
    /// Page de la release sur GitHub.
    pub page_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFile {
    pub name: String,
    pub size: u64,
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
    /// Adresse dans l'API (celle que tauri-action note dans `latest.json`).
    #[serde(default)]
    url: String,
    browser_download_url: String,
}

/// Adresse du manifeste d'une release (tag déjà lu comme une version : `vX.Y.Z`).
fn manifest_url(tag: &str) -> Result<tauri::Url, Error> {
    format!("https://github.com/{REPO}/releases/download/{tag}/{MANIFEST}")
        .parse()
        .map_err(|e| err!(UpdateFailed).detail(e))
}

/// Paquet désigné par le manifeste, parmi les fichiers de la même release : un manifeste ne
/// peut pas envoyer ailleurs (la signature du paquet est vérifiée en plus).
fn release_asset<'a>(release: &'a Release, url: &str) -> Option<&'a Asset> {
    release
        .assets
        .iter()
        .find(|a| !url.is_empty() && (a.url == url || a.browser_download_url == url))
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
/// la traduction de chaque version, sinon le texte anglais. Titre de version seulement
/// s'il y en a plusieurs.
fn notes_between(
    original: &str,
    translated: Option<&str>,
    from: &semver::Version,
    to: &semver::Version,
) -> String {
    let translated = translated.map(changelog_sections).unwrap_or_default();
    let mut sections: Vec<(semver::Version, String)> = changelog_sections(original)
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
    let Some(original) = raw_file(client, tag, "CHANGELOG.md").await else {
        return String::new();
    };
    let translated = match language {
        "fr" | "sr" => raw_file(client, tag, &format!("src/help/changelog/{language}.md")).await,
        _ => None,
    };
    notes_between(&original, translated.as_deref(), from, to)
}

fn current_version() -> semver::Version {
    semver::Version::parse(env!("CARGO_PKG_VERSION")).unwrap_or(semver::Version::new(0, 0, 0))
}

/// Mise à jour trouvée par `check`, puis son paquet une fois téléchargé et vérifié.
#[derive(Default)]
pub struct UpdateState(Mutex<Option<Found>>);

struct Found {
    update: Update,
    package: Option<Vec<u8>>,
}

impl UpdateState {
    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Found>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Erreur du composant de mise à jour.
fn update_error(error: tauri_plugin_updater::Error) -> Error {
    use tauri_plugin_updater::Error as E;
    match &error {
        // Paquet qui ne correspond pas à sa signature : jamais installé.
        E::Minisign(_) | E::Base64(_) | E::SignatureUtf8(_) => err!(UpdateSignature).detail(error),
        // Mot de passe administrateur refusé ou fenêtre fermée (paquets deb et rpm).
        E::AuthenticationFailed => err!(UpdateCancelled).detail(error),
        _ => err!(UpdateFailed).detail(error),
    }
}

/// Paquet de cette release pour ce système ; `None` : pas (encore) publié.
async fn package_of(app: &tauri::AppHandle, tag: &str) -> Result<Option<Update>, Error> {
    use tauri_plugin_updater::Error as E;
    let updater = app
        .updater_builder()
        .endpoints(vec![manifest_url(tag)?])
        .and_then(|b| b.build())
        .map_err(update_error)?;
    match tokio::time::timeout(MANIFEST_TIMEOUT, updater.check()).await {
        Err(e) => Err(err!(UpdateFailed).detail(e)),
        Ok(Err(E::ReleaseNotFound | E::TargetNotFound(_) | E::TargetsNotFound(_))) => Ok(None),
        Ok(found) => found.map_err(update_error),
    }
}

/// Cherche une version plus récente qui fournit un paquet pour ce système ; `None` : Gitsune
/// est à jour. `language` : langue des notes de version.
pub async fn check(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    state: &UpdateState,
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
    let mut found = None;
    for (parsed, release) in newer(&releases, &current, prerelease) {
        if !release.assets.iter().any(|a| a.name == MANIFEST) {
            continue;
        }
        let Some(update) = package_of(app, &release.tag_name).await? else {
            continue;
        };
        // Manifeste d'une autre version, ou paquet hors de cette release : écarté.
        let Some(asset) = release_asset(&release, update.download_url.as_str()).cloned() else {
            continue;
        };
        if update.version == parsed.to_string() {
            found = Some((parsed, release, asset, update));
            break;
        }
    }
    let Some((parsed, release, asset, update)) = found else {
        *state.lock() = None;
        return Ok(None);
    };
    let notes = release_notes(client, &release.tag_name, language, &current, &parsed).await;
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
        file: UpdateFile {
            name: asset.name,
            size: asset.size,
        },
        page_url,
    };
    let mut slot = state.lock();
    // Même version déjà téléchargée : le paquet est gardé.
    if !slot
        .as_ref()
        .is_some_and(|f| f.update.version == update.version && f.package.is_some())
    {
        *slot = Some(Found {
            update,
            package: None,
        });
    }
    Ok(Some(info))
}

/// Télécharge le paquet de `version` (celle de la dernière recherche), vérifie sa signature et
/// le garde prêt pour `install` : rien n'est installé, on continue à travailler.
pub async fn download(
    state: &UpdateState,
    version: &str,
    progress: impl Fn(u64, u64),
) -> Result<(), Error> {
    let update = match state.lock().as_ref() {
        Some(found) if found.update.version == version => {
            if found.package.is_some() {
                return Ok(());
            }
            found.update.clone()
        }
        _ => return Err(err!(UpdateFailed).detail("version inconnue : relancez la recherche")),
    };
    let mut received = 0u64;
    // Avancement envoyé par paliers (un message par morceau reçu en ferait des milliers).
    let mut sent = 0u64;
    let package = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                let total = total.unwrap_or(0);
                if received - sent >= 256 * 1024 || received == total {
                    sent = received;
                    progress(received, total);
                }
            },
            || {},
        )
        .await
        .map_err(update_error)?;
    if let Some(found) = state
        .lock()
        .as_mut()
        .filter(|f| f.update.version == version)
    {
        found.package = Some(package);
    }
    Ok(())
}

/// Installe le paquet téléchargé puis redémarre Gitsune ; ne revient qu'en cas d'échec (le
/// paquet reste prêt). Windows : l'installateur ferme lui-même Gitsune et le relance.
pub async fn install(app: &tauri::AppHandle, state: &UpdateState) -> Result<(), Error> {
    let (update, package) = match state.lock().as_ref() {
        Some(Found {
            update,
            package: Some(package),
        }) => (update.clone(), package.clone()),
        _ => return Err(err!(UpdateFailed).detail("aucune mise à jour téléchargée")),
    };
    // Hors du fil asynchrone : copie de fichiers, voire attente du mot de passe administrateur.
    tauri::async_runtime::spawn_blocking(move || update.install(package))
        .await
        .map_err(|e| err!(Task).detail(e))?
        .map_err(update_error)?;
    log::info!("Mise à jour installée : redémarrage");
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset(name: &str) -> Asset {
        Asset {
            name: name.into(),
            size: 10,
            url: format!(
                "https://api.github.com/repos/{REPO}/releases/assets/{}",
                name.len()
            ),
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
    fn paquet_de_la_meme_release() {
        let v = release(
            "v0.5.0",
            false,
            &["latest.json", "Gitsune_0.5.0_x64-setup.exe"],
        );
        let exe = "Gitsune_0.5.0_x64-setup.exe";
        // Les deux formes d'adresse d'un fichier de la release.
        let browser = format!("https://github.com/{REPO}/releases/download/v0.5.0/{exe}");
        assert_eq!(release_asset(&v, &browser).unwrap().name, exe);
        let api = format!(
            "https://api.github.com/repos/{REPO}/releases/assets/{}",
            exe.len()
        );
        assert_eq!(release_asset(&v, &api).unwrap().name, exe);
        // Ailleurs, même dépôt compris : refusé.
        assert!(release_asset(&v, "https://exemple.org/Gitsune_0.5.0_x64-setup.exe").is_none());
        assert!(release_asset(&v, &browser.replace("v0.5.0", "v0.4.0")).is_none());
        assert!(release_asset(&v, "").is_none());
        assert_eq!(
            manifest_url("v0.5.0").unwrap().as_str(),
            format!("https://github.com/{REPO}/releases/download/v0.5.0/latest.json")
        );
    }

    /// Lecture d'un vrai manifeste, téléchargement et signature (réseau, rien d'installé) :
    /// `cargo test -p gitsune --lib updater -- --ignored`. Release de Datanuki, même composant.
    #[tokio::test]
    #[ignore = "réseau"]
    async fn vraie_release() {
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(tauri::generate_context!(test = true))
            .unwrap();
        let updater = app
            .updater_builder()
            .pubkey("dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDhBRDJFQjMwNEU5QTcwM0EKUldRNmNKcE9NT3ZTaWpkRzBacmQwVjU5WmN1SStMUTk3dHRkWWFLa0xJSDBEK0tNK3cwN2lCNU0K")
            .endpoints(vec![
                "https://github.com/MrBiggleux/datanuki/releases/download/v0.8.2/latest.json"
                    .parse()
                    .unwrap(),
            ])
            .unwrap()
            .version_comparator(|_, _| true)
            .build()
            .unwrap();
        let update = updater.check().await.unwrap().unwrap();
        assert_eq!(update.version, "0.8.2");
        let mut received = 0;
        let package = update.download(|n, _| received += n, || {}).await.unwrap();
        assert_eq!(package.len(), received);
        // Paquet altéré : la même vérification le refuse (clé de Gitsune, pas de Datanuki).
        let other = app
            .updater_builder()
            .endpoints(vec![
                "https://github.com/MrBiggleux/datanuki/releases/download/v0.8.2/latest.json"
                    .parse()
                    .unwrap(),
            ])
            .unwrap()
            .version_comparator(|_, _| true)
            .build()
            .unwrap();
        let foreign = other.check().await.unwrap().unwrap();
        let refused = foreign.download(|_, _| {}, || {}).await.unwrap_err();
        assert_eq!(
            update_error(refused).code,
            gitsune_core::ErrorCode::UpdateSignature
        );
    }

    #[test]
    fn erreurs_de_mise_a_jour() {
        use tauri_plugin_updater::Error as E;
        let code = |e| update_error(e).code;
        assert_eq!(
            code(E::SignatureUtf8("x".into())),
            gitsune_core::ErrorCode::UpdateSignature
        );
        assert_eq!(
            code(E::AuthenticationFailed),
            gitsune_core::ErrorCode::UpdateCancelled
        );
        assert_eq!(
            code(E::UnsupportedOs),
            gitsune_core::ErrorCode::UpdateFailed
        );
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
                "url": "https://api.github.com/repos/{REPO}/releases/assets/2",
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
        let exe = &found[0].1.assets[0];
        assert_eq!(exe.size, 45440654);
        assert!(exe.url.ends_with("/releases/assets/2"));
        // Pas de manifeste dans cette release (antérieure) : jamais proposée.
        assert!(!found[0].1.assets.iter().any(|a| a.name == MANIFEST));
    }

    #[test]
    fn notes_des_versions_apportees() {
        let original = "# Changelog\n\n\
            ## [0.10.0](https://github.com/x/compare/v0.9.0...v0.10.0) (2026-12-18)\n\n\n\
            ### ✨ New features\n\n\
            * **sources:** badge ([#119](https://github.com/x/issues/119)) ([7bf6ac4](https://github.com/x/commit/7bf6ac4))\n\n\
            ## [0.9.0](https://github.com/x/compare/v0.8.0...v0.9.0) (2026-12-11)\n\n\n\
            ### 🐛 Fixes\n\n\
            * **engine:** index.lock ([#111](https://github.com/x/issues/111)) ([7fd2f5f](https://github.com/x/commit/7fd2f5f))\n\n\
            ## [0.8.0](https://github.com/x/compare/v0.7.1...v0.8.0) (2026-12-02)\n\n\
            ### ✨ New features\n\n* older\n";
        let french =
            "# Changelog (français)\n\n## 0.9.0\n\n### 🐛 Corrections\n\n- **moteur:** index.lock\n";
        let v = |s: &str| semver::Version::parse(s).unwrap();
        // Une seule version : sans titre, références retirées.
        assert_eq!(
            notes_between(original, None, &v("0.9.0"), &v("0.10.0")),
            "### ✨ New features\n\n* **sources:** badge"
        );
        // Plusieurs : la plus récente d'abord, traduction quand elle existe, sinon l'anglais.
        assert_eq!(
            notes_between(original, Some(french), &v("0.8.0"), &v("0.10.0")),
            "## 0.10.0\n\n### ✨ New features\n\n* **sources:** badge\n\n\
             ## 0.9.0\n\n### 🐛 Corrections\n\n- **moteur:** index.lock"
        );
        assert_eq!(notes_between("", None, &v("0.8.0"), &v("0.10.0")), "");
        assert_eq!(
            clean_item("* texte (sans lien) fin"),
            "* texte (sans lien) fin"
        );
    }
}
