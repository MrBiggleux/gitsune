//! Liens d'application (`x-github-client:`, `git-client:`, `git:`…) et presse-papier.
//!
//! Un lien ouvert alors que Gitsune tourne arrive par l'instance unique puis le plugin
//! deep-link ; au démarrage, il est dans les arguments. Les liens sont gardés ici jusqu'à
//! ce que l'interface les prenne (`take_links`) : elle est prévenue par un événement sans
//! contenu, ce qui évite les doublons et les liens perdus avant son chargement.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

/// Liens reçus, pas encore traités par l'interface.
#[derive(Default)]
pub struct PendingLinks(Mutex<Vec<String>>);

/// Taille maximale d'un lien de clonage ou d'un texte du presse-papier pris en compte.
const MAX_LEN: usize = 4096;
/// Taille maximale d'un lien d'action `gitsune://` (message de commit prérempli) ; ses
/// paramètres sont validés par l'interface (`src/lib/gitsuneLinks.ts`).
const MAX_GITSUNE_LEN: usize = 16_384;

/// Lien accepté : `gitsune:` jusqu'à 16 Kio, les autres jusqu'à 4 Kio.
fn accepted(url: &str) -> bool {
    let gitsune = url
        .get(..8)
        .is_some_and(|s| s.eq_ignore_ascii_case("gitsune:"));
    url.len() <= if gitsune { MAX_GITSUNE_LEN } else { MAX_LEN }
}

pub fn push(app: &AppHandle, urls: impl IntoIterator<Item = String>) {
    let urls: Vec<String> = urls.into_iter().filter(|u| accepted(u)).collect();
    if urls.is_empty() {
        return;
    }
    // Pas l'URL elle-même au journal : elle peut contenir un identifiant.
    log::info!("{} lien(s) d'application reçu(s)", urls.len());
    if let Some(pending) = app.try_state::<PendingLinks>() {
        pending
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .extend(urls);
    }
    let _ = app.emit("gitsune://links", ());
    show_main(app);
}

/// Ramène la fenêtre principale au premier plan.
pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
pub fn take_links(pending: tauri::State<'_, PendingLinks>) -> Vec<String> {
    std::mem::take(&mut *pending.0.lock().unwrap_or_else(|e| e.into_inner()))
}

/// Associe (ou dissocie) les protocoles de clonage à Gitsune. Windows et Linux : à
/// l'exécution ; macOS : déclarés dans l'application (Info.plist), rien à faire.
/// `gitsune:` reste toujours associé : les autres applications de la suite (Baku) s'en
/// servent pour ouvrir Gitsune à un endroit précis, et détectent Gitsune par lui.
#[tauri::command]
pub fn set_link_handlers(app: AppHandle, enabled: bool) -> Result<(), String> {
    #[cfg(any(windows, target_os = "linux"))]
    {
        use tauri_plugin_deep_link::DeepLinkExt;
        let links = app.deep_link();
        let result = if enabled {
            links.register_all()
        } else {
            let schemes = ["x-github-client", "github-windows", "github-mac"];
            ["git-client", "x-git", "git"]
                .into_iter()
                .chain(schemes)
                .try_for_each(|scheme| links.unregister(scheme))
                .and_then(|()| links.register("gitsune"))
        };
        result.map_err(|e| e.to_string())
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (app, enabled);
        Ok(())
    }
}

/// Texte du presse-papier (pour proposer une URL de clonage), ou rien s'il n'y en a pas,
/// s'il n'est pas lisible ou s'il est trop long pour être une URL.
#[tauri::command]
pub async fn read_clipboard() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let text = arboard::Clipboard::new().ok()?.get_text().ok()?;
        (text.len() <= MAX_LEN).then_some(text)
    })
    .await
    .ok()
    .flatten()
}

/// Copie un texte dans le presse-papier (clé publique…) : fiable même hors d'un geste de
/// l'utilisateur, contrairement à l'API du navigateur dans la fenêtre de l'application.
#[tauri::command]
pub async fn write_clipboard(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        arboard::Clipboard::new()
            .and_then(|mut clipboard| clipboard.set_text(text))
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::accepted;

    #[test]
    fn limite_la_taille_des_liens() {
        assert!(accepted(
            "x-github-client://openRepo/https://github.com/a/b"
        ));
        assert!(!accepted(&format!("git://h/{}", "a".repeat(4096))));
        assert!(accepted(&format!(
            "gitsune://commit-message?message={}",
            "a".repeat(8000)
        )));
        assert!(accepted(&format!("GITSUNE:open?repo={}", "a".repeat(5000))));
        assert!(!accepted(&format!(
            "gitsune://open?repo={}",
            "a".repeat(16_384)
        )));
        assert!(accepted("é"));
    }
}
