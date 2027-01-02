//! Ouverture d'un dépôt, informations générales, références et historique.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use git2::{BranchType, Oid, Repository, RepositoryState, StatusOptions};

use crate::error::Result;
use crate::hosted::parse_remote_url;
use crate::mentions;
use crate::types::{
    CommitPage, CommitSummary, HeadInfo, LogOptions, RefInfo, RefKind, RemoteInfo, RepoInfo,
    RepoState, Signature,
};

/// Ouvre le dépôt qui contient `path` (le dossier lui-même ou un parent).
pub fn open(path: &str) -> Result<Repository> {
    // Un fichier (glissé sur la fenêtre, par exemple) ouvre le dépôt qui le contient.
    let start = Path::new(path);
    let start = match start.parent() {
        Some(parent) if start.is_file() => parent,
        _ => start,
    };
    let discovered = match Repository::discover(start) {
        // Refusé pour son propriétaire alors que Git lui fait confiance : nouvel essai.
        Err(e) if e.code() == git2::ErrorCode::Owner && crate::ownership::repair_trust(start) => {
            Repository::discover(start)
        }
        other => other,
    };
    let repo = discovered.map_err(|e| {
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

/// Chemin d'un fichier de la copie de travail, sûr pour une écriture : relatif, sans `..`,
/// et sans dossier parent qui soit un lien symbolique (un lien versionné dans le dépôt
/// mènerait l'écriture hors de la copie de travail).
pub fn worktree_path(dir: &Path, rel: &str) -> Result<PathBuf> {
    use std::path::Component;
    let rel_path = Path::new(rel);
    let mut full = dir.to_path_buf();
    let mut parts = rel_path.components().peekable();
    if parts.peek().is_none() {
        bail!(UnsafePath, rel);
    }
    while let Some(part) = parts.next() {
        let Component::Normal(name) = part else {
            bail!(UnsafePath, rel);
        };
        full.push(name);
        let is_link = full
            .symlink_metadata()
            .is_ok_and(|m| m.file_type().is_symlink());
        if is_link && parts.peek().is_some() {
            bail!(UnsafePath, rel);
        }
    }
    Ok(full)
}

/// Écrit un fichier sans jamais suivre de lien symbolique : un lien à cet endroit est
/// remplacé par un fichier ordinaire (`replace_link`, comme Git à l'extraction), sinon
/// refusé (`.gitignore` versionné comme lien vers `~/.bashrc`, par exemple).
pub fn write_no_follow(file: &Path, content: &[u8], replace_link: bool) -> Result<()> {
    if file
        .symlink_metadata()
        .is_ok_and(|m| m.file_type().is_symlink())
    {
        if !replace_link {
            bail!(UnsafePath, file.to_string_lossy());
        }
        std::fs::remove_file(file)?;
    }
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(file, content)?;
    Ok(())
}

/// Contenu d'un fichier texte, vide s'il manque ou si c'est un lien symbolique (jamais
/// le contenu de sa cible, qui peut être hors du dépôt).
pub fn read_no_follow(file: &Path) -> String {
    match file.symlink_metadata() {
        Ok(m) if m.file_type().is_symlink() => String::new(),
        _ => std::fs::read_to_string(file).unwrap_or_default(),
    }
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
    opts.initial_head("main")?;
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
        issues: mentions::mentions(&String::from_utf8_lossy(commit.message_bytes())),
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
        upstream_gone: false,
        ahead: 0,
        behind: 0,
    };
    match repo.head() {
        Ok(head) => {
            info.commit = head.target().map(|o| o.to_string());
            if head.is_branch() {
                info.branch = head.shorthand().ok().map(str::to_string);
                if let Ok(name) = head.name() {
                    if let Some(state) = Upstreams::new(repo).state(name) {
                        info.upstream = Some(state.name);
                        info.upstream_gone = state.gone;
                        info.ahead = state.ahead;
                        info.behind = state.behind;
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
    Upstreams::new(repo).of(refname)
}

/// État de la branche suivie d'une branche locale.
pub struct UpstreamState {
    pub name: String,
    pub ahead: usize,
    pub behind: usize,
    pub gone: bool,
}

/// Branches suivies de plusieurs branches locales, lues dans un seul instantané de la
/// configuration : `branch_upstream_name` relit toute la configuration à chaque appel
/// (environ 1 ms par branche, plus de 100 ms pour 120 branches à chaque rechargement).
pub struct Upstreams<'r> {
    repo: &'r Repository,
    config: Option<git2::Config>,
    remotes: std::collections::HashMap<String, Option<git2::Remote<'r>>>,
}

impl<'r> Upstreams<'r> {
    pub fn new(repo: &'r Repository) -> Self {
        Self {
            repo,
            config: repo.config().and_then(|mut c| c.snapshot()).ok(),
            remotes: Default::default(),
        }
    }

    /// Nom complet de la branche suivie (comme `git_branch_upstream_name`) : `merge` de la
    /// branche, traduit par le refspec de récupération de son remote (`.` : branche locale).
    fn name(&mut self, refname: &str) -> Option<String> {
        let short = refname.strip_prefix("refs/heads/")?;
        let config = self.config.as_ref()?;
        let remote = config.get_string(&format!("branch.{short}.remote")).ok()?;
        let merge = config.get_string(&format!("branch.{short}.merge")).ok()?;
        if remote.is_empty() || merge.is_empty() {
            return None;
        }
        if remote == "." {
            return Some(merge);
        }
        let repo = self.repo;
        let found = self
            .remotes
            .entry(remote.clone())
            .or_insert_with(|| repo.find_remote(&remote).ok());
        let spec = found
            .as_ref()?
            .refspecs()
            .find(|spec| spec.direction() == git2::Direction::Fetch && spec.src_matches(&merge))?;
        let name = spec.transform(&merge).ok()?;
        name.as_str().ok().map(str::to_string)
    }

    pub fn of(&mut self, refname: &str) -> Option<(String, usize, usize)> {
        self.state(refname).map(|s| (s.name, s.ahead, s.behind))
    }

    /// Branche suivie (nom court), commit de la branche locale et commit suivi ; `None` pour
    /// ce dernier : branche suivie configurée mais absente (supprimée sur le serveur).
    /// L'écart n'est pas calculé : `refs` les demande tous ensemble (`ahead_behind_many`).
    pub fn target(&mut self, refname: &str) -> Option<(String, git2::Oid, Option<git2::Oid>)> {
        let upstream = self.name(refname)?;
        let local = self.repo.refname_to_id(refname).ok()?;
        let name = upstream
            .strip_prefix("refs/remotes/")
            .unwrap_or(&upstream)
            .to_string();
        Some((name, local, self.repo.refname_to_id(&upstream).ok()))
    }

    /// Branche suivie, écart et absence (configurée mais supprimée sur le serveur).
    pub fn state(&mut self, refname: &str) -> Option<UpstreamState> {
        let (name, local, remote) = self.target(refname)?;
        Some(match remote {
            Some(remote) => {
                let (ahead, behind) = crate::history::ahead_behind(self.repo, local, remote);
                UpstreamState {
                    name,
                    ahead,
                    behind,
                    gone: false,
                }
            }
            None => UpstreamState {
                name,
                ahead: 0,
                behind: 0,
                gone: true,
            },
        })
    }
}

/// Clé du `.git/config` qui désigne le remote principal choisi par l'utilisateur.
pub const PRIMARY_REMOTE: &str = "gitsune.primaryRemote";

/// Remote principal choisi (`gitsune.primaryRemote`), s'il y en a un.
pub fn primary_remote(repo: &Repository) -> Option<String> {
    repo.config()
        .ok()?
        .get_string(PRIMARY_REMOTE)
        .ok()
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
}

pub fn remotes(repo: &Repository) -> Result<Vec<RemoteInfo>> {
    let primary = primary_remote(repo);
    let mut out = Vec::new();
    for name in strings(&repo.remotes()?) {
        if let Ok(remote) = repo.find_remote(&name) {
            let url = remote.url().unwrap_or_default().to_string();
            out.push(RemoteInfo {
                primary: primary.as_deref() == Some(name.as_str()),
                name,
                hosted: parse_remote_url(&url),
                push_url: remote.pushurl().ok().flatten().map(str::to_string),
                url,
            });
        }
    }
    Ok(out)
}

/// Remote principal parmi ceux que `keep` retient, pour parler à l'hébergeur (pull
/// requests, issues, Actions, avatars…) : le remote principal choisi s'il est hébergé, sinon
/// `origin` s'il l'est, sinon le premier remote hébergé. Même règle que `mainRemote` de
/// l'interface (src/lib/actions.ts).
pub fn main_hosted_by(
    remotes: &[RemoteInfo],
    keep: impl Fn(&RemoteInfo) -> bool,
) -> Option<&RemoteInfo> {
    let ok = |r: &&RemoteInfo| r.hosted.is_some() && keep(r);
    remotes
        .iter()
        .filter(ok)
        .find(|r| r.primary)
        .or_else(|| remotes.iter().filter(ok).find(|r| r.name == "origin"))
        .or_else(|| remotes.iter().find(ok))
}

/// Remote principal hébergé (voir `main_hosted_by`).
pub fn main_hosted(remotes: &[RemoteInfo]) -> Option<&RemoteInfo> {
    main_hosted_by(remotes, |_| true)
}

/// Remote principal, hébergé ou non : `main_hosted`, sinon `origin`, sinon le premier.
pub fn main_remote(remotes: &[RemoteInfo]) -> Option<&RemoteInfo> {
    main_hosted(remotes)
        .or_else(|| remotes.iter().find(|r| r.name == "origin"))
        .or(remotes.first())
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
    info_with(path, true)
}

/// Informations du dépôt ; sans `counts`, le nombre de fichiers modifiés et en conflit
/// reste à 0 : leur calcul parcourt toute la copie de travail (plusieurs secondes sur des
/// centaines de milliers de fichiers), et l'interface le déduit déjà de l'état complet
/// (`diff::status`) qu'elle charge de toute façon.
pub fn info_with(path: &str, counts: bool) -> Result<RepoInfo> {
    let repo = open(path)?;
    info_of(&repo, counts)
}

pub fn info_of(repo: &Repository, counts: bool) -> Result<RepoInfo> {
    let dir = workdir(repo)?;
    let (changes, conflicts) = if counts { change_counts(repo)? } else { (0, 0) };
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
/// Commit visé et date d'un objet (commit, ou tag annoté : date du tag), par identifiant :
/// les objets sont immuables, la réponse vaut pour toujours (et pour tout dépôt qui l'a).
/// Évite de relire 10 000 tags de CI et les commits des branches à chaque rechargement.
static PEELED: Mutex<Option<HashMap<Oid, (Oid, i64)>>> = Mutex::new(None);
/// Au-delà, le cache repart de zéro (mémoire bornée).
const PEELED_MAX: usize = 200_000;

/// Commit visé par `target` et sa date (celle du tag annoté s'il y en a un), mis en cache.
fn peeled(repo: &Repository, target: Oid) -> Option<(Oid, i64)> {
    if let Some(found) = PEELED
        .lock()
        .ok()
        .and_then(|cache| cache.as_ref()?.get(&target).copied())
    {
        return Some(found);
    }
    let object = repo.find_object(target, None).ok()?;
    // Tags annotés : le commit visé, pas l'objet tag ; date d'ajout : celle du tagger.
    let tagged = object
        .as_tag()
        .and_then(|tag| tag.tagger().map(|t| t.when().seconds()));
    let commit = object.peel_to_commit().ok()?;
    let found = (
        commit.id(),
        tagged.unwrap_or_else(|| commit.committer().when().seconds()),
    );
    if let Ok(mut cache) = PEELED.lock() {
        let cache = cache.get_or_insert_with(HashMap::new);
        if cache.len() >= PEELED_MAX {
            cache.clear();
        }
        cache.insert(target, found);
    }
    Some(found)
}

pub fn refs(path: &str) -> Result<Vec<RefInfo>> {
    let repo = open(path)?;
    let head_name = repo
        .head()
        .ok()
        .and_then(|h| h.name().ok().map(str::to_string));
    let mut out = Vec::new();
    let mut upstreams = Upstreams::new(&repo);
    // Branches locales suivies : (rang dans `out`, commit local, commit suivi).
    let mut tracked = Vec::new();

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
            upstream_gone: false,
            ahead: 0,
            behind: 0,
            time: peeled(&repo, target).map(|(_, time)| time),
        };
        if kind == BranchType::Local {
            if let Some((upstream, local, remote)) = upstreams.target(name) {
                info.upstream = Some(upstream);
                match remote {
                    Some(remote) => tracked.push((out.len(), local, remote)),
                    None => info.upstream_gone = true,
                }
            }
        }
        out.push(info);
    }
    // Écarts de toutes les branches suivies d'un coup : ceux qui ne sont pas en cache sont
    // calculés sur plusieurs fils (à l'ouverture d'un dépôt de centaines de branches, un
    // parcours de l'historique par branche, l'un après l'autre, prenait des secondes).
    let pairs: Vec<_> = tracked
        .iter()
        .map(|&(_, local, remote)| (local, remote))
        .collect();
    let gaps = crate::history::ahead_behind_many(&repo, &pairs);
    for (&(index, ..), (ahead, behind)) in tracked.iter().zip(gaps) {
        out[index].ahead = ahead;
        out[index].behind = behind;
    }

    // Tags : une seule lecture des références (`packed-refs` compris), au lieu d'une
    // recherche par nom pour chacun ; commit visé et date depuis le cache `PEELED`.
    let mut tags = Vec::new();
    for reference in repo.references_glob("refs/tags/*")? {
        let Ok(reference) = reference else {
            continue;
        };
        let Ok(full) = reference.name() else {
            continue;
        };
        let target = match reference.target() {
            Some(target) => target,
            // Tag symbolique (rare) : résolu.
            None => match reference.resolve().ok().and_then(|r| r.target()) {
                Some(target) => target,
                None => continue,
            },
        };
        let Some((commit, time)) = peeled(&repo, target) else {
            continue;
        };
        tags.push(RefInfo {
            name: full.to_string(),
            shorthand: full.trim_start_matches("refs/tags/").to_string(),
            kind: RefKind::Tag,
            target: commit.to_string(),
            is_head: false,
            upstream: None,
            upstream_gone: false,
            ahead: 0,
            behind: 0,
            time: Some(time),
        });
    }
    // Même ordre qu'avant (`tag_names` : par nom).
    tags.sort_by(|a, b| a.shorthand.cmp(&b.shorthand));
    out.extend(tags);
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
    let ids = crate::history::ordered_ids(&repo, tip, &stashes, &options.hidden)?;
    let mut commits = Vec::with_capacity(options.limit.min(ids.len()));
    for id in ids.iter().skip(options.skip).take(options.limit) {
        let commit = repo.find_commit(*id)?;
        let mut summary = summary_of(&commit);
        if stashes.contains(id) {
            summary.parents.truncate(1);
        }
        commits.push(summary);
    }
    let has_more = ids.len() > options.skip.saturating_add(options.limit);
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
