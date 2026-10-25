//! Terminal ouvert dans le dossier d'un dépôt : Windows Terminal ou PowerShell (élevé à la
//! demande, par l'invite UAC), Terminal.app sur macOS, le terminal trouvé sous Linux, ou la
//! commande choisie dans les réglages (`{path}` y est remplacé par le dossier).
//!
//! Élévation sous Windows : `ShellExecuteExW` avec le verbe `runas`, directement. Pas de
//! PowerShell caché avec un script encodé (`-WindowStyle Hidden -EncodedCommand`) : c'est la
//! signature d'un logiciel malveillant, que les antivirus bloquent (Kaspersky :
//! « PDM:Trojan.Win32.Generic »).

use std::path::{Path, PathBuf};
use std::process::Command;

use gitsune_core::{err, Error};

/// Programme à lancer et ses arguments (dans le dossier du dépôt).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    pub program: String,
    pub args: Vec<String>,
    /// Windows : lancé en administrateur (invite UAC), par `ShellExecuteExW`.
    pub elevated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Os {
    Windows,
    Mac,
    Linux,
}

const CURRENT: Os = if cfg!(windows) {
    Os::Windows
} else if cfg!(target_os = "macos") {
    Os::Mac
} else {
    Os::Linux
};

fn launch(program: &str, args: &[&str]) -> Launch {
    Launch {
        program: program.into(),
        args: args.iter().map(|a| a.to_string()).collect(),
        elevated: false,
    }
}

/// Commande des réglages : mots séparés par des espaces, guillemets doubles pour un mot qui
/// en contient ; `{path}` est remplacé par le dossier du dépôt.
fn custom(template: &str, path: &str) -> Option<Launch> {
    let mut words: Vec<String> = Vec::new();
    let (mut word, mut quoted, mut started) = (String::new(), false, false);
    for c in template.trim().chars() {
        match c {
            '"' => {
                quoted = !quoted;
                started = true;
            }
            c if c.is_whitespace() && !quoted => {
                if started {
                    words.push(std::mem::take(&mut word));
                    started = false;
                }
            }
            c => {
                word.push(c);
                started = true;
            }
        }
    }
    if started {
        words.push(word);
    }
    let mut words = words.into_iter().map(|w| w.replace("{path}", path));
    let program = words.next()?;
    Some(Launch {
        program,
        args: words.collect(),
        elevated: false,
    })
}

/// Chaîne PowerShell littérale (entre apostrophes).
fn ps_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// Argument d'une ligne de commande Windows, selon les règles de `CommandLineToArgvW` :
/// entre guillemets s'il est vide ou contient une espace ou un guillemet ; les barres
/// obliques inverses qui précèdent un guillemet (fermant compris) sont doublées.
#[cfg_attr(not(windows), allow(dead_code))] // utilisé sous Windows et par les tests
fn quote_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '"']) {
        return arg.into();
    }
    let mut out = String::from('"');
    let mut slashes = 0;
    for c in arg.chars() {
        if c == '\\' {
            slashes += 1;
            continue;
        }
        let repeat = if c == '"' { slashes * 2 + 1 } else { slashes };
        out.push_str(&"\\".repeat(repeat));
        out.push(c);
        slashes = 0;
    }
    out.push_str(&"\\".repeat(slashes * 2));
    out.push('"');
    out
}

/// Ligne d'arguments Windows (`lpParameters` de `ShellExecuteExW`).
#[cfg_attr(not(windows), allow(dead_code))] // utilisé sous Windows et par les tests
pub fn command_line(args: &[String]) -> String {
    args.iter()
        .map(|a| quote_arg(a))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Terminaux Linux connus et leur option de dossier (vide : le dossier courant suffit).
const LINUX: &[(&str, &[&str])] = &[
    ("x-terminal-emulator", &[]),
    ("gnome-terminal", &["--working-directory={path}"]),
    ("konsole", &["--workdir", "{path}"]),
    ("xfce4-terminal", &["--working-directory", "{path}"]),
    ("kgx", &["--working-directory", "{path}"]),
    ("tilix", &["--working-directory", "{path}"]),
    ("terminator", &["--working-directory={path}"]),
    ("kitty", &["--directory", "{path}"]),
    ("alacritty", &["--working-directory", "{path}"]),
    ("wezterm", &["start", "--cwd", "{path}"]),
    ("foot", &["--working-directory={path}"]),
    ("xterm", &[]),
];

/// Ce qu'il faut lancer, selon le système, le réglage et les programmes présents (`has`).
/// `admin` n'a de sens que sous Windows (ailleurs : `sudo` dans le terminal).
pub fn plan(
    os: Os,
    path: &str,
    admin: bool,
    command: &str,
    env_terminal: Option<&str>,
    has: &dyn Fn(&str) -> bool,
) -> Option<Launch> {
    let configured = custom(command, path);
    match os {
        Os::Windows => {
            let (program, args) = match &configured {
                Some(c) => (c.program.clone(), c.args.clone()),
                None if has("wt.exe") => ("wt.exe".into(), vec!["-d".into(), path.into()]),
                None => {
                    let shell = if has("pwsh.exe") {
                        "pwsh.exe"
                    } else {
                        "powershell.exe"
                    };
                    // Le dossier courant du processus suffit ; un processus élevé, lui, ne
                    // le reçoit pas : il change de dossier lui-même (commande en clair).
                    let mut args = vec!["-NoExit".to_string()];
                    if admin {
                        args.push("-Command".into());
                        args.push(format!("Set-Location -LiteralPath {}", ps_quote(path)));
                    }
                    (shell.into(), args)
                }
            };
            // Élevé : le dossier est dans les arguments (wt -d, Set-Location, ou {path} de
            // la commande des réglages).
            Some(Launch {
                program,
                args,
                elevated: admin,
            })
        }
        Os::Mac => configured.or_else(|| Some(launch("open", &["-a", "Terminal", path]))),
        Os::Linux => configured
            .or_else(|| {
                env_terminal
                    .filter(|t| !t.trim().is_empty())
                    .and_then(|t| custom(t, path))
            })
            .or_else(|| {
                LINUX
                    .iter()
                    .find(|(name, _)| has(name))
                    .map(|(name, args)| {
                        let args: Vec<String> =
                            args.iter().map(|a| a.replace("{path}", path)).collect();
                        Launch {
                            program: name.to_string(),
                            args,
                            elevated: false,
                        }
                    })
            }),
    }
}

fn in_path(name: &str) -> bool {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    // Alias d'exécution des applications du Store (wt.exe), parfois absent du PATH hérité.
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join("Microsoft").join("WindowsApps"));
    }
    dirs.iter().any(|d| d.join(name).is_file())
}

/// Ouvre un terminal dans `path` (dossier du dépôt).
pub fn open(path: &str, admin: bool, command: &str) -> Result<(), Error> {
    if !Path::new(path).is_dir() {
        return Err(err!(CommandFailed, path));
    }
    let env_terminal = std::env::var("TERMINAL").ok();
    let launch = plan(
        CURRENT,
        path,
        admin && CURRENT == Os::Windows,
        command,
        env_terminal.as_deref(),
        &in_path,
    )
    .ok_or_else(|| err!(TerminalNotFound))?;
    #[cfg(windows)]
    if launch.elevated {
        run_elevated(&launch, path)?;
        log::info!("terminal ouvert ({}, administrateur)", launch.program);
        return Ok(());
    }
    spawn(&launch, path)
}

/// Lance le terminal `launch` dans `path`, sans l'attendre.
fn spawn(launch: &Launch, path: &str) -> Result<(), Error> {
    let mut cmd = Command::new(&launch.program);
    cmd.args(&launch.args).current_dir(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Nouvelle console pour un shell (Gitsune n'en a pas).
        cmd.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| err!(CommandFailed, launch.program.clone()).detail(e.to_string()))?;
    log::info!("terminal ouvert ({})", launch.program);
    // Le terminal vit sa vie : on attend sa fin ailleurs (pas de processus zombie).
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Option « exécuter ce programme » de chaque terminal Linux connu.
const LINUX_EXEC: &[(&str, &[&str])] = &[
    ("x-terminal-emulator", &["-e"]),
    ("gnome-terminal", &["--"]),
    ("konsole", &["-e"]),
    ("xfce4-terminal", &["-x"]),
    ("kgx", &["--"]),
    ("tilix", &["-e"]),
    ("terminator", &["-x"]),
    ("kitty", &[]),
    ("alacritty", &["-e"]),
    ("wezterm", &["start", "--"]),
    ("foot", &[]),
    ("xterm", &["-e"]),
];

/// Script à exécuter dans un terminal visible : un script `sh` (macOS, Linux ; fichier
/// `.command` exécutable sous macOS) ou une commande PowerShell (Windows).
pub enum Script {
    Unix(std::path::PathBuf),
    PowerShell(String),
}

/// Terminal qui exécute `script`.
pub fn script_plan(os: Os, script: &Script, has: &dyn Fn(&str) -> bool) -> Option<Launch> {
    match (os, script) {
        (Os::Windows, Script::PowerShell(command)) => {
            let shell = if has("pwsh.exe") {
                "pwsh.exe"
            } else {
                "powershell.exe"
            };
            Some(launch(shell, &["-NoExit", "-Command", command]))
        }
        (Os::Mac, Script::Unix(file)) => {
            Some(launch("open", &["-a", "Terminal", &file.to_string_lossy()]))
        }
        (Os::Linux, Script::Unix(file)) => {
            LINUX_EXEC
                .iter()
                .find(|(name, _)| has(name))
                .map(|(name, exec)| {
                    let mut args: Vec<&str> = exec.to_vec();
                    let file = file.to_string_lossy();
                    args.extend(["sh", &file]);
                    launch(name, &args)
                })
        }
        _ => None,
    }
}

/// Ouvre un terminal dans `path` qui exécute `script`.
pub fn run_script(path: &str, script: &Script) -> Result<(), Error> {
    let launch = script_plan(CURRENT, script, &in_path).ok_or_else(|| err!(TerminalNotFound))?;
    spawn(&launch, path)
}

/// Système courant (scripts à écrire pour lui).
pub fn current_os() -> Os {
    CURRENT
}

/// Lance `launch` en administrateur : `ShellExecuteExW` avec le verbe `runas` (invite UAC),
/// comme « Exécuter en tant qu'administrateur » dans l'Explorateur. Refuser l'invite n'est
/// pas une erreur.
#[cfg(windows)]
fn run_elevated(launch: &Launch, path: &str) -> Result<(), Error> {
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_CANCELLED};
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    let (verb, file) = (wide("runas"), wide(&launch.program));
    let (params, dir) = (wide(&command_line(&launch.args)), wide(path));
    // Fil à part, initialisé pour COM comme le demande ShellExecuteEx (celui de la commande
    // peut l'être autrement).
    let error = std::thread::spawn(move || unsafe {
        let com = CoInitializeEx(
            std::ptr::null(),
            (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32,
        );
        let mut info: SHELLEXECUTEINFOW = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = params.as_ptr();
        info.lpDirectory = dir.as_ptr();
        info.nShow = SW_SHOWNORMAL;
        let error = if ShellExecuteExW(&mut info) != 0 {
            0
        } else {
            GetLastError()
        };
        if com >= 0 {
            CoUninitialize();
        }
        error
    })
    .join()
    .map_err(|_| err!(Task))?;
    match error {
        0 | ERROR_CANCELLED => Ok(()),
        code => Err(err!(CommandFailed, launch.program.clone())
            .detail(std::io::Error::from_raw_os_error(code as i32))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows() {
        let path = r"C:\Dépôts\l'outil";
        let wt = |n: &str| n == "wt.exe";
        assert_eq!(
            plan(Os::Windows, path, false, "", None, &wt),
            Some(launch("wt.exe", &["-d", path]))
        );
        // Sans Windows Terminal : PowerShell, lancé dans le dossier (aucun script encodé).
        assert_eq!(
            plan(Os::Windows, path, false, "", None, &|_| false),
            Some(launch("powershell.exe", &["-NoExit"]))
        );
        // Administrateur : élevé directement (ShellExecuteExW), dossier dans les arguments.
        let admin = plan(Os::Windows, r"C:\Mes dépôts\a", true, "", None, &wt).unwrap();
        assert!(admin.elevated);
        assert_eq!(admin.program, "wt.exe");
        assert_eq!(command_line(&admin.args), r#"-d "C:\Mes dépôts\a""#);
        let ps = plan(Os::Windows, path, true, "", None, &|n| n == "pwsh.exe").unwrap();
        assert_eq!((ps.program.as_str(), ps.elevated), ("pwsh.exe", true));
        assert_eq!(
            command_line(&ps.args),
            r#"-NoExit -Command "Set-Location -LiteralPath 'C:\Dépôts\l''outil'""#
        );
        // Commande des réglages (Git Bash).
        let bash = plan(
            Os::Windows,
            r"C:\a b",
            false,
            r#""C:\Program Files\Git\git-bash.exe" --cd={path}"#,
            None,
            &wt,
        );
        assert_eq!(
            bash,
            Some(launch(
                r"C:\Program Files\Git\git-bash.exe",
                &[r"--cd=C:\a b"]
            ))
        );
    }

    #[test]
    fn ligne_de_commande() {
        let line =
            |args: &[&str]| command_line(&args.iter().map(|a| a.to_string()).collect::<Vec<_>>());
        assert_eq!(line(&["-d", r"C:\a"]), r"-d C:\a");
        assert_eq!(line(&["", "a b"]), r#""" "a b""#);
        // Barres obliques inverses avant le guillemet fermant (racine d'un lecteur) doublées.
        assert_eq!(line(&[r"C:\Mes dépôts\"]), r#""C:\Mes dépôts\\""#);
        assert_eq!(line(&[r#"dit "oui""#]), r#""dit \"oui\"""#);
        assert_eq!(line(&[r#"a\"b c"#]), r#""a\\\"b c""#);
    }

    #[test]
    fn mac_et_linux() {
        assert_eq!(
            plan(Os::Mac, "/a b", false, "", None, &|_| false),
            Some(launch("open", &["-a", "Terminal", "/a b"]))
        );
        assert_eq!(
            plan(Os::Mac, "/a", false, "open -a iTerm {path}", None, &|_| {
                false
            }),
            Some(launch("open", &["-a", "iTerm", "/a"]))
        );
        let konsole = |n: &str| n == "konsole" || n == "xterm";
        assert_eq!(
            plan(Os::Linux, "/a", false, "", None, &konsole),
            Some(launch("konsole", &["--workdir", "/a"]))
        );
        assert_eq!(
            plan(Os::Linux, "/a", false, "", Some("kitty"), &konsole),
            Some(launch("kitty", &[]))
        );
        assert_eq!(plan(Os::Linux, "/a", false, "", None, &|_| false), None);
    }

    /// Lancement réel avec une commande des réglages : le dossier remplace {path}.
    #[cfg(unix)]
    #[test]
    fn lancement() {
        let dir = std::env::temp_dir().join(format!("gitsune terminal {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().into_owned();
        open(&path, false, "touch \"{path}/ouvert\"").unwrap();
        let file = dir.join("ouvert");
        for _ in 0..50 {
            if file.exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(file.exists());
        assert!(open("/dossier/absent", false, "true").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
