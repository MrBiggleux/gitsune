//! Journal de l'application, en fichiers : erreurs des commandes (remontées par
//! l'interface), erreurs non rattrapées de l'interface, paniques, échecs des tâches de fond.
//!
//! Fichiers `gitsune.log` dans le dossier des journaux du système (macOS :
//! `~/Library/Logs/<identifiant>`, Windows : `%LOCALAPPDATA%\<identifiant>\logs`, Linux :
//! `~/.local/share/<identifiant>/logs`), 1 Mo au plus chacun, les 5 plus récents gardés.
//! Tout texte est nettoyé avant d'être écrit : identifiants dans les URL, jetons, en-têtes
//! d'autorisation (voir [`sanitize`]).

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::LevelFilter;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

/// Taille d'un fichier de journal avant rotation, et nombre de fichiers gardés.
const MAX_FILE_SIZE: u128 = 1_000_000;
const KEEP_FILES: usize = 5;

/// Greffon de journalisation : nos modules au niveau « info », les dépendances à partir
/// de « warn » (sans quoi les bibliothèques HTTP ou de surveillance noieraient le reste).
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    let mut builder = tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::LogDir {
            file_name: Some("gitsune".into()),
        }))
        .max_file_size(MAX_FILE_SIZE)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP_FILES))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .level(LevelFilter::Warn)
        .level_for("gitsune_lib", LevelFilter::Info)
        .level_for("gitsune_core", LevelFilter::Info)
        .format(|out, message, record| {
            out.finish(format_args!(
                "{} {:<5} [{}] {}",
                chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
                record.level(),
                record.target(),
                sanitize(&message.to_string())
            ))
        });
    if cfg!(debug_assertions) {
        builder = builder.target(Target::new(TargetKind::Stdout));
    }
    builder.build()
}

/// Paniques notées dans le journal (avant le message habituel sur la sortie d'erreur).
pub fn install_panic_hook() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!(" ({}:{})", l.file(), l.line()))
            .unwrap_or_default();
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "panique".into());
        log::error!("panique{location} : {payload}");
        default(info);
    }));
}

/// Dossier des journaux (créé au besoin), pour « Ouvrir le dossier des journaux ».
pub fn log_dir<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    let dir = app.path().app_log_dir().ok()?;
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

/// Niveau d'une entrée envoyée par l'interface.
#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FrontLevel {
    Error,
    Warn,
    Info,
}

/// Limite des entrées de l'interface : 60 par minute (une boucle d'erreurs ne remplit pas
/// le disque) ; les entrées écartées sont comptées et signalées à la suivante acceptée.
pub struct FrontLimiter {
    recent: Mutex<(VecDeque<Instant>, usize)>,
}

const FRONT_PER_MINUTE: usize = 60;

impl Default for FrontLimiter {
    fn default() -> Self {
        Self {
            recent: Mutex::new((VecDeque::new(), 0)),
        }
    }
}

impl FrontLimiter {
    /// `Some(écartées depuis la dernière acceptée)` si l'entrée peut être écrite.
    pub fn admit(&self, now: Instant) -> Option<usize> {
        let mut guard = self.recent.lock().ok()?;
        let (times, dropped) = &mut *guard;
        while times
            .front()
            .is_some_and(|t| now.duration_since(*t) > Duration::from_secs(60))
        {
            times.pop_front();
        }
        if times.len() >= FRONT_PER_MINUTE {
            *dropped += 1;
            return None;
        }
        times.push_back(now);
        Some(std::mem::take(dropped))
    }
}

/// Écrit une entrée de l'interface (message limité à 4 000 caractères).
pub fn log_front(limiter: &FrontLimiter, level: FrontLevel, message: &str) {
    let Some(dropped) = limiter.admit(Instant::now()) else {
        return;
    };
    if dropped > 0 {
        log::warn!(target: "gitsune_lib::interface", "{dropped} entrées de l'interface écartées (trop nombreuses)");
    }
    let text: String = message.chars().take(4000).collect();
    match level {
        FrontLevel::Error => log::error!(target: "gitsune_lib::interface", "{text}"),
        FrontLevel::Warn => log::warn!(target: "gitsune_lib::interface", "{text}"),
        FrontLevel::Info => log::info!(target: "gitsune_lib::interface", "{text}"),
    }
}

/// Retire d'un texte ce qui ne doit jamais finir dans un journal : identifiants dans les
/// URL (`https://utilisateur:jeton@hôte` → `https://hôte`), valeurs des en-têtes
/// `Authorization`, `x-api-key` et `PRIVATE-TOKEN`, jetons `Bearer`/`Basic`, et jetons
/// reconnaissables (GitHub `ghp_…`, GitLab `glpat-…`, Bitbucket `ATBB…`/`ATATT…`, clés
/// d'API Anthropic `sk-ant-…`, OpenAI `sk-…`, Google `AIza…`).
pub fn sanitize(text: &str) -> String {
    let mut out = strip_userinfo(text);
    for header in ["authorization:", "x-api-key:", "private-token:", "api-key:"] {
        out = mask_after(&out, header, true);
    }
    for marker in ["bearer ", "basic ", "token=", "password="] {
        out = mask_after(&out, marker, false);
    }
    for prefix in [
        "ghp_",
        "gho_",
        "ghu_",
        "ghs_",
        "ghr_",
        "github_pat_",
        "glpat-",
        "ATBB",
        "ATATT",
        "sk-ant-",
        "sk-proj-",
        "AIza",
    ] {
        out = mask_token(&out, prefix);
    }
    out
}

/// `scheme://user:pass@host` → `scheme://host` (toutes les occurrences).
fn strip_userinfo(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(pos) = rest.find("://") {
        let (head, tail) = rest.split_at(pos + 3);
        out.push_str(head);
        // Fin de l'autorité : premier séparateur de chemin, d'espace ou de guillemet.
        let end = tail
            .find(|c: char| c == '/' || c.is_whitespace() || c == '\'' || c == '"' || c == '>')
            .unwrap_or(tail.len());
        let authority = &tail[..end];
        match authority.rfind('@') {
            Some(at) => out.push_str(&authority[at + 1..]),
            None => out.push_str(authority),
        }
        rest = &tail[end..];
    }
    out.push_str(rest);
    out
}

/// Masque le mot qui suit `marker` (insensible à la casse), ou toute la fin de la ligne
/// (`line` : valeur d'un en-tête).
fn mask_after(text: &str, marker: &str, line: bool) -> String {
    let lower = text.to_ascii_lowercase();
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    let mut search = 0;
    while let Some(found) = lower[search..].find(marker) {
        let start = search + found + marker.len();
        let skip = text[start..]
            .find(|c: char| !c.is_whitespace())
            .unwrap_or(text.len() - start);
        let value_start = start + skip;
        let value_end = text[value_start..]
            .find(|c: char| {
                if line {
                    c == '\n' || c == '\r'
                } else {
                    c.is_whitespace() || c == '"' || c == '\'' || c == ','
                }
            })
            .map(|i| value_start + i)
            .unwrap_or(text.len());
        if value_end > value_start {
            out.push_str(&text[last..value_start]);
            out.push_str("***");
            last = value_end;
        }
        search = value_end.max(start);
        if search >= text.len() {
            break;
        }
    }
    out.push_str(&text[last..]);
    out
}

/// Masque les jetons qui commencent par `prefix` (jusqu'au prochain séparateur).
fn mask_token(text: &str, prefix: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(pos) = rest.find(prefix) {
        let boundary = pos == 0 || !rest[..pos].ends_with(|c: char| c.is_ascii_alphanumeric());
        let after = &rest[pos..];
        let end = after
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))
            .unwrap_or(after.len());
        out.push_str(&rest[..pos]);
        if boundary && end > prefix.len() + 6 {
            out.push_str(prefix);
            out.push_str("***");
        } else {
            out.push_str(&after[..end]);
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nettoie_les_secrets() {
        assert_eq!(
            sanitize("fetch https://moi:ghp_abcdefghijklmnop@github.com/a/b.git a échoué"),
            "fetch https://github.com/a/b.git a échoué"
        );
        assert_eq!(
            sanitize("Authorization: Bearer abc.def.ghi\nsuite"),
            "Authorization: ***\nsuite"
        );
        assert_eq!(
            sanitize("en-tête bearer abc.def ok"),
            "en-tête bearer *** ok"
        );
        assert!(!sanitize("jeton glpat-AbCdEfGhIjKlMnOp refusé").contains("AbCdEf"));
        assert!(!sanitize("token=ghp_1234567890abcdefXYZ").contains("1234567890"));
        assert!(!sanitize("x-api-key: sk-ant-api03-AbCdEf\nsuite").contains("AbCdEf"));
        assert!(!sanitize("PRIVATE-TOKEN: AbCdEfGhIj").contains("AbCdEf"));
        assert!(!sanitize("clé sk-ant-api03-ZyXwVu refusée").contains("ZyXwVu"));
        assert!(!sanitize("key=AIzaSyAbCdEfGhIj").contains("AbCdEf"));
        assert_eq!(sanitize("ssh://git@host:22/x"), "ssh://host:22/x");
        assert_eq!(sanitize("rien à cacher"), "rien à cacher");
    }

    #[test]
    fn limite_les_entrees_de_l_interface() {
        let limiter = FrontLimiter::default();
        let now = Instant::now();
        for _ in 0..FRONT_PER_MINUTE {
            assert_eq!(limiter.admit(now), Some(0));
        }
        assert_eq!(limiter.admit(now), None);
        assert_eq!(limiter.admit(now), None);
        assert_eq!(limiter.admit(now + Duration::from_secs(61)), Some(2));
    }
}
