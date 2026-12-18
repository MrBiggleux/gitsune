//! PATH de l'utilisateur pour les programmes lancés par Gitsune (hooks, Git externe).
//!
//! Une application ouverte depuis le Dock ou le Finder (macOS), ou depuis un lanceur de
//! bureau (Linux), ne reçoit pas le PATH du shell de connexion : seulement
//! `/usr/bin:/bin:/usr/sbin:/sbin`. Les hooks (husky, lint-staged, pre-commit, Husky.Net…)
//! ne trouvent alors ni `node`, ni `npx`, ni `python`, ni `dotnet`, et refusent le commit,
//! alors que Fork, un IDE ou un terminal les trouvent. On lit donc une fois le PATH du shell
//! de connexion de l'utilisateur (comme VS Code ou Fork), complété des dossiers habituels.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

/// Dossiers lus une fois, sans le PATH courant : ceux du shell de connexion, puis les
/// dossiers habituels (gardés seulement s'ils existent).
struct Extra {
    login: Vec<PathBuf>,
    usual: Vec<PathBuf>,
}

static EXTRA: OnceLock<Extra> = OnceLock::new();

/// Délai maximal accordé au shell de connexion (un `.zshrc` lent ne bloque pas le commit).
const SHELL_TIMEOUT: Duration = Duration::from_secs(5);

/// Lit l'environnement de l'utilisateur en tâche de fond, au démarrage : le premier commit
/// avec hooks n'attend pas le shell de connexion.
pub fn warm() {
    std::thread::spawn(|| {
        extra();
    });
}

fn extra() -> &'static Extra {
    EXTRA.get_or_init(|| Extra {
        login: login_shell_path().unwrap_or_default(),
        usual: usual_dirs(),
    })
}

/// PATH pour un programme lancé par Gitsune : `front` en tête, puis le PATH du shell de
/// connexion, celui de Gitsune et les dossiers habituels qui existent (sans doublon).
pub fn path_with(front: &[PathBuf]) -> Option<OsString> {
    let current: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    let extra = extra();
    std::env::join_paths(merge(front, &extra.login, &current, &extra.usual)).ok()
}

/// Concatène les listes dans l'ordre (le shell de connexion d'abord : l'ordre que voit
/// l'utilisateur dans son terminal), sans doublon ni dossier vide ; les dossiers habituels
/// ne sont gardés que s'ils existent.
fn merge(
    front: &[PathBuf],
    login: &[PathBuf],
    current: &[PathBuf],
    usual: &[PathBuf],
) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |dir: &PathBuf, check: bool| {
        if dir.as_os_str().is_empty() || out.contains(dir) || (check && !dir.is_dir()) {
            return;
        }
        out.push(dir.clone());
    };
    for dir in front.iter().chain(login).chain(current) {
        push(dir, false);
    }
    for dir in usual {
        push(dir, true);
    }
    out
}

/// Dossiers où s'installent souvent les outils appelés par les hooks.
fn usual_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            dirs.push(Path::new(&appdata).join("npm"));
        }
        for var in ["ProgramFiles", "ProgramW6432"] {
            if let Some(dir) = std::env::var_os(var) {
                dirs.push(Path::new(&dir).join("nodejs"));
                dirs.push(Path::new(&dir).join("dotnet"));
            }
        }
        if let Some(home) = &home {
            dirs.push(home.join(".dotnet").join("tools"));
            dirs.push(home.join(".cargo").join("bin"));
        }
        return dirs;
    }
    // macOS : équivalent de `path_helper` (/etc/paths, /etc/paths.d : dotnet, TeX…).
    if cfg!(target_os = "macos") {
        let mut files = vec![PathBuf::from("/etc/paths")];
        if let Ok(entries) = std::fs::read_dir("/etc/paths.d") {
            let mut more: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
            more.sort();
            files.extend(more);
        }
        for file in files {
            if let Ok(text) = std::fs::read_to_string(file) {
                dirs.extend(
                    text.lines()
                        .map(str::trim)
                        .filter(|l| !l.is_empty() && !l.starts_with('#'))
                        .map(PathBuf::from),
                );
            }
        }
    }
    for dir in [
        "/opt/homebrew/bin",
        "/opt/homebrew/sbin",
        "/usr/local/bin",
        "/usr/local/sbin",
        "/usr/local/share/dotnet",
    ] {
        dirs.push(PathBuf::from(dir));
    }
    if let Some(home) = &home {
        for dir in [
            ".local/bin",
            ".cargo/bin",
            ".dotnet/tools",
            ".volta/bin",
            ".bun/bin",
            ".deno/bin",
            ".pyenv/shims",
            ".rbenv/shims",
            ".asdf/shims",
            ".local/share/mise/shims",
            ".local/share/pnpm",
            "Library/pnpm",
        ] {
            dirs.push(home.join(dir));
        }
    }
    dirs
}

/// PATH du shell de connexion interactif de l'utilisateur (`$SHELL -i -l -c env`), qui charge
/// `.zprofile`, `.zshrc`, `.bash_profile`… (nvm, pyenv, Homebrew). Rien sous Windows, où les
/// applications reçoivent déjà le PATH complet, ni pendant les tests.
fn login_shell_path() -> Option<Vec<PathBuf>> {
    if cfg!(windows) || cfg!(test) || std::env::var_os("GITSUNE_NO_LOGIN_SHELL").is_some() {
        return None;
    }
    let shell = std::env::var_os("SHELL")
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            ["/bin/zsh", "/bin/bash"]
                .iter()
                .map(PathBuf::from)
                .find(|p| p.is_file())
        })?;
    const MARK: &str = "__GITSUNE_ENV__";
    let mut child = Command::new(&shell)
        .args([
            "-i",
            "-l",
            "-c",
            &format!("echo {MARK}; /usr/bin/env; echo {MARK}"),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    // Lecture dans un fil : un programme lancé par le `.zshrc` peut garder la sortie ouverte
    // après la fin du shell ; on n'attend jamais plus que le délai.
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        use std::io::Read;
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);
        let _ = tx.send(text);
    });
    let deadline = Instant::now() + SHELL_TIMEOUT;
    let text = loop {
        if let Ok(text) = rx.try_recv() {
            break Some(text);
        }
        if Instant::now() >= deadline {
            break None;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    let _ = child.kill();
    let _ = child.wait();
    parse_path(&text?, MARK)
}

/// Valeur de `PATH=` entre les deux marqueurs (le `.zshrc` peut écrire avant et après).
fn parse_path(text: &str, mark: &str) -> Option<Vec<PathBuf>> {
    let start = text.find(mark)? + mark.len();
    let end = start + text[start..].find(mark)?;
    let value = text[start..end]
        .lines()
        .find_map(|l| l.strip_prefix("PATH="))?
        .trim();
    let dirs: Vec<PathBuf> = std::env::split_paths(value)
        .filter(|p| !p.as_os_str().is_empty())
        .collect();
    (!dirs.is_empty()).then_some(dirs)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Shell de connexion : lu sous macOS et Linux seulement (PATH séparé par `:`).
    #[cfg(unix)]
    #[test]
    fn parse_path_reads_between_marks() {
        let text =
            "bienvenue\nPATH=/faux\n__M__\nHOME=/u\nPATH=/opt/homebrew/bin:/usr/bin\n__M__\n";
        assert_eq!(
            parse_path(text, "__M__"),
            Some(vec![
                PathBuf::from("/opt/homebrew/bin"),
                PathBuf::from("/usr/bin")
            ])
        );
        assert_eq!(parse_path("PATH=/a\n", "__M__"), None);
    }

    #[test]
    fn merge_keeps_order_without_duplicates() {
        let front = vec![PathBuf::from("/git")];
        let login = vec![PathBuf::from("/opt/tools"), PathBuf::from("/usr/bin")];
        let current = vec![PathBuf::from("/usr/bin"), PathBuf::from("/git")];
        let usual = vec![PathBuf::from("/n/existe/pas")];
        let merged = merge(&front, &login, &current, &usual);
        assert_eq!(
            merged,
            vec![
                PathBuf::from("/git"),
                PathBuf::from("/opt/tools"),
                PathBuf::from("/usr/bin")
            ]
        );
    }
}
