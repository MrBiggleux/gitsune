//! Remises (stash).

use git2::{StashApplyOptions, StashFlags};

use crate::error::Result;
use crate::ops::{overwritten, strict_checkout};
use crate::repo::{self, open};
use crate::types::{MergeOutcome, StashInfo};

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

pub fn stash_save(path: &str, message: &str, include_untracked: bool) -> Result<()> {
    let mut repo = open(path)?;
    let (changes, _) = repo::change_counts(&repo)?;
    if changes == 0 {
        bail!(NothingToStash);
    }
    let sig = repo::signature(&repo)?;
    let flags = if include_untracked {
        StashFlags::INCLUDE_UNTRACKED
    } else {
        StashFlags::DEFAULT
    };
    let message = message.trim();
    match repo.stash_save2(&sig, (!message.is_empty()).then_some(message), Some(flags)) {
        Ok(_) => Ok(()),
        Err(e) if e.code() == git2::ErrorCode::NotFound => {
            bail!(NothingToStash)
        }
        Err(e) => Err(e.into()),
    }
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
