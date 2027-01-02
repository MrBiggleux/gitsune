//! Remises (stash).

use std::collections::BTreeSet;
use std::path::Path;

use git2::build::CheckoutBuilder;
use git2::{Repository, StashApplyOptions, StashFlags, StatusOptions};

use crate::error::Result;
use crate::ops::{overwritten, strict_checkout};
use crate::repo::{self, open};
use crate::types::{MergeOutcome, StashInfo, StashOutcome};

pub fn stashes(path: &str) -> Result<Vec<StashInfo>> {
    let mut repo = open(path)?;
    let mut raw = Vec::new();
    repo.stash_foreach(|index, message, id| {
        raw.push((index, message.to_string(), *id));
        true
    })?;
    Ok(raw
        .into_iter()
        .map(|(index, message, id)| StashInfo {
            index,
            time: repo
                .find_commit(id)
                .map(|c| c.time().seconds())
                .unwrap_or_default(),
            id: id.to_string(),
            message,
        })
        .collect())
}

/// Fichiers restés dans la copie de travail rapportés au plus (leur nombre est complet).
const REMAINING_SHOWN: usize = 50;

/// Met les modifications en cours dans un stash (`include_untracked` : fichiers non suivis
/// compris ; `keep` : elles restent aussi dans la copie de travail).
///
/// libgit2 crée le stash **sans toucher la copie de travail** (`KEEP_ALL`) ; son contenu
/// est ensuite relu. Vide : il est retiré et l'opération échoue (`StashEmpty`), rien n'est
/// perdu. Sinon, sans `keep`, seuls les fichiers qu'il contient vraiment sont remis comme
/// au dernier commit : une modification qu'il n'aurait pas prise reste dans la copie de
/// travail (rapportée dans `remaining`) au lieu d'être effacée, comme le ferait la remise à
/// zéro complète de libgit2.
pub fn stash_save(
    path: &str,
    message: &str,
    include_untracked: bool,
    keep: bool,
) -> Result<StashOutcome> {
    // Trace de chaque demande (journal de l'application) : un stash « qui ne fait rien » se
    // diagnostique en voyant si la demande est arrivée jusqu'ici, et ce qu'elle a trouvé.
    log::info!(
        "{path} : stash demandé (non suivis : {include_untracked}, conserver : {keep}{})",
        if message.trim().is_empty() {
            String::new()
        } else {
            format!(", message « {} »", message.trim())
        }
    );
    let mut repo = open(path)?;
    let (changes, _) = repo::change_counts(&repo)?;
    if changes == 0 {
        log::warn!("{path} : stash refusé, aucune modification d'après l'état du dépôt");
        bail!(NothingToStash);
    }
    let sig = repo::signature(&repo)?;
    let mut flags = StashFlags::KEEP_ALL;
    if include_untracked {
        flags |= StashFlags::INCLUDE_UNTRACKED;
    }
    let message = message.trim();
    let id = match repo.stash_save2(&sig, (!message.is_empty()).then_some(message), Some(flags)) {
        Ok(id) => id,
        Err(e) if e.code() == git2::ErrorCode::NotFound => bail!(NothingToStash),
        Err(e) => return Err(e.into()),
    };
    let content = stash_content(&repo, id)?;
    if content.tracked.is_empty() && content.untracked.is_empty() {
        // Rien de pris alors que l'état montre des changements : le stash est retiré, la
        // copie de travail n'a pas été touchée.
        repo.stash_drop(0)?;
        log::warn!(
            "{path} : stash vide retiré ({changes} fichier(s) modifié(s) d'après l'état, aucun dans le stash)"
        );
        bail!(StashEmpty);
    }
    if !keep {
        clear_stashed(&repo, &content)?;
    }
    let (remaining, remaining_count) = if keep {
        (Vec::new(), 0)
    } else {
        remaining_changes(&repo, include_untracked)?
    };
    log::info!(
        "{path} : stash {} créé ({} fichier(s) suivi(s), {} non suivi(s){}{})",
        &id.to_string()[..7],
        content.tracked.len(),
        content.untracked.len(),
        if keep {
            ", modifications conservées"
        } else {
            ""
        },
        if remaining_count > 0 {
            format!(
                ", {remaining_count} resté(s) dans la copie de travail : {}",
                remaining.join(", ")
            )
        } else {
            String::new()
        },
    );
    Ok(StashOutcome {
        id: id.to_string(),
        files: content.tracked.len(),
        untracked: content.untracked.len(),
        kept: keep,
        remaining,
        remaining_count,
    })
}

/// Contenu d'un stash : fichiers suivis qu'il change (index ou copie de travail, par
/// rapport au commit de départ) et fichiers non suivis (troisième parent).
struct StashContent {
    tracked: BTreeSet<String>,
    untracked: BTreeSet<String>,
}

fn stash_content(repo: &Repository, id: git2::Oid) -> Result<StashContent> {
    let stash = repo.find_commit(id)?;
    let base = stash.parent(0)?.tree()?;
    let mut tracked = BTreeSet::new();
    let mut changed = |tree: &git2::Tree<'_>| -> Result<()> {
        let diff = repo.diff_tree_to_tree(Some(&base), Some(tree), None)?;
        for delta in diff.deltas() {
            for file in [delta.old_file(), delta.new_file()] {
                if let Some(p) = file.path() {
                    tracked.insert(p.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        Ok(())
    };
    changed(&stash.tree()?)?;
    if let Ok(index) = stash.parent(1) {
        changed(&index.tree()?)?;
    }
    let mut untracked = BTreeSet::new();
    if let Ok(commit) = stash.parent(2) {
        commit
            .tree()?
            .walk(git2::TreeWalkMode::PreOrder, |dir, entry| {
                if entry.kind() == Some(git2::ObjectType::Blob) {
                    untracked.insert(format!("{dir}{}", entry.name().unwrap_or_default()));
                }
                git2::TreeWalkResult::Ok
            })?;
    }
    Ok(StashContent { tracked, untracked })
}

/// Remet comme au dernier commit les seuls fichiers pris dans le stash : les fichiers
/// suivis (copie de travail et index) par une extraction limitée à leurs chemins exacts,
/// les non suivis effacés (et leurs dossiers devenus vides).
fn clear_stashed(repo: &Repository, content: &StashContent) -> Result<()> {
    if !content.tracked.is_empty() {
        let head = repo.head()?.peel_to_commit()?;
        let mut checkout = CheckoutBuilder::new();
        checkout.force().disable_pathspec_match(true);
        for path in &content.tracked {
            checkout.path(path)?;
        }
        repo.checkout_tree(head.as_object(), Some(&mut checkout))?;
        // Index des chemins remis (un fichier indexé puis rétabli à l'identique dans la
        // copie de travail n'est pas touché par l'extraction).
        let paths: Vec<&str> = content.tracked.iter().map(String::as_str).collect();
        repo.reset_default(Some(head.as_object()), paths)?;
        // Fichiers ajoutés (absents du dernier commit) : pris dans le stash, effacés.
        if let Some(workdir) = repo.workdir() {
            let tree = head.tree()?;
            for file in &content.tracked {
                if tree.get_path(Path::new(file)).is_err() {
                    let full = workdir.join(file);
                    if std::fs::remove_file(&full).is_ok() {
                        remove_empty_parents(workdir, &full);
                    }
                }
            }
        }
    }
    let Some(workdir) = repo.workdir() else {
        return Ok(());
    };
    for file in &content.untracked {
        let full = workdir.join(file);
        if std::fs::remove_file(&full).is_ok() {
            remove_empty_parents(workdir, &full);
        }
    }
    Ok(())
}

/// Efface les dossiers devenus vides au-dessus de `file`, jusqu'à la racine du dépôt.
fn remove_empty_parents(workdir: &Path, file: &Path) {
    let mut dir = file.parent();
    while let Some(d) = dir.filter(|d| *d != workdir && d.starts_with(workdir)) {
        if std::fs::remove_dir(d).is_err() {
            break;
        }
        dir = d.parent();
    }
}

/// Modifications encore là après le stash (non suivies seulement si elles devaient y
/// aller) : les premières et leur nombre.
fn remaining_changes(repo: &Repository, include_untracked: bool) -> Result<(Vec<String>, usize)> {
    let mut options = StatusOptions::new();
    options
        .include_untracked(include_untracked)
        .recurse_untracked_dirs(false)
        .exclude_submodules(true);
    let statuses = repo.statuses(Some(&mut options))?;
    let shown = statuses
        .iter()
        .filter_map(|s| s.path().ok().map(str::to_string))
        .take(REMAINING_SHOWN)
        .collect();
    Ok((shown, statuses.len()))
}

/// Applique (et retire si `pop`) une remise. En cas de conflit, la remise est gardée. Un
/// fichier modifié localement que la remise toucherait fait tout refuser (extraction
/// stricte) : sinon libgit2 le sauterait en silence, et `pop` perdrait ce changement.
pub fn stash_apply(path: &str, index: usize, pop: bool) -> Result<MergeOutcome> {
    let mut repo = open(path)?;
    let conflicts = std::cell::RefCell::new(Vec::new());
    let mut opts = StashApplyOptions::new();
    opts.checkout_options(strict_checkout(&conflicts));
    let result = repo.stash_apply(index, Some(&mut opts));
    drop(opts);
    result.map_err(|e| overwritten(e, &conflicts))?;
    if repo.index()?.has_conflicts() {
        return Ok(MergeOutcome::Conflicts);
    }
    if pop {
        repo.stash_drop(index)?;
    }
    Ok(MergeOutcome::Merged)
}

pub fn stash_drop(path: &str, index: usize) -> Result<()> {
    let mut repo = open(path)?;
    repo.stash_drop(index)?;
    Ok(())
}
