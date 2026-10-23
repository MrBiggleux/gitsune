//! Attributs : `.gitattributes` à la racine (partagé) et `.git/info/attributes` (local).
//! Lecture, écriture (sans commit), aperçu des fichiers suivis concernés par chaque règle
//! d'un brouillon, et renormalisation (`git add --renormalize .`) après un changement des
//! fins de ligne.

use std::fs;
use std::path::{Path, PathBuf};

use git2::Repository;
use globset::{GlobBuilder, GlobSetBuilder};

use crate::error::Result;
use crate::lfs::{self, GitRuntime};
use crate::repo::{open, workdir};
use crate::types::{AttributesPreview, AttributesRuleMatch, AttributesTarget};

/// Fichiers donnés en exemple par règle.
const SAMPLES: usize = 5;

/// Mode d'un sous-module dans l'index (pas de fichier à relire).
const GITLINK: u32 = 0o160000;

fn target_path(repo: &Repository, target: AttributesTarget) -> Result<PathBuf> {
    Ok(match target {
        AttributesTarget::Gitattributes => workdir(repo)?.join(".gitattributes"),
        AttributesTarget::Info => repo.path().join("info").join("attributes"),
    })
}

/// Contenu du fichier (vide s'il n'existe pas).
pub fn read_attributes(path: &str, target: AttributesTarget) -> Result<String> {
    let repo = open(path)?;
    Ok(fs::read_to_string(target_path(&repo, target)?).unwrap_or_default())
}

/// Remplace le contenu du fichier (créé au besoin). Aucun commit n'est fait.
pub fn write_attributes(path: &str, target: AttributesTarget, content: &str) -> Result<()> {
    let repo = open(path)?;
    let file = target_path(&repo, target)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(file, content)?;
    Ok(())
}

/// Motif d'une ligne de règle, ou `None` (vide, commentaire, définition de macro
/// `[attr]…`). Les guillemets C (`"a b" text`) ne sont pas pris en charge.
fn pattern_of(line: &str) -> Option<&str> {
    let line = line.trim_start();
    if line.is_empty() || line.starts_with('#') || line.starts_with("[attr]") {
        return None;
    }
    line.split_whitespace().next()
}

/// Motif `.gitattributes` → glob sur un chemin relatif. Comme pour .gitignore, un motif
/// sans « / » vaut à tout niveau ; mais un motif de dossier (`/` final) ou négatif ne
/// concerne aucun fichier (Git l'ignore).
pub(crate) fn glob_of(pattern: &str) -> Option<String> {
    if pattern.starts_with('!') || pattern.ends_with('/') {
        return None;
    }
    let pattern = pattern.strip_prefix('\\').unwrap_or(pattern);
    Some(match pattern.strip_prefix('/') {
        Some(anchored) => anchored.to_string(),
        None if pattern.contains('/') => pattern.to_string(),
        None => format!("**/{pattern}"),
    })
}

/// Aperçu d'un brouillon : pour chaque règle, les fichiers suivis qu'elle concerne ; et
/// les règles qui concernent `probe` (chemin testé). Tous les motifs sont évalués en une
/// seule passe sur l'index.
pub fn attributes_preview(
    path: &str,
    content: &str,
    probe: Option<&str>,
) -> Result<AttributesPreview> {
    let repo = open(path)?;
    let mut rules: Vec<AttributesRuleMatch> = Vec::new();
    let mut builder = GlobSetBuilder::new();
    // Indice de la règle (dans `rules`) de chaque glob compilé.
    let mut owners: Vec<usize> = Vec::new();
    for (i, line) in content.lines().enumerate() {
        let Some(pattern) = pattern_of(line) else {
            continue;
        };
        let rule = rules.len();
        rules.push(AttributesRuleMatch {
            line: i + 1,
            files: 0,
            samples: Vec::new(),
        });
        let glob = glob_of(pattern).and_then(|g| {
            GlobBuilder::new(&g)
                .literal_separator(true)
                .backslash_escape(true)
                .build()
                .ok()
        });
        if let Some(glob) = glob {
            builder.add(glob);
            owners.push(rule);
        }
    }
    let set = builder
        .build()
        .unwrap_or_else(|_| globset::GlobSet::empty());

    let index = repo.index()?;
    let mut files = 0;
    let mut hits = Vec::new();
    for entry in index.iter() {
        // Une entrée par fichier : les étapes d'un conflit (1 à 3) sont sautées.
        if (entry.flags >> 12) & 0x3 > 1 {
            continue;
        }
        files += 1;
        if set.is_empty() {
            continue;
        }
        let file = String::from_utf8_lossy(&entry.path);
        set.matches_into(Path::new(file.as_ref()), &mut hits);
        for &glob in &hits {
            let rule = &mut rules[owners[glob]];
            rule.files += 1;
            if rule.samples.len() < SAMPLES {
                rule.samples.push(file.to_string());
            }
        }
    }

    let probe = match probe.map(|p| p.trim().trim_start_matches('/')) {
        Some(p) if !p.is_empty() => {
            let mut lines: Vec<usize> = set
                .matches(Path::new(p))
                .into_iter()
                .map(|glob| rules[owners[glob]].line)
                .collect();
            lines.sort_unstable();
            lines
        }
        _ => Vec::new(),
    };
    Ok(AttributesPreview {
        rules,
        files,
        probe,
    })
}

/// Relit tous les fichiers suivis à travers les filtres en place (fins de ligne, LFS…) et
/// met l'index à jour, comme `git add --renormalize .`. Renvoie le nombre de fichiers dont
/// le contenu indexé a changé (à commiter). Les fichiers LFS passent par `git lfs clean`.
pub fn renormalize(path: &str, runtime: &GitRuntime) -> Result<usize> {
    let repo = open(path)?;
    let lfs = lfs::declares_lfs(&repo);
    let root = workdir(&repo)?;
    let mut index = repo.index()?;
    let entries: Vec<(PathBuf, git2::Oid)> = index
        .iter()
        .filter(|e| (e.flags >> 12) & 0x3 == 0 && e.mode != GITLINK)
        .map(|e| {
            let rel = String::from_utf8_lossy(&e.path).into_owned();
            (PathBuf::from(rel), e.id)
        })
        .filter(|(rel, _)| root.join(rel).is_file())
        .collect();
    let mut changed = 0;
    for (rel, before) in entries {
        // Comme Git, libgit2 ne normalise pas (`text=auto`) un fichier dont la version
        // indexée contient déjà des CRLF : on retire l'entrée avant de l'ajouter de nouveau.
        index.remove_path(&rel)?;
        if lfs && lfs::is_lfs_file(&repo, &rel) {
            lfs::stage_lfs(&repo, &mut index, &rel, runtime)?;
        } else {
            index.add_path(&rel)?;
        }
        if index.get_path(&rel, 0).is_some_and(|e| e.id != before) {
            changed += 1;
        }
    }
    index.write()?;
    Ok(changed)
}
