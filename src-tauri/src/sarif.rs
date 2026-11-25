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
    SarifLog::from_slice(bytes)
        .map(|log| log.report())
        .map_err(|e| err!(InvalidSarif).detail(e.detail.unwrap_or_default()))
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
