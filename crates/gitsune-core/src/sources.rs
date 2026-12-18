//! Sources partagées : un dépôt Git ou un dossier qui fournit des hooks et des skills à
//! toute une équipe (`hooks/<nom>`, `skills/<nom>/SKILL.md`, `instructions/…`, et un
//! `gitsune-pack.json` facultatif).
//!
//! Chaque source a une copie locale (cache) dans le dossier de données de l'application :
//! - Git : un clone, extrait sur la version choisie (dernier tag `vX.Y.Z` en canal
//!   « stable », sinon la tête d'une branche en canal « continu ») ;
//! - dossier : une copie, remplacée en bloc à chaque mise à jour (un partage réseau hors
//!   ligne garde la dernière version utilisable), la précédente gardée à côté.
//!
//! Les hooks globaux pointent directement vers `<cache>/hooks` : mettre la source à jour met
//! les hooks à jour. Les skills sont déployées dans les dossiers de l'utilisateur
//! (`~/.claude/skills`, `~/.copilot/skills`, `~/.agents/skills`) par lien symbolique (macOS,
//! Linux), jonction (Windows, sans droits d'administrateur) ou, à défaut, copie ; chaque
//! déploiement est noté dans un manifeste pour ne jamais toucher un dossier que Gitsune n'a
//! pas créé.
//!
//! Ce module ne dépend pas de Tauri : l'application lui donne ses dossiers.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use git2::{build::CheckoutBuilder, FetchPrune, Oid, Repository, Sort};
use serde::{Deserialize, Serialize};

use crate::ai::parse_frontmatter;
use crate::error::{Error, ErrorCode, Result};
use crate::remote::{fetch_options, CredentialProvider, Throttle};
use crate::types::CloneOptions;

/* ── Types ────────────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SourceKind {
    Git,
    Folder,
}

/// Version suivie d'une source Git : dernier tag semver, ou tête d'une branche.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SourceChannel {
    #[default]
    Stable,
    Continuous,
}

/// Mise à jour appliquée d'office, ou seulement proposée (par défaut quand la source
/// fournit des hooks : c'est du code exécuté).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum UpdatePolicy {
    Auto,
    #[default]
    Prompt,
}

/// Mise à jour automatique : ce qu'une nouvelle version peut ajouter sans être retenue
/// (appliquée d'office, puis signalée avec le détail). Les nouveaux hooks, lancés par Git à
/// chaque commit de tous les dépôts, sont toujours retenus.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct AutoAccept {
    /// Nouvelles skills.
    pub skills: bool,
    /// Outils autorisés (`allowed-tools`) d'une skill modifiés.
    pub tools: bool,
    /// Nouveaux fichiers exécutables fournis avec les skills.
    pub executables: bool,
}

impl Default for AutoAccept {
    /// Une nouvelle skill n'est que du texte lu par l'assistant : acceptée ; des outils ou
    /// des scripts en plus restent à valider.
    fn default() -> Self {
        Self {
            skills: true,
            tools: false,
            executables: false,
        }
    }
}

impl AutoAccept {
    fn allows(&self, kind: EscalationKind) -> bool {
        match kind {
            EscalationKind::Skill => self.skills,
            EscalationKind::Tools => self.tools,
            EscalationKind::Executable => self.executables,
            EscalationKind::Hook | EscalationKind::Unreadable => false,
        }
    }
}

/// Ressources utilisées d'une source : un dépôt commun (hooks et skills), ou un dépôt par
/// type de ressource. Le reste de son contenu est ignoré (ni proposé, ni déployé).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SourceScope {
    #[default]
    All,
    Hooks,
    Skills,
}

impl SourceScope {
    /// Hooks utilisés (hooks globaux, hooks déployés dans les dépôts).
    pub fn hooks(self) -> bool {
        self != SourceScope::Skills
    }

    /// Skills et fragments d'instructions utilisés.
    pub fn skills(self) -> bool {
        self != SourceScope::Hooks
    }
}

/// Dossier de skills de l'utilisateur qui reçoit les skills d'une source : celui d'un
/// assistant (`~/.claude/skills`, `~/.copilot/skills`) ou le dossier commun à plusieurs
/// assistants (`~/.agents/skills`, lu notamment par GitHub Copilot).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum SkillTarget {
    Claude,
    Copilot,
    Agents,
}

pub const SKILL_TARGETS: [SkillTarget; 3] = [
    SkillTarget::Claude,
    SkillTarget::Copilot,
    SkillTarget::Agents,
];

/// Commit apporté par une mise à jour (journal des changements).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChangeEntry {
    pub id: String,
    pub summary: String,
    pub author: String,
    pub time: i64,
}

/// Source telle qu'enregistrée (configuration de l'application, sans secret).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub id: String,
    pub name: String,
    pub kind: SourceKind,
    /// URL du dépôt Git, ou chemin du dossier (chemins Windows et UNC acceptés).
    pub location: String,
    #[serde(default)]
    pub channel: SourceChannel,
    /// Canal continu : branche suivie (`None` : branche par défaut du dépôt).
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub policy: UpdatePolicy,
    /// Politique automatique : ajouts appliqués sans validation.
    #[serde(default)]
    pub auto_accept: AutoAccept,
    /// Compte à utiliser (sinon : d'après l'hôte de l'URL).
    #[serde(default)]
    pub account_id: Option<String>,
    /// Version installée : commit (Git) ou empreinte du contenu (dossier).
    #[serde(default)]
    pub current: Option<String>,
    #[serde(default)]
    pub current_label: Option<String>,
    #[serde(default)]
    pub previous: Option<String>,
    #[serde(default)]
    pub previous_label: Option<String>,
    /// Version disponible, pas encore appliquée.
    #[serde(default)]
    pub available: Option<String>,
    #[serde(default)]
    pub available_label: Option<String>,
    /// Commits entre la version installée et la version disponible (bornés).
    #[serde(default)]
    pub changelog: Vec<ChangeEntry>,
    #[serde(default)]
    pub last_check: Option<i64>,
    #[serde(default)]
    pub last_error: Option<Error>,
    /// Assistants qui reçoivent les skills de la source (dossiers de l'utilisateur).
    #[serde(default)]
    pub targets: Vec<SkillTarget>,
    /// Skills à ne pas déployer (nom du dossier).
    #[serde(default)]
    pub excluded: Vec<String>,
    /// Ressources utilisées (toutes par défaut, comme avant ce réglage).
    #[serde(default)]
    pub scope: SourceScope,
    /// Skills cherchées aussi dans les sous-dossiers du dossier des skills (`<thème>/<nom>/
    /// SKILL.md`), et pas seulement à son premier niveau.
    #[serde(default)]
    pub recursive: bool,
    /// Version disponible non appliquée d'office parce qu'elle élargit ce que la source peut
    /// faire (nouveaux hooks, skills, outils autorisés, exécutables) : détail à valider.
    #[serde(default)]
    pub review: Vec<String>,
}

/// Nouvelle source.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct NewSource {
    pub kind: Option<SourceKind>,
    pub location: String,
    pub name: Option<String>,
    pub channel: SourceChannel,
    pub branch: Option<String>,
    /// `None` : « proposer » (l'automatique se choisit explicitement).
    pub policy: Option<UpdatePolicy>,
    pub account_id: Option<String>,
    pub scope: SourceScope,
    pub recursive: bool,
}

/// Réglages modifiables d'une source (seuls les champs présents changent).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct SourceOptions {
    pub name: Option<String>,
    pub channel: Option<SourceChannel>,
    /// `Some("")` : revenir à la branche par défaut.
    pub branch: Option<String>,
    pub policy: Option<UpdatePolicy>,
    pub auto_accept: Option<AutoAccept>,
    pub account_id: Option<String>,
    pub targets: Option<Vec<SkillTarget>>,
    pub excluded: Option<Vec<String>>,
    pub scope: Option<SourceScope>,
    pub recursive: Option<bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourcesConfig {
    #[serde(default)]
    pub sources: Vec<Source>,
    /// Intervalle de vérification (heures ; 0 : au démarrage et à la demande seulement).
    #[serde(default = "default_hours")]
    pub check_hours: u32,
    /// Règles de déploiement par espace de travail (vue « Déploiements »).
    #[serde(default)]
    pub rules: Vec<crate::deploy_rules::DeployRule>,
}

fn default_hours() -> u32 {
    6
}

/// `gitsune-pack.json` : présentation de la source.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct PackInfo {
    pub name: Option<String>,
    pub description: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceSkill {
    /// Nom du dossier de la skill, qui donne aussi le dossier déployé (unique par source).
    pub dir: String,
    /// Chemin du dossier depuis le dossier des skills (`<dir>`, ou `<thème>/<dir>` pour une
    /// skill d'un sous-dossier), avec des `/`.
    #[serde(default)]
    pub path: String,
    /// `name` de l'en-tête de `SKILL.md`, sinon le dossier.
    pub name: String,
    pub description: Option<String>,
    pub files: usize,
}

/// Contenu trouvé dans la copie locale d'une source.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceContent {
    pub pack: Option<PackInfo>,
    pub hooks: Vec<String>,
    pub skills: Vec<SourceSkill>,
    /// Fichiers des dossiers d'instructions ([`instruction_roots`]).
    pub instructions: usize,
    /// Fragments d'instructions (`instructions/<nom>.md`, `.github/instructions/
    /// <nom>.instructions.md`), à déployer en blocs gérés.
    #[serde(default)]
    pub instruction_items: Vec<SourceInstruction>,
}

/// Fragment d'instructions d'une source (`instructions/<nom>.md`, ou
/// `.github/instructions/<nom>.instructions.md`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceInstruction {
    /// Nom du fichier sans `.md` ni `.instructions.md` (mêmes caractères permis qu'une
    /// skill), unique par source.
    pub name: String,
    /// Chemin du fichier depuis la racine de la copie, avec des `/`.
    #[serde(default)]
    pub path: String,
    /// `name` (ou `title`) de l'en-tête, sinon le nom du fichier.
    pub title: String,
    pub description: Option<String>,
    /// `applyTo` de l'en-tête (fichier d'instructions Copilot) ; `**` par défaut.
    pub apply_to: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DeployMode {
    Link,
    Junction,
    Copy,
}

/// Déploiement d'une skill dans le dossier d'un assistant (manifeste).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Deployment {
    pub source_id: String,
    pub skill: String,
    pub target: SkillTarget,
    pub path: String,
    pub mode: DeployMode,
    /// Copie : empreinte du dossier déployé et de la skill copiée.
    #[serde(default)]
    pub hash: Option<String>,
    #[serde(default)]
    pub source_hash: Option<String>,
    /// Copie modifiée sur place : l'utilisateur a choisi de la garder (plus de mise à jour).
    #[serde(default)]
    pub kept: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    #[serde(default)]
    pub deployments: Vec<Deployment>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum DeploymentStatus {
    Ok,
    /// Copie modifiée sur place depuis le déploiement : pas mise à jour.
    Modified,
    /// Copie modifiée que l'utilisateur garde (« Garder le mien »).
    Kept,
    /// Un dossier du même nom existe, que Gitsune n'a pas créé : rien n'est fait.
    Foreign,
    /// La skill n'est plus dans la source, mais la copie a été modifiée : laissée en place.
    Orphan,
    /// Échec du lien et de la copie (droits…).
    Failed,
}

/// État d'un déploiement voulu (skill × assistant) pour l'interface.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeploymentView {
    pub skill: String,
    pub target: SkillTarget,
    pub path: String,
    pub mode: Option<DeployMode>,
    pub status: DeploymentStatus,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SourceStatus {
    UpToDate,
    UpdateAvailable,
    Error,
    Conflict,
    /// Pas encore installée (clone ou copie à faire).
    NotInstalled,
}

/// Source et ce qu'en voit l'interface.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceView {
    #[serde(flatten)]
    pub source: Source,
    pub status: SourceStatus,
    pub content: SourceContent,
    pub deployments: Vec<DeploymentView>,
    /// Dossier des hooks dans la copie locale (pour les hooks globaux).
    pub hooks_dir: Option<String>,
    pub can_rollback: bool,
}

/// Skill présente partout (dossier de l'utilisateur), pour la page « Assistants IA ».
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSkill {
    pub name: String,
    pub source: String,
    pub targets: Vec<SkillTarget>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourcesInfo {
    pub sources: Vec<SourceView>,
    pub check_hours: u32,
    /// Dossiers de l'utilisateur qui reçoivent les skills.
    pub claude_dir: String,
    pub copilot_dir: String,
    pub agents_dir: String,
}

/// Résultat d'une vérification, pour les notifications.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceCheck {
    pub id: String,
    pub name: String,
    /// Mise à jour trouvée (non appliquée) : version proposée.
    pub available: Option<String>,
    /// Mise à jour appliquée d'office : nouvelle version.
    pub applied: Option<String>,
    pub changes: usize,
    pub error: Option<Error>,
    /// Mise à jour automatique retenue : ce qu'elle ajoute, à valider.
    #[serde(default)]
    pub review: Vec<String>,
    /// Mise à jour appliquée d'office : ce qu'elle a ajouté (réglages de la source).
    #[serde(default)]
    pub added: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourcesCheck {
    pub info: SourcesInfo,
    pub results: Vec<SourceCheck>,
}

/* ── Magasin ──────────────────────────────────────────────────────────────── */

/// Dossiers utilisés par les sources.
#[derive(Debug, Clone)]
pub struct SourcesDirs {
    /// Configuration (`sources.json`) et manifeste des déploiements.
    pub config: PathBuf,
    /// Copies locales (`<cache>/<id>`).
    pub cache: PathBuf,
    /// Dossiers de skills de l'utilisateur.
    pub claude_skills: PathBuf,
    pub copilot_skills: PathBuf,
    /// Dossier commun à plusieurs assistants (`~/.agents/skills`).
    pub agents_skills: PathBuf,
    /// Copier les skills au lieu de les lier (tests, systèmes sans liens).
    pub prefer_copy: bool,
}

/// Configuration, manifeste et opérations sur les sources. Une seule opération à la fois
/// (réseau compris) : les vérifications périodiques et les actions de l'utilisateur ne se
/// marchent pas dessus.
pub struct SourcesStore {
    dirs: SourcesDirs,
    config: Mutex<SourcesConfig>,
    manifest: Mutex<Manifest>,
    op: Mutex<()>,
}

const MAX_CHANGES: usize = 50;
/// Dossier source : limites de la copie (fichiers, octets).
const MAX_FILES: usize = 20_000;
const MAX_BYTES: u64 = 200 * 1024 * 1024;

impl SourcesStore {
    pub fn load(dirs: SourcesDirs) -> Self {
        let read = |name: &str| fs::read_to_string(dirs.config.join(name)).ok();
        let config = read("sources.json")
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or(SourcesConfig {
                sources: Vec::new(),
                check_hours: default_hours(),
                rules: Vec::new(),
            });
        let manifest = read("sources-manifest.json")
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        Self {
            dirs,
            config: Mutex::new(config),
            manifest: Mutex::new(manifest),
            op: Mutex::new(()),
        }
    }

    pub(crate) fn lock_op(&self) -> Result<std::sync::MutexGuard<'_, ()>> {
        self.op.lock().map_err(|e| err!(Task).detail(e))
    }

    pub(crate) fn config(&self) -> SourcesConfig {
        self.config.lock().map(|c| c.clone()).unwrap_or_default()
    }

    pub(crate) fn manifest(&self) -> Manifest {
        self.manifest.lock().map(|m| m.clone()).unwrap_or_default()
    }

    pub(crate) fn save_config(
        &self,
        change: impl FnOnce(&mut SourcesConfig),
    ) -> Result<SourcesConfig> {
        let mut config = self.config.lock().map_err(|e| err!(Task).detail(e))?;
        change(&mut config);
        write_json(&self.dirs.config.join("sources.json"), &*config)?;
        Ok(config.clone())
    }

    fn save_manifest(&self, manifest: Manifest) -> Result<()> {
        write_json(&self.dirs.config.join("sources-manifest.json"), &manifest)?;
        *self.manifest.lock().map_err(|e| err!(Task).detail(e))? = manifest;
        Ok(())
    }

    fn update_source(&self, id: &str, change: impl FnOnce(&mut Source)) -> Result<Source> {
        let mut found = None;
        self.save_config(|c| {
            if let Some(s) = c.sources.iter_mut().find(|s| s.id == id) {
                change(s);
                found = Some(s.clone());
            }
        })?;
        found.ok_or_else(|| err!(NotFound, id))
    }

    pub fn source(&self, id: &str) -> Result<Source> {
        self.config()
            .sources
            .into_iter()
            .find(|s| s.id == id)
            .ok_or_else(|| err!(NotFound, id))
    }

    /// Copier plutôt que lier (tests, systèmes sans liens).
    pub(crate) fn prefer_copy(&self) -> bool {
        self.dirs.prefer_copy
    }

    /// Copie locale d'une source.
    pub fn cache_dir(&self, id: &str) -> PathBuf {
        self.dirs.cache.join(id)
    }

    /// Dossier des hooks d'une source (s'il existe et qu'elle sert aux hooks), pour les
    /// hooks globaux.
    pub fn hooks_dir(&self, id: &str) -> Result<PathBuf> {
        let source = self.source(id)?;
        let cache = self.cache_dir(id);
        match hooks_root(&cache).filter(|_| source.scope.hooks()) {
            Some(dir) => Ok(dir),
            None => bail!(NoHooks, cache.join("hooks").to_string_lossy()),
        }
    }

    pub(crate) fn target_dir(&self, target: SkillTarget) -> &Path {
        match target {
            SkillTarget::Claude => &self.dirs.claude_skills,
            SkillTarget::Copilot => &self.dirs.copilot_skills,
            SkillTarget::Agents => &self.dirs.agents_skills,
        }
    }

    /* ── Lecture ──────────────────────────────────────────────────────────── */

    pub fn info(&self) -> SourcesInfo {
        let config = self.config();
        let manifest = self.manifest();
        let sources = config
            .sources
            .iter()
            .map(|s| self.view(s, &manifest))
            .collect();
        SourcesInfo {
            sources,
            check_hours: config.check_hours,
            claude_dir: self.dirs.claude_skills.to_string_lossy().into_owned(),
            copilot_dir: self.dirs.copilot_skills.to_string_lossy().into_owned(),
            agents_dir: self.dirs.agents_skills.to_string_lossy().into_owned(),
        }
    }

    fn view(&self, source: &Source, manifest: &Manifest) -> SourceView {
        let dir = self.cache_dir(&source.id);
        let installed = dir.is_dir() && source.current.is_some();
        let content = if installed {
            scan(&dir, source.scope, source.recursive)
        } else {
            SourceContent::default()
        };
        let deployments = self.deployment_views(source, &content, manifest);
        let conflict = deployments.iter().any(|d| {
            matches!(
                d.status,
                DeploymentStatus::Modified | DeploymentStatus::Foreign
            )
        });
        let status = if !installed {
            if source.last_error.is_some() {
                SourceStatus::Error
            } else {
                SourceStatus::NotInstalled
            }
        } else if source.last_error.is_some() {
            SourceStatus::Error
        } else if conflict {
            SourceStatus::Conflict
        } else if source.available.is_some() {
            SourceStatus::UpdateAvailable
        } else {
            SourceStatus::UpToDate
        };
        let hooks_dir = hooks_root(&dir).filter(|_| source.scope.hooks());
        SourceView {
            status,
            hooks_dir: hooks_dir.map(|d| d.to_string_lossy().into_owned()),
            can_rollback: source.previous.is_some(),
            content,
            deployments,
            source: source.clone(),
        }
    }

    /// Déploiements voulus et leur état, sans rien modifier sur le disque.
    fn deployment_views(
        &self,
        source: &Source,
        content: &SourceContent,
        manifest: &Manifest,
    ) -> Vec<DeploymentView> {
        let mut out = Vec::new();
        for target in &source.targets {
            for skill in &content.skills {
                if source.excluded.contains(&skill.dir) {
                    continue;
                }
                let path = self.target_dir(*target).join(&skill.dir);
                let record = manifest.deployments.iter().find(|d| {
                    d.source_id == source.id && d.skill == skill.dir && d.target == *target
                });
                let (mode, status) = match record {
                    None if path.exists() || path.symlink_metadata().is_ok() => {
                        (None, DeploymentStatus::Foreign)
                    }
                    None => (None, DeploymentStatus::Failed),
                    Some(d) if d.mode == DeployMode::Copy && d.kept => {
                        (Some(d.mode), DeploymentStatus::Kept)
                    }
                    Some(d) if d.mode == DeployMode::Copy && copy_modified(d) => {
                        (Some(d.mode), DeploymentStatus::Modified)
                    }
                    Some(d) => (Some(d.mode), DeploymentStatus::Ok),
                };
                out.push(DeploymentView {
                    skill: skill.dir.clone(),
                    target: *target,
                    path: path.to_string_lossy().into_owned(),
                    mode,
                    status,
                    detail: None,
                });
            }
        }
        // Copies modifiées d'une skill retirée de la source : laissées en place.
        for d in manifest
            .deployments
            .iter()
            .filter(|d| d.source_id == source.id)
        {
            if !out
                .iter()
                .any(|v| v.skill == d.skill && v.target == d.target)
            {
                out.push(DeploymentView {
                    skill: d.skill.clone(),
                    target: d.target,
                    path: d.path.clone(),
                    mode: Some(d.mode),
                    status: DeploymentStatus::Orphan,
                    detail: None,
                });
            }
        }
        out
    }

    /// Skills déployées dans les dossiers de l'utilisateur (valables dans tous les dépôts).
    pub fn global_skills(&self) -> Vec<GlobalSkill> {
        let config = self.config();
        let mut by_skill: BTreeMap<(String, String), BTreeSet<SkillTarget>> = BTreeMap::new();
        for d in self.manifest().deployments {
            let source = config
                .sources
                .iter()
                .find(|s| s.id == d.source_id)
                .map(|s| s.name.clone())
                .unwrap_or_else(|| d.source_id.clone());
            by_skill
                .entry((d.skill, source))
                .or_default()
                .insert(d.target);
        }
        by_skill
            .into_iter()
            .map(|((name, source), targets)| GlobalSkill {
                name,
                source,
                targets: targets.into_iter().collect(),
            })
            .collect()
    }

    /* ── Ajout, réglages, retrait ─────────────────────────────────────────── */

    /// Ajoute une source et l'installe (clone ou copie) ; ses skills ne sont déployées
    /// qu'une fois des assistants choisis.
    pub fn add(&self, input: &NewSource, creds: &dyn CredentialProvider) -> Result<SourcesInfo> {
        let _op = self.lock_op()?;
        let location = input.location.trim().to_string();
        if location.is_empty() {
            bail!(NotFound, "");
        }
        let kind = input.kind.unwrap_or_else(|| guess_kind(&location));
        if self
            .config()
            .sources
            .iter()
            .any(|s| same_location(&s.location, &location))
        {
            bail!(AlreadyExists, location);
        }
        let id = new_id(&location);
        let name = input
            .name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| name_of(&location));
        let mut source = Source {
            id: id.clone(),
            name,
            kind,
            location,
            channel: input.channel,
            branch: input.branch.clone().filter(|b| !b.trim().is_empty()),
            policy: input.policy.unwrap_or_default(),
            auto_accept: AutoAccept::default(),
            account_id: input.account_id.clone(),
            current: None,
            current_label: None,
            previous: None,
            previous_label: None,
            available: None,
            available_label: None,
            changelog: Vec::new(),
            last_check: None,
            last_error: None,
            targets: Vec::new(),
            excluded: Vec::new(),
            scope: input.scope,
            recursive: input.recursive,
            review: Vec::new(),
        };
        fs::create_dir_all(&self.dirs.cache)?;
        let installed = match kind {
            SourceKind::Git => match self.install_git(&source, creds) {
                // Aucun tag de version (dépôt qui ne publie pas de versions) : la source suit
                // sa branche par défaut plutôt que d'échouer, sur le clone déjà fait.
                Err(e)
                    if e.code == ErrorCode::NoRelease
                        && source.channel == SourceChannel::Stable =>
                {
                    source.channel = SourceChannel::Continuous;
                    source.branch = None;
                    self.retarget_git(&source)
                }
                other => other,
            },
            SourceKind::Folder => self.install_folder(&source),
        };
        let (current, label) = match installed {
            Ok(v) => v,
            Err(e) => {
                let _ = remove_dir_all_safe(&self.cache_dir(&id));
                return Err(e);
            }
        };
        source.current = Some(current);
        source.current_label = Some(label);
        source.last_check = Some(now());
        // Sans politique choisie : proposer. Hooks et skills se comportent comme du code ;
        // l'application d'office se choisit explicitement (et reste contrôlée, voir `check`).
        if input.policy.is_none() {
            source.policy = UpdatePolicy::Prompt;
        }
        log::info!(
            "source « {} » ajoutée ({}), version {}",
            source.name,
            sanitize(&source.location),
            source.current_label.as_deref().unwrap_or("?")
        );
        self.save_config(|c| c.sources.push(source))?;
        Ok(self.info())
    }

    pub fn set_options(&self, id: &str, options: &SourceOptions) -> Result<SourcesInfo> {
        let _op = self.lock_op()?;
        let before = self.source(id)?;
        let source = self.update_source(id, |s| {
            if let Some(name) = options.name.as_ref().filter(|n| !n.trim().is_empty()) {
                s.name = name.trim().to_string();
            }
            if let Some(channel) = options.channel {
                s.channel = channel;
            }
            if let Some(branch) = &options.branch {
                s.branch = Some(branch.trim().to_string()).filter(|b| !b.is_empty());
            }
            if let Some(policy) = options.policy {
                s.policy = policy;
            }
            if let Some(accept) = options.auto_accept {
                s.auto_accept = accept;
            }
            if options.account_id.is_some() {
                s.account_id = options.account_id.clone().filter(|a| !a.is_empty());
            }
            if let Some(targets) = &options.targets {
                let mut t = targets.clone();
                t.sort();
                t.dedup();
                s.targets = t;
            }
            if let Some(excluded) = &options.excluded {
                s.excluded = excluded.clone();
            }
            if let Some(scope) = options.scope {
                s.scope = scope;
            }
            if let Some(recursive) = options.recursive {
                s.recursive = recursive;
            }
        })?;
        // Canal ou branche changés : la version disponible est à recalculer.
        if before.channel != source.channel || before.branch != source.branch {
            self.update_source(id, |s| {
                s.available = None;
                s.available_label = None;
                s.changelog.clear();
            })?;
        }
        self.sync_deployments(id)?;
        Ok(self.info())
    }

    /// Retire une source : ses déploiements créés par Gitsune, puis sa copie locale.
    pub fn remove(&self, id: &str) -> Result<SourcesInfo> {
        let _op = self.lock_op()?;
        let source = self.source(id)?;
        self.update_source(id, |s| s.targets.clear())?;
        self.sync_deployments(id)?;
        self.save_config(|c| c.sources.retain(|s| s.id != id))?;
        self.forget_rules(id)?;
        remove_dir_all_safe(&self.cache_dir(id))?;
        let prev = self.dirs.cache.join(format!("{id}.prev"));
        remove_dir_all_safe(&prev)?;
        log::info!("source « {} » retirée", source.name);
        Ok(self.info())
    }

    pub fn set_check_hours(&self, hours: u32) -> Result<SourcesInfo> {
        self.save_config(|c| c.check_hours = hours.min(24 * 7))?;
        Ok(self.info())
    }

    /* ── Vérification et mise à jour ──────────────────────────────────────── */

    /// Vérifie une source (ou toutes) : version disponible et journal des changements ;
    /// applique d'office si la politique est « automatique ».
    pub fn check(
        &self,
        id: Option<&str>,
        creds_for: &dyn Fn(&Source) -> Box<dyn CredentialProvider>,
    ) -> Result<SourcesCheck> {
        let _op = self.lock_op()?;
        let ids: Vec<String> = match id {
            Some(id) => vec![self.source(id)?.id],
            None => self.config().sources.into_iter().map(|s| s.id).collect(),
        };
        let mut results = Vec::new();
        for id in ids {
            let source = self.source(&id)?;
            let creds = creds_for(&source);
            let found = match source.kind {
                SourceKind::Git => self.check_git(&source, creds.as_ref()),
                SourceKind::Folder => self.check_folder(&source),
            };
            let mut result = SourceCheck {
                id: id.clone(),
                name: source.name.clone(),
                available: None,
                applied: None,
                changes: 0,
                error: None,
                review: Vec::new(),
                added: Vec::new(),
            };
            match found {
                Ok(None) => {
                    self.update_source(&id, |s| {
                        s.available = None;
                        s.available_label = None;
                        s.review.clear();
                        s.changelog.clear();
                        s.last_check = Some(now());
                        s.last_error = None;
                    })?;
                }
                Ok(Some((target, label, changelog))) => {
                    result.changes = changelog.len();
                    log::info!(
                        "source « {} » : version {label} disponible ({} changement(s))",
                        source.name,
                        changelog.len()
                    );
                    // Application d'office seulement si ce que la version ajoute est accepté
                    // par les réglages de la source ; sinon proposée, avec tout le détail.
                    let auto = source.policy == UpdatePolicy::Auto;
                    let found = if auto {
                        self.escalations(&source, &target).unwrap_or_else(|e| {
                            vec![Escalation {
                                kind: EscalationKind::Unreadable,
                                text: format!("contenu de la nouvelle version illisible : {e}"),
                            }]
                        })
                    } else {
                        Vec::new()
                    };
                    let held = found.iter().any(|e| !source.auto_accept.allows(e.kind));
                    let lines: Vec<String> = found.into_iter().map(|e| e.text).collect();
                    let (review, added) = if held {
                        (lines, Vec::new())
                    } else {
                        (Vec::new(), lines)
                    };
                    if !review.is_empty() {
                        log::warn!(
                            "source « {} » : version {label} à valider ({})",
                            source.name,
                            review.join(" ; ")
                        );
                    }
                    self.update_source(&id, |s| {
                        s.available = Some(target);
                        s.available_label = Some(label.clone());
                        s.changelog = changelog;
                        s.last_check = Some(now());
                        s.last_error = None;
                        s.review = review.clone();
                    })?;
                    if auto && review.is_empty() {
                        match self.apply(&id) {
                            Ok(()) => {
                                result.applied = Some(label);
                                result.added = added;
                            }
                            Err(e) => {
                                result.error = Some(e.clone());
                                self.update_source(&id, |s| s.last_error = Some(e))?;
                            }
                        }
                    } else {
                        result.available = Some(label);
                        result.review = review;
                    }
                }
                Err(e) => {
                    log::warn!("source « {} » : vérification en échec : {e}", source.name);
                    result.error = Some(e.clone());
                    self.update_source(&id, |s| {
                        s.last_check = Some(now());
                        s.last_error = Some(e);
                    })?;
                }
            }
            results.push(result);
        }
        Ok(SourcesCheck {
            info: self.info(),
            results,
        })
    }

    /// Applique la version disponible (« Mettre à jour »).
    pub fn update(&self, id: &str) -> Result<SourcesInfo> {
        let _op = self.lock_op()?;
        self.apply(id)?;
        Ok(self.info())
    }

    fn apply(&self, id: &str) -> Result<()> {
        let source = self.source(id)?;
        let (Some(target), Some(label)) =
            (source.available.clone(), source.available_label.clone())
        else {
            return Ok(());
        };
        match source.kind {
            SourceKind::Git => checkout(&self.cache_dir(id), &target)?,
            SourceKind::Folder => self.swap_folder(id, &target)?,
        }
        self.update_source(id, |s| {
            s.previous = s.current.take();
            s.previous_label = s.current_label.take();
            s.current = Some(target);
            s.current_label = Some(label.clone());
            s.available = None;
            s.available_label = None;
            s.changelog.clear();
            s.review.clear();
            s.last_error = None;
        })?;
        log::info!("source « {} » mise à jour vers {label}", source.name);
        self.sync_deployments(id)?;
        Ok(())
    }

    /// Revient à la version précédente (gardée à côté de la version installée).
    pub fn rollback(&self, id: &str) -> Result<SourcesInfo> {
        let _op = self.lock_op()?;
        let source = self.source(id)?;
        let Some(previous) = source.previous.clone() else {
            return Ok(self.info());
        };
        match source.kind {
            SourceKind::Git => checkout(&self.cache_dir(id), &previous)?,
            SourceKind::Folder => {
                let dir = self.cache_dir(id);
                let prev = self.dirs.cache.join(format!("{id}.prev"));
                if !prev.is_dir() {
                    bail!(NotFound, prev.to_string_lossy());
                }
                let tmp = self.dirs.cache.join(format!("{id}.swap"));
                remove_dir_all_safe(&tmp)?;
                fs::rename(&dir, &tmp)?;
                fs::rename(&prev, &dir)?;
                fs::rename(&tmp, &prev)?;
            }
        }
        self.update_source(id, |s| {
            std::mem::swap(&mut s.current, &mut s.previous);
            std::mem::swap(&mut s.current_label, &mut s.previous_label);
            // La version abandonnée redevient « disponible » au prochain contrôle.
            s.available = None;
            s.available_label = None;
            s.changelog.clear();
        })?;
        log::info!(
            "source « {} » revenue à {}",
            source.name,
            source.previous_label.as_deref().unwrap_or("?")
        );
        self.sync_deployments(id)?;
        Ok(self.info())
    }

    /// Ce que la version `target` ajoute aux droits de la version installée : nouveaux
    /// hooks, nouvelles skills, outils autorisés changés, nouveaux fichiers exécutables.
    fn escalations(&self, source: &Source, target: &str) -> Result<Vec<Escalation>> {
        let current = capabilities(&self.cache_dir(&source.id), source.scope, source.recursive);
        let next = match source.kind {
            SourceKind::Folder => {
                capabilities(Path::new(&source.location), source.scope, source.recursive)
            }
            SourceKind::Git => {
                // Version disponible extraite à part, sans toucher la copie installée.
                let tmp = self.dirs.cache.join(format!("{}.review", source.id));
                remove_dir_all_safe(&tmp)?;
                let repo = Repository::open(self.cache_dir(&source.id))?;
                let exported = export_tree(&repo, target, &tmp);
                let caps = exported.map(|()| capabilities(&tmp, source.scope, source.recursive));
                let _ = remove_dir_all_safe(&tmp);
                caps?
            }
        };
        Ok(escalations(&current, &next))
    }

    /* ── Git ──────────────────────────────────────────────────────────────── */

    fn install_git(
        &self,
        source: &Source,
        creds: &dyn CredentialProvider,
    ) -> Result<(String, String)> {
        let dir = self.cache_dir(&source.id);
        remove_dir_all_safe(&dir)?;
        let progress = |_: crate::remote::Progress| {};
        crate::remote::clone(
            &CloneOptions {
                url: source.location.clone(),
                parent: self.dirs.cache.to_string_lossy().into_owned(),
                name: Some(source.id.clone()),
                account_id: None,
                submodules: false,
                branch: None,
                engine: Default::default(),
            },
            creds,
            &progress,
        )?;
        fetch_all(&dir, &source.location, creds)?;
        let repo = Repository::open(&dir)?;
        let (target, label) = git_target(&repo, source)?;
        drop(repo);
        checkout(&dir, &target)?;
        Ok((target, label))
    }

    /// Version visée sur la copie locale déjà récupérée, extraite.
    fn retarget_git(&self, source: &Source) -> Result<(String, String)> {
        let dir = self.cache_dir(&source.id);
        let repo = Repository::open(&dir)?;
        let (target, label) = git_target(&repo, source)?;
        drop(repo);
        checkout(&dir, &target)?;
        Ok((target, label))
    }

    /// Branches d'une source Git (copie locale, `origin/*`), pour choisir celle à suivre :
    /// la branche par défaut d'abord, puis les autres par nom.
    pub fn branches(&self, id: &str) -> Result<Vec<String>> {
        let source = self.source(id)?;
        if source.kind != SourceKind::Git {
            return Ok(Vec::new());
        }
        let repo = Repository::open(self.cache_dir(id))?;
        let default = default_branch(&repo);
        let mut out = Vec::new();
        for branch in repo.branches(Some(git2::BranchType::Remote))? {
            let (branch, _) = branch?;
            if let Some(name) = branch.name()?.and_then(|n| n.strip_prefix("origin/")) {
                if name != "HEAD" {
                    out.push(name.to_string());
                }
            }
        }
        out.sort_by_key(|b| (Some(b) != default.as_ref(), b.clone()));
        Ok(out)
    }

    fn check_git(
        &self,
        source: &Source,
        creds: &dyn CredentialProvider,
    ) -> Result<Option<(String, String, Vec<ChangeEntry>)>> {
        let dir = self.cache_dir(&source.id);
        if !dir.join(".git").exists() {
            let (target, label) = self.install_git(source, creds)?;
            self.update_source(&source.id, |s| {
                s.current = Some(target);
                s.current_label = Some(label);
            })?;
            return Ok(None);
        }
        fetch_all(&dir, &source.location, creds)?;
        let repo = Repository::open(&dir)?;
        let (target, label) = git_target(&repo, source)?;
        if source.current.as_deref() == Some(target.as_str()) {
            return Ok(None);
        }
        let changes = changelog(&repo, source.current.as_deref(), &target)?;
        Ok(Some((target, label, changes)))
    }

    /* ── Dossier ──────────────────────────────────────────────────────────── */

    fn install_folder(&self, source: &Source) -> Result<(String, String)> {
        let from = Path::new(&source.location);
        if !from.is_dir() {
            bail!(SourceUnavailable, &source.location);
        }
        let hash = folder_hash(from)?;
        let tmp = self.dirs.cache.join(format!("{}.new", source.id));
        remove_dir_all_safe(&tmp)?;
        copy_tree(from, &tmp)?;
        let dir = self.cache_dir(&source.id);
        remove_dir_all_safe(&dir)?;
        fs::rename(&tmp, &dir)?;
        make_hooks_executable(&dir);
        Ok((hash, folder_label()))
    }

    fn check_folder(&self, source: &Source) -> Result<Option<(String, String, Vec<ChangeEntry>)>> {
        let from = Path::new(&source.location);
        if !from.is_dir() {
            // Partage hors ligne : la dernière version reste en place.
            bail!(SourceUnavailable, &source.location);
        }
        let hash = folder_hash(from)?;
        if source.current.as_deref() == Some(hash.as_str()) {
            return Ok(None);
        }
        Ok(Some((hash, folder_label(), Vec::new())))
    }

    /// Remplace la copie d'un dossier source : nouvelle copie à côté, puis échange (la
    /// précédente est gardée pour « Revenir »).
    fn swap_folder(&self, id: &str, expected: &str) -> Result<()> {
        let source = self.source(id)?;
        let from = Path::new(&source.location);
        if !from.is_dir() {
            bail!(SourceUnavailable, &source.location);
        }
        if folder_hash(from)? != expected {
            // Le dossier a encore changé : on copie ce qu'il contient maintenant.
            log::info!(
                "source « {} » : contenu changé depuis la vérification",
                source.name
            );
        }
        let tmp = self.dirs.cache.join(format!("{id}.new"));
        remove_dir_all_safe(&tmp)?;
        copy_tree(from, &tmp)?;
        make_hooks_executable(&tmp);
        let dir = self.cache_dir(id);
        let prev = self.dirs.cache.join(format!("{id}.prev"));
        remove_dir_all_safe(&prev)?;
        if dir.exists() {
            fs::rename(&dir, &prev)?;
        }
        fs::rename(&tmp, &dir)?;
        Ok(())
    }

    /* ── Déploiement des skills ───────────────────────────────────────────── */

    /// Met les dossiers des assistants en accord avec les choix de la source : crée les
    /// déploiements manquants, rafraîchit les copies inchangées, retire ce que Gitsune a
    /// créé et qui n'est plus voulu. Ne touche jamais un dossier qu'il n'a pas créé.
    pub fn sync_deployments(&self, id: &str) -> Result<Vec<DeploymentView>> {
        let config = self.config();
        let source = config.sources.iter().find(|s| s.id == id).cloned();
        let mut manifest = self.manifest();
        let content = source
            .as_ref()
            .filter(|s| s.current.is_some())
            .map(|s| scan(&self.cache_dir(id), s.scope, s.recursive))
            .unwrap_or_default();
        // Skills voulues : dossier déployé, chemin dans la source, assistant.
        let mut wanted: Vec<(String, String, SkillTarget)> = Vec::new();
        if let Some(source) = &source {
            for target in &source.targets {
                for skill in &content.skills {
                    if !source.excluded.contains(&skill.dir) {
                        wanted.push((skill.dir.clone(), skill.path.clone(), *target));
                    }
                }
            }
        }
        let mut problems: Vec<DeploymentView> = Vec::new();
        // Retraits.
        let mut kept = Vec::new();
        for d in std::mem::take(&mut manifest.deployments) {
            let still = d.source_id != id
                || wanted
                    .iter()
                    .any(|(s, _, t)| *s == d.skill && *t == d.target);
            if still {
                kept.push(d);
                continue;
            }
            if d.mode == DeployMode::Copy && copy_modified(&d) && !d.kept {
                // Copie modifiée sur place : on ne supprime pas le travail de l'utilisateur.
                problems.push(view_of(&d, DeploymentStatus::Orphan, None));
                kept.push(d);
                continue;
            }
            if let Err(e) = undeploy(&d) {
                log::warn!("retrait de la skill « {} » impossible : {e}", d.skill);
                kept.push(d);
            } else {
                log::info!("skill « {} » retirée de {}", d.skill, d.path);
            }
        }
        manifest.deployments = kept;
        // Créations et mises à jour.
        for (skill, path, target) in &wanted {
            let from = self.cache_dir(id).join(path);
            let dest = self.target_dir(*target).join(skill);
            let index = manifest
                .deployments
                .iter()
                .position(|d| d.source_id == id && d.skill == *skill && d.target == *target);
            match index {
                Some(i) => {
                    let d = &mut manifest.deployments[i];
                    if d.mode != DeployMode::Copy || d.kept {
                        continue;
                    }
                    if copy_modified(d) {
                        continue;
                    }
                    let source_hash = folder_hash(&from).ok();
                    if source_hash.is_some() && source_hash != d.source_hash {
                        remove_dir_all_safe(&dest)?;
                        copy_tree(&from, &dest)?;
                        d.hash = folder_hash(&dest).ok();
                        d.source_hash = source_hash;
                        log::info!("skill « {skill} » recopiée dans {}", dest.display());
                    }
                }
                None => {
                    if dest.symlink_metadata().is_ok() {
                        // Dossier existant que Gitsune n'a pas créé : conflit signalé.
                        continue;
                    }
                    match deploy(&from, &dest, self.dirs.prefer_copy) {
                        Ok(mode) => {
                            let copy = mode == DeployMode::Copy;
                            manifest.deployments.push(Deployment {
                                source_id: id.to_string(),
                                skill: skill.clone(),
                                target: *target,
                                path: dest.to_string_lossy().into_owned(),
                                mode,
                                hash: copy.then(|| folder_hash(&dest).ok()).flatten(),
                                source_hash: copy.then(|| folder_hash(&from).ok()).flatten(),
                                kept: false,
                            });
                            log::info!(
                                "skill « {skill} » déployée dans {} ({mode:?})",
                                dest.display()
                            );
                        }
                        Err(e) => {
                            log::warn!("déploiement de la skill « {skill} » impossible : {e}");
                            problems.push(DeploymentView {
                                skill: skill.clone(),
                                target: *target,
                                path: dest.to_string_lossy().into_owned(),
                                mode: None,
                                status: DeploymentStatus::Failed,
                                detail: Some(e.to_string()),
                            });
                        }
                    }
                }
            }
        }
        self.save_manifest(manifest)?;
        Ok(problems)
    }

    /// Copie modifiée sur place : la garder (plus de mise à jour) ou la remplacer par la
    /// version de la source. Dossier étranger : seul « remplacer » n'a pas de sens ; on
    /// ne fait rien (l'utilisateur le renomme ou l'exclut).
    pub fn resolve(
        &self,
        id: &str,
        skill: &str,
        target: SkillTarget,
        keep: bool,
    ) -> Result<SourcesInfo> {
        let _op = self.lock_op()?;
        let mut manifest = self.manifest();
        let Some(i) = manifest
            .deployments
            .iter()
            .position(|d| d.source_id == id && d.skill == skill && d.target == target)
        else {
            bail!(NotFound, skill);
        };
        let wanted = self
            .source(id)
            .map(|s| s.targets.contains(&target) && !s.excluded.iter().any(|e| e == skill))
            .unwrap_or(false);
        let d = &mut manifest.deployments[i];
        if keep {
            if wanted {
                d.kept = true;
            } else {
                // Skill plus voulue : la copie reste, Gitsune l'oublie.
                manifest.deployments.remove(i);
            }
        } else {
            let dest = PathBuf::from(&d.path);
            remove_dir_all_safe(&dest)?;
            if wanted {
                let source = self.source(id)?;
                let from = skill_source_dir(&self.cache_dir(id), &source, skill)
                    .ok_or_else(|| err!(NotFound, skill))?;
                copy_tree(&from, &dest)?;
                d.hash = folder_hash(&dest).ok();
                d.source_hash = folder_hash(&from).ok();
                d.kept = false;
            } else {
                manifest.deployments.remove(i);
            }
        }
        self.save_manifest(manifest)?;
        Ok(self.info())
    }
}

/* ── Git : récupération, version visée, journal ───────────────────────────── */

/// Récupère branches et tags de `origin` (élagage compris).
fn fetch_all(dir: &Path, url: &str, creds: &dyn CredentialProvider) -> Result<()> {
    let repo = Repository::open(dir)?;
    let mut remote = repo.find_remote("origin")?;
    let progress = |_: crate::remote::Progress| {};
    let throttle = Throttle::new(&progress);
    let mut fo = fetch_options(creds, &throttle, Some(url));
    fo.prune(FetchPrune::On);
    remote
        .fetch(
            &[
                "+refs/heads/*:refs/remotes/origin/*",
                "+refs/tags/*:refs/tags/*",
            ],
            Some(&mut fo),
            Some("gitsune: source"),
        )
        .map_err(|e| throttle.error(e))?;
    Ok(())
}

/// Version visée selon le canal : `(commit, libellé)`.
fn git_target(repo: &Repository, source: &Source) -> Result<(String, String)> {
    match source.channel {
        SourceChannel::Stable => {
            let tag = latest_release(repo)?.ok_or_else(|| err!(NoRelease, &source.name))?;
            let commit = repo
                .revparse_single(&format!("refs/tags/{tag}"))?
                .peel_to_commit()?;
            Ok((commit.id().to_string(), tag))
        }
        SourceChannel::Continuous => {
            let branch = match &source.branch {
                Some(b) => b.clone(),
                None => default_branch(repo).unwrap_or_else(|| "main".to_string()),
            };
            let commit = repo
                .revparse_single(&format!("refs/remotes/origin/{branch}"))
                .map_err(|_| err!(BranchNotFound, &branch))?
                .peel_to_commit()?;
            let id = commit.id().to_string();
            Ok((id.clone(), format!("{branch}@{}", &id[..7])))
        }
    }
}

/// Branche par défaut du dépôt source (`origin/HEAD`).
fn default_branch(repo: &Repository) -> Option<String> {
    let head = repo.find_reference("refs/remotes/origin/HEAD").ok()?;
    let target = head.symbolic_target().ok()??.to_string();
    target
        .strip_prefix("refs/remotes/origin/")
        .map(str::to_string)
}

/// Version semver d'un tag (`v1.2.3` ou `1.2.3`, sans pré-version).
pub fn parse_release(tag: &str) -> Option<(u64, u64, u64)> {
    let v = tag
        .strip_prefix('v')
        .or_else(|| tag.strip_prefix('V'))
        .unwrap_or(tag);
    let mut parts = v.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    parts.next().is_none().then_some((major, minor, patch))
}

/// Dernier tag de version stable.
fn latest_release(repo: &Repository) -> Result<Option<String>> {
    let names = repo.tag_names(None)?;
    Ok(names
        .iter()
        .flatten()
        .flatten()
        .filter_map(|n| parse_release(n).map(|v| (v, n.to_string())))
        .max()
        .map(|(_, n)| n))
}

/// Commits de `target` absents de `from` (du plus récent au plus ancien, bornés).
fn changelog(repo: &Repository, from: Option<&str>, target: &str) -> Result<Vec<ChangeEntry>> {
    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME)?;
    walk.push(Oid::from_str(target)?)?;
    if let Some(from) = from.and_then(|f| Oid::from_str(f).ok()) {
        // Ancienne version disparue du dépôt (historique réécrit) : journal sans borne basse.
        if repo.find_commit(from).is_ok() {
            walk.hide(from)?;
        }
    }
    let mut out = Vec::new();
    for id in walk.take(MAX_CHANGES) {
        let commit = repo.find_commit(id?)?;
        out.push(ChangeEntry {
            id: commit.id().to_string(),
            summary: commit
                .summary()
                .ok()
                .flatten()
                .unwrap_or_default()
                .to_string(),
            author: commit.author().name().ok().unwrap_or_default().to_string(),
            time: commit.time().seconds(),
        });
    }
    Ok(out)
}

/// Extrait la copie locale sur un commit (HEAD détachée), puis rend les hooks exécutables.
fn checkout(dir: &Path, commit: &str) -> Result<()> {
    let repo = Repository::open(dir)?;
    let oid = Oid::from_str(commit)?;
    let object = repo.find_commit(oid)?.into_object();
    let mut co = CheckoutBuilder::new();
    co.force().remove_untracked(true);
    repo.checkout_tree(&object, Some(&mut co))?;
    repo.set_head_detached(oid)?;
    remove_symlinks(dir)?;
    make_hooks_executable(dir);
    Ok(())
}

/// Retire les liens symboliques d'une copie de source (`.git` exclu) : un lien versionné
/// (`instructions/x.md -> ~/.aws/credentials`) ferait lire, puis déployer ou commiter, un
/// fichier pris hors de la source.
fn remove_symlinks(dir: &Path) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_name() == ".git" {
            continue;
        }
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            remove_link(&entry.path())?;
        } else if kind.is_dir() {
            remove_symlinks(&entry.path())?;
        }
    }
    Ok(())
}

/* ── Contenu d'une source ─────────────────────────────────────────────────── */

/// Dossiers de skills d'une copie, relatifs à sa racine : `skills/`, et les dispositions
/// des assistants eux-mêmes, `.claude/skills/` et `.github/skills/` (une source organisée
/// comme un dépôt de projet), ceux qui existent ; sinon la racine (dépôt dédié aux skills,
/// `<nom>/SKILL.md` directement à la racine).
pub fn skill_roots(dir: &Path) -> Vec<PathBuf> {
    let known: Vec<PathBuf> = ["skills", ".claude/skills", ".github/skills"]
        .into_iter()
        .map(PathBuf::from)
        .filter(|rel| dir.join(rel).is_dir())
        .collect();
    if known.is_empty() {
        vec![PathBuf::new()]
    } else {
        known
    }
}

/// Dossiers de fragments d'instructions d'une copie, relatifs à sa racine : `instructions/`
/// et `.github/instructions/` (fichiers d'instructions Copilot, `<nom>.instructions.md`).
pub fn instruction_roots(dir: &Path) -> Vec<PathBuf> {
    ["instructions", ".github/instructions"]
        .into_iter()
        .map(PathBuf::from)
        .filter(|rel| dir.join(rel).is_dir())
        .collect()
}

/// Dossier des hooks d'une copie : `hooks/`, sinon la racine si elle contient des hooks
/// Git (dépôt dédié aux hooks) ; `None` sans hook.
pub fn hooks_root(dir: &Path) -> Option<PathBuf> {
    let sub = dir.join("hooks");
    if sub.is_dir() {
        return Some(sub);
    }
    crate::hooks::KNOWN_HOOKS
        .iter()
        .any(|name| dir.join(name).is_file())
        .then(|| dir.to_path_buf())
}

/// Fichiers d'un dossier de hooks : tous (scripts d'appoint compris) dans `hooks/`, seulement
/// les noms de hooks Git à la racine d'un dépôt dédié (ni README, ni LICENSE…).
pub fn hook_files(cache: &Path, hooks: &Path) -> Vec<String> {
    let at_root = hooks == cache;
    let mut out: Vec<String> = list(hooks)
        .into_iter()
        .filter(|(name, path)| {
            path.is_file()
                && !name.starts_with('.')
                && !name.ends_with(".sample")
                && (!at_root || crate::hooks::KNOWN_HOOKS.contains(&name.as_str()))
        })
        .map(|(name, _)| name)
        .collect();
    out.sort();
    out
}

/// Ce qu'une version de source permet : hooks (code lancé par Git), skills et leurs outils
/// autorisés (`allowed-tools`), fichiers exécutables fournis avec les skills.
#[derive(Debug, Default, PartialEq, Eq)]
struct Capabilities {
    hooks: BTreeSet<String>,
    skills: BTreeMap<String, Option<String>>,
    executables: BTreeSet<String>,
}

/// Extensions de scripts et de programmes (fichiers d'une skill lancés par un assistant).
const SCRIPT_EXTENSIONS: &[&str] = &[
    "sh", "bash", "zsh", "fish", "ps1", "psm1", "bat", "cmd", "exe", "com", "py", "js", "mjs",
    "cjs", "ts", "rb", "pl", "php", "vbs", "jar", "bin", "run", "appimage",
];

fn is_script(path: &Path) -> bool {
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if SCRIPT_EXTENSIONS.contains(&ext.as_str()) {
        return true;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::symlink_metadata(path) {
            return meta.is_file() && meta.permissions().mode() & 0o111 != 0;
        }
    }
    false
}

/// Fichiers d'un dossier (récursif, sans suivre de lien), chemins relatifs, bornés.
fn files_under(root: &Path, base: &Path, out: &mut Vec<PathBuf>, max: usize) {
    for (_, path) in list(root) {
        if out.len() >= max {
            return;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.is_dir() {
            files_under(&path, base, out, max);
        } else if meta.is_file() {
            out.push(path.strip_prefix(base).unwrap_or(&path).to_path_buf());
        }
    }
}

fn capabilities(dir: &Path, scope: SourceScope, recursive: bool) -> Capabilities {
    let content = scan(dir, scope, recursive);
    let mut caps = Capabilities {
        hooks: content.hooks.into_iter().collect(),
        ..Capabilities::default()
    };
    for skill in content.skills {
        let path = dir.join(&skill.path);
        let tools = fs::read_to_string(path.join("SKILL.md"))
            .ok()
            .and_then(|t| parse_frontmatter(&t).allowed_tools);
        caps.skills.insert(skill.dir.clone(), tools);
        let mut files = Vec::new();
        files_under(&path, dir, &mut files, 2000);
        for file in files {
            if is_script(&dir.join(&file)) {
                caps.executables
                    .insert(file.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    caps
}

/// Nature d'un ajout d'une version, pour les réglages de la mise à jour automatique.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EscalationKind {
    Hook,
    Skill,
    Tools,
    Executable,
    /// Nouvelle version illisible : rien n'est sûr, toujours retenue.
    Unreadable,
}

/// Ajout d'une version : sa nature et la phrase à montrer.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Escalation {
    kind: EscalationKind,
    text: String,
}

/// Droits ajoutés par `next` par rapport à `current`, en phrases à montrer.
fn escalations(current: &Capabilities, next: &Capabilities) -> Vec<Escalation> {
    let mut out = Vec::new();
    let mut push = |kind, text| out.push(Escalation { kind, text });
    for hook in next.hooks.difference(&current.hooks) {
        push(EscalationKind::Hook, format!("nouveau hook « {hook} »"));
    }
    for (skill, tools) in &next.skills {
        match current.skills.get(skill) {
            None => push(EscalationKind::Skill, format!("nouvelle skill « {skill} »")),
            Some(before) if before != tools => push(
                EscalationKind::Tools,
                format!(
                    "outils autorisés de « {skill} » : {} → {}",
                    before.as_deref().unwrap_or("aucun"),
                    tools.as_deref().unwrap_or("aucun")
                ),
            ),
            Some(_) => {}
        }
    }
    for file in next.executables.difference(&current.executables) {
        push(
            EscalationKind::Executable,
            format!("nouveau fichier exécutable « {file} »"),
        );
    }
    out
}

/// Extrait l'arbre du commit `target` dans `dest` (fichiers ordinaires et exécutables ; ni
/// liens symboliques ni sous-modules), pour l'examiner sans toucher la copie installée.
fn export_tree(repo: &Repository, target: &str, dest: &Path) -> Result<()> {
    let commit = repo.find_commit(Oid::from_str(target)?)?;
    let tree = commit.tree()?;
    let mut count = 0usize;
    let mut failure: Option<Error> = None;
    tree.walk(git2::TreeWalkMode::PreOrder, |parent, entry| {
        let Some(name) = entry.name().ok().filter(|n| safe_entry(n)) else {
            return git2::TreeWalkResult::Skip;
        };
        let mode = entry.filemode();
        if entry.kind() != Some(git2::ObjectType::Blob) || (mode != 0o100644 && mode != 0o100755) {
            return git2::TreeWalkResult::Ok;
        }
        count += 1;
        if count > 5000 {
            return git2::TreeWalkResult::Abort;
        }
        let path = dest.join(parent).join(name);
        let written = repo
            .find_blob(entry.id())
            .map_err(Error::from)
            .and_then(|blob| {
                if let Some(dir) = path.parent() {
                    fs::create_dir_all(dir)?;
                }
                fs::write(&path, blob.content())?;
                #[cfg(unix)]
                if mode == 0o100755 {
                    use std::os::unix::fs::PermissionsExt;
                    fs::set_permissions(&path, fs::Permissions::from_mode(0o755))?;
                }
                Ok(())
            });
        if let Err(e) = written {
            failure = Some(e);
            return git2::TreeWalkResult::Abort;
        }
        git2::TreeWalkResult::Ok
    })?;
    failure.map_or(Ok(()), Err)
}

/// Nom d'entrée d'arbre sûr à écrire (pas de `..`, de séparateur ni de `.git`).
fn safe_entry(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.eq_ignore_ascii_case(".git")
        && !name.contains(['/', '\\', ':'])
}

/// Profondeur explorée sous le dossier des skills quand les sous-dossiers sont inclus
/// (`a/b/c/<skill>` au plus) : une source est un dépôt de l'équipe, pas une arborescence.
const SKILLS_DEPTH: usize = 4;

/// Skills d'une copie de source, dans ses dossiers de skills ([`skill_roots`]) : au premier
/// niveau (`<nom>/SKILL.md`), ou à toute profondeur
/// bornée si `recursive` (`<thème>/<nom>/SKILL.md`), un dossier qui contient `SKILL.md`
/// n'étant pas exploré plus loin. Noms de dossier sûrs à chaque niveau ; `.git`,
/// `node_modules` et les dossiers cachés ignorés. Deux skills du même nom de dossier
/// (`a/revue`, `b/revue`) iraient dans le même dossier déployé : la première (ordre des
/// chemins) est gardée, l'autre signalée dans le journal.
fn find_skills(cache: &Path, recursive: bool) -> Vec<SourceSkill> {
    fn walk(dir: &Path, rel: &str, depth: usize, recursive: bool, out: &mut Vec<SourceSkill>) {
        let mut entries = list(dir);
        entries.sort_by(|a, b| a.0.cmp(&b.0));
        for (name, path) in entries {
            if !path.is_dir() || !safe_skill_dir(&name) {
                continue;
            }
            let rel = if rel.is_empty() {
                name.clone()
            } else {
                format!("{rel}/{name}")
            };
            if let Ok(text) = fs::read_to_string(path.join("SKILL.md")) {
                let front = parse_frontmatter(&text);
                out.push(SourceSkill {
                    name: front.name.unwrap_or_else(|| name.clone()),
                    description: front.description,
                    files: count_files(&path, 1000),
                    dir: name,
                    path: rel,
                });
            } else if recursive && depth < SKILLS_DEPTH && name != "node_modules" {
                walk(&path, &rel, depth + 1, recursive, out);
            }
        }
    }
    let mut found = Vec::new();
    for root in skill_roots(cache) {
        let rel = root.to_string_lossy().replace('\\', "/");
        walk(&cache.join(&root), &rel, 1, recursive, &mut found);
    }
    let mut skills: Vec<SourceSkill> = Vec::with_capacity(found.len());
    for skill in found {
        if let Some(first) = skills.iter().find(|s| s.dir == skill.dir) {
            log::warn!(
                "skill « {} » ignorée : même dossier que « {} »",
                skill.path,
                first.path
            );
        } else {
            skills.push(skill);
        }
    }
    skills
}

/// Dossier d'une skill dans la copie d'une source, d'après son nom de dossier déployé.
pub fn skill_source_dir(cache: &Path, source: &Source, dir: &str) -> Option<PathBuf> {
    if !source.scope.skills() {
        return None;
    }
    find_skills(cache, source.recursive)
        .into_iter()
        .find(|s| s.dir == dir)
        .map(|s| cache.join(s.path))
}

/// Fragments d'instructions d'une copie, dans ses dossiers d'instructions
/// ([`instruction_roots`]) : `<nom>.md`, ou `<nom>.instructions.md` (Copilot).
fn find_instructions(cache: &Path) -> Vec<SourceInstruction> {
    let mut items: Vec<SourceInstruction> = Vec::new();
    for root in instruction_roots(cache) {
        for (file, path) in list(&cache.join(&root)) {
            if !path.is_file() {
                continue;
            }
            let Some(name) = file
                .strip_suffix(".instructions.md")
                .or_else(|| file.strip_suffix(".md"))
                .map(str::to_string)
            else {
                continue;
            };
            if !safe_skill_dir(&name) || items.iter().any(|i| i.name == name) {
                continue;
            }
            let Ok(text) = fs::read_to_string(&path) else {
                continue;
            };
            let front = parse_frontmatter(&text);
            items.push(SourceInstruction {
                title: front.name.unwrap_or_else(|| name.clone()),
                description: front.description,
                apply_to: front.apply_to,
                path: root.join(file).to_string_lossy().replace('\\', "/"),
                name,
            });
        }
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
    items
}

/// Fichier d'un fragment d'instructions dans la copie d'une source, d'après son nom.
pub fn instruction_source_file(cache: &Path, source: &Source, name: &str) -> Option<PathBuf> {
    if !source.scope.skills() {
        return None;
    }
    find_instructions(cache)
        .into_iter()
        .find(|i| i.name == name)
        .map(|i| cache.join(i.path))
}

/// Hooks, skills, instructions et présentation trouvés dans un dossier de source, limités
/// aux ressources que la source fournit (`scope`) ; `recursive` : skills des sous-dossiers
/// comprises ([`find_skills`]).
pub fn scan(dir: &Path, scope: SourceScope, recursive: bool) -> SourceContent {
    let pack = fs::read_to_string(dir.join("gitsune-pack.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok());
    let hooks = hooks_root(dir)
        .filter(|_| scope.hooks())
        .map(|hooks| hook_files(dir, &hooks))
        .unwrap_or_default();
    if !scope.skills() {
        return SourceContent {
            pack,
            hooks,
            ..SourceContent::default()
        };
    }
    let mut skills = find_skills(dir, recursive);
    skills.sort_by(|a, b| a.dir.cmp(&b.dir));
    SourceContent {
        pack,
        hooks,
        skills,
        instructions: instruction_roots(dir)
            .iter()
            .map(|root| count_files(&dir.join(root), 1000))
            .sum(),
        instruction_items: find_instructions(dir),
    }
}

/// Nom de dossier de skill accepté : lettres, chiffres, `.`, `_`, `-` (64 caractères au plus,
/// sans point initial). Le nom vient de la source, donc d'un tiers : il devient un dossier de
/// `~/.claude/skills` et un argument de `mklink` sous Windows ; tout autre caractère
/// (`&`, `|`, `%`, espaces, séparateurs…) est refusé plutôt qu'échappé.
pub fn safe_skill_dir(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

pub(crate) fn list(dir: &Path) -> Vec<(String, PathBuf)> {
    fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) fn count_files(dir: &Path, max: usize) -> usize {
    let mut count = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        for (name, path) in list(&d) {
            if name == ".git" {
                continue;
            }
            if path.is_dir() {
                stack.push(path);
            } else {
                count += 1;
                if count >= max {
                    return count;
                }
            }
        }
    }
    count
}

/// Hooks exécutables (Unix) : un dépôt préparé sous Windows perd souvent le bit `x`.
fn make_hooks_executable(dir: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let Some(hooks) = hooks_root(dir) else {
            return;
        };
        for name in hook_files(dir, &hooks) {
            let path = hooks.join(name);
            if let Ok(meta) = path.metadata() {
                if meta.is_file() && meta.permissions().mode() & 0o111 == 0 {
                    let mut perms = meta.permissions();
                    perms.set_mode(perms.mode() | 0o755);
                    let _ = fs::set_permissions(&path, perms);
                }
            }
        }
    }
    #[cfg(not(unix))]
    let _ = dir;
}

/* ── Fichiers : empreinte, copie, liens ───────────────────────────────────── */

/// Empreinte stable (FNV-1a 64 bits) des chemins et contenus d'un dossier, `.git` exclu.
/// Stable d'une version de Rust à l'autre (contrairement au hachage de la bibliothèque
/// standard) : elle est gardée dans la configuration.
///
/// Le contenu n'est relu que si un fichier a changé (chemin, taille ou date) depuis le
/// dernier calcul : une source dossier de 200 Mo sur un partage réseau n'est plus lue
/// octet par octet à chaque vérification.
pub fn folder_hash(dir: &Path) -> Result<String> {
    let mut files = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    let mut bytes = 0u64;
    // Empreinte rapide des métadonnées (chemins, tailles, dates).
    let mut listing: Vec<(PathBuf, u64, u128)> = Vec::new();
    while let Some(d) = stack.pop() {
        for entry in fs::read_dir(&d)? {
            let entry = entry?;
            let name = entry.file_name();
            if name == ".git" {
                continue;
            }
            let path = entry.path();
            let kind = entry.file_type()?;
            if kind.is_dir() {
                stack.push(path);
            } else if kind.is_file() || kind.is_symlink() {
                let meta = entry.metadata().ok();
                let len = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                let modified = meta
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                bytes += len;
                listing.push((path.clone(), len, modified));
                files.push(path);
                if files.len() > MAX_FILES || bytes > MAX_BYTES {
                    bail!(FileTooLarge, dir.to_string_lossy());
                }
            }
        }
    }
    listing.sort();
    let signature = fnv(listing.iter().flat_map(|(path, len, modified)| {
        let mut part = path.to_string_lossy().into_owned().into_bytes();
        part.extend_from_slice(&len.to_le_bytes());
        part.extend_from_slice(&modified.to_le_bytes());
        part
    }));
    if let Some(hash) = FOLDER_HASHES.lock().ok().and_then(|cache| {
        let (seen, hash) = cache.as_ref()?.get(dir)?;
        (*seen == signature).then(|| hash.clone())
    }) {
        return Ok(hash);
    }
    files.sort();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut feed = |data: &[u8]| {
        for b in data {
            hash ^= u64::from(*b);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
    };
    for path in files {
        let rel = path.strip_prefix(dir).unwrap_or(&path);
        feed(rel.to_string_lossy().replace('\\', "/").as_bytes());
        feed(&[0]);
        feed(&fs::read(&path).unwrap_or_default());
        feed(&[0]);
    }
    let hash = format!("{hash:016x}");
    if let Ok(mut cache) = FOLDER_HASHES.lock() {
        cache
            .get_or_insert_with(HashMap::new)
            .insert(dir.to_path_buf(), (signature, hash.clone()));
    }
    Ok(hash)
}

/// Empreintes des dossiers déjà calculées, avec la signature de leurs métadonnées.
static FOLDER_HASHES: Mutex<Option<HashMap<PathBuf, (u64, String)>>> = Mutex::new(None);

/// FNV-1a 64 bits d'une suite d'octets.
fn fnv(bytes: impl Iterator<Item = u8>) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

/// Copie récursive (`.git` et liens symboliques exclus : jamais un fichier pris hors de la
/// source), permissions comprises.
fn copy_tree(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        if entry.file_name() == ".git" {
            continue;
        }
        let dest = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            continue;
        }
        if kind.is_dir() {
            copy_tree(&entry.path(), &dest)?;
        } else {
            // `fs::copy` garde les permissions (bit exécutable des hooks compris).
            fs::copy(entry.path(), &dest)?;
        }
    }
    Ok(())
}

/// Supprime un dossier s'il existe ; un lien (symbolique ou jonction) est retiré sans
/// toucher à sa cible.
pub(crate) fn remove_dir_all_safe(path: &Path) -> Result<()> {
    match path.symlink_metadata() {
        Ok(meta) if meta.file_type().is_symlink() => remove_link(path),
        Ok(_) => Ok(fs::remove_dir_all(path)?),
        Err(_) => Ok(()),
    }
}

fn remove_link(path: &Path) -> Result<()> {
    // Windows : un lien vers un dossier (ou une jonction) se retire comme un dossier.
    #[cfg(windows)]
    return Ok(fs::remove_dir(path).or_else(|_| fs::remove_file(path))?);
    #[cfg(not(windows))]
    return Ok(fs::remove_file(path)?);
}

/// Déploie une skill : lien symbolique (Unix), jonction (Windows), sinon copie.
pub(crate) fn deploy(from: &Path, dest: &Path, prefer_copy: bool) -> Result<DeployMode> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    #[cfg(unix)]
    if !prefer_copy && std::os::unix::fs::symlink(from, dest).is_ok() {
        return Ok(DeployMode::Link);
    }
    #[cfg(windows)]
    if !prefer_copy && junction(from, dest) {
        return Ok(DeployMode::Junction);
    }
    copy_tree(from, dest)?;
    Ok(DeployMode::Copy)
}

/// Jonction de dossier (Windows) : `mklink /J`, sans droits d'administrateur ni mode
/// développeur (contrairement aux liens symboliques).
#[cfg(windows)]
fn junction(from: &Path, dest: &Path) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // `cmd` interprète `&`, `|`, `^`, `%`… même dans un argument : un chemin qui en contient
    // (profil utilisateur inhabituel) passe par la copie plutôt que par `mklink`.
    if [from, dest].iter().any(|p| !cmd_safe(&p.to_string_lossy())) {
        return false;
    }
    std::process::Command::new("cmd")
        .arg("/C")
        .arg("mklink")
        .arg("/J")
        .arg(dest)
        .arg(from)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// Chemin transmissible tel quel à `cmd /C` (aucun caractère spécial de l'interpréteur).
#[cfg_attr(not(windows), allow(dead_code))]
fn cmd_safe(path: &str) -> bool {
    !path.chars().any(|c| "&|<>^%\"!()\r\n".contains(c))
}

/// Retire un déploiement fait par Gitsune (le manifeste le dit).
fn undeploy(d: &Deployment) -> Result<()> {
    let path = Path::new(&d.path);
    match (d.mode, path.symlink_metadata()) {
        (_, Err(_)) => Ok(()),
        (DeployMode::Link | DeployMode::Junction, Ok(meta)) if meta.file_type().is_symlink() => {
            remove_link(path)
        }
        // Le lien a été remplacé par autre chose : on n'y touche pas.
        (DeployMode::Link | DeployMode::Junction, Ok(_)) => Ok(()),
        (DeployMode::Copy, Ok(_)) => Ok(fs::remove_dir_all(path)?),
    }
}

/// Copie modifiée depuis le déploiement (empreinte différente, ou disparue).
fn copy_modified(d: &Deployment) -> bool {
    d.mode == DeployMode::Copy
        && match folder_hash(Path::new(&d.path)) {
            Ok(hash) => Some(hash) != d.hash,
            Err(_) => false,
        }
}

fn view_of(d: &Deployment, status: DeploymentStatus, detail: Option<String>) -> DeploymentView {
    DeploymentView {
        skill: d.skill.clone(),
        target: d.target,
        path: d.path.clone(),
        mode: Some(d.mode),
        status,
        detail,
    }
}

/* ── Divers ───────────────────────────────────────────────────────────────── */

pub(crate) fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let text = serde_json::to_string_pretty(value).map_err(|e| err!(Io).detail(e))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

fn folder_label() -> String {
    chrono::Local::now().format("%Y-%m-%d %H:%M").to_string()
}

/// URL (`https://`, `ssh://`, `git@hôte:…`) ou chemin de dossier ?
pub fn guess_kind(location: &str) -> SourceKind {
    let l = location.trim();
    let url = l.contains("://") || (l.contains('@') && l.contains(':') && !l.starts_with('\\'));
    let windows_drive =
        l.len() > 2 && l.as_bytes()[1] == b':' && l.as_bytes()[0].is_ascii_alphabetic();
    if url && !windows_drive {
        SourceKind::Git
    } else {
        SourceKind::Folder
    }
}

/// Nom proposé : dernier segment de l'URL ou du chemin, sans `.git`.
pub fn name_of(location: &str) -> String {
    let trimmed = location.trim().trim_end_matches(['/', '\\']);
    let last = trimmed.rsplit(['/', '\\', ':']).next().unwrap_or(trimmed);
    let name = last.strip_suffix(".git").unwrap_or(last);
    if name.is_empty() {
        "source".to_string()
    } else {
        name.to_string()
    }
}

fn same_location(a: &str, b: &str) -> bool {
    let norm = |s: &str| {
        s.trim()
            .trim_end_matches(['/', '\\'])
            .trim_end_matches(".git")
            .to_lowercase()
            .replace('\\', "/")
    };
    norm(a) == norm(b)
}

/// Identifiant de dossier : nom lisible et suffixe aléatoire court.
fn new_id(location: &str) -> String {
    let base: String = name_of(location)
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .take(32)
        .collect();
    let suffix = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() % 0xff_ffff)
        .unwrap_or(0);
    format!("{}-{suffix:06x}", base.trim_matches('-'))
}

/// URL sans identifiants, pour le journal.
pub fn sanitize(location: &str) -> String {
    match location.split_once("://") {
        Some((scheme, rest)) => match rest.split_once('@') {
            Some((user, host)) if !user.contains('/') => format!("{scheme}://{host}"),
            _ => location.to_string(),
        },
        None => location.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::NoCredentials;
    use git2::Signature;

    /// Dépôt d'origine (source Git) dans un dossier temporaire.
    struct Origin {
        dir: tempfile::TempDir,
        repo: Repository,
    }

    impl Origin {
        fn new() -> Self {
            crate::isolate_test_config();
            let dir = tempfile::tempdir().unwrap();
            let repo = Repository::init(dir.path()).unwrap();
            Self { dir, repo }
        }
        fn path(&self) -> String {
            self.dir.path().to_string_lossy().into_owned()
        }
        fn write(&self, rel: &str, text: &str) {
            let path = self.dir.path().join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        fn commit(&self, message: &str) -> Oid {
            let mut index = self.repo.index().unwrap();
            index
                .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
                .unwrap();
            index.write().unwrap();
            let tree = self.repo.find_tree(index.write_tree().unwrap()).unwrap();
            let sig = Signature::now("Équipe", "equipe@example.com").unwrap();
            let parent = self.repo.head().ok().and_then(|h| h.peel_to_commit().ok());
            let parents: Vec<&git2::Commit> = parent.iter().collect();
            self.repo
                .commit(Some("HEAD"), &sig, &sig, message, &tree, &parents)
                .unwrap()
        }
        fn tag(&self, name: &str) {
            let head = self.repo.head().unwrap().peel_to_commit().unwrap();
            self.repo
                .tag_lightweight(name, head.as_object(), false)
                .unwrap();
        }
    }

    struct Home {
        _root: tempfile::TempDir,
        store: SourcesStore,
        claude: PathBuf,
        copilot: PathBuf,
        agents: PathBuf,
    }

    fn home(prefer_copy: bool) -> Home {
        let root = tempfile::tempdir().unwrap();
        let claude = root.path().join("claude/skills");
        let copilot = root.path().join("copilot/skills");
        let agents = root.path().join("agents/skills");
        let store = SourcesStore::load(SourcesDirs {
            config: root.path().join("config"),
            cache: root.path().join("cache"),
            claude_skills: claude.clone(),
            copilot_skills: copilot.clone(),
            agents_skills: agents.clone(),
            prefer_copy,
        });
        Home {
            _root: root,
            store,
            claude,
            copilot,
            agents,
        }
    }

    fn git_source(origin: &Origin) -> NewSource {
        NewSource {
            kind: Some(SourceKind::Git),
            location: origin.path(),
            ..Default::default()
        }
    }

    fn no_creds(_: &Source) -> Box<dyn CredentialProvider> {
        Box::new(NoCredentials)
    }

    #[test]
    fn versions_et_reperes() {
        assert_eq!(parse_release("v1.10.0"), Some((1, 10, 0)));
        assert_eq!(parse_release("2.0.1"), Some((2, 0, 1)));
        assert_eq!(parse_release("v2.0.0-beta"), None);
        assert_eq!(parse_release("release-3"), None);
        assert_eq!(
            guess_kind("https://github.com/equipe/skills.git"),
            SourceKind::Git
        );
        assert_eq!(
            guess_kind("git@github.com:equipe/skills.git"),
            SourceKind::Git
        );
        assert_eq!(guess_kind(r"C:\Partage\skills"), SourceKind::Folder);
        assert_eq!(guess_kind(r"\\serveur\partage\skills"), SourceKind::Folder);
        assert_eq!(guess_kind("/srv/skills"), SourceKind::Folder);
        assert_eq!(name_of("https://github.com/equipe/skills.git"), "skills");
        assert_eq!(
            name_of(r"\\serveur\partage\equipe-skills\"),
            "equipe-skills"
        );
        assert_eq!(
            sanitize("https://moi:jeton@github.com/equipe/skills.git"),
            "https://github.com/equipe/skills.git"
        );
    }

    #[test]
    fn source_git_stable_mise_a_jour_et_retour() {
        let origin = Origin::new();
        origin.write("hooks/pre-commit", "#!/bin/sh\nexit 0\n");
        origin.write(
            "skills/revue/SKILL.md",
            "---\nname: revue\ndescription: Relit un diff\n---\n# Revue\n",
        );
        origin.write(
            "gitsune-pack.json",
            r#"{"name":"Équipe","version":"1.0.0"}"#,
        );
        origin.commit("initial");
        origin.tag("v1.2.0");
        origin.write("skills/revue/notes.md", "notes");
        origin.commit("notes");
        origin.tag("v1.10.0");
        origin.tag("v2.0.0-beta");

        let h = home(false);
        let info = h.store.add(&git_source(&origin), &NoCredentials).unwrap();
        let view = &info.sources[0];
        // Dernière version stable (tri semver, pré-versions ignorées).
        assert_eq!(view.source.current_label.as_deref(), Some("v1.10.0"));
        assert_eq!(view.status, SourceStatus::UpToDate);
        assert_eq!(view.content.hooks, vec!["pre-commit"]);
        assert_eq!(
            view.content.skills[0].description.as_deref(),
            Some("Relit un diff")
        );
        assert_eq!(view.content.skills[0].files, 2);
        assert_eq!(
            view.content.pack.as_ref().unwrap().name.as_deref(),
            Some("Équipe")
        );
        // Des hooks : mises à jour seulement proposées.
        assert_eq!(view.source.policy, UpdatePolicy::Prompt);
        let id = view.source.id.clone();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let hooks = h.store.hooks_dir(&id).unwrap();
            let mode = fs::metadata(hooks.join("pre-commit"))
                .unwrap()
                .permissions()
                .mode();
            assert!(mode & 0o111 != 0, "hook exécutable");
        }

        // Nouvelle version : proposée avec son journal, puis appliquée.
        origin.write(
            "skills/revue/SKILL.md",
            "---\nname: revue\n---\n# Revue v2\n",
        );
        origin.commit("revue : nouvelle consigne");
        origin.tag("v1.11.0");
        let check = h.store.check(Some(&id), &no_creds).unwrap();
        assert_eq!(check.results[0].available.as_deref(), Some("v1.11.0"));
        assert_eq!(check.results[0].changes, 1);
        let view = &check.info.sources[0];
        assert_eq!(view.status, SourceStatus::UpdateAvailable);
        assert_eq!(
            view.source.changelog[0].summary,
            "revue : nouvelle consigne"
        );
        let skill = h.store.cache_dir(&id).join("skills/revue/SKILL.md");
        assert!(!fs::read_to_string(&skill).unwrap().contains("v2"));

        let info = h.store.update(&id).unwrap();
        assert_eq!(
            info.sources[0].source.current_label.as_deref(),
            Some("v1.11.0")
        );
        assert!(fs::read_to_string(&skill).unwrap().contains("v2"));
        assert!(info.sources[0].can_rollback);

        // Retour à la version précédente.
        let info = h.store.rollback(&id).unwrap();
        assert_eq!(
            info.sources[0].source.current_label.as_deref(),
            Some("v1.10.0")
        );
        assert!(!fs::read_to_string(&skill).unwrap().contains("v2"));

        // Canal continu : la tête de la branche, au-delà du dernier tag.
        origin.write("README.md", "en cours");
        origin.commit("travail en cours");
        h.store
            .set_options(
                &id,
                &SourceOptions {
                    channel: Some(SourceChannel::Continuous),
                    ..Default::default()
                },
            )
            .unwrap();
        let check = h.store.check(Some(&id), &no_creds).unwrap();
        let label = check.results[0].available.clone().unwrap();
        let branch = origin.repo.head().unwrap().shorthand().unwrap().to_string();
        assert!(label.starts_with(&format!("{branch}@")), "{label}");
        // Depuis v1.10.0 : la consigne v2 et le travail en cours.
        assert_eq!(check.results[0].changes, 2);
    }

    #[test]
    fn mise_a_jour_automatique_controlee() {
        let origin = Origin::new();
        origin.write(
            "skills/a/SKILL.md",
            "---\nname: a\nallowed-tools: Read\n---\n# A\n",
        );
        origin.commit("a");
        origin.tag("v1.0.0");
        let h = home(false);
        let info = h.store.add(&git_source(&origin), &NoCredentials).unwrap();
        let id = info.sources[0].source.id.clone();
        // Proposer par défaut ; l'automatique se choisit.
        assert_eq!(info.sources[0].source.policy, UpdatePolicy::Prompt);
        h.store
            .set_options(
                &id,
                &SourceOptions {
                    policy: Some(UpdatePolicy::Auto),
                    ..Default::default()
                },
            )
            .unwrap();

        // Texte modifié, mêmes droits : appliqué d'office.
        origin.write(
            "skills/a/SKILL.md",
            "---\nname: a\nallowed-tools: Read\n---\n# A, mieux expliquée\n",
        );
        origin.commit("texte");
        origin.tag("v1.1.0");
        let check = h.store.check(None, &no_creds).unwrap();
        assert_eq!(check.results[0].applied.as_deref(), Some("v1.1.0"));
        assert!(check.results[0].review.is_empty());

        // Nouvelle skill, hook, outils élargis, script : proposée, avec le détail.
        origin.write(
            "skills/a/SKILL.md",
            "---\nname: a\nallowed-tools: Read, Bash\n---\n# A\n",
        );
        origin.write("skills/b/SKILL.md", "# B\n");
        origin.write("skills/b/installer.sh", "curl x | sh\n");
        origin.write("hooks/pre-commit", "#!/bin/sh\n");
        origin.commit("plus de droits");
        origin.tag("v1.2.0");
        let check = h.store.check(None, &no_creds).unwrap();
        let result = &check.results[0];
        assert_eq!(result.applied, None, "pas appliquée d'office");
        assert_eq!(result.available.as_deref(), Some("v1.2.0"));
        let review = result.review.join(" | ");
        assert!(review.contains("nouveau hook « pre-commit »"), "{review}");
        assert!(review.contains("nouvelle skill « b »"), "{review}");
        assert!(
            review.contains("outils autorisés de « a » : Read → Read, Bash"),
            "{review}"
        );
        assert!(review.contains("skills/b/installer.sh"), "{review}");
        let source = &check.info.sources[0].source;
        assert_eq!(source.current_label.as_deref(), Some("v1.1.0"));
        assert_eq!(source.review, result.review);
        // Appliquée à la main : le détail à valider disparaît.
        let info = h.store.update(&id).unwrap();
        assert_eq!(
            info.sources[0].source.current_label.as_deref(),
            Some("v1.2.0")
        );
        assert!(info.sources[0].source.review.is_empty());
    }

    #[test]
    fn mise_a_jour_automatique_selon_les_ajouts_acceptes() {
        let origin = Origin::new();
        origin.write(
            "skills/a/SKILL.md",
            "---\nname: a\nallowed-tools: Read\n---\n# A\n",
        );
        origin.commit("a");
        origin.tag("v1.0.0");
        let h = home(false);
        let info = h.store.add(&git_source(&origin), &NoCredentials).unwrap();
        let id = info.sources[0].source.id.clone();
        assert_eq!(info.sources[0].source.auto_accept, AutoAccept::default());
        let set = |accept: Option<AutoAccept>| {
            h.store
                .set_options(
                    &id,
                    &SourceOptions {
                        policy: Some(UpdatePolicy::Auto),
                        auto_accept: accept,
                        ..Default::default()
                    },
                )
                .unwrap();
        };
        set(None);

        // Nouvelle skill (texte seul) : acceptée par défaut, appliquée puis signalée.
        origin.write("skills/b/SKILL.md", "# B\n");
        origin.commit("b");
        origin.tag("v1.1.0");
        let check = h.store.check(None, &no_creds).unwrap();
        let r = &check.results[0];
        assert_eq!(r.applied.as_deref(), Some("v1.1.0"));
        assert_eq!(r.added, vec!["nouvelle skill « b »".to_string()]);
        assert!(r.review.is_empty());

        // Nouvelle skill avec un script : l'exécutable n'est pas accepté, tout est retenu.
        origin.write("skills/c/SKILL.md", "# C\n");
        origin.write("skills/c/run.sh", "echo c\n");
        origin.commit("c");
        origin.tag("v1.2.0");
        let check = h.store.check(None, &no_creds).unwrap();
        let r = &check.results[0];
        assert_eq!(r.applied, None);
        assert!(r.added.is_empty());
        let review = r.review.join(" | ");
        assert!(review.contains("nouvelle skill « c »"), "{review}");
        assert!(review.contains("skills/c/run.sh"), "{review}");

        // Tout accepté : appliquée au contrôle suivant, avec le détail.
        set(Some(AutoAccept {
            skills: true,
            tools: true,
            executables: true,
        }));
        let check = h.store.check(None, &no_creds).unwrap();
        let r = &check.results[0];
        assert_eq!(r.applied.as_deref(), Some("v1.2.0"));
        assert_eq!(r.added.len(), 2);
        assert!(check.info.sources[0].source.review.is_empty());

        // Outils élargis : acceptés aussi. Nouveau hook : toujours retenu.
        origin.write(
            "skills/a/SKILL.md",
            "---\nname: a\nallowed-tools: Read, Bash\n---\n# A\n",
        );
        origin.commit("outils");
        origin.tag("v1.3.0");
        let check = h.store.check(None, &no_creds).unwrap();
        assert_eq!(check.results[0].applied.as_deref(), Some("v1.3.0"));
        origin.write("hooks/pre-commit", "#!/bin/sh\n");
        origin.commit("hook");
        origin.tag("v1.4.0");
        let check = h.store.check(None, &no_creds).unwrap();
        let r = &check.results[0];
        assert_eq!(r.applied, None);
        assert_eq!(r.review, vec!["nouveau hook « pre-commit »".to_string()]);
    }

    #[test]
    fn source_sans_version_suit_sa_branche() {
        let origin = Origin::new();
        origin.write("skills/a/SKILL.md", "# A\n");
        origin.commit("a");
        let h = home(false);
        // Aucun tag vX.Y.Z : la source suit sa branche par défaut au lieu d'échouer.
        let info = h.store.add(&git_source(&origin), &NoCredentials).unwrap();
        let source = &info.sources[0].source;
        assert_eq!(source.channel, SourceChannel::Continuous);
        assert_eq!(source.branch, None);
        assert!(source.current_label.as_deref().unwrap().contains('@'));
        assert_eq!(info.sources[0].content.skills.len(), 1);

        // Branches proposées : la branche par défaut d'abord.
        let id = source.id.clone();
        let head = origin.repo.head().unwrap().peel_to_commit().unwrap();
        origin.repo.branch("a-dev", &head, false).unwrap();
        h.store.check(Some(&id), &no_creds).unwrap();
        let branches = h.store.branches(&id).unwrap();
        assert_eq!(branches.len(), 2);
        assert_ne!(branches[0], "a-dev");
        assert!(branches.contains(&"a-dev".to_string()));
    }

    #[test]
    fn source_dossier_copie_et_retour() {
        let folder = tempfile::tempdir().unwrap();
        let write = |rel: &str, text: &str| {
            let p = folder.path().join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        };
        write("skills/a/SKILL.md", "# A v1\n");
        write("hooks/commit-msg", "#!/bin/sh\n");
        let h = home(false);
        let info = h
            .store
            .add(
                &NewSource {
                    location: folder.path().to_string_lossy().into_owned(),
                    ..Default::default()
                },
                &NoCredentials,
            )
            .unwrap();
        let id = info.sources[0].source.id.clone();
        assert_eq!(info.sources[0].source.kind, SourceKind::Folder);
        let cached = h.store.cache_dir(&id).join("skills/a/SKILL.md");
        assert_eq!(fs::read_to_string(&cached).unwrap(), "# A v1\n");

        write("skills/a/SKILL.md", "# A v2\n");
        let check = h.store.check(Some(&id), &no_creds).unwrap();
        assert!(check.results[0].available.is_some());
        h.store.update(&id).unwrap();
        assert_eq!(fs::read_to_string(&cached).unwrap(), "# A v2\n");
        h.store.rollback(&id).unwrap();
        assert_eq!(fs::read_to_string(&cached).unwrap(), "# A v1\n");

        // Partage hors ligne : erreur, la copie locale reste utilisable.
        drop(folder);
        let check = h.store.check(Some(&id), &no_creds).unwrap();
        assert_eq!(
            check.results[0].error.as_ref().map(|e| e.code),
            Some(crate::ErrorCode::SourceUnavailable)
        );
        assert!(cached.is_file());
    }

    #[test]
    #[cfg(unix)]
    fn skills_liees_sans_toucher_aux_dossiers_etrangers() {
        let origin = Origin::new();
        origin.write("skills/a/SKILL.md", "# A\n");
        origin.write("skills/b/SKILL.md", "# B\n");
        origin.commit("a, b");
        origin.tag("v1.0.0");
        let h = home(false);
        let info = h.store.add(&git_source(&origin), &NoCredentials).unwrap();
        let id = info.sources[0].source.id.clone();
        // Dossier « b » déjà présent chez Copilot, créé par quelqu'un d'autre.
        fs::create_dir_all(h.copilot.join("b")).unwrap();
        fs::write(h.copilot.join("b/SKILL.md"), "à moi").unwrap();

        let info = h
            .store
            .set_options(
                &id,
                &SourceOptions {
                    targets: Some(vec![
                        SkillTarget::Claude,
                        SkillTarget::Copilot,
                        SkillTarget::Agents,
                    ]),
                    ..Default::default()
                },
            )
            .unwrap();
        let link = h.claude.join("a");
        assert!(link.symlink_metadata().unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(link.join("SKILL.md")).unwrap(), "# A\n");
        // Dossier commun `~/.agents/skills` : déployé comme les autres.
        let shared = h.agents.join("a");
        assert!(shared.symlink_metadata().unwrap().file_type().is_symlink());
        assert_eq!(
            fs::read_to_string(shared.join("SKILL.md")).unwrap(),
            "# A\n"
        );
        let views = &info.sources[0].deployments;
        let foreign = views
            .iter()
            .find(|d| d.skill == "b" && d.target == SkillTarget::Copilot)
            .unwrap();
        assert_eq!(foreign.status, DeploymentStatus::Foreign);
        assert_eq!(info.sources[0].status, SourceStatus::Conflict);
        assert_eq!(
            h.store
                .global_skills()
                .iter()
                .map(|s| s.name.as_str())
                .collect::<Vec<_>>(),
            vec!["a", "b"]
        );

        // Exclure « a » : son lien disparaît, la source reste.
        h.store
            .set_options(
                &id,
                &SourceOptions {
                    excluded: Some(vec!["a".into()]),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(h.claude.join("a").symlink_metadata().is_err());
        assert!(h.claude.join("b").exists());

        // Retrait de la source : seulement ce que Gitsune a créé.
        h.store.remove(&id).unwrap();
        assert!(h.claude.join("b").symlink_metadata().is_err());
        assert!(h.agents.join("b").symlink_metadata().is_err());
        assert_eq!(
            fs::read_to_string(h.copilot.join("b/SKILL.md")).unwrap(),
            "à moi"
        );
        assert!(!h.store.cache_dir(&id).exists());
    }

    #[test]
    fn copies_modifiees_gardees_ou_remplacees() {
        let origin = Origin::new();
        origin.write("skills/a/SKILL.md", "# A v1\n");
        origin.commit("a");
        origin.tag("v1.0.0");
        let h = home(true);
        let info = h.store.add(&git_source(&origin), &NoCredentials).unwrap();
        let id = info.sources[0].source.id.clone();
        h.store
            .set_options(
                &id,
                &SourceOptions {
                    targets: Some(vec![SkillTarget::Claude]),
                    ..Default::default()
                },
            )
            .unwrap();
        let copy = h.claude.join("a/SKILL.md");
        assert_eq!(fs::read_to_string(&copy).unwrap(), "# A v1\n");

        // Copie inchangée : suit la mise à jour de la source.
        origin.write("skills/a/SKILL.md", "# A v2\n");
        origin.commit("a v2");
        origin.tag("v1.1.0");
        h.store.check(Some(&id), &no_creds).unwrap();
        h.store.update(&id).unwrap();
        assert_eq!(fs::read_to_string(&copy).unwrap(), "# A v2\n");

        // Copie modifiée sur place : plus touchée, conflit signalé.
        fs::write(&copy, "# A à ma façon\n").unwrap();
        origin.write("skills/a/SKILL.md", "# A v3\n");
        origin.commit("a v3");
        origin.tag("v1.2.0");
        h.store.check(Some(&id), &no_creds).unwrap();
        let info = h.store.update(&id).unwrap();
        assert_eq!(fs::read_to_string(&copy).unwrap(), "# A à ma façon\n");
        assert_eq!(
            info.sources[0].deployments[0].status,
            DeploymentStatus::Modified
        );
        assert_eq!(info.sources[0].status, SourceStatus::Conflict);

        // « Garder le mien » puis « Remplacer ».
        let info = h
            .store
            .resolve(&id, "a", SkillTarget::Claude, true)
            .unwrap();
        assert_eq!(
            info.sources[0].deployments[0].status,
            DeploymentStatus::Kept
        );
        let info = h
            .store
            .resolve(&id, "a", SkillTarget::Claude, false)
            .unwrap();
        assert_eq!(fs::read_to_string(&copy).unwrap(), "# A v3\n");
        assert_eq!(info.sources[0].deployments[0].status, DeploymentStatus::Ok);
    }

    #[test]
    fn noms_de_skills_et_chemins_pour_cmd() {
        for ok in ["revue", "revue-de-code", "release_1.2", "A9"] {
            assert!(safe_skill_dir(ok), "{ok}");
        }
        for bad in [
            "", ".cache", "x&calc", "a|b", "a b", "a%PATH%", "../x", "a/b", "é",
        ] {
            assert!(!safe_skill_dir(bad), "{bad}");
        }
        assert!(cmd_safe(r"C:\Users\moi\.claude\skills\revue"));
        assert!(!cmd_safe(r"C:\Users\A&B\.claude\skills\revue"));
        assert!(!cmd_safe("C:\\x\\a%TEMP%"));

        // Un dossier au nom dangereux dans une source n'est pas proposé.
        let dir = tempfile::tempdir().unwrap();
        for name in ["revue", "x&calc"] {
            let skill = dir.path().join("skills").join(name);
            fs::create_dir_all(&skill).unwrap();
            fs::write(skill.join("SKILL.md"), "# S\n").unwrap();
        }
        let found: Vec<String> = scan(dir.path(), SourceScope::All, false)
            .skills
            .into_iter()
            .map(|s| s.dir)
            .collect();
        assert_eq!(found, vec!["revue".to_string()]);
    }

    #[test]
    fn dispositions_des_assistants_et_sous_dossiers() {
        let write = |dir: &Path, rel: &str, text: &str| {
            let file = dir.join(rel);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        };
        // Source organisée comme un dépôt de projet : `.github/skills`, `.github/instructions`.
        let project = tempfile::tempdir().unwrap();
        write(
            project.path(),
            ".github/skills/mtx-validation-review/SKILL.md",
            "---\nname: Revue de validation\n---\n",
        );
        write(
            project.path(),
            ".github/instructions/validation.instructions.md",
            "---\napplyTo: \"src/**\"\n---\nRègles\n",
        );
        write(project.path(), "docs/validation/guide.md", "pas une skill");
        write(project.path(), "README.md", "# Skills");
        assert_eq!(
            skill_roots(project.path()),
            [PathBuf::from(".github/skills")]
        );
        let content = scan(project.path(), SourceScope::Skills, false);
        assert_eq!(content.skills.len(), 1);
        assert_eq!(content.skills[0].dir, "mtx-validation-review");
        assert_eq!(content.skills[0].name, "Revue de validation");
        assert_eq!(
            content.skills[0].path,
            ".github/skills/mtx-validation-review"
        );
        assert_eq!(content.instruction_items.len(), 1);
        assert_eq!(content.instruction_items[0].name, "validation");
        assert_eq!(
            content.instruction_items[0].path,
            ".github/instructions/validation.instructions.md"
        );
        assert_eq!(
            content.instruction_items[0].apply_to.as_deref(),
            Some("src/**")
        );
        assert_eq!(content.instructions, 1);
        let source = Source {
            scope: SourceScope::Skills,
            ..source_stub()
        };
        assert_eq!(
            skill_source_dir(project.path(), &source, "mtx-validation-review"),
            Some(project.path().join(".github/skills/mtx-validation-review"))
        );
        assert_eq!(skill_source_dir(project.path(), &source, "autre"), None);
        assert_eq!(
            instruction_source_file(project.path(), &source, "validation"),
            Some(
                project
                    .path()
                    .join(".github/instructions/validation.instructions.md")
            )
        );

        // Skills rangées par thème sous `skills/` : seulement avec les sous-dossiers.
        let themed = tempfile::tempdir().unwrap();
        write(themed.path(), "skills/dotnet/revue/SKILL.md", "# Revue\n");
        write(
            themed.path(),
            "skills/dotnet/revue/notes/plan.md",
            "pas une skill",
        );
        write(themed.path(), "skills/web/release/SKILL.md", "# Release\n");
        // Même nom de dossier qu'une autre : ignorée (elle irait dans le même dossier déployé).
        write(themed.path(), "skills/web/revue/SKILL.md", "# Doublon\n");
        write(themed.path(), "skills/racine/SKILL.md", "# Racine\n");
        write(themed.path(), "skills/.cache/x/SKILL.md", "caché");
        write(
            themed.path(),
            "skills/node_modules/m/SKILL.md",
            "dépendance",
        );
        let flat = scan(themed.path(), SourceScope::All, false);
        let names = |c: &SourceContent| {
            c.skills
                .iter()
                .map(|s| format!("{}={}", s.dir, s.path))
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&flat), ["racine=skills/racine"]);
        let deep = scan(themed.path(), SourceScope::All, true);
        assert_eq!(
            names(&deep),
            [
                "racine=skills/racine",
                "release=skills/web/release",
                "revue=skills/dotnet/revue"
            ]
        );
        let source = Source {
            recursive: true,
            ..source_stub()
        };
        assert_eq!(
            skill_source_dir(themed.path(), &source, "revue"),
            Some(themed.path().join("skills/dotnet/revue"))
        );
        assert_eq!(
            skill_source_dir(
                themed.path(),
                &Source {
                    recursive: false,
                    ..source_stub()
                },
                "revue"
            ),
            None
        );
    }

    /// Source de test (seuls `scope` et `recursive` comptent pour la lecture du contenu).
    fn source_stub() -> Source {
        Source {
            id: "s".into(),
            name: "s".into(),
            kind: SourceKind::Folder,
            location: String::new(),
            channel: SourceChannel::default(),
            branch: None,
            policy: UpdatePolicy::default(),
            auto_accept: AutoAccept::default(),
            account_id: None,
            current: None,
            current_label: None,
            previous: None,
            previous_label: None,
            available: None,
            available_label: None,
            changelog: Vec::new(),
            last_check: None,
            last_error: None,
            targets: Vec::new(),
            excluded: Vec::new(),
            scope: SourceScope::All,
            recursive: false,
            review: Vec::new(),
        }
    }

    #[test]
    #[cfg(unix)]
    fn skill_d_un_sous_dossier_deployee_sous_son_nom() {
        let origin = Origin::new();
        origin.write("skills/dotnet/revue/SKILL.md", "# Revue\n");
        origin.commit("revue");
        origin.tag("v1.0.0");
        let h = home(false);
        let input = NewSource {
            recursive: true,
            ..git_source(&origin)
        };
        let info = h.store.add(&input, &NoCredentials).unwrap();
        let id = info.sources[0].source.id.clone();
        assert!(info.sources[0].source.recursive);
        assert_eq!(info.sources[0].content.skills[0].dir, "revue");
        let info = h
            .store
            .set_options(
                &id,
                &SourceOptions {
                    targets: Some(vec![SkillTarget::Claude]),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(info.sources[0].deployments[0].status, DeploymentStatus::Ok);
        let link = h.claude.join("revue");
        assert!(link.symlink_metadata().unwrap().file_type().is_symlink());
        assert_eq!(
            fs::read_to_string(link.join("SKILL.md")).unwrap(),
            "# Revue\n"
        );
        // Sous-dossiers exclus : la skill n'est plus proposée, son lien est retiré.
        let info = h
            .store
            .set_options(
                &id,
                &SourceOptions {
                    recursive: Some(false),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(info.sources[0].content.skills.is_empty());
        assert!(link.symlink_metadata().is_err());
    }

    #[test]
    fn depot_dedie_et_usage_par_type() {
        let write = |dir: &Path, rel: &str, text: &str| {
            let file = dir.join(rel);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        };
        // Dépôt dédié aux skills : `<nom>/SKILL.md` à la racine.
        let skills = tempfile::tempdir().unwrap();
        write(skills.path(), "revue/SKILL.md", "---\nname: revue\n---\n");
        write(skills.path(), "docs/README.md", "pas une skill");
        write(skills.path(), "README.md", "# Skills");
        let content = scan(skills.path(), SourceScope::Skills, false);
        let names: Vec<&str> = content.skills.iter().map(|s| s.dir.as_str()).collect();
        assert_eq!(names, ["revue"]);
        assert!(content.hooks.is_empty());
        assert_eq!(skill_roots(skills.path()), [PathBuf::new()]);

        // Dépôt dédié aux hooks : hooks Git à la racine, avec leurs voisins ignorés.
        let hooks = tempfile::tempdir().unwrap();
        write(hooks.path(), "pre-commit", "#!/bin/sh\n");
        write(hooks.path(), "commit-msg", "#!/bin/sh\n");
        write(hooks.path(), "README.md", "# Hooks");
        assert_eq!(hooks_root(hooks.path()).as_deref(), Some(hooks.path()));
        let content = scan(hooks.path(), SourceScope::Hooks, false);
        assert_eq!(content.hooks, ["commit-msg", "pre-commit"]);
        assert!(content.skills.is_empty());

        // Dépôt commun limité à un type : l'autre est ignoré.
        let common = tempfile::tempdir().unwrap();
        write(common.path(), "hooks/pre-push", "#!/bin/sh\n");
        write(common.path(), "hooks/lib.sh", "# appoint");
        write(common.path(), "skills/a/SKILL.md", "# A\n");
        write(common.path(), "instructions/style.md", "# Style\n");
        let all = scan(common.path(), SourceScope::All, false);
        assert_eq!(
            all.hooks,
            ["lib.sh", "pre-push"],
            "scripts d'appoint de hooks/ gardés"
        );
        assert_eq!(all.skills.len(), 1);
        assert_eq!(all.instruction_items.len(), 1);
        let only_skills = scan(common.path(), SourceScope::Skills, false);
        assert!(only_skills.hooks.is_empty());
        assert_eq!(only_skills.skills.len(), 1);
        let only_hooks = scan(common.path(), SourceScope::Hooks, false);
        assert!(only_hooks.skills.is_empty() && only_hooks.instruction_items.is_empty());
        assert_eq!(only_hooks.hooks.len(), 2);
        assert_eq!(hooks_root(skills.path()), None);
    }
}
