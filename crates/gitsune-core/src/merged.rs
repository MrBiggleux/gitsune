//! Une branche est-elle déjà fusionnée dans une autre ? Au sens de Git (ancêtre), mais
//! aussi après une fusion par **squash** (un seul commit qui apporte toutes ses
//! modifications) ou par **rebase** (ses commits recopiés un à un) : ces deux cas, courants
//! pour les pull requests, laissent la branche « non fusionnée » pour Git alors que son
//! contenu est déjà dans la branche principale.
//!
//! Méthode (celle de `git cherry` et de `git-delete-squashed`) : comparer les empreintes de
//! modifications (`patch-id`, indépendantes des numéros de ligne et des métadonnées) des
//! commits de la branche à celles des commits arrivés dans la branche principale depuis
//! leur ancêtre commun ; à défaut, vérifier qu'une fusion à trois voies ne changerait rien.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;

use git2::{Commit, Oid, Repository};
use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::repo::open;

/// Commits de la branche examinés au plus (au-delà : non fusionnée, avec ce nombre).
const MAX_BRANCH_COMMITS: usize = 500;
/// Commits de la branche principale parcourus au plus depuis l'ancêtre commun.
const MAX_INTO_COMMITS: usize = 5000;

/// Façon dont une branche a été fusionnée (ou non).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum MergeStatus {
    /// Ancêtre de la branche principale (fusion classique ou avance rapide).
    Merged,
    /// Toutes ses modifications arrivées d'un coup (squash), ou déjà présentes.
    Squashed,
    /// Ses commits recopiés un à un (rebase, cherry-pick).
    Rebased,
    /// Des modifications de la branche manquent dans la branche principale.
    NotMerged,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MergeState {
    pub status: MergeStatus,
    /// Commits de la branche dont les modifications sont introuvables (non fusionnée).
    pub unmerged_commits: usize,
    /// Commit de la branche principale qui apporte le squash, s'il est identifié.
    pub matching_commit: Option<String>,
}

impl MergeState {
    fn new(status: MergeStatus) -> Self {
        Self {
            status,
            unmerged_commits: 0,
            matching_commit: None,
        }
    }
}

/// État de fusion d'une branche, pour une liste (une seule ouverture du dépôt).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchMergeState {
    pub branch: String,
    pub state: MergeState,
}

fn commit_of<'r>(repo: &'r Repository, name: &str) -> Result<Commit<'r>> {
    Ok(repo.revparse_single(name)?.peel_to_commit()?)
}

/// Empreinte des modifications d'un commit par rapport à son premier parent (`None` :
/// commit de fusion, ou aucun changement). `paths` reçoit les fichiers touchés.
fn commit_patch_id(
    repo: &Repository,
    commit: &Commit,
    paths: Option<&mut HashSet<PathBuf>>,
) -> Option<Oid> {
    if commit.parent_count() > 1 {
        return None;
    }
    let parent = commit.parent(0).ok().and_then(|p| p.tree().ok());
    let tree = commit.tree().ok()?;
    let diff = repo
        .diff_tree_to_tree(parent.as_ref(), Some(&tree), None)
        .ok()?;
    if diff.deltas().len() == 0 {
        return None;
    }
    if let Some(paths) = paths {
        for delta in diff.deltas() {
            paths.extend(delta.old_file().path().map(PathBuf::from));
            paths.extend(delta.new_file().path().map(PathBuf::from));
        }
    }
    diff.patchid(None).ok()
}

/// Le commit (par rapport à son premier parent) touche-t-il l'un de ces fichiers ? Quelques
/// lectures d'arbre, bien moins coûteuses qu'un diff : un commit qui ne touche aucun
/// fichier de la branche ne peut pas en reprendre les modifications.
fn touches(commit: &Commit, paths: &HashSet<PathBuf>) -> bool {
    let (Ok(tree), Some(parent)) = (commit.tree(), commit.parent(0).ok()) else {
        return true;
    };
    let Ok(parent) = parent.tree() else {
        return true;
    };
    paths.iter().any(|path| {
        let now = tree.get_path(path).ok().map(|e| e.id());
        let before = parent.get_path(path).ok().map(|e| e.id());
        now != before
    })
}

/// Commits atteignables depuis `tip` jusqu'à l'ancêtre commun `hide` (exclu), du plus
/// récent au plus ancien, au plus `limit` (`true` : liste tronquée). Parcours borné : un
/// `revwalk` trié ou avec `hide` lit tout l'intervalle avant de rendre un commit, quelle
/// que soit la limite. On s'arrête à l'ancêtre commun, et un jour avant sa date (dates
/// de commit approximatives d'un poste à l'autre).
fn commits_between(
    repo: &Repository,
    tip: Oid,
    hide: Option<Oid>,
    limit: usize,
) -> Result<(Vec<Oid>, bool)> {
    use std::collections::BinaryHeap;
    let floor = match hide {
        Some(h) => Some(repo.find_commit(h)?.time().seconds() - 86_400),
        None => None,
    };
    let mut heap: BinaryHeap<(i64, Oid)> = BinaryHeap::new();
    let mut seen: HashSet<Oid> = HashSet::new();
    seen.insert(tip);
    heap.push((repo.find_commit(tip)?.time().seconds(), tip));
    let mut out = Vec::new();
    while let Some((time, id)) = heap.pop() {
        if Some(id) == hide || floor.is_some_and(|f| time < f) {
            continue;
        }
        if out.len() >= limit {
            return Ok((out, true));
        }
        let commit = repo.find_commit(id)?;
        for parent in commit.parent_ids() {
            if seen.insert(parent) {
                if let Ok(p) = repo.find_commit(parent) {
                    heap.push((p.time().seconds(), parent));
                }
            }
        }
        out.push(id);
    }
    Ok((out, false))
}

/// Empreintes déjà calculées des commits de la branche principale : d'une branche à
/// l'autre d'un même lot, la plupart sont les mêmes.
type PatchIds = HashMap<Oid, Option<Oid>>;

/// État de fusion de `branch` dans `into` (noms de branches, références ou commits).
pub fn merge_state_in(repo: &Repository, branch: &str, into: &str) -> Result<MergeState> {
    merge_state_cached(repo, branch, into, &mut PatchIds::new())
}

fn merge_state_cached(
    repo: &Repository,
    branch: &str,
    into: &str,
    patch_ids: &mut PatchIds,
) -> Result<MergeState> {
    let tip = commit_of(repo, branch)?;
    let target = commit_of(repo, into)?;
    // Réponse déterminée par les deux commits seuls : gardée (après un fetch, seules les
    // branches qui ont bougé sont recalculées).
    let key = (tip.id(), target.id());
    if let Some(state) = STATES
        .lock()
        .ok()
        .and_then(|cache| cache.as_ref()?.get(&key).cloned())
    {
        return Ok(state);
    }
    let state = compute_merge_state(repo, &tip, &target, patch_ids)?;
    if let Ok(mut cache) = STATES.lock() {
        let cache = cache.get_or_insert_with(HashMap::new);
        if cache.len() >= STATES_MAX {
            cache.clear();
        }
        cache.insert(key, state.clone());
    }
    Ok(state)
}

/// États déjà calculés, par (sommet de la branche, sommet de la cible).
static STATES: Mutex<Option<HashMap<(Oid, Oid), MergeState>>> = Mutex::new(None);
const STATES_MAX: usize = 20_000;

fn compute_merge_state(
    repo: &Repository,
    tip: &Commit<'_>,
    target: &Commit<'_>,
    patch_ids: &mut PatchIds,
) -> Result<MergeState> {
    // Un seul calcul d'ancêtre commun : la branche est fusionnée s'il est son sommet.
    let base = repo.merge_base(tip.id(), target.id()).ok();
    if tip.id() == target.id() || base == Some(tip.id()) {
        return Ok(MergeState::new(MergeStatus::Merged));
    }

    // Commits propres à la branche (hors fusions de la branche principale dans la branche).
    let (own, truncated) = commits_between(repo, tip.id(), base, MAX_BRANCH_COMMITS)?;
    let not_merged = |count: usize| MergeState {
        status: MergeStatus::NotMerged,
        unmerged_commits: count,
        matching_commit: None,
    };
    if truncated || base.is_none() {
        return Ok(not_merged(own.len()));
    }
    let base = base.expect("ancêtre commun vérifié");
    let mut wanted: Vec<(Oid, Oid)> = Vec::new();
    let mut paths = HashSet::new();
    for id in &own {
        let commit = repo.find_commit(*id)?;
        if let Some(pid) = commit_patch_id(repo, &commit, Some(&mut paths)) {
            wanted.push((*id, pid));
        }
    }
    // Squash : les modifications de toute la branche, depuis l'ancêtre commun.
    let squash = {
        let diff = repo.diff_tree_to_tree(
            Some(&repo.find_commit(base)?.tree()?),
            Some(&tip.tree()?),
            None,
        )?;
        if diff.deltas().len() == 0 {
            // La branche ne change rien au final : rien ne serait perdu.
            return Ok(MergeState::new(MergeStatus::Squashed));
        }
        for delta in diff.deltas() {
            paths.extend(delta.new_file().path().map(PathBuf::from));
        }
        diff.patchid(None).ok()
    };

    // Branche principale depuis l'ancêtre commun, du plus récent au plus ancien : le commit
    // de squash est en général récent, la recherche s'arrête dès qu'il est trouvé.
    let mut missing: HashSet<Oid> = wanted.iter().map(|(_, pid)| *pid).collect();
    let (arrived, _) = commits_between(repo, target.id(), Some(base), MAX_INTO_COMMITS)?;
    for id in arrived {
        let commit = repo.find_commit(id)?;
        if commit.parent_count() > 1 || !touches(&commit, &paths) {
            continue;
        }
        let pid = *patch_ids
            .entry(id)
            .or_insert_with(|| commit_patch_id(repo, &commit, None));
        let Some(pid) = pid else {
            continue;
        };
        if squash == Some(pid) {
            return Ok(MergeState {
                status: MergeStatus::Squashed,
                unmerged_commits: 0,
                matching_commit: Some(id.to_string()),
            });
        }
        missing.remove(&pid);
        if missing.is_empty() && !wanted.is_empty() {
            return Ok(MergeState::new(MergeStatus::Rebased));
        }
    }

    // Repli : modifications déjà présentes, mais réparties ou retouchées (squash édité,
    // conflit résolu à la fusion…). Une fusion à trois voies ne changerait rien.
    let merged = repo.merge_trees(
        &repo.find_commit(base)?.tree()?,
        &target.tree()?,
        &tip.tree()?,
        None,
    )?;
    // Comparaison sans écrire d'arbre dans le dépôt de l'utilisateur.
    if !merged.has_conflicts()
        && repo
            .diff_tree_to_index(Some(&target.tree()?), Some(&merged), None)?
            .deltas()
            .len()
            == 0
    {
        return Ok(MergeState::new(MergeStatus::Squashed));
    }
    let count = wanted
        .iter()
        .filter(|(_, pid)| missing.contains(pid))
        .count()
        .max(1);
    Ok(not_merged(count))
}

/// États de fusion de plusieurs branches dans `into` ; une branche illisible est ignorée.
/// Les branches sont réparties entre quelques fils (chacun son ouverture du dépôt et ses
/// empreintes mémorisées) : des centaines de branches distantes restent raisonnables.
pub fn merge_states(path: &str, branches: &[String], into: &str) -> Result<Vec<BranchMergeState>> {
    open(path)?;
    let workers = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(1, 8)
        .min(branches.len().div_ceil(8).max(1));
    let chunk = branches.len().div_ceil(workers).max(1);
    let part = |names: &[String]| -> Vec<BranchMergeState> {
        let Ok(repo) = open(path) else {
            return Vec::new();
        };
        let mut patch_ids = PatchIds::new();
        names
            .iter()
            .filter_map(|branch| {
                merge_state_cached(&repo, branch, into, &mut patch_ids)
                    .ok()
                    .map(|state| BranchMergeState {
                        branch: branch.clone(),
                        state,
                    })
            })
            .collect()
    };
    Ok(std::thread::scope(|scope| {
        let handles: Vec<_> = branches
            .chunks(chunk)
            .map(|names| scope.spawn(move || part(names)))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use git2::{Signature, Time};
    use std::path::Path;

    /// Dépôt temporaire avec des commits datés (ordre déterministe).
    struct Depot {
        _dir: tempfile::TempDir,
        repo: Repository,
        time: std::cell::Cell<i64>,
    }

    impl Depot {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let repo = Repository::init(dir.path()).unwrap();
            Self {
                _dir: dir,
                repo,
                time: std::cell::Cell::new(1_700_000_000),
            }
        }

        fn path(&self) -> &Path {
            self.repo.workdir().unwrap()
        }

        fn sig(&self) -> Signature<'static> {
            self.time.set(self.time.get() + 60);
            Signature::new("Moi", "moi@example.com", &Time::new(self.time.get(), 0)).unwrap()
        }

        /// Commit sur `branch` (créée depuis `from` si absente) avec ces fichiers.
        fn commit(
            &self,
            branch: &str,
            from: Option<&str>,
            files: &[(&str, &str)],
            msg: &str,
        ) -> Oid {
            let refname = format!("refs/heads/{branch}");
            let parent = self
                .repo
                .revparse_single(&refname)
                .ok()
                .or_else(|| from.and_then(|f| self.repo.revparse_single(f).ok()))
                .map(|o| o.peel_to_commit().unwrap());
            let mut index = git2::Index::new().unwrap();
            if let Some(p) = &parent {
                index.read_tree(&p.tree().unwrap()).unwrap();
            }
            for (name, content) in files {
                let blob = self.repo.blob(content.as_bytes()).unwrap();
                index
                    .add(&git2::IndexEntry {
                        ctime: git2::IndexTime::new(0, 0),
                        mtime: git2::IndexTime::new(0, 0),
                        dev: 0,
                        ino: 0,
                        mode: 0o100644,
                        uid: 0,
                        gid: 0,
                        file_size: content.len() as u32,
                        id: blob,
                        flags: name.len() as u16,
                        flags_extended: 0,
                        path: name.as_bytes().to_vec(),
                    })
                    .unwrap();
            }
            let tree = self
                .repo
                .find_tree(index.write_tree_to(&self.repo).unwrap())
                .unwrap();
            let sig = self.sig();
            let parents: Vec<&Commit> = parent.iter().collect();
            self.repo
                .commit(Some(&refname), &sig, &sig, msg, &tree, &parents)
                .unwrap()
        }

        /// Commit de fusion de `from` dans `branch`, avec l'arbre de `from` (sans conflit ici).
        fn merge(&self, branch: &str, from: &str) -> Oid {
            let ours = self
                .repo
                .revparse_single(branch)
                .unwrap()
                .peel_to_commit()
                .unwrap();
            let theirs = self
                .repo
                .revparse_single(from)
                .unwrap()
                .peel_to_commit()
                .unwrap();
            let mut index = self.repo.merge_commits(&ours, &theirs, None).unwrap();
            let tree = self
                .repo
                .find_tree(index.write_tree_to(&self.repo).unwrap())
                .unwrap();
            let sig = self.sig();
            self.repo
                .commit(
                    Some(&format!("refs/heads/{branch}")),
                    &sig,
                    &sig,
                    "fusion",
                    &tree,
                    &[&ours, &theirs],
                )
                .unwrap()
        }

        fn state(&self, branch: &str, into: &str) -> MergeState {
            merge_state_in(&self.repo, branch, into).unwrap()
        }
    }

    /// `main` avec un premier commit, puis `fonction` partie de là avec deux commits.
    fn depot_avec_branche() -> Depot {
        let d = Depot::new();
        d.commit("main", None, &[("a.txt", "un\n")], "départ");
        d.commit("fonction", Some("main"), &[("b.txt", "bé\n")], "b");
        d.commit("fonction", None, &[("c.txt", "cé\n")], "c");
        d
    }

    #[test]
    fn fusion_classique_et_avance_rapide() {
        let d = depot_avec_branche();
        d.commit("main", None, &[("autre.txt", "x\n")], "ailleurs");
        d.merge("main", "fonction");
        assert_eq!(d.state("fonction", "main").status, MergeStatus::Merged);

        let d = depot_avec_branche();
        // Avance rapide : main pointe sur la branche.
        let tip = d.repo.revparse_single("fonction").unwrap().id();
        d.repo.reference("refs/heads/main", tip, true, "").unwrap();
        assert_eq!(d.state("fonction", "main").status, MergeStatus::Merged);
    }

    #[test]
    fn fusion_par_squash_reconnue() {
        let d = depot_avec_branche();
        let squash = d.commit(
            "main",
            None,
            &[("b.txt", "bé\n"), ("c.txt", "cé\n")],
            "squash",
        );
        let state = d.state("fonction", "main");
        assert_eq!(state.status, MergeStatus::Squashed);
        assert_eq!(state.matching_commit, Some(squash.to_string()));
        assert_eq!(state.unmerged_commits, 0);
    }

    #[test]
    fn squash_puis_autres_commits_sur_la_principale() {
        let d = depot_avec_branche();
        let squash = d.commit(
            "main",
            None,
            &[("b.txt", "bé\n"), ("c.txt", "cé\n")],
            "squash",
        );
        d.commit("main", None, &[("d.txt", "dé\n")], "suite");
        d.commit("main", None, &[("a.txt", "un\ndeux\n")], "encore");
        let state = d.state("fonction", "main");
        assert_eq!(state.status, MergeStatus::Squashed);
        assert_eq!(state.matching_commit, Some(squash.to_string()));
    }

    #[test]
    fn fusion_par_rebase_reconnue() {
        let d = depot_avec_branche();
        d.commit("main", None, &[("autre.txt", "x\n")], "ailleurs");
        // Les deux commits recopiés un à un sur main (rebase merge).
        d.commit("main", None, &[("b.txt", "bé\n")], "b (rebasé)");
        d.commit("main", None, &[("c.txt", "cé\n")], "c (rebasé)");
        let state = d.state("fonction", "main");
        assert_eq!(state.status, MergeStatus::Rebased);
    }

    #[test]
    fn fusion_partielle_compte_les_commits_manquants() {
        let d = depot_avec_branche();
        d.commit("main", None, &[("autre.txt", "x\n")], "ailleurs");
        // Seul le premier commit a été repris.
        d.commit("main", None, &[("b.txt", "bé\n")], "b (repris)");
        let state = d.state("fonction", "main");
        assert_eq!(state.status, MergeStatus::NotMerged);
        assert_eq!(state.unmerged_commits, 1);
    }

    #[test]
    fn branche_sans_rapport() {
        let d = depot_avec_branche();
        d.commit("main", None, &[("autre.txt", "x\n")], "ailleurs");
        let state = d.state("fonction", "main");
        assert_eq!(state.status, MergeStatus::NotMerged);
        assert_eq!(state.unmerged_commits, 2);
        // Historique disjoint : aucun ancêtre commun.
        d.commit("orpheline", None, &[("z.txt", "z\n")], "seule");
        let state = d.state("orpheline", "main");
        assert_eq!(state.status, MergeStatus::NotMerged);
        assert_eq!(state.unmerged_commits, 1);
    }

    #[test]
    fn plusieurs_branches_d_un_coup() {
        let d = depot_avec_branche();
        d.commit(
            "main",
            None,
            &[("b.txt", "bé\n"), ("c.txt", "cé\n")],
            "squash",
        );
        d.commit("autre", Some("main"), &[("e.txt", "e\n")], "e");
        let path = d.path().to_string_lossy().to_string();
        let states = merge_states(
            &path,
            &["fonction".into(), "autre".into(), "absente".into()],
            "main",
        )
        .unwrap();
        assert_eq!(states.len(), 2);
        assert_eq!(states[0].state.status, MergeStatus::Squashed);
        assert_eq!(states[1].state.status, MergeStatus::NotMerged);
    }

    #[test]
    fn branches_distantes_en_lot_parallele() {
        let d = Depot::new();
        d.commit("main", None, &[("a.txt", "un\n")], "départ");
        let names: Vec<String> = (0..24).map(|i| format!("origin/b{i}")).collect();
        for i in 0..24 {
            let file = format!("f{i}.txt");
            let tip = d.commit(&format!("b{i}"), Some("main"), &[(&file, "x\n")], "travail");
            d.repo
                .reference(&format!("refs/remotes/origin/b{i}"), tip, true, "")
                .unwrap();
        }
        // Une branche sur deux reprise par squash sur main.
        for i in (0..24).step_by(2) {
            d.commit("main", None, &[(&format!("f{i}.txt"), "x\n")], "squash");
        }
        let path = d.path().to_string_lossy().to_string();
        let states = merge_states(&path, &names, "main").unwrap();
        let got: Vec<(String, bool)> = states
            .iter()
            .map(|s| (s.branch.clone(), s.state.status != MergeStatus::NotMerged))
            .collect();
        let expected: Vec<(String, bool)> = names
            .iter()
            .enumerate()
            .map(|(i, n)| (n.clone(), i % 2 == 0))
            .collect();
        assert_eq!(got, expected, "ordre gardé, fusions reconnues");
    }
}
