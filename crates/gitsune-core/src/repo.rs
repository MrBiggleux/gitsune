//! Ouverture d'un dépôt, informations générales, références et historique.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use git2::{BranchType, Oid, Repository, RepositoryState, Sort, StatusOptions};

use crate::error::Result;
use crate::hosted::parse_remote_url;
use crate::types::{
    CommitPage, CommitSummary, HeadInfo, LogOptions, RefInfo, RefKind, RemoteInfo, RepoInfo,
    RepoState, Signature,
};

/// Ouvre le dépôt qui contient `path` (le dossier lui-même ou un parent).
pub fn open(path: &str) -> Result<Repository> {
    let repo = Repository::discover(path).map_err(|e| {
        if e.code() == git2::ErrorCode::NotFound {
            err!(NotARepo, path)
        } else {
            e.into()
        }
    })?;
    if repo.is_bare() {
        bail!(BareRepo, repo.path().to_string_lossy());
    }
    Ok(repo)
}

/// Dossier de travail, sans séparateur final.
pub fn workdir(repo: &Repository) -> Result<PathBuf> {
    let dir = repo
        .workdir()
        .ok_or_else(|| err!(BareRepo, repo.path().to_string_lossy()))?;
    let text = dir.to_string_lossy();
    let trimmed = text.trim_end_matches(['/', '\\']);
    Ok(PathBuf::from(if trimmed.is_empty() {
        &*text
    } else {
        trimmed
    }))
}

/// Chaînes d'un `StringArray` (noms de remotes, de tags…).
pub fn strings(array: &git2::string_array::StringArray) -> Vec<String> {
    array
        .iter_bytes()
        .map(|b| String::from_utf8_lossy(b).into_owned())
        .collect()
}

pub fn workdir_string(repo: &Repository) -> Result<String> {
    Ok(workdir(repo)?.to_string_lossy().into_owned())
}

pub fn init(path: &str) -> Result<RepoInfo> {
    std::fs::create_dir_all(path)?;
    if Repository::open(path).is_ok() {
        bail!(AlreadyRepo, path);
    }
    let mut opts = git2::RepositoryInitOptions::new();
    opts.initial_head("main");
    Repository::init_opts(path, &opts)?;
    info(path)
}

pub fn state(repo: &Repository) -> RepoState {
    match repo.state() {
        RepositoryState::Clean => RepoState::Clean,
        RepositoryState::Merge => RepoState::Merge,
        RepositoryState::Revert | RepositoryState::RevertSequence => RepoState::Revert,
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => RepoState::CherryPick,
        RepositoryState::Bisect => RepoState::Bisect,
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => RepoState::Rebase,
        RepositoryState::ApplyMailbox | RepositoryState::ApplyMailboxOrRebase => {
            RepoState::ApplyMailbox
        }
    }
}

pub fn signature_of(sig: &git2::Signature<'_>) -> Signature {
    Signature {
        name: String::from_utf8_lossy(sig.name_bytes()).into_owned(),
        email: String::from_utf8_lossy(sig.email_bytes()).into_owned(),
        time: sig.when().seconds(),
    }
}

pub fn summary_of(commit: &git2::Commit<'_>) -> CommitSummary {
    CommitSummary {
        id: commit.id().to_string(),
        parents: commit.parent_ids().map(|p| p.to_string()).collect(),
        author: signature_of(&commit.author()),
        committer: signature_of(&commit.committer()),
        summary: commit
            .summary_bytes()
            .map(|s| String::from_utf8_lossy(s).into_owned())
            .unwrap_or_default(),
    }
}

/// Branche courante, commit, branche suivie et écart.
pub fn head_info(repo: &Repository) -> Result<HeadInfo> {
    let detached = repo.head_detached().unwrap_or(false);
    let mut info = HeadInfo {
        branch: None,
        commit: None,
        detached,
        unborn: false,
        upstream: None,
        ahead: 0,
        behind: 0,
    };
    match repo.head() {
        Ok(head) => {
            info.commit = head.target().map(|o| o.to_string());
            if head.is_branch() {
                info.branch = head.shorthand().ok().map(str::to_string);
                if let Ok(name) = head.name() {
                    if let Some((upstream, ahead, behind)) = upstream_of(repo, name) {
                        info.upstream = Some(upstream);
                        info.ahead = ahead;
                        info.behind = behind;
                    }
                }
            }
        }
        Err(e) if e.code() == git2::ErrorCode::UnbornBranch => {
            info.unborn = true;
            // HEAD pointe vers une branche qui n'existe pas encore.
            if let Ok(head) = repo.find_reference("HEAD") {
                if let Ok(Some(target)) = head.symbolic_target() {
                    info.branch = Some(target.trim_start_matches("refs/heads/").to_string());
                }
            }
        }
        Err(e) => return Err(e.into()),
    }
    Ok(info)
}

/// Branche suivie d'une branche locale (`refs/heads/x`) et écart (en avance, en retard).
pub fn upstream_of(repo: &Repository, refname: &str) -> Option<(String, usize, usize)> {
    let upstream = repo.branch_upstream_name(refname).ok()?;
    let upstream = upstream.as_str().ok()?.to_string();
    let local = repo.refname_to_id(refname).ok()?;
    let short = upstream
        .strip_prefix("refs/remotes/")
        .unwrap_or(&upstream)
        .to_string();
    match repo.refname_to_id(&upstream) {
        Ok(remote) => {
            let (ahead, behind) = repo.graph_ahead_behind(local, remote).unwrap_or((0, 0));
            Some((short, ahead, behind))
        }
        // Branche suivie configurée mais absente (supprimée sur le serveur).
        Err(_) => Some((short, 0, 0)),
    }
}

pub fn remotes(repo: &Repository) -> Result<Vec<RemoteInfo>> {
    let mut out = Vec::new();
    for name in strings(&repo.remotes()?) {
        if let Ok(remote) = repo.find_remote(&name) {
            let url = remote.url().unwrap_or_default().to_string();
            out.push(RemoteInfo {
                name,
                hosted: parse_remote_url(&url),
                push_url: remote.pushurl().ok().flatten().map(str::to_string),
                url,
            });
        }
    }
    Ok(out)
}

/// Nombre de fichiers modifiés et de fichiers en conflit.
pub fn change_counts(repo: &Repository) -> Result<(usize, usize)> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(false)
        .exclude_submodules(true);
    let statuses = repo.statuses(Some(&mut opts))?;
    let conflicts = statuses
        .iter()
        .filter(|s| s.status().is_conflicted())
        .count();
    Ok((statuses.len(), conflicts))
}

pub fn info(path: &str) -> Result<RepoInfo> {
    let repo = open(path)?;
    info_of(&repo)
}

pub fn info_of(repo: &Repository) -> Result<RepoInfo> {
    let dir = workdir(repo)?;
    let (changes, conflicts) = change_counts(repo)?;
    Ok(RepoInfo {
        path: dir.to_string_lossy().into_owned(),
        name: dir_name(&dir),
        head: head_info(repo)?,
        state: state(repo),
        remotes: remotes(repo)?,
        changes,
        conflicts,
    })
}

pub fn dir_name(dir: &Path) -> String {
    dir.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| dir.to_string_lossy().into_owned())
}

/// Branches locales, distantes et tags.
pub fn refs(path: &str) -> Result<Vec<RefInfo>> {
    let repo = open(path)?;
    let head_name = repo
        .head()
        .ok()
        .and_then(|h| h.name().ok().map(str::to_string));
    let mut out = Vec::new();

    for branch in repo.branches(None)? {
        let (branch, kind) = branch?;
        let reference = branch.get();
        let Ok(name) = reference.name() else {
            continue;
        };
        // origin/HEAD : simple alias de la branche par défaut du serveur.
        if reference.symbolic_target_bytes().is_some() || name.ends_with("/HEAD") {
            continue;
        }
        let Some(target) = reference.resolve().ok().and_then(|r| r.target()) else {
            continue;
        };
        let shorthand = reference.shorthand().unwrap_or(name).to_string();
        let mut info = RefInfo {
            name: name.to_string(),
            shorthand,
            kind: if kind == BranchType::Local {
                RefKind::Local
            } else {
                RefKind::Remote
            },
            target: target.to_string(),
            is_head: head_name.as_deref() == Some(name),
            upstream: None,
            ahead: 0,
            behind: 0,
            time: repo
                .find_commit(target)
                .ok()
                .map(|c| c.committer().when().seconds()),
        };
        if kind == BranchType::Local {
            if let Some((upstream, ahead, behind)) = upstream_of(&repo, name) {
                info.upstream = Some(upstream);
                info.ahead = ahead;
                info.behind = behind;
            }
        }
        out.push(info);
    }

    for name in strings(&repo.tag_names(None)?) {
        let full = format!("refs/tags/{name}");
        let Ok(reference) = repo.find_reference(&full) else {
            continue;
        };
        // Tags annotés : le commit visé, pas l'objet tag.
        let Ok(commit) = reference.peel_to_commit() else {
            continue;
        };
        // Date d'ajout : celle du tag annoté (tagger), sinon celle du commit.
        let tagged = reference
            .peel_to_tag()
            .ok()
            .and_then(|tag| tag.tagger().map(|t| t.when().seconds()));
        out.push(RefInfo {
            name: full,
            shorthand: name,
            kind: RefKind::Tag,
            target: commit.id().to_string(),
            is_head: false,
            upstream: None,
            ahead: 0,
            behind: 0,
            time: Some(tagged.unwrap_or_else(|| commit.committer().when().seconds())),
        });
    }
    Ok(out)
}

/// Identifiants des remises, de la plus récente à la plus ancienne.
pub fn stash_ids(repo: &mut Repository) -> Vec<Oid> {
    let mut ids = Vec::new();
    let _ = repo.stash_foreach(|_, _, id| {
        ids.push(*id);
        true
    });
    ids
}

/// Historique de toutes les branches, tags et HEAD (ou d'une seule branche avec
/// `options.branch`), du plus récent au plus ancien, dans un ordre topologique (un commit
/// apparaît toujours avant ses parents).
pub fn log(path: &str, options: &LogOptions) -> Result<CommitPage> {
    let mut repo = open(path)?;
    // Branche seule : son sommet, ou erreur `RefNotFound` (branche supprimée entre-temps).
    let tip = match &options.branch {
        Some(name) => Some(resolve_commit(&repo, name)?.id()),
        None => None,
    };
    let mut stashes: HashSet<Oid> = if options.include_stashes {
        stash_ids(&mut repo).into_iter().collect()
    } else {
        HashSet::new()
    };
    // Branche seule : on ne garde que les remises faites sur son historique.
    if let Some(tip) = tip {
        stashes.retain(|id| {
            repo.find_commit(*id)
                .ok()
                .and_then(|c| c.parent_id(0).ok())
                .is_some_and(|base| {
                    base == tip || repo.graph_descendant_of(tip, base).unwrap_or(false)
                })
        });
    }
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    match tip {
        Some(tip) => walk.push(tip)?,
        None => {
            walk.push_glob("refs/heads")?;
            walk.push_glob("refs/remotes")?;
            walk.push_glob("refs/tags")?;
            if repo.head().is_ok() {
                walk.push_head()?;
            }
        }
    }
    for id in &stashes {
        walk.push(*id)?;
    }
    // Les commits internes d'une remise (index, fichiers non suivis) n'ont pas leur place
    // dans le graphe : seul le premier parent d'une remise est gardé.
    let mut internal = HashSet::new();
    for id in &stashes {
        if let Ok(commit) = repo.find_commit(*id) {
            internal.extend(commit.parent_ids().skip(1));
        }
    }

    let mut commits = Vec::with_capacity(options.limit.min(10_000));
    let mut has_more = false;
    let mut index = 0usize;
    for id in walk {
        let id = id?;
        if internal.contains(&id) {
            continue;
        }
        index += 1;
        if index <= options.skip {
            continue;
        }
        if commits.len() >= options.limit {
            has_more = true;
            break;
        }
        let commit = repo.find_commit(id)?;
        let mut summary = summary_of(&commit);
        if stashes.contains(&id) {
            summary.parents.truncate(1);
        }
        commits.push(summary);
    }
    Ok(CommitPage { commits, has_more })
}

/// Résout un nom (branche, branche distante, tag, identifiant) en commit.
pub fn resolve_commit<'r>(repo: &'r Repository, spec: &str) -> Result<git2::Commit<'r>> {
    let object = repo
        .revparse_single(spec)
        .map_err(|_| err!(RefNotFound, spec))?;
    Ok(object.peel_to_commit()?)
}

/// Commit pointé par HEAD (`None` : dépôt vide).
pub fn head_commit(repo: &Repository) -> Result<Option<git2::Commit<'_>>> {
    match repo.head() {
        Ok(head) => Ok(Some(head.peel_to_commit()?)),
        Err(e)
            if e.code() == git2::ErrorCode::UnbornBranch
                || e.code() == git2::ErrorCode::NotFound =>
        {
            Ok(None)
        }
        Err(e) => Err(e.into()),
    }
}

/// Identité de l'auteur, depuis la configuration (user.name, user.email).
pub fn signature(repo: &Repository) -> Result<git2::Signature<'static>> {
    repo.signature().map_err(|_| err!(NoIdentity))
}

/// Nom et adresse de la configuration globale.
pub fn global_identity() -> crate::types::Identity {
    crate::identity::global_identity()
}
