//! Git LFS : motifs suivis (.gitattributes) et appel du binaire `git lfs`.
//!
//! libgit2 ne gère pas LFS : les transferts passent par Git et Git LFS, embarqués dans les
//! ressources de l'application (`resources/git`, voir scripts/git-bundle.mjs) ou installés.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use git2::{AttrCheckFlags, Index, IndexEntry, IndexTime, Oid, Repository};
use globset::{GlobBuilder, GlobSetBuilder};

use crate::attributes::glob_of;
use crate::error::Result;
use crate::repo::{self, open};
use crate::types::{LfsInfo, LfsPatternFiles, LfsStatus};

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
    pub fn command(&self, git: &Path) -> Command {
        let mut cmd = Command::new(git);
        if let Some(dir) = &self.bundled {
            if git.starts_with(dir) {
                let exec = dir.join("libexec").join("git-core");
                if exec.is_dir() {
                    cmd.env("GIT_EXEC_PATH", &exec);
                }
            }
        }
        // git lfs doit trouver git-lfs : on ajoute son dossier en tête du PATH. Le reste
        // vient du shell de connexion de l'utilisateur : les hooks et les assistants
        // d'identification lancés par ce Git y trouvent leurs outils (voir `user_env`).
        let front: Vec<PathBuf> = self
            .lfs()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .into_iter()
            .collect();
        if let Some(path) = crate::user_env::path_with(&front) {
            cmd.env("PATH", path);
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

/// Version de git-lfs, lue une fois par programme (un processus lancé à chaque ouverture
/// d'un dépôt coûte des dizaines de millisecondes, davantage sous Windows).
fn lfs_version(runtime: &GitRuntime) -> Option<String> {
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    static VERSIONS: OnceLock<Mutex<HashMap<PathBuf, Option<String>>>> = OnceLock::new();
    let lfs = runtime.lfs()?;
    let cache = VERSIONS.get_or_init(Default::default);
    if let Some(known) = cache.lock().ok()?.get(&lfs) {
        return known.clone();
    }
    let version = read_lfs_version(&lfs);
    cache.lock().ok()?.insert(lfs, version.clone());
    version
}

fn read_lfs_version(lfs: &Path) -> Option<String> {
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
    let text = repo::read_no_follow(&attributes_path(&repo)?);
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
    let mut text = repo::read_no_follow(&file);
    if !lfs_patterns(&text).iter().any(|p| p == pattern) {
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&format!("{pattern} filter=lfs diff=lfs merge=lfs -text\n"));
        repo::write_no_follow(&file, text.as_bytes(), false)?;
    }
    lfs_info(path, runtime)
}

pub fn lfs_untrack(path: &str, pattern: &str, runtime: &GitRuntime) -> Result<LfsInfo> {
    let repo = open(path)?;
    let file = attributes_path(&repo)?;
    let text = repo::read_no_follow(&file);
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
    repo::write_no_follow(&file, out.as_bytes(), false)?;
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

/// Identification d'un transfert LFS : jeton d'un compte, pour l'URL de son remote.
pub struct LfsAuth {
    /// URL du remote dont le compte a donné le jeton.
    pub url: String,
    pub user: String,
    pub token: String,
}

/// Origine HTTPS d'une URL (`https://hôte[:port]/`), sans identifiants ni chemin ; `None`
/// pour toute autre URL (HTTP en clair, SSH…).
fn https_origin(url: &str) -> Option<String> {
    let url = url.trim();
    if !crate::remote::is_https(url) {
        return None;
    }
    let rest = &url[8..];
    let authority = rest.split(['/', '?', '#']).next()?;
    let host = authority.rsplit('@').next()?;
    (!host.is_empty()).then(|| format!("https://{}/", host.to_ascii_lowercase()))
}

/// Lance `git <args>` dans la copie de travail. Le jeton éventuel passe par
/// l'environnement (GIT_CONFIG_COUNT…), jamais par les arguments (visibles des autres
/// processus), et seulement pour l'hôte du remote en HTTPS (`http.<origine>.extraHeader`) :
/// un `lfs.url` venu du dépôt (`.lfsconfig`) vers un autre serveur ne le reçoit pas.
/// Renvoie la sortie standard.
fn run_git(
    runtime: &GitRuntime,
    dir: &Path,
    args: &[&str],
    auth: Option<&LfsAuth>,
) -> Result<String> {
    let git = runtime.git().ok_or_else(|| err!(GitUnavailable))?;
    if runtime.lfs().is_none() {
        bail!(LfsUnavailable);
    }
    let mut cmd = runtime.command(&git);
    cmd.args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0");
    if let Some((auth, origin)) = auth.and_then(|a| Some((a, https_origin(&a.url)?))) {
        cmd.env("GIT_CONFIG_COUNT", "1")
            .env("GIT_CONFIG_KEY_0", format!("http.{origin}.extraHeader"))
            .env("GIT_CONFIG_VALUE_0", basic_auth(&auth.user, &auth.token));
    }
    let out = cmd.output()?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err!(CommandFailed, format!("git {}", args.join(" "))).detail(err));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// `git lfs install --local` puis `git lfs pull`.
pub fn lfs_pull(path: &str, runtime: &GitRuntime, auth: Option<LfsAuth>) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    for args in [&["lfs", "install", "--local"][..], &["lfs", "pull"][..]] {
        run_git(
            runtime,
            &dir,
            args,
            auth.as_ref().filter(|_| args[1] == "pull"),
        )?;
    }
    Ok(())
}

/// `git lfs install --local` : filtres LFS configurés pour ce dépôt (et hooks LFS).
pub fn lfs_install(path: &str, runtime: &GitRuntime) -> Result<()> {
    let repo = open(path)?;
    run_git(
        runtime,
        &repo::workdir(&repo)?,
        &["lfs", "install", "--local"],
        None,
    )?;
    Ok(())
}

/// `git lfs prune` : supprime du cache local les objets qui ne servent plus (ni à HEAD,
/// ni aux commits récents, ni à ce qui reste à pousser). Renvoie les octets libérés.
pub fn lfs_prune(path: &str, runtime: &GitRuntime) -> Result<u64> {
    let repo = open(path)?;
    let cache = repo.path().join("lfs").join("objects");
    let before = dir_size(&cache).0;
    run_git(runtime, &repo::workdir(&repo)?, &["lfs", "prune"], None)?;
    Ok(before.saturating_sub(dir_size(&cache).0))
}

/// Taille maximale d'un pointeur LFS (au-delà, ce n'en est pas un).
const POINTER_MAX: u64 = 1024;
/// Fichiers donnés en exemple.
const SAMPLES: usize = 5;

/// Taille de l'objet désigné par un pointeur LFS, ou `None` si ce n'en est pas un.
pub fn pointer_size(data: &[u8]) -> Option<u64> {
    let text = std::str::from_utf8(data).ok()?;
    if !text.starts_with("version https://git-lfs.github.com/spec/") {
        return None;
    }
    text.lines()
        .find_map(|l| l.strip_prefix("size "))
        .and_then(|n| n.trim().parse().ok())
}

/// Fichier de la copie de travail resté à l'état de pointeur (contenu non téléchargé).
fn worktree_is_pointer(file: &Path) -> bool {
    let Ok(meta) = fs::metadata(file) else {
        return false;
    };
    if meta.len() > POINTER_MAX {
        return false;
    }
    fs::read(file).is_ok_and(|data| pointer_size(&data).is_some())
}

/// Taille et nombre de fichiers d'un dossier (récursif).
fn dir_size(dir: &Path) -> (u64, usize) {
    let mut total = (0, 0);
    let mut stack = vec![dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            match entry.file_type() {
                Ok(t) if t.is_dir() => stack.push(entry.path()),
                Ok(t) if t.is_file() => {
                    total.0 += entry.metadata().map(|m| m.len()).unwrap_or(0);
                    total.1 += 1;
                }
                _ => {}
            }
        }
    }
    total
}

/// Le dépôt déclare-t-il des fichiers LFS (`filter=lfs` dans ses fichiers d'attributs) ?
/// Vérification rapide avant d'interroger les attributs fichier par fichier.
pub fn declares_lfs(repo: &Repository) -> bool {
    let mut files = vec![repo.path().join("info").join("attributes")];
    if let Some(dir) = repo.workdir() {
        files.push(dir.join(".gitattributes"));
    }
    files
        .iter()
        .any(|f| fs::read_to_string(f).is_ok_and(|t| t.contains("filter=lfs")))
}

/// Un fichier (chemin relatif) est-il suivi par LFS d'après les attributs ?
pub fn is_lfs_file(repo: &Repository, rel: &Path) -> bool {
    matches!(
        repo.get_attr(rel, "filter", AttrCheckFlags::FILE_THEN_INDEX),
        Ok(Some("lfs"))
    )
}

/// Entrée d'index pour `rel` : les informations de la copie de travail (taille, dates…),
/// comme Git, et l'objet `id` (le pointeur) : la copie de travail reste « inchangée ».
fn index_entry(rel: &Path, id: Oid, meta: &fs::Metadata) -> IndexEntry {
    let time = |t: std::io::Result<SystemTime>| {
        t.ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| IndexTime::new(d.as_secs() as i32, d.subsec_nanos()))
            .unwrap_or_else(|| IndexTime::new(0, 0))
    };
    let path = rel.to_string_lossy().replace('\\', "/").into_bytes();
    #[cfg(unix)]
    let (ctime, dev, ino, uid, gid, exec) = {
        use std::os::unix::fs::MetadataExt;
        (
            IndexTime::new(meta.ctime() as i32, meta.ctime_nsec() as u32),
            meta.dev() as u32,
            meta.ino() as u32,
            meta.uid(),
            meta.gid(),
            meta.mode() & 0o111 != 0,
        )
    };
    #[cfg(not(unix))]
    let (ctime, dev, ino, uid, gid, exec) = (time(meta.created()), 0, 0, 0, 0, false);
    IndexEntry {
        ctime,
        mtime: time(meta.modified()),
        dev,
        ino,
        mode: if exec { 0o100755 } else { 0o100644 },
        uid,
        gid,
        file_size: meta.len() as u32,
        id,
        flags: path.len().min(0xfff) as u16,
        flags_extended: 0,
        path,
    }
}

/// Indexe un fichier suivi par LFS comme le fait Git : `git lfs clean` range son contenu
/// dans .git/lfs/objects et renvoie le pointeur, seul enregistré dans l'index (libgit2
/// n'exécute pas les filtres externes).
pub fn stage_lfs(
    repo: &Repository,
    index: &mut Index,
    rel: &Path,
    runtime: &GitRuntime,
) -> Result<()> {
    let root = repo::workdir(repo)?;
    let pointer = clean(&root, rel, runtime)?;
    add_pointer(repo, index, &root, rel, &pointer)
}

/// Indexe plusieurs fichiers suivis par LFS : leurs pointeurs sont calculés sur plusieurs
/// fils (un processus `git lfs clean` par fichier : l'un après l'autre, des centaines de
/// fichiers prenaient des dizaines de secondes), puis l'index les reçoit dans l'ordre.
pub fn stage_lfs_many(
    repo: &Repository,
    index: &mut Index,
    files: &[PathBuf],
    runtime: &GitRuntime,
) -> Result<()> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    if files.is_empty() {
        return Ok(());
    }
    let root = repo::workdir(repo)?;
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1)
        .clamp(1, 8)
        .min(files.len());
    let next = AtomicUsize::new(0);
    let pointers: std::sync::Mutex<Vec<Option<Result<Vec<u8>>>>> =
        std::sync::Mutex::new(files.iter().map(|_| None).collect());
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(rel) = files.get(i) else {
                    break;
                };
                let pointer = clean(&root, rel, runtime);
                if let Ok(mut pointers) = pointers.lock() {
                    pointers[i] = Some(pointer);
                }
            });
        }
    });
    let pointers = pointers
        .into_inner()
        .map_err(|_| err!(CommandFailed, "git lfs clean"))?;
    for (rel, pointer) in files.iter().zip(pointers) {
        let pointer = pointer.ok_or_else(|| err!(CommandFailed, "git lfs clean"))??;
        add_pointer(repo, index, &root, rel, &pointer)?;
    }
    Ok(())
}

/// Pointeur LFS du fichier `rel` de la copie de travail `root` (`git lfs clean`, qui range
/// aussi son contenu dans .git/lfs/objects).
fn clean(root: &Path, rel: &Path, runtime: &GitRuntime) -> Result<Vec<u8>> {
    let full = root.join(rel);
    let git = runtime.git().ok_or_else(|| err!(GitUnavailable))?;
    if runtime.lfs().is_none() {
        bail!(LfsUnavailable);
    }
    let mut cmd = runtime.command(&git);
    cmd.args(["lfs", "clean", "--"])
        .arg(rel)
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    // Contenu envoyé depuis un autre fil : le pointeur (petit) est lu pendant ce temps.
    let mut input = fs::File::open(&full)?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| err!(CommandFailed, "git lfs clean"))?;
    let writer = std::thread::spawn(move || std::io::copy(&mut input, &mut stdin));
    let out = child.wait_with_output()?;
    let _ = writer.join();
    let subject = format!("git lfs clean {}", rel.display());
    if !out.status.success() {
        let detail = String::from_utf8_lossy(&out.stderr);
        return Err(err!(CommandFailed, subject).detail(detail));
    }
    if pointer_size(&out.stdout).is_none() {
        bail!(CommandFailed, subject);
    }
    Ok(out.stdout)
}

/// Enregistre dans l'index le pointeur LFS du fichier `rel`.
fn add_pointer(
    repo: &Repository,
    index: &mut Index,
    root: &Path,
    rel: &Path,
    pointer: &[u8],
) -> Result<()> {
    let id = repo.blob(pointer)?;
    let meta = fs::metadata(root.join(rel))?;
    index.add(&index_entry(rel, id, &meta))?;
    Ok(())
}

/// Motifs LFS du .gitattributes racine, compilés ensemble.
fn pattern_set(patterns: &[String]) -> (globset::GlobSet, Vec<usize>) {
    let mut builder = GlobSetBuilder::new();
    let mut owners = Vec::new();
    for (i, pattern) in patterns.iter().enumerate() {
        let glob = glob_of(pattern).and_then(|g| {
            GlobBuilder::new(&g)
                .literal_separator(true)
                .backslash_escape(true)
                .build()
                .ok()
        });
        if let Some(glob) = glob {
            builder.add(glob);
            owners.push(i);
        }
    }
    (
        builder
            .build()
            .unwrap_or_else(|_| globset::GlobSet::empty()),
        owners,
    )
}

/// Fichiers suivis couverts par un motif LFS : (chemin, objet indexé, motifs concernés).
fn lfs_candidates(
    repo: &Repository,
    patterns: &[String],
) -> Result<Vec<(String, Oid, Vec<usize>)>> {
    let (set, owners) = pattern_set(patterns);
    if set.is_empty() {
        return Ok(Vec::new());
    }
    let index = repo.index()?;
    let mut hits = Vec::new();
    let mut out = Vec::new();
    for entry in index.iter() {
        if (entry.flags >> 12) & 0x3 != 0 || entry.mode == 0o160000 {
            continue;
        }
        let rel = String::from_utf8_lossy(&entry.path).into_owned();
        set.matches_into(Path::new(&rel), &mut hits);
        if !hits.is_empty() {
            out.push((rel, entry.id, hits.iter().map(|&h| owners[h]).collect()));
        }
    }
    Ok(out)
}

/// Objet indexé : taille de l'objet LFS s'il s'agit d'un pointeur.
fn indexed_pointer(odb: &git2::Odb, id: Oid) -> Option<u64> {
    let (size, _) = odb.read_header(id).ok()?;
    if size as u64 > POINTER_MAX {
        return None;
    }
    odb.read(id).ok().and_then(|o| pointer_size(o.data()))
}

/// État détaillé : motifs et fichiers concernés, pointeurs, contenus non téléchargés,
/// fichiers restés hors LFS, cache local. Seuls les fichiers couverts par un motif sont lus.
pub fn lfs_status(path: &str, runtime: &GitRuntime) -> Result<LfsStatus> {
    let repo = open(path)?;
    let root = repo::workdir(&repo)?;
    let text = fs::read_to_string(attributes_path(&repo)?).unwrap_or_default();
    let patterns = lfs_patterns(&text);
    let odb = repo.odb()?;
    let mut status = LfsStatus {
        version: lfs_version(runtime),
        installed: repo.config().is_ok_and(|c| {
            c.get_string("filter.lfs.process").is_ok() || c.get_string("filter.lfs.smudge").is_ok()
        }),
        ..Default::default()
    };
    status.available = status.version.is_some();
    let mut counts = vec![0; patterns.len()];
    for (rel, id, owners) in lfs_candidates(&repo, &patterns)? {
        for owner in owners {
            counts[owner] += 1;
        }
        match indexed_pointer(&odb, id) {
            Some(size) => {
                status.files += 1;
                status.size += size;
                if worktree_is_pointer(&root.join(&rel)) {
                    status.missing += 1;
                    if status.missing_samples.len() < SAMPLES {
                        status.missing_samples.push(rel);
                    }
                }
            }
            None => {
                status.unconverted += 1;
                if status.unconverted_samples.len() < SAMPLES {
                    status.unconverted_samples.push(rel);
                }
            }
        }
    }
    status.patterns = patterns
        .into_iter()
        .zip(counts)
        .map(|(pattern, files)| LfsPatternFiles { pattern, files })
        .collect();
    (status.cache_size, status.cache_objects) = dir_size(&repo.path().join("lfs").join("objects"));
    Ok(status)
}

/// Passe dans LFS les fichiers couverts par un motif mais indexés en entier : leur pointeur
/// remplace leur contenu dans l'index (à commiter ; l'historique passé n'est pas réécrit).
/// Renvoie le nombre de fichiers convertis.
pub fn lfs_convert(path: &str, runtime: &GitRuntime) -> Result<usize> {
    let repo = open(path)?;
    let root = repo::workdir(&repo)?;
    let text = fs::read_to_string(attributes_path(&repo)?).unwrap_or_default();
    let odb = repo.odb()?;
    let todo: Vec<String> = lfs_candidates(&repo, &lfs_patterns(&text))?
        .into_iter()
        .filter(|(rel, id, _)| indexed_pointer(&odb, *id).is_none() && root.join(rel).is_file())
        .map(|(rel, _, _)| rel)
        .collect();
    let mut index = repo.index()?;
    let files: Vec<PathBuf> = todo.iter().map(PathBuf::from).collect();
    stage_lfs_many(&repo, &mut index, &files, runtime)?;
    index.write()?;
    Ok(todo.len())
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

    #[test]
    fn jeton_limite_a_l_origine_https() {
        assert_eq!(
            https_origin("https://moi@GitHub.com:8443/a/b.git").as_deref(),
            Some("https://github.com:8443/")
        );
        assert_eq!(
            https_origin("HTTPS://dev.azure.com/org/p/_git/r").as_deref(),
            Some("https://dev.azure.com/")
        );
        assert_eq!(https_origin("http://github.com/a/b.git"), None);
        assert_eq!(https_origin("git@github.com:a/b.git"), None);
        assert_eq!(https_origin("https:///a"), None);
    }
}
