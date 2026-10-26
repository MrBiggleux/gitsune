//! Contexte des aides IA : diff indexé en texte unifié, borné en taille, et derniers
//! messages de commit (pour en reprendre le style et la langue). Aucun appel réseau ici :
//! l'envoi au modèle est l'affaire de l'application (src-tauri/src/ai.rs).

use git2::{Diff, Patch, Repository, Sort};
use serde::Serialize;

use crate::repo::{head_commit, open, resolve_commit};
use crate::Result;

/// Taille maximale du diff envoyé, en caractères (de l'ordre de 15 000 jetons) : au-delà, les
/// fichiers suivants ne sont plus résumés que par leurs nombres de lignes.
pub const DEFAULT_BUDGET: usize = 60_000;

/// Fichiers dont le contenu n'apprend rien au modèle (verrous, fichiers minifiés) : seules
/// leurs statistiques sont envoyées.
const SUMMARIZED: &[&str] = &[
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lockb",
    "Cargo.lock",
    "composer.lock",
    "poetry.lock",
    "Pipfile.lock",
    "Gemfile.lock",
    "go.sum",
    "packages.lock.json",
];

pub fn summarized(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    SUMMARIZED.contains(&name) || name.ends_with(".min.js") || name.ends_with(".map")
}

/// Diff prêt à envoyer : texte unifié, nombre de fichiers, et ce qui n'y figure qu'en
/// résumé (l'interface le signale : rien n'est tronqué en silence).
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PatchText {
    pub text: String,
    pub files: usize,
    /// Fichiers résumés faute de place (au-delà du budget).
    pub truncated: Vec<String>,
}

/// Diff indexé (HEAD → index) : ce que contiendra le prochain commit.
pub fn staged_patch(path: &str, budget: usize) -> Result<PatchText> {
    let repo = open(path)?;
    let tree = match head_commit(&repo)? {
        Some(commit) => Some(commit.tree()?),
        None => None,
    };
    let mut opts = git2::DiffOptions::new();
    opts.context_lines(3);
    let mut diff = repo.diff_tree_to_index(tree.as_ref(), None, Some(&mut opts))?;
    diff.find_similar(None)?;
    patch_text(&diff, budget)
}

/// Ce qu'un commit apporte, pour l'expliquer : son message complet et son diff (par
/// rapport au premier parent ; tout le contenu pour un premier commit).
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitPatch {
    pub message: String,
    /// Fusion : le diff montre ce qu'elle apporte à la branche (premier parent).
    pub merge: bool,
    pub patch: PatchText,
}

pub fn commit_patch(path: &str, id: &str, budget: usize) -> Result<CommitPatch> {
    let repo = open(path)?;
    let commit = resolve_commit(&repo, id)?;
    let parent = match commit.parent(0) {
        Ok(parent) => Some(parent.tree()?),
        Err(_) => None,
    };
    let mut opts = git2::DiffOptions::new();
    opts.context_lines(3);
    let mut diff =
        repo.diff_tree_to_tree(parent.as_ref(), Some(&commit.tree()?), Some(&mut opts))?;
    diff.find_similar(None)?;
    Ok(CommitPatch {
        message: String::from_utf8_lossy(commit.message_bytes())
            .trim()
            .to_string(),
        merge: commit.parent_count() > 1,
        patch: patch_text(&diff, budget)?,
    })
}

/// Ce qu'une branche apporte par rapport à sa base (branche principale…), pour l'expliquer.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchContext {
    pub branch: String,
    /// Base de comparaison (`None` : historique seul de la branche).
    pub base: Option<String>,
    /// Commits propres à la branche, et commits de la base qu'elle n'a pas.
    pub ahead: usize,
    pub behind: usize,
    /// Commits de la branche (les plus récents d'abord) : `abc1234 résumé — auteur, date`.
    pub commits: Vec<String>,
    /// Commits non listés faute de place.
    pub more_commits: usize,
    /// Diff depuis l'ancêtre commun (vide sans base ou sans commit propre).
    pub patch: PatchText,
}

/// Nombre de commits listés au plus.
const MAX_COMMITS: usize = 60;

fn commit_line(commit: &git2::Commit<'_>) -> String {
    let id = commit.id().to_string();
    let author = commit.author();
    let date = chrono::DateTime::from_timestamp(commit.time().seconds(), 0)
        .map(|d| d.format("%Y-%m-%d").to_string())
        .unwrap_or_default();
    format!(
        "{} {} — {}, {}",
        &id[..7.min(id.len())],
        commit.summary().ok().flatten().unwrap_or_default(),
        author.name().unwrap_or_default(),
        date
    )
}

/// Contexte d'une branche : commits propres et diff depuis l'ancêtre commun avec `base` ;
/// sans base (ou la branche elle-même), ses derniers commits seulement.
pub fn branch_context(
    path: &str,
    branch: &str,
    base: Option<&str>,
    budget: usize,
) -> Result<BranchContext> {
    let repo = open(path)?;
    let tip = resolve_commit(&repo, branch)?;
    let base_commit = match base {
        Some(name) => Some(resolve_commit(&repo, name)?),
        None => None,
    };
    let base_commit = base_commit.filter(|b| b.id() != tip.id());
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    walk.push(tip.id())?;
    let mut out = BranchContext {
        branch: branch.to_string(),
        base: base_commit.as_ref().and(base.map(str::to_string)),
        ..Default::default()
    };
    if let Some(base_commit) = &base_commit {
        walk.hide(base_commit.id())?;
        let (ahead, behind) = repo.graph_ahead_behind(tip.id(), base_commit.id())?;
        out.ahead = ahead;
        out.behind = behind;
        if ahead > 0 {
            let fork = repo.merge_base(tip.id(), base_commit.id())?;
            let fork_tree = repo.find_commit(fork)?.tree()?;
            let mut opts = git2::DiffOptions::new();
            opts.context_lines(3);
            let mut diff =
                repo.diff_tree_to_tree(Some(&fork_tree), Some(&tip.tree()?), Some(&mut opts))?;
            diff.find_similar(None)?;
            out.patch = patch_text(&diff, budget)?;
        }
    }
    // Sans base : les derniers commits de la branche ; avec : ses commits propres.
    let limit = if base_commit.is_some() {
        MAX_COMMITS
    } else {
        30
    };
    for (i, oid) in walk.enumerate() {
        if i >= limit {
            out.more_commits = if base_commit.is_some() {
                out.ahead.saturating_sub(limit)
            } else {
                0
            };
            break;
        }
        out.commits.push(commit_line(&repo.find_commit(oid?)?));
    }
    Ok(out)
}

/// Texte unifié d'un diff, fichier par fichier, dans la limite de `budget` caractères.
pub(crate) fn patch_text(diff: &Diff<'_>, budget: usize) -> Result<PatchText> {
    let mut out = PatchText {
        files: diff.deltas().len(),
        ..Default::default()
    };
    for index in 0..diff.deltas().len() {
        let Some(delta) = diff.get_delta(index) else {
            continue;
        };
        let path = delta
            .new_file()
            .path()
            .or(delta.old_file().path())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        let patch = Patch::from_diff(diff, index)?;
        let (added, removed) = match &patch {
            Some(p) => {
                let (_, a, r) = p.line_stats()?;
                (a, r)
            }
            None => (0, 0),
        };
        let stats = format!("--- {path} : +{added} -{removed}\n");
        if delta.flags().is_binary() || patch.is_none() {
            out.text
                .push_str(&format!("--- {path} : fichier binaire\n"));
            continue;
        }
        if summarized(&path) {
            out.text.push_str(&stats);
            continue;
        }
        let mut text = String::new();
        if let Some(mut patch) = patch {
            let buf = patch.to_buf()?;
            text = String::from_utf8_lossy(&buf).into_owned();
        }
        if out.text.len() + text.len() > budget {
            out.text.push_str(&stats);
            out.truncated.push(path);
        } else {
            out.text.push_str(&text);
        }
    }
    Ok(out)
}

/// Résumés (première ligne) des `count` derniers commits de HEAD, fusions exclues : le
/// modèle en reprend la langue, la convention et le ton.
pub fn recent_subjects(path: &str, count: usize) -> Result<Vec<String>> {
    let repo = open(path)?;
    recent_subjects_of(&repo, count)
}

fn recent_subjects_of(repo: &Repository, count: usize) -> Result<Vec<String>> {
    if head_commit(repo)?.is_none() {
        return Ok(Vec::new());
    }
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TIME)?;
    walk.push_head()?;
    let mut out = Vec::new();
    for oid in walk.take(count * 3) {
        let commit = repo.find_commit(oid?)?;
        if commit.parent_count() > 1 {
            continue;
        }
        if let Ok(Some(summary)) = commit.summary() {
            out.push(summary.to_string());
        }
        if out.len() == count {
            break;
        }
    }
    Ok(out)
}
