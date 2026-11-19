//! Règles de déploiement des sources partagées par **espace de travail** (vue
//! « Déploiements ») : une règle choisit les éléments d'une source pour tous les dépôts d'un
//! espace, chaque dépôt pouvant ajouter ou retirer un élément, ou être exclu.
//!
//! L'interface calcule, pour chaque dépôt, ce qui est voulu (héritage espace → dépôt,
//! `src/lib/deployRules.ts`) ; le moteur garde les règles (`sources.json`), compare ce qui
//! est voulu aux manifestes des dépôts (`plan`) et applique le plan en un seul lot, sous le
//! verrou du magasin. Une règle ne retire que ce qu'une règle a posé (`by_rule`) et jamais
//! un élément modifié dans le dépôt.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::repo::{open, workdir};
use crate::repo_sources::{
    modified_files, read_manifest, RepoDeployInput, RepoDeploymentKey, RepoItemKind, RepoMode,
    RepoTarget,
};
use crate::sources::SourcesStore;

/* ── Types ────────────────────────────────────────────────────────────────── */

/// Élément d'une source choisi par une règle (skill, fragment d'instructions, hooks).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "camelCase")]
pub struct RuleItem {
    pub kind: RepoItemKind,
    pub item: String,
}

/// Exception d'un dépôt à la règle de son espace.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct RepoException {
    /// Rien n'est déployé dans ce dépôt.
    pub excluded: bool,
    /// Éléments ajoutés pour ce dépôt seulement.
    pub add: Vec<RuleItem>,
    /// Éléments de l'espace retirés pour ce dépôt.
    pub remove: Vec<RuleItem>,
}

impl RepoException {
    fn is_empty(&self) -> bool {
        !self.excluded && self.add.is_empty() && self.remove.is_empty()
    }
}

/// Règle d'une source pour un espace de travail (ou un dépôt hors espace : `root` est alors
/// le chemin du dépôt).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeployRule {
    pub source_id: String,
    pub root: String,
    #[serde(default)]
    pub items: Vec<RuleItem>,
    /// Destinations des skills (`claude`, `copilot`).
    #[serde(default = "default_skill_targets")]
    pub skill_targets: Vec<RepoTarget>,
    /// Destination des fragments d'instructions.
    #[serde(default = "default_instruction_target")]
    pub instruction_target: RepoTarget,
    #[serde(default = "default_mode")]
    pub mode: RepoMode,
    /// Exceptions par chemin de dépôt.
    #[serde(default)]
    pub repos: BTreeMap<String, RepoException>,
}

fn default_skill_targets() -> Vec<RepoTarget> {
    vec![RepoTarget::Claude]
}

fn default_instruction_target() -> RepoTarget {
    RepoTarget::AgentsMd
}

fn default_mode() -> RepoMode {
    RepoMode::Shared
}

impl DeployRule {
    /// Règle sans effet (rien de choisi, aucune exception) : inutile de la garder.
    fn is_empty(&self) -> bool {
        self.items.is_empty() && self.repos.values().all(RepoException::is_empty)
    }
}

/// Dépôt soumis au plan, avec ce que les règles y veulent.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlanRequest {
    pub path: String,
    pub wanted: Vec<RepoDeployInput>,
}

/// Élément posé par une règle qui ne l'est plus, mais laissé en place (modifié dans le
/// dépôt, ou illisible).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlanKept {
    #[serde(flatten)]
    pub key: RepoDeploymentKey,
    pub files: Vec<String>,
}

/// Ce que le plan changera dans un dépôt.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoPlan {
    pub path: String,
    pub add: Vec<RepoDeployInput>,
    pub remove: Vec<RepoDeploymentKey>,
    pub kept: Vec<PlanKept>,
    /// Éléments voulus déjà présents.
    pub unchanged: usize,
    /// Dépôt illisible (déplacé, supprimé…).
    pub error: Option<Error>,
}

/// Échec d'une opération du plan.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlanFailure {
    pub item: String,
    pub error: Error,
}

/// Résultat de l'application du plan dans un dépôt.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoApplyResult {
    pub path: String,
    pub added: usize,
    pub removed: usize,
    pub failures: Vec<PlanFailure>,
}

/// Dépôts parcourus au plus par un plan (un espace trop large reste utilisable).
const MAX_REPOS: usize = 500;

/* ── Opérations ───────────────────────────────────────────────────────────── */

impl SourcesStore {
    pub fn deploy_rules(&self) -> Vec<DeployRule> {
        self.config().rules
    }

    /// Enregistre la règle d'une source pour un espace (remplace la précédente) ; une
    /// règle vide est retirée. Les exceptions vides sont oubliées.
    pub fn set_deploy_rule(&self, rule: DeployRule) -> Result<Vec<DeployRule>> {
        let mut rule = rule;
        rule.repos.retain(|_, e| !e.is_empty());
        rule.skill_targets
            .retain(|t| matches!(t, RepoTarget::Claude | RepoTarget::Copilot));
        let config = self.save_config(|c| {
            c.rules
                .retain(|r| !(r.source_id == rule.source_id && r.root == rule.root));
            if !rule.is_empty() {
                c.rules.push(rule);
            }
        })?;
        Ok(config.rules)
    }

    /// Compare ce qui est voulu dans chaque dépôt à son manifeste, pour une source.
    /// Lecture seule : rien n'est écrit.
    pub fn deploy_plan(&self, source_id: &str, requests: &[PlanRequest]) -> Vec<RepoPlan> {
        requests
            .iter()
            .take(MAX_REPOS)
            .map(|r| {
                plan_repo(source_id, r).unwrap_or_else(|e| RepoPlan {
                    path: r.path.clone(),
                    error: Some(e),
                    ..RepoPlan::default()
                })
            })
            .collect()
    }

    /// Applique un plan : retraits puis ajouts, dépôt par dépôt, sous un seul verrou. Une
    /// opération qui échoue n'arrête pas les autres (notée dans le résultat).
    pub fn apply_deploy_plan(&self, plans: &[RepoPlan]) -> Result<Vec<RepoApplyResult>> {
        let _op = self.lock_op()?;
        let mut out = Vec::new();
        for plan in plans.iter().take(MAX_REPOS) {
            if plan.error.is_some() {
                continue;
            }
            let mut result = RepoApplyResult {
                path: plan.path.clone(),
                ..RepoApplyResult::default()
            };
            for key in &plan.remove {
                match self.remove_locked(&plan.path, key) {
                    Ok(()) => result.removed += 1,
                    Err(error) => result.failures.push(PlanFailure {
                        item: key.item.clone(),
                        error,
                    }),
                }
            }
            for input in &plan.add {
                match self.deploy_locked(&plan.path, input, true) {
                    Ok(()) => result.added += 1,
                    Err(error) => result.failures.push(PlanFailure {
                        item: input.key.item.clone(),
                        error,
                    }),
                }
            }
            log::info!(
                "déploiements de {} : {} ajout(s), {} retrait(s), {} échec(s)",
                plan.path,
                result.added,
                result.removed,
                result.failures.len()
            );
            out.push(result);
        }
        Ok(out)
    }

    /// Oublie les règles d'une source retirée.
    pub(crate) fn forget_rules(&self, source_id: &str) -> Result<()> {
        self.save_config(|c| c.rules.retain(|r| r.source_id != source_id))?;
        Ok(())
    }
}

fn plan_repo(source_id: &str, request: &PlanRequest) -> Result<RepoPlan> {
    let repo = open(&request.path)?;
    let root = workdir(&repo)?;
    let manifest = read_manifest(&repo);
    let present: BTreeSet<&RepoDeploymentKey> =
        manifest.deployments.iter().map(|d| &d.key).collect();
    let mut plan = RepoPlan {
        path: request.path.clone(),
        ..RepoPlan::default()
    };
    let mut wanted = BTreeSet::new();
    for input in request
        .wanted
        .iter()
        .filter(|i| i.key.source_id == source_id)
    {
        if !wanted.insert(&input.key) {
            continue;
        }
        if present.contains(&input.key) {
            plan.unchanged += 1;
        } else {
            plan.add.push(input.clone());
        }
    }
    for d in manifest
        .deployments
        .iter()
        .filter(|d| d.by_rule && d.key.source_id == source_id && !wanted.contains(&d.key))
    {
        // Lien, jonction ou hooks locaux : rien d'écrit dans le dépôt, retrait sans risque.
        let writes =
            d.link.is_none() && !(d.key.kind == RepoItemKind::Hooks && d.mode == RepoMode::Local);
        let changed = if writes {
            modified_files(&root, d).unwrap_or_else(|_| vec![d.path.clone()])
        } else {
            Vec::new()
        };
        // Un bloc modifié ne peut pas être retiré ; un fichier modifié resterait en place :
        // dans les deux cas, on le laisse (à régler depuis la page du dépôt).
        if changed.is_empty() {
            plan.remove.push(d.key.clone());
        } else {
            plan.kept.push(PlanKept {
                key: d.key.clone(),
                files: changed,
            });
        }
    }
    Ok(plan)
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

#[cfg(test)]
mod tests {
    use super::*;

    fn item(kind: RepoItemKind, name: &str) -> RuleItem {
        RuleItem {
            kind,
            item: name.into(),
        }
    }

    #[test]
    fn regle_vide_et_exceptions_vides() {
        let mut rule = DeployRule {
            source_id: "s".into(),
            root: "/ws".into(),
            items: Vec::new(),
            skill_targets: default_skill_targets(),
            instruction_target: default_instruction_target(),
            mode: default_mode(),
            repos: BTreeMap::from([("/ws/a".into(), RepoException::default())]),
        };
        assert!(rule.is_empty());
        rule.repos.insert(
            "/ws/b".into(),
            RepoException {
                excluded: true,
                ..RepoException::default()
            },
        );
        assert!(!rule.is_empty());
        rule.repos.clear();
        rule.items.push(item(RepoItemKind::Skill, "revue"));
        assert!(!rule.is_empty());
    }

    #[test]
    fn regle_lue_avec_valeurs_par_defaut() {
        let rule: DeployRule = serde_json::from_str(r#"{"sourceId":"s","root":"/ws"}"#).unwrap();
        assert_eq!(rule.skill_targets, vec![RepoTarget::Claude]);
        assert_eq!(rule.instruction_target, RepoTarget::AgentsMd);
        assert_eq!(rule.mode, RepoMode::Shared);
        let json = serde_json::to_string(&item(RepoItemKind::Instruction, "x")).unwrap();
        assert_eq!(json, r#"{"kind":"instruction","item":"x"}"#);
    }
}
