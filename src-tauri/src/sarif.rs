//! Fichiers SARIF lus sur le disque (résultats d'une analyse faite ailleurs, en CI le plus
//! souvent, quand GitHub Advanced Security n'est pas activé sur le dépôt) : lecture par le kit
//! du Bestiaire (`bestiaire_analysis::sarif`), rendue à plat pour l'interface (règles citées et
//! résultats, sévérités résolues, chemins de données).
//!
//! Seuls des fichiers `.sarif` ou `.json` sont lus, dans une taille raisonnable : le contenu
//! n'est jamais renvoyé tel quel, seulement le rapport d'un SARIF valide.

use std::path::Path;

use bestiaire_analysis::sarif::{SarifLog, SarifReport};
use gitsune_core::{bail, err, Error};

/// Au-delà, ce n'est plus un rapport à relire (CodeQL sur un très gros dépôt : quelques Mo).
pub const SARIF_MAX: u64 = 100 * 1024 * 1024;

/// Extension acceptée : `.sarif`, `.sarif.json`, ou `.json`.
pub fn is_sarif_name(file: &Path) -> bool {
    file.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("sarif") || e.eq_ignore_ascii_case("json"))
}

/// Rapport d'un fichier SARIF.
pub fn read_report(file: &Path) -> Result<SarifReport, Error> {
    let shown = file.to_string_lossy().into_owned();
    if !is_sarif_name(file) {
        bail!(InvalidSarif, shown);
    }
    let meta = std::fs::metadata(file).map_err(|_| err!(PathNotFound, shown.clone()))?;
    if !meta.is_file() {
        bail!(PathNotFound, shown);
    }
    if meta.len() > SARIF_MAX {
        return Err(
            err!(InvalidSarif, shown).detail(format!("plus de {} Mo", SARIF_MAX / (1024 * 1024)))
        );
    }
    let bytes = std::fs::read(file)?;
    parse(&bytes).map_err(|e| e.subject(shown))
}

/// Rapport d'un contenu SARIF (erreur `invalidSarif` avec la cause en détail).
pub fn parse(bytes: &[u8]) -> Result<SarifReport, Error> {
    log_of(bytes).map(|log| log.report())
}

fn log_of(bytes: &[u8]) -> Result<SarifLog, Error> {
    SarifLog::from_slice(bytes).map_err(|e| err!(InvalidSarif).detail(e.detail.unwrap_or_default()))
}

/// Nom d'un SARIF dans une archive : `.sarif` ou `.sarif.json` (pas tout `.json` : une
/// archive de CI en contient bien d'autres).
fn is_sarif_entry(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    !lower.ends_with('/') && (lower.ends_with(".sarif") || lower.ends_with(".sarif.json"))
}

/// Rapport des fichiers SARIF d'une archive zip (artefact de GitHub Actions) : les analyses
/// de tous les fichiers réunies en un rapport. `label` nomme l'archive dans les erreurs ;
/// archive sans SARIF : `invalidSarif`.
pub fn report_of_zip(bytes: &[u8], label: &str) -> Result<SarifReport, Error> {
    let entries = zip::entries(bytes).map_err(|e| err!(InvalidSarif, label).detail(e))?;
    let mut merged = SarifLog::default();
    let mut found = false;
    for entry in entries.iter().filter(|e| is_sarif_entry(&e.name)) {
        let content = zip::read(bytes, entry, SARIF_MAX)
            .map_err(|e| err!(InvalidSarif, format!("{label}/{}", entry.name)).detail(e))?;
        let log = log_of(&content).map_err(|e| e.subject(format!("{label}/{}", entry.name)))?;
        if !found {
            merged.version = log.version;
            merged.schema = log.schema;
            found = true;
        }
        merged.runs.extend(log.runs);
    }
    if !found {
        return Err(err!(InvalidSarif, label).detail("aucun fichier .sarif dans l'archive"));
    }
    Ok(merged.report())
}

/// Lecture minimale d'une archive zip en mémoire (répertoire central, fichiers « stockés » ou
/// « deflate », Zip64 compris), sans dépendance de plus que `flate2` : seuls les SARIF d'un
/// artefact de CI y sont lus, dans une taille bornée.
mod zip {
    use std::io::Read;

    /// Fichier de l'archive, d'après le répertoire central.
    pub struct Entry {
        pub name: String,
        method: u16,
        compressed: u64,
        size: u64,
        offset: u64,
    }

    fn u16_at(b: &[u8], at: usize) -> Option<u16> {
        Some(u16::from_le_bytes(b.get(at..at + 2)?.try_into().ok()?))
    }
    fn u32_at(b: &[u8], at: usize) -> Option<u32> {
        Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?))
    }
    fn u64_at(b: &[u8], at: usize) -> Option<u64> {
        Some(u64::from_le_bytes(b.get(at..at + 8)?.try_into().ok()?))
    }

    const EOCD: u32 = 0x0605_4b50;
    const EOCD64: u32 = 0x0606_4b50;
    const EOCD64_LOCATOR: u32 = 0x0706_4b50;
    const CENTRAL: u32 = 0x0201_4b50;
    const LOCAL: u32 = 0x0403_4b50;
    const MAX32: u32 = u32::MAX;

    /// Fichiers de l'archive (dossiers compris, à filtrer par nom).
    pub fn entries(b: &[u8]) -> Result<Vec<Entry>, &'static str> {
        // Fin du répertoire central : 22 octets + un commentaire de 64 Kio au plus.
        let floor = b.len().saturating_sub(22 + 0xFFFF);
        let eocd = (floor..b.len().saturating_sub(21))
            .rev()
            .find(|&i| u32_at(b, i) == Some(EOCD))
            .ok_or("pas une archive zip")?;
        let mut count = u64::from(u16_at(b, eocd + 10).ok_or("archive tronquée")?);
        let mut start = u64::from(u32_at(b, eocd + 16).ok_or("archive tronquée")?);
        // Zip64 : le localisateur précède la fin du répertoire central.
        if eocd >= 20 && u32_at(b, eocd - 20) == Some(EOCD64_LOCATOR) {
            let at = usize::try_from(u64_at(b, eocd - 12).ok_or("archive tronquée")?)
                .map_err(|_| "archive tronquée")?;
            if u32_at(b, at) != Some(EOCD64) {
                return Err("répertoire Zip64 introuvable");
            }
            count = u64_at(b, at + 32).ok_or("archive tronquée")?;
            start = u64_at(b, at + 48).ok_or("archive tronquée")?;
        }
        let mut at = usize::try_from(start).map_err(|_| "archive tronquée")?;
        let mut out = Vec::new();
        for _ in 0..count {
            if u32_at(b, at) != Some(CENTRAL) {
                return Err("répertoire central illisible");
            }
            let field = |o: usize| u32_at(b, at + o).ok_or("archive tronquée");
            let method = u16_at(b, at + 10).ok_or("archive tronquée")?;
            let (compressed32, size32, offset32) = (field(20)?, field(24)?, field(42)?);
            let name_len = usize::from(u16_at(b, at + 28).ok_or("archive tronquée")?);
            let extra_len = usize::from(u16_at(b, at + 30).ok_or("archive tronquée")?);
            let comment_len = usize::from(u16_at(b, at + 32).ok_or("archive tronquée")?);
            let name = b
                .get(at + 46..at + 46 + name_len)
                .ok_or("archive tronquée")?;
            let extra = b
                .get(at + 46 + name_len..at + 46 + name_len + extra_len)
                .ok_or("archive tronquée")?;
            // Zip64 : valeurs à 0xFFFFFFFF reprises du champ 0x0001, dans l'ordre taille,
            // taille compressée, position.
            let mut zip64 = zip64_values(extra);
            let mut pick = |v: u32| -> Result<u64, &'static str> {
                if v == MAX32 {
                    zip64.next().ok_or("champ Zip64 manquant")
                } else {
                    Ok(u64::from(v))
                }
            };
            let size = pick(size32)?;
            let compressed = pick(compressed32)?;
            let offset = pick(offset32)?;
            out.push(Entry {
                name: String::from_utf8_lossy(name).into_owned(),
                method,
                compressed,
                size,
                offset,
            });
            at += 46 + name_len + extra_len + comment_len;
        }
        Ok(out)
    }

    /// Valeurs 64 bits du champ supplémentaire Zip64 (identifiant 0x0001).
    fn zip64_values(extra: &[u8]) -> impl Iterator<Item = u64> + '_ {
        let mut at = 0;
        let mut data: &[u8] = &[];
        while let (Some(id), Some(len)) = (u16_at(extra, at), u16_at(extra, at + 2)) {
            let len = usize::from(len);
            if id == 1 {
                data = extra.get(at + 4..at + 4 + len).unwrap_or(&[]);
                break;
            }
            at += 4 + len;
        }
        data.as_chunks::<8>()
            .0
            .iter()
            .copied()
            .map(u64::from_le_bytes)
    }

    /// Contenu d'un fichier, `max` octets au plus une fois décompressé.
    pub fn read(b: &[u8], entry: &Entry, max: u64) -> Result<Vec<u8>, String> {
        if entry.size > max {
            return Err(format!("plus de {} Mo", max / (1024 * 1024)));
        }
        let at = usize::try_from(entry.offset).map_err(|_| "archive tronquée")?;
        if u32_at(b, at) != Some(LOCAL) {
            return Err("en-tête local illisible".into());
        }
        let name_len = usize::from(u16_at(b, at + 26).ok_or("archive tronquée")?);
        let extra_len = usize::from(u16_at(b, at + 28).ok_or("archive tronquée")?);
        let start = at + 30 + name_len + extra_len;
        let len = usize::try_from(entry.compressed).map_err(|_| "archive tronquée")?;
        let data = b.get(start..start + len).ok_or("archive tronquée")?;
        let mut out = Vec::new();
        match entry.method {
            0 => out.extend_from_slice(data),
            8 => {
                flate2::read::DeflateDecoder::new(data)
                    .take(max + 1)
                    .read_to_end(&mut out)
                    .map_err(|e| e.to_string())?;
            }
            m => return Err(format!("compression {m} non prise en charge")),
        }
        if out.len() as u64 > max {
            return Err(format!("plus de {} Mo", max / (1024 * 1024)));
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r##"{
      "version": "2.1.0",
      "runs": [{
        "tool": { "driver": { "name": "CodeQL", "rules": [{
          "id": "cs/sql-injection",
          "shortDescription": { "text": "Requête SQL construite depuis l'entrée utilisateur" },
          "help": { "text": "Aide", "markdown": "# Aide" },
          "properties": { "security-severity": "8.8", "tags": ["security"] }
        }]}},
        "results": [{
          "ruleId": "cs/sql-injection",
          "level": "error",
          "message": { "text": "Cette requête dépend d'une [valeur](1)." },
          "locations": [{ "physicalLocation": {
            "artifactLocation": { "uri": "src/Data/Repo.cs" },
            "region": { "startLine": 42, "startColumn": 9 }
          }}],
          "partialFingerprints": { "primaryLocationLineHash": "abc:1" }
        }]
      }]
    }"##;

    #[test]
    fn rapport_d_un_sarif() {
        let report = parse(SAMPLE.as_bytes()).unwrap();
        assert_eq!(report.rules.len(), 1);
        assert_eq!(report.findings.len(), 1);
        let finding = &report.findings[0];
        assert_eq!(finding.rule_id, "cs/sql-injection");
        assert_eq!(finding.message, "Cette requête dépend d'une valeur.");
        let place = finding.location.as_ref().unwrap();
        assert_eq!(place.path.as_deref(), Some("src/Data/Repo.cs"));
        assert_eq!(place.start_line, Some(42));
        // `security-severity` 8,8 : élevée.
        assert_eq!(serde_json::to_value(finding.severity).unwrap(), "high");
    }

    /// Archive zip écrite à la main (fichiers « stockés » ou « deflate ») pour les tests.
    fn zip_of(files: &[(&str, &[u8], bool)]) -> Vec<u8> {
        use std::io::Write;
        let (mut out, mut central) = (Vec::new(), Vec::new());
        for (name, content, deflate) in files {
            let data = if *deflate {
                let mut e =
                    flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
                e.write_all(content).unwrap();
                e.finish().unwrap()
            } else {
                content.to_vec()
            };
            let offset = out.len() as u32;
            let method: u16 = if *deflate { 8 } else { 0 };
            let header = |sig: u32, central: bool| {
                let mut h = sig.to_le_bytes().to_vec();
                if central {
                    h.extend(20u16.to_le_bytes());
                }
                h.extend(20u16.to_le_bytes()); // version
                h.extend(0u16.to_le_bytes()); // drapeaux
                h.extend(method.to_le_bytes());
                h.extend([0u8; 4]); // heure, date
                h.extend(0u32.to_le_bytes()); // CRC (non vérifié)
                h.extend((data.len() as u32).to_le_bytes());
                h.extend((content.len() as u32).to_le_bytes());
                h.extend((name.len() as u16).to_le_bytes());
                h.extend(0u16.to_le_bytes()); // extra
                if central {
                    h.extend([0u8; 6]); // commentaire, disque, attributs internes
                    h.extend(0u32.to_le_bytes()); // attributs externes
                    h.extend(offset.to_le_bytes());
                }
                h.extend(name.as_bytes());
                h
            };
            out.extend(header(0x0403_4b50, false));
            out.extend(&data);
            central.extend(header(0x0201_4b50, true));
        }
        let start = out.len() as u32;
        out.extend(&central);
        out.extend(0x0605_4b50u32.to_le_bytes());
        out.extend([0u8; 4]);
        out.extend((files.len() as u16).to_le_bytes());
        out.extend((files.len() as u16).to_le_bytes());
        out.extend((central.len() as u32).to_le_bytes());
        out.extend(start.to_le_bytes());
        out.extend(0u16.to_le_bytes());
        out
    }

    #[test]
    fn sarif_d_une_archive_de_ci() {
        let archive = zip_of(&[
            ("csharp.sarif", SAMPLE.as_bytes(), true),
            ("js/javascript.sarif.json", SAMPLE.as_bytes(), false),
            ("journal.json", b"{}", false),
            ("dossier/", b"", false),
        ]);
        let report = report_of_zip(&archive, "codeql-results").unwrap();
        // Deux analyses réunies, la règle commune une seule fois.
        assert_eq!(report.tools.len(), 2);
        assert_eq!(report.findings.len(), 2);
        assert_eq!(report.rules.len(), 1);

        let without = zip_of(&[("journal.json", b"{}", true)]);
        let e = report_of_zip(&without, "logs").unwrap_err();
        assert_eq!(e.code, gitsune_core::ErrorCode::InvalidSarif);
        assert_eq!(e.subject.as_deref(), Some("logs"));
        let broken = zip_of(&[("a.sarif", b"pas du json", true)]);
        let e = report_of_zip(&broken, "ci").unwrap_err();
        assert_eq!(e.subject.as_deref(), Some("ci/a.sarif"));
        assert!(report_of_zip(b"pas une archive", "x").is_err());
        assert!(report_of_zip(&archive[..archive.len() / 2], "x").is_err());
    }

    #[test]
    fn fichiers_refuses() {
        assert_eq!(
            parse(b"pas du json").unwrap_err().code,
            gitsune_core::ErrorCode::InvalidSarif
        );
        assert_eq!(
            parse(b"{}").unwrap_err().code,
            gitsune_core::ErrorCode::InvalidSarif
        );
        let dir = tempfile::tempdir().unwrap();
        let other = dir.path().join("rapport.txt");
        std::fs::write(&other, SAMPLE).unwrap();
        assert!(read_report(&other).is_err());
        let file = dir.path().join("codeql.sarif");
        std::fs::write(&file, SAMPLE).unwrap();
        assert_eq!(read_report(&file).unwrap().findings.len(), 1);
        let missing = read_report(&dir.path().join("absent.sarif")).unwrap_err();
        assert_eq!(missing.code, gitsune_core::ErrorCode::PathNotFound);
    }
}
