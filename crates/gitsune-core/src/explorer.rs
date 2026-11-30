//! Explorateur de dépôt : arbre des fichiers d'une révision (HEAD, branche, tag ou commit),
//! lu dossier par dossier, liste de tous ses fichiers pour la recherche, et contenu d'un
//! fichier. Tout est lu dans les objets Git : la copie de travail n'est jamais touchée.

use std::cmp::Ordering;
use std::path::Path;

use git2::{Commit, ObjectType, Repository, TreeWalkMode, TreeWalkResult};
use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::media::{encode_blob, mime_of};
use crate::repo::{self, open};
use crate::types::FileBlob;

/// Au-delà, le texte d'un fichier n'est pas transmis (fichier généré, données).
const MAX_BYTES: usize = 4 * 1024 * 1024;
const MAX_LINES: usize = 100_000;
/// Fichiers listés au plus pour la recherche : au-delà, la liste est partielle.
const MAX_FILES: usize = 200_000;

/// Sorte d'entrée d'un arbre Git.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum EntryKind {
    Dir,
    File,
    Symlink,
    /// Sous-module : un commit d'un autre dépôt.
    Submodule,
}

/// Entrée d'un dossier de l'arbre.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TreeEntry {
    pub name: String,
    /// Chemin relatif au dépôt, avec des `/`.
    pub path: String,
    pub kind: EntryKind,
    /// Taille d'un fichier en octets (`None` : dossier, sous-module).
    pub size: Option<u64>,
}

/// Un dossier de l'arbre d'une révision.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RevTree {
    /// Commit lu (`None` : dépôt sans commit).
    pub commit: Option<String>,
    /// Dossier lu (vide : la racine).
    pub dir: String,
    /// Dossiers d'abord, puis fichiers, par nom.
    pub entries: Vec<TreeEntry>,
}

/// Tous les fichiers d'une révision (recherche par nom).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TreeFiles {
    pub commit: Option<String>,
    pub files: Vec<String>,
    /// Arbre immense : liste arrêtée à `MAX_FILES`.
    pub truncated: bool,
}

/// Contenu d'un fichier dans une révision.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RevFile {
    pub path: String,
    pub commit: String,
    pub kind: EntryKind,
    pub size: u64,
    /// Lignes du texte (vide : binaire, trop grand, lien ou sous-module).
    pub lines: Vec<String>,
    pub binary: bool,
    pub too_large: bool,
    /// Image ou vidéo affichable (aperçu).
    pub media: Option<FileBlob>,
    /// Cible d'un lien symbolique, ou commit d'un sous-module.
    pub target: Option<String>,
}

/// Commit de la révision `rev` (vide : HEAD ; `None` : dépôt sans commit).
fn commit_of<'r>(repo: &'r Repository, rev: Option<&str>) -> Result<Option<Commit<'r>>> {
    match rev.map(str::trim).filter(|r| !r.is_empty()) {
        Some(rev) => Ok(Some(repo::resolve_commit(repo, rev)?)),
        None => repo::head_commit(repo),
    }
}

/// Chemin de dossier nettoyé : sans `/` en tête ni en fin.
fn clean_dir(dir: &str) -> String {
    dir.trim_matches('/').to_string()
}

fn kind_of(mode: i32) -> EntryKind {
    match mode {
        0o040000 => EntryKind::Dir,
        0o120000 => EntryKind::Symlink,
        0o160000 => EntryKind::Submodule,
        _ => EntryKind::File,
    }
}

/// Ordre de l'explorateur : dossiers (et sous-modules) d'abord, puis par nom, sans tenir
/// compte de la casse.
fn order(a: &TreeEntry, b: &TreeEntry) -> Ordering {
    let folder = |e: &TreeEntry| !matches!(e.kind, EntryKind::Dir | EntryKind::Submodule);
    folder(a)
        .cmp(&folder(b))
        .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        .then_with(|| a.name.cmp(&b.name))
}

/// Entrées du dossier `dir` (vide : la racine) dans la révision `rev` (vide : HEAD). Taille
/// des fichiers lue dans l'en-tête de l'objet, sans le décompresser en entier.
pub fn tree_entries(path: &str, rev: Option<&str>, dir: &str) -> Result<RevTree> {
    let repo = open(path)?;
    let dir = clean_dir(dir);
    let Some(commit) = commit_of(&repo, rev)? else {
        return Ok(RevTree {
            commit: None,
            dir,
            entries: Vec::new(),
        });
    };
    let root = commit.tree()?;
    let tree = if dir.is_empty() {
        root
    } else {
        let entry = root
            .get_path(Path::new(&dir))
            .map_err(|_| err!(PathNotFound, dir.clone()))?;
        if entry.kind() != Some(ObjectType::Tree) {
            bail!(PathNotFound, dir);
        }
        repo.find_tree(entry.id())?
    };
    let odb = repo.odb()?;
    let mut entries: Vec<TreeEntry> = tree
        .iter()
        .map(|e| {
            let name = String::from_utf8_lossy(e.name_bytes()).into_owned();
            let kind = kind_of(e.filemode());
            let size = matches!(kind, EntryKind::File | EntryKind::Symlink)
                .then(|| odb.read_header(e.id()).ok().map(|(size, _)| size as u64))
                .flatten();
            TreeEntry {
                path: if dir.is_empty() {
                    name.clone()
                } else {
                    format!("{dir}/{name}")
                },
                name,
                kind,
                size,
            }
        })
        .collect();
    entries.sort_by(order);
    Ok(RevTree {
        commit: Some(commit.id().to_string()),
        dir,
        entries,
    })
}

/// Tous les fichiers (et liens) de la révision `rev`, dans l'ordre de l'arbre ; pour la
/// recherche par nom, demandée seulement quand on tape dans le filtre.
pub fn tree_files(path: &str, rev: Option<&str>) -> Result<TreeFiles> {
    let repo = open(path)?;
    let Some(commit) = commit_of(&repo, rev)? else {
        return Ok(TreeFiles {
            commit: None,
            files: Vec::new(),
            truncated: false,
        });
    };
    let mut files = Vec::new();
    let mut truncated = false;
    commit
        .tree()?
        .walk(TreeWalkMode::PreOrder, |root, entry| {
            if entry.kind() != Some(ObjectType::Blob) {
                return TreeWalkResult::Ok;
            }
            if files.len() >= MAX_FILES {
                truncated = true;
                return TreeWalkResult::Abort;
            }
            files.push(format!(
                "{root}{}",
                String::from_utf8_lossy(entry.name_bytes())
            ));
            TreeWalkResult::Ok
        })
        .or_else(|e| {
            // `Abort` remonte comme une erreur de libgit2 : la liste est seulement partielle.
            if truncated {
                Ok(())
            } else {
                Err(e)
            }
        })?;
    Ok(TreeFiles {
        commit: Some(commit.id().to_string()),
        files,
        truncated,
    })
}

/// Lignes d'un texte (fin de ligne `\r\n` ou `\n`, sans la dernière ligne vide).
fn split_lines(content: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(content);
    let mut lines: Vec<String> = text
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l).to_string())
        .collect();
    if text.ends_with('\n') || text.is_empty() {
        lines.pop();
    }
    lines
}

/// Contenu du fichier `file` dans la révision `rev` (vide : HEAD) : texte, aperçu d'une
/// image ou d'une vidéo, cible d'un lien, commit d'un sous-module.
pub fn file_at(path: &str, rev: Option<&str>, file: &str) -> Result<RevFile> {
    let repo = open(path)?;
    let file = clean_dir(file);
    let commit = commit_of(&repo, rev)?.ok_or_else(|| err!(PathNotFound, file.clone()))?;
    let entry = commit
        .tree()?
        .get_path(Path::new(&file))
        .map_err(|_| err!(PathNotFound, file.clone()))?;
    let mut out = RevFile {
        path: file.clone(),
        commit: commit.id().to_string(),
        kind: kind_of(entry.filemode()),
        size: 0,
        lines: Vec::new(),
        binary: false,
        too_large: false,
        media: None,
        target: None,
    };
    match out.kind {
        EntryKind::Dir => bail!(PathNotFound, file),
        EntryKind::Submodule => {
            out.target = Some(entry.id().to_string());
            return Ok(out);
        }
        EntryKind::Symlink | EntryKind::File => {}
    }
    let blob = repo.find_blob(entry.id())?;
    let content = blob.content();
    out.size = content.len() as u64;
    if out.kind == EntryKind::Symlink {
        out.target = Some(String::from_utf8_lossy(content).into_owned());
        return Ok(out);
    }
    if mime_of(&file).is_some() {
        out.media = Some(encode_blob(content, &file));
    }
    if content.iter().take(8000).any(|b| *b == 0) {
        out.binary = true;
        return Ok(out);
    }
    if content.len() > MAX_BYTES {
        out.too_large = true;
        return Ok(out);
    }
    out.lines = split_lines(content);
    if out.lines.len() > MAX_LINES {
        out.lines.clear();
        out.too_large = true;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lignes_et_ordre() {
        assert_eq!(split_lines(b"a\r\nb\n"), ["a", "b"]);
        assert_eq!(split_lines(b"a\nb"), ["a", "b"]);
        assert!(split_lines(b"").is_empty());
        let entry = |name: &str, kind| TreeEntry {
            name: name.into(),
            path: name.into(),
            kind,
            size: None,
        };
        let mut entries = [
            entry("b.txt", EntryKind::File),
            entry("Zed", EntryKind::Dir),
            entry("A.md", EntryKind::File),
            entry("lib", EntryKind::Submodule),
            entry("alpha", EntryKind::Dir),
        ];
        entries.sort_by(order);
        let names: Vec<&str> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["alpha", "lib", "Zed", "A.md", "b.txt"]);
        assert_eq!(clean_dir("/src/lib/"), "src/lib");
    }
}
