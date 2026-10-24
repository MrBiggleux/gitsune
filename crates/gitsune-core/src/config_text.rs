//! Fichiers de configuration Git traités comme du texte, là où libgit2 ne suffit pas :
//! valeurs échappées pour les fichiers que Gitsune régénère entièrement, écriture atomique,
//! et retrait des en-têtes de section restés vides (libgit2 retire les clés mais jamais
//! l'en-tête, et ajoute une nouvelle section à la clé suivante : sans ce ménage, chaque
//! aller-retour laisserait un `[gitsune]` ou un `[includeIf "…"]` vide de plus).
//!
//! Le texte de l'utilisateur est conservé octet pour octet (fins de ligne CRLF comprises) :
//! seules les lignes d'en-tête visées disparaissent.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::error::Result;

/* ── Valeurs ────────────────────────────────────────────────────────────── */

/// Valeur au format de git-config : `\`, `"`, retour à la ligne, tabulation et retour
/// arrière échappés, autres caractères de contrôle retirés ; entre guillemets si elle
/// commence ou finit par une espace, ou contient `#` ou `;` (début de commentaire sinon).
pub(crate) fn quote_value(value: &str) -> String {
    let quoted = value.starts_with([' ', '\t'])
        || value.ends_with([' ', '\t'])
        || value.contains(['#', ';']);
    let mut out = String::with_capacity(value.len() + 2);
    if quoted {
        out.push('"');
    }
    for c in value.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    if quoted {
        out.push('"');
    }
    out
}

/* ── Écriture ───────────────────────────────────────────────────────────── */

/// Écrit un fichier de Gitsune d'un coup : fichier temporaire du même dossier (nom unique),
/// puis renommage. Un lecteur voit l'ancien contenu ou le nouveau, jamais un mélange.
pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let dir = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(dir)?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let tmp = dir.join(format!(
        ".{name}.{}.{}.tmp",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let written = fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, path));
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    Ok(written?)
}

/// Fichier réellement modifié derrière `path` (liens symboliques suivis, comme Git et
/// libgit2 : un `~/.gitconfig` géré par un dépôt de « dotfiles » reste un lien).
fn resolved(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Récrit un fichier de l'utilisateur (`~/.gitconfig`) sous le verrou de Git
/// (`<fichier>.lock`, créé exclusivement puis renommé, comme `git config`) : `edit` reçoit
/// le contenu actuel et rend le nouveau, ou `None` pour ne rien changer. Droits conservés.
pub(crate) fn edit_user_file(
    path: &Path,
    edit: impl FnOnce(&[u8]) -> Option<Vec<u8>>,
) -> Result<()> {
    let target = resolved(path);
    let mut lock_name = target.as_os_str().to_owned();
    lock_name.push(".lock");
    let lock = PathBuf::from(lock_name);
    let mut file = match OpenOptions::new().write(true).create_new(true).open(&lock) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            bail!(Locked, lock.to_string_lossy())
        }
        Err(e) => return Err(e.into()),
    };
    let result = (|| -> std::io::Result<bool> {
        let current = match fs::read(&target) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(e),
        };
        let Some(next) = edit(&current) else {
            return Ok(false);
        };
        file.write_all(&next)?;
        file.sync_all()?;
        if let Ok(meta) = fs::metadata(&target) {
            let _ = fs::set_permissions(&lock, meta.permissions());
        }
        Ok(true)
    })();
    drop(file);
    match result {
        Ok(true) => {
            if let Err(e) = fs::rename(&lock, &target) {
                let _ = fs::remove_file(&lock);
                return Err(e.into());
            }
            Ok(())
        }
        Ok(false) => {
            let _ = fs::remove_file(&lock);
            Ok(())
        }
        Err(e) => {
            let _ = fs::remove_file(&lock);
            Err(e.into())
        }
    }
}

/* ── En-têtes de section ────────────────────────────────────────────────── */

/// En-tête `[section]` ou `[section "sous-section"]` lu sur une ligne.
#[derive(Debug, PartialEq)]
struct Header {
    /// Nom de la section, en minuscules (Git n'en tient pas compte).
    section: String,
    /// Sous-section, échappements retirés (sensible à la casse).
    subsection: Option<String>,
    /// Rien d'autre sur la ligne (ni clé, ni commentaire) après le `]`.
    alone: bool,
}

/// Lit l'en-tête de section d'une ligne (`None` : ce n'en est pas un). La forme ancienne
/// `[section.sous-section]` garde son point dans le nom : elle ne correspond jamais à une
/// section que l'on cherche à retirer, ce qui est prudent.
fn parse_header(line: &str) -> Option<Header> {
    let rest = line.trim_start().strip_prefix('[')?;
    let end = rest.find(|c: char| c == ']' || c == '"' || c.is_whitespace())?;
    let section = rest[..end].to_ascii_lowercase();
    if section.is_empty() {
        return None;
    }
    let mut chars = rest[end..].chars();
    let mut subsection = None;
    let mut c = chars.next()?;
    while c.is_whitespace() {
        c = chars.next()?;
    }
    if c == '"' {
        let mut sub = String::new();
        loop {
            match chars.next()? {
                '\\' => sub.push(chars.next()?),
                '"' => break,
                c => sub.push(c),
            }
        }
        subsection = Some(sub);
        c = chars.next()?;
    }
    if c != ']' {
        return None;
    }
    Some(Header {
        section,
        subsection,
        alone: chars.as_str().trim().is_empty(),
    })
}

/// Sorte d'une ligne pour le ménage.
enum Line {
    Header(Header),
    Blank,
    /// Clé, valeur, commentaire ou suite d'une valeur sur plusieurs lignes.
    Content,
}

/// Retire les en-têtes des sections `section` (+ `subsection`) qui ne contiennent plus rien
/// (seulement des lignes blanches jusqu'à l'en-tête suivant ou la fin du fichier). Seules
/// ces lignes d'en-tête disparaissent ; tout le reste est conservé octet pour octet. `None` :
/// rien à retirer.
pub(crate) fn prune_empty_sections(
    text: &[u8],
    section: &str,
    subsection: Option<&str>,
) -> Option<Vec<u8>> {
    let pieces: Vec<&[u8]> = text.split_inclusive(|b| *b == b'\n').collect();
    let mut continued = false;
    let lines: Vec<Line> = pieces
        .iter()
        .map(|piece| {
            let line = String::from_utf8_lossy(piece);
            let content = line.trim_end_matches(['\n', '\r']);
            let was_continued = continued;
            // Une valeur qui finit par un `\` impair se poursuit à la ligne suivante.
            let trimmed = content.trim_start();
            continued = !trimmed.starts_with(['#', ';'])
                && content.chars().rev().take_while(|c| *c == '\\').count() % 2 == 1;
            if was_continued {
                Line::Content
            } else if trimmed.is_empty() {
                Line::Blank
            } else if let Some(header) = parse_header(content) {
                Line::Header(header)
            } else {
                Line::Content
            }
        })
        .collect();
    let mut remove = vec![false; lines.len()];
    for (i, line) in lines.iter().enumerate() {
        let Line::Header(h) = line else { continue };
        if !h.alone
            || !h.section.eq_ignore_ascii_case(section)
            || h.subsection.as_deref() != subsection
        {
            continue;
        }
        let empty = lines[i + 1..]
            .iter()
            .take_while(|l| !matches!(l, Line::Header(_)))
            .all(|l| matches!(l, Line::Blank));
        remove[i] = empty;
    }
    if !remove.contains(&true) {
        return None;
    }
    let mut out = Vec::with_capacity(text.len());
    for (piece, removed) in pieces.iter().zip(&remove) {
        if !removed {
            out.extend_from_slice(piece);
        }
    }
    Some(out)
}

/// Retire de `path` les en-têtes vides de la section (voir `prune_empty_sections`).
pub(crate) fn prune_file(path: &Path, section: &str, subsection: Option<&str>) -> Result<()> {
    if !path.exists() {
        return Ok(());
    }
    edit_user_file(path, |text| prune_empty_sections(text, section, subsection))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prune(text: &str, section: &str, subsection: Option<&str>) -> String {
        String::from_utf8(
            prune_empty_sections(text.as_bytes(), section, subsection)
                .unwrap_or_else(|| text.as_bytes().to_vec()),
        )
        .unwrap()
    }

    #[test]
    fn valeurs_echappees_relues_par_libgit2() {
        let values = [
            "main",
            "release/*",
            "a#b",
            "x;y",
            "dit \"oui\"",
            "C:\\dossier\\x",
            " espace devant",
            "fin ",
            "tab\tici",
            "deux\nlignes",
            "été ☃",
        ];
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("config");
        let mut text = String::from("[gitsune]\n");
        for v in values {
            text.push_str(&format!("\tprotected = {}\n", quote_value(v)));
        }
        std::fs::write(&file, &text).unwrap();
        let config = git2::Config::open(&file).unwrap();
        let mut back = Vec::new();
        let mut entries = config.multivar("gitsune.protected", None).unwrap();
        while let Some(Ok(e)) = entries.next() {
            back.push(e.value().unwrap().to_string());
        }
        assert_eq!(back, values, "{text}");
        assert_eq!(quote_value("main"), "main");
        assert_eq!(quote_value("a#b"), "\"a#b\"");
        assert_eq!(quote_value("x\u{1}y"), "xy");
    }

    #[test]
    fn en_tetes_lus() {
        let h = parse_header("[includeIf \"gitdir:/a/\\\\[b]/\"]").unwrap();
        assert_eq!(h.section, "includeif");
        assert_eq!(h.subsection.as_deref(), Some("gitdir:/a/\\[b]/"));
        assert!(h.alone);
        let h = parse_header("  [GitSune]  ").unwrap();
        assert_eq!(
            (h.section.as_str(), h.subsection, h.alone),
            ("gitsune", None, true)
        );
        assert!(!parse_header("[include] path = x").unwrap().alone);
        assert!(!parse_header("[gitsune] # note").unwrap().alone);
        assert_eq!(parse_header("[a.b]").unwrap().section, "a.b");
        assert!(parse_header("path = [x]").is_none());
        assert!(parse_header("[]").is_none());
        assert!(parse_header("[x \"non fermé]").is_none());
    }

    #[test]
    fn menage_des_sections_vides() {
        // Section vide entre deux autres, lignes blanches comprises.
        let text = "[user]\n\tname = Moi\n[gitsune]\n\n[pull]\n\trebase = true\n";
        assert_eq!(
            prune(text, "gitsune", None),
            "[user]\n\tname = Moi\n\n[pull]\n\trebase = true\n"
        );
        // Plusieurs en-têtes vides accumulés, et un non vide qui reste.
        let text = "[gitsune]\n[gitsune]\n\tprotected = main\n[gitsune]\n";
        assert_eq!(
            prune(text, "gitsune", None),
            "[gitsune]\n\tprotected = main\n"
        );
        // Un commentaire garde la section.
        let text = "[gitsune]\n\t# à garder\n[core]\n";
        assert!(prune_empty_sections(text.as_bytes(), "gitsune", None).is_none());
        // Une clé sur la ligne d'en-tête aussi.
        assert!(prune_empty_sections(b"[gitsune] protected = x\n", "gitsune", None).is_none());
        // Pas d'autre section ni d'autre sous-section.
        let text = "[gitsune \"x\"]\n[core]\n[gitsune]\n";
        assert_eq!(prune(text, "gitsune", None), "[gitsune \"x\"]\n[core]\n");
        // En-tête en dernière ligne, sans fin de ligne.
        assert_eq!(
            prune("[user]\n\tname = Moi\n[gitsune]", "gitsune", None),
            "[user]\n\tname = Moi\n"
        );
        // CRLF : le reste est conservé tel quel.
        let text = "[user]\r\n\tname = Moi\r\n[gitsune]\r\n\r\n[core]\r\n\tautocrlf = true\r\n";
        assert_eq!(
            prune(text, "gitsune", None),
            "[user]\r\n\tname = Moi\r\n\r\n[core]\r\n\tautocrlf = true\r\n"
        );
        // Une valeur sur plusieurs lignes dont la suite ressemble à un en-tête.
        let text = "[alias]\n\tx = !echo \\\n[gitsune]\n[gitsune]\n";
        assert_eq!(
            prune(text, "gitsune", None),
            "[alias]\n\tx = !echo \\\n[gitsune]\n"
        );
    }

    #[test]
    fn menage_des_include_if() {
        let cond = "gitdir:/home/moi/[a]/";
        let header = "[includeIf \"gitdir:/home/moi/[a]/\"]";
        // Le chemin de l'utilisateur sous la même condition : la section reste.
        let text = format!("{header}\n\tpath = ~/.gitconfig-travail\n");
        assert!(prune_empty_sections(text.as_bytes(), "includeIf", Some(cond)).is_none());
        // Vide : retirée, l'autre condition reste ; la casse du nom de section ne compte pas.
        let text = "[core]\n\teditor = vim\n[includeif \"gitdir:/home/moi/[a]/\"]\n\
                    [includeIf \"gitdir:/autre/\"]\n\tpath = x\n";
        assert_eq!(
            prune(text, "includeIf", Some(cond)),
            "[core]\n\teditor = vim\n[includeIf \"gitdir:/autre/\"]\n\tpath = x\n"
        );
        // La sous-section tient compte de la casse.
        let text = "[includeIf \"gitdir:/Home/\"]\n";
        assert!(
            prune_empty_sections(text.as_bytes(), "includeIf", Some("gitdir:/home/")).is_none()
        );
    }

    #[test]
    fn modification_sous_verrou() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("gitconfig");
        std::fs::write(&file, "[user]\n\tname = Moi\n[gitsune]\n").unwrap();
        prune_file(&file, "gitsune", None).unwrap();
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "[user]\n\tname = Moi\n"
        );
        // Rien à changer : pas de verrou laissé.
        prune_file(&file, "gitsune", None).unwrap();
        assert!(!dir.path().join("gitconfig.lock").exists());
        // Verrou pris par un autre (git config en cours) : erreur, fichier intact.
        std::fs::write(dir.path().join("gitconfig.lock"), "").unwrap();
        std::fs::write(&file, "[gitsune]\n").unwrap();
        assert!(prune_file(&file, "gitsune", None).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "[gitsune]\n");
        // Écriture atomique d'un fichier de Gitsune : dossier créé, aucun reste.
        let own = dir.path().join("a").join("common.gitconfig");
        write_atomic(&own, b"[gitsune]\n").unwrap();
        write_atomic(&own, b"").unwrap();
        assert_eq!(std::fs::read(&own).unwrap(), b"");
        assert_eq!(std::fs::read_dir(own.parent().unwrap()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn lien_symbolique_suivi() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("dotfiles-gitconfig");
        std::fs::write(&real, "[gitsune]\n[user]\n\tname = Moi\n").unwrap();
        let link = dir.path().join(".gitconfig");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        prune_file(&link, "gitsune", None).unwrap();
        assert!(std::fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink());
        assert_eq!(
            std::fs::read_to_string(&real).unwrap(),
            "[user]\n\tname = Moi\n"
        );
    }
}
