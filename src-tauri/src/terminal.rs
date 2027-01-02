//! Terminal ouvert dans le dossier d'un dépôt : Windows Terminal ou PowerShell (élevé à la
//! demande, par l'invite UAC), Terminal.app sur macOS, le terminal trouvé sous Linux, ou la
//! commande choisie dans les réglages (`{path}` y est remplacé par le dossier).
//!
//! Profils : terminaux et shells installés (PowerShell 7, Windows PowerShell, invite de
//! commandes, Git Bash, WSL, environnements de développement de Visual Studio trouvés par
//! vswhere, iTerm, terminaux Linux), pour ouvrir l'un d'eux ou y exécuter un script
//! (scripts de package.json, commandes personnalisées : `scripts.rs`).
//!
//! Élévation sous Windows : `ShellExecuteExW` avec le verbe `runas`, directement. Pas de
//! PowerShell caché avec un script encodé (`-WindowStyle Hidden -EncodedCommand`) : c'est la
//! signature d'un logiciel malveillant, que les antivirus bloquent (Kaspersky :
//! « PDM:Trojan.Win32.Generic »).

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

use gitsune_core::{bail, err, Error};
use serde::{Deserialize, Serialize};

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

/// Apostrophes que PowerShell lit toutes comme la fin d'une chaîne littérale : la droite et
/// les typographiques (U+2018, U+2019, U+201A, U+201B).
const PS_QUOTES: [char; 5] = ['\'', '\u{2018}', '\u{2019}', '\u{201A}', '\u{201B}'];

/// Chaîne PowerShell littérale (entre apostrophes) : chaque apostrophe est doublée, les
/// typographiques comprises (un dossier nommé `a’;calc;‘` fermerait sinon la chaîne).
pub(crate) fn ps_quote(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('\'');
    for c in text.chars() {
        out.push(c);
        if PS_QUOTES.contains(&c) {
            out.push(c);
        }
    }
    out.push('\'');
    out
}

/// Dossier passé à Windows Terminal (`wt -d`) : `;` y sépare deux commandes (un dossier
/// `x;calc` ouvrirait un second onglet sur `calc`), `\;` le donne tel quel.
fn wt_dir(path: &str) -> String {
    path.replace(';', "\\;")
}

/// Texte entre apostrophes pour `sh`.
pub(crate) fn sh_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// Texte entre guillemets pour un script `cmd` (`%` doublé : pas de variable).
pub(crate) fn batch_quote(text: &str) -> String {
    format!("\"{}\"", text.replace('%', "%%"))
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
                None if has("wt.exe") => ("wt.exe".into(), vec!["-d".into(), wt_dir(path)]),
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

/// Ouvre un terminal dans `path` (dossier du dépôt) : celui du profil `profile`, sinon le
/// terminal par défaut (commande des réglages, ou celui du système).
pub fn open(path: &str, admin: bool, command: &str, profile: Option<&str>) -> Result<(), Error> {
    if !Path::new(path).is_dir() {
        return Err(err!(CommandFailed, path));
    }
    if let Some(id) = profile.filter(|p| !p.is_empty()) {
        let profile = find_profile(id)?;
        let plan = open_profile(
            CURRENT,
            &profile,
            path,
            admin && CURRENT == Os::Windows,
            &in_path,
        );
        return execute(plan, path);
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

/* ── Profils : terminaux et shells installés ─────────────────────────────────── */

/// Shell d'un profil : dit comment y exécuter un script.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Shell {
    Powershell,
    Cmd,
    Posix,
    /// Terminal seulement, sans script (Windows Terminal, Git Bash, WSL).
    None,
}

/// Sorte de terminal (son libellé est traduit par l'interface).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Tool {
    WindowsTerminal,
    Pwsh,
    WindowsPowershell,
    Cmd,
    GitBash,
    Wsl,
    VsPowershell,
    VsCmd,
    MacTerminal,
    Iterm,
    Linux,
}

/// Terminal ou shell installé, proposé à côté du terminal par défaut.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProfile {
    /// Identifiant stable (`pwsh`, `vs-powershell:<instance>`, `linux:konsole`…).
    pub id: String,
    pub tool: Tool,
    /// Précision : édition de Visual Studio, programme du terminal Linux.
    pub detail: Option<String>,
    pub shell: Shell,
    /// Fichier à lancer ou à charger : git-bash.exe, module DevShell, VsDevCmd.bat.
    #[serde(skip)]
    target: Option<PathBuf>,
}

/// Installation de Visual Studio (ou de ses Build Tools) trouvée par vswhere.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VsInstall {
    pub instance: String,
    pub name: String,
    /// Module de « Developer PowerShell ».
    pub dev_shell: Option<PathBuf>,
    /// Script de « Developer Command Prompt ».
    pub dev_cmd: Option<PathBuf>,
}

/// Ce qui est installé, lu une fois : programmes du PATH, Visual Studio, Git Bash, iTerm.
pub struct Installed<'a> {
    pub has: &'a dyn Fn(&str) -> bool,
    pub visual_studio: Vec<VsInstall>,
    pub git_bash: Option<PathBuf>,
    pub iterm: bool,
}

/// Profils proposés sur `os` d'après ce qui est installé.
pub fn detect(os: Os, installed: &Installed) -> Vec<TerminalProfile> {
    let has = installed.has;
    let mut out = Vec::new();
    let mut add = |id: String, tool, detail: Option<String>, shell, target: Option<PathBuf>| {
        out.push(TerminalProfile {
            id,
            tool,
            detail,
            shell,
            target,
        })
    };
    match os {
        Os::Windows => {
            if has("wt.exe") {
                add("wt".into(), Tool::WindowsTerminal, None, Shell::None, None);
            }
            if has("pwsh.exe") {
                add("pwsh".into(), Tool::Pwsh, None, Shell::Powershell, None);
            }
            add(
                "powershell".into(),
                Tool::WindowsPowershell,
                None,
                Shell::Powershell,
                None,
            );
            add("cmd".into(), Tool::Cmd, None, Shell::Cmd, None);
            if let Some(bash) = &installed.git_bash {
                add(
                    "git-bash".into(),
                    Tool::GitBash,
                    None,
                    Shell::None,
                    Some(bash.clone()),
                );
            }
            if has("wsl.exe") {
                add("wsl".into(), Tool::Wsl, None, Shell::None, None);
            }
            for vs in &installed.visual_studio {
                if let Some(dll) = &vs.dev_shell {
                    add(
                        format!("vs-powershell:{}", vs.instance),
                        Tool::VsPowershell,
                        Some(vs.name.clone()),
                        Shell::Powershell,
                        Some(dll.clone()),
                    );
                }
                if let Some(bat) = &vs.dev_cmd {
                    add(
                        format!("vs-cmd:{}", vs.instance),
                        Tool::VsCmd,
                        Some(vs.name.clone()),
                        Shell::Cmd,
                        Some(bat.clone()),
                    );
                }
            }
        }
        Os::Mac => {
            add(
                "terminal".into(),
                Tool::MacTerminal,
                None,
                Shell::Posix,
                None,
            );
            if installed.iterm {
                add("iterm".into(), Tool::Iterm, None, Shell::Posix, None);
            }
        }
        Os::Linux => {
            // `x-terminal-emulator` n'est qu'un alias (Debian) : le terminal par défaut.
            for (name, _) in LINUX.iter().filter(|(n, _)| *n != "x-terminal-emulator") {
                if has(name) {
                    add(
                        format!("linux:{name}"),
                        Tool::Linux,
                        Some(name.to_string()),
                        Shell::Posix,
                        None,
                    );
                }
            }
        }
    }
    out
}

/// Entrée de `vswhere -format json`.
#[cfg_attr(not(windows), allow(dead_code))] // utilisé sous Windows et par les tests
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VsWhere {
    instance_id: String,
    installation_path: PathBuf,
    #[serde(default)]
    display_name: Option<String>,
}

/// Installations de Visual Studio lues dans la sortie de vswhere (`exists` : fichier
/// présent ; une installation sans module ni script de développement ne donne rien).
#[cfg_attr(not(windows), allow(dead_code))] // utilisé sous Windows et par les tests
pub fn parse_vswhere(json: &str, exists: &dyn Fn(&Path) -> bool) -> Vec<VsInstall> {
    let list: Vec<VsWhere> = serde_json::from_str(json).unwrap_or_default();
    list.into_iter()
        // Identifiant hexadécimal : jamais de quoi sortir d'une chaîne PowerShell.
        .filter(|vs| {
            !vs.instance_id.is_empty() && vs.instance_id.chars().all(|c| c.is_ascii_alphanumeric())
        })
        .map(|vs| {
            let tools = vs.installation_path.join("Common7").join("Tools");
            let dev_shell = tools.join("Microsoft.VisualStudio.DevShell.dll");
            let dev_cmd = tools.join("VsDevCmd.bat");
            let name = vs
                .display_name
                .filter(|n| !n.trim().is_empty())
                // Sans nom : le dernier dossier (`\` aussi : chemin Windows lu partout).
                .or_else(|| {
                    let path = vs.installation_path.to_string_lossy().into_owned();
                    path.rsplit(['\\', '/'])
                        .find(|n| !n.is_empty())
                        .map(str::to_string)
                })
                .unwrap_or_else(|| "Visual Studio".into());
            VsInstall {
                instance: vs.instance_id,
                name,
                dev_shell: exists(&dev_shell).then_some(dev_shell),
                dev_cmd: exists(&dev_cmd).then_some(dev_cmd),
            }
        })
        .filter(|vs| vs.dev_shell.is_some() || vs.dev_cmd.is_some())
        .collect()
}

/// Installations de Visual Studio (vswhere, livré avec l'installateur de Visual Studio),
/// de la plus récente à la plus ancienne.
#[cfg(windows)]
fn visual_studio() -> Vec<VsInstall> {
    use std::os::windows::process::CommandExt;
    let Some(base) = std::env::var_os("ProgramFiles(x86)") else {
        return Vec::new();
    };
    let vswhere = Path::new(&base)
        .join("Microsoft Visual Studio")
        .join("Installer")
        .join("vswhere.exe");
    if !vswhere.is_file() {
        return Vec::new();
    }
    let output = Command::new(&vswhere)
        .args([
            "-all",
            "-prerelease",
            "-products",
            "*",
            "-sort",
            "-format",
            "json",
            "-utf8",
        ])
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .output();
    match output {
        Ok(out) if out.status.success() => {
            parse_vswhere(&String::from_utf8_lossy(&out.stdout), &|p| p.is_file())
        }
        Ok(out) => {
            log::warn!("vswhere : code {:?}", out.status.code());
            Vec::new()
        }
        Err(e) => {
            log::warn!("vswhere : {e}");
            Vec::new()
        }
    }
}

#[cfg(not(windows))]
fn visual_studio() -> Vec<VsInstall> {
    Vec::new()
}

/// Git Bash (Git for Windows) : à côté du `git.exe` du PATH, ou à l'emplacement habituel.
fn git_bash() -> Option<PathBuf> {
    if CURRENT != Os::Windows {
        return None;
    }
    let mut candidates = Vec::new();
    // git.exe du PATH : <Git>\cmd\git.exe ou <Git>\bin\git.exe.
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            if dir.join("git.exe").is_file() {
                if let Some(root) = dir.parent() {
                    candidates.push(root.join("git-bash.exe"));
                }
            }
        }
    }
    for var in ["ProgramFiles", "ProgramW6432"] {
        if let Some(dir) = std::env::var_os(var) {
            candidates.push(Path::new(&dir).join("Git").join("git-bash.exe"));
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        candidates.push(
            Path::new(&local)
                .join("Programs")
                .join("Git")
                .join("git-bash.exe"),
        );
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Profils détectés au premier appel puis gardés (vswhere prend quelques centaines de ms).
static PROFILES: OnceLock<Vec<TerminalProfile>> = OnceLock::new();

/// Terminaux et shells installés.
pub fn profiles() -> Vec<TerminalProfile> {
    PROFILES
        .get_or_init(|| {
            let installed = Installed {
                has: &in_path,
                visual_studio: visual_studio(),
                git_bash: git_bash(),
                iterm: CURRENT == Os::Mac && Path::new("/Applications/iTerm.app").exists(),
            };
            let found = detect(CURRENT, &installed);
            log::info!("{} profil(s) de terminal détecté(s)", found.len());
            found
        })
        .clone()
}

fn find_profile(id: &str) -> Result<TerminalProfile, Error> {
    profiles()
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| err!(TerminalNotFound))
}

/// Fichier à écrire avant le lancement (script `cmd` ou `sh`) : son chemin remplace
/// l'argument `FILE`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TempScript {
    pub extension: &'static str,
    pub content: String,
}

/// Lancement préparé : programme, et fichier de script éventuel.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub launch: Launch,
    pub file: Option<TempScript>,
}

/// Argument remplacé par le chemin du fichier de script écrit.
pub const FILE: &str = "\u{0}script";

fn simple(launch: Launch) -> Plan {
    Plan { launch, file: None }
}

/// Architecture des outils de Visual Studio à charger.
fn vs_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x64"
    }
}

/// Commande PowerShell : environnement de Visual Studio (profil « Developer PowerShell »),
/// dossier du dépôt, puis `body` (plusieurs lignes possibles).
pub fn ps_command(profile: Option<&TerminalProfile>, path: &str, body: &str) -> String {
    let mut text = String::new();
    if let Some(p) = profile.filter(|p| p.tool == Tool::VsPowershell) {
        if let (Some(dll), Some(instance)) = (&p.target, p.id.strip_prefix("vs-powershell:")) {
            text.push_str(&format!(
                "Import-Module {}; Enter-VsDevShell {} -SkipAutomaticLocation -DevCmdArguments '-arch={a} -host_arch={a}'; ",
                ps_quote(&dll.to_string_lossy()),
                ps_quote(instance),
                a = vs_arch(),
            ));
        }
    }
    text.push_str(&format!("Set-Location -LiteralPath {}", ps_quote(path)));
    if !body.trim().is_empty() {
        text.push('\n');
        text.push_str(body.trim_end());
    }
    text
}

/// Script `cmd` (lignes en CRLF) : environnement de Visual Studio (profil « Developer
/// Command Prompt »), dossier du dépôt, puis `body`. Lu en UTF-8 (`chcp 65001`) ; il
/// s'efface en sortant, la console reste ouverte (`cmd /k`).
pub fn cmd_script(profile: Option<&TerminalProfile>, path: &str, body: &str) -> String {
    let mut lines = vec!["@echo off".to_string(), "chcp 65001 >nul".to_string()];
    if let Some(bat) = profile
        .filter(|p| p.tool == Tool::VsCmd)
        .and_then(|p| p.target.as_ref())
    {
        lines.push(format!("call {}", batch_quote(&bat.to_string_lossy())));
    }
    lines.push(format!("cd /d {}", batch_quote(path)));
    lines.extend(body.trim_end().lines().map(str::to_string));
    lines.push("@echo on".into());
    // `(goto)` termine le script ; `del` (déjà lu) l'efface ensuite.
    lines.push("@(goto) 2>nul & del \"%~f0\"".into());
    lines.join("\r\n") + "\r\n"
}

/// Script `sh` (bash s'il est là) : il s'efface, va dans le dépôt, exécute `body`, puis
/// laisse un shell pour garder la fenêtre ouverte.
pub fn sh_script(path: &str, body: &str) -> String {
    format!(
        "#!/bin/bash\nrm -f \"$0\"\ncd {} || exit 1\n{}\nexec \"${{SHELL:-/bin/sh}}\"\n",
        sh_quote(path),
        body.trim_end(),
    )
}

/// Corps exécuté avec `sudo` (macOS, Linux) : le mot de passe est demandé dans le terminal.
/// `PATH` est gardé (Node, Cargo… installés pour l'utilisateur, absents du `secure_path` de
/// sudo) ; le shell est celui du script (bash s'il est là).
pub fn sudo_body(body: &str) -> String {
    format!(
        "sudo env \"PATH=$PATH\" \"${{BASH:-/bin/sh}}\" -c {}",
        sh_quote(body.trim_end())
    )
}

/// PowerShell par défaut : la version 7 si elle est installée.
fn default_powershell(has: &dyn Fn(&str) -> bool) -> &'static str {
    if has("pwsh.exe") {
        "pwsh.exe"
    } else {
        "powershell.exe"
    }
}

/// Shell où s'exécute un script : celui du profil, sinon PowerShell (Windows) ou `sh`.
pub fn shell_of(os: Os, profile: Option<&TerminalProfile>) -> Shell {
    profile.map(|p| p.shell).unwrap_or(if os == Os::Windows {
        Shell::Powershell
    } else {
        Shell::Posix
    })
}

/// Terminal qui exécute `body` dans `path`, avec le profil `profile` (sinon celui par
/// défaut pour les scripts) ; `None` : le profil n'exécute pas de script.
pub fn script_in(
    os: Os,
    profile: Option<&TerminalProfile>,
    path: &str,
    body: &str,
    has: &dyn Fn(&str) -> bool,
) -> Option<Plan> {
    let tool = profile.map(|p| p.tool);
    match shell_of(os, profile) {
        Shell::Powershell => {
            let program = match tool {
                Some(Tool::Pwsh) => "pwsh.exe",
                // Comme le raccourci de Visual Studio : Windows PowerShell.
                Some(Tool::WindowsPowershell | Tool::VsPowershell) => "powershell.exe",
                _ => default_powershell(has),
            };
            let command = ps_command(profile, path, body);
            Some(simple(launch(program, &["-NoExit", "-Command", &command])))
        }
        Shell::Cmd => Some(Plan {
            launch: launch("cmd.exe", &["/k", FILE]),
            file: Some(TempScript {
                extension: "cmd",
                content: cmd_script(profile, path, body),
            }),
        }),
        Shell::Posix => {
            let file = Some(TempScript {
                extension: if os == Os::Mac { "command" } else { "sh" },
                content: sh_script(path, body),
            });
            let launch = match os {
                Os::Mac if tool == Some(Tool::Iterm) => launch("open", &["-a", "iTerm", FILE]),
                Os::Mac => launch("open", &["-a", "Terminal", FILE]),
                _ => {
                    let wanted = profile.and_then(|p| p.detail.as_deref());
                    let (name, exec) = LINUX_EXEC
                        .iter()
                        .find(|(name, _)| wanted.map_or_else(|| has(name), |w| w == *name))?;
                    let interpreter = if has("bash") { "bash" } else { "sh" };
                    let mut args: Vec<&str> = exec.to_vec();
                    args.extend([interpreter, FILE]);
                    launch(name, &args)
                }
            };
            Some(Plan { launch, file })
        }
        Shell::None => None,
    }
}

/// Comme `script_in`, avec élévation (`admin`) : terminal lancé en administrateur sous
/// Windows (invite UAC ; le script va lui-même dans le dossier, un processus élevé ne reçoit
/// pas le dossier courant), `body` exécuté par `sudo` ailleurs.
pub fn script_as(
    os: Os,
    profile: Option<&TerminalProfile>,
    path: &str,
    body: &str,
    admin: bool,
    has: &dyn Fn(&str) -> bool,
) -> Option<Plan> {
    let sudo;
    let body = if admin && os != Os::Windows && shell_of(os, profile) == Shell::Posix {
        sudo = sudo_body(body);
        sudo.as_str()
    } else {
        body
    };
    let mut plan = script_in(os, profile, path, body, has)?;
    plan.launch.elevated = admin && os == Os::Windows;
    Some(plan)
}

/// Terminal du profil `profile` ouvert dans `path` (`admin` : élevé, Windows). Le dossier
/// est dans les arguments : un processus élevé ne reçoit pas le dossier courant.
pub fn open_profile(
    os: Os,
    profile: &TerminalProfile,
    path: &str,
    admin: bool,
    has: &dyn Fn(&str) -> bool,
) -> Plan {
    let mut plan = match profile.tool {
        Tool::WindowsTerminal => simple(launch("wt.exe", &["-d", &wt_dir(path)])),
        Tool::GitBash => {
            let program = profile
                .target
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| "git-bash.exe".into());
            simple(launch(&program, &[&format!("--cd={path}")]))
        }
        Tool::Wsl => simple(launch("wsl.exe", &["--cd", path])),
        Tool::MacTerminal => simple(launch("open", &["-a", "Terminal", path])),
        Tool::Iterm => simple(launch("open", &["-a", "iTerm", path])),
        Tool::Linux => {
            let name = profile.detail.as_deref().unwrap_or_default();
            let args = LINUX
                .iter()
                .find(|(n, _)| *n == name)
                .map(|(_, args)| args.iter().map(|a| a.replace("{path}", path)).collect())
                .unwrap_or_default();
            simple(Launch {
                program: name.into(),
                args,
                elevated: false,
            })
        }
        // PowerShell (Visual Studio compris), invite de commandes (celle de Visual Studio
        // comprise) : script vide. Le dossier n'est jamais un argument de `cmd /k` : `&` et
        // `%` d'un nom de dossier y seraient exécutés, le script le met entre guillemets.
        Tool::Pwsh | Tool::WindowsPowershell | Tool::VsPowershell | Tool::Cmd | Tool::VsCmd => {
            script_in(os, Some(profile), path, "", has)
                .unwrap_or_else(|| simple(launch(default_powershell(has), &["-NoExit"])))
        }
    };
    plan.launch.elevated = admin && os == Os::Windows;
    plan
}

/// Fichier temporaire au nom imprévisible, lisible de l'utilisateur seul (0600, 0700 pour
/// un script) ; le script l'efface lui-même.
fn temp_script(extension: &str, content: &str) -> Result<PathBuf, Error> {
    let (_, path) = tempfile::Builder::new()
        .prefix("gitsune-")
        .suffix(&format!(".{extension}"))
        .tempfile()?
        .keep()
        .map_err(|e| e.error)?;
    std::fs::write(&path, content)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(path)
}

/// Écrit le script du plan s'il y en a un, puis lance le terminal.
fn execute(plan: Plan, path: &str) -> Result<(), Error> {
    let mut launch = plan.launch;
    if let Some(file) = plan.file {
        let written = temp_script(file.extension, &file.content)?;
        let written = written.to_string_lossy();
        for arg in launch.args.iter_mut().filter(|a| *a == FILE) {
            *arg = written.to_string();
        }
    }
    #[cfg(windows)]
    if launch.elevated {
        run_elevated(&launch, path)?;
        log::info!("terminal ouvert ({}, administrateur)", launch.program);
        return Ok(());
    }
    spawn(&launch, path)
}

/// Ouvre un terminal dans `path` qui exécute le script que `body` écrit pour le shell du
/// profil (`profile` : identifiant, sinon le shell par défaut des scripts), en
/// administrateur si `admin` (invite UAC sous Windows, `sudo` ailleurs).
pub fn run_in(
    path: &str,
    profile: Option<&str>,
    admin: bool,
    body: impl FnOnce(Shell) -> Result<String, Error>,
) -> Result<(), Error> {
    if !Path::new(path).is_dir() {
        bail!(PathNotFound, path);
    }
    let profile = profile
        .filter(|p| !p.is_empty())
        .map(find_profile)
        .transpose()?;
    let text = body(shell_of(CURRENT, profile.as_ref()))?;
    let plan = script_as(CURRENT, profile.as_ref(), path, &text, admin, &in_path)
        .ok_or_else(|| err!(TerminalNotFound))?;
    execute(plan, path)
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
        // Apostrophes typographiques : doublées elles aussi (PowerShell les lit comme `'`).
        assert_eq!(
            ps_quote("a\u{2019};calc;\u{2018}"),
            "'a\u{2019}\u{2019};calc;\u{2018}\u{2018}'"
        );
        assert_eq!(
            ps_quote("l'un\u{201A}\u{201B}"),
            "'l''un\u{201A}\u{201A}\u{201B}\u{201B}'"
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

    fn installed<'a>(has: &'a dyn Fn(&str) -> bool) -> Installed<'a> {
        Installed {
            has,
            visual_studio: vec![VsInstall {
                instance: "a1b2c3".into(),
                name: "Visual Studio Professional 2026".into(),
                dev_shell: Some(PathBuf::from(
                    r"C:\VS\18\Common7\Tools\Microsoft.VisualStudio.DevShell.dll",
                )),
                dev_cmd: Some(PathBuf::from(r"C:\VS\18\Common7\Tools\VsDevCmd.bat")),
            }],
            git_bash: Some(PathBuf::from(r"C:\Program Files\Git\git-bash.exe")),
            iterm: true,
        }
    }

    #[test]
    fn profils_detectes() {
        let has = |n: &str| ["wt.exe", "pwsh.exe", "wsl.exe"].contains(&n);
        let ids: Vec<String> = detect(Os::Windows, &installed(&has))
            .into_iter()
            .map(|p| p.id)
            .collect();
        assert_eq!(
            ids,
            [
                "wt",
                "pwsh",
                "powershell",
                "cmd",
                "git-bash",
                "wsl",
                "vs-powershell:a1b2c3",
                "vs-cmd:a1b2c3"
            ]
        );
        let none = |_: &str| false;
        let mac: Vec<Tool> = detect(Os::Mac, &installed(&none))
            .into_iter()
            .map(|p| p.tool)
            .collect();
        assert_eq!(mac, [Tool::MacTerminal, Tool::Iterm]);
        let linux = |n: &str| ["x-terminal-emulator", "konsole", "kitty"].contains(&n);
        let ids: Vec<String> = detect(Os::Linux, &installed(&linux))
            .into_iter()
            .map(|p| p.id)
            .collect();
        assert_eq!(ids, ["linux:konsole", "linux:kitty"]);
    }

    #[test]
    fn sortie_de_vswhere() {
        let json = r#"[
            {"instanceId":"a1b2c3","installationPath":"C:\\VS\\18\\Professional","displayName":"Visual Studio Professional 2026"},
            {"instanceId":"bad'id","installationPath":"C:\\VS\\x","displayName":"Piège"},
            {"instanceId":"d4e5","installationPath":"C:\\VS\\BuildTools"},
            {"instanceId":"f6","installationPath":"C:\\VS\\Vide"}
        ]"#;
        let found = parse_vswhere(json, &|p| !p.to_string_lossy().contains("Vide"));
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].name, "Visual Studio Professional 2026");
        assert_eq!(found[1].name, "BuildTools");
        assert!(parse_vswhere("pas du json", &|_| true).is_empty());
    }

    fn profile_of(os: Os, tool: Tool) -> TerminalProfile {
        let all = |_: &str| true;
        detect(os, &installed(&all))
            .into_iter()
            .find(|p| p.tool == tool)
            .unwrap()
    }

    #[test]
    fn scripts_windows() {
        let pwsh = |n: &str| n == "pwsh.exe";
        // Par défaut : PowerShell 7, dans le dossier, puis le script.
        let plan = script_in(Os::Windows, None, r"C:\l'outil", "npm run build", &pwsh).unwrap();
        assert_eq!(plan.file, None);
        assert_eq!(plan.launch.program, "pwsh.exe");
        assert_eq!(
            plan.launch.args,
            [
                "-NoExit",
                "-Command",
                "Set-Location -LiteralPath 'C:\\l''outil'\nnpm run build"
            ]
        );
        // Developer PowerShell : environnement de Visual Studio chargé d'abord.
        let vs = profile_of(Os::Windows, Tool::VsPowershell);
        let plan = script_in(Os::Windows, Some(&vs), r"C:\a", "cargo build", &pwsh).unwrap();
        assert_eq!(plan.launch.program, "powershell.exe");
        let command = &plan.launch.args[2];
        assert!(command.starts_with(
            r"Import-Module 'C:\VS\18\Common7\Tools\Microsoft.VisualStudio.DevShell.dll'; Enter-VsDevShell 'a1b2c3' -SkipAutomaticLocation"
        ));
        assert!(command.ends_with("Set-Location -LiteralPath 'C:\\a'\ncargo build"));
        // Invite de Visual Studio : script cmd temporaire.
        let vs_cmd = profile_of(Os::Windows, Tool::VsCmd);
        let plan = script_in(Os::Windows, Some(&vs_cmd), r"C:\a%b", "nmake\r\ndir", &pwsh).unwrap();
        assert_eq!(plan.launch.args, ["/k", FILE]);
        let file = plan.file.unwrap();
        assert_eq!(file.extension, "cmd");
        assert_eq!(
            file.content,
            "@echo off\r\nchcp 65001 >nul\r\ncall \"C:\\VS\\18\\Common7\\Tools\\VsDevCmd.bat\"\r\n\
             cd /d \"C:\\a%%b\"\r\nnmake\r\ndir\r\n@echo on\r\n@(goto) 2>nul & del \"%~f0\"\r\n"
        );
        // Git Bash : pas de script.
        let bash = profile_of(Os::Windows, Tool::GitBash);
        assert_eq!(
            script_in(Os::Windows, Some(&bash), r"C:\a", "ls", &pwsh),
            None
        );
    }

    #[test]
    fn scripts_mac_et_linux() {
        let plan = script_in(Os::Mac, None, "/a b", "make", &|_| false).unwrap();
        assert_eq!(plan.launch, launch("open", &["-a", "Terminal", FILE]));
        let file = plan.file.unwrap();
        assert_eq!(file.extension, "command");
        assert_eq!(
            file.content,
            "#!/bin/bash\nrm -f \"$0\"\ncd '/a b' || exit 1\nmake\nexec \"${SHELL:-/bin/sh}\"\n"
        );
        let iterm = profile_of(Os::Mac, Tool::Iterm);
        let plan = script_in(Os::Mac, Some(&iterm), "/a", "make", &|_| false).unwrap();
        assert_eq!(plan.launch.args[1], "iTerm");
        // Linux : le terminal choisi, sinon le premier trouvé ; bash s'il est là.
        let has = |n: &str| ["konsole", "kitty", "bash"].contains(&n);
        let plan = script_in(Os::Linux, None, "/a", "make", &has).unwrap();
        assert_eq!(plan.launch, launch("konsole", &["-e", "bash", FILE]));
        let kitty = TerminalProfile {
            id: "linux:kitty".into(),
            tool: Tool::Linux,
            detail: Some("kitty".into()),
            shell: Shell::Posix,
            target: None,
        };
        let plan = script_in(Os::Linux, Some(&kitty), "/a", "make", &|_| true).unwrap();
        assert_eq!(plan.launch, launch("kitty", &["bash", FILE]));
        assert_eq!(script_in(Os::Linux, None, "/a", "make", &|_| false), None);
    }

    #[test]
    fn scripts_en_administrateur() {
        let pwsh = |n: &str| n == "pwsh.exe";
        // Windows : même script, terminal élevé (invite UAC), dossier dans le script.
        let plan = script_as(Os::Windows, None, r"C:\a", "npm run build", true, &pwsh).unwrap();
        assert!(plan.launch.elevated);
        assert!(plan.launch.args[2].starts_with(r"Set-Location -LiteralPath 'C:\a'"));
        let vs_cmd = profile_of(Os::Windows, Tool::VsCmd);
        let plan = script_as(Os::Windows, Some(&vs_cmd), r"C:\a", "nmake", true, &pwsh).unwrap();
        assert!(plan.launch.elevated);
        assert!(plan.file.unwrap().content.contains(r#"cd /d "C:\a""#));
        let plan = script_as(Os::Windows, None, r"C:\a", "x", false, &pwsh).unwrap();
        assert!(!plan.launch.elevated);
        // macOS, Linux : corps passé à sudo, PATH gardé ; jamais « élevé » au lancement.
        let plan = script_as(Os::Mac, None, "/a", "npm run 'x'", true, &|_| false).unwrap();
        assert!(!plan.launch.elevated);
        assert!(plan
            .file
            .unwrap()
            .content
            .contains(r#"sudo env "PATH=$PATH" "${BASH:-/bin/sh}" -c 'npm run '\''x'\'''"#));
        let plan = script_as(Os::Linux, None, "/a", "make", false, &|_| true).unwrap();
        assert!(!plan.file.unwrap().content.contains("sudo"));
    }

    /// Corps passé à `sudo` relu tel quel par le shell (apostrophes, plusieurs lignes) ;
    /// `sudo` remplacé par `command` pour ne rien demander.
    #[cfg(unix)]
    #[test]
    fn corps_sudo_reel() {
        let dir = tempfile::tempdir().unwrap();
        let body = "printf '%s\\n' \"l'un\" > sortie\necho deux >> sortie";
        let line = sudo_body(body).replacen("sudo ", "command ", 1);
        let status = Command::new("sh")
            .arg("-c")
            .arg(&line)
            .current_dir(dir.path())
            .status()
            .unwrap();
        assert!(status.success());
        let out = std::fs::read_to_string(dir.path().join("sortie")).unwrap();
        assert_eq!(out, "l'un\ndeux\n");
    }

    #[test]
    fn ouverture_d_un_profil() {
        let has = |_: &str| true;
        let cmd = profile_of(Os::Windows, Tool::Cmd);
        // Invite de commandes : le dossier est dans le script, entre guillemets, jamais sur
        // la ligne de commande (`&` y lancerait `calc`).
        let plan = open_profile(Os::Windows, &cmd, r"C:\dev\a&calc", true, &has);
        assert!(plan.launch.elevated);
        assert_eq!(plan.launch.args, ["/k", FILE]);
        let script = plan.file.expect("script de l'invite de commandes").content;
        assert!(script.contains("cd /d \"C:\\dev\\a&calc\"\r\n"), "{script}");
        // Windows Terminal : `;` échappé, même après une barre oblique inverse.
        let wt = profile_of(Os::Windows, Tool::WindowsTerminal);
        let plan = open_profile(Os::Windows, &wt, r"C:\dev\x;calc", false, &has);
        assert_eq!(plan.launch, launch("wt.exe", &["-d", r"C:\dev\x\;calc"]));
        let plan = open_profile(Os::Windows, &wt, r"C:\dev\;x", false, &has);
        assert_eq!(plan.launch, launch("wt.exe", &["-d", r"C:\dev\\;x"]));
        let bash = profile_of(Os::Windows, Tool::GitBash);
        let plan = open_profile(Os::Windows, &bash, r"C:\a", false, &has);
        assert_eq!(
            plan.launch,
            launch(r"C:\Program Files\Git\git-bash.exe", &[r"--cd=C:\a"])
        );
        let vs = profile_of(Os::Windows, Tool::VsCmd);
        assert!(open_profile(Os::Windows, &vs, r"C:\a", false, &has)
            .file
            .is_some());
        let linux = TerminalProfile {
            id: "linux:konsole".into(),
            tool: Tool::Linux,
            detail: Some("konsole".into()),
            shell: Shell::Posix,
            target: None,
        };
        let plan = open_profile(Os::Linux, &linux, "/a", true, &has);
        assert_eq!(plan.launch, launch("konsole", &["--workdir", "/a"]));
    }

    /// Script réel exécuté par `sh` : le dossier, puis le corps, et le fichier s'efface.
    #[cfg(unix)]
    #[test]
    fn script_sh_reel() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_string_lossy().into_owned();
        let script = sh_script(&path, "pwd > sortie\nexit 0").replace("#!/bin/bash", "#!/bin/sh");
        let file = temp_script("sh", &script).unwrap();
        let status = Command::new("sh").arg(&file).status().unwrap();
        assert!(status.success());
        assert!(!file.exists());
        let out = std::fs::read_to_string(dir.path().join("sortie")).unwrap();
        assert_eq!(
            Path::new(out.trim()).canonicalize().unwrap(),
            dir.path().canonicalize().unwrap()
        );
    }

    /// Lancement réel avec une commande des réglages : le dossier remplace {path}.
    #[cfg(unix)]
    #[test]
    fn lancement() {
        let dir = std::env::temp_dir().join(format!("gitsune terminal {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.to_string_lossy().into_owned();
        open(&path, false, "touch \"{path}/ouvert\"", None).unwrap();
        let file = dir.join("ouvert");
        for _ in 0..50 {
            if file.exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(file.exists());
        assert!(open("/dossier/absent", false, "true", None).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
