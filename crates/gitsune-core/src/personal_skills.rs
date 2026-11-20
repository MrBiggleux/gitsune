//! Skills personnelles : celles des dossiers de l'utilisateur (`~/.claude/skills`,
//! `~/.copilot/skills`, `~/.agents/skills`), valables dans tous les dépôts. Gitsune les liste, les lit, les
//! écrit et les supprime ; celles qu'une source partagée y a déployées restent en lecture
//! seule (elles se modifient dans la source).

use std::fs;
use std::path::PathBuf;

use serde::Serialize;

use crate::ai::parse_frontmatter;
use crate::error::Result;
use crate::sources::{count_files, list, safe_skill_dir, SkillTarget, SourcesStore, SKILL_TARGETS};

/// Skill personnelle : dossier `<nom>` contenant `SKILL.md`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PersonalSkill {
    pub name: String,
    pub target: SkillTarget,
    /// Chemin de `SKILL.md`.
    pub path: String,
    /// `description` de l'en-tête (quand l'assistant doit s'en servir).
    pub description: Option<String>,
    /// Source partagée qui l'a déployée (lecture seule ici).
    pub source: Option<String>,
    /// Autres fichiers du dossier (scripts, modèles…).
    pub extra_files: usize,
}

const SKILL_FILE: &str = "SKILL.md";

/// Source qui a déployé la skill `name` pour `target`, s'il y en a une.
fn source_of(store: &SourcesStore, target: SkillTarget, name: &str) -> Option<String> {
    let manifest = store.manifest();
    let deployment = manifest
        .deployments
        .iter()
        .find(|d| d.target == target && d.skill == name)?;
    let config = store.config();
    Some(
        config
            .sources
            .iter()
            .find(|s| s.id == deployment.source_id)
            .map(|s| s.name.clone())
            .unwrap_or_else(|| deployment.source_id.clone()),
    )
}

fn skill_file(store: &SourcesStore, target: SkillTarget, name: &str) -> Result<PathBuf> {
    if !safe_skill_dir(name) {
        bail!(InvalidSkillName, name);
    }
    Ok(store.target_dir(target).join(name).join(SKILL_FILE))
}

/// Skills personnelles de tous les dossiers de l'utilisateur, par nom.
pub fn list_skills(store: &SourcesStore) -> Vec<PersonalSkill> {
    let mut out = Vec::new();
    for target in SKILL_TARGETS {
        for (name, dir) in list(store.target_dir(target)) {
            let file = dir.join(SKILL_FILE);
            if !safe_skill_dir(&name) || !file.is_file() {
                continue;
            }
            let text = fs::read_to_string(&file).unwrap_or_default();
            out.push(PersonalSkill {
                description: parse_frontmatter(&text).description,
                source: source_of(store, target, &name),
                extra_files: count_files(&dir, 100).saturating_sub(1),
                path: file.to_string_lossy().into_owned(),
                name,
                target,
            });
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name).then(a.target.cmp(&b.target)));
    out
}

pub fn read_skill(store: &SourcesStore, target: SkillTarget, name: &str) -> Result<String> {
    let file = skill_file(store, target, name)?;
    fs::read_to_string(&file).map_err(|e| err!(Io, file.to_string_lossy()).detail(e))
}

/// Écrit `SKILL.md` (crée le dossier d'une nouvelle skill) ; refusé pour une skill déployée
/// par une source.
pub fn write_skill(
    store: &SourcesStore,
    target: SkillTarget,
    name: &str,
    content: &str,
) -> Result<()> {
    let file = skill_file(store, target, name)?;
    if let Some(source) = source_of(store, target, name) {
        bail!(SourceSkill, source);
    }
    let dir = file.parent().map(PathBuf::from).unwrap_or_default();
    fs::create_dir_all(&dir).map_err(|e| err!(Io, dir.to_string_lossy()).detail(e))?;
    fs::write(&file, content).map_err(|e| err!(Io, file.to_string_lossy()).detail(e))
}

/// Supprime le dossier de la skill (et ses autres fichiers) ; refusé pour une skill
/// déployée par une source.
pub fn delete_skill(store: &SourcesStore, target: SkillTarget, name: &str) -> Result<()> {
    let file = skill_file(store, target, name)?;
    if let Some(source) = source_of(store, target, name) {
        bail!(SourceSkill, source);
    }
    let dir = file.parent().map(PathBuf::from).unwrap_or_default();
    if !file.is_file() {
        bail!(NotFound, name);
    }
    fs::remove_dir_all(&dir).map_err(|e| err!(Io, dir.to_string_lossy()).detail(e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use crate::sources::SourcesDirs;

    #[test]
    fn skills_personnelles() {
        let root = tempfile::tempdir().unwrap();
        let store = SourcesStore::load(SourcesDirs {
            config: root.path().join("config"),
            cache: root.path().join("cache"),
            claude_skills: root.path().join("claude/skills"),
            copilot_skills: root.path().join("copilot/skills"),
            agents_skills: root.path().join("agents/skills"),
            prefer_copy: true,
        });
        assert!(list_skills(&store).is_empty());

        let text = "---\nname: revue\ndescription: Relire une PR\n---\n\nÉtapes…\n";
        write_skill(&store, SkillTarget::Claude, "revue", text).unwrap();
        fs::write(root.path().join("claude/skills/revue/guide.md"), "x").unwrap();
        write_skill(&store, SkillTarget::Copilot, "tests", "corps").unwrap();
        // Dossier sans SKILL.md : ignoré.
        fs::create_dir_all(root.path().join("claude/skills/vide")).unwrap();

        let skills = list_skills(&store);
        assert_eq!(skills.len(), 2);
        assert_eq!(skills[0].name, "revue");
        assert_eq!(skills[0].description.as_deref(), Some("Relire une PR"));
        assert_eq!(skills[0].extra_files, 1);
        assert_eq!(skills[1].target, SkillTarget::Copilot);
        assert_eq!(
            read_skill(&store, SkillTarget::Claude, "revue").unwrap(),
            text
        );

        // Nom dangereux refusé (dossier hors du dossier des skills, caractères spéciaux).
        let bad = write_skill(&store, SkillTarget::Claude, "../x", "").unwrap_err();
        assert_eq!(bad.code, ErrorCode::InvalidSkillName);

        delete_skill(&store, SkillTarget::Claude, "revue").unwrap();
        assert!(!root.path().join("claude/skills/revue").exists());
        assert_eq!(list_skills(&store).len(), 1);
    }
}
