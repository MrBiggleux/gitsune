//! Contenu binaire d'un fichier avant et après une modification, pour comparer images et
//! vidéos dans l'interface (avant / après).

use base64::Engine;
use git2::Oid;

use crate::diff::{commit_diff_default, range_diff, workdir_diff_default};
use crate::error::Result;
use crate::repo::{self, open};
use crate::types::{DiffTarget, FileBlob, FileSide};

/// Au-delà, le contenu n'est pas transmis (l'interface affiche la taille seulement).
pub const MAX_MEDIA_BYTES: u64 = 25 * 1024 * 1024;

/// Type MIME d'après l'extension (images et vidéos affichables).
pub fn mime_of(path: &str) -> Option<&'static str> {
    let ext = path.rsplit('.').next()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        _ => return None,
    })
}

fn blob(repo: &git2::Repository, id: Oid, path: &str) -> Result<Option<FileBlob>> {
    if id.is_zero() {
        return Ok(None);
    }
    let blob = repo.find_blob(id)?;
    Ok(Some(encode_blob(blob.content(), path)))
}

/// Contenu en base64 (rien au-delà de `MAX_MEDIA_BYTES`), avec sa taille et son type MIME.
pub(crate) fn encode_blob(bytes: &[u8], path: &str) -> FileBlob {
    let size = bytes.len() as u64;
    FileBlob {
        data: (size <= MAX_MEDIA_BYTES)
            .then(|| base64::engine::general_purpose::STANDARD.encode(bytes)),
        size,
        mime: mime_of(path).map(str::to_string),
    }
}

/// Version `side` du fichier visé par `target` (`None` : il n'existe pas de ce côté).
pub fn file_blob(path: &str, target: &DiffTarget, side: FileSide) -> Result<Option<FileBlob>> {
    let repo = open(path)?;
    match target {
        DiffTarget::Commit { id, path: file } => {
            let commit = repo::resolve_commit(&repo, id)?;
            let diff = commit_diff_default(&repo, &commit)?;
            let Some(delta) = diff.deltas().find(|d| {
                d.new_file().path().and_then(|p| p.to_str()) == Some(file.as_str())
                    || d.old_file().path().and_then(|p| p.to_str()) == Some(file.as_str())
            }) else {
                bail!(FileNotInCommit, file.as_str());
            };
            let entry = if side == FileSide::Old {
                delta.old_file()
            } else {
                delta.new_file()
            };
            let name = entry
                .path()
                .and_then(|p| p.to_str())
                .unwrap_or(file)
                .to_string();
            blob(&repo, entry.id(), &name)
        }
        DiffTarget::Range {
            from,
            to,
            path: file,
            old_path,
        } => {
            let (from, to) = (
                repo::resolve_commit(&repo, from)?,
                repo::resolve_commit(&repo, to)?,
            );
            let mut paths = vec![file.clone()];
            paths.extend(old_path.clone());
            let diff = range_diff(
                &repo,
                &from,
                &to,
                &crate::types::DiffOptions::default(),
                &paths,
            )?;
            let Some(delta) = diff.deltas().find(|d| {
                d.new_file().path().and_then(|p| p.to_str()) == Some(file.as_str())
                    || d.old_file().path().and_then(|p| p.to_str()) == Some(file.as_str())
            }) else {
                bail!(FileNotInCommit, file.as_str());
            };
            let entry = if side == FileSide::Old {
                delta.old_file()
            } else {
                delta.new_file()
            };
            blob(&repo, entry.id(), file)
        }
        DiffTarget::Workdir { path: file, staged } => {
            // Non indexé, côté nouveau : le fichier tel qu'il est sur le disque.
            if !staged && side == FileSide::New {
                let Some(workdir) = repo.workdir() else {
                    return Ok(None);
                };
                return match std::fs::read(workdir.join(file)) {
                    Ok(bytes) => Ok(Some(encode_blob(&bytes, file))),
                    Err(_) => Ok(None),
                };
            }
            let diff = workdir_diff_default(&repo, file, *staged)?;
            match diff.deltas().next() {
                Some(delta) => {
                    let entry = if side == FileSide::Old {
                        delta.old_file()
                    } else {
                        delta.new_file()
                    };
                    blob(&repo, entry.id(), file)
                }
                // Pas de différence : la version de l'index (identique des deux côtés).
                None => {
                    let index = repo.index()?;
                    match index.get_path(std::path::Path::new(file), 0) {
                        Some(entry) => blob(&repo, entry.id, file),
                        None => Ok(None),
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn avant_apres_d_une_image_modifiee() {
        let dir = tempfile::tempdir().unwrap();
        let repo = git2::Repository::init(dir.path()).unwrap();
        let mut config = repo.config().unwrap();
        config.set_str("user.name", "Test").unwrap();
        config.set_str("user.email", "test@example.com").unwrap();
        let file = dir.path().join("logo.png");
        fs::write(&file, [1u8, 2, 3]).unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(std::path::Path::new("logo.png")).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = repo.signature().unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "image", &tree, &[])
            .unwrap();
        fs::write(&file, [9u8, 9]).unwrap();

        let path = dir.path().to_string_lossy().to_string();
        let target = DiffTarget::Workdir {
            path: "logo.png".into(),
            staged: false,
        };
        let old = file_blob(&path, &target, FileSide::Old).unwrap().unwrap();
        let new = file_blob(&path, &target, FileSide::New).unwrap().unwrap();
        assert_eq!(old.size, 3);
        assert_eq!(new.size, 2);
        assert_eq!(old.mime.as_deref(), Some("image/png"));
        assert_eq!(old.data.as_deref(), Some("AQID"));

        let head = repo.head().unwrap().target().unwrap().to_string();
        let commit = DiffTarget::Commit {
            id: head,
            path: "logo.png".into(),
        };
        assert!(file_blob(&path, &commit, FileSide::Old).unwrap().is_none());
        assert_eq!(
            file_blob(&path, &commit, FileSide::New)
                .unwrap()
                .unwrap()
                .size,
            3
        );
    }
}
