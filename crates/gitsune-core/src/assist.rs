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

fn summarized(path: &str) -> bool {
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
