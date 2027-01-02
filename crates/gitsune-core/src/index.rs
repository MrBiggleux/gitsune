//! Index (zone de préparation) et commits.

use std::path::{Path, PathBuf};

use git2::{build::CheckoutBuilder, ApplyLocation, ApplyOptions, Repository};

use crate::diff::workdir_diff;
use crate::error::Result;
use crate::lfs::{self, GitRuntime};
use crate::repo::{self, open};
use crate::types::{DiffOptions, LineRef};

pub fn stage(path: &str, files: &[String]) -> Result<()> {
    stage_with(path, files, &GitRuntime::default())
}

/// Indexe des fichiers (ou des dossiers non suivis entiers). Un fichier suivi par LFS
/// passe par `git lfs clean` : l'index reçoit son pointeur, pas son contenu.
pub fn stage_with(path: &str, files: &[String], runtime: &GitRuntime) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let lfs = lfs::declares_lfs(&repo);
    let mut index = repo.index()?;
    // Fichiers LFS rencontrés dans les dossiers, indexés ensuite par `git lfs clean`.
    let mut lfs_files: Vec<PathBuf> = Vec::new();
    for file in files {
        let full = dir.join(file);
        if full.symlink_metadata().is_ok() {
            if full.is_dir() {
                // Dossier non suivi : tout son contenu.
                let mut skip = |rel: &Path, _: &[u8]| -> i32 {
                    if lfs && lfs::is_lfs_file(&repo, rel) {
                        lfs_files.push(rel.to_path_buf());
                        1
                    } else {
                        0
                    }
                };
                index.add_all(
                    [format!("{file}/*")],
                    git2::IndexAddOption::DEFAULT,
                    Some(&mut skip),
                )?;
            } else if lfs && lfs::is_lfs_file(&repo, Path::new(file)) {
                lfs_files.push(PathBuf::from(file));
            } else {
                index.add_path(Path::new(file))?;
            }
        } else {
            match index.remove_path(Path::new(file)) {
                Ok(()) => {}
                Err(e) if e.code() == git2::ErrorCode::NotFound => {}
                Err(e) => return Err(e.into()),
            }
        }
    }
    lfs::stage_lfs_many(&repo, &mut index, &lfs_files, runtime)?;
    index.write()?;
    Ok(())
}

pub fn unstage(path: &str, files: &[String]) -> Result<()> {
    let repo = open(path)?;
    match repo::head_commit(&repo)? {
        Some(head) => {
            // Cas courant (des fichiers, pas de conflit) : chaque entrée est remise comme
            // dans HEAD, sans comparer tout l'index à toute la liste comme `reset_default`
            // (près d'une seconde pour 5 000 fichiers d'un dépôt qui en compte 20 000).
            let tree = head.tree()?;
            let mut index = repo.index()?;
            match unstage_plan(&tree, &index, files) {
                Some(plan) => {
                    for (file, entry) in files.iter().zip(plan) {
                        match entry {
                            Some(entry) => index.add(&entry)?,
                            None => index.remove_path(Path::new(file))?,
                        }
                    }
                    index.write()?;
                }
                None => repo.reset_default(Some(head.as_object()), files)?,
            }
        }
        None => {
            // Pas encore de commit : on retire simplement de l'index.
            let mut index = repo.index()?;
            for file in files {
                let _ = index.remove_path(Path::new(file));
            }
            index.write()?;
        }
    }
    Ok(())
}

/// Pour chaque fichier à désindexer, l'entrée de HEAD à remettre dans l'index (`None` :
/// absent de HEAD, à retirer). `None` pour l'ensemble dès qu'un chemin demande la lecture
/// d'un motif par libgit2 : dossier, motif (`*`, `?`, `[`), fichier en conflit, chemin
/// absent de l'index comme de HEAD.
fn unstage_plan(
    tree: &git2::Tree,
    index: &git2::Index,
    files: &[String],
) -> Option<Vec<Option<git2::IndexEntry>>> {
    let zero = git2::IndexTime::new(0, 0);
    files
        .iter()
        .map(|file| {
            if file.is_empty() || file.ends_with('/') || file.contains(['*', '?', '[', '\\']) {
                return None;
            }
            let path = Path::new(file);
            if (1..=3).any(|stage| index.get_path(path, stage).is_some()) {
                return None;
            }
            match tree.get_path(path) {
                Ok(entry) => match entry.kind() {
                    Some(git2::ObjectType::Blob | git2::ObjectType::Commit) => {
                        Some(Some(git2::IndexEntry {
                            ctime: zero,
                            mtime: zero,
                            dev: 0,
                            ino: 0,
                            mode: entry.filemode() as u32,
                            uid: 0,
                            gid: 0,
                            file_size: 0,
                            id: entry.id(),
                            flags: 0,
                            flags_extended: 0,
                            path: file.as_bytes().to_vec(),
                        }))
                    }
                    _ => None,
                },
                Err(e) if e.code() == git2::ErrorCode::NotFound => {
                    index.get_path(path, 0).map(|_| None)
                }
                Err(_) => None,
            }
        })
        .collect()
}

/// Abandonne les modifications non indexées (fichiers non suivis : supprimés).
pub fn discard(path: &str, files: &[String]) -> Result<()> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    // Suivi ou non : une lecture de l'index pour tous les fichiers (« Tout abandonner » sur
    // 5 000 fichiers faisait 5 000 statuts). Absent de l'index, à toutes les étapes d'un
    // conflit comprises : non suivi (ou suppression indexée, recréé), donc supprimé.
    let index = repo.index()?;
    let in_index =
        |file: &str| (0..=3).any(|stage| index.get_path(Path::new(file), stage).is_some());
    let mut tracked = Vec::new();
    for file in files {
        // Chemins venus de l'interface : relatifs au dépôt, sans racine ni `..` (lire
        // l'index avec un autre chemin fait paniquer git2).
        let relative = Path::new(file)
            .components()
            .all(|part| matches!(part, std::path::Component::Normal(_)));
        if file.is_empty() || !relative {
            bail!(UnsafePath, file);
        }
        if !in_index(file) {
            // Non suivi : supprimé, donc confiné au dépôt (dossier lié, `.git`) avant tout.
            let full = crate::ai::safe_entry(&dir, file)?;
            if full.is_dir() {
                std::fs::remove_dir_all(&full)?;
            } else if full.symlink_metadata().is_ok() {
                std::fs::remove_file(&full)?;
            }
        } else {
            tracked.push(file);
        }
    }
    if tracked.is_empty() {
        return Ok(());
    }
    drop(index);
    let restore = |paths: &[&String]| -> Result<()> {
        let mut checkout = CheckoutBuilder::new();
        checkout.force().disable_pathspec_match(true);
        for file in paths {
            checkout.path(file.as_str())?;
        }
        repo.checkout_index(None, Some(&mut checkout))?;
        Ok(())
    };
    restore(&tracked)?;
    // Fichiers encore modifiés : seules les fins de ligne (ou l'encodage) diffèrent d'une
    // version que les filtres (`text=auto`, `core.autocrlf`) jugent identique. L'extraction
    // ne les réécrit donc pas, alors que l'état les voit modifiés (taille de l'index périmée).
    // Supprimés puis extraits de nouveau : le fichier et l'index sont remis d'accord.
    let mut options = git2::StatusOptions::new();
    options
        .include_untracked(false)
        .disable_pathspec_match(true);
    for file in &tracked {
        options.pathspec(file.as_str())?;
    }
    let stuck: Vec<&String> = repo
        .statuses(Some(&mut options))?
        .iter()
        .filter(|s| s.status().is_wt_modified())
        .filter_map(|s| {
            let path = s.path().ok()?.to_string();
            tracked.iter().copied().find(|f| **f == path)
        })
        .collect();
    if !stuck.is_empty() {
        for file in &stuck {
            let full = dir.join(file.as_str());
            if full.is_file() {
                std::fs::remove_file(&full)?;
            }
        }
        restore(&stuck)?;
    }
    Ok(())
}

/// Applique un seul bloc d'un diff.
fn apply_hunk(
    repo: &Repository,
    diff: &git2::Diff<'_>,
    hunk: usize,
    location: ApplyLocation,
) -> Result<()> {
    let mut seen = 0usize;
    let mut found = false;
    let mut opts = ApplyOptions::new();
    opts.hunk_callback(|h| {
        if h.is_none() {
            return false;
        }
        let keep = seen == hunk;
        found |= keep;
        seen += 1;
        keep
    });
    repo.apply(diff, location, Some(&mut opts))?;
    drop(opts);
    if !found {
        bail!(HunkNotFound);
    }
    Ok(())
}

/// Indexe (`staged` faux) ou désindexe (`staged` vrai) le bloc `hunk` du fichier, tel
/// qu'affiché par `diff(Workdir { staged }, view)` avec les mêmes réglages `view`.
pub fn stage_hunk(
    path: &str,
    file: &str,
    hunk: usize,
    staged: bool,
    view: &DiffOptions,
) -> Result<()> {
    let repo = open(path)?;
    // Espaces ignorés : le bloc affiché ne s'applique pas tel quel au fichier réel ; ses
    // lignes modifiées passent par l'indexation de lignes.
    if view.ignore_whitespace {
        let lines = hunk_lines(&repo, file, staged, hunk, view)?;
        return stage_lines_in(&repo, file, staged, &lines, view);
    }
    let diff = workdir_diff(&repo, file, staged, staged, view)?;
    apply_hunk(&repo, &diff, hunk, ApplyLocation::Index)
}

/// Abandonne un bloc non indexé de la copie de travail.
pub fn discard_hunk(path: &str, file: &str, hunk: usize, view: &DiffOptions) -> Result<()> {
    let repo = open(path)?;
    if view.ignore_whitespace {
        let lines = hunk_lines(&repo, file, false, hunk, view)?;
        return discard_lines_in(&repo, file, &lines, view);
    }
    let diff = workdir_diff(&repo, file, false, true, view)?;
    apply_hunk(&repo, &diff, hunk, ApplyLocation::WorkDir)
}

/// Indexe (`staged` faux) ou désindexe (`staged` vrai) seulement les lignes choisies du
/// fichier, telles qu'affichées par `diff(Workdir { staged }, view)` : les autres
/// modifications restent où elles sont.
pub fn stage_lines(
    path: &str,
    file: &str,
    staged: bool,
    lines: &[LineRef],
    view: &DiffOptions,
) -> Result<()> {
    stage_lines_in(&open(path)?, file, staged, lines, view)
}

fn stage_lines_in(
    repo: &Repository,
    file: &str,
    staged: bool,
    lines: &[LineRef],
    view: &DiffOptions,
) -> Result<()> {
    let (diff, lines) = real_lines(repo, file, staged, lines, view)?;
    // Désindexer : les lignes choisies sont retirées de l'index (patch inverse).
    let patch = partial_patch(&diff, file, &lines, staged)?;
    let patch = git2::Diff::from_buffer(&patch)?;
    repo.apply(&patch, ApplyLocation::Index, None)?;
    Ok(())
}

/// Abandonne seulement les lignes choisies des modifications non indexées.
pub fn discard_lines(path: &str, file: &str, lines: &[LineRef], view: &DiffOptions) -> Result<()> {
    discard_lines_in(&open(path)?, file, lines, view)
}

fn discard_lines_in(
    repo: &Repository,
    file: &str,
    lines: &[LineRef],
    view: &DiffOptions,
) -> Result<()> {
    let (diff, lines) = real_lines(repo, file, false, lines, view)?;
    let patch = partial_patch(&diff, file, &lines, true)?;
    let patch = git2::Diff::from_buffer(&patch)?;
    repo.apply(&patch, ApplyLocation::WorkDir, None)?;
    Ok(())
}

/// Toutes les lignes du bloc `hunk` du diff affiché (les lignes de contexte sont ignorées
/// ensuite).
fn hunk_lines(
    repo: &Repository,
    file: &str,
    staged: bool,
    hunk: usize,
    view: &DiffOptions,
) -> Result<Vec<LineRef>> {
    let shown = workdir_diff(repo, file, staged, false, view)?;
    let Some(patch) = git2::Patch::from_diff(&shown, 0)? else {
        bail!(HunkNotFound);
    };
    if hunk >= patch.num_hunks() {
        bail!(HunkNotFound);
    }
    let count = patch.num_lines_in_hunk(hunk)?;
    Ok((0..count).map(|line| LineRef { hunk, line }).collect())
}

/// Diff réel du fichier et lignes choisies dans ce diff. Sans réglage particulier, c'est le
/// diff affiché. Espaces ignorés : le diff affiché masque des modifications d'espaces et ses
/// blocs ne correspondent pas au contenu réel du fichier. Les lignes choisies y sont donc
/// retrouvées par leur numéro (côté ancien pour une suppression, nouveau pour un ajout) dans
/// le diff complet : seules les modifications visibles sont prises, celles des espaces
/// restent où elles sont.
fn real_lines<'r>(
    repo: &'r Repository,
    file: &str,
    staged: bool,
    lines: &[LineRef],
    view: &DiffOptions,
) -> Result<(git2::Diff<'r>, Vec<LineRef>)> {
    use std::collections::HashSet;
    let shown = workdir_diff(repo, file, staged, false, view)?;
    if !view.ignore_whitespace {
        return Ok((shown, lines.to_vec()));
    }
    let Some(patch) = git2::Patch::from_diff(&shown, 0)? else {
        bail!(HunkNotFound);
    };
    let mut wanted: HashSet<(char, u32)> = HashSet::new();
    for r in lines {
        let Ok(line) = patch.line_in_hunk(r.hunk, r.line) else {
            bail!(HunkNotFound);
        };
        match line.origin() {
            '-' => wanted.extend(line.old_lineno().map(|n| ('-', n))),
            '+' => wanted.extend(line.new_lineno().map(|n| ('+', n))),
            _ => {}
        }
    }
    let real = workdir_diff(
        repo,
        file,
        staged,
        false,
        &DiffOptions {
            ignore_whitespace: false,
            ..*view
        },
    )?;
    let mut out = Vec::new();
    if let Some(patch) = git2::Patch::from_diff(&real, 0)? {
        for h in 0..patch.num_hunks() {
            for l in 0..patch.num_lines_in_hunk(h)? {
                let line = patch.line_in_hunk(h, l)?;
                let number = match line.origin() {
                    '-' => line.old_lineno(),
                    '+' => line.new_lineno(),
                    _ => None,
                };
                if number.is_some_and(|n| wanted.contains(&(line.origin(), n))) {
                    out.push(LineRef { hunk: h, line: l });
                }
            }
        }
    }
    Ok((real, out))
}

/// Chemin d'un en-tête de patch, entre guillemets à la façon de Git s'il le faut
/// (espaces, guillemets, caractères non ASCII en octal).
fn patch_path(prefix: &str, path: &str) -> String {
    let full = format!("{prefix}{path}");
    let plain = full
        .bytes()
        .all(|b| b.is_ascii_graphic() && b != b'"' && b != b'\\');
    if plain {
        return full;
    }
    let mut out = String::from("\"");
    for b in full.bytes() {
        match b {
            b'"' => out.push_str("\\\""),
            b'\\' => out.push_str("\\\\"),
            b'\t' => out.push_str("\\t"),
            b'\n' => out.push_str("\\n"),
            0x20..=0x7e => out.push(b as char),
            _ => out.push_str(&format!("\\{b:03o}")),
        }
    }
    out.push('"');
    out
}

/// Patch qui n'applique que les lignes choisies du diff (un seul fichier).
///
/// Sens direct (indexer) : une suppression non choisie redevient du contexte, un ajout non
/// choisi disparaît. Sens inverse (`reverse` : désindexer, abandonner), sur le contenu
/// d'arrivée : un ajout choisi est retiré, un ajout non choisi devient du contexte, une
/// suppression choisie est rétablie, une suppression non choisie disparaît.
fn partial_patch(
    diff: &git2::Diff<'_>,
    file: &str,
    lines: &[LineRef],
    reverse: bool,
) -> Result<Vec<u8>> {
    use std::collections::HashSet;
    use std::fmt::Write;
    let chosen: HashSet<(usize, usize)> = lines.iter().map(|l| (l.hunk, l.line)).collect();
    let Some(patch) = git2::Patch::from_diff(diff, 0)? else {
        bail!(HunkNotFound);
    };
    let delta = patch.delta();
    if delta.flags().is_binary() || delta.status() == git2::Delta::Deleted {
        bail!(LinesUnsupported, file);
    }
    let created = !reverse && matches!(delta.status(), git2::Delta::Added | git2::Delta::Untracked);
    let path = delta
        .new_file()
        .path()
        .or(delta.old_file().path())
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|| file.to_string());

    // Octets bruts : un fichier qui n'est pas en UTF-8 reste intact.
    let mut body: Vec<u8> = Vec::new();
    let mut changed = 0usize;
    // Décalage des débuts de blocs côté arrivée (lignes ajoutées moins retirées avant).
    let mut offset: i64 = 0;
    for h in 0..patch.num_hunks() {
        let (hunk, count) = patch.hunk(h)?;
        let mut out: Vec<(u8, &[u8])> = Vec::new();
        let (mut old, mut new, mut picked) = (0u32, 0u32, 0usize);
        for l in 0..count {
            let line = patch.line_in_hunk(h, l)?;
            let selected = chosen.contains(&(h, l));
            let origin = match (line.origin(), reverse) {
                (' ', _) => b' ',
                ('-', false) if selected => b'-',
                ('-', false) => b' ',
                ('+', false) if selected => b'+',
                ('+', false) => continue,
                ('+', true) if selected => b'-',
                ('+', true) => b' ',
                ('-', true) if selected => b'+',
                ('-', true) => continue,
                // « Pas de retour à la ligne en fin de fichier » : rendu avec sa ligne.
                _ => continue,
            };
            if origin != b' ' {
                picked += 1;
            }
            match origin {
                b' ' => {
                    old += 1;
                    new += 1;
                }
                b'-' => old += 1,
                _ => new += 1,
            }
            out.push((origin, line.content()));
        }
        if picked == 0 {
            continue;
        }
        changed += picked;
        let old_start = if reverse {
            hunk.new_start()
        } else {
            hunk.old_start()
        };
        // Un bloc sans ligne de départ (fichier vide) commence à 0, sinon à 1 au moins.
        let start_of = |start: u32, lines: u32| if lines == 0 { start } else { start.max(1) };
        let new_start = (i64::from(old_start) + offset).max(0) as u32;
        body.extend_from_slice(
            format!(
                "@@ -{},{old} +{},{new} @@\n",
                start_of(old_start, old),
                start_of(new_start, new)
            )
            .as_bytes(),
        );
        for (origin, text) in out {
            body.push(origin);
            body.extend_from_slice(text);
            if !text.ends_with(b"\n") {
                body.extend_from_slice(b"\n\\ No newline at end of file\n");
            }
        }
        offset += i64::from(new) - i64::from(old);
    }
    if changed == 0 {
        bail!(NoLinesSelected);
    }
    let mut head = format!(
        "diff --git {} {}\n",
        patch_path("a/", &path),
        patch_path("b/", &path)
    );
    if created {
        let _ = writeln!(
            head,
            "new file mode {:o}",
            u32::from(delta.new_file().mode())
        );
        let _ = writeln!(head, "--- /dev/null");
    } else {
        let _ = writeln!(head, "--- {}", patch_path("a/", &path));
    }
    let _ = writeln!(head, "+++ {}", patch_path("b/", &path));
    let mut out = head.into_bytes();
    out.extend(body);
    Ok(out)
}

/// Commits à donner comme parents en plus de HEAD (fusion en cours).
pub fn merge_heads(repo: &Repository) -> Vec<git2::Oid> {
    std::fs::read_to_string(repo.path().join("MERGE_HEAD"))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| git2::Oid::from_str(l.trim()).ok())
        .collect()
}

/// Valide l'index ; renvoie l'identifiant du commit créé.
pub fn commit(path: &str, message: &str, amend: bool) -> Result<String> {
    let repo = open(path)?;
    commit_in(&repo, message, amend)
}

pub fn commit_in(repo: &Repository, message: &str, amend: bool) -> Result<String> {
    let message = message.trim();
    if message.is_empty() {
        bail!(EmptyMessage);
    }
    let message = format!("{message}\n");
    let sig = repo::signature(repo)?;
    let mut index = repo.index()?;
    if index.has_conflicts() {
        bail!(Conflicts);
    }
    let tree_id = index.write_tree()?;
    let tree = repo.find_tree(tree_id)?;
    let head = repo::head_commit(repo)?;

    if amend {
        let head = head.ok_or_else(|| err!(UnbornHead))?;
        // Signé si le dépôt le demande (`commit.gpgsign`), comme les autres commits.
        let id = crate::signing::amend(repo, &head, &sig, &message, &tree)?;
        return Ok(id.to_string());
    }

    let merging = repo.state() == git2::RepositoryState::Merge;
    let extra = if merging {
        merge_heads(repo)
    } else {
        Vec::new()
    };
    let unchanged = match &head {
        Some(head) => head.tree_id() == tree_id,
        None => index.is_empty(),
    };
    if unchanged && !merging {
        bail!(NothingToCommit);
    }
    let mut parents = Vec::new();
    if let Some(head) = head {
        parents.push(head);
    }
    for id in extra {
        parents.push(repo.find_commit(id)?);
    }
    let refs: Vec<&git2::Commit<'_>> = parents.iter().collect();
    let id = crate::signing::commit(repo, &sig, &sig, &message, &tree, &refs)?;
    if merging {
        repo.cleanup_state()?;
    }
    Ok(id.to_string())
}

pub fn head_message(path: &str) -> Result<String> {
    let repo = open(path)?;
    let head = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
    Ok(String::from_utf8_lossy(head.message_bytes())
        .trim_end()
        .to_string())
}
