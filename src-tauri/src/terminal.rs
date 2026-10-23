//! Terminal ouvert dans le dossier d'un dépôt : Windows Terminal ou PowerShell (élevé à la
//! demande, par l'invite UAC), Terminal.app sur macOS, le terminal trouvé sous Linux, ou la
//! commande choisie dans les réglages (`{path}` y est remplacé par le dossier).

use std::path::{Path, PathBuf};
use std::process::Command;

use base64::Engine;
use gitsune_core::{err, Error};

/// Programme à lancer et ses arguments (dans le dossier du dépôt).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    pub program: String,
    pub args: Vec<String>,
    /// Lanceur invisible (élévation par PowerShell) plutôt qu'une nouvelle console.
    pub hidden: bool,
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
        hidden: false,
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
        hidden: false,
    })
}

/// Chaîne PowerShell littérale (entre apostrophes).
fn ps_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// Script PowerShell encodé pour `-EncodedCommand` (UTF-16 LE en base64) : aucun souci de
/// guillemets, quel que soit le chemin.
fn encoded(script: &str) -> String {
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// Élévation sous Windows : PowerShell invisible qui relance `program` avec l'invite UAC.
fn elevated(program: &str, args: &str) -> Launch {
    let script = format!(
        "Start-Process -FilePath {} -ArgumentList {} -Verb RunAs",
        ps_quote(program),
        ps_quote(args)
    );
    Launch {
        program: "powershell.exe".into(),
        args: vec![
            "-NoProfile".into(),
            "-WindowStyle".into(),
            "Hidden".into(),
            "-EncodedCommand".into(),
            encoded(&script),
        ],
        hidden: true,
    }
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
                    let script = format!("Set-Location -LiteralPath {}", ps_quote(path));
                    let args = vec!["-NoExit".into(), "-EncodedCommand".into(), encoded(&script)];
                    (shell.into(), args)
                }
            };
            Some(if admin {
                // Un processus élevé ne reçoit pas le dossier courant : il est dans les
                // arguments (wt -d, Set-Location, ou {path} de la commande des réglages).
                let line = args
                    .iter()
                    .map(|a| {
                        if a.contains(' ') {
                            format!("\"{a}\"")
                        } else {
                            a.clone()
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" ");
                elevated(&program, &line)
            } else {
                Launch {
                    program,
                    args,
                    hidden: false,
                }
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
                            hidden: false,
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
    let mut cmd = Command::new(&launch.program);
    cmd.args(&launch.args).current_dir(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Nouvelle console pour un shell (Gitsune n'en a pas) ; rien de visible pour le
        // lanceur de l'élévation.
        cmd.creation_flags(if launch.hidden {
            0x0800_0000 // CREATE_NO_WINDOW
        } else {
            0x0000_0010 // CREATE_NEW_CONSOLE
        });
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| err!(CommandFailed, launch.program.clone()).detail(e.to_string()))?;
    log::info!(
        "terminal ouvert ({}{})",
        launch.program,
        if admin { ", administrateur" } else { "" }
    );
    // Le terminal vit sa vie : on attend sa fin ailleurs (pas de processus zombie).
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn decode(b64: &str) -> String {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .unwrap();
        let units: Vec<u16> = bytes
            .chunks(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16(&units).unwrap()
    }

    #[test]
    fn windows() {
        let path = r"C:\Dépôts\l'outil";
        let wt = |n: &str| n == "wt.exe";
        assert_eq!(
            plan(Os::Windows, path, false, "", None, &wt),
            Some(launch("wt.exe", &["-d", path]))
        );
        // Sans Windows Terminal : PowerShell placé dans le dossier.
        let ps = plan(Os::Windows, path, false, "", None, &|_| false).unwrap();
        assert_eq!(ps.program, "powershell.exe");
        assert_eq!(
            decode(&ps.args[2]),
            r"Set-Location -LiteralPath 'C:\Dépôts\l''outil'"
        );
        // Administrateur : relancé par Start-Process -Verb RunAs, dossier dans les arguments.
        let admin = plan(Os::Windows, r"C:\Mes dépôts\a", true, "", None, &wt).unwrap();
        assert!(admin.hidden);
        assert_eq!(
            decode(admin.args.last().unwrap()),
            r#"Start-Process -FilePath 'wt.exe' -ArgumentList '-d "C:\Mes dépôts\a"' -Verb RunAs"#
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
