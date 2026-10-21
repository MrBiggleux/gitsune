//! Git LFS : motifs suivis (.gitattributes) et appel du binaire `git lfs`.
//!
//! libgit2 ne gère pas LFS : les transferts passent par Git et Git LFS, embarqués dans les
//! ressources de l'application (`resources/git`, voir scripts/git-bundle.mjs) ou installés.

use std::path::{Path, PathBuf};
use std::process::Command;

use crate::error::Result;
use crate::repo::{self, open};
use crate::types::LfsInfo;

const EXE: &str = if cfg!(windows) { ".exe" } else { "" };

/// Emplacement de Git (et Git LFS) : embarqué en priorité, sinon celui du PATH.
#[derive(Debug, Clone, Default)]
pub struct GitRuntime {
    /// Dossier `git` des ressources de l'application (distribution dugite-native).
    pub bundled: Option<PathBuf>,
}

fn in_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(format!("{name}{EXE}")))
        .find(|p| p.is_file())
}

impl GitRuntime {
    pub fn new(bundled: Option<PathBuf>) -> Self {
        Self {
            bundled: bundled.filter(|p| p.is_dir()),
        }
    }

    pub fn git(&self) -> Option<PathBuf> {
        if let Some(dir) = &self.bundled {
            for candidate in [
                dir.join("cmd").join(format!("git{EXE}")),
                dir.join("bin").join(format!("git{EXE}")),
            ] {
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        in_path("git")
    }

    pub fn lfs(&self) -> Option<PathBuf> {
        if let Some(dir) = &self.bundled {
            for candidate in [
                dir.join("libexec")
                    .join("git-core")
                    .join(format!("git-lfs{EXE}")),
                dir.join("mingw64")
                    .join("libexec")
                    .join("git-core")
                    .join(format!("git-lfs{EXE}")),
                dir.join("mingw64")
                    .join("bin")
                    .join(format!("git-lfs{EXE}")),
                dir.join("bin").join(format!("git-lfs{EXE}")),
            ] {
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        in_path("git-lfs")
    }

    /// Commande `git` prête à lancer, avec l'environnement de la distribution embarquée.
    fn command(&self, git: &Path) -> Command {
        let mut cmd = Command::new(git);
        if let Some(dir) = &self.bundled {
            if git.starts_with(dir) {
                let exec = dir.join("libexec").join("git-core");
                if exec.is_dir() {
                    cmd.env("GIT_EXEC_PATH", &exec);
                }
            }
        }
        // git lfs doit trouver git-lfs : on ajoute son dossier en tête du PATH.
        if let Some(lfs_dir) = self.lfs().and_then(|p| p.parent().map(Path::to_path_buf)) {
            let mut paths = vec![lfs_dir];
            if let Some(current) = std::env::var_os("PATH") {
                paths.extend(std::env::split_paths(&current));
            }
            if let Ok(joined) = std::env::join_paths(paths) {
                cmd.env("PATH", joined);
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        cmd
    }
}

fn attributes_path(repo: &git2::Repository) -> Result<PathBuf> {
    Ok(repo::workdir(repo)?.join(".gitattributes"))
}

/// Motifs suivis par LFS dans le .gitattributes racine.
pub fn lfs_patterns(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.starts_with('#'))
        .filter(|l| l.split_whitespace().skip(1).any(|a| a == "filter=lfs"))
        .filter_map(|l| l.split_whitespace().next().map(str::to_string))
        .collect()
}

fn lfs_version(runtime: &GitRuntime) -> Option<String> {
    let lfs = runtime.lfs()?;
    let mut cmd = Command::new(lfs);
    cmd.arg("version");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    // « git-lfs/3.6.1 (GitHub; linux amd64; go 1.23.3) »
    text.split_whitespace()
        .next()
        .map(|v| v.trim_start_matches("git-lfs/").to_string())
}

pub fn lfs_info(path: &str, runtime: &GitRuntime) -> Result<LfsInfo> {
    let repo = open(path)?;
    let text = std::fs::read_to_string(attributes_path(&repo)?).unwrap_or_default();
    let patterns = lfs_patterns(&text);
    let version = lfs_version(runtime);
    Ok(LfsInfo {
        available: version.is_some(),
        version,
        enabled: !patterns.is_empty(),
        patterns,
    })
}

pub fn lfs_track(path: &str, pattern: &str, runtime: &GitRuntime) -> Result<LfsInfo> {
    let repo = open(path)?;
    let pattern = pattern.trim();
    if pattern.is_empty() || pattern.contains(char::is_whitespace) {
        bail!(InvalidPattern, pattern);
    }
    let file = attributes_path(&repo)?;
    let mut text = std::fs::read_to_string(&file).unwrap_or_default();
    if !lfs_patterns(&text).iter().any(|p| p == pattern) {
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&format!("{pattern} filter=lfs diff=lfs merge=lfs -text\n"));
        std::fs::write(&file, text)?;
    }
    lfs_info(path, runtime)
}

pub fn lfs_untrack(path: &str, pattern: &str, runtime: &GitRuntime) -> Result<LfsInfo> {
    let repo = open(path)?;
    let file = attributes_path(&repo)?;
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let kept: Vec<&str> = text
        .lines()
        .filter(|l| {
            let mut parts = l.split_whitespace();
            !(parts.next() == Some(pattern.trim()) && parts.any(|a| a == "filter=lfs"))
        })
        .collect();
    let mut out = kept.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    std::fs::write(&file, out)?;
    lfs_info(path, runtime)
}

/// En-tête HTTP Basic pour un utilisateur et un jeton.
fn basic_auth(user: &str, token: &str) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let input = format!("{user}:{token}");
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(TABLE[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    format!("Authorization: Basic {out}")
}

/// `git lfs install --local` puis `git lfs pull`. Le jeton passe par l'environnement
/// (GIT_CONFIG_COUNT…), jamais par les arguments (visibles des autres processus).
pub fn lfs_pull(path: &str, runtime: &GitRuntime, auth: Option<(String, String)>) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let git = runtime.git().ok_or_else(|| err!(GitUnavailable))?;
    if runtime.lfs().is_none() {
        bail!(LfsUnavailable);
    }
    for args in [&["lfs", "install", "--local"][..], &["lfs", "pull"][..]] {
        let mut cmd = runtime.command(&git);
        cmd.args(args)
            .current_dir(&dir)
            .env("GIT_TERMINAL_PROMPT", "0");
        if let Some((user, token)) = &auth {
            cmd.env("GIT_CONFIG_COUNT", "1")
                .env("GIT_CONFIG_KEY_0", "http.extraHeader")
                .env("GIT_CONFIG_VALUE_0", basic_auth(user, token));
        }
        let out = cmd.output()?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(err!(CommandFailed, format!("git {}", args.join(" "))).detail(err));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn motifs() {
        let text = "*.psd filter=lfs diff=lfs merge=lfs -text\n# *.zip filter=lfs\n*.txt text\nassets/** filter=lfs -text\n";
        assert_eq!(lfs_patterns(text), vec!["*.psd", "assets/**"]);
    }

    #[test]
    fn base64() {
        assert_eq!(basic_auth("x", "abc"), "Authorization: Basic eDphYmM=");
        assert_eq!(basic_auth("ab", "c"), "Authorization: Basic YWI6Yw==");
        assert_eq!(basic_auth("ab", "cd"), "Authorization: Basic YWI6Y2Q=");
    }
}
