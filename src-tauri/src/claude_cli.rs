//! Claude Code (CLI `claude`) : démarrer une session cloud (Claude Code sur le web) sur le
//! dépôt, comme `claude --cloud "<tâche>"` dans un terminal — la seule façon documentée de
//! le faire hors du navigateur. La session part de la branche courante telle qu'elle est sur
//! GitHub (à pousser d'abord) ; le terminal montre sa préparation et son adresse.
//!
//! Le texte de la tâche est écrit dans un fichier temporaire, lu par le script comme un seul
//! argument : il n'est jamais interprété par le shell (pas d'injection de commande).

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use gitsune_core::{err, Error};

use crate::terminal::{self, Os, Script};
use bestiaire_ai::copilot::CopilotStatus;

#[cfg(windows)]
const NAMES: &[&str] = &["claude.exe", "claude.cmd"];
#[cfg(not(windows))]
const NAMES: &[&str] = &["claude"];

/// Dossiers où chercher la CLI : ceux de Copilot CLI (PATH, npm, Homebrew…) et
/// l'installation locale de Claude Code (`~/.claude/local`).
fn search_path() -> Vec<PathBuf> {
    let mut dirs = bestiaire_ai::copilot::search_path();
    let home =
        std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    if let Some(home) = home {
        for dir in [
            home.join(".claude").join("local"),
            home.join(".local").join("bin"),
        ] {
            if !dirs.contains(&dir) {
                dirs.push(dir);
            }
        }
    }
    dirs
}

pub fn program() -> Option<PathBuf> {
    search_path()
        .into_iter()
        .flat_map(|dir| NAMES.iter().map(move |name| dir.join(name)))
        .find(|path| path.is_file())
}

/// CLI installée ou non, et sa version (`claude --version`, sans réseau).
pub fn status() -> CopilotStatus {
    let Some(program) = program() else {
        return CopilotStatus::default();
    };
    let mut cmd = Command::new(&program);
    if let Ok(path) = std::env::join_paths(search_path()) {
        cmd.env("PATH", path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let version = cmd
        .arg("--version")
        .stdin(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .split_whitespace()
                .find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()))
                .map(str::to_string)
        });
    CopilotStatus {
        installed: true,
        version,
        auth: None,
    }
}

/// Texte entre apostrophes pour `sh`.
fn sh_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// Texte entre apostrophes pour PowerShell.
fn ps_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// Script `sh` : la tâche lue dans `prompt_file`, puis un shell pour garder la fenêtre.
pub(crate) fn unix_script(claude: &Path, repo: &str, prompt_file: &Path, done: &str) -> String {
    let file = sh_quote(&prompt_file.to_string_lossy());
    format!(
        "#!/bin/sh\ncd {repo} || exit 1\n{claude} --cloud \"$(cat {file})\"\nrm -f {file}\n\
         printf '\\n%s\\n' {done}\nexec \"${{SHELL:-/bin/sh}}\"\n",
        repo = sh_quote(repo),
        claude = sh_quote(&claude.to_string_lossy()),
        done = sh_quote(done),
    )
}

/// Commande PowerShell équivalente. Windows PowerShell 5 passe mal les guillemets d'un
/// argument à un programme : ils sont échappés pour lui (PowerShell 7 n'en a pas besoin).
pub(crate) fn windows_command(claude: &Path, repo: &str, prompt_file: &Path) -> String {
    let file = ps_quote(&prompt_file.to_string_lossy());
    format!(
        "Set-Location -LiteralPath {repo}; $task = Get-Content -Raw -LiteralPath {file}; \
         Remove-Item -LiteralPath {file}; \
         if ($PSVersionTable.PSVersion.Major -lt 7) {{ $task = $task -replace '\"', '\\\"' }}; \
         & {claude} --cloud $task",
        repo = ps_quote(repo),
        claude = ps_quote(&claude.to_string_lossy()),
    )
}

/// Fichier temporaire au nom imprévisible, lisible de l'utilisateur seul (0600) : la
/// demande et le script ne peuvent être ni lus ni préparés d'avance par un autre compte.
/// Le script le supprime après l'avoir lu.
fn temp_file(extension: &str) -> Result<PathBuf, Error> {
    let (_, path) = tempfile::Builder::new()
        .prefix("gitsune-claude-")
        .suffix(&format!(".{extension}"))
        .tempfile()?
        .keep()
        .map_err(|e| e.error)?;
    Ok(path)
}

/// Ouvre un terminal dans `repo` qui lance `claude --cloud` avec `prompt`.
pub fn start_cloud(repo: &str, prompt: &str, done: &str) -> Result<(), Error> {
    let claude = program().ok_or_else(|| err!(ClaudeMissing))?;
    if !Path::new(repo).is_dir() {
        return Err(err!(PathNotFound, repo));
    }
    let prompt_file = temp_file("txt")?;
    std::fs::write(&prompt_file, prompt.trim())?;
    let script = match terminal::current_os() {
        Os::Windows => Script::PowerShell(windows_command(&claude, repo, &prompt_file)),
        os => {
            let file = temp_file(if os == Os::Mac { "command" } else { "sh" })?;
            std::fs::write(&file, unix_script(&claude, repo, &prompt_file, done))?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o700))?;
            }
            Script::Unix(file)
        }
    };
    terminal::run_script(repo, &script)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn script_sans_injection() {
        let claude = Path::new("/usr/bin/claude");
        let file = Path::new("/tmp/gitsune-claude-1.txt");
        let script = unix_script(claude, "/home/a/mon dépôt'x", file, "Terminé");
        assert!(script.contains("cd '/home/a/mon dépôt'\\''x' || exit 1"));
        assert!(script.contains("'/usr/bin/claude' --cloud \"$(cat '/tmp/gitsune-claude-1.txt')\""));
        // Script réellement exécuté : la tâche reste un seul argument, `$(…)` non évalué.
        let dir = tempfile::tempdir().unwrap();
        let fake = dir.path().join("claude");
        std::fs::write(&fake, "#!/bin/sh\nprintf '%s|' \"$@\" > \"$OUT\"\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
            let prompt = dir.path().join("prompt.txt");
            std::fs::write(&prompt, "Corrige \"ça\"; $(rm -rf /) `id`").unwrap();
            let script = unix_script(&fake, &dir.path().to_string_lossy(), &prompt, "fin")
                .replace("exec \"${SHELL:-/bin/sh}\"\n", "");
            let out = dir.path().join("out");
            let status = Command::new("sh")
                .arg("-c")
                .arg(&script)
                .env("OUT", &out)
                .status()
                .unwrap();
            assert!(status.success());
            assert_eq!(
                std::fs::read_to_string(&out).unwrap(),
                "--cloud|Corrige \"ça\"; $(rm -rf /) `id`|"
            );
            assert!(!prompt.exists(), "fichier de la tâche supprimé");
        }
    }

    #[test]
    fn commande_powershell() {
        let command = windows_command(
            Path::new("C:\\Users\\a\\claude.exe"),
            "C:\\dépôts\\l'appli",
            Path::new("C:\\Temp\\t.txt"),
        );
        assert!(command.starts_with("Set-Location -LiteralPath 'C:\\dépôts\\l''appli';"));
        assert!(command.contains("Get-Content -Raw -LiteralPath 'C:\\Temp\\t.txt'"));
        assert!(command.ends_with("& 'C:\\Users\\a\\claude.exe' --cloud $task"));
        let has = |name: &str| name == "pwsh.exe";
        let launch =
            terminal::script_plan(Os::Windows, &Script::PowerShell(command.clone()), &has).unwrap();
        assert_eq!(launch.program, "pwsh.exe");
        assert_eq!(launch.args, ["-NoExit", "-Command", command.as_str()]);
        let linux =
            terminal::script_plan(Os::Linux, &Script::Unix(PathBuf::from("/tmp/s.sh")), &|n| {
                n == "gnome-terminal"
            })
            .unwrap();
        assert_eq!(linux.args, ["--", "sh", "/tmp/s.sh"]);
    }
}
