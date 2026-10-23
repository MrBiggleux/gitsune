//! Git Flow, compatible avec `git flow` (AVH) : mêmes clés de configuration `gitflow.*`.

use git2::{BranchType, Repository};

use crate::error::Result;
use crate::ops::{checkout_in, create_branch_in, create_tag_in, delete_branch_in, merge_in};
use crate::repo::{self, open};
use crate::types::{
    FlowConfig, FlowFinishOptions, FlowKind, FlowPrefixes, MergeOptions, MergeOutcome,
};

fn get(config: &git2::Config, key: &str) -> Option<String> {
    config.get_string(key).ok()
}

fn read_config(repo: &Repository) -> Result<FlowConfig> {
    let config = repo.config()?;
    let enabled = get(&config, "gitflow.branch.develop").is_some();
    let default_master = if repo.find_branch("main", BranchType::Local).is_ok()
        || repo.find_branch("master", BranchType::Local).is_err()
    {
        "main"
    } else {
        "master"
    };
    Ok(FlowConfig {
        enabled,
        master: get(&config, "gitflow.branch.master").unwrap_or_else(|| default_master.into()),
        develop: get(&config, "gitflow.branch.develop").unwrap_or_else(|| "develop".into()),
        prefixes: FlowPrefixes {
            feature: get(&config, "gitflow.prefix.feature").unwrap_or_else(|| "feature/".into()),
            release: get(&config, "gitflow.prefix.release").unwrap_or_else(|| "release/".into()),
            hotfix: get(&config, "gitflow.prefix.hotfix").unwrap_or_else(|| "hotfix/".into()),
            bugfix: get(&config, "gitflow.prefix.bugfix").unwrap_or_else(|| "bugfix/".into()),
            support: get(&config, "gitflow.prefix.support").unwrap_or_else(|| "support/".into()),
        },
        version_tag: get(&config, "gitflow.prefix.versiontag").unwrap_or_default(),
        keep_branches: config
            .get_bool("gitflow.feature.finish.keep")
            .unwrap_or(false),
        tag: !config
            .get_bool("gitflow.release.finish.notag")
            .unwrap_or(false),
    })
}

/// Types terminés par une fusion (`support` ne se termine pas).
const FINISHED: [&str; 4] = ["feature", "bugfix", "release", "hotfix"];

pub fn flow_config(path: &str) -> Result<FlowConfig> {
    let repo = open(path)?;
    read_config(&repo)
}

/// Active Git Flow : écrit la configuration et crée la branche de développement.
pub fn flow_init(path: &str, config: &FlowConfig) -> Result<FlowConfig> {
    let repo = open(path)?;
    let head = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
    let (master, develop) = (config.master.trim(), config.develop.trim());
    if master.is_empty() || develop.is_empty() || master == develop {
        bail!(FlowSameBranches);
    }
    if repo.find_branch(master, BranchType::Local).is_err() {
        repo.branch(master, &head, false)?;
    }
    if repo.find_branch(develop, BranchType::Local).is_err() {
        let base = repo
            .find_branch(master, BranchType::Local)?
            .get()
            .peel_to_commit()?;
        repo.branch(develop, &base, false)?;
    }
    let mut cfg = repo.config()?;
    cfg.set_str("gitflow.branch.master", master)?;
    cfg.set_str("gitflow.branch.develop", develop)?;
    let p = &config.prefixes;
    for (key, value) in [
        ("feature", &p.feature),
        ("release", &p.release),
        ("hotfix", &p.hotfix),
        ("bugfix", &p.bugfix),
        ("support", &p.support),
        ("versiontag", &config.version_tag),
    ] {
        cfg.set_str(&format!("gitflow.prefix.{key}"), value.trim())?;
    }
    // Mêmes clés que git flow (AVH) : les deux outils suivent les mêmes préférences.
    for kind in FINISHED {
        cfg.set_bool(&format!("gitflow.{kind}.finish.keep"), config.keep_branches)?;
    }
    for kind in ["release", "hotfix"] {
        cfg.set_bool(&format!("gitflow.{kind}.finish.notag"), !config.tag)?;
    }
    read_config(&repo)
}

/// Désactive Git Flow : retire la configuration `gitflow.*` du dépôt. Les branches restent.
pub fn flow_disable(path: &str) -> Result<()> {
    let repo = open(path)?;
    let mut local = repo.config()?.open_level(git2::ConfigLevel::Local)?;
    let mut names: Vec<String> = Vec::new();
    local.entries(Some("^gitflow\\."))?.for_each(|entry| {
        if let Ok(name) = entry.name() {
            names.push(name.to_string());
        }
    })?;
    names.sort();
    names.dedup();
    for name in names {
        local.remove_multivar(&name, ".*")?;
    }
    Ok(())
}

fn prefix(config: &FlowConfig, kind: FlowKind) -> &str {
    match kind {
        FlowKind::Feature => &config.prefixes.feature,
        FlowKind::Release => &config.prefixes.release,
        FlowKind::Hotfix => &config.prefixes.hotfix,
        FlowKind::Bugfix => &config.prefixes.bugfix,
        FlowKind::Support => &config.prefixes.support,
    }
}

fn enabled_config(repo: &Repository) -> Result<FlowConfig> {
    let config = read_config(repo)?;
    if !config.enabled {
        bail!(FlowNotEnabled);
    }
    Ok(config)
}

/// Crée et extrait la branche `préfixe + nom` ; renvoie son nom.
pub fn flow_start(path: &str, kind: FlowKind, name: &str) -> Result<String> {
    let repo = open(path)?;
    let config = enabled_config(&repo)?;
    let name = name.trim();
    if name.is_empty() {
        bail!(NameRequired);
    }
    let base = match kind {
        FlowKind::Feature | FlowKind::Bugfix | FlowKind::Release => &config.develop,
        FlowKind::Hotfix | FlowKind::Support => &config.master,
    };
    let branch = format!("{}{name}", prefix(&config, kind));
    create_branch_in(&repo, &branch, base, true)?;
    Ok(branch)
}

/// Termine une branche : fusion sans avance rapide dans develop (et dans master avec un tag
/// pour une release ou un hotfix), puis suppression. S'arrête au premier conflit.
pub fn flow_finish(
    path: &str,
    kind: FlowKind,
    name: &str,
    options: &FlowFinishOptions,
) -> Result<MergeOutcome> {
    let repo = open(path)?;
    let config = enabled_config(&repo)?;
    let branch = format!("{}{}", prefix(&config, kind), name.trim());
    if repo.find_branch(&branch, BranchType::Local).is_err() {
        bail!(BranchNotFound, branch);
    }
    let no_ff = |into: &str| MergeOptions {
        no_fast_forward: true,
        message: Some(format!("Merge branch '{branch}' into {into}")),
        no_verify: false,
    };
    match kind {
        FlowKind::Support => bail!(FlowSupportFinish),
        FlowKind::Feature | FlowKind::Bugfix => {
            checkout_in(&repo, &config.develop)?;
            if merge_in(&repo, &branch, &no_ff(&config.develop))? == MergeOutcome::Conflicts {
                return Ok(MergeOutcome::Conflicts);
            }
        }
        FlowKind::Release | FlowKind::Hotfix => {
            checkout_in(&repo, &config.master)?;
            if merge_in(&repo, &branch, &no_ff(&config.master))? == MergeOutcome::Conflicts {
                return Ok(MergeOutcome::Conflicts);
            }
            if let Some(message) = options
                .tag_message
                .as_deref()
                .filter(|m| !m.trim().is_empty())
            {
                let tag = format!("{}{}", config.version_tag, name.trim());
                create_tag_in(&repo, &tag, "HEAD", Some(message))?;
            }
            checkout_in(&repo, &config.develop)?;
            if merge_in(&repo, &branch, &no_ff(&config.develop))? == MergeOutcome::Conflicts {
                return Ok(MergeOutcome::Conflicts);
            }
        }
    }
    if !options.keep_branch {
        delete_branch_in(&repo, &branch, false)?;
    }
    Ok(MergeOutcome::Merged)
}
