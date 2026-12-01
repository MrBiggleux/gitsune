//! Hooks Git : détection des dossiers de hooks fournis par un dépôt (`.githooks/`,
//! `.husky/`…), déploiement (lien `core.hooksPath` ou copie dans `.git/hooks`) et exécution
//! des hooks de commit. libgit2 n'exécute aucun hook : Gitsune lance lui-même `pre-commit`,
//! `commit-msg` et `post-commit` autour des commits qu'il crée.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use git2::Repository;

use crate::lfs::GitRuntime;
use crate::repo::{self, open};
use crate::types::{
    GlobalHooks, GlobalHooksInfo, HookEntry, HookFolder, HookSource, HooksInfo, PushOptions,
};
use crate::Result;

/// Hooks reconnus par Git (côté client et serveur).
pub const KNOWN_HOOKS: &[&str] = &[
    "applypatch-msg",
    "pre-applypatch",
    "post-applypatch",
    "pre-commit",
    "pre-merge-commit",
    "prepare-commit-msg",
    "commit-msg",
    "post-commit",
    "pre-rebase",
    "post-checkout",
    "post-merge",
    "pre-push",
    "pre-receive",
    "update",
    "proc-receive",
    "post-receive",
    "post-update",
    "reference-transaction",
    "push-to-checkout",
    "pre-auto-gc",
    "post-rewrite",
    "sendemail-validate",
    "fsmonitor-watchman",
    "p4-changelist",
    "p4-prepare-changelist",
    "p4-post-changelist",
    "p4-pre-submit",
    "post-index-change",
];

/// Dossiers où les dépôts rangent habituellement leurs hooks.
const CANDIDATE_DIRS: &[&str] = &[
    ".githooks",
    "githooks",
    ".git-hooks",
    "git-hooks",
    ".hooks",
    "hooks",
    ".husky",
    "scripts/git-hooks",
    "scripts/githooks",
    "scripts/hooks",
    "tools/git-hooks",
    "tools/hooks",
    ".config/git/hooks",
];

const HOOKS_PATH: &str = "core.hooksPath";

/// `core.hooksPath` tel qu'écrit (configuration du dépôt, sinon globale).
fn hooks_path(repo: &Repository) -> Option<String> {
    repo.config()
        .ok()?
        .get_string(HOOKS_PATH)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Chemin `~` développé et relatif résolu depuis la racine du dépôt (comme Git).
fn resolve(repo: &Repository, raw: &str) -> PathBuf {
    let expanded = match raw.strip_prefix("~/") {
        Some(rest) => dirs_home().map(|h| h.join(rest)),
        None => None,
    }
    .unwrap_or_else(|| PathBuf::from(raw));
    if expanded.is_absolute() {
        return expanded;
    }
    let base = repo
        .workdir()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| repo.path().to_path_buf());
    base.join(expanded)
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// Dossier des hooks utilisé par Git pour ce dépôt.
fn active_dir(repo: &Repository) -> PathBuf {
    match hooks_path(repo) {
        Some(raw) => resolve(repo, &raw),
        None => repo.path().join("hooks"),
    }
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

#[cfg(unix)]
fn make_executable(path: &Path) -> Result<()> {
    use std::os::unix::fs::PermissionsExt;
    let mut perms = fs::metadata(path)?.permissions();
    perms.set_mode(perms.mode() | 0o755);
    fs::set_permissions(path, perms)?;
    Ok(())
}

#[cfg(not(unix))]
fn make_executable(_path: &Path) -> Result<()> {
    Ok(())
}

/// Hooks présents dans un dossier (fichiers nommés comme un hook connu).
fn hooks_in(dir: &Path) -> Vec<String> {
    let mut found: Vec<String> = KNOWN_HOOKS
        .iter()
        .filter(|name| dir.join(name).is_file())
        .map(|name| name.to_string())
        .collect();
    found.sort();
    found
}

/// Chemin affiché d'un dossier : relatif au dépôt s'il s'y trouve.
fn display_path(repo: &Repository, dir: &Path) -> String {
    let rel = repo
        .workdir()
        .and_then(|w| dir.strip_prefix(w).ok())
        .map(|p| p.to_string_lossy().replace('\\', "/"));
    match rel {
        Some(rel) if !rel.is_empty() => rel,
        _ => dir.to_string_lossy().into_owned(),
    }
}

/// Dossiers de hooks fournis par le dépôt.
fn candidates(repo: &Repository) -> Vec<HookFolder> {
    let Some(workdir) = repo.workdir() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for rel in CANDIDATE_DIRS {
        let dir = workdir.join(rel);
        if !dir.is_dir() {
            continue;
        }
        let hooks = hooks_in(&dir);
        if !hooks.is_empty() {
            out.push(HookFolder {
                path: rel.to_string(),
                hooks,
            });
        }
    }
    out
}

pub fn hooks_info(path: &str, global: &GlobalHooks) -> Result<HooksInfo> {
    let repo = open(path)?;
    let raw = hooks_path(&repo);
    let dir = active_dir(&repo);
    let source = if raw.is_some() {
        HookSource::HooksPath
    } else {
        HookSource::GitDir
    };
    let disabled = disabled_hooks(&repo);
    let use_global = uses_global(&repo);
    let global_dir = global.dir.as_deref().map(PathBuf::from);
    let global_names: Vec<String> = match (&global_dir, use_global) {
        (Some(g), true) => hooks_in(g)
            .into_iter()
            .filter(|n| !global.disabled.contains(n))
            .collect(),
        _ => Vec::new(),
    };
    let own = hooks_in(&dir);
    let mut installed: Vec<HookEntry> = own
        .iter()
        .map(|name| {
            let file = dir.join(name);
            HookEntry {
                executable: is_executable(&file),
                path: file.to_string_lossy().into_owned(),
                enabled: !disabled.contains(name),
                overrides_global: global_names.contains(name),
                name: name.clone(),
                source,
            }
        })
        .collect();
    if let Some(g) = &global_dir {
        for name in global_names.iter().filter(|n| !own.contains(n)) {
            let file = g.join(name);
            installed.push(HookEntry {
                executable: is_executable(&file),
                path: file.to_string_lossy().into_owned(),
                enabled: !disabled.contains(name),
                overrides_global: false,
                name: name.clone(),
                source: HookSource::Global,
            });
        }
    }
    installed.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(HooksInfo {
        hooks_path: raw,
        active_dir: dir.to_string_lossy().into_owned(),
        installed,
        candidates: candidates(&repo),
        global_dir: global.dir.clone(),
        use_global,
    })
}

/// Hooks du dossier global (tous, activés ou non).
pub fn global_hooks_info(global: &GlobalHooks) -> GlobalHooksInfo {
    let hooks = global
        .dir
        .as_deref()
        .map(|dir| {
            let dir = PathBuf::from(dir);
            hooks_in(&dir)
                .into_iter()
                .map(|name| {
                    let file = dir.join(&name);
                    HookEntry {
                        executable: is_executable(&file),
                        path: file.to_string_lossy().into_owned(),
                        enabled: !global.disabled.contains(&name),
                        overrides_global: false,
                        name,
                        source: HookSource::Global,
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    GlobalHooksInfo {
        dir: global.dir.clone(),
        source: global.source.clone(),
        hooks,
    }
}

/// Taille maximale d'un hook ouvert dans l'éditeur (un script, pas un binaire).
const MAX_HOOK_SIZE: u64 = 1024 * 1024;

/// Fichier `name` du dossier global ; seuls les noms de hooks connus sont acceptés (ni
/// chemin ni `..` : on reste dans le dossier).
fn global_hook_path(global: &GlobalHooks, name: &str) -> Result<PathBuf> {
    if !KNOWN_HOOKS.contains(&name) {
        bail!(NotFound, name);
    }
    let Some(dir) = global.dir.as_deref() else {
        bail!(NotFound, name);
    };
    Ok(Path::new(dir).join(name))
}

/// Contenu d'un hook du dossier global, pour l'éditer.
pub fn read_global_hook(global: &GlobalHooks, name: &str) -> Result<String> {
    let file = global_hook_path(global, name)?;
    let meta = fs::metadata(&file)?;
    if !meta.is_file() {
        bail!(NotFound, name);
    }
    if meta.len() > MAX_HOOK_SIZE {
        bail!(FileTooLarge, name);
    }
    String::from_utf8(fs::read(&file)?).map_err(|_| err!(NotText, name))
}

/// Écrit (ou crée) un hook du dossier global et le rend exécutable. Les fins de ligne
/// Windows sont converties : `sh` refuse un `#!/bin/sh\r`.
pub fn write_global_hook(global: &GlobalHooks, name: &str, content: &str) -> Result<()> {
    let file = global_hook_path(global, name)?;
    if file.is_dir() {
        bail!(AlreadyExists, name);
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(&file, content.replace("\r\n", "\n"))?;
    make_executable(&file)
}

/// Supprime un hook du dossier global (déjà absent : rien à faire).
pub fn delete_global_hook(global: &GlobalHooks, name: &str) -> Result<()> {
    let file = global_hook_path(global, name)?;
    match fs::remove_file(&file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

/// Clé locale : le dépôt utilise-t-il les hooks globaux de Gitsune (vrai par défaut) ?
const USE_GLOBAL_KEY: &str = "gitsune.globalHooks";

fn uses_global(repo: &Repository) -> bool {
    repo.config()
        .ok()
        .and_then(|c| c.get_bool(USE_GLOBAL_KEY).ok())
        .unwrap_or(true)
}

/// Le dépôt utilise (ou non) les hooks globaux de Gitsune.
pub fn set_use_global_hooks(path: &str, enabled: bool) -> Result<()> {
    let repo = open(path)?;
    let mut config = repo.config()?.open_level(git2::ConfigLevel::Local)?;
    if enabled {
        // Valeur par défaut : la clé est retirée.
        let _ = config.remove(USE_GLOBAL_KEY);
    } else {
        config.set_bool(USE_GLOBAL_KEY, false)?;
    }
    Ok(())
}

/// Fichier du hook `name` pour ce dépôt : désactivé → aucun ; sinon celui du dépôt
/// (`.git/hooks` ou `core.hooksPath`), sinon le hook global (s'il s'applique).
pub fn hook_file(repo: &Repository, name: &str) -> Option<PathBuf> {
    if disabled_hooks(repo).iter().any(|n| n == name) {
        return None;
    }
    let own = active_dir(repo).join(name);
    if own.is_file() && is_executable(&own) {
        return Some(own);
    }
    let ctx = context()?;
    let dir = ctx.global.dir.as_deref()?;
    if ctx.global.disabled.iter().any(|n| n == name) || !uses_global(repo) {
        return None;
    }
    let file = Path::new(dir).join(name);
    (file.is_file() && is_executable(&file)).then_some(file)
}

/// Clé de configuration locale des hooks désactivés dans Gitsune (une valeur par hook).
const DISABLED_KEY: &str = "gitsune.disabledHooks";

/// Hooks désactivés pour ce dépôt (configuration locale, propre à ce poste).
pub fn disabled_hooks(repo: &Repository) -> Vec<String> {
    let Ok(config) = repo
        .config()
        .and_then(|c| c.open_level(git2::ConfigLevel::Local))
    else {
        return Vec::new();
    };
    let mut names = Vec::new();
    if let Ok(mut entries) = config.multivar(DISABLED_KEY, None) {
        while let Some(Ok(entry)) = entries.next() {
            if let Ok(value) = entry.value() {
                names.push(value.to_string());
            }
        }
    }
    names
}

/// Active ou désactive un hook dans Gitsune, sans toucher au fichier : un dossier de hooks
/// suivi par le dépôt reste intact. `git` en ligne de commande l'exécute toujours.
pub fn set_hook_enabled(path: &str, name: &str, enabled: bool) -> Result<()> {
    let repo = open(path)?;
    let mut config = repo.config()?.open_level(git2::ConfigLevel::Local)?;
    let mut names = disabled_hooks(&repo);
    names.retain(|n| n != name);
    if !enabled {
        names.push(name.to_string());
    }
    // Réécrit la liste entière (une valeur par hook).
    let _ = config.remove_multivar(DISABLED_KEY, ".*");
    for value in names {
        config.set_multivar(DISABLED_KEY, "^$", &value)?;
    }
    Ok(())
}

/// Dossier source : relatif au dépôt ou absolu ; il doit contenir au moins un hook.
fn source_dir(repo: &Repository, folder: &str) -> Result<PathBuf> {
    let dir = resolve(repo, folder.trim());
    if !dir.is_dir() {
        bail!(PathNotFound, folder);
    }
    if hooks_in(&dir).is_empty() {
        bail!(NoHooks, folder);
    }
    Ok(dir)
}

/// « Lier » : `core.hooksPath` pointe sur le dossier (chemin relatif s'il est dans le
/// dépôt, pour rester valable partout). Les hooks du dossier restent ceux du dépôt.
pub fn link_hooks(path: &str, folder: &str) -> Result<()> {
    let repo = open(path)?;
    let dir = source_dir(&repo, folder)?;
    let value = display_path(&repo, &dir);
    repo.config()?
        .open_level(git2::ConfigLevel::Local)?
        .set_str(HOOKS_PATH, &value)?;
    Ok(())
}

/// Retire `core.hooksPath` du dépôt : Git revient à `.git/hooks`.
pub fn unset_hooks_path(path: &str) -> Result<()> {
    let repo = open(path)?;
    let mut config = repo.config()?.open_level(git2::ConfigLevel::Local)?;
    match config.remove(HOOKS_PATH) {
        Ok(()) => Ok(()),
        Err(e) if e.code() == git2::ErrorCode::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// « Copier » : les hooks du dossier vont dans `.git/hooks` (exécutables). Un hook existant
/// différent est gardé en `<nom>.backup` ; sans `overwrite`, il bloque la copie.
/// `core.hooksPath` est retiré pour que les hooks copiés soient ceux qui s'exécutent.
pub fn copy_hooks(path: &str, folder: &str, overwrite: bool) -> Result<Vec<String>> {
    let repo = open(path)?;
    let dir = source_dir(&repo, folder)?;
    let target = repo.path().join("hooks");
    fs::create_dir_all(&target)?;
    let hooks = hooks_in(&dir);
    let conflicts: Vec<&String> = hooks
        .iter()
        .filter(|name| {
            let existing = target.join(name);
            existing.is_file() && fs::read(&existing).ok() != fs::read(dir.join(name)).ok()
        })
        .collect();
    if !overwrite && !conflicts.is_empty() {
        let names: Vec<&str> = conflicts.iter().map(|s| s.as_str()).collect();
        bail!(HookExists, names.join(", "));
    }
    for name in &hooks {
        let dest = target.join(name);
        if conflicts.contains(&name) {
            fs::copy(&dest, target.join(format!("{name}.backup")))?;
        }
        fs::copy(dir.join(name), &dest)?;
        make_executable(&dest)?;
    }
    unset_hooks_path(path)?;
    Ok(hooks)
}

/// Supprime un hook de `.git/hooks`.
pub fn remove_hook(path: &str, name: &str) -> Result<()> {
    if !KNOWN_HOOKS.contains(&name) {
        bail!(NotFound, name);
    }
    let repo = open(path)?;
    let file = repo.path().join("hooks").join(name);
    if file.is_file() {
        fs::remove_file(file)?;
    }
    Ok(())
}

/* ── Exécution ──────────────────────────────────────────────────────────── */

/// Interpréteur `sh` (Windows : celui de Git for Windows ou de la distribution embarquée).
fn shell(runtime: &GitRuntime) -> Option<PathBuf> {
    if cfg!(unix) {
        return Some(PathBuf::from("/bin/sh"));
    }
    let mut candidates = Vec::new();
    if let Some(dir) = &runtime.bundled {
        // `bin\sh.exe` d'abord : il prépare le PATH de MSYS (comme Git pour ses hooks).
        candidates.push(dir.join("bin").join("sh.exe"));
        candidates.push(dir.join("usr").join("bin").join("sh.exe"));
    }
    if let Some(git) = runtime.git() {
        // …\Git\cmd\git.exe → …\Git\bin\sh.exe
        if let Some(root) = git.parent().and_then(Path::parent) {
            candidates.push(root.join("bin").join("sh.exe"));
            candidates.push(root.join("usr").join("bin").join("sh.exe"));
        }
    }
    for base in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
        if let Some(dir) = std::env::var_os(base) {
            candidates.push(PathBuf::from(dir).join("Git").join("bin").join("sh.exe"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

/// Dossiers mis en tête du PATH d'un hook : celui du Git de Gitsune et, sous Windows, les
/// outils de sa distribution (`mingw64\bin`, `usr\bin`), que Git ajoute aussi pour ses hooks.
fn hook_path_front(runtime: &GitRuntime) -> Vec<PathBuf> {
    let Some(dir) = runtime
        .git()
        .and_then(|g| g.parent().map(Path::to_path_buf))
    else {
        return Vec::new();
    };
    let mut front = vec![dir.clone()];
    if cfg!(windows) {
        // …\Git\cmd\git.exe → …\Git
        if let Some(root) = dir.parent() {
            for sub in [["mingw64", "bin"], ["usr", "bin"]] {
                let tools = root.join(sub[0]).join(sub[1]);
                if tools.is_dir() {
                    front.push(tools);
                }
            }
        }
    }
    front
}

/// Résultat d'un hook : rien à faire, réussi, ou ignoré faute d'interpréteur.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HookRun {
    Missing,
    Passed,
    NoShell,
}

/// Lance un hook s'il existe (et est exécutable sous Unix), depuis la racine du dépôt.
/// Un code de sortie non nul donne `HookFailed`, avec la sortie du hook en détail.
pub fn run_hook(
    repo: &Repository,
    runtime: &GitRuntime,
    name: &str,
    args: &[&str],
) -> Result<HookRun> {
    run_hook_with_input(repo, runtime, name, args, None)
}

/// Comme [`run_hook`], avec un texte sur l'entrée standard du hook (`pre-push`).
pub fn run_hook_with_input(
    repo: &Repository,
    runtime: &GitRuntime,
    name: &str,
    args: &[&str],
    input: Option<&str>,
) -> Result<HookRun> {
    let Some(file) = hook_file(repo, name) else {
        return Ok(HookRun::Missing);
    };
    let Some(sh) = shell(runtime) else {
        return Ok(HookRun::NoShell);
    };
    let workdir = repo::workdir(repo)?;
    // PATH du hook : le Git de Gitsune en tête (les hooks appellent souvent `git`), les
    // outils de Git for Windows (dirname, sed…), puis le PATH du shell de connexion de
    // l'utilisateur (node, npx, python, dotnet… : une application lancée depuis le Dock ne
    // les voit pas, voir `user_env`).
    let path = crate::user_env::path_with(&hook_path_front(runtime));
    let build = |through_shell: bool| {
        // Sous Unix, le shebang du hook choisit l'interpréteur ; ailleurs, on passe par sh.
        let mut cmd = if through_shell {
            let mut c = Command::new(&sh);
            c.arg(file.to_string_lossy().replace('\\', "/"));
            c
        } else {
            Command::new(&file)
        };
        cmd.args(args)
            .current_dir(&workdir)
            .env("GIT_DIR", repo.path())
            .env("GIT_INDEX_FILE", repo.path().join("index"))
            .env_remove("GIT_WORK_TREE")
            .stdin(if input.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(path) = &path {
            cmd.env("PATH", path);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        cmd
    };
    let mut child = match build(!cfg!(unix)).spawn() {
        // Script sans shebang (ENOEXEC) : Git le lance alors avec sh, on fait de même.
        Err(e) if cfg!(unix) && e.raw_os_error() == Some(8) => build(true).spawn()?,
        other => other?,
    };
    if let (Some(text), Some(mut stdin)) = (input, child.stdin.take()) {
        use std::io::Write;
        // Un hook qui ne lit pas son entrée la ferme : l'erreur d'écriture est sans effet.
        let _ = stdin.write_all(text.as_bytes());
    }
    let out = child.wait_with_output()?;
    if out.status.success() {
        return Ok(HookRun::Passed);
    }
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    text.push_str(&String::from_utf8_lossy(&out.stderr));
    let text = text.trim();
    // Les dernières lignes portent en général la raison du refus.
    let tail: String = if text.chars().count() > 4000 {
        let skip = text.chars().count() - 4000;
        format!("…{}", text.chars().skip(skip).collect::<String>())
    } else {
        text.to_string()
    };
    Err(err!(HookFailed, name).detail(if tail.is_empty() {
        format!("code {}", out.status.code().unwrap_or(-1))
    } else {
        tail
    }))
}

/* ── Contexte des hooks ─────────────────────────────────────────────────── */

/// Hooks actifs pour les opérations lancées sur ce fil (commit, fusion, rebase,
/// checkout…). Sans contexte (tests, outils), aucune opération ne lance de hook.
#[derive(Debug, Clone)]
pub struct HookContext {
    pub runtime: GitRuntime,
    /// Faux : comme `--no-verify`, les hooks qui peuvent refuser (`pre-commit`,
    /// `commit-msg`, `pre-merge-commit`, `pre-rebase`, `pre-push`) sont sautés.
    pub verify: bool,
    /// Hooks globaux de Gitsune.
    pub global: GlobalHooks,
}

thread_local! {
    static CONTEXT: std::cell::RefCell<Option<HookContext>> = const { std::cell::RefCell::new(None) };
}

/// Exécute `work` avec les hooks de `context` (rétablit le contexte précédent ensuite).
pub fn with_hooks<T>(context: HookContext, work: impl FnOnce() -> T) -> T {
    let previous = CONTEXT.with(|c| c.replace(Some(context)));
    let result = work();
    CONTEXT.with(|c| *c.borrow_mut() = previous);
    result
}

fn context() -> Option<HookContext> {
    CONTEXT.with(|c| c.borrow().clone())
}

/// Hook qui peut refuser l'opération (sauté avec `--no-verify`).
pub fn verify_hook(repo: &Repository, name: &str, args: &[&str]) -> Result<()> {
    if let Some(ctx) = context().filter(|c| c.verify) {
        run_hook(repo, &ctx.runtime, name, args)?;
    }
    Ok(())
}

/// Hook de notification (`post-*`) : son échec n'annule rien.
pub fn notify_hook(repo: &Repository, name: &str, args: &[&str], input: Option<&str>) {
    if let Some(ctx) = context() {
        let _ = run_hook_with_input(repo, &ctx.runtime, name, args, input);
    }
}

/// Message d'un commit à créer : `prepare-commit-msg` (toujours), puis `commit-msg` (sauf
/// `--no-verify`), qui peuvent le réécrire. `source` : `message`, `merge`, `commit`…
/// (comme Git), avec le commit d'origine pour `commit` (amend).
pub fn commit_message(
    repo: &Repository,
    message: &str,
    source: &str,
    origin: Option<&str>,
) -> Result<String> {
    let Some(ctx) = context() else {
        return Ok(message.to_string());
    };
    let file = repo.path().join("COMMIT_EDITMSG");
    fs::write(&file, format!("{}\n", message.trim_end()))?;
    let arg = file.to_string_lossy().replace('\\', "/");
    let mut args = vec![arg.as_str(), source];
    if let Some(origin) = origin {
        args.push(origin);
    }
    let mut ran = run_hook(repo, &ctx.runtime, "prepare-commit-msg", &args)? == HookRun::Passed;
    if ctx.verify {
        ran |= run_hook(repo, &ctx.runtime, "commit-msg", &[&arg])? == HookRun::Passed;
    }
    if !ran {
        return Ok(message.to_string());
    }
    let text = fs::read_to_string(&file)?
        .lines()
        .filter(|l| !l.starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    if text.is_empty() {
        bail!(EmptyMessage);
    }
    Ok(text)
}

/// `post-checkout` après un changement de HEAD (`branch` : changement de branche).
pub fn after_checkout(repo: &Repository, previous: Option<git2::Oid>, branch: bool) {
    let zero = "0".repeat(40);
    let old = previous
        .map(|o| o.to_string())
        .unwrap_or_else(|| zero.clone());
    let new = repo::head_commit(repo)
        .ok()
        .flatten()
        .map(|c| c.id().to_string())
        .unwrap_or(zero);
    notify_hook(
        repo,
        "post-checkout",
        &[&old, &new, if branch { "1" } else { "0" }],
        None,
    );
}

/// Commit actuel de HEAD (avant une opération, pour `post-checkout` et `post-rewrite`).
pub fn head_id(repo: &Repository) -> Option<git2::Oid> {
    repo::head_commit(repo).ok().flatten().map(|c| c.id())
}

/// `post-rewrite` : couples « ancien nouveau » réécrits par `amend` ou `rebase`.
pub fn after_rewrite(repo: &Repository, command: &str, pairs: &[(String, String)]) {
    if pairs.is_empty() {
        return;
    }
    let input: String = pairs
        .iter()
        .map(|(old, new)| format!("{old} {new}\n"))
        .collect();
    notify_hook(repo, "post-rewrite", &[command], Some(&input));
}

/// `post-index-change` après une écriture de l'index (`workdir` : fichiers aussi modifiés).
pub fn after_index_change(path: &str, workdir: bool) {
    if let Ok(repo) = open(path) {
        notify_hook(
            &repo,
            "post-index-change",
            &[if workdir { "1" } else { "0" }, "0"],
            None,
        );
    }
}

/// Commit avec les hooks de Git : `pre-commit`, `prepare-commit-msg`, `commit-msg` (qui
/// peuvent réécrire le message), le commit, puis `post-commit` et, pour un amend,
/// `post-rewrite`. `verify` faux : comme `git commit --no-verify`.
pub fn commit_with_hooks(
    path: &str,
    message: &str,
    amend: bool,
    verify: bool,
    runtime: &GitRuntime,
) -> Result<String> {
    let global = context().map(|c| c.global).unwrap_or_default();
    with_hooks(
        HookContext {
            runtime: runtime.clone(),
            verify,
            global,
        },
        || {
            let repo = open(path)?;
            let message = message.trim().to_string();
            if message.is_empty() {
                bail!(EmptyMessage);
            }
            verify_hook(&repo, "pre-commit", &[])?;
            let previous = head_id(&repo);
            let origin = previous.filter(|_| amend).map(|o| o.to_string());
            let message = commit_message(
                &repo,
                &message,
                if amend { "commit" } else { "message" },
                origin.as_deref(),
            )?;
            let id = crate::index::commit_in(&repo, &message, amend)?;
            notify_hook(&repo, "post-commit", &[], None);
            if let Some(old) = origin {
                after_rewrite(&repo, "amend", &[(old, id.clone())]);
            }
            Ok(id)
        },
    )
}

/// Hook `pre-push` avant un push fait par Gitsune : arguments (remote, URL) et lignes
/// « réf. locale, SHA local, réf. distante, SHA distant » sur l'entrée standard, comme Git.
/// Le SHA distant est celui de la branche de suivi (dernier fetch), sinon des zéros.
pub fn run_pre_push(path: &str, options: &PushOptions, runtime: &GitRuntime) -> Result<HookRun> {
    let repo = open(path)?;
    let plan = crate::remote::push_plan(&repo, options)?;
    let zero = "0".repeat(40);
    let remote_sha = repo
        .refname_to_id(&plan.tracking)
        .map(|id| id.to_string())
        .unwrap_or_else(|_| zero.clone());
    let mut input = format!(
        "{} {} {} {}\n",
        plan.refname, plan.local, plan.target, remote_sha
    );
    for tag in &plan.tags {
        let name = format!("refs/tags/{tag}");
        if let Ok(id) = repo.refname_to_id(&name) {
            input.push_str(&format!("{name} {id} {name} {zero}\n"));
        }
    }
    let url = repo
        .find_remote(&plan.remote_name)
        .ok()
        .and_then(|r| {
            r.pushurl()
                .ok()
                .flatten()
                .or(r.url().ok())
                .map(str::to_string)
        })
        .unwrap_or_default();
    run_hook_with_input(
        &repo,
        runtime,
        "pre-push",
        &[&plan.remote_name, &url],
        Some(&input),
    )
}

/* ── reference-transaction ─────────────────────────────────────────────── */

/// Références (directes) du dépôt, et HEAD s'il est détaché.
fn ref_snapshot(repo: &Repository) -> std::collections::BTreeMap<String, git2::Oid> {
    let mut refs = std::collections::BTreeMap::new();
    if let Ok(iter) = repo.references() {
        for reference in iter.flatten() {
            if let (Ok(name), Some(id)) = (reference.name(), reference.target()) {
                refs.insert(name.to_string(), id);
            }
        }
    }
    if repo.head_detached().unwrap_or(false) {
        if let Some(id) = head_id(repo) {
            refs.insert("HEAD".into(), id);
        }
    }
    refs
}

/// Opération qui modifie des références, encadrée par le hook `reference-transaction` :
/// les changements sont présentés au hook (`prepared`) une fois faits ; s'il refuse, les
/// références reviennent à leur état précédent (`aborted`) et l'opération échoue, sinon
/// `committed`. Comme avec Git, un refus ne défait pas les fichiers de la copie de travail
/// (checkout, fusion) : seules les références sont restaurées.
pub fn ref_transaction<T>(path: &str, work: impl FnOnce() -> Result<T>) -> Result<T> {
    let watched = open(path)
        .ok()
        .filter(|repo| hook_file(repo, "reference-transaction").is_some());
    let Some(repo) = watched else {
        return work();
    };
    let before = ref_snapshot(&repo);
    let result = work()?;
    let after = ref_snapshot(&repo);
    let mut changes = Vec::new();
    for (name, old) in &before {
        match after.get(name) {
            Some(new) if new == old => {}
            Some(new) => changes.push((name.clone(), Some(*old), Some(*new))),
            None => changes.push((name.clone(), Some(*old), None)),
        }
    }
    for (name, new) in &after {
        if !before.contains_key(name) {
            changes.push((name.clone(), None, Some(*new)));
        }
    }
    if changes.is_empty() {
        return Ok(result);
    }
    let zero = "0".repeat(40);
    let text = |id: Option<git2::Oid>| id.map(|i| i.to_string()).unwrap_or_else(|| zero.clone());
    let input: String = changes
        .iter()
        .map(|(name, old, new)| format!("{} {} {name}\n", text(*old), text(*new)))
        .collect();
    let runtime = context().map(|c| c.runtime).unwrap_or_default();
    let run = |state: &str| {
        run_hook_with_input(
            &repo,
            &runtime,
            "reference-transaction",
            &[state],
            Some(&input),
        )
    };
    match run("prepared") {
        Ok(_) => {
            let _ = run("committed");
            Ok(result)
        }
        Err(error) => {
            for (name, old, _) in &changes {
                let _ = match old {
                    Some(id) if name == "HEAD" => repo.set_head_detached(*id),
                    Some(id) => repo
                        .reference(name, *id, true, "reference-transaction: aborted")
                        .map(|_| ()),
                    None => repo.find_reference(name).and_then(|mut r| r.delete()),
                };
            }
            let _ = run("aborted");
            Err(error)
        }
    }
}
