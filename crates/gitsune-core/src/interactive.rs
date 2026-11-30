//! Rebase interactif : réordonner, renommer (reword), fusionner (squash, fixup) ou
//! supprimer (drop) les commits de la branche courante.
//!
//! Tout est calculé en mémoire : chaque commit est rejoué d'arbre à arbre (cherry-pick sans
//! copie de travail) et les nouveaux commits sont créés sans déplacer aucune référence. Le
//! résultat n'est appliqué qu'à la fin, d'un coup (extraction stricte si les fichiers
//! changent, puis la branche). Un conflit arrête tout avant le moindre changement : le dépôt
//! n'est jamais laissé dans un rebase à moitié fait, et rien n'est à annuler.

use std::collections::HashSet;

use git2::{Commit, Oid, Repository, RepositoryState, Tree};
use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::hooks;
use crate::repo::{self, open};
use crate::types::CommitSummary;

/// Commits rejoués au plus (au-delà : un rebase ordinaire convient mieux).
pub const MAX_COMMITS: usize = 300;
/// Sans commit à pousser : les derniers commits proposés.
const AUTO_COMMITS: usize = 10;
/// Commits « à pousser » cherchés au plus (au-delà, les plus anciens passent pour poussés).
const MAX_UNPUSHED: usize = 10_000;

/// Que faire d'un commit.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum TodoAction {
    /// Garder tel quel.
    Pick,
    /// Garder, avec un nouveau message.
    Reword,
    /// Fondre dans le commit gardé précédent, messages réunis.
    Squash,
    /// Fondre dans le commit gardé précédent, son message seul.
    Fixup,
    /// Supprimer.
    Drop,
}

/// Un commit à réécrire.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TodoCommit {
    pub commit: CommitSummary,
    /// Message complet.
    pub message: String,
    /// Déjà sur la branche suivie : le réécrire demandera un push forcé.
    pub pushed: bool,
}

/// Ce qu'un rebase interactif peut réécrire.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RebaseTodo {
    /// Commit sur lequel les commits sont rejoués (`None` : depuis le premier commit).
    pub base: Option<String>,
    /// HEAD à la préparation : l'exécution refuse si la branche a bougé entre-temps.
    pub head: String,
    /// Branche courante (`None` : HEAD détachée).
    pub branch: Option<String>,
    /// Du plus ancien au plus récent.
    pub commits: Vec<TodoCommit>,
}

/// Étape demandée : un commit de la liste, dans l'ordre voulu.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TodoStep {
    pub id: String,
    pub action: TodoAction,
    /// Nouveau message du commit gardé (reword, ou message d'un groupe squash).
    #[serde(default)]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum InteractiveOutcome {
    /// Branche réécrite.
    Done,
    /// Rien à changer (ordre et messages identiques).
    Unchanged,
    /// Un commit ne s'applique plus : rien n'a été modifié.
    Conflict,
}

/// Commit qui ne s'applique plus à sa nouvelle place, et les fichiers en conflit.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StepConflict {
    pub commit: CommitSummary,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InteractiveResult {
    pub outcome: InteractiveOutcome,
    /// Nouveau sommet de la branche (`Done`).
    pub head: Option<String>,
    /// Commits réécrits (créés à nouveau).
    pub rewritten: usize,
    pub conflict: Option<StepConflict>,
}

/// Branche pointée par HEAD (`None` : détachée).
fn current_branch(repo: &Repository) -> Option<String> {
    let head = repo.find_reference("HEAD").ok()?;
    let target = head.symbolic_target().ok()??;
    target.strip_prefix("refs/heads/").map(str::to_string)
}

/// Commits de HEAD absents de la branche suivie (au plus `MAX_UNPUSHED`).
fn unpushed(repo: &Repository, branch: Option<&str>, head: Oid) -> Option<HashSet<Oid>> {
    let upstream = repo
        .find_branch(branch?, git2::BranchType::Local)
        .ok()?
        .upstream()
        .ok()?
        .get()
        .target()?;
    let mut walk = repo.revwalk().ok()?;
    walk.push(head).ok()?;
    walk.hide(upstream).ok()?;
    Some(walk.take(MAX_UNPUSHED).filter_map(|id| id.ok()).collect())
}

/// Commits de `head` à `base` exclu, en suivant les premiers parents, du plus récent au
/// plus ancien ; `base` nul : jusqu'au premier commit.
fn chain<'r>(head: &Commit<'r>, base: Option<Oid>) -> Result<Vec<Commit<'r>>> {
    let mut out = Vec::new();
    let mut current = Some(head.clone());
    while let Some(commit) = current {
        if Some(commit.id()) == base {
            return Ok(out);
        }
        if out.len() >= MAX_COMMITS {
            bail!(TooManyCommits, MAX_COMMITS.to_string());
        }
        current = commit.parent(0).ok();
        out.push(commit);
    }
    if base.is_some() {
        bail!(NotInHistory, short(base));
    }
    Ok(out)
}

fn short(id: Option<Oid>) -> String {
    id.map(|i| i.to_string()[..7].to_string())
        .unwrap_or_default()
}

fn no_merges(commits: &[Commit<'_>]) -> Result<()> {
    if commits.iter().any(|c| c.parent_count() > 1) {
        bail!(MergeCommit, "Rebase interactif");
    }
    Ok(())
}

fn message_of(commit: &Commit<'_>) -> String {
    String::from_utf8_lossy(commit.message_bytes()).into_owned()
}

/// Commits que le rebase interactif peut réécrire : à partir de `from` (compris) jusqu'à
/// HEAD ; sans `from`, ceux qui ne sont pas encore poussés, sinon les derniers.
pub fn todo(path: &str, from: Option<&str>) -> Result<RebaseTodo> {
    let repo = open(path)?;
    let head = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
    let branch = current_branch(&repo);
    let unpushed = unpushed(&repo, branch.as_deref(), head.id());
    let commits: Vec<Commit<'_>> = match from.map(str::trim).filter(|f| !f.is_empty()) {
        Some(from) => {
            let first = repo::resolve_commit(&repo, from)?;
            let base = first.parent_id(0).ok();
            let commits = chain(&head, base)?;
            // Le premier parent de `from` atteint, mais par un autre chemin que `from`.
            if commits.last().map(|c| c.id()) != Some(first.id()) {
                bail!(NotInHistory, from);
            }
            no_merges(&commits)?;
            commits
        }
        None => {
            let mut out = Vec::new();
            let mut current = Some(head.clone());
            while let Some(commit) = current {
                let pending = unpushed.as_ref().is_some_and(|u| u.contains(&commit.id()));
                if commit.parent_count() > 1 || !pending || out.len() >= MAX_COMMITS {
                    break;
                }
                current = commit.parent(0).ok();
                out.push(commit);
            }
            if out.is_empty() {
                let mut current = Some(head.clone());
                while let Some(commit) = current {
                    if commit.parent_count() > 1 || out.len() >= AUTO_COMMITS {
                        break;
                    }
                    current = commit.parent(0).ok();
                    out.push(commit);
                }
            }
            if out.is_empty() {
                bail!(MergeCommit, "Rebase interactif");
            }
            out
        }
    };
    let base = commits.last().and_then(|c| c.parent_id(0).ok());
    Ok(RebaseTodo {
        base: base.map(|b| b.to_string()),
        head: head.id().to_string(),
        branch,
        commits: commits
            .iter()
            .rev()
            .map(|c| TodoCommit {
                commit: repo::summary_of(c),
                message: message_of(c),
                pushed: unpushed.as_ref().is_some_and(|u| !u.contains(&c.id())),
            })
            .collect(),
    })
}

/// Un commit gardé et ceux qui y sont fondus (squash, fixup).
struct Group<'r> {
    base: Commit<'r>,
    message: Option<String>,
    members: Vec<(Commit<'r>, TodoAction)>,
}

/// Rejoue `commit` sur `onto` (cherry-pick d'arbre à arbre) : le nouvel arbre, ou les
/// fichiers en conflit.
fn apply<'r>(
    repo: &'r Repository,
    commit: &Commit<'r>,
    onto: &Tree<'r>,
    empty: &Tree<'r>,
) -> Result<std::result::Result<Tree<'r>, Vec<String>>> {
    let ancestor = match commit.parent(0) {
        Ok(parent) => parent.tree()?,
        Err(_) => empty.clone(),
    };
    let mut index = repo.merge_trees(&ancestor, onto, &commit.tree()?, None)?;
    if index.has_conflicts() {
        let mut files: Vec<String> = index
            .conflicts()?
            .filter_map(|c| c.ok())
            .filter_map(|c| c.our.or(c.their).or(c.ancestor))
            .map(|e| String::from_utf8_lossy(&e.path).replace('\\', "/"))
            .collect();
        files.sort();
        files.dedup();
        return Ok(Err(files));
    }
    let id = index.write_tree_to(repo)?;
    Ok(Ok(repo.find_tree(id)?))
}

/// Message trimé, terminé par une fin de ligne (comme Git).
fn clean_message(text: &str) -> String {
    format!("{}\n", text.trim())
}

/// Réécrit les commits de `base` (exclu ; `None` : depuis le premier commit) à `head` selon
/// `steps` (du plus ancien au plus récent). `head` est celui de la préparation : si la
/// branche a bougé, rien n'est fait (`HeadMoved`).
pub fn run(
    path: &str,
    base: Option<&str>,
    head: &str,
    steps: &[TodoStep],
) -> Result<InteractiveResult> {
    let repo = open(path)?;
    if repo.state() != RepositoryState::Clean {
        bail!(OperationInProgress);
    }
    let current = repo::head_commit(&repo)?.ok_or_else(|| err!(UnbornHead))?;
    if current.id().to_string() != head {
        bail!(HeadMoved);
    }
    let base_commit = base.map(|b| repo::resolve_commit(&repo, b)).transpose()?;
    let commits = chain(&current, base_commit.as_ref().map(|c| c.id()))?;
    no_merges(&commits)?;
    // Les étapes doivent reprendre exactement ces commits, une fois chacun.
    let expected: HashSet<String> = commits.iter().map(|c| c.id().to_string()).collect();
    let given: HashSet<&str> = steps.iter().map(|s| s.id.as_str()).collect();
    if steps.len() != expected.len()
        || given.len() != expected.len()
        || !given.iter().all(|id| expected.contains(*id))
    {
        bail!(HeadMoved);
    }
    if steps.iter().all(|s| s.action == TodoAction::Drop) && base_commit.is_none() {
        bail!(NothingToCommit);
    }
    let upstream = base.unwrap_or("--root");
    hooks::verify_hook(&repo, "pre-rebase", &[upstream])?;

    // Groupes : un commit gardé, puis ceux qui y sont fondus. Un squash ou un fixup sans
    // commit gardé avant lui est gardé (comme un pick).
    let mut groups: Vec<Group<'_>> = Vec::new();
    for step in steps {
        let commit = repo.find_commit(Oid::from_str(&step.id)?)?;
        let message = step
            .message
            .as_deref()
            .map(str::trim)
            .filter(|m| !m.is_empty())
            .map(str::to_string);
        match step.action {
            TodoAction::Drop => {}
            TodoAction::Squash | TodoAction::Fixup if !groups.is_empty() => {
                groups
                    .last_mut()
                    .unwrap()
                    .members
                    .push((commit, step.action));
            }
            _ => groups.push(Group {
                base: commit,
                message,
                members: Vec::new(),
            }),
        }
    }

    let sig = repo::signature(&repo)?;
    let empty = repo.find_tree(repo.treebuilder(None)?.write()?)?;
    let mut parent: Option<Commit<'_>> = base_commit;
    let mut tree = match &parent {
        Some(p) => p.tree()?,
        None => empty.clone(),
    };
    let mut pairs: Vec<(String, String)> = Vec::new();
    for group in &groups {
        let original_message = message_of(&group.base);
        let same_message = group
            .message
            .as_deref()
            .is_none_or(|m| clean_message(m) == clean_message(&original_message));
        // Commit inchangé à sa place d'origine : gardé tel quel (même identifiant).
        if group.members.is_empty()
            && same_message
            && group.base.parent_id(0).ok() == parent.as_ref().map(|p| p.id())
        {
            tree = group.base.tree()?;
            parent = Some(group.base.clone());
            continue;
        }
        let mut next = tree.clone();
        for commit in std::iter::once(&group.base).chain(group.members.iter().map(|(c, _)| c)) {
            match apply(&repo, commit, &next, &empty)? {
                Ok(applied) => next = applied,
                Err(files) => {
                    return Ok(InteractiveResult {
                        outcome: InteractiveOutcome::Conflict,
                        head: None,
                        rewritten: 0,
                        conflict: Some(StepConflict {
                            commit: repo::summary_of(commit),
                            files,
                        }),
                    })
                }
            }
        }
        let squashed: Vec<String> = group
            .members
            .iter()
            .filter(|(_, action)| *action == TodoAction::Squash)
            .map(|(c, _)| message_of(c).trim().to_string())
            .collect();
        let (message, edited) = match &group.message {
            Some(m) if !same_message || !squashed.is_empty() => (clean_message(m), true),
            _ if !squashed.is_empty() => {
                let mut parts = vec![original_message.trim().to_string()];
                parts.extend(squashed);
                (clean_message(&parts.join("\n\n")), true)
            }
            _ => (original_message.clone(), false),
        };
        // Message nouveau : hooks prepare-commit-msg et commit-msg, comme `git rebase -i`.
        let message = if edited {
            hooks::commit_message(&repo, &message, "message", None)?
        } else {
            message
        };
        let parents: Vec<&Commit<'_>> = parent.iter().collect();
        let id = crate::signing::create_commit(
            &repo,
            &group.base.author(),
            &sig,
            &message,
            &next,
            &parents,
        )?;
        for commit in std::iter::once(&group.base).chain(group.members.iter().map(|(c, _)| c)) {
            pairs.push((commit.id().to_string(), id.to_string()));
        }
        tree = next;
        parent = Some(repo.find_commit(id)?);
    }

    let Some(new_head) = parent else {
        bail!(NothingToCommit);
    };
    if new_head.id() == current.id() {
        return Ok(InteractiveResult {
            outcome: InteractiveOutcome::Unchanged,
            head: Some(new_head.id().to_string()),
            rewritten: 0,
            conflict: None,
        });
    }
    // Fichiers différents (commit supprimé, ordre changé…) : extraction stricte, refusée
    // sans rien toucher si elle écraserait une modification locale.
    if new_head.tree_id() != current.tree_id() {
        crate::ops::checkout_strict(&repo, new_head.as_object())?;
    }
    repo.reference("ORIG_HEAD", current.id(), true, "rebase -i")?;
    let onto = base
        .map(|b| b[..b.len().min(7)].to_string())
        .unwrap_or_else(|| "--root".into());
    crate::signing::update_head(
        &repo,
        new_head.id(),
        &format!(
            "rebase -i (finish): returning to {}",
            current_branch(&repo).unwrap_or(onto)
        ),
    )?;
    let rewritten = pairs.len();
    hooks::after_rewrite(&repo, "rebase", &pairs);
    Ok(InteractiveResult {
        outcome: InteractiveOutcome::Done,
        head: Some(new_head.id().to_string()),
        rewritten,
        conflict: None,
    })
}
