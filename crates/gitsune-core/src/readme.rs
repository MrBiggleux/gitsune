//! README d'un dépôt (affiché après un clonage, ou à la demande) et fichiers qu'il cite :
//! Markdown liés (`docs/guide.md`) et images (`assets/logo.png`). Lecture seule, chemins
//! vérifiés (`ai::safe_path` : dans la copie de travail, hors de `.git`, sans sortir par un
//! lien symbolique), tailles plafonnées.

use std::fs;
use std::path::Path;

use serde::Serialize;

use crate::ai::safe_path;
use crate::error::Result;
use crate::repo::{open, workdir};

/// Au-delà, le texte est coupé (un README de plus d'1 Mo n'est plus à lire ici).
pub const README_MAX: usize = 1024 * 1024;
/// Image citée lue au plus.
pub const IMAGE_MAX: u64 = 5 * 1024 * 1024;

/// Dossiers où chercher, dans l'ordre de GitHub : `.github`, la racine, `docs`.
const DIRS: [&str; 3] = [".github", "", "docs"];
/// Noms reconnus, par ordre de préférence (la casse est ignorée).
const NAMES: [&str; 6] = [
    "readme.md",
    "readme.markdown",
    "readme.mdown",
    "readme.mkdn",
    "readme.txt",
    "readme",
];

/// Texte d'un README (ou d'un Markdown cité).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadmeFile {
    /// Chemin relatif au dépôt (`/`).
    pub path: String,
    pub content: String,
    /// Coupé à `README_MAX`.
    pub truncated: bool,
}

/// README du dépôt, ou `None` s'il n'y en a pas.
pub fn find_readme(path: &str) -> Result<Option<ReadmeFile>> {
    let root = workdir(&open(path)?)?;
    for dir in DIRS {
        let folder = if dir.is_empty() {
            root.clone()
        } else {
            root.join(dir)
        };
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };
        let files: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        for name in NAMES {
            if let Some(file) = files.iter().find(|f| f.eq_ignore_ascii_case(name)) {
                let rel = if dir.is_empty() {
                    file.clone()
                } else {
                    format!("{dir}/{file}")
                };
                return read_markdown(path, &rel).map(Some);
            }
        }
    }
    Ok(None)
}

/// Markdown du dépôt cité par un README (`docs/guide.md`), coupé à `README_MAX`.
pub fn read_markdown(path: &str, rel: &str) -> Result<ReadmeFile> {
    let file = safe_path(&workdir(&open(path)?)?, rel)?;
    if !file.is_file() {
        bail!(PathNotFound, rel);
    }
    let bytes = fs::read(&file)?;
    let truncated = bytes.len() > README_MAX;
    let mut content = String::from_utf8_lossy(&bytes[..bytes.len().min(README_MAX)]).into_owned();
    // Coupé au milieu d'un caractère : le caractère de remplacement final est retiré.
    if truncated {
        content = content.trim_end_matches('\u{fffd}').to_string();
    }
    Ok(ReadmeFile {
        path: rel.replace('\\', "/"),
        content,
        truncated,
    })
}

/// Type MIME d'une image d'après son extension ; `None` : pas une image affichable.
pub fn image_mime(rel: &str) -> Option<&'static str> {
    let ext = Path::new(rel).extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        _ => return None,
    })
}

/// Image du dépôt citée par un README : son type et son contenu (5 Mo au plus).
pub fn read_image(path: &str, rel: &str) -> Result<(&'static str, Vec<u8>)> {
    let mime = image_mime(rel).ok_or_else(|| err!(NotText, rel))?;
    let file = safe_path(&workdir(&open(path)?)?, rel)?;
    let meta = fs::metadata(&file).map_err(|_| err!(PathNotFound, rel))?;
    if !meta.is_file() {
        bail!(PathNotFound, rel);
    }
    if meta.len() > IMAGE_MAX {
        bail!(FileTooLarge, rel);
    }
    Ok((mime, fs::read(&file)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        git2::Repository::init(dir.path()).unwrap();
        dir
    }

    #[test]
    fn readme_dans_l_ordre_de_github() {
        let dir = repo();
        let p = dir.path().to_str().unwrap();
        assert_eq!(find_readme(p).unwrap(), None);
        fs::create_dir_all(dir.path().join("docs")).unwrap();
        fs::write(dir.path().join("docs/README.md"), "# Docs").unwrap();
        assert_eq!(find_readme(p).unwrap().unwrap().path, "docs/README.md");
        fs::write(dir.path().join("Readme.MD"), "# Racine").unwrap();
        let found = find_readme(p).unwrap().unwrap();
        assert_eq!(found.path, "Readme.MD");
        assert_eq!(found.content, "# Racine");
        fs::create_dir_all(dir.path().join(".github")).unwrap();
        fs::write(dir.path().join(".github/README.md"), "# GitHub").unwrap();
        assert_eq!(find_readme(p).unwrap().unwrap().path, ".github/README.md");
    }

    #[test]
    fn markdown_cite_coupe_et_chemins_refuses() {
        let dir = repo();
        let p = dir.path().to_str().unwrap();
        fs::write(dir.path().join("long.md"), "é".repeat(README_MAX)).unwrap();
        let long = read_markdown(p, "long.md").unwrap();
        assert!(long.truncated);
        assert!(long.content.len() <= README_MAX);
        assert!(!long.content.ends_with('\u{fffd}'));
        for bad in ["../dehors.md", "/etc/passwd", ".git/config"] {
            assert!(read_markdown(p, bad).is_err(), "{bad}");
        }
        assert_eq!(
            read_markdown(p, "absent.md").unwrap_err().code,
            crate::ErrorCode::PathNotFound
        );
    }

    #[test]
    fn images_du_depot() {
        let dir = repo();
        let p = dir.path().to_str().unwrap();
        fs::write(dir.path().join("logo.svg"), "<svg/>").unwrap();
        let (mime, bytes) = read_image(p, "logo.svg").unwrap();
        assert_eq!(mime, "image/svg+xml");
        assert_eq!(bytes, b"<svg/>");
        fs::write(dir.path().join("notes.txt"), "x").unwrap();
        assert!(read_image(p, "notes.txt").is_err());
        assert!(read_image(p, "../logo.png").is_err());
        assert_eq!(image_mime("a/B.JPEG"), Some("image/jpeg"));
    }
}
