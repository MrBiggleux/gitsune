//! Environnement d'affichage, pour l'affichage allégé de l'interface (Réglages ›
//! Apparence) : dans une session Bureau à distance, WebView2 dessine tout sur le
//! processeur et chaque image traverse le réseau ; flous, grandes ombres et animations y
//! coûtent cher. La carte graphique (rendu logiciel ou non) est détectée par l'interface,
//! d'après le moteur WebGL.
//!
//! Aussi : taille du texte demandée au système (Réglages › Apparence › Taille de
//! l'interface, option « Système ») : Windows (Accessibilité › Taille du texte) et GNOME
//! (facteur de mise à l'échelle du texte) ; macOS n'en propose pas aux applications.

use serde::Serialize;

/// Ce que le moteur sait de l'affichage.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayInfo {
    /// Session Windows ouverte à distance (Bureau à distance, RDP).
    pub remote_session: bool,
    /// Taille du texte demandée au système (1 : normale, 1,25 : 125 %…).
    pub text_scale: f64,
}

/// Lu à chaque appel : une session locale peut être reprise à distance, et inversement ;
/// la taille du texte du système peut changer pendant que Gitsune tourne.
pub fn display_info() -> DisplayInfo {
    DisplayInfo {
        remote_session: remote_session(),
        text_scale: normalize_scale(system_text_scale()),
    }
}

/// Facteur utilisable : borné à ce que propose Réglages › Apparence (50 % à 300 %), 1 si
/// la valeur lue n'a pas de sens.
pub fn normalize_scale(scale: Option<f64>) -> f64 {
    match scale {
        Some(s) if s.is_finite() && s > 0.0 => s.clamp(0.5, 3.0),
        _ => 1.0,
    }
}

/// Windows : `HKCU\SOFTWARE\Microsoft\Accessibility\TextScaleFactor` (100 à 225, absent
/// tant que le réglage n'a jamais été changé).
#[cfg(windows)]
fn system_text_scale() -> Option<f64> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    let key: Vec<u16> = "SOFTWARE\\Microsoft\\Accessibility\0"
        .encode_utf16()
        .collect();
    let name: Vec<u16> = "TextScaleFactor\0".encode_utf16().collect();
    let mut value: u32 = 0;
    let mut size = std::mem::size_of::<u32>() as u32;
    // SAFETY : chaînes terminées par un zéro, tampon d'un DWORD dont la taille est donnée.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            (&mut value as *mut u32).cast(),
            &mut size,
        )
    };
    (status == 0).then(|| f64::from(value) / 100.0)
}

/// GNOME (et bureaux qui reprennent ses réglages) : `text-scaling-factor`.
#[cfg(target_os = "linux")]
fn system_text_scale() -> Option<f64> {
    let output = std::process::Command::new("gsettings")
        .args(["get", "org.gnome.desktop.interface", "text-scaling-factor"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_gsettings_double(&String::from_utf8_lossy(&output.stdout))
}

/// macOS : pas de taille du texte commune aux applications.
#[cfg(not(any(windows, target_os = "linux")))]
fn system_text_scale() -> Option<f64> {
    None
}

/// Nombre affiché par `gsettings get` (`1.25`, ou `double 1.25` pour un type ambigu).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn parse_gsettings_double(text: &str) -> Option<f64> {
    text.trim().trim_start_matches("double").trim().parse().ok()
}

#[cfg(windows)]
fn remote_session() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_REMOTESESSION};
    // SAFETY : simple lecture d'une valeur du système, sans pointeur ni état partagé.
    unsafe { GetSystemMetrics(SM_REMOTESESSION) != 0 }
}

#[cfg(not(windows))]
fn remote_session() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialise_en_camel_case() {
        let json = serde_json::to_string(&DisplayInfo {
            remote_session: true,
            text_scale: 1.25,
        })
        .unwrap();
        assert_eq!(json, r#"{"remoteSession":true,"textScale":1.25}"#);
    }

    #[test]
    fn taille_du_texte_bornee() {
        assert_eq!(normalize_scale(None), 1.0);
        assert_eq!(normalize_scale(Some(1.25)), 1.25);
        assert_eq!(normalize_scale(Some(9.0)), 3.0);
        assert_eq!(normalize_scale(Some(0.1)), 0.5);
        assert_eq!(normalize_scale(Some(0.0)), 1.0);
        assert_eq!(normalize_scale(Some(f64::NAN)), 1.0);
    }

    #[test]
    fn nombre_de_gsettings() {
        assert_eq!(parse_gsettings_double("1.25\n"), Some(1.25));
        assert_eq!(parse_gsettings_double("double 1.5"), Some(1.5));
        assert_eq!(parse_gsettings_double("No such key"), None);
    }

    #[cfg(not(windows))]
    #[test]
    fn jamais_distante_hors_windows() {
        assert!(!display_info().remote_session);
    }
}
