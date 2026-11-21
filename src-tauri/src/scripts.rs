//! Scripts du `package.json` d'un dépôt, exécutés dans un terminal visible avec le
//! gestionnaire de paquets du projet (npm, pnpm, Yarn, Bun). Le moteur relit le fichier
//! lui-même : l'interface ne donne que le nom du script, jamais sa commande. Un script est
//! approuvé une fois par une confirmation native (`programs.rs`), à nouveau s'il change.

use std::path::Path;

use gitsune_core::{bail, Error};
use serde::Serialize;

use crate::terminal::{batch_quote, ps_quote, sh_quote, Shell};

/// Gestionnaire de paquets du projet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Manager {
    Npm,
    Pnpm,
    Yarn,
    Bun,
}

impl Manager {
    pub fn program(self) -> &'static str {
        match self {
            Manager::Npm => "npm",
            Manager::Pnpm => "pnpm",
            Manager::Yarn => "yarn",
            Manager::Bun => "bun",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageScript {
    pub name: String,
    pub command: String,
}

/// Scripts d'un `package.json` (par ordre alphabétique).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageScripts {
    pub manager: Manager,
    pub scripts: Vec<PackageScript>,
}

/// Au-delà, ce n'est pas un `package.json` écrit à la main.
const PACKAGE_MAX: u64 = 4 * 1024 * 1024;

/// Scripts du `package.json` à la racine de `repo` (`None` : pas de fichier lisible).
pub fn read(repo: &Path) -> Result<Option<PackageScripts>, Error> {
    let file = repo.join("package.json");
    let Ok(meta) = std::fs::metadata(&file) else {
        return Ok(None);
    };
    if !meta.is_file() || meta.len() > PACKAGE_MAX {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&file)?;
    Ok(parse(&text, &|name| repo.join(name).is_file()))
}

/// Scripts d'un texte de `package.json` ; `exists` : fichier présent à la racine (fichiers
/// de verrouillage, pour reconnaître le gestionnaire de paquets).
pub fn parse(text: &str, exists: &dyn Fn(&str) -> bool) -> Option<PackageScripts> {
    let value: serde_json::Value =
        serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let scripts = value
        .get("scripts")
        .and_then(|s| s.as_object())
        .map(|scripts| {
            scripts
                .iter()
                .filter_map(|(name, command)| {
                    Some(PackageScript {
                        name: name.clone(),
                        command: command.as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    // Champ `packageManager` (Corepack, « pnpm@9.1.0 »), sinon le fichier de verrouillage.
    let declared = value
        .get("packageManager")
        .and_then(|v| v.as_str())
        .and_then(|v| v.split('@').next());
    let manager = match declared {
        Some("pnpm") => Manager::Pnpm,
        Some("yarn") => Manager::Yarn,
        Some("bun") => Manager::Bun,
        Some("npm") => Manager::Npm,
        _ if exists("pnpm-lock.yaml") => Manager::Pnpm,
        _ if exists("yarn.lock") => Manager::Yarn,
        _ if exists("bun.lock") || exists("bun.lockb") => Manager::Bun,
        _ => Manager::Npm,
    };
    Some(PackageScripts { manager, scripts })
}

/// Ligne qui lance le script `name` dans `shell`, précédée de la commande affichée.
pub fn run_line(manager: Manager, name: &str, shell: Shell) -> Result<String, Error> {
    let program = manager.program();
    let shown = format!("> {program} run {name}");
    Ok(match shell {
        // Le programme (npm.cmd…), pas le script npm.ps1 qu'une stratégie d'exécution
        // restreinte refuserait.
        Shell::Powershell => format!(
            "Write-Host {} -ForegroundColor DarkGray\n& (Get-Command {program} -CommandType Application -ErrorAction Stop)[0] run {}",
            ps_quote(&shown),
            ps_quote(name),
        ),
        Shell::Cmd => {
            if name.contains(['"', '\r', '\n']) {
                bail!(CommandFailed, name);
            }
            // `call` : npm.cmd est un script, sans `call` il terminerait le nôtre.
            format!("call {program} run {}", batch_quote(name))
        }
        Shell::Posix => format!(
            "printf '%s\\n' {}\n{program} run {}",
            sh_quote(&shown),
            sh_quote(name)
        ),
        Shell::None => bail!(TerminalNotFound),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lecture_du_package_json() {
        let text = "\u{feff}{\"name\":\"app\",\"scripts\":{\"dev\":\"vite\",\"app:build\":\"tauri build\",\"x\":1}}";
        let found = parse(text, &|_| false).unwrap();
        assert_eq!(found.manager, Manager::Npm);
        let names: Vec<&str> = found.scripts.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["app:build", "dev"]);
        assert_eq!(found.scripts[0].command, "tauri build");
        // Gestionnaire : champ packageManager, sinon fichier de verrouillage.
        let pm = parse(r#"{"packageManager":"pnpm@9.1.0"}"#, &|_| false).unwrap();
        assert_eq!(pm.manager, Manager::Pnpm);
        assert!(pm.scripts.is_empty());
        let yarn = parse("{}", &|f| f == "yarn.lock").unwrap();
        assert_eq!(yarn.manager, Manager::Yarn);
        let bun = parse("{}", &|f| f == "bun.lockb").unwrap();
        assert_eq!(bun.manager, Manager::Bun);
        assert_eq!(parse("pas du json", &|_| false), None);
    }

    #[test]
    fn lecture_d_un_fichier() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(read(dir.path()).unwrap(), None);
        std::fs::write(
            dir.path().join("package.json"),
            r#"{"scripts":{"test":"vitest"}}"#,
        )
        .unwrap();
        std::fs::write(dir.path().join("pnpm-lock.yaml"), "").unwrap();
        let found = read(dir.path()).unwrap().unwrap();
        assert_eq!(found.manager, Manager::Pnpm);
        assert_eq!(found.scripts.len(), 1);
    }

    #[test]
    fn lignes_par_shell() {
        assert_eq!(
            run_line(Manager::Npm, "app:build", Shell::Powershell).unwrap(),
            "Write-Host '> npm run app:build' -ForegroundColor DarkGray\n\
             & (Get-Command npm -CommandType Application -ErrorAction Stop)[0] run 'app:build'"
        );
        // Nom piégé : reste une chaîne.
        let ps = run_line(Manager::Npm, "a'; calc; '", Shell::Powershell).unwrap();
        assert!(ps.ends_with("run 'a''; calc; '''"));
        assert_eq!(
            run_line(Manager::Pnpm, "build%PATH%", Shell::Cmd).unwrap(),
            "call pnpm run \"build%%PATH%%\""
        );
        assert!(run_line(Manager::Npm, "a\"b", Shell::Cmd).is_err());
        assert_eq!(
            run_line(Manager::Yarn, "it's", Shell::Posix).unwrap(),
            "printf '%s\\n' '> yarn run it'\\''s'\nyarn run 'it'\\''s'"
        );
        assert!(run_line(Manager::Npm, "x", Shell::None).is_err());
    }
}
