//! Références cassées : branches, branches distantes et tags qui désignent un objet absent
//! de la copie (fetch interrompu, clone partiel, `alternates` introuvable, dépôt abîmé).
//! Gitsune ouvre le dépôt malgré elles (voir `history.rs`) ; ce module les repère et les
//! retire à la demande. Une branche distante retirée revient au prochain fetch.

use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::repo::open;

/// Sorte de référence cassée : seules les branches distantes se retirent sans perte (le
/// fetch les recrée) ; une branche locale ou un tag cassé n'a de toute façon plus de contenu.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum BrokenKind {
    Remote,
    Local,
    Tag,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BrokenRef {
    /// Nom complet (`refs/remotes/origin/feature`).
    pub name: String,
    pub kind: BrokenKind,
    /// Objet absent.
    pub target: String,
    /// Branche courante (HEAD) : ne peut pas être retirée.
    pub current: bool,
}

/// Références qui désignent un objet absent de la copie. Rapide : une recherche dans
/// l'index des objets par référence, sans rien lire du contenu.
pub fn broken_refs(path: &str) -> Result<Vec<BrokenRef>> {
    let repo = open(path)?;
    let odb = repo.odb()?;
    let head = repo
        .find_reference("HEAD")
        .ok()
        .and_then(|h| h.symbolic_target().ok().flatten().map(str::to_string));
    let mut out = Vec::new();
    for reference in repo.references()?.flatten() {
        let (Ok(name), Some(target)) = (reference.name(), reference.target()) else {
            continue;
        };
        if odb.exists(target) {
            continue;
        }
        let kind = if name.starts_with("refs/remotes/") {
            BrokenKind::Remote
        } else if name.starts_with("refs/heads/") {
            BrokenKind::Local
        } else if name.starts_with("refs/tags/") {
            BrokenKind::Tag
        } else {
            BrokenKind::Other
        };
        out.push(BrokenRef {
            current: head.as_deref() == Some(name),
            name: name.to_string(),
            kind,
            target: target.to_string(),
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

/// Retire les références données si elles sont toujours cassées (jamais la branche
/// courante, ni une référence redevenue valide entre-temps) ; renvoie celles retirées.
pub fn remove_broken_refs(path: &str, names: &[String]) -> Result<Vec<String>> {
    let broken = broken_refs(path)?;
    let repo = open(path)?;
    let mut removed = Vec::new();
    for name in names {
        let Some(found) = broken.iter().find(|b| &b.name == name && !b.current) else {
            continue;
        };
        if let Ok(mut reference) = repo.find_reference(&found.name) {
            reference.delete()?;
            log::info!(
                "référence cassée retirée : {} ({})",
                found.name,
                found.target
            );
            removed.push(found.name.clone());
        }
    }
    Ok(removed)
}
