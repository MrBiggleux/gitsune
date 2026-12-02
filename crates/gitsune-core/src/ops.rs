//! Branches, fusion, rebase, cherry-pick, revert, reset, tags et opérations en cours.

use std::cell::RefCell;
use std::collections::HashSet;
use std::time::{Duration, Instant};

use crate::hooks;
use git2::{
    build::CheckoutBuilder, AnnotatedCommit, BranchType, CheckoutNotificationType, Commit,
    ErrorCode, Oid, RebaseOptions, Repository, RepositoryState, ResetType, Status, StatusOptions,
    Tree,
};

use crate::error::{Error, Result};
use crate::index::{commit_in, merge_heads};
use crate::repo::{self, open};
use crate::types::{MergeOptions, MergeOutcome, RebaseOutcome, ResetMode};

/// Extraction des opérations qui écrivent des marqueurs de conflit (fusion avec commit,
/// rebase, cherry-pick, revert). `allow_conflicts` veut dire pour libgit2 « faire les mises
/// à jour sûres et sauter en silence les fichiers modifiés localement » : il n'est sans
/// danger que parce que libgit2 refuse lui-même ces opérations, avant d'écrire quoi que ce
/// soit, quand un fichier modifié localement serait touché (vérifié par les tests
/// `*_avec_modification_locale`). Ailleurs : `strict_checkout`.
pub fn merge_checkout() -> CheckoutBuilder<'static> {
    let mut b = CheckoutBuilder::new();
    b.safe().allow_conflicts(true).conflict_style_merge(true);
    b
}

/// Extraction stricte : si un fichier modifié localement (index ou copie de travail, ou un
/// fichier non suivi à la place d'un fichier à créer) serait touché, libgit2 refuse tout
/// avant d'écrire ; ces fichiers sont notés dans `conflicts` (voir `overwritten`). Les
/// conflits déjà dans l'index (application d'une remise) sont écrits avec leurs marqueurs.
pub fn strict_checkout(conflicts: &RefCell<Vec<String>>) -> CheckoutBuilder<'_> {
    let mut b = CheckoutBuilder::new();
    b.safe()
        .conflict_style_merge(true)
        .notify_on(CheckoutNotificationType::CONFLICT)
        .notify(move |_, path, _, _, _| {
            if let Some(path) = path {
                conflicts
                    .borrow_mut()
                    .push(path.to_string_lossy().replace('\\', "/"));
            }
            true
        });
    b
}

/// Liste lisible de fichiers (les 20 premiers, puis leur nombre).
fn file_list(mut files: Vec<String>) -> String {
    files.sort();
    files.dedup();
    let total = files.len();
    let mut list = files.into_iter().take(20).collect::<Vec<_>>().join(", ");
    if total > 20 {
        list.push_str(&format!(" … (+{})", total - 20));
    }
    list
}

/// Erreur d'une extraction stricte : refus listant les fichiers modifiés localement.
pub fn overwritten(error: git2::Error, conflicts: &RefCell<Vec<String>>) -> Error {
    let files = conflicts.take();
    if files.is_empty() || error.code() != ErrorCode::Conflict {
        return error.into();
    }
    err!(LocalChangesWouldBeOverwritten, file_list(files))
}

/// Attente maximale d'un `index.lock` pris par un autre processus (rafraîchissement de
/// l'index en tâche de fond, `git status` d'un éditeur…), qui ne le garde que peu de temps.
const INDEX_LOCK_WAIT: Duration = Duration::from_secs(10);

/// Attend que personne ne tienne `index.lock` (`false` : toujours pris après `limit`).
pub(crate) fn wait_index_unlocked(repo: &Repository, limit: Duration) -> bool {
    let lock = repo.path().join("index.lock");
    let started = Instant::now();
    while lock.exists() {
        if started.elapsed() >= limit {
            return false;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    true
}

/// Refus (sans rien avoir écrit) si `index.lock` reste pris : voir [`checkout_strict`].
fn ensure_index_free(repo: &Repository) -> Result<()> {
    if !wait_index_unlocked(repo, INDEX_LOCK_WAIT) {
        bail!(Locked);
    }
    Ok(())
}

/// Extrait un arbre (commit, branche) sans jamais écraser de modification locale.
///
/// libgit2 écrit d'abord les fichiers, puis l'index, et ne prend `index.lock` qu'à ce
/// moment-là : un verrou tenu par un autre fait échouer l'extraction **après** l'écriture
/// des fichiers. HEAD n'étant pas déplacé ensuite, tous les fichiers de l'autre branche
/// apparaissaient comme des changements en cours, que le pull suivant transformait en
/// conflits. D'où l'attente du verrou avant d'écrire quoi que ce soit, et, si un autre le
/// reprend entre-temps, la réécriture de l'index resté en mémoire une fois libéré.
pub(crate) fn checkout_strict(repo: &Repository, object: &git2::Object<'_>) -> Result<()> {
    ensure_index_free(repo)?;
    let conflicts = RefCell::new(Vec::new());
    let mut checkout = strict_checkout(&conflicts);
    let result = repo.checkout_tree(object, Some(&mut checkout));
    drop(checkout);
    match result {
        Err(e) if e.code() == ErrorCode::Locked => finish_index_write(repo, e),
        other => other.map_err(|e| overwritten(e, &conflicts)),
    }
}

/// Extraction interrompue par `index.lock` : fichiers déjà écrits, index (à jour en
/// mémoire) pas encore. Il est écrit dès que le verrou est libéré.
pub(crate) fn finish_index_write(repo: &Repository, error: git2::Error) -> Result<()> {
    if !wait_index_unlocked(repo, INDEX_LOCK_WAIT) {
        return Err(error.into());
    }
    repo.index()?.write()?;
    Ok(())
}

/// Fichiers modifiés localement (index, copie de travail, non suivis), limités à `touched`
/// s'il est donné.
fn local_changes(repo: &Repository, touched: Option<&HashSet<String>>) -> Vec<String> {
    let mut opts = StatusOptions::new();
    opts.include_untracked(true)
        .recurse_untracked_dirs(true)
        .include_ignored(false);
    let Ok(statuses) = repo.statuses(Some(&mut opts)) else {
        return Vec::new();
    };
    statuses
        .iter()
        .filter(|e| e.status() != Status::CURRENT && !e.status().contains(Status::IGNORED))
        .filter_map(|e| e.path().ok().map(str::to_string))
        .filter(|p| touched.is_none_or(|t| t.contains(p)))
        .collect()
}

/// Fichiers qui diffèrent entre deux arbres (ceux qu'une opération va écrire).
fn touched(repo: &Repository, from: Option<&Tree<'_>>, to: Option<&Tree<'_>>) -> HashSet<String> {
    let mut out = HashSet::new();
    if let Ok(diff) = repo.diff_tree_to_tree(from, to, None) {
        for delta in diff.deltas() {
            for file in [delta.old_file(), delta.new_file()] {
                if let Some(path) = file.path() {
                    out.insert(path.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
    out
}

/// Refus de libgit2 (copie de travail modifiée) d'une fusion, d'un cherry-pick ou d'un
/// revert : rendu avec la liste des fichiers concernés.
fn refuse_dirty(repo: &Repository, error: git2::Error, touched: &HashSet<String>) -> Error {
    if !matches!(
        error.code(),
        ErrorCode::Conflict | ErrorCode::Uncommitted | ErrorCode::Modified | ErrorCode::Unmerged
    ) {
        return error.into();
    }
    let files = local_changes(repo, Some(touched));
    if files.is_empty() {
        return error.into();
    }
    err!(LocalChangesWouldBeOverwritten, file_list(files))
}

/* ── Branches ─────────────────────────────────────────────────────────────── */

fn checkout_branch(repo: &Repository, refname: &str) -> Result<()> {
    let object = repo.revparse_single(refname)?;
    checkout_strict(repo, &object)?;
    repo.set_head(refname)?;
    Ok(())
}

/// Extrait une branche locale ; une branche distante (`origin/x`) crée ou réutilise la
/// branche locale `x` qui la suit ; un tag ou un commit détache HEAD.
pub fn checkout(path: &str, reference: &str) -> Result<()> {
    let repo = open(path)?;
    checkout_in(&repo, reference)
}

pub fn checkout_in(repo: &Repository, reference: &str) -> Result<()> {
    let previous = hooks::head_id(repo);
    checkout_ref(repo, reference)?;
    hooks::after_checkout(repo, previous, true);
    Ok(())
}

fn checkout_ref(repo: &Repository, reference: &str) -> Result<()> {
    let short = reference.strip_prefix("refs/heads/").unwrap_or(reference);
    if let Ok(branch) = repo.find_branch(short, BranchType::Local) {
        let name = branch.get().name()?.to_string();
        return checkout_branch(repo, &name);
    }
    let remote_short = reference.strip_prefix("refs/remotes/").unwrap_or(reference);
    if let Ok(remote) = repo.find_branch(remote_short, BranchType::Remote) {
        let local_name = remote_short
            .split_once('/')
            .map(|(_, rest)| rest)
            .unwrap_or(remote_short)
            .to_string();
        if repo.find_branch(&local_name, BranchType::Local).is_err() {
            let commit = remote.get().peel_to_commit()?;
            let mut branch = repo.branch(&local_name, &commit, false)?;
            branch.set_upstream(Some(remote_short))?;
        }
        return checkout_branch(repo, &format!("refs/heads/{local_name}"));
    }
    let commit = repo::resolve_commit(repo, reference)?;
    checkout_detached(repo, commit.id())
}

fn checkout_detached(repo: &Repository, id: Oid) -> Result<()> {
    let commit = repo.find_commit(id)?;
    checkout_strict(repo, commit.as_object())?;
    repo.set_head_detached(id)?;
    Ok(())
}

pub fn checkout_commit(path: &str, id: &str) -> Result<()> {
    let repo = open(path)?;
    let commit = repo::resolve_commit(&repo, id)?;
    let previous = hooks::head_id(&repo);
    checkout_detached(&repo, commit.id())?;
    hooks::after_checkout(&repo, previous, true);
    Ok(())
}

pub fn create_branch(path: &str, name: &str, from: &str, checkout: bool) -> Result<()> {
    let repo = open(path)?;
    create_branch_in(&repo, name, from, checkout)
}

pub fn create_branch_in(repo: &Repository, name: &str, from: &str, checkout: bool) -> Result<()> {
    let name = name.trim();
    if !git2::Branch::name_is_valid(name)? {
        bail!(InvalidRefName, name);
    }
    if repo.find_branch(name, BranchType::Local).is_ok() {
        bail!(BranchExists, name);
    }
    let commit = repo::resolve_commit(repo, from)?;
    repo.branch(name, &commit, false)?;
    if checkout {
        let previous = hooks::head_id(repo);
        checkout_branch(repo, &format!("refs/heads/{name}"))?;
        hooks::after_checkout(repo, previous, true);
    }
    Ok(())
}

pub fn delete_branch(path: &str, name: &str, force: bool) -> Result<()> {
    let repo = open(path)?;
    delete_branch_in(&repo, name, force)
}

pub fn delete_branch_in(repo: &Repository, name: &str, force: bool) -> Result<()> {
    let mut branch = repo
        .find_branch(name, BranchType::Local)
        .map_err(|_| err!(BranchNotFound, name))?;
    if branch.is_head() {
        bail!(CurrentBranch, name);
    }
    if !force {
        let target = branch.get().peel_to_commit()?.id();
        if let Some(head) = repo::head_commit(repo)? {
            let merged =
                head.id() == target || repo.graph_descendant_of(head.id(), target).unwrap_or(false);
            if !merged {
                bail!(NotMerged, name);
            }
        }
    }
    branch.delete()?;
    Ok(())
}

pub fn rename_branch(path: &str, from: &str, to: &str) -> Result<()> {
    let repo = open(path)?;
    let mut branch = repo.find_branch(from, BranchType::Local)?;
    if !git2::Branch::name_is_valid(to)? {
        bail!(InvalidRefName, to);
    }
    branch.rename(to, false)?;
    Ok(())
}

pub fn set_upstream(path: &str, branch: &str, upstream: Option<&str>) -> Result<()> {
    let repo = open(path)?;
    let mut b = repo.find_branch(branch, BranchType::Local)?;
    b.set_upstream(upstream)?;
    Ok(())
}

/* ── Fusion ───────────────────────────────────────────────────────────────── */

fn annotated<'r>(repo: &'r Repository, spec: &str) -> Result<AnnotatedCommit<'r>> {
    for name in [
        spec.to_string(),
        format!("refs/heads/{spec}"),
        format!("refs/remotes/{spec}"),
        format!("refs/tags/{spec}"),
    ] {
        if let Ok(reference) = repo.find_reference(&name) {
            if let Ok(a) = repo.reference_to_annotated_commit(&reference.resolve()?) {
                return Ok(a);
            }
        }
    }
    let commit = repo::resolve_commit(repo, spec)?;
    Ok(repo.find_annotated_commit(commit.id())?)
}

fn fast_forward(repo: &Repository, target: Oid, label: &str) -> Result<()> {
    let commit = repo.find_commit(target)?;
    checkout_strict(repo, commit.as_object())?;
    let head = repo.find_reference("HEAD")?;
    match head.symbolic_target()? {
        Some(branch) => {
            let branch = branch.to_string();
            repo.reference(
                &branch,
                target,
                true,
                &format!("merge {label}: Fast-forward"),
            )?;
        }
        None => repo.set_head_detached(target)?,
    }
    Ok(())
}

fn has_conflicts(repo: &Repository) -> Result<bool> {
    Ok(repo.index()?.has_conflicts())
}

pub fn merge(path: &str, reference: &str, options: &MergeOptions) -> Result<MergeOutcome> {
    let repo = open(path)?;
    merge_in(&repo, reference, options)
}

/// Fusionne `reference` dans HEAD. En cas de conflits, l'état de fusion (MERGE_HEAD) est
/// laissé en place pour la résolution.
pub fn merge_in(
    repo: &Repository,
    reference: &str,
    options: &MergeOptions,
) -> Result<MergeOutcome> {
    if repo.state() != RepositoryState::Clean {
        bail!(OperationInProgress);
    }
    let their = annotated(repo, reference)?;
    let their_id = their.id();
    let (analysis, _) = repo.merge_analysis(&[&their])?;
    if analysis.is_up_to_date() {
        return Ok(MergeOutcome::UpToDate);
    }
    if analysis.is_unborn() || (analysis.is_fast_forward() && !options.no_fast_forward) {
        fast_forward(repo, their_id, reference)?;
        hooks::notify_hook(repo, "post-merge", &["0"], None);
        return Ok(MergeOutcome::FastForward);
    }
    let message = options
        .message
        .clone()
        .filter(|m| !m.trim().is_empty())
        .unwrap_or_else(|| merge_message(repo, reference));
    ensure_index_free(repo)?;
    repo.merge(&[&their], None, Some(&mut merge_checkout()))
        .map_err(|e| {
            let ours = repo::head_commit(repo).ok().flatten();
            let base = ours
                .as_ref()
                .and_then(|o| repo.merge_base(o.id(), their_id).ok())
                .and_then(|b| repo.find_commit(b).ok())
                .and_then(|c| c.tree().ok());
            let theirs = repo.find_commit(their_id).ok().and_then(|c| c.tree().ok());
            refuse_dirty(repo, e, &touched(repo, base.as_ref(), theirs.as_ref()))
        })?;
    // Message proposé à la fin de la résolution (MERGE_MSG), comme le ferait Git ; il
    // sert aussi si un hook refuse la fusion (elle reste en cours, à valider ensuite).
    std::fs::write(repo.path().join("MERGE_MSG"), format!("{message}\n"))?;
    if has_conflicts(repo)? {
        return Ok(MergeOutcome::Conflicts);
    }
    hooks::verify_hook(repo, "pre-merge-commit", &[])?;
    let message = hooks::commit_message(repo, &message, "merge", None)?;
    commit_in(repo, &message, false)?;
    repo.cleanup_state()?;
    hooks::notify_hook(repo, "post-merge", &["0"], None);
    Ok(MergeOutcome::Merged)
}

fn merge_message(repo: &Repository, reference: &str) -> String {
    let into = repo::head_info(repo)
        .ok()
        .and_then(|h| h.branch)
        .unwrap_or_else(|| "HEAD".into());
    let short = reference
        .strip_prefix("refs/heads/")
        .or_else(|| reference.strip_prefix("refs/remotes/"))
        .unwrap_or(reference);
    if repo.find_branch(short, BranchType::Remote).is_ok() {
        format!("Merge remote-tracking branch '{short}' into {into}")
    } else {
        format!("Merge branch '{short}' into {into}")
    }
}

/* ── Rebase ───────────────────────────────────────────────────────────────── */

fn rebase_options() -> RebaseOptions<'static> {
    let mut opts = RebaseOptions::new();
    opts.checkout_options(merge_checkout());
    opts
}

/// Rejoue les opérations restantes du rebase ; s'arrête au premier conflit.
fn run_rebase(
    repo: &Repository,
    rebase: &mut git2::Rebase<'_>,
    commit_current: bool,
) -> Result<RebaseOutcome> {
    let sig = repo::signature(repo)?;
    if commit_current {
        commit_rebase_step(repo, rebase, &sig)?;
    }
    while let Some(op) = rebase.next() {
        op?;
        if has_conflicts(repo)? {
            return Ok(RebaseOutcome::Conflicts);
        }
        commit_rebase_step(repo, rebase, &sig)?;
    }
    rebase.finish(Some(&sig))?;
    // Commits réécrits (notés étape par étape, même après une interruption) : post-rewrite.
    let pairs = take_rewritten(repo);
    hooks::after_rewrite(repo, "rebase", &pairs);
    Ok(RebaseOutcome::Done)
}

/// Fichier des commits réécrits par le rebase en cours (`ancien nouveau` par ligne).
fn rewritten_file(repo: &Repository) -> std::path::PathBuf {
    repo.path().join("gitsune-rewritten")
}

fn take_rewritten(repo: &Repository) -> Vec<(String, String)> {
    let file = rewritten_file(repo);
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let _ = std::fs::remove_file(&file);
    text.lines()
        .filter_map(|l| l.split_once(' '))
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect()
}

fn commit_rebase_step(
    repo: &Repository,
    rebase: &mut git2::Rebase<'_>,
    sig: &git2::Signature<'_>,
) -> Result<()> {
    if has_conflicts(repo)? {
        bail!(Conflicts);
    }
    let original = rebase
        .operation_current()
        .and_then(|i| rebase.nth(i))
        .map(|op| op.id());
    match rebase.commit(None, sig, None) {
        Ok(new) => {
            if let Some(old) = original {
                use std::io::Write;
                let mut file = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(rewritten_file(repo))?;
                writeln!(file, "{old} {new}")?;
            }
            Ok(())
        }
        // Changement déjà présent dans la base : l'étape est simplement sautée.
        Err(e) if e.code() == ErrorCode::Applied => Ok(()),
        Err(e) => Err(e.into()),
    }
}

pub fn rebase(path: &str, onto: &str) -> Result<RebaseOutcome> {
    let repo = open(path)?;
    rebase_in(&repo, onto)
}

/// Rebase la branche courante sur `onto`.
pub fn rebase_in(repo: &Repository, onto: &str) -> Result<RebaseOutcome> {
    if repo.state() != RepositoryState::Clean {
        bail!(OperationInProgress);
    }
    let head = repo::head_commit(repo)?.ok_or_else(|| err!(UnbornHead))?;
    let upstream = annotated(repo, onto)?;
    let up_id = upstream.id();
    if head.id() == up_id || repo.graph_descendant_of(head.id(), up_id).unwrap_or(false) {
        return Ok(RebaseOutcome::UpToDate);
    }
    hooks::verify_hook(repo, "pre-rebase", &[onto])?;
    let _ = std::fs::remove_file(rewritten_file(repo));
    let mut opts = rebase_options();
    // Un rebase exige des fichiers suivis sans modification (libgit2 le refuse sinon avec
    // une erreur générique) : refus listant ces fichiers.
    let dirty: Vec<String> = local_changes(repo, None)
        .into_iter()
        .filter(|p| {
            repo.status_file(std::path::Path::new(p))
                .is_ok_and(|s| !s.is_empty() && !s.contains(Status::WT_NEW))
        })
        .collect();
    if !dirty.is_empty() {
        bail!(LocalChangesWouldBeOverwritten, file_list(dirty));
    }
    ensure_index_free(repo)?;
    let mut rebase = repo.rebase(None, Some(&upstream), None, Some(&mut opts))?;
    run_rebase(repo, &mut rebase, false)
}

/* ── Cherry-pick, revert, reset ───────────────────────────────────────────── */

/// Fichiers changés par un commit (par rapport à son premier parent).
fn commit_changes(repo: &Repository, commit: &Commit<'_>) -> HashSet<String> {
    let parent = commit.parent(0).ok().and_then(|p| p.tree().ok());
    let tree = commit.tree().ok();
    touched(repo, parent.as_ref(), tree.as_ref())
}

fn single_parent(commit: &Commit<'_>, what: &str) -> Result<()> {
    if commit.parent_count() > 1 {
        bail!(MergeCommit, what);
    }
    Ok(())
}

pub fn cherry_pick(path: &str, id: &str) -> Result<MergeOutcome> {
    let repo = open(path)?;
    if repo.state() != RepositoryState::Clean {
        bail!(OperationInProgress);
    }
    let commit = repo::resolve_commit(&repo, id)?;
    single_parent(&commit, "cherry-pick")?;
    let mut opts = git2::CherrypickOptions::new();
    opts.checkout_builder(merge_checkout());
    ensure_index_free(&repo)?;
    repo.cherrypick(&commit, Some(&mut opts))
        .map_err(|e| refuse_dirty(&repo, e, &commit_changes(&repo, &commit)))?;
    if has_conflicts(&repo)? {
        return Ok(MergeOutcome::Conflicts);
    }
    finish_pick(&repo, &commit)?;
    Ok(MergeOutcome::Merged)
}

/// Valide le résultat d'un cherry-pick avec l'auteur et le message d'origine.
fn finish_pick(repo: &Repository, original: &Commit<'_>) -> Result<()> {
    let sig = repo::signature(repo)?;
    let mut index = repo.index()?;
    let tree = repo.find_tree(index.write_tree()?)?;
    let head = repo::head_commit(repo)?.ok_or_else(|| err!(UnbornHead))?;
    let message = String::from_utf8_lossy(original.message_bytes()).into_owned();
    let message = hooks::commit_message(repo, &message, "message", None)?;
    crate::signing::commit(repo, &original.author(), &sig, &message, &tree, &[&head])?;
    repo.cleanup_state()?;
    hooks::notify_hook(repo, "post-commit", &[], None);
    Ok(())
}

pub fn revert(path: &str, id: &str) -> Result<MergeOutcome> {
    let repo = open(path)?;
    if repo.state() != RepositoryState::Clean {
        bail!(OperationInProgress);
    }
    let commit = repo::resolve_commit(&repo, id)?;
    single_parent(&commit, "revert")?;
    let mut opts = git2::RevertOptions::new();
    opts.checkout_builder(merge_checkout());
    ensure_index_free(&repo)?;
    repo.revert(&commit, Some(&mut opts))
        .map_err(|e| refuse_dirty(&repo, e, &commit_changes(&repo, &commit)))?;
    if has_conflicts(&repo)? {
        return Ok(MergeOutcome::Conflicts);
    }
    let message = prepared_message(&repo).unwrap_or_else(|| {
        format!(
            "Revert \"{}\"\n\nThis reverts commit {}.",
            commit.summary().ok().flatten().unwrap_or_default(),
            commit.id()
        )
    });
    let message = hooks::commit_message(&repo, &message, "message", None)?;
    commit_in(&repo, &message, false)?;
    repo.cleanup_state()?;
    hooks::notify_hook(&repo, "post-commit", &[], None);
    Ok(MergeOutcome::Merged)
}

/// Message préparé par Git (MERGE_MSG), sans les lignes de commentaire.
pub fn prepared_message(repo: &Repository) -> Option<String> {
    let text = std::fs::read_to_string(repo.path().join("MERGE_MSG")).ok()?;
    let lines: Vec<&str> = text.lines().filter(|l| !l.starts_with('#')).collect();
    let message = lines.join("\n").trim().to_string();
    (!message.is_empty()).then_some(message)
}

pub fn reset(path: &str, id: &str, mode: ResetMode) -> Result<()> {
    let repo = open(path)?;
    let commit = repo::resolve_commit(&repo, id)?;
    let kind = match mode {
        ResetMode::Soft => ResetType::Soft,
        ResetMode::Mixed => ResetType::Mixed,
        ResetMode::Hard => ResetType::Hard,
    };
    ensure_index_free(&repo)?;
    repo.reset(commit.as_object(), kind, None)?;
    Ok(())
}

/* ── Tags ─────────────────────────────────────────────────────────────────── */

pub fn create_tag(path: &str, name: &str, target: &str, message: Option<&str>) -> Result<()> {
    let repo = open(path)?;
    create_tag_in(&repo, name, target, message)
}

pub fn create_tag_in(
    repo: &Repository,
    name: &str,
    target: &str,
    message: Option<&str>,
) -> Result<()> {
    let name = name.trim();
    if name.is_empty() || !git2::Reference::is_valid_name(&format!("refs/tags/{name}")) {
        bail!(InvalidRefName, name);
    }
    let commit = repo::resolve_commit(repo, target)?;
    match message.map(str::trim).filter(|m| !m.is_empty()) {
        Some(message) => {
            let sig = repo::signature(repo)?;
            repo.tag(name, commit.as_object(), &sig, message, false)?;
        }
        None => {
            repo.tag_lightweight(name, commit.as_object(), false)?;
        }
    }
    Ok(())
}

pub fn delete_tag(path: &str, name: &str) -> Result<()> {
    let repo = open(path)?;
    repo.tag_delete(name)?;
    Ok(())
}

/* ── Opération en cours ───────────────────────────────────────────────────── */

/// Termine l'opération en cours (fusion, cherry-pick, revert, rebase) une fois les
/// conflits résolus.
pub fn continue_operation(path: &str, message: Option<&str>) -> Result<RebaseOutcome> {
    let repo = open(path)?;
    if has_conflicts(&repo)? {
        bail!(Conflicts);
    }
    let message = message.map(str::trim).filter(|m| !m.is_empty());
    match repo.state() {
        RepositoryState::Clean => bail!(NoOperation),
        RepositoryState::Merge => {
            let message = message
                .map(str::to_string)
                .or_else(|| prepared_message(&repo))
                .unwrap_or_else(|| "Merge".into());
            if merge_heads(&repo).is_empty() {
                bail!(NoOperation);
            }
            // Comme `git commit` qui conclut une fusion.
            hooks::verify_hook(&repo, "pre-commit", &[])?;
            let message = hooks::commit_message(&repo, &message, "merge", None)?;
            commit_in(&repo, &message, false)?;
            repo.cleanup_state()?;
            hooks::notify_hook(&repo, "post-commit", &[], None);
            Ok(RebaseOutcome::Done)
        }
        RepositoryState::CherryPick | RepositoryState::CherryPickSequence => {
            let pick = repo
                .find_reference("CHERRY_PICK_HEAD")
                .and_then(|r| r.peel_to_commit())
                .map_err(|_| err!(RefNotFound, "CHERRY_PICK_HEAD"))?;
            let sig = repo::signature(&repo)?;
            let tree = repo.find_tree(repo.index()?.write_tree()?)?;
            let head = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
            let text = message
                .map(str::to_string)
                .or_else(|| prepared_message(&repo))
                .unwrap_or_else(|| String::from_utf8_lossy(pick.message_bytes()).into_owned());
            let text = hooks::commit_message(&repo, &text, "message", None)?;
            crate::signing::commit(&repo, &pick.author(), &sig, &text, &tree, &[&head])?;
            repo.cleanup_state()?;
            hooks::notify_hook(&repo, "post-commit", &[], None);
            Ok(RebaseOutcome::Done)
        }
        RepositoryState::Revert | RepositoryState::RevertSequence => {
            let text = message
                .map(str::to_string)
                .or_else(|| prepared_message(&repo))
                .unwrap_or_else(|| "Revert".into());
            let text = hooks::commit_message(&repo, &text, "message", None)?;
            commit_in(&repo, &text, false)?;
            repo.cleanup_state()?;
            hooks::notify_hook(&repo, "post-commit", &[], None);
            Ok(RebaseOutcome::Done)
        }
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => {
            let mut opts = rebase_options();
            let mut rebase = repo
                .open_rebase(Some(&mut opts))
                .map_err(|_| err!(UnsupportedOperation, "rebase"))?;
            run_rebase(&repo, &mut rebase, true)
        }
        _ => bail!(UnsupportedOperation, format!("{:?}", repo.state())),
    }
}

/// Saute l'étape de rebase en conflit.
pub fn skip_rebase_step(path: &str) -> Result<RebaseOutcome> {
    let repo = open(path)?;
    let mut opts = rebase_options();
    let mut rebase = repo
        .open_rebase(Some(&mut opts))
        .map_err(|_| err!(NoOperation))?;
    // Abandonne les changements de l'étape courante.
    let head = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
    repo.reset(head.as_object(), ResetType::Hard, None)?;
    run_rebase(&repo, &mut rebase, false)
}

/// Annule l'opération en cours et revient à l'état d'avant.
pub fn abort_operation(path: &str) -> Result<()> {
    let repo = open(path)?;
    match repo.state() {
        RepositoryState::Clean => Ok(()),
        RepositoryState::Rebase
        | RepositoryState::RebaseInteractive
        | RepositoryState::RebaseMerge => {
            let mut opts = rebase_options();
            let mut rebase = repo
                .open_rebase(Some(&mut opts))
                .map_err(|_| err!(UnsupportedOperation, "rebase"))?;
            rebase.abort()?;
            let _ = std::fs::remove_file(rewritten_file(&repo));
            Ok(())
        }
        _ => {
            if let Some(head) = repo::head_commit(&repo)? {
                let mut checkout = CheckoutBuilder::new();
                checkout.force();
                repo.reset(head.as_object(), ResetType::Hard, Some(&mut checkout))?;
            }
            repo.cleanup_state()?;
            Ok(())
        }
    }
}
