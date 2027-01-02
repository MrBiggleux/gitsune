//! Tests du moteur sur des dépôts créés à la volée.

use std::path::{Path, PathBuf};

use tempfile::TempDir;

use crate::types::*;
use crate::*;

struct Repo {
    _dir: TempDir,
    path: PathBuf,
}

impl Repo {
    fn new() -> Self {
        crate::isolate_test_config();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("depot");
        repo::init(path.to_str().unwrap()).unwrap();
        configure(&path);
        Self { _dir: dir, path }
    }

    fn p(&self) -> &str {
        self.path.to_str().unwrap()
    }

    fn write(&self, file: &str, content: &str) {
        let full = self.path.join(file);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, content).unwrap();
    }

    fn read(&self, file: &str) -> String {
        std::fs::read_to_string(self.path.join(file)).unwrap()
    }

    /// Écrit, indexe et valide ; renvoie l'identifiant du commit.
    fn commit(&self, file: &str, content: &str, message: &str) -> String {
        self.write(file, content);
        index::stage(self.p(), &[file.to_string()]).unwrap();
        index::commit(self.p(), message, false).unwrap()
    }

    fn info(&self) -> RepoInfo {
        repo::info(self.p()).unwrap()
    }
}

fn configure(path: &Path) {
    let repo = git2::Repository::open(path).unwrap();
    let mut config = repo.config().unwrap();
    config.set_str("user.name", "Testeur").unwrap();
    config.set_str("user.email", "testeur@exemple.fr").unwrap();
    // Indépendant de la configuration globale de la machine (signature activée…).
    config.set_bool("commit.gpgsign", false).unwrap();
}

fn all_log(path: &str) -> Vec<CommitSummary> {
    repo::log(
        path,
        &LogOptions {
            skip: 0,
            limit: 1000,
            include_stashes: false,
            branch: None,
            hidden: Vec::new(),
        },
    )
    .unwrap()
    .commits
}

/// Réglages de diff par défaut (3 lignes de contexte).
const D: DiffOptions = DiffOptions {
    context_lines: 3,
    ignore_whitespace: false,
};

fn no_progress() -> impl Fn(Progress) + Sync {
    |_| {}
}

#[test]
fn depot_vide_puis_premier_commit() {
    let r = Repo::new();
    let info = r.info();
    assert!(info.head.unborn);
    assert_eq!(info.head.branch.as_deref(), Some("main"));
    assert_eq!(info.state, RepoState::Clean);
    r.write("a.txt", "a\n");
    assert_eq!(r.info().changes, 1);
    assert!(
        index::commit(r.p(), "vide", false).is_err(),
        "rien d'indexé"
    );
    let id = r.commit("a.txt", "a\n", "Premier");
    let info = r.info();
    assert!(!info.head.unborn);
    assert_eq!(info.head.commit.as_deref(), Some(id.as_str()));
    assert_eq!(index::head_message(r.p()).unwrap(), "Premier");
    index::commit(r.p(), "Premier (corrigé)", true).unwrap();
    assert_eq!(index::head_message(r.p()).unwrap(), "Premier (corrigé)");
    assert_eq!(all_log(r.p()).len(), 1);
}

#[test]
fn historique_graphe_et_pagination() {
    let r = Repo::new();
    let c1 = r.commit("a.txt", "1\n", "c1");
    ops::create_branch(r.p(), "feature", "main", true).unwrap();
    let c2 = r.commit("b.txt", "2\n", "c2");
    ops::checkout(r.p(), "main").unwrap();
    let c3 = r.commit("c.txt", "3\n", "c3");
    let outcome = ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap();
    assert_eq!(outcome, MergeOutcome::Merged);

    let log = all_log(r.p());
    assert_eq!(log.len(), 4);
    let merge = &log[0];
    assert_eq!(merge.parents, vec![c3.clone(), c2.clone()]);
    assert_eq!(merge.summary, "Merge branch 'feature' into main");
    // Ordre topologique : chaque commit avant ses parents.
    let pos = |id: &str| log.iter().position(|c| c.id == id).unwrap();
    assert!(pos(&c2) < pos(&c1) && pos(&c3) < pos(&c1));

    let page = repo::log(
        r.p(),
        &LogOptions {
            skip: 1,
            limit: 2,
            include_stashes: false,
            branch: None,
            hidden: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 2);
    assert!(page.has_more);
    assert_eq!(page.commits[0].id, log[1].id);

    let refs = repo::refs(r.p()).unwrap();
    let main = refs.iter().find(|r| r.shorthand == "main").unwrap();
    assert!(main.is_head && main.kind == RefKind::Local);
    assert_eq!(main.target, merge.id);
    assert!(refs.iter().any(|r| r.shorthand == "feature" && !r.is_head));

    let detail = diff::commit_detail(r.p(), &c2, true).unwrap();
    assert_eq!(detail.files.len(), 1);
    assert_eq!(detail.files[0].path, "b.txt");
    assert_eq!(detail.files[0].status, ChangeStatus::Added);
    assert_eq!(detail.additions, 1);
}

#[test]
fn etat_et_blocs() {
    let r = Repo::new();
    let lines: Vec<String> = (1..=30).map(|i| format!("ligne {i}")).collect();
    r.commit("f.txt", &(lines.join("\n") + "\n"), "base");
    let mut changed = lines.clone();
    changed[1] = "DEUX".into();
    changed[27] = "VINGT-HUIT".into();
    r.write("f.txt", &(changed.join("\n") + "\n"));
    r.write("nouveau.txt", "x\n");

    let status = diff::status(r.p(), true).unwrap();
    assert_eq!(status.staged.len(), 0);
    assert_eq!(status.unstaged.len(), 2);
    let f = status.unstaged.iter().find(|c| c.path == "f.txt").unwrap();
    assert_eq!((f.additions, f.deletions), (2, 2));
    assert!(status
        .unstaged
        .iter()
        .any(|c| c.path == "nouveau.txt" && c.status == ChangeStatus::Untracked));

    let target = |staged| DiffTarget::Workdir {
        path: "f.txt".into(),
        staged,
    };
    let d = diff::diff(r.p(), &target(false), &D).unwrap();
    assert_eq!(d.hunks.len(), 2);
    assert!(d.hunks[1]
        .lines
        .iter()
        .any(|l| l.kind == DiffLineKind::Add && l.text == "VINGT-HUIT"));

    // Indexe le second bloc seulement.
    index::stage_hunk(r.p(), "f.txt", 1, false, &D).unwrap();
    let staged = diff::diff(r.p(), &target(true), &D).unwrap();
    assert_eq!(staged.hunks.len(), 1);
    assert!(staged.hunks[0].lines.iter().any(|l| l.text == "VINGT-HUIT"));
    let unstaged = diff::diff(r.p(), &target(false), &D).unwrap();
    assert_eq!(unstaged.hunks.len(), 1);
    assert!(unstaged.hunks[0].lines.iter().any(|l| l.text == "DEUX"));

    // Désindexe ce bloc : tout redevient non indexé.
    index::stage_hunk(r.p(), "f.txt", 0, true, &D).unwrap();
    assert_eq!(diff::diff(r.p(), &target(true), &D).unwrap().hunks.len(), 0);
    assert_eq!(
        diff::diff(r.p(), &target(false), &D).unwrap().hunks.len(),
        2
    );

    // Abandonne le premier bloc dans la copie de travail.
    index::discard_hunk(r.p(), "f.txt", 0, &D).unwrap();
    let text = r.read("f.txt");
    assert!(!text.contains("DEUX") && text.contains("VINGT-HUIT"));

    // Fichiers entiers.
    index::stage(r.p(), &["f.txt".into(), "nouveau.txt".into()]).unwrap();
    let status = diff::status(r.p(), true).unwrap();
    assert_eq!(status.staged.len(), 2);
    index::unstage(r.p(), &["f.txt".into()]).unwrap();
    let status = diff::status(r.p(), true).unwrap();
    assert_eq!(status.staged.len(), 1);
    index::discard(r.p(), &["f.txt".into()]).unwrap();
    assert_eq!(r.read("f.txt"), lines.join("\n") + "\n");
    index::unstage(r.p(), &["nouveau.txt".into()]).unwrap();
    index::discard(r.p(), &["nouveau.txt".into()]).unwrap();
    assert!(!r.path.join("nouveau.txt").exists());
    assert_eq!(r.info().changes, 0);
}

/// Deux branches qui modifient la même ligne.
fn conflicting(r: &Repo) {
    r.commit("f.txt", "a\nb\nc\n", "base");
    ops::create_branch(r.p(), "feature", "main", true).unwrap();
    r.commit("f.txt", "a\nFEATURE\nc\n", "feature");
    ops::checkout(r.p(), "main").unwrap();
    r.commit("f.txt", "a\nMAIN\nc\n", "main");
}

/// Outil de fusion externe : un « outil » qui recopie la version de l'autre branche.
#[cfg(unix)]
#[test]
fn outil_de_fusion_externe() {
    let r = Repo::new();
    conflicting(&r);
    ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap();
    let copy_remote = merge_tool::MergeTool {
        path: "/bin/sh".into(),
        args: r#"-c 'cp "$1" "$2"' outil "$REMOTE" "$MERGED""#.into(),
    };
    let result = merge_tool::run_merge_tool(r.p(), "f.txt", &copy_remote).unwrap();
    assert!(result.changed && !result.markers);
    assert_eq!(r.read("f.txt"), "a\nFEATURE\nc\n");

    // Outil fermé sans rien enregistrer : fichier inchangé.
    let noop = merge_tool::MergeTool {
        path: "/bin/sh".into(),
        args: "-c true".into(),
    };
    let result = merge_tool::run_merge_tool(r.p(), "f.txt", &noop).unwrap();
    assert!(!result.changed);
    // Fichier qui n'est pas en conflit : refusé.
    assert!(merge_tool::run_merge_tool(r.p(), "autre.txt", &noop).is_err());
}

#[test]
fn fusion_avance_rapide() {
    let r = Repo::new();
    r.commit("f.txt", "1\n", "c1");
    ops::create_branch(r.p(), "feature", "main", true).unwrap();
    let c2 = r.commit("f.txt", "2\n", "c2");
    ops::checkout(r.p(), "main").unwrap();
    assert_eq!(
        ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap(),
        MergeOutcome::FastForward
    );
    assert_eq!(r.info().head.commit.as_deref(), Some(c2.as_str()));
    assert_eq!(r.read("f.txt"), "2\n");
    assert_eq!(
        ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap(),
        MergeOutcome::UpToDate
    );
}

#[test]
fn fusion_avec_conflit_resolution_et_suite() {
    let r = Repo::new();
    conflicting(&r);
    let outcome = ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap();
    assert_eq!(outcome, MergeOutcome::Conflicts);
    let info = r.info();
    assert_eq!(info.state, RepoState::Merge);
    assert_eq!(info.conflicts, 1);

    let files = conflicts::conflicts(r.p()).unwrap();
    assert_eq!(files.len(), 1);
    let f = &files[0];
    assert_eq!(f.path, "f.txt");
    assert_eq!(f.base.as_deref(), Some("a\nb\nc\n"));
    assert_eq!(f.ours.as_deref(), Some("a\nMAIN\nc\n"));
    assert_eq!(f.theirs.as_deref(), Some("a\nFEATURE\nc\n"));
    assert!(f.current.contains("<<<<<<<") && f.current.contains(">>>>>>>"));
    assert_eq!(f.ours_label, "main");
    assert_eq!(f.theirs_label, "feature");
    assert_eq!(diff::status(r.p(), true).unwrap().conflicted.len(), 1);

    assert!(
        ops::continue_operation(r.p(), None).is_err(),
        "conflit non résolu"
    );
    conflicts::resolve_conflict(r.p(), "f.txt", "a\nMAIN+FEATURE\nc\n").unwrap();
    assert_eq!(r.info().conflicts, 0);
    assert_eq!(
        ops::continue_operation(r.p(), None).unwrap(),
        RebaseOutcome::Done
    );
    let info = r.info();
    assert_eq!(info.state, RepoState::Clean);
    let head = &all_log(r.p())[0];
    assert_eq!(head.parents.len(), 2);
    assert_eq!(head.summary, "Merge branch 'feature' into main");
}

#[test]
fn fusion_annulee_et_resolution_par_cote() {
    let r = Repo::new();
    conflicting(&r);
    ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap();
    ops::abort_operation(r.p()).unwrap();
    assert_eq!(r.info().state, RepoState::Clean);
    assert_eq!(r.read("f.txt"), "a\nMAIN\nc\n");

    ops::merge(r.p(), "feature", &MergeOptions::default()).unwrap();
    conflicts::resolve_with(r.p(), "f.txt", "theirs").unwrap();
    assert_eq!(r.read("f.txt"), "a\nFEATURE\nc\n");
    ops::continue_operation(r.p(), Some("Fusion manuelle")).unwrap();
    assert_eq!(all_log(r.p())[0].summary, "Fusion manuelle");
}

#[test]
fn rebase_simple_et_avec_conflit() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    ops::create_branch(r.p(), "feature", "main", true).unwrap();
    r.commit("b.txt", "b\n", "feature 1");
    r.commit("b.txt", "bb\n", "feature 2");
    ops::checkout(r.p(), "main").unwrap();
    let m = r.commit("c.txt", "c\n", "main");
    ops::checkout(r.p(), "feature").unwrap();
    assert_eq!(ops::rebase(r.p(), "main").unwrap(), RebaseOutcome::Done);
    let log = all_log(r.p());
    assert_eq!(log[0].summary, "feature 2");
    assert_eq!(log[1].summary, "feature 1");
    assert_eq!(log[1].parents, vec![m]);
    assert_eq!(r.info().head.branch.as_deref(), Some("feature"));
    assert_eq!(ops::rebase(r.p(), "main").unwrap(), RebaseOutcome::UpToDate);

    // Conflit : abandon, puis résolution et suite.
    let r = Repo::new();
    conflicting(&r);
    ops::checkout(r.p(), "feature").unwrap();
    let before = r.info().head.commit;
    assert_eq!(
        ops::rebase(r.p(), "main").unwrap(),
        RebaseOutcome::Conflicts
    );
    assert_eq!(r.info().state, RepoState::Rebase);
    let files = conflicts::conflicts(r.p()).unwrap();
    assert_eq!(files[0].ours_label, "main");
    assert_eq!(files[0].theirs_label, "feature");
    ops::abort_operation(r.p()).unwrap();
    let info = r.info();
    assert_eq!(info.state, RepoState::Clean);
    assert_eq!(info.head.commit, before);
    assert_eq!(info.head.branch.as_deref(), Some("feature"));

    assert_eq!(
        ops::rebase(r.p(), "main").unwrap(),
        RebaseOutcome::Conflicts
    );
    conflicts::resolve_conflict(r.p(), "f.txt", "a\nMAIN\nFEATURE\nc\n").unwrap();
    assert_eq!(
        ops::continue_operation(r.p(), None).unwrap(),
        RebaseOutcome::Done
    );
    let info = r.info();
    assert_eq!(info.state, RepoState::Clean);
    assert_eq!(info.head.branch.as_deref(), Some("feature"));
    let log = all_log(r.p());
    assert_eq!(log[0].summary, "feature");
    assert_eq!(log[1].summary, "main");
    assert_eq!(r.read("f.txt"), "a\nMAIN\nFEATURE\nc\n");
}

#[test]
fn cherry_pick_revert_reset_tags() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    ops::create_branch(r.p(), "feature", "main", true).unwrap();
    let pick = r.commit("b.txt", "b\n", "à reprendre");
    ops::checkout(r.p(), "main").unwrap();
    assert_eq!(
        ops::cherry_pick(r.p(), &pick).unwrap(),
        MergeOutcome::Merged
    );
    assert_eq!(r.read("b.txt"), "b\n");
    let log = all_log(r.p());
    let head = log
        .iter()
        .find(|c| c.id == r.info().head.commit.clone().unwrap())
        .unwrap();
    assert_eq!(head.summary, "à reprendre");
    assert_eq!(r.info().state, RepoState::Clean);

    assert_eq!(ops::revert(r.p(), &head.id).unwrap(), MergeOutcome::Merged);
    assert!(!r.path.join("b.txt").exists());
    assert_eq!(
        index::head_message(r.p()).unwrap().lines().next(),
        Some("Revert \"à reprendre\"")
    );

    ops::create_tag(r.p(), "v1.0", "HEAD", Some("Version 1")).unwrap();
    ops::create_tag(r.p(), "leger", "main", None).unwrap();
    let refs = repo::refs(r.p()).unwrap();
    let tag = refs.iter().find(|r| r.shorthand == "v1.0").unwrap();
    assert_eq!(tag.kind, RefKind::Tag);
    assert_eq!(Some(tag.target.clone()), r.info().head.commit);
    ops::delete_tag(r.p(), "leger").unwrap();
    assert!(!repo::refs(r.p())
        .unwrap()
        .iter()
        .any(|r| r.shorthand == "leger"));

    let base = all_log(r.p()).last().unwrap().id.clone();
    ops::reset(r.p(), &base, ResetMode::Hard).unwrap();
    assert_eq!(r.info().head.commit, Some(base.clone()));

    // Branches : suppression protégée, renommage, extraction détachée.
    let err = ops::delete_branch(r.p(), "feature", false).unwrap_err();
    assert_eq!(
        (err.code, err.subject.as_deref()),
        (ErrorCode::NotMerged, Some("feature"))
    );
    ops::rename_branch(r.p(), "feature", "feature-2").unwrap();
    ops::delete_branch(r.p(), "feature-2", true).unwrap();
    ops::checkout_commit(r.p(), &base).unwrap();
    assert!(r.info().head.detached);
}

#[test]
fn commits_recents_bornes() {
    let r = Repo::new();
    let ids: Vec<String> = (0..5)
        .map(|i| r.commit("a.txt", &format!("{i}\n"), &format!("c{i}")))
        .collect();
    let git = git2::Repository::open(r.p()).unwrap();
    let head = git2::Oid::from_str(&ids[4]).unwrap();
    // Les plus récents d'abord, au plus `limit`.
    let got: Vec<String> = history::recent_commits(&git, [head], None, 3)
        .iter()
        .map(|c| c.id().to_string())
        .collect();
    assert_eq!(got, [ids[4].clone(), ids[3].clone(), ids[2].clone()]);
    // Rien d'antérieur à `since` (ici : après tous les commits).
    let later = git.find_commit(head).unwrap().time().seconds() + 1;
    assert!(history::recent_commits(&git, [head], Some(later), 10).is_empty());
    // Sommets en double : chaque commit une fois.
    assert_eq!(
        history::recent_commits(&git, [head, head], None, 100).len(),
        5
    );
}

#[test]
fn reference_vers_un_objet_absent() {
    // Dépôt abîmé, clone partiel, fetch interrompu : une branche distante désigne un commit
    // absent de la copie. Le dépôt s'ouvre quand même (branche ignorée), comme avec Git.
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    let ghost = r.path.join(".git/refs/remotes/origin/fantome");
    std::fs::create_dir_all(ghost.parent().unwrap()).unwrap();
    std::fs::write(&ghost, "0123456789abcdef0123456789abcdef01234567\n").unwrap();
    let page = repo::log(
        r.p(),
        &LogOptions {
            skip: 0,
            limit: 100,
            include_stashes: true,
            branch: None,
            hidden: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(page.commits.len(), 1);
    repo::refs(r.p()).unwrap();
    repo::info(r.p()).unwrap();
    diff::status(r.p(), false).unwrap();
    // Repérée puis retirée à la demande (la branche courante, elle, ne l'est jamais).
    let broken = repair::broken_refs(r.p()).unwrap();
    assert_eq!(broken.len(), 1);
    assert_eq!(broken[0].name, "refs/remotes/origin/fantome");
    assert_eq!(broken[0].kind, repair::BrokenKind::Remote);
    assert!(!broken[0].current);
    let removed = repair::remove_broken_refs(
        r.p(),
        &[
            "refs/remotes/origin/fantome".into(),
            "refs/heads/main".into(),
        ],
    )
    .unwrap();
    assert_eq!(removed, ["refs/remotes/origin/fantome"]);
    assert!(repair::broken_refs(r.p()).unwrap().is_empty());
}

#[test]
fn remises() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    assert_eq!(
        stash::stash_save(r.p(), "rien", false, false)
            .unwrap_err()
            .code,
        ErrorCode::NothingToStash
    );
    r.write("a.txt", "modifié\n");
    r.write("neuf.txt", "neuf\n");
    stash::stash_save(r.p(), "travail en cours", true, false).unwrap();
    assert_eq!(r.info().changes, 0);
    let list = stash::stashes(r.p()).unwrap();
    assert_eq!(list.len(), 1);
    assert!(list[0].message.contains("travail en cours"));

    let page = repo::log(
        r.p(),
        &LogOptions {
            skip: 0,
            limit: 100,
            include_stashes: true,
            branch: None,
            hidden: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(
        page.commits.len(),
        2,
        "la remise, sans ses commits internes"
    );
    assert_eq!(page.commits[0].id, list[0].id);
    assert_eq!(page.commits[0].parents.len(), 1);

    // Détail de la remise : fichier modifié et fichier non suivi (troisième parent).
    let detail = diff::commit_detail(r.p(), &list[0].id, true).unwrap();
    let mut files: Vec<_> = detail.files.iter().map(|f| f.path.as_str()).collect();
    files.sort();
    assert_eq!(files, ["a.txt", "neuf.txt"]);
    let neuf = diff::diff(
        r.p(),
        &DiffTarget::Commit {
            id: list[0].id.clone(),
            path: "neuf.txt".into(),
        },
        &DiffOptions::default(),
    )
    .unwrap();
    assert_eq!(neuf.status, ChangeStatus::Added);

    assert_eq!(
        stash::stash_apply(r.p(), 0, true).unwrap(),
        MergeOutcome::Merged
    );
    assert_eq!(r.read("a.txt"), "modifié\n");
    assert_eq!(r.read("neuf.txt"), "neuf\n");
    assert!(stash::stashes(r.p()).unwrap().is_empty());

    stash::stash_save(r.p(), "", true, false).unwrap();
    stash::stash_drop(r.p(), 0).unwrap();
    assert!(stash::stashes(r.p()).unwrap().is_empty());
}

#[test]
fn remises_tous_les_changements_et_option_conserver() {
    let r = Repo::new();
    // Nom qui se lit aussi comme un motif ; Windows interdit `*` dans un nom de fichier.
    let motif = if cfg!(windows) {
        "d[1].txt"
    } else {
        "d[1]*.txt"
    };
    r.commit("a.txt", "a\n", "base");
    r.commit("b.txt", "b\n", "base b");
    r.commit("c.txt", "c\n", "base c");
    r.commit(motif, "d\n", "nom à motifs");
    let repo = git2::Repository::open(r.p()).unwrap();
    let stage = |file: &str| {
        let mut index = repo.index().unwrap();
        index.add_path(Path::new(file)).unwrap();
        index.write().unwrap();
    };
    // Modifié (non indexé), modifié et indexé, ajouté dans un sous-dossier, supprimé,
    // indexé puis rétabli dans la copie de travail, nom avec des caractères de motif, non
    // suivi dans un nouveau dossier.
    r.write("a.txt", "a modifié\n");
    r.write("b.txt", "b indexé\n");
    stage("b.txt");
    std::fs::create_dir_all(Path::new(r.p()).join("src/neuf")).unwrap();
    r.write("src/neuf/ajout.txt", "ajouté\n");
    stage("src/neuf/ajout.txt");
    std::fs::remove_file(Path::new(r.p()).join("c.txt")).unwrap();
    r.write(motif, "d indexé\n");
    stage(motif);
    r.write(motif, "d\n");
    std::fs::create_dir_all(Path::new(r.p()).join("outils")).unwrap();
    r.write("outils/script.sh", "echo\n");

    let done = stash::stash_save(r.p(), "tout", true, false).unwrap();
    assert_eq!((done.files, done.untracked), (5, 1), "{done:?}");
    assert!(!done.kept);
    assert_eq!(done.remaining_count, 0, "{:?}", done.remaining);
    assert_eq!(r.info().changes, 0);
    assert!(
        !Path::new(r.p()).join("src").exists(),
        "dossier de l'ajout effacé"
    );
    assert!(
        !Path::new(r.p()).join("outils").exists(),
        "dossier du non suivi effacé"
    );
    assert_eq!(r.read("c.txt"), "c\n");

    assert_eq!(
        stash::stash_apply(r.p(), 0, true).unwrap(),
        MergeOutcome::Merged
    );
    assert_eq!(r.read("a.txt"), "a modifié\n");
    assert_eq!(r.read("b.txt"), "b indexé\n");
    assert_eq!(r.read("src/neuf/ajout.txt"), "ajouté\n");
    assert!(!Path::new(r.p()).join("c.txt").exists());
    assert_eq!(r.read("outils/script.sh"), "echo\n");

    // Conserver : stash complet, copie de travail intacte.
    let before = diff::status(r.p(), false).unwrap();
    let kept = stash::stash_save(r.p(), "copie", true, true).unwrap();
    assert!(kept.kept);
    assert!(kept.files > 0 && kept.untracked == 1, "{kept:?}");
    assert_eq!(diff::status(r.p(), false).unwrap(), before);
    assert_eq!(r.read("a.txt"), "a modifié\n");
    assert_eq!(stash::stashes(r.p()).unwrap().len(), 1);

    // Sans les non suivis : ils restent, sans être comptés comme oubliés.
    stash::stash_drop(r.p(), 0).unwrap();
    let tracked_only = stash::stash_save(r.p(), "suivis", false, false).unwrap();
    assert_eq!(tracked_only.untracked, 0);
    assert_eq!(tracked_only.remaining_count, 0);
    assert_eq!(r.read("outils/script.sh"), "echo\n");
}

#[test]
fn git_flow() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    let cfg = flow::flow_config(r.p()).unwrap();
    assert!(!cfg.enabled);
    assert_eq!(cfg.master, "main");
    let cfg = flow::flow_init(
        r.p(),
        &FlowConfig {
            version_tag: "v".into(),
            ..cfg
        },
    )
    .unwrap();
    assert!(cfg.enabled);
    assert_eq!(cfg.develop, "develop");

    let branch = flow::flow_start(r.p(), FlowKind::Feature, "login").unwrap();
    assert_eq!(branch, "feature/login");
    assert_eq!(r.info().head.branch.as_deref(), Some("feature/login"));
    r.commit("login.txt", "login\n", "Connexion");
    let outcome = flow::flow_finish(
        r.p(),
        FlowKind::Feature,
        "login",
        &FlowFinishOptions::default(),
    )
    .unwrap();
    assert_eq!(outcome, MergeOutcome::Merged);
    assert_eq!(r.info().head.branch.as_deref(), Some("develop"));
    let refs = repo::refs(r.p()).unwrap();
    assert!(!refs.iter().any(|r| r.shorthand == "feature/login"));
    let head = &all_log(r.p())[0];
    assert_eq!(head.parents.len(), 2, "fusion sans avance rapide");

    flow::flow_start(r.p(), FlowKind::Release, "1.0").unwrap();
    r.commit("version.txt", "1.0\n", "Version 1.0");
    flow::flow_finish(
        r.p(),
        FlowKind::Release,
        "1.0",
        &FlowFinishOptions {
            tag_message: Some("Version 1.0".into()),
            keep_branch: false,
        },
    )
    .unwrap();
    let refs = repo::refs(r.p()).unwrap();
    let tag = refs.iter().find(|r| r.shorthand == "v1.0").unwrap();
    let main = refs.iter().find(|r| r.shorthand == "main").unwrap();
    assert_eq!(tag.target, main.target);
    assert_eq!(r.info().head.branch.as_deref(), Some("develop"));
    assert!(r.path.join("version.txt").exists());

    // Préférences de fin (clés git flow AVH), puis désactivation : les branches restent.
    assert!(cfg.tag && !cfg.keep_branches);
    let cfg = flow::flow_init(
        r.p(),
        &FlowConfig {
            keep_branches: true,
            tag: false,
            ..cfg
        },
    )
    .unwrap();
    assert!(cfg.keep_branches && !cfg.tag);
    let config = git2::Repository::open(r.p()).unwrap().config().unwrap();
    assert!(config.get_bool("gitflow.hotfix.finish.keep").unwrap());
    assert!(config.get_bool("gitflow.release.finish.notag").unwrap());
    flow::flow_disable(r.p()).unwrap();
    let cfg = flow::flow_config(r.p()).unwrap();
    assert!(!cfg.enabled && cfg.tag && !cfg.keep_branches);
    let refs = repo::refs(r.p()).unwrap();
    assert!(refs.iter().any(|r| r.shorthand == "develop"));
}

#[test]
fn lfs_attributs() {
    let r = Repo::new();
    let runtime = GitRuntime::new(None);
    let info = lfs::lfs_track(r.p(), "*.psd", &runtime).unwrap();
    assert!(info.enabled);
    assert_eq!(info.patterns, vec!["*.psd"]);
    lfs::lfs_track(r.p(), "*.psd", &runtime).unwrap();
    lfs::lfs_track(r.p(), "assets/**", &runtime).unwrap();
    assert_eq!(
        r.read(".gitattributes"),
        "*.psd filter=lfs diff=lfs merge=lfs -text\nassets/** filter=lfs diff=lfs merge=lfs -text\n"
    );
    let info = lfs::lfs_untrack(r.p(), "*.psd", &runtime).unwrap();
    assert_eq!(info.patterns, vec!["assets/**"]);
    assert!(lfs::lfs_track(r.p(), "a b", &runtime).is_err());
}

/// Dépôt « serveur » nu et URL file:// pour le joindre.
fn bare_server() -> (TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("serveur.git");
    let mut opts = git2::RepositoryInitOptions::new();
    opts.bare(true).initial_head("main").unwrap();
    git2::Repository::init_opts(&path, &opts).unwrap();
    let url = path.to_string_lossy().into_owned();
    (dir, url)
}

#[test]
fn fetch_de_plusieurs_remotes_dont_un_en_echec() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let progress = no_progress();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();

    // B, clone de A, avec un remote injoignable, premier dans l'ordre (alphabétique) des
    // remotes : il ne doit plus empêcher la récupération des autres.
    let parent = tempfile::tempdir().unwrap();
    let cloned = remote::clone(
        &CloneOptions {
            url: url.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("b".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    configure(Path::new(&cloned));
    let b = Repo {
        _dir: parent,
        path: PathBuf::from(&cloned),
    };
    let missing = b.path.join("absent.git").to_string_lossy().into_owned();
    remote::add_remote(b.p(), "aaa", &missing).unwrap();
    let err =
        remote::fetch(b.p(), &FetchOptions::default(), &NoCredentials, &progress).unwrap_err();
    assert!(
        err.detail.as_deref().unwrap_or("").starts_with("« aaa »"),
        "{err:?}"
    );
    let repo = git2::Repository::open(b.p()).unwrap();
    let before = repo.refname_to_id("refs/remotes/origin/main").unwrap();

    // Pull avec « fetch de tous les remotes » : le remote de la branche suivie suffit.
    let c2 = a.commit("a.txt", "a2\n", "second");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    // Fetch de tous les remotes : `origin` récupéré malgré l'échec de `aaa`.
    assert!(remote::fetch(b.p(), &FetchOptions::default(), &NoCredentials, &progress).is_err());
    let after = repo.refname_to_id("refs/remotes/origin/main").unwrap();
    assert_ne!(before, after);
    assert_eq!(after.to_string(), c2);
    let c3 = a.commit("a.txt", "a3\n", "troisième");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let pulled = remote::pull(
        b.p(),
        &PullOptions {
            fetch_all: true,
            ..Default::default()
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    assert_eq!(pulled, MergeOutcome::FastForward);
    assert_eq!(repo::info(b.p()).unwrap().head.commit, Some(c3));
}

#[test]
fn clonage_poussee_recuperation_tirage() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let progress = no_progress();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let info = a.info();
    assert_eq!(info.head.upstream.as_deref(), Some("origin/main"));
    assert_eq!((info.head.ahead, info.head.behind), (0, 0));
    assert_eq!(info.remotes[0].name, "origin");

    // Clone dans un autre dossier.
    let parent = tempfile::tempdir().unwrap();
    let events = std::sync::Mutex::new(Vec::new());
    let record = |p: Progress| events.lock().unwrap().push(p.phase);
    let cloned = remote::clone(
        &CloneOptions {
            url: url.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("b".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        },
        &NoCredentials,
        &record,
    )
    .unwrap();
    assert!(events.lock().unwrap().contains(&ProgressPhase::Done));
    configure(Path::new(&cloned));
    assert_eq!(
        std::fs::read_to_string(Path::new(&cloned).join("a.txt")).unwrap(),
        "a\n"
    );
    assert!(remote::clone(
        &CloneOptions {
            url: url.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("b".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        },
        &NoCredentials,
        &progress,
    )
    .is_err());

    // Branche demandée (lien « Ouvrir avec… ») : extraite ; absente : erreur, dossier retiré.
    let with_branch = |branch: &str, name: &str| {
        remote::clone(
            &CloneOptions {
                url: url.clone(),
                parent: parent.path().to_string_lossy().into_owned(),
                name: Some(name.into()),
                account_id: None,
                submodules: false,
                branch: Some(branch.into()),
                engine: Default::default(),
            },
            &NoCredentials,
            &progress,
        )
    };
    let main = with_branch("main", "c").unwrap();
    assert_eq!(
        repo::info(&main).unwrap().head.branch.as_deref(),
        Some("main")
    );
    assert!(with_branch("absente", "d").is_err());
    assert!(!parent.path().join("d").exists());

    // Nouveau commit poussé depuis A, récupéré puis tiré dans B.
    let c2 = a.commit("a.txt", "a2\n", "second");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    remote::fetch(&cloned, &FetchOptions::default(), &NoCredentials, &progress).unwrap();
    let b_info = repo::info(&cloned).unwrap();
    assert_eq!(b_info.head.behind, 1);
    let outcome =
        remote::pull(&cloned, &PullOptions::default(), &NoCredentials, &progress).unwrap();
    assert_eq!(outcome, MergeOutcome::FastForward);
    assert_eq!(repo::info(&cloned).unwrap().head.commit, Some(c2));

    // B pousse ; A n'a pas récupéré : la poussée simple est refusée, la poussée forcée
    // aussi (protection « lease »), puis A tire et pousse.
    let b = Repo {
        _dir: tempfile::tempdir().unwrap(),
        path: PathBuf::from(&cloned),
    };
    b.commit("b.txt", "b\n", "depuis B");
    remote::push(b.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    a.commit("c.txt", "c\n", "depuis A");
    let err = remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap_err();
    assert_eq!(err.code, ErrorCode::RejectedNonFastForward, "{err}");
    let forced = PushOptions {
        force: true,
        ..Default::default()
    };
    let err = remote::push(a.p(), &forced, &NoCredentials, &progress).unwrap_err();
    assert_eq!(err.code, ErrorCode::StaleLease, "{err}");
    let outcome = remote::pull(a.p(), &PullOptions::default(), &NoCredentials, &progress).unwrap();
    assert_eq!(outcome, MergeOutcome::Merged);
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();

    // Tirage avec rebase dans B.
    b.commit("d.txt", "d\n", "local B");
    let outcome = remote::pull(
        b.p(),
        &PullOptions {
            rebase: true,
            ..Default::default()
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    assert_eq!(outcome, MergeOutcome::Merged);
    let log = all_log(b.p());
    assert_eq!(log[0].summary, "local B");
    assert_eq!(log[0].parents.len(), 1);

    // Branche distante : extraction avec suivi, puis suppression sur le serveur.
    ops::create_branch(a.p(), "topic", "main", true).unwrap();
    remote::push(
        a.p(),
        &PushOptions {
            tags: true,
            ..Default::default()
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    remote::fetch(
        b.p(),
        &FetchOptions {
            remote: None,
            prune: true,
            ..Default::default()
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    ops::checkout(b.p(), "origin/topic").unwrap();
    let info = b.info();
    assert_eq!(info.head.branch.as_deref(), Some("topic"));
    assert_eq!(info.head.upstream.as_deref(), Some("origin/topic"));
    remote::delete_remote_branch(a.p(), "origin", "topic", &NoCredentials, &progress).unwrap();
    remote::fetch(
        b.p(),
        &FetchOptions {
            remote: None,
            prune: true,
            ..Default::default()
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    assert!(!repo::refs(b.p())
        .unwrap()
        .iter()
        .any(|r| r.shorthand == "origin/topic"));
}

#[test]
fn tirage_qui_recupere_tous_les_remotes() {
    let progress = no_progress();
    let (_origin, origin) = bare_server();
    let (_miroir, miroir) = bare_server();
    let m = Repo::new();
    m.commit("m.txt", "m\n", "sur le miroir");
    remote::add_remote(m.p(), "origin", &miroir).unwrap();
    remote::push(m.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();

    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &origin).unwrap();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    remote::add_remote(a.p(), "miroir", &miroir).unwrap();
    let has_mirror = || {
        repo::refs(a.p())
            .unwrap()
            .iter()
            .any(|r| r.shorthand == "miroir/main")
    };
    // Par défaut, seul le remote de la branche est récupéré.
    remote::pull(a.p(), &PullOptions::default(), &NoCredentials, &progress).unwrap();
    assert!(!has_mirror());
    let all = PullOptions {
        fetch_all: true,
        prune: true,
        ..Default::default()
    };
    let outcome = remote::pull(a.p(), &all, &NoCredentials, &progress).unwrap();
    assert_eq!(outcome, MergeOutcome::UpToDate);
    assert!(has_mirror());
}

#[test]
fn suppression_d_un_tag_sur_le_serveur() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    ops::create_tag(a.p(), "v1", "HEAD", None).unwrap();
    let progress = no_progress();
    let options = PushOptions {
        tags: true,
        ..PushOptions::default()
    };
    remote::push(a.p(), &options, &NoCredentials, &progress).unwrap();
    let server = git2::Repository::open_bare(&url).unwrap();
    assert!(server.find_reference("refs/tags/v1").is_ok());
    assert!(remote::delete_remote_tag(a.p(), "origin", "v1", &NoCredentials, &progress).unwrap());
    assert!(server.find_reference("refs/tags/v1").is_err());
    // Absent du serveur (déjà supprimé, jamais poussé) : rien à faire, pas d'erreur.
    assert!(!remote::delete_remote_tag(a.p(), "origin", "v1", &NoCredentials, &progress).unwrap());
    // Le tag local n'est pas touché.
    assert!(repo::refs(a.p())
        .unwrap()
        .iter()
        .any(|r| r.shorthand == "v1"));
}

#[test]
fn accueil_resumes_legers_puis_comptes() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "un");
    r.write("a.txt", "b\n");
    let paths = vec![r.p().to_string(), "/chemin/inexistant".to_string()];
    // Résumé léger : tout sauf les fichiers modifiés (pas de statut complet).
    let light = stats::summaries_with(&paths, false);
    assert_eq!(light[0].branch.as_deref(), Some("main"));
    assert_eq!(light[0].last_commit.as_ref().unwrap().summary, "un");
    assert_eq!(light[0].changes, None);
    assert!(!light[1].exists);
    assert_eq!(stats::change_count(r.p()), Some(1));
    assert_eq!(stats::change_count("/chemin/inexistant"), None);
    // Fils qui se partagent le travail : résultats toujours dans l'ordre des dépôts.
    let many: Vec<String> = (0..40).map(|i| format!("/absent/{i}")).collect();
    let names: Vec<String> = stats::summaries_with(&many, false)
        .into_iter()
        .map(|s| s.path)
        .collect();
    assert_eq!(names, many);
}

#[test]
fn index_rafraichi_sous_verrou() {
    use std::time::{Duration, SystemTime};
    let r = Repo::new();
    r.commit("a.txt", "a\n", "un");
    r.commit("b.txt", "b\n", "deux");
    // Fichiers réécrits à l'identique par un autre outil : dates plus anciennes que celles
    // de l'index, contenu inchangé.
    let old = SystemTime::now() - Duration::from_secs(3600);
    for name in ["a.txt", "b.txt"] {
        let file = std::fs::File::options()
            .write(true)
            .open(Path::new(r.p()).join(name))
            .unwrap();
        file.set_modified(old).unwrap();
    }
    // Un fichier ajouté à l'index (par un autre outil) ne doit pas être perdu.
    r.write("c.txt", "c\n");
    let repo = git2::Repository::open(r.p()).unwrap();
    let mut index = repo.index().unwrap();
    index.add_path(Path::new("c.txt")).unwrap();
    index.write().unwrap();
    let gitdir = repo.path().to_path_buf();

    // Verrou déjà pris (Git, Visual Studio…) : rien n'est fait, le verrou reste le sien.
    std::fs::write(gitdir.join("index.lock"), "").unwrap();
    assert!(!index_refresh::refresh(Path::new(r.p())).unwrap());
    assert!(gitdir.join("index.lock").exists());
    std::fs::remove_file(gitdir.join("index.lock")).unwrap();

    assert!(index_refresh::refresh(Path::new(r.p())).unwrap());
    assert!(!gitdir.join("index.lock").exists());
    assert!(!gitdir.join("gitsune-index-refresh").exists());
    let mut index = git2::Repository::open(r.p()).unwrap().index().unwrap();
    index.read(true).unwrap();
    assert!(index.get_path(Path::new("c.txt"), 0).is_some());
    let entry = index.get_path(Path::new("a.txt"), 0).unwrap();
    let seconds = old
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    assert_eq!(i64::from(entry.mtime.seconds()), seconds as i64);
    // Déjà à jour : rien à réécrire.
    assert!(!index_refresh::refresh(Path::new(r.p())).unwrap());
    assert_eq!(stats::change_count(r.p()), Some(1));

    // Index géré par Git seul (fsmonitor) : jamais réécrit par libgit2.
    repo.config()
        .unwrap()
        .set_str("core.fsmonitor", "true")
        .unwrap();
    let file = std::fs::File::options()
        .write(true)
        .open(Path::new(r.p()).join("a.txt"))
        .unwrap();
    file.set_modified(old - Duration::from_secs(60)).unwrap();
    assert!(!index_refresh::refresh(Path::new(r.p())).unwrap());
}

#[test]
fn accueil_resumes_et_activite() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "un");
    r.commit("a.txt", "b\n", "deux");
    r.write("a.txt", "c\n");
    let paths = vec![r.p().to_string(), "/chemin/inexistant".to_string()];
    let summaries = stats::summaries(&paths);
    assert!(summaries[0].exists);
    assert_eq!(summaries[0].branch.as_deref(), Some("main"));
    assert_eq!(summaries[0].changes, Some(1));
    assert_eq!(summaries[0].last_commit.as_ref().unwrap().summary, "deux");
    assert!(!summaries[1].exists);

    let stats = stats::activity(&paths, &["TESTEUR@exemple.fr".into()], 7);
    assert_eq!(stats.days.len(), 7);
    assert_eq!(stats.total, 2);
    assert_eq!(stats.days.last().unwrap().count, 2);
    assert_eq!(stats.repos[0].count, 2);
    let none = stats::activity(&paths, &["autre@exemple.fr".into()], 7);
    assert_eq!(none.total, 0);
}

#[test]
fn ouverture_depuis_un_sous_dossier() {
    let r = Repo::new();
    r.commit("dossier/a.txt", "a\n", "un");
    let sub = r.path.join("dossier");
    let info = repo::info(sub.to_str().unwrap()).unwrap();
    assert_eq!(info.name, "depot");
    // Un fichier (glissé sur la fenêtre) ouvre le dépôt qui le contient.
    let file = sub.join("a.txt");
    assert_eq!(repo::info(file.to_str().unwrap()).unwrap().name, "depot");
    // Chemins réels des deux côtés : sur macOS, le dossier temporaire /var est un lien vers
    // /private/var, et la racine renvoyée par le moteur est le chemin réel.
    assert_eq!(
        std::fs::canonicalize(&info.path).unwrap(),
        std::fs::canonicalize(&r.path).unwrap()
    );
    assert_eq!(
        repo::open("/chemin/inexistant/vraiment")
            .err()
            .map(|e| e.code),
        Some(ErrorCode::NotARepo)
    );
    assert_eq!(repo::init(r.p()).unwrap_err().code, ErrorCode::AlreadyRepo);
}

#[test]
fn nom_depuis_url() {
    assert_eq!(
        remote::name_from_url("https://github.com/a/gitsune.git"),
        "gitsune"
    );
    assert_eq!(remote::name_from_url("git@github.com:a/b.git"), "b");
    assert_eq!(remote::name_from_url("/srv/git/depot/"), "depot");
    assert_eq!(remote::name_from_url("https://exemple.fr/.."), "depot");
    assert_eq!(remote::name_from_url("https://exemple.fr/a/."), "depot");
}

#[test]
fn conflits_de_remise_et_de_cherry_pick() {
    let r = Repo::new();
    r.commit("f.txt", "a\nb\nc\n", "base");
    r.write("f.txt", "a\nREMISE\nc\n");
    stash::stash_save(r.p(), "remise", false, false).unwrap();
    r.commit("f.txt", "a\nCOMMIT\nc\n", "commit");
    assert_eq!(
        stash::stash_apply(r.p(), 0, true).unwrap(),
        MergeOutcome::Conflicts
    );
    assert_eq!(
        stash::stashes(r.p()).unwrap().len(),
        1,
        "remise gardée en cas de conflit"
    );
    let files = conflicts::conflicts(r.p()).unwrap();
    assert_eq!(files.len(), 1);
    conflicts::resolve_with(r.p(), "f.txt", "ours").unwrap();
    assert_eq!(r.info().conflicts, 0);
    ops::reset(r.p(), "HEAD", ResetMode::Hard).unwrap();

    let r = Repo::new();
    conflicting(&r);
    let feature = repo::refs(r.p())
        .unwrap()
        .into_iter()
        .find(|x| x.shorthand == "feature")
        .unwrap()
        .target;
    assert_eq!(
        ops::cherry_pick(r.p(), &feature).unwrap(),
        MergeOutcome::Conflicts
    );
    assert_eq!(r.info().state, RepoState::CherryPick);
    let files = conflicts::conflicts(r.p()).unwrap();
    assert!(files[0].theirs_label.starts_with("cherry-pick "));
    conflicts::resolve_conflict(r.p(), "f.txt", "a\nMAIN\nFEATURE\nc\n").unwrap();
    assert_eq!(
        ops::continue_operation(r.p(), None).unwrap(),
        RebaseOutcome::Done
    );
    assert_eq!(r.info().state, RepoState::Clean);
    assert_eq!(index::head_message(r.p()).unwrap(), "feature");
}

#[test]
fn reglages_de_diff() {
    let r = Repo::new();
    let lines: Vec<String> = (1..=20).map(|i| format!("ligne {i}")).collect();
    r.commit("f.txt", &(lines.join("\n") + "\n"), "base");
    let mut changed = lines.clone();
    changed[2] = "TROIS".into();
    changed[7] = "HUIT".into();
    changed[15] = "  ligne 16".into();
    r.write("f.txt", &(changed.join("\n") + "\n"));
    let target = |staged| DiffTarget::Workdir {
        path: "f.txt".into(),
        staged,
    };
    let view = |context_lines, ignore_whitespace| DiffOptions {
        context_lines,
        ignore_whitespace,
    };

    // Sans contexte : trois blocs, uniquement des lignes modifiées.
    let d = diff::diff(r.p(), &target(false), &view(0, false)).unwrap();
    assert_eq!(d.hunks.len(), 3);
    assert!(d
        .hunks
        .iter()
        .flat_map(|h| &h.lines)
        .all(|l| l.kind != DiffLineKind::Context));

    // Fichier entier : un seul bloc qui couvre tout le fichier.
    let d = diff::diff(r.p(), &target(false), &view(100_000, false)).unwrap();
    assert_eq!(d.hunks.len(), 1);
    let context = d.hunks[0]
        .lines
        .iter()
        .filter(|l| l.kind == DiffLineKind::Context)
        .count();
    assert_eq!(context, 17);
    assert_eq!(d.hunks[0].old_start, 1);

    // Espaces ignorés : la ligne 16 disparaît du diff. Un bloc affiché s'indexe, se
    // désindexe et s'abandonne quand même, sans toucher aux modifications d'espaces.
    let ws = view(3, true);
    let d = diff::diff(r.p(), &target(false), &view(0, true)).unwrap();
    assert_eq!(d.hunks.len(), 2);
    let d = diff::diff(r.p(), &target(false), &ws).unwrap();
    assert_eq!(d.hunks.len(), 1);
    index::stage_hunk(r.p(), "f.txt", 0, false, &ws).unwrap();
    let staged = diff::diff(r.p(), &target(true), &view(0, false)).unwrap();
    let texts: Vec<&str> = staged
        .hunks
        .iter()
        .flat_map(|h| &h.lines)
        .filter(|l| l.kind == DiffLineKind::Add)
        .map(|l| l.text.as_str())
        .collect();
    assert_eq!(texts, ["TROIS", "HUIT"]);
    let rest = diff::diff(r.p(), &target(false), &view(0, false)).unwrap();
    assert_eq!(rest.hunks.len(), 1);
    assert!(rest.hunks[0].lines.iter().any(|l| l.text == "  ligne 16"));
    index::stage_hunk(r.p(), "f.txt", 0, true, &ws).unwrap();
    assert!(diff::diff(r.p(), &target(true), &ws)
        .unwrap()
        .hunks
        .is_empty());
    // Abandonner : sur une copie, pour garder le fichier modifié pour la suite.
    let saved = std::fs::read_to_string(r.path.join("f.txt")).unwrap();
    index::discard_hunk(r.p(), "f.txt", 0, &ws).unwrap();
    let after = std::fs::read_to_string(r.path.join("f.txt")).unwrap();
    assert!(after.contains("\nligne 3\n") && after.contains("\nligne 8\n"));
    assert!(after.contains("  ligne 16\n"));
    r.write("f.txt", &saved);
    // Choix de lignes : seule la ligne choisie (« HUIT ») est indexée.
    let d = diff::diff(r.p(), &target(false), &ws).unwrap();
    let huit = d.hunks[0]
        .lines
        .iter()
        .position(|l| l.text == "HUIT")
        .unwrap();
    index::stage_lines(
        r.p(),
        "f.txt",
        false,
        &[LineRef {
            hunk: 0,
            line: huit,
        }],
        &ws,
    )
    .unwrap();
    let staged = diff::diff(r.p(), &target(true), &view(0, false)).unwrap();
    let added: Vec<&str> = staged
        .hunks
        .iter()
        .flat_map(|h| &h.lines)
        .filter(|l| l.kind == DiffLineKind::Add)
        .map(|l| l.text.as_str())
        .collect();
    assert_eq!(added, ["HUIT"]);
    index::stage_hunk(r.p(), "f.txt", 0, true, &view(3, false)).unwrap();

    // Contexte 1 : les lignes 3 et 8 restent séparées ; on indexe le bloc du milieu.
    let one = view(1, false);
    let d = diff::diff(r.p(), &target(false), &one).unwrap();
    assert_eq!(d.hunks.len(), 3);
    index::stage_hunk(r.p(), "f.txt", 1, false, &one).unwrap();
    let staged = diff::diff(r.p(), &target(true), &one).unwrap();
    assert_eq!(staged.hunks.len(), 1);
    assert!(staged.hunks[0].lines.iter().any(|l| l.text == "HUIT"));
    let rest = diff::diff(r.p(), &target(false), &one).unwrap();
    assert_eq!(rest.hunks.len(), 2);
    // Désindexation avec le même réglage.
    index::stage_hunk(r.p(), "f.txt", 0, true, &one).unwrap();
    assert!(diff::diff(r.p(), &target(true), &one)
        .unwrap()
        .hunks
        .is_empty());

    // Sans contexte aussi, un bloc s'indexe seul.
    let zero = view(0, false);
    index::stage_hunk(r.p(), "f.txt", 2, false, &zero).unwrap();
    let staged = diff::diff(r.p(), &target(true), &zero).unwrap();
    assert_eq!(staged.hunks.len(), 1);
    assert!(staged.hunks[0].lines.iter().any(|l| l.text == "  ligne 16"));
    index::stage_hunk(r.p(), "f.txt", 0, true, &zero).unwrap();

    // Le détail d'un commit accepte aussi les réglages.
    let id = r.info().head.commit.unwrap();
    let d = diff::diff(
        r.p(),
        &DiffTarget::Commit {
            id,
            path: "f.txt".into(),
        },
        &view(100_000, false),
    )
    .unwrap();
    assert_eq!(d.hunks.len(), 1);
}

#[test]
fn modification_d_un_remote() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    remote::add_remote(a.p(), "upstream", "https://example.com/u.git").unwrap();
    let progress = no_progress();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();

    // Renommage : branches de suivi et configuration de la branche suivent.
    remote::update_remote(
        a.p(),
        "origin",
        "perso",
        &url,
        Some("https://example.com/p.git"),
    )
    .unwrap();
    let info = a.info();
    let perso = info.remotes.iter().find(|r| r.name == "perso").unwrap();
    assert_eq!(perso.url, url);
    assert_eq!(perso.push_url.as_deref(), Some("https://example.com/p.git"));
    assert_eq!(info.head.upstream.as_deref(), Some("perso/main"));

    // URL d'envoi retirée ; nom déjà pris ou invalide refusé.
    remote::update_remote(a.p(), "perso", "perso", &url, Some("")).unwrap();
    assert_eq!(
        a.info()
            .remotes
            .iter()
            .find(|r| r.name == "perso")
            .unwrap()
            .push_url,
        None
    );
    assert!(remote::update_remote(a.p(), "perso", "upstream", &url, None).is_err());
    assert!(remote::update_remote(a.p(), "perso", "a b", &url, None).is_err());
    assert!(remote::update_remote(a.p(), "absent", "x", &url, None).is_err());
}

#[test]
fn identite_globale_et_surcharge_du_depot() {
    // Configuration « globale » dans un fichier temporaire : le vrai ~/.gitconfig reste intact.
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("sous-dossier").join(".gitconfig");
    assert_eq!(identity::identity_at(&file), Identity::default());
    let moi = Identity {
        name: Some("  Renard  ".into()),
        email: Some("renard@exemple.fr".into()),
    };
    identity::set_identity_at(&file, &moi).unwrap();
    let lu = identity::identity_at(&file);
    assert_eq!(lu.name.as_deref(), Some("Renard"));
    assert_eq!(lu.email.as_deref(), Some("renard@exemple.fr"));
    // Valeur vide : clé retirée.
    identity::set_identity_at(
        &file,
        &Identity {
            name: Some("Renard".into()),
            email: Some(" ".into()),
        },
    )
    .unwrap();
    assert_eq!(identity::identity_at(&file).email, None);

    // Dépôt : `configure` pose une identité locale ; on la remplace puis on la retire.
    let r = Repo::new();
    let before = identity::repo_identity(r.p()).unwrap();
    assert!(before.local.name.is_some());
    assert_eq!(before.effective, before.local);
    let travail = Identity {
        name: Some("Travail".into()),
        email: Some("travail@exemple.fr".into()),
    };
    identity::set_repo_identity(r.p(), Some(&travail)).unwrap();
    let after = identity::repo_identity(r.p()).unwrap();
    assert_eq!(after.local, travail);
    assert_eq!(after.effective, travail);
    let c = r.commit("a.txt", "a\n", "premier");
    let log = all_log(r.p());
    let commit = log.iter().find(|s| s.id == c).unwrap();
    assert_eq!(commit.author.name, "Travail");

    identity::set_repo_identity(r.p(), None).unwrap();
    let reset = identity::repo_identity(r.p()).unwrap();
    assert_eq!(reset.local, Identity::default());
    assert_eq!(reset.effective, reset.global);
}

#[test]
fn statistiques_d_un_depot() {
    let r = Repo::new();
    r.commit("src/a.rs", "un\ndeux\n", "premier");
    r.commit("src/a.rs", "un\ndeux\ntrois\n", "second");
    // Un autre auteur, puis la même personne sous une autre casse d'adresse.
    let git = git2::Repository::open(r.p()).unwrap();
    let other = |file: &str, content: &str, email: &str| {
        r.write(file, content);
        let mut index = git.index().unwrap();
        index.add_path(Path::new(file)).unwrap();
        index.write().unwrap();
        let tree = git.find_tree(index.write_tree().unwrap()).unwrap();
        let parent = git.head().unwrap().peel_to_commit().unwrap();
        let sig =
            git2::Signature::new("Alice", email, &git2::Time::new(1_700_000_000, 120)).unwrap();
        git.commit(Some("HEAD"), &sig, &sig, "alice", &tree, &[&parent])
            .unwrap();
    };
    other("README.md", "bonjour\n", "alice@exemple.fr");
    other("README.md", "bonjour\nau revoir\n", "Alice@Exemple.fr");

    let stats = repo_stats::repo_stats(r.p(), &RepoStatsOptions::default()).unwrap();
    assert_eq!(stats.commits, 4);
    assert_eq!(stats.authors.len(), 2);
    let alice = stats.authors.iter().find(|a| a.name == "Alice").unwrap();
    assert_eq!((alice.commits, alice.additions, alice.deletions), (2, 2, 0));
    let testeur = stats.authors.iter().find(|a| a.name == "Testeur").unwrap();
    assert_eq!((testeur.additions, testeur.deletions), (3, 0));
    assert_eq!((stats.additions, stats.deletions), (5, 0));
    assert_eq!(stats.files[0].commits, 2);
    assert_eq!(stats.punch_card.len(), 7);
    assert_eq!(
        stats.punch_card.iter().flatten().sum::<u32>(),
        stats.commits as u32
    );
    assert_eq!(stats.days.iter().map(|d| d.count).sum::<usize>(), 4);
    // 1 700 000 000 : mardi 14 novembre 2023, 22 h 13 UTC → mercredi 0 h 13 à UTC+2.
    assert_eq!(stats.punch_card[2][0], 2);
    assert!(stats
        .days
        .iter()
        .any(|d| d.date == "2023-11-15" && d.count == 2));
    assert!(!stats.truncated);

    // Période : seuls les commits récents (ceux d'Alice sont datés de 2023).
    let recent = repo_stats::repo_stats(
        r.p(),
        &RepoStatsOptions {
            since: Some(1_710_000_000),
            all_branches: true,
            branch: None,
        },
    )
    .unwrap();
    assert_eq!(recent.commits, 2);
    assert_eq!(recent.authors.len(), 1);
}

#[test]
fn statistiques_par_branche() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    let base = r.info().head.branch.unwrap();
    ops::create_branch(r.p(), "feature/x", &base, true).unwrap();
    r.commit("b.txt", "b\n", "travail 1");
    r.commit("b.txt", "b2\n", "travail 2");
    ops::checkout(r.p(), &base).unwrap();
    ops::create_branch(r.p(), "fusionnee", &base, false).unwrap();
    r.commit("a.txt", "a2\n", "sur la base");

    let report = repo_stats::branch_stats(r.p(), &BranchStatsOptions::default()).unwrap();
    assert_eq!(report.base.as_deref(), Some(base.as_str()));
    assert_eq!(report.branches.len(), 3);
    let find = |name: &str| report.branches.iter().find(|b| b.name == name).unwrap();
    let feature = find("feature/x");
    assert_eq!((feature.ahead, feature.behind), (2, 1));
    assert_eq!((feature.commits, feature.authors), (2, 1));
    assert_eq!(feature.weeks.iter().sum::<u32>(), 2);
    let merged = find("fusionnee");
    assert_eq!((merged.ahead, merged.behind, merged.commits), (0, 1, 0));
    let main = find(&base);
    assert!(main.is_base && main.current);
    assert_eq!(main.commits, 2);

    // Portée : une branche précise plutôt que HEAD.
    let stats = repo_stats::repo_stats(
        r.p(),
        &RepoStatsOptions {
            branch: Some("feature/x".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(stats.commits, 3);
    assert!(repo_stats::repo_stats(
        r.p(),
        &RepoStatsOptions {
            branch: Some("absente".into()),
            ..Default::default()
        },
    )
    .is_err());
}

#[test]
fn fichiers_d_exclusion_et_apercu() {
    let r = Repo::new();
    r.commit("src/app.rs", "fn main() {}\n", "premier");
    r.commit("notes/suivi.log", "suivi\n", "journal suivi");
    r.write("build/out.bin", "x");
    r.write("build/deep/more.bin", "y");
    r.write("trace.log", "z");
    r.write("garder.log", "z");

    // Aperçu de règles à part (avec une négation et un dossier entier).
    let preview =
        gitignore::ignore_preview(r.p(), "# commentaire\n*.log\n!garder.log\n/build/\n").unwrap();
    let paths: Vec<&str> = preview.entries.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(paths, ["build/", "notes/suivi.log", "trace.log"]);
    assert_eq!(preview.entries[0].files, 2);
    assert!(preview.entries[1].tracked);
    assert_eq!((preview.total, preview.tracked), (3, 1));
    assert_eq!(
        gitignore::ignore_preview(r.p(), "  \n# rien\n")
            .unwrap()
            .total,
        0
    );

    // Ajout sans doublon, ligne vide de séparation, puis lecture.
    gitignore::write_ignore(r.p(), IgnoreTarget::Gitignore, "target/").unwrap();
    let added = gitignore::append_ignore(
        r.p(),
        IgnoreTarget::Gitignore,
        &["*.log".into(), "target/".into(), "*.log".into()],
    )
    .unwrap();
    assert_eq!(added, 1);
    assert_eq!(
        gitignore::read_ignore(r.p(), IgnoreTarget::Gitignore).unwrap(),
        "target/\n\n*.log\n"
    );
    let status = diff::status(r.p(), true).unwrap();
    assert!(!status.unstaged.iter().any(|f| f.path == "trace.log"));

    // Exclusion locale, et retrait de l'index d'un fichier suivi.
    gitignore::append_ignore(r.p(), IgnoreTarget::Exclude, &["/build/".into()]).unwrap();
    // Le modèle de libgit2 (commentaires) est gardé, la règle vient après une ligne vide.
    assert!(gitignore::read_ignore(r.p(), IgnoreTarget::Exclude)
        .unwrap()
        .ends_with("\n\n/build/\n"));
    gitignore::untrack(r.p(), &["notes/suivi.log".into()]).unwrap();
    let status = diff::status(r.p(), true).unwrap();
    assert!(status
        .staged
        .iter()
        .any(|f| f.path == "notes/suivi.log" && f.status == ChangeStatus::Deleted));
    assert!(r.path.join("notes/suivi.log").exists());
}

#[cfg(unix)]
#[test]
fn hooks_detection_deploiement_et_execution() {
    use std::os::unix::fs::PermissionsExt;
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    let script = |file: &str, body: &str| {
        r.write(file, &format!("#!/bin/sh\n{body}\n"));
        let full = r.path.join(file);
        let mut perms = std::fs::metadata(&full).unwrap().permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&full, perms).unwrap();
    };
    script(
        ".githooks/pre-commit",
        "echo 'refusé par le hook' >&2\nexit 1",
    );
    script(
        ".githooks/commit-msg",
        "printf '\\nSigned-off-by: Test\\n' >> \"$1\"",
    );
    r.write(".githooks/README.md", "pas un hook");

    // Détection du dossier fourni par le dépôt.
    let info = hooks::hooks_info(r.p(), &GlobalHooks::default()).unwrap();
    assert!(info.hooks_path.is_none());
    assert_eq!(
        info.candidates,
        vec![HookFolder {
            path: ".githooks".into(),
            hooks: vec!["commit-msg".into(), "pre-commit".into()],
        }]
    );
    assert!(hooks::link_hooks(r.p(), "absent").is_err());

    // Lien : core.hooksPath relatif, hooks exécutés au commit.
    hooks::link_hooks(r.p(), ".githooks").unwrap();
    let info = hooks::hooks_info(r.p(), &GlobalHooks::default()).unwrap();
    assert_eq!(info.hooks_path.as_deref(), Some(".githooks"));
    assert_eq!(info.installed.len(), 2);
    assert!(info.installed.iter().all(|h| h.executable));

    let runtime = GitRuntime::new(None);
    r.write("b.txt", "b\n");
    index::stage(r.p(), &["b.txt".to_string()]).unwrap();
    let error = hooks::commit_with_hooks(r.p(), "second", false, true, &runtime).unwrap_err();
    assert_eq!(error.code, ErrorCode::HookFailed);
    assert!(error.detail.unwrap().contains("refusé par le hook"));

    // --no-verify : aucun hook ; puis pre-commit accepté et message complété par commit-msg.
    let id = hooks::commit_with_hooks(r.p(), "second", false, false, &runtime).unwrap();
    assert_eq!(
        diff::commit_detail(r.p(), &id, true).unwrap().message,
        "second\n"
    );
    script(".githooks/pre-commit", "exit 0");
    r.write("c.txt", "c\n");
    index::stage(r.p(), &["c.txt".to_string()]).unwrap();
    let id = hooks::commit_with_hooks(r.p(), "troisième", false, true, &runtime).unwrap();
    let message = diff::commit_detail(r.p(), &id, true).unwrap().message;
    assert!(message.starts_with("troisième"));
    assert!(message.contains("Signed-off-by: Test"));

    // Copie dans .git/hooks : core.hooksPath retiré, sauvegarde d'un hook différent.
    let git_hooks = r.path.join(".git/hooks");
    std::fs::create_dir_all(&git_hooks).unwrap();
    std::fs::write(git_hooks.join("pre-commit"), "#!/bin/sh\necho ancien\n").unwrap();
    let error = hooks::copy_hooks(r.p(), ".githooks", false).unwrap_err();
    assert_eq!(error.code, ErrorCode::HookExists);
    let copied = hooks::copy_hooks(r.p(), ".githooks", true).unwrap();
    assert_eq!(
        copied,
        vec!["commit-msg".to_string(), "pre-commit".to_string()]
    );
    assert!(git_hooks.join("pre-commit.backup").is_file());
    let info = hooks::hooks_info(r.p(), &GlobalHooks::default()).unwrap();
    assert!(info.hooks_path.is_none());
    assert_eq!(info.installed.len(), 2);
    assert!(info
        .installed
        .iter()
        .all(|h| h.source == HookSource::GitDir && h.executable));

    hooks::remove_hook(r.p(), "pre-commit").unwrap();
    assert_eq!(
        hooks::hooks_info(r.p(), &GlobalHooks::default())
            .unwrap()
            .installed
            .len(),
        1
    );
    assert!(hooks::remove_hook(r.p(), "pas-un-hook").is_err());
    hooks::unset_hooks_path(r.p()).unwrap();
}

#[test]
fn historique_d_une_seule_branche() {
    let r = Repo::new();
    let base = r.commit("a.txt", "a\n", "base");
    ops::create_branch(r.p(), "sujet", "HEAD", true).unwrap();
    let sujet = r.commit("b.txt", "b\n", "sur sujet");
    ops::checkout(r.p(), "main").unwrap();
    let principal = r.commit("c.txt", "c\n", "sur main");
    // Une remise faite sur main ne doit pas apparaître dans l'historique de « sujet ».
    r.write("c.txt", "modifié\n");
    stash::stash_save(r.p(), "en cours", false, false).unwrap();

    let log = |branch: Option<&str>| {
        repo::log(
            r.p(),
            &LogOptions {
                skip: 0,
                limit: 100,
                include_stashes: true,
                branch: branch.map(str::to_string),
                hidden: Vec::new(),
            },
        )
        .unwrap()
        .commits
        .into_iter()
        .map(|c| c.id)
        .collect::<Vec<_>>()
    };
    let all = log(None);
    assert!(all.contains(&sujet) && all.contains(&principal));
    assert_eq!(all.len(), 4, "base, sujet, main et la remise");
    assert_eq!(
        log(Some("refs/heads/sujet")),
        vec![sujet.clone(), base.clone()]
    );
    let main_only = log(Some("main"));
    assert_eq!(main_only.len(), 3, "la remise faite sur main est gardée");
    assert!(!main_only.contains(&sujet));
    assert_eq!(
        repo::log(
            r.p(),
            &LogOptions {
                skip: 0,
                limit: 10,
                include_stashes: false,
                branch: Some("refs/heads/disparue".into()),
                hidden: Vec::new(),
            },
        )
        .unwrap_err()
        .code,
        ErrorCode::RefNotFound
    );
}

#[cfg(unix)]
#[test]
fn hook_pre_push() {
    use crate::lfs::GitRuntime;
    use std::os::unix::fs::PermissionsExt;
    let (_server, url) = bare_server();
    let a = Repo::new();
    let c1 = a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let hook = Path::new(a.p()).join(".git").join("hooks").join("pre-push");
    let seen = Path::new(a.p()).join(".git").join("pre-push.txt");
    // Le hook note ses arguments et son entrée, et refuse tant que REFUSER existe.
    std::fs::write(
        &hook,
        format!(
            "#!/bin/sh\necho \"$1 $2\" > '{0}'\ncat >> '{0}'\n[ -f '{1}' ] && echo 'push refusé' && exit 1\nexit 0\n",
            seen.display(),
            Path::new(a.p()).join("REFUSER").display(),
        ),
    )
    .unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::write(Path::new(a.p()).join("REFUSER"), "").unwrap();
    let runtime = GitRuntime::new(None);
    let options = PushOptions::default();

    let error = hooks::run_pre_push(a.p(), &options, &runtime).unwrap_err();
    assert_eq!(error.code, crate::ErrorCode::HookFailed);
    assert!(error.detail.unwrap_or_default().contains("push refusé"));
    let text = std::fs::read_to_string(&seen).unwrap();
    assert!(text.starts_with(&format!("origin {url}\n")));
    assert!(text.contains(&format!(
        "refs/heads/main {c1} refs/heads/main {}",
        "0".repeat(40)
    )));

    // --no-verify : le push passe sans hook ; une fois accepté, il passe aussi avec.
    let progress = no_progress();
    remote::push(a.p(), &options, &NoCredentials, &progress).unwrap();
    std::fs::remove_file(Path::new(a.p()).join("REFUSER")).unwrap();
    assert_eq!(
        hooks::run_pre_push(a.p(), &options, &runtime).unwrap(),
        hooks::HookRun::Passed
    );
    // Après le push, le SHA distant connu est celui de la branche de suivi.
    let text = std::fs::read_to_string(&seen).unwrap();
    assert!(text.contains(&format!("refs/heads/main {c1} refs/heads/main {c1}")));
}

#[cfg(unix)]
#[test]
fn hook_desactive_dans_gitsune() {
    use crate::lfs::GitRuntime;
    use std::os::unix::fs::PermissionsExt;
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    let hook = r.path.join(".git").join("hooks").join("pre-commit");
    std::fs::write(&hook, "#!/bin/sh\necho 'non' >&2\nexit 1\n").unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    let runtime = GitRuntime::new(None);
    r.write("a.txt", "b\n");
    index::stage(r.p(), &["a.txt".into()]).unwrap();
    assert!(hooks::commit_with_hooks(r.p(), "refusé", false, true, &runtime).is_err());

    // Désactivé : le fichier reste, le hook n'est plus lancé ; réactivé, il bloque à nouveau.
    hooks::set_hook_enabled(r.p(), "pre-commit", false).unwrap();
    let info = hooks::hooks_info(r.p(), &GlobalHooks::default()).unwrap();
    assert!(
        !info
            .installed
            .iter()
            .find(|h| h.name == "pre-commit")
            .unwrap()
            .enabled
    );
    assert!(hook.is_file());
    hooks::commit_with_hooks(r.p(), "passe", false, true, &runtime).unwrap();
    hooks::set_hook_enabled(r.p(), "pre-commit", true).unwrap();
    assert!(
        hooks::hooks_info(r.p(), &GlobalHooks::default())
            .unwrap()
            .installed[0]
            .enabled
    );
    r.write("a.txt", "c\n");
    index::stage(r.p(), &["a.txt".into()]).unwrap();
    assert!(hooks::commit_with_hooks(r.p(), "refusé", false, true, &runtime).is_err());
}

/// Un `pre-commit` qui réécrit des fichiers indexés (tri des using, d'un .csproj…) : le
/// commit reprend l'index tel que le hook l'a laissé, comme `git commit`.
#[cfg(unix)]
#[test]
fn pre_commit_qui_modifie_l_index() {
    use crate::lfs::GitRuntime;
    use std::os::unix::fs::PermissionsExt;
    let r = Repo::new();
    r.commit("a.txt", "z\n", "premier");
    std::fs::write(r.path.join("a.txt"), "b\na\n").unwrap();
    let repo = git2::Repository::open(&r.path).unwrap();
    let mut index = repo.index().unwrap();
    index.add_path(Path::new("a.txt")).unwrap();
    index.write().unwrap();
    let hook = r.path.join(".git").join("hooks").join("pre-commit");
    std::fs::write(
        &hook,
        "#!/bin/sh\nsort a.txt > a.tmp && mv a.tmp a.txt && git add a.txt\n",
    )
    .unwrap();
    std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    hooks::commit_with_hooks(r.p(), "trié", false, true, &GitRuntime::new(None)).unwrap();
    let head = repo.head().unwrap().peel_to_commit().unwrap();
    let blob = head
        .tree()
        .unwrap()
        .get_path(Path::new("a.txt"))
        .unwrap()
        .to_object(&repo)
        .unwrap()
        .peel_to_blob()
        .unwrap();
    assert_eq!(std::str::from_utf8(blob.content()).unwrap(), "a\nb\n");
}

#[cfg(unix)]
#[test]
fn tous_les_hooks_client() {
    use crate::lfs::GitRuntime;
    use std::os::unix::fs::PermissionsExt;
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    let log = r.path.join(".git").join("hooks.log");
    let names = [
        "pre-commit",
        "prepare-commit-msg",
        "commit-msg",
        "post-commit",
        "post-checkout",
        "post-merge",
        "pre-merge-commit",
        "pre-rebase",
        "post-rewrite",
        "post-index-change",
    ];
    for name in names {
        let file = r.path.join(".git").join("hooks").join(name);
        // Chaque hook note son nom, ses arguments (sans le chemin du message) et son entrée.
        std::fs::write(
            &file,
            format!(
                "#!/bin/sh\nargs=\"$*\"\ncase \"$1\" in */COMMIT_EDITMSG) shift; args=\"MSG $*\";; esac\necho \"{name} $args\" >> '{0}'\n[ \"{name}\" = post-rewrite ] && cat >> '{0}'\n[ \"{name}\" = pre-merge-commit ] && [ -f '{1}' ] && exit 1\nexit 0\n",
                log.display(),
                r.path.join(".git").join("REFUSER").display(),
            ),
        )
        .unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let ctx = || hooks::HookContext {
        runtime: GitRuntime::new(None),
        verify: true,
        global: GlobalHooks::default(),
    };
    let take = || {
        let text = std::fs::read_to_string(&log).unwrap_or_default();
        let _ = std::fs::remove_file(&log);
        text
    };
    let runtime = GitRuntime::new(None);

    // Commit, puis amend.
    r.write("a.txt", "b\n");
    hooks::with_hooks(ctx(), || {
        index::stage(r.p(), &["a.txt".into()]).unwrap();
        hooks::after_index_change(r.p(), false);
    });
    assert_eq!(take(), "post-index-change 0 0\n");
    let c2 = hooks::commit_with_hooks(r.p(), "second", false, true, &runtime).unwrap();
    assert_eq!(
        take(),
        "pre-commit \nprepare-commit-msg MSG message\ncommit-msg MSG \npost-commit \n"
    );
    let c2b = hooks::commit_with_hooks(r.p(), "second bis", true, true, &runtime).unwrap();
    assert_eq!(
        take(),
        format!(
            "pre-commit \nprepare-commit-msg MSG commit {c2}\ncommit-msg MSG \npost-commit \npost-rewrite amend\n{c2} {c2b}\n"
        )
    );

    // Branche extraite, avance rapide, fusion avec commit.
    hooks::with_hooks(ctx(), || ops::create_branch(r.p(), "f", "HEAD", true)).unwrap();
    assert_eq!(take(), format!("post-checkout {c2b} {c2b} 1\n"));
    let f1 = r.commit("f.txt", "f\n", "sur f");
    take();
    hooks::with_hooks(ctx(), || ops::checkout(r.p(), "main")).unwrap();
    assert_eq!(take(), format!("post-checkout {f1} {c2b} 1\n"));
    hooks::with_hooks(ctx(), || ops::merge(r.p(), "f", &MergeOptions::default())).unwrap();
    assert_eq!(take(), "post-merge 0\n");
    ops::checkout(r.p(), "f").unwrap();
    r.commit("g.txt", "g\n", "encore sur f");
    ops::checkout(r.p(), "main").unwrap();
    r.commit("h.txt", "h\n", "sur main");
    take();
    let merge = || {
        hooks::with_hooks(ctx(), || {
            ops::merge(
                r.p(),
                "f",
                &MergeOptions {
                    no_fast_forward: true,
                    ..Default::default()
                },
            )
        })
    };
    // pre-merge-commit refuse : la fusion reste en cours, validée ensuite sans hooks.
    std::fs::write(r.path.join(".git").join("REFUSER"), "").unwrap();
    assert!(merge().is_err());
    assert_eq!(take(), "pre-merge-commit \n");
    hooks::with_hooks(
        hooks::HookContext {
            verify: false,
            ..ctx()
        },
        || ops::continue_operation(r.p(), None),
    )
    .unwrap();
    assert_eq!(take(), "prepare-commit-msg MSG merge\npost-commit \n");
    assert_eq!(a_repo_state(r.p()), git2::RepositoryState::Clean);

    // Rebase : pre-rebase, puis post-rewrite avec les commits réécrits.
    std::fs::remove_file(r.path.join(".git").join("REFUSER")).unwrap();
    ops::create_branch(r.p(), "g", "HEAD~1", true).unwrap();
    let old = r.commit("i.txt", "i\n", "à rejouer");
    take();
    hooks::with_hooks(ctx(), || ops::rebase(r.p(), "main")).unwrap();
    let text = take();
    let new = repo::head_commit(&repo::open(r.p()).unwrap())
        .unwrap()
        .unwrap()
        .id();
    assert_eq!(
        text,
        format!("pre-rebase main\npost-rewrite rebase\n{old} {new}\n")
    );
}

#[cfg(unix)]
fn a_repo_state(path: &str) -> git2::RepositoryState {
    repo::open(path).unwrap().state()
}

#[cfg(unix)]
#[test]
fn hooks_globaux_edites_dans_gitsune() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let global = GlobalHooks {
        dir: Some(dir.path().to_string_lossy().into_owned()),
        disabled: Vec::new(),
        source: None,
    };
    // Créé exécutable, fins de ligne Windows converties.
    hooks::write_global_hook(&global, "pre-commit", "#!/bin/sh\r\nexit 0\r\n").unwrap();
    let file = dir.path().join("pre-commit");
    assert_eq!(
        std::fs::metadata(&file).unwrap().permissions().mode() & 0o111,
        0o111
    );
    assert_eq!(
        hooks::read_global_hook(&global, "pre-commit").unwrap(),
        "#!/bin/sh\nexit 0\n"
    );
    let info = hooks::global_hooks_info(&global);
    assert_eq!(info.hooks.len(), 1);
    assert!(info.hooks[0].executable);
    // Seuls les noms de hooks connus : pas de chemin hors du dossier.
    for name in ["../evil", "pre-commit/x", "inconnu"] {
        assert_eq!(
            hooks::write_global_hook(&global, name, "x")
                .unwrap_err()
                .code,
            ErrorCode::NotFound
        );
    }
    std::fs::write(dir.path().join("commit-msg"), [0xff, 0xfe, 0x00]).unwrap();
    assert_eq!(
        hooks::read_global_hook(&global, "commit-msg")
            .unwrap_err()
            .code,
        ErrorCode::NotText
    );
    hooks::delete_global_hook(&global, "pre-commit").unwrap();
    hooks::delete_global_hook(&global, "pre-commit").unwrap();
    assert!(!file.exists());
    // Sans dossier global : rien à lire ni à écrire.
    let none = GlobalHooks::default();
    assert!(hooks::write_global_hook(&none, "pre-commit", "x").is_err());
}

#[cfg(unix)]
#[test]
fn hooks_globaux_et_reference_transaction() {
    use crate::lfs::GitRuntime;
    use std::os::unix::fs::PermissionsExt;
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    let global = tempfile::tempdir().unwrap();
    let log = r.path.join(".git").join("hooks.log");
    let script = |file: &Path, body: &str| {
        std::fs::write(file, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o755)).unwrap();
    };
    // Hook global post-commit ; le dépôt remplace post-checkout.
    script(
        &global.path().join("post-commit"),
        &format!("echo global-post-commit >> '{}'", log.display()),
    );
    script(
        &global.path().join("post-checkout"),
        &format!("echo global-post-checkout >> '{}'", log.display()),
    );
    script(
        &r.path.join(".git").join("hooks").join("post-checkout"),
        &format!("echo depot-post-checkout >> '{}'", log.display()),
    );
    let settings = GlobalHooks {
        dir: Some(global.path().to_string_lossy().into_owned()),
        disabled: Vec::new(),
        source: None,
    };
    let ctx = |global: &GlobalHooks| hooks::HookContext {
        runtime: GitRuntime::new(None),
        verify: true,
        global: global.clone(),
    };
    let take = || {
        let text = std::fs::read_to_string(&log).unwrap_or_default();
        let _ = std::fs::remove_file(&log);
        text
    };
    let runtime = GitRuntime::new(None);
    let commit = |msg: &str| {
        r.write("a.txt", msg);
        index::stage(r.p(), &["a.txt".into()]).unwrap();
        hooks::with_hooks(ctx(&settings), || {
            hooks::commit_with_hooks(r.p(), msg, false, true, &runtime)
        })
    };
    commit("deux").unwrap();
    assert_eq!(take(), "global-post-commit\n");
    hooks::with_hooks(ctx(&settings), || {
        ops::create_branch(r.p(), "b", "HEAD", true)
    })
    .unwrap();
    assert_eq!(take(), "depot-post-checkout\n");

    let info = hooks::hooks_info(r.p(), &settings).unwrap();
    let names: Vec<_> = info
        .installed
        .iter()
        .map(|h| (h.name.as_str(), h.source, h.overrides_global))
        .collect();
    assert_eq!(
        names,
        vec![
            ("post-checkout", HookSource::GitDir, true),
            ("post-commit", HookSource::Global, false)
        ]
    );

    // Désactivé globalement, puis pour ce dépôt seulement, puis hooks globaux ignorés.
    let off = GlobalHooks {
        disabled: vec!["post-commit".into()],
        ..settings.clone()
    };
    r.write("a.txt", "trois");
    index::stage(r.p(), &["a.txt".into()]).unwrap();
    hooks::with_hooks(ctx(&off), || {
        hooks::commit_with_hooks(r.p(), "trois", false, true, &runtime)
    })
    .unwrap();
    assert_eq!(take(), "");
    hooks::set_hook_enabled(r.p(), "post-commit", false).unwrap();
    commit("quatre").unwrap();
    assert_eq!(take(), "");
    hooks::set_hook_enabled(r.p(), "post-commit", true).unwrap();
    hooks::set_use_global_hooks(r.p(), false).unwrap();
    commit("cinq").unwrap();
    assert_eq!(take(), "");
    assert!(!hooks::hooks_info(r.p(), &settings).unwrap().use_global);
    hooks::set_use_global_hooks(r.p(), true).unwrap();

    // reference-transaction : changements présentés, refus → références restaurées.
    let refuse = r.path.join(".git").join("REFUSER");
    script(
        &r.path.join(".git").join("hooks").join("reference-transaction"),
        &format!(
            "echo \"rt $1\" >> '{0}'\ncat >> '{0}'\n[ \"$1\" = prepared ] && [ -f '{1}' ] && exit 1\nexit 0",
            log.display(),
            refuse.display()
        ),
    );
    take();
    let head = hooks::head_id(&repo::open(r.p()).unwrap()).unwrap();
    hooks::with_hooks(ctx(&settings), || {
        hooks::ref_transaction(r.p(), || ops::create_tag(r.p(), "v1", "HEAD", None))
    })
    .unwrap();
    let zero = "0".repeat(40);
    let line = format!("{zero} {head} refs/tags/v1\n");
    assert_eq!(take(), format!("rt prepared\n{line}rt committed\n{line}"));

    std::fs::write(&refuse, "").unwrap();
    let result = hooks::with_hooks(ctx(&settings), || {
        hooks::ref_transaction(r.p(), || ops::create_tag(r.p(), "v2", "HEAD", None))
    });
    assert!(result.is_err());
    assert!(repo::open(r.p())
        .unwrap()
        .find_reference("refs/tags/v2")
        .is_err());
    let line = format!("{zero} {head} refs/tags/v2\n");
    assert_eq!(take(), format!("rt prepared\n{line}rt aborted\n{line}"));
}

#[test]
fn dossier_de_confiance() {
    assert_eq!(
        ownership::safe_directory_value("C:\\Users\\moi\\depot\\"),
        "C:/Users/moi/depot"
    );
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("sub").join(".gitconfig");
    ownership::trust_in(&file, "/srv/depot").unwrap();
    ownership::trust_in(&file, "/srv/depot/").unwrap();
    ownership::trust_in(&file, "/srv/autre").unwrap();
    let config = git2::Config::open(&file).unwrap();
    let mut values = Vec::new();
    let mut entries = config.multivar("safe.directory", None).unwrap();
    while let Some(Ok(entry)) = entries.next() {
        values.push(entry.value().unwrap().to_string());
    }
    assert_eq!(values, vec!["/srv/depot", "/srv/autre"]);
}

#[test]
fn confiance_selon_les_regles_de_git() {
    let entries = |list: &[&str]| list.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    // Dossier exact, barre finale ou non ; `dossier/*` pour ce qu'il contient seulement.
    assert!(ownership::git_trusts(
        &entries(&["/srv/depot/"]),
        "/srv/depot"
    ));
    assert!(ownership::git_trusts(&entries(&["/srv/*"]), "/srv/depot"));
    assert!(!ownership::git_trusts(&entries(&["/srv/*"]), "/srv"));
    assert!(!ownership::git_trusts(
        &entries(&["/srv/dep"]),
        "/srv/depot"
    ));
    // `*` pour tout ; une valeur vide efface ce qui précède.
    assert!(ownership::git_trusts(&entries(&["*"]), "/n/importe/quoi"));
    assert!(!ownership::git_trusts(
        &entries(&["/srv/depot", ""]),
        "/srv/depot"
    ));
    // La casse compte hors de Windows seulement (comme Git).
    assert_eq!(
        ownership::git_trusts(&entries(&["c:/users/moi/depot"]), "C:\\Users\\moi\\depot"),
        cfg!(windows)
    );
}

#[test]
fn branches_suivies_lues_d_un_instantane() {
    let r = Repo::new();
    let first = r.commit("a.txt", "1", "un");
    r.commit("a.txt", "2", "deux");
    let repo = git2::Repository::open(r.p()).unwrap();
    let head = repo.head().unwrap().name().unwrap().to_string();
    // Remote au refspec inhabituel, branche suivie absente, branche locale suivie (« . »).
    repo.remote_with_fetch(
        "amont",
        "https://exemple.fr/x.git",
        "+refs/heads/*:refs/remotes/miroir/*",
    )
    .unwrap();
    repo.reference("refs/remotes/miroir/dev", first.parse().unwrap(), true, "")
        .unwrap();
    repo.branch(
        "locale",
        &repo.head().unwrap().peel_to_commit().unwrap(),
        false,
    )
    .unwrap();
    let mut config = repo.config().unwrap();
    let short = head.trim_start_matches("refs/heads/");
    config
        .set_str(&format!("branch.{short}.remote"), "amont")
        .unwrap();
    config
        .set_str(&format!("branch.{short}.merge"), "refs/heads/dev")
        .unwrap();
    config.set_str("branch.locale.remote", ".").unwrap();
    config.set_str("branch.locale.merge", &head).unwrap();
    for name in [head.as_str(), "refs/heads/locale"] {
        let expected = repo.branch_upstream_name(name).unwrap();
        let mut upstreams = repo::Upstreams::new(&repo);
        let (upstream, ahead, behind) = upstreams.of(name).unwrap();
        assert_eq!(
            upstream,
            expected
                .as_str()
                .unwrap()
                .trim_start_matches("refs/remotes/")
        );
        if name == head {
            assert_eq!((upstream.as_str(), ahead, behind), ("miroir/dev", 1, 0));
        }
    }
    // La liste des références passe par le même instantané.
    let refs = repo::refs(r.p()).unwrap();
    assert!(refs.iter().any(|x| x.shorthand == "miroir/dev"));
}

#[test]
fn historique_en_cache_suit_les_references() {
    let r = Repo::new();
    r.commit("a.txt", "1", "un");
    assert_eq!(all_log(r.p()).len(), 1);
    // Même empreinte : l'ordre gardé ; nouvelle référence : l'historique est relu.
    assert_eq!(all_log(r.p()).len(), 1);
    r.commit("a.txt", "2", "deux");
    let log = all_log(r.p());
    assert_eq!(log.len(), 2);
    assert_eq!(log[0].summary, "deux");
    let page = repo::log(
        r.p(),
        &LogOptions {
            skip: 1,
            limit: 1,
            include_stashes: true,
            branch: None,
            hidden: Vec::new(),
        },
    )
    .unwrap();
    assert_eq!(page.commits[0].summary, "un");
    assert!(!page.has_more);
}

fn mention(number: u64, repo: Option<&str>, kind: IssueMentionKind, closes: bool) -> IssueMention {
    IssueMention {
        number,
        repo: repo.map(str::to_string),
        kind,
        closes,
    }
}

#[test]
fn mentions_d_issues_dans_un_message() {
    use IssueMentionKind::*;
    let found = mentions::mentions(
        "fix(graph): voies compactes (#12)\n\nFixes #34, voir aussi MrBiggleux/gitsune#5 et GH-7.\n\
         Closes: AB#1214\nRefs: https://github.com/contoso/web/issues/88#issuecomment-1\n\
         https://gitlab.com/groupe/sous/depot/-/issues/9 https://dev.azure.com/o/p/_workitems/edit/77\n\
         Fixes #12",
    );
    assert_eq!(
        found,
        vec![
            mention(12, None, Hash, true),
            mention(34, None, Hash, true),
            mention(5, Some("MrBiggleux/gitsune"), Hash, false),
            mention(7, None, Github, false),
            mention(1214, None, Azure, true),
            mention(88, Some("contoso/web"), Hash, false),
            mention(9, Some("groupe/sous/depot"), Hash, false),
            mention(77, None, Azure, false),
        ]
    );
}

#[test]
fn faux_amis_des_mentions() {
    for message in [
        "couleur #fff et #12ab",
        "entité &#169; et a#12",
        "https://example.com/doc#12 et http://x.org/pull/3",
        "identifiant #12345678",
        "C# 12 et F#",
        "#0",
        "https://github.com/a/b/issues/notanumber",
        "lien:/#4 et ://a/b#3",
    ] {
        assert_eq!(mentions::mentions(message), vec![], "{message}");
    }
    // Au début d'une ligne ou entre parenthèses.
    assert_eq!(mentions::mentions("#3")[0].number, 3);
    assert_eq!(mentions::mentions("(voir #4)")[0].number, 4);
}

#[test]
fn le_journal_porte_les_mentions() {
    let r = Repo::new();
    r.commit("a.txt", "1", "feat: export (#3)\n\nCloses #8");
    let log = all_log(r.p());
    assert_eq!(
        log[0].issues,
        vec![
            mention(3, None, IssueMentionKind::Hash, false),
            mention(8, None, IssueMentionKind::Hash, true)
        ]
    );
}

/// Ordre de l'historique (sans remise) : vérifie sa provenance, qu'il contient exactement les
/// commits d'un parcours complet et que chaque commit précède ses parents.
fn check_order(r: &Repo, stashes: &[git2::Oid], expected: history::Source) {
    use std::collections::{HashMap, HashSet};
    let repo = git2::Repository::open(&r.path).unwrap();
    let stashes: HashSet<git2::Oid> = stashes.iter().copied().collect();
    let (ids, source) = history::ordered_ids_from(&repo, None, &stashes, &[]).unwrap();
    // Rien n'a bougé (suppression d'une référence déjà absente…) : l'ordre gardé.
    if !(expected == history::Source::Incremental && source == history::Source::Memory) {
        assert_eq!(source, expected);
    }
    let full = history::ordered_ids_uncached(&repo, None, &stashes, &[]).unwrap();
    assert_eq!(ids.len(), full.len());
    let got: HashSet<_> = ids.iter().collect();
    assert_eq!(got, full.iter().collect::<HashSet<_>>());
    let at: HashMap<git2::Oid, usize> = ids.iter().enumerate().map(|(i, id)| (*id, i)).collect();
    for (i, id) in ids.iter().enumerate() {
        for parent in repo.find_commit(*id).unwrap().parent_ids() {
            if let Some(&j) = at.get(&parent) {
                assert!(j > i, "{id} doit précéder son parent {parent}");
            }
        }
    }
}

/// Commit hors de HEAD (comme un fetch) : renvoie son identifiant.
fn detached_commit(r: &Repo, parent: git2::Oid, file: &str, message: &str) -> git2::Oid {
    let repo = git2::Repository::open(&r.path).unwrap();
    let parent = repo.find_commit(parent).unwrap();
    let mut index = git2::Index::new().unwrap();
    index.read_tree(&parent.tree().unwrap()).unwrap();
    let blob = repo.blob(message.as_bytes()).unwrap();
    index
        .add(&git2::IndexEntry {
            ctime: git2::IndexTime::new(0, 0),
            mtime: git2::IndexTime::new(0, 0),
            dev: 0,
            ino: 0,
            mode: 0o100644,
            uid: 0,
            gid: 0,
            file_size: message.len() as u32,
            id: blob,
            flags: file.len() as u16,
            flags_extended: 0,
            path: file.as_bytes().to_vec(),
        })
        .unwrap();
    let tree = repo.find_tree(index.write_tree_to(&repo).unwrap()).unwrap();
    let sig = repo.signature().unwrap();
    repo.commit(None, &sig, &sig, message, &tree, &[&parent])
        .unwrap()
}

#[test]
fn historique_mis_a_jour_par_morceaux() {
    use history::Source::*;
    let r = Repo::new();
    let first = git2::Oid::from_str(&r.commit("a.txt", "1", "un")).unwrap();
    r.commit("a.txt", "2", "deux");
    check_order(&r, &[], Full);
    check_order(&r, &[], Memory);
    let repo = git2::Repository::open(&r.path).unwrap();

    // Commit sur la branche courante.
    let head = git2::Oid::from_str(&r.commit("a.txt", "3", "trois")).unwrap();
    check_order(&r, &[], Incremental);
    // Nouvelle branche sur un commit existant, puis commits distants (fetch).
    repo.branch("ancienne", &repo.find_commit(first).unwrap(), false)
        .unwrap();
    check_order(&r, &[], Incremental);
    let remote = detached_commit(&r, first, "b.txt", "distant 1");
    let remote = detached_commit(&r, remote, "b.txt", "distant 2");
    repo.reference("refs/remotes/origin/main", remote, true, "fetch")
        .unwrap();
    check_order(&r, &[], Incremental);
    // Fusion du distant dans la branche courante.
    let sig = repo.signature().unwrap();
    let ours = repo.find_commit(head).unwrap();
    let theirs = repo.find_commit(remote).unwrap();
    let merged = repo
        .commit(
            Some("HEAD"),
            &sig,
            &sig,
            "fusion",
            &ours.tree().unwrap(),
            &[&ours, &theirs],
        )
        .unwrap();
    check_order(&r, &[], Incremental);
    // Branche supprimée, ses commits restent accessibles depuis HEAD.
    repo.find_branch("ancienne", git2::BranchType::Local)
        .unwrap()
        .delete()
        .unwrap();
    check_order(&r, &[], Incremental);
    // Remise ajoutée puis supprimée.
    r.write("a.txt", "modifié");
    let mut stash_repo = git2::Repository::open(&r.path).unwrap();
    let stash = stash_repo.stash_save(&sig, "wip", None).unwrap();
    check_order(&r, &[stash], Incremental);
    check_order(&r, &[], Incremental);
    // Branche distante réécrite (push --force) : ses anciens commits restent (fusionnés).
    let rewritten = detached_commit(&r, first, "c.txt", "réécrit");
    repo.reference("refs/remotes/origin/main", rewritten, true, "force")
        .unwrap();
    check_order(&r, &[], Incremental);
    // Réécrite encore : le commit « réécrit », pointé par elle seule, disparaît.
    let again = detached_commit(&r, first, "c.txt", "réécrit encore");
    repo.reference("refs/remotes/origin/main", again, true, "force")
        .unwrap();
    check_order(&r, &[], Incremental);
    // Branche supprimée dont les commits disparaissent.
    let lonely = detached_commit(&r, merged, "d.txt", "isolé");
    repo.reference("refs/heads/isolee", lonely, true, "isolée")
        .unwrap();
    check_order(&r, &[], Incremental);
    repo.find_reference("refs/heads/isolee")
        .unwrap()
        .delete()
        .unwrap();
    check_order(&r, &[], Incremental);
}

#[test]
fn historique_relu_depuis_le_disque() {
    use history::Source::*;
    let r = Repo::new();
    r.commit("a.txt", "1", "un");
    r.commit("a.txt", "2", "deux");
    check_order(&r, &[], Full);
    let repo = git2::Repository::open(&r.path).unwrap();
    let file = repo.path().join("gitsune").join("history-order");
    // L'écriture se fait en arrière-plan.
    for _ in 0..200 {
        if file.exists() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    assert!(file.exists());
    // « Redémarrage » : plus rien en mémoire, l'ordre vient du fichier.
    history::forget(repo.path());
    check_order(&r, &[], Disk);
    // Redémarrage après un commit fait ailleurs : fichier + mise à jour par morceaux.
    history::forget(repo.path());
    r.commit("a.txt", "3", "trois");
    check_order(&r, &[], Incremental);
    // Fichier abîmé : ignoré.
    history::forget(repo.path());
    std::thread::sleep(std::time::Duration::from_millis(100));
    std::fs::write(&file, b"GSHO\x01\x00\x00\x00garbage").unwrap();
    check_order(&r, &[], Full);
}

#[test]
fn historique_par_morceaux_sur_des_operations_au_hasard() {
    for seed in [0x5eed, 7, 2024] {
        operations_au_hasard(seed);
    }
}

fn operations_au_hasard(mut seed: u64) {
    // Générateur pseudo-aléatoire déterministe (reproductible).
    let mut next = |n: usize| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((seed >> 33) as usize) % n
    };
    let r = Repo::new();
    r.commit("a.txt", "0", "racine");
    let repo = git2::Repository::open(&r.path).unwrap();
    let sig = repo.signature().unwrap();
    let mut commits: Vec<git2::Oid> = vec![repo.head().unwrap().target().unwrap()];
    check_order(&r, &[], history::Source::Full);
    for step in 0..80 {
        let refs: Vec<String> = repo
            .references()
            .unwrap()
            .flatten()
            .filter_map(|r| r.name().ok().map(str::to_string))
            .filter(|n| n.starts_with("refs/heads/x") || n.starts_with("refs/tags/"))
            .collect();
        match next(6) {
            // Nouveau commit sur une base au hasard, pointé par une branche (nouvelle ou non).
            0 | 1 => {
                let base = commits[next(commits.len())];
                let id = detached_commit(&r, base, "f.txt", &format!("c{step}"));
                commits.push(id);
                let name = format!("refs/heads/x{}", next(5));
                repo.reference(&name, id, true, "move").unwrap();
            }
            // Fusion de deux commits.
            2 => {
                let a = repo.find_commit(commits[next(commits.len())]).unwrap();
                let b = repo.find_commit(commits[next(commits.len())]).unwrap();
                if a.id() != b.id() {
                    let id = repo
                        .commit(
                            None,
                            &sig,
                            &sig,
                            &format!("m{step}"),
                            &a.tree().unwrap(),
                            &[&a, &b],
                        )
                        .unwrap();
                    commits.push(id);
                    repo.reference(&format!("refs/heads/x{}", next(5)), id, true, "merge")
                        .unwrap();
                }
            }
            // Branche ou tag supprimé.
            3 if !refs.is_empty() => {
                repo.find_reference(&refs[next(refs.len())])
                    .unwrap()
                    .delete()
                    .unwrap();
            }
            // Tag annoté sur un commit au hasard.
            4 => {
                let target = repo
                    .find_object(commits[next(commits.len())], None)
                    .unwrap();
                let _ = repo.tag(&format!("t{step}"), &target, &sig, "tag", true);
            }
            // Branche déplacée n'importe où (réécriture).
            _ => {
                let id = commits[next(commits.len())];
                repo.reference(&format!("refs/heads/x{}", next(5)), id, true, "reset")
                    .unwrap();
            }
        }
        check_order(&r, &[], history::Source::Incremental);
    }
}

#[test]
fn comptes_de_lignes_du_statut_en_cache() {
    let r = Repo::new();
    r.commit("a.txt", "1\n2\n3\n", "un");
    let past = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    let set_past = |file: &str| {
        let f = std::fs::File::options()
            .write(true)
            .open(r.path.join(file))
            .unwrap();
        f.set_modified(past).unwrap();
    };
    let counts = |r: &Repo| {
        let s = diff::status(r.p(), true).unwrap();
        s.unstaged
            .iter()
            .map(|f| (f.path.clone(), f.additions, f.deletions))
            .collect::<Vec<_>>()
    };
    // Fichier récent : compté à chaque fois.
    r.write("a.txt", "1\n2\n3\n4\n5\n");
    assert_eq!(counts(&r), vec![("a.txt".to_string(), 2, 0)]);
    // Fichier ancien : compté une fois, puis repris du cache.
    set_past("a.txt");
    assert_eq!(counts(&r), vec![("a.txt".to_string(), 2, 0)]);
    assert_eq!(counts(&r), vec![("a.txt".to_string(), 2, 0)]);
    // Modifié (taille différente), même date : recompté.
    r.write("a.txt", "1\n");
    set_past("a.txt");
    assert_eq!(counts(&r), vec![("a.txt".to_string(), 0, 2)]);
    // Indexé : le compte côté index suit les blobs.
    index::stage(r.p(), &["a.txt".to_string()]).unwrap();
    let s = diff::status(r.p(), true).unwrap();
    assert_eq!((s.staged[0].additions, s.staged[0].deletions), (0, 2));
    assert!(s.unstaged.is_empty());
}

/// Chemins et états d'un `WorkingStatus`, pour comparer deux calculs.
fn status_keys(s: &WorkingStatus) -> Vec<String> {
    let line = |side: &str, f: &FileChange| {
        format!(
            "{side} {:?} {} {:?} {} {} {}",
            f.status, f.path, f.old_path, f.additions, f.deletions, f.directory
        )
    };
    let mut keys: Vec<String> = s
        .staged
        .iter()
        .map(|f| line("S", f))
        .chain(s.unstaged.iter().map(|f| line("U", f)))
        .chain(s.conflicted.iter().map(|f| line("C", f)))
        .collect();
    keys.sort();
    keys
}

#[test]
fn etat_en_parallele_identique() {
    let r = Repo::new();
    for i in 0..30 {
        r.write(
            &format!("d{}/s{}/f{i}.txt", i % 4, i % 3),
            &format!("{i}\n"),
        );
    }
    r.write("racine.txt", "r\n");
    r.write("d1x/f.txt", "préfixe proche de d1\n");
    let all: Vec<String> = git2::Repository::open(r.p())
        .map(|_| {
            let mut v = Vec::new();
            for i in 0..30 {
                v.push(format!("d{}/s{}/f{i}.txt", i % 4, i % 3));
            }
            v.push("racine.txt".into());
            v.push("d1x/f.txt".into());
            v
        })
        .unwrap();
    index::stage(r.p(), &all).unwrap();
    index::commit(r.p(), "base", false).unwrap();
    // Modifié, supprimé, indexé, renommé dans l'index, non suivi (fichier, dossier), dossier
    // entier supprimé.
    r.write("d0/s0/f0.txt", "modifié\n");
    std::fs::remove_file(r.path.join("d1/s1/f1.txt")).unwrap();
    r.write("d2/s2/f2.txt", "indexé\n");
    index::stage(r.p(), &["d2/s2/f2.txt".to_string()]).unwrap();
    std::fs::rename(r.path.join("d3/s0/f3.txt"), r.path.join("d3/s0/g3.txt")).unwrap();
    index::stage(
        r.p(),
        &["d3/s0/f3.txt".to_string(), "d3/s0/g3.txt".to_string()],
    )
    .unwrap();
    r.write("nouveau.txt", "n\n");
    r.write("neuf/a/b.txt", "n\n");
    r.write("d1/nouveau.txt", "n\n");
    std::fs::remove_dir_all(r.path.join("d1x")).unwrap();

    let single = diff::status_with(r.p(), usize::MAX, 100, true).unwrap();
    let parallel = diff::status_with(r.p(), 0, 100, true).unwrap();
    assert_eq!(status_keys(&single), status_keys(&parallel));
    let has = |s: &WorkingStatus, p: &str| s.unstaged.iter().any(|f| f.path == p);
    assert!(has(&parallel, "neuf/a/b.txt") && has(&parallel, "d1/nouveau.txt"));
    assert!(has(&parallel, "d1x/f.txt") && has(&parallel, "nouveau.txt"));
    assert!(parallel
        .staged
        .iter()
        .any(|f| f.status == ChangeStatus::Renamed && f.path == "d3/s0/g3.txt"));
}

#[test]
fn gros_dossier_non_suivi_d_un_bloc() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    for i in 0..12 {
        r.write(&format!("modules/p{}/f{i}.js", i % 3), "x\n");
    }
    r.write("petit/un.txt", "1\n");
    r.write("petit/deux/trois.txt", "3\n");
    r.write("seul.txt", "s\n");
    // Dépôt imbriqué : jamais déplié.
    r.write("imbrique/x.txt", "x\n");
    git2::Repository::init(r.path.join("imbrique")).unwrap();

    let status = diff::status_with(r.p(), usize::MAX, 8, true).unwrap();
    let paths: Vec<(&str, bool)> = status
        .unstaged
        .iter()
        .map(|f| (f.path.as_str(), f.directory))
        .collect();
    assert!(paths.contains(&("modules", true)), "{paths:?}");
    assert!(paths.contains(&("imbrique", true)), "{paths:?}");
    assert!(paths.contains(&("petit/un.txt", false)), "{paths:?}");
    assert!(
        paths.contains(&("petit/deux/trois.txt", false)),
        "{paths:?}"
    );
    assert!(paths.contains(&("seul.txt", false)), "{paths:?}");
    assert!(!paths.iter().any(|(p, _)| p.starts_with("modules/")));
    // Avec assez de place, tout est déplié (sauf le dépôt imbriqué).
    let all = diff::status_with(r.p(), usize::MAX, 1000, true).unwrap();
    assert_eq!(
        all.unstaged
            .iter()
            .filter(|f| f.path.starts_with("modules/"))
            .count(),
        12
    );
    // Indexer le dossier d'un bloc indexe tout son contenu.
    index::stage(r.p(), &["modules".to_string()]).unwrap();
    let after = diff::status_with(r.p(), usize::MAX, 8, true).unwrap();
    assert_eq!(
        after
            .staged
            .iter()
            .filter(|f| f.path.starts_with("modules/"))
            .count(),
        12
    );
}

#[test]
fn detail_sans_lignes() {
    let r = Repo::new();
    r.commit("a.txt", "a\nb\n", "c1");
    r.write("b.txt", "1\n2\n3\n");
    r.write("a.txt", "a\n");
    index::stage(r.p(), &["a.txt".to_string(), "b.txt".to_string()]).unwrap();
    let id = index::commit(r.p(), "c2", false).unwrap();
    let with = diff::commit_detail(r.p(), &id, true).unwrap();
    assert_eq!((with.additions, with.deletions), (3, 1));
    assert_eq!(with.files.len(), 2);
    let without = diff::commit_detail(r.p(), &id, false).unwrap();
    assert_eq!(without.files.len(), 2);
    assert_eq!((without.additions, without.deletions), (0, 0));
    assert!(without
        .files
        .iter()
        .all(|f| f.additions == 0 && f.deletions == 0));
}

#[test]
fn coupure_de_transfert_reconnue() {
    use git2::{ErrorClass as C, ErrorCode as G};
    let code = |class, message: &str| {
        crate::Error::from(git2::Error::new(G::GenericError, class, message)).code
    };
    // Coupures en plein transfert (HTTPS, SSH, paquet tronqué) : nouvelle tentative possible.
    assert_eq!(code(C::Net, "early EOF"), ErrorCode::TransportInterrupted);
    assert_eq!(
        code(C::Ssl, "SSL error: unexpected eof while reading"),
        ErrorCode::TransportInterrupted
    );
    assert_eq!(
        code(
            C::Os,
            "failed to receive response: Connection reset by peer"
        ),
        ErrorCode::TransportInterrupted
    );
    assert_eq!(
        code(C::Indexer, "unexpected EOF"),
        ErrorCode::TransportInterrupted
    );
    // Les autres erreurs réseau gardent leur code.
    assert_eq!(
        code(C::Net, "failed to resolve address"),
        ErrorCode::Network
    );
    assert_eq!(
        crate::Error::from(git2::Error::new(G::Auth, C::Http, "unexpected EOF")).code,
        ErrorCode::AuthFailed
    );
    // Une récupération qui échoue durablement ne boucle pas.
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", "/chemin/qui/n/existe/pas.git").unwrap();
    let started = std::time::Instant::now();
    assert!(remote::fetch(
        a.p(),
        &FetchOptions::default(),
        &NoCredentials,
        &no_progress()
    )
    .is_err());
    assert!(started.elapsed() < std::time::Duration::from_millis(1400));
}

// Hook en bash rendu exécutable par chmod : Unix, comme les autres tests de hooks.
#[cfg(unix)]
#[test]
fn tirage_avec_hook_bash_et_entree_fermee() {
    use crate::lfs::GitRuntime;
    use std::os::unix::fs::PermissionsExt;
    // Comme git : le shebang du hook choisit l'interpréteur (syntaxe bash acceptée) et son
    // entrée standard est fermée (un `read` ne bloque pas et ne fait pas échouer le tirage).
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let progress = no_progress();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let parent = tempfile::tempdir().unwrap();
    let cloned = remote::clone(
        &CloneOptions {
            url: url.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("b".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    configure(Path::new(&cloned));
    let seen = Path::new(&cloned).join(".git").join("post-merge.txt");
    for name in ["post-merge", "reference-transaction"] {
        let hook = Path::new(&cloned).join(".git").join("hooks").join(name);
        std::fs::write(
            &hook,
            format!(
                "#!/bin/bash\nif [[ -n \"$1\" ]]; then read -r line || true; echo \"{name} $1\" >> '{}'; fi\n",
                seen.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let c2 = a.commit("a.txt", "a2\n", "second");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let context = hooks::HookContext {
        runtime: GitRuntime::new(None),
        verify: true,
        global: GlobalHooks::default(),
    };
    let path = cloned.clone();
    let outcome = hooks::with_hooks(context, || {
        hooks::ref_transaction(&path, || {
            remote::pull(
                &path,
                &PullOptions::default(),
                &NoCredentials,
                &no_progress(),
            )
        })
    })
    .unwrap();
    assert_eq!(outcome, MergeOutcome::FastForward);
    assert_eq!(repo::info(&cloned).unwrap().head.commit, Some(c2));
    let text = std::fs::read_to_string(&seen).unwrap();
    assert!(text.contains("post-merge 0"), "{text}");
    assert!(text.contains("reference-transaction committed"), "{text}");
}

#[test]
fn identification_https_directe_et_erreurs_winhttp() {
    use git2::{ErrorClass as C, ErrorCode as G};
    use std::path::{Path, PathBuf};
    struct Compte;
    impl remote::CredentialProvider for Compte {
        fn https(&self, url: &str) -> Option<(String, String)> {
            url.contains("github.com")
                .then(|| ("moi".to_string(), "jeton".to_string()))
        }
        fn ssh_key(&self, _: &str) -> Option<(PathBuf, Option<String>)> {
            None
        }
        fn ssh_passphrase(&self, _: &Path) -> Option<String> {
            None
        }
    }
    // En-tête envoyé d'emblée : HTTPS avec un compte seulement, jamais en clair ni en SSH.
    assert_eq!(
        remote::auth_header(&Compte, "https://github.com/a/b.git").as_deref(),
        Some("Authorization: Basic bW9pOmpldG9u")
    );
    assert_eq!(
        remote::auth_header(&Compte, "http://github.com/a/b.git"),
        None
    );
    assert_eq!(remote::auth_header(&Compte, "git@github.com:a/b.git"), None);
    assert_eq!(
        remote::auth_header(&Compte, "https://gitlab.com/a/b.git"),
        None
    );
    assert_eq!(
        remote::auth_header(&remote::NoCredentials, "https://github.com/a/b"),
        None
    );

    // WinHTTP (Windows) : échec « système » pendant l'échange, classé réseau ou identification.
    let progress = |_: remote::Progress| {};
    let throttle = remote::Throttle::new(&progress);
    let winhttp = git2::Error::new(
        G::GenericError,
        C::Os,
        "failed to parse supported auth schemes: The operation identifier is not valid",
    );
    assert_eq!(throttle.error(winhttp).code, ErrorCode::AuthFailed);
    let other = git2::Error::new(G::GenericError, C::Os, "failed to send request");
    assert_eq!(throttle.error(other).code, ErrorCode::Network);
}

#[test]
fn assistants_ia_catalogue_et_etats() {
    let a = Repo::new();
    a.commit("AGENTS.md", "# Consignes\n", "agents");
    a.commit("CLAUDE.md", "@AGENTS.md\n", "claude");
    a.commit("docs/AGENTS.md", "# Docs\n", "agents imbriqué");
    a.write("AGENTS.md", "# Consignes modifiées\n");
    a.write(
        ".github/instructions/rust.instructions.md",
        "---\napplyTo: \"crates/**/*.rs\"\n---\nRust idiomatique.\n",
    );
    a.write(
        ".claude/skills/revue/SKILL.md",
        "---\nname: revue-code\ndescription: >\n  Relit un diff\n  et liste les risques.\n---\n# Revue\n",
    );
    a.write(".claude/skills/revue/scripts/check.sh", "echo ok\n");
    a.write(".claude/skills/sans-skill/notes.md", "pas de SKILL.md\n");
    a.write(
        ".claude/commands/outils/release.md",
        "Prépare une release.\n",
    );
    a.write(
        ".github/prompts/tests.prompt.md",
        "---\ndescription: Écrit des tests\n---\n",
    );
    a.write("src/module/CLAUDE.md", "Module.\n");
    a.write("CLAUDE.local.md", "Mes notes.\n");
    a.write(".gitignore", "CLAUDE.local.md\n");
    a.write(".claude/settings.json", "{}\n");

    let found = ai::ai_files(a.p()).unwrap();
    let get = |p: &str| {
        found
            .files
            .iter()
            .find(|f| f.path == p)
            .unwrap_or_else(|| panic!("{p} absent de {:?}", found.files))
    };
    assert!(!found.truncated);
    assert_eq!(get("AGENTS.md").state, AiFileState::Modified);
    assert_eq!(
        get("AGENTS.md").tools,
        vec![AiTool::Codex, AiTool::Copilot, AiTool::Cursor]
    );
    assert_eq!(get("CLAUDE.md").state, AiFileState::Tracked);
    assert_eq!(get("docs/AGENTS.md").scope.as_deref(), Some("docs"));
    assert_eq!(
        get("src/module/CLAUDE.md").scope.as_deref(),
        Some("src/module")
    );
    assert_eq!(get("src/module/CLAUDE.md").state, AiFileState::Untracked);
    let rust = get(".github/instructions/rust.instructions.md");
    assert_eq!(rust.apply_to.as_deref(), Some("crates/**/*.rs"));
    assert_eq!(rust.tools, vec![AiTool::Copilot]);
    let skill = get(".claude/skills/revue/SKILL.md");
    assert_eq!(skill.kind, AiKind::Skill);
    assert_eq!(skill.name.as_deref(), Some("revue-code"));
    assert_eq!(
        skill.description.as_deref(),
        Some("Relit un diff et liste les risques.")
    );
    assert_eq!(skill.extra_files, 1);
    assert!(!found.files.iter().any(|f| f.path.contains("sans-skill")));
    assert_eq!(
        get(".claude/commands/outils/release.md").kind,
        AiKind::Prompt
    );
    assert_eq!(
        get(".github/prompts/tests.prompt.md")
            .description
            .as_deref(),
        Some("Écrit des tests")
    );
    let local = get("CLAUDE.local.md");
    assert!(local.local);
    assert_eq!(local.state, AiFileState::Ignored);
    assert_eq!(get(".claude/settings.json").kind, AiKind::Settings);
    // Instructions avant skills, prompts, agents, réglages ; la racine avant l'imbriqué.
    let kinds: Vec<AiKind> = found.files.iter().map(|f| f.kind).collect();
    let mut sorted = kinds.clone();
    sorted.sort();
    assert_eq!(kinds, sorted);
    assert_eq!(found.files[0].path, "AGENTS.md");

    // Fichier à créer : outils qui le liront.
    assert!(ai::tools_for(".github/skills/x/SKILL.md").contains(&AiTool::Copilot));
    assert!(ai::tools_for("docs/CLAUDE.md").contains(&AiTool::Claude));
    assert!(ai::tools_for("README.md").is_empty());
}

#[test]
fn assistants_ia_en_tete_yaml() {
    let fm = ai::parse_frontmatter(
        "---\nname: 'docs'\ndescription: Une ligne\nglobs: [\"*.ts\", \"*.tsx\"]\nautre: x\n---\nCorps\n",
    );
    assert_eq!(fm.name.as_deref(), Some("docs"));
    assert_eq!(fm.description.as_deref(), Some("Une ligne"));
    assert_eq!(fm.apply_to.as_deref(), Some("*.ts, *.tsx"));
    assert_eq!(
        ai::parse_frontmatter("# Pas d'en-tête\nname: x\n"),
        ai::Frontmatter::default()
    );
    // Fin de ligne Windows et BOM.
    let fm = ai::parse_frontmatter("\u{feff}---\r\nname: x\r\n---\r\n");
    assert_eq!(fm.name.as_deref(), Some("x"));
}

#[test]
fn fichiers_du_depot_acces_sur() {
    let a = Repo::new();
    // Lecture d'un fichier absent : vide ; écriture avec création des dossiers.
    assert_eq!(
        ai::read_repo_file(a.p(), ".claude/skills/x/SKILL.md").unwrap(),
        ""
    );
    ai::write_repo_file(a.p(), ".claude\\skills\\x\\SKILL.md", "# X\n").unwrap();
    assert_eq!(a.read(".claude/skills/x/SKILL.md"), "# X\n");
    assert_eq!(
        ai::read_repo_file(a.p(), "./.claude/skills/x/SKILL.md").unwrap(),
        "# X\n"
    );
    // Chemins refusés : sortie du dépôt, absolu, .git, vide.
    for bad in [
        "../dehors.md",
        "docs/../../dehors.md",
        "/etc/passwd",
        "C:/Windows/win.ini",
        ".git/config",
        "sous/.GIT/hooks/pre-commit",
        "",
        ".",
    ] {
        let e = ai::write_repo_file(a.p(), bad, "x").unwrap_err();
        assert_eq!(e.code, ErrorCode::UnsafePath, "{bad}");
        assert_eq!(
            ai::read_repo_file(a.p(), bad).unwrap_err().code,
            ErrorCode::UnsafePath,
            "{bad}"
        );
    }
    // Lien symbolique vers l'extérieur : refusé.
    #[cfg(unix)]
    {
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), a.path.join("lien")).unwrap();
        assert_eq!(
            ai::write_repo_file(a.p(), "lien/fuite.md", "x")
                .unwrap_err()
                .code,
            ErrorCode::UnsafePath
        );
        assert!(!outside.path().join("fuite.md").exists());
    }
    // Trop volumineux, binaire.
    a.write("gros.md", &"x".repeat(ai::MAX_READ as usize + 1));
    assert_eq!(
        ai::read_repo_file(a.p(), "gros.md").unwrap_err().code,
        ErrorCode::FileTooLarge
    );
    std::fs::write(a.path.join("image.md"), [0xff, 0xfe, 0x00, 0x80]).unwrap();
    assert_eq!(
        ai::read_repo_file(a.p(), "image.md").unwrap_err().code,
        ErrorCode::NotText
    );
    // Suppression : le fichier puis les dossiers devenus vides.
    ai::delete_repo_file(a.p(), ".claude/skills/x/SKILL.md").unwrap();
    assert!(!a.path.join(".claude").exists());
    ai::delete_repo_file(a.p(), "absent.md").unwrap();
}

#[test]
fn branche_suivie_supprimee_puis_changee() {
    let r = Repo::new();
    let first = r.commit("a.txt", "1", "un");
    let repo = git2::Repository::open(r.p()).unwrap();
    repo.remote("origin", "https://exemple.fr/x.git").unwrap();
    let id = first.parse().unwrap();
    repo.reference("refs/remotes/origin/fonction", id, true, "")
        .unwrap();
    repo.reference("refs/remotes/origin/autre", id, true, "")
        .unwrap();
    let head = repo.head().unwrap().shorthand().unwrap().to_string();
    ops::set_upstream(r.p(), &head, Some("origin/fonction")).unwrap();
    let local = |refs: &[RefInfo]| refs.iter().find(|x| x.shorthand == head).cloned().unwrap();
    let info = local(&repo::refs(r.p()).unwrap());
    assert_eq!(info.upstream.as_deref(), Some("origin/fonction"));
    assert!(!info.upstream_gone);

    // Supprimée sur le serveur puis élaguée au fetch : la branche reste configurée, absente.
    repo.find_reference("refs/remotes/origin/fonction")
        .unwrap()
        .delete()
        .unwrap();
    let info = local(&repo::refs(r.p()).unwrap());
    assert_eq!(info.upstream.as_deref(), Some("origin/fonction"));
    assert!(info.upstream_gone);
    assert!(repo::info(r.p()).unwrap().head.upstream_gone);

    // Nouvelle branche suivie, puis plus aucune.
    ops::set_upstream(r.p(), &head, Some("origin/autre")).unwrap();
    let info = local(&repo::refs(r.p()).unwrap());
    assert_eq!(info.upstream.as_deref(), Some("origin/autre"));
    assert!(!info.upstream_gone);
    ops::set_upstream(r.p(), &head, None).unwrap();
    assert_eq!(local(&repo::refs(r.p()).unwrap()).upstream, None);
}

/* ── Paramètres du dépôt ─────────────────────────────────────────────────── */

/// Aucun niveau supérieur : ni configuration globale, ni espace de travail.
fn no_rules() -> rules::RuleFiles {
    rules::RuleFiles {
        global: None,
        common: std::env::temp_dir()
            .join("gitsune-tests-sans-regles")
            .join("common.gitconfig"),
        workspaces_dir: std::env::temp_dir().join("gitsune-tests-sans-espaces"),
    }
}

fn log_hiding(path: &str, hidden: &[&str]) -> Vec<CommitSummary> {
    repo::log(
        path,
        &LogOptions {
            skip: 0,
            limit: 1000,
            include_stashes: false,
            branch: None,
            hidden: hidden.iter().map(|s| s.to_string()).collect(),
        },
    )
    .unwrap()
    .commits
}

#[test]
fn branches_masquees_hors_du_graphe() {
    let r = Repo::new();
    r.commit("a.txt", "1", "base");
    ops::create_branch(r.p(), "dependabot/npm/vite", "main", true).unwrap();
    r.commit("b.txt", "1", "maj vite");
    ops::create_branch(r.p(), "feature/x", "main", true).unwrap();
    r.commit("c.txt", "1", "fonction x");
    ops::checkout(r.p(), "main").unwrap();
    r.commit("a.txt", "2", "suite");

    let summaries =
        |log: Vec<CommitSummary>| log.into_iter().map(|c| c.summary).collect::<Vec<_>>();
    let all = summaries(log_hiding(r.p(), &[]));
    assert!(all.contains(&"maj vite".to_string()));
    // Masquée : ses commits disparaissent (le cache suit les motifs), les autres restent.
    let hidden = summaries(log_hiding(r.p(), &["dependabot/*"]));
    assert!(!hidden.contains(&"maj vite".to_string()), "{hidden:?}");
    assert!(hidden.contains(&"fonction x".to_string()));
    assert_eq!(hidden.len(), all.len() - 1);
    // Le même résultat qu'un parcours complet, depuis le cache puis sans lui.
    let repo = git2::Repository::open(r.p()).unwrap();
    let none = std::collections::HashSet::new();
    let pattern = vec!["dependabot/*".to_string()];
    assert_eq!(
        *history::ordered_ids(&repo, None, &none, &pattern).unwrap(),
        history::ordered_ids_uncached(&repo, None, &none, &pattern).unwrap()
    );
    // Retour à toutes les branches (même date partout : l'ordre entre branches peut varier).
    let mut back = summaries(log_hiding(r.p(), &[]));
    let mut expected = all.clone();
    back.sort();
    expected.sort();
    assert_eq!(back, expected);
    // La branche courante n'est jamais perdue : HEAD reste parcourue.
    ops::checkout(r.p(), "feature/x").unwrap();
    let hidden = summaries(log_hiding(r.p(), &["feature/*", "dependabot/*"]));
    assert!(hidden.contains(&"fonction x".to_string()));
}

/// Règles communes et d'espace de travail : les motifs effectifs masquent les branches de
/// l'historique, et l'ordre en cache suit leurs changements ; un dépôt peut s'en passer.
#[test]
fn regles_heritees_appliquees_a_l_historique() {
    let r = Repo::new();
    r.commit("a.txt", "1", "base");
    ops::create_branch(r.p(), "dependabot/npm/vite", "main", true).unwrap();
    r.commit("b.txt", "1", "maj vite");
    ops::create_branch(r.p(), "renovate/serde", "main", true).unwrap();
    r.commit("c.txt", "1", "maj serde");
    ops::checkout(r.p(), "main").unwrap();
    r.commit("a.txt", "2", "suite");

    let dir = tempfile::tempdir().unwrap();
    let files = rules::RuleFiles {
        global: Some(dir.path().join(".gitconfig")),
        common: dir.path().join("common.gitconfig"),
        workspaces_dir: dir.path().join("workspaces"),
    };
    // L'espace de travail : le dossier parent du dépôt.
    let root = r.path.parent().unwrap().to_string_lossy().into_owned();
    let roots = vec![root.clone()];
    rules::set_common_rules(
        &files,
        &RepoSettings {
            protected_branches: vec!["main".into()],
            hidden_branches: vec!["dependabot/*".into()],
            ..Default::default()
        },
    )
    .unwrap();
    let summaries = |hidden: &[String]| {
        let hidden: Vec<&str> = hidden.iter().map(String::as_str).collect();
        log_hiding(r.p(), &hidden)
            .into_iter()
            .map(|c| c.summary)
            .collect::<Vec<_>>()
    };

    let info = repo_settings::repo_settings(r.p(), &files, &roots).unwrap();
    assert!(info.inherit);
    assert_eq!(info.workspace.as_ref().unwrap().root, root);
    assert_eq!(info.common.protected_branches, ["main"]);
    assert!(info.settings.hidden_branches.is_empty());
    assert_eq!(info.effective.hidden_branches, ["dependabot/*"]);
    let shown = summaries(&info.effective.hidden_branches);
    assert!(!shown.contains(&"maj vite".to_string()), "{shown:?}");
    assert!(shown.contains(&"maj serde".to_string()));

    // Une règle de l'espace s'ajoute : l'historique (en cache) suit les nouveaux motifs.
    rules::set_workspace_rules(
        &files,
        &root,
        &RepoSettings {
            hidden_branches: vec!["renovate/*".into()],
            ..Default::default()
        },
    )
    .unwrap();
    let info = repo_settings::repo_settings(r.p(), &files, &roots).unwrap();
    assert_eq!(
        info.effective.hidden_branches,
        ["dependabot/*", "renovate/*"]
    );
    let shown = summaries(&info.effective.hidden_branches);
    assert!(!shown.contains(&"maj serde".to_string()), "{shown:?}");
    assert!(!shown.contains(&"maj vite".to_string()));
    assert!(shown.contains(&"suite".to_string()));

    // Le dépôt se passe des règles héritées : tout réapparaît.
    let info = repo_settings::set_repo_inherit(r.p(), false, &files, &roots).unwrap();
    assert!(!info.inherit);
    assert!(info.effective.hidden_branches.is_empty());
    assert!(info.effective.protected_branches.is_empty());
    assert_eq!(summaries(&info.effective.hidden_branches).len(), 4);
    let text = std::fs::read_to_string(r.path.join(".git/config")).unwrap();
    assert!(text.contains("inherit = false"), "{text}");
    // Retour au défaut : la clé disparaît.
    let info = repo_settings::set_repo_inherit(r.p(), true, &files, &roots).unwrap();
    assert!(info.inherit);
    let text = std::fs::read_to_string(r.path.join(".git/config")).unwrap();
    assert!(!text.contains("inherit"), "{text}");
}

/// Restes de la 0.2 dans un dépôt (types et blocage sans `gitsune.convention`, laissés par
/// le choix « Aucune ») : ils ne masquent pas la convention héritée, et disparaissent au
/// prochain enregistrement des paramètres du dépôt.
#[test]
fn restes_de_convention_sans_effet() {
    let r = Repo::new();
    r.commit("a.txt", "1", "base");
    let dir = tempfile::tempdir().unwrap();
    let files = rules::RuleFiles {
        global: Some(dir.path().join(".gitconfig")),
        common: dir.path().join("common.gitconfig"),
        workspaces_dir: dir.path().join("workspaces"),
    };
    rules::set_common_rules(
        &files,
        &RepoSettings {
            convention: Some(CommitConvention::Conventional),
            convention_types: vec!["feat".into(), "fix".into()],
            ..Default::default()
        },
    )
    .unwrap();
    {
        let repo = git2::Repository::open(r.p()).unwrap();
        let mut config = repo
            .config()
            .unwrap()
            .open_level(git2::ConfigLevel::Local)
            .unwrap();
        config.set_str("gitsune.conventionTypes", "chore").unwrap();
        config.set_bool("gitsune.blockNonConforming", true).unwrap();
    }
    let info = repo_settings::repo_settings(r.p(), &files, &[]).unwrap();
    assert_eq!(info.settings.convention, None);
    assert_eq!(
        info.effective.convention,
        Some(CommitConvention::Conventional)
    );
    assert_eq!(info.effective.convention_types, ["feat", "fix"]);
    assert!(!info.effective.block_non_conforming);
    // Enregistrer les paramètres tels quels efface les restes.
    let info = repo_settings::set_repo_settings(r.p(), &info.settings, &files, &[]).unwrap();
    assert!(info.settings.convention_types.is_empty());
    assert!(!info.settings.block_non_conforming);
    let text = std::fs::read_to_string(r.path.join(".git/config")).unwrap();
    assert!(!text.contains("conventionTypes"), "{text}");
    // « Aucune » explicite : le groupe hérité est bien remplacé.
    let none = RepoSettings {
        convention: Some(CommitConvention::None),
        ..info.settings.clone()
    };
    let info = repo_settings::set_repo_settings(r.p(), &none, &files, &[]).unwrap();
    assert_eq!(info.effective.convention, Some(CommitConvention::None));
    assert!(info.effective.convention_types.is_empty());
}

#[test]
fn parametres_du_depot_dans_la_configuration() {
    let r = Repo::new();
    let info = repo_settings::repo_settings(r.p(), &no_rules(), &[]).unwrap();
    assert_eq!(info.settings.main_branch, None);
    assert!(info.settings.hidden_branches.is_empty());
    r.write(".gitmessage", "feat: \n\n# Pourquoi ?\n");
    let settings = RepoSettings {
        main_branch: Some("develop".into()),
        protected_branches: vec!["main".into(), "release/*".into()],
        pull: Some(PullStrategy::Rebase),
        prune: Some(true),
        auto_fetch: Some(30),
        template: Some(".gitmessage".into()),
        hidden_branches: vec!["dependabot/*".into()],
        ..Default::default()
    };
    let info = repo_settings::set_repo_settings(r.p(), &settings, &no_rules(), &[]).unwrap();
    assert_eq!(info.settings, settings);
    assert_eq!(info.effective, settings);
    assert_eq!(
        info.template_text.as_deref(),
        Some("feat: \n\n# Pourquoi ?\n")
    );
    let text = std::fs::read_to_string(r.path.join(".git/config")).unwrap();
    assert!(text.contains("protected = release/*"), "{text}");
    assert!(text.contains("rebase = true"), "{text}");
}

#[test]
fn pull_en_avance_rapide_seulement() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let progress = no_progress();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let parent = tempfile::tempdir().unwrap();
    let cloned = remote::clone(
        &CloneOptions {
            url: url.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("b".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    configure(Path::new(&cloned));
    let b = Repo {
        _dir: tempfile::tempdir().unwrap(),
        path: PathBuf::from(&cloned),
    };
    let ff_only = PullOptions {
        ff_only: true,
        ..Default::default()
    };
    a.commit("a.txt", "a2\n", "second");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let outcome = remote::pull(b.p(), &ff_only, &NoCredentials, &progress).unwrap();
    assert_eq!(outcome, MergeOutcome::FastForward);
    let outcome = remote::pull(b.p(), &ff_only, &NoCredentials, &progress).unwrap();
    assert_eq!(outcome, MergeOutcome::UpToDate);
    // Branches divergentes : erreur claire, rien n'est fusionné.
    a.commit("a.txt", "a3\n", "troisième");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let local = b.commit("b.txt", "b\n", "local");
    let err = remote::pull(b.p(), &ff_only, &NoCredentials, &progress).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFastForward, "{err}");
    assert_eq!(err.subject.as_deref(), Some("origin/main"));
    assert_eq!(b.info().head.commit, Some(local));
}

/// Clé SSH sans phrase de passe pour signer ; `None` si ssh-keygen est absent.
fn ssh_signing_key(dir: &Path) -> Option<PathBuf> {
    let key = dir.join("signer");
    let ok = std::process::Command::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "", "-C", "gitsune-test", "-f"])
        .arg(&key)
        .status()
        .ok()?
        .success();
    ok.then_some(key)
}

fn signature_of(path: &str, id: &str) -> Option<String> {
    let repo = git2::Repository::open(path).unwrap();
    let id = git2::Oid::from_str(id).unwrap();
    repo.extract_signature(&id, None)
        .ok()
        .map(|(sig, _)| String::from_utf8_lossy(&sig).into_owned())
}

#[test]
fn commits_signes_avec_une_cle_ssh() {
    let keys = tempfile::tempdir().unwrap();
    let Some(key) = ssh_signing_key(keys.path()) else {
        eprintln!("ssh-keygen absent : test de signature SSH sauté");
        return;
    };
    let r = Repo::new();
    let first = r.commit("a.txt", "1", "non signé");
    assert!(signature_of(r.p(), &first).is_none());
    repo_settings::set_repo_settings(
        r.p(),
        &RepoSettings {
            signing: SigningSettings {
                enabled: Some(true),
                format: Some(SigningFormat::Ssh),
                key: Some(key.to_string_lossy().into_owned()),
                program: Some("ssh-keygen".into()),
            },
            ..Default::default()
        },
        &no_rules(),
        &[],
    )
    .unwrap();
    signing::test_signing(r.p()).unwrap();

    // Commit : signé, branche avancée, reflog écrit.
    let second = r.commit("a.txt", "2", "signé");
    let sig = signature_of(r.p(), &second).expect("signature");
    assert!(sig.starts_with("-----BEGIN SSH SIGNATURE-----"), "{sig}");
    assert_eq!(r.info().head.commit.as_deref(), Some(second.as_str()));
    assert_eq!(all_log(r.p())[1].id, first);
    let detail = diff::commit_detail(r.p(), &second, false).unwrap();
    assert!(detail.signed);
    assert!(!diff::commit_detail(r.p(), &first, false).unwrap().signed);
    {
        let repo = git2::Repository::open(r.p()).unwrap();
        let reflog = repo.reflog("refs/heads/main").unwrap();
        assert_eq!(
            reflog.get(0).unwrap().message().unwrap(),
            Some("commit: signé")
        );
    }

    // Amend : signé, mêmes parents.
    r.write("a.txt", "3");
    index::stage(r.p(), &["a.txt".to_string()]).unwrap();
    let amended = index::commit(r.p(), "signé (corrigé)", true).unwrap();
    assert!(signature_of(r.p(), &amended).is_some());
    let log = all_log(r.p());
    assert_eq!(log.len(), 2);
    assert_eq!(log[0].parents, vec![first.clone()]);

    // Cherry-pick et fusion avec commit de fusion : signés aussi.
    ops::create_branch(r.p(), "autre", &first, true).unwrap();
    let picked_from = r.commit("b.txt", "b", "à reprendre");
    ops::checkout(r.p(), "main").unwrap();
    assert_eq!(
        ops::cherry_pick(r.p(), &picked_from).unwrap(),
        MergeOutcome::Merged
    );
    let picked = r.info().head.commit.unwrap();
    assert!(signature_of(r.p(), &picked).is_some());
    ops::checkout(r.p(), "autre").unwrap();
    r.commit("c.txt", "c", "encore");
    ops::checkout(r.p(), "main").unwrap();
    let merged = ops::merge(r.p(), "autre", &MergeOptions::default()).unwrap();
    assert_eq!(merged, MergeOutcome::Merged);
    let merge_commit = r.info().head.commit.unwrap();
    assert!(signature_of(r.p(), &merge_commit).is_some());
    assert_eq!(all_log(r.p())[0].parents.len(), 2);

    // Revert : signé.
    assert_eq!(ops::revert(r.p(), &picked).unwrap(), MergeOutcome::Merged);
    assert!(signature_of(r.p(), &r.info().head.commit.unwrap()).is_some());

    // Clé introuvable : erreur `signingFailed`, rien n'est validé.
    let before = r.info().head.commit;
    let repo = git2::Repository::open(r.p()).unwrap();
    repo.config()
        .unwrap()
        .set_str("user.signingkey", "/introuvable/cle")
        .unwrap();
    r.write("a.txt", "4");
    index::stage(r.p(), &["a.txt".to_string()]).unwrap();
    let err = index::commit(r.p(), "refusé", false).unwrap_err();
    assert_eq!(err.code, ErrorCode::SigningFailed, "{err}");
    assert_eq!(err.subject.as_deref(), Some("ssh-keygen"));
    assert!(err.detail.is_some());
    assert_eq!(r.info().head.commit, before);
}

#[test]
fn premier_commit_signe_cree_la_branche() {
    let keys = tempfile::tempdir().unwrap();
    let Some(key) = ssh_signing_key(keys.path()) else {
        return;
    };
    let r = Repo::new();
    let repo = git2::Repository::open(r.p()).unwrap();
    let mut config = repo.config().unwrap();
    config.set_bool("commit.gpgsign", true).unwrap();
    config.set_str("gpg.format", "ssh").unwrap();
    config
        .set_str("user.signingkey", &key.to_string_lossy())
        .unwrap();
    config.set_str("gpg.ssh.program", "ssh-keygen").unwrap();
    let id = r.commit("a.txt", "1", "initial");
    assert!(signature_of(r.p(), &id).is_some());
    assert_eq!(r.info().head.branch.as_deref(), Some("main"));
    assert_eq!(r.info().head.commit, Some(id));
}

/// Signature OpenPGP réelle avec un trousseau gpg temporaire (Unix, gpg installé).
#[cfg(unix)]
#[test]
fn commit_signe_avec_gpg() {
    use std::os::unix::fs::PermissionsExt;
    let home = tempfile::tempdir().unwrap();
    let gpg_home = home.path().join("g");
    std::fs::create_dir(&gpg_home).unwrap();
    std::fs::set_permissions(&gpg_home, std::fs::Permissions::from_mode(0o700)).unwrap();
    let created = std::process::Command::new("gpg")
        .arg("--homedir")
        .arg(&gpg_home)
        .args([
            "--batch",
            "--passphrase",
            "",
            "--quick-gen-key",
            "Testeur <testeur@exemple.fr>",
            "ed25519",
            "sign",
            "never",
        ])
        .output();
    if !created.is_ok_and(|o| o.status.success()) {
        eprintln!("gpg absent ou inutilisable : test sauté");
        return;
    }
    // Programme de signature : gpg sur ce trousseau (comme un `gpg.program` personnalisé).
    let wrapper = home.path().join("gpg-test");
    std::fs::write(
        &wrapper,
        format!(
            "#!/bin/sh\nexec gpg --homedir '{}' --batch --pinentry-mode loopback --passphrase '' \"$@\"\n",
            gpg_home.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&wrapper, std::fs::Permissions::from_mode(0o755)).unwrap();
    let keys = signing::parse_gpg_keys(&String::from_utf8_lossy(
        &std::process::Command::new(&wrapper)
            .args(["--list-secret-keys", "--with-colons"])
            .output()
            .unwrap()
            .stdout,
    ));
    assert_eq!(keys.len(), 1, "{keys:?}");
    assert_eq!(keys[0].label, "Testeur <testeur@exemple.fr>");

    let r = Repo::new();
    repo_settings::set_repo_settings(
        r.p(),
        &RepoSettings {
            signing: SigningSettings {
                enabled: Some(true),
                format: Some(SigningFormat::Openpgp),
                key: Some(keys[0].id.clone()),
                program: Some(wrapper.to_string_lossy().into_owned()),
            },
            ..Default::default()
        },
        &no_rules(),
        &[],
    )
    .unwrap();
    let id = r.commit("a.txt", "1", "signé gpg");
    let sig = signature_of(r.p(), &id).expect("signature");
    assert!(sig.starts_with("-----BEGIN PGP SIGNATURE-----"), "{sig}");
    let _ = std::process::Command::new("gpgconf")
        .arg("--homedir")
        .arg(&gpg_home)
        .args(["--kill", "gpg-agent"])
        .status();
}

#[test]
fn attributs_apercu_et_renormalisation() {
    let r = Repo::new();
    git2::Repository::open(r.p())
        .unwrap()
        .config()
        .unwrap()
        .set_bool("core.autocrlf", false)
        .unwrap();
    r.commit("src/app.rs", "fn main() {}\r\n", "premier");
    r.commit("src/ui/logo.png", "png", "image");
    r.commit("logo.png", "png", "image racine");
    r.commit("docs/guide.md", "# Guide\r\n", "doc");

    // Une passe pour toutes les règles ; dossier et négation ne concernent aucun fichier.
    let draft = "# fins de ligne\n* text=auto\n*.png binary\n/docs/*.md diff=markdown\nsrc/ -text\n!*.rs eol=lf\n[attr]maison text\n";
    let preview = attributes::attributes_preview(r.p(), draft, Some("/src/ui/logo.png")).unwrap();
    assert_eq!(preview.files, 4);
    let counts: Vec<(usize, usize)> = preview.rules.iter().map(|m| (m.line, m.files)).collect();
    assert_eq!(counts, [(2, 4), (3, 2), (4, 1), (5, 0), (6, 0)]);
    assert_eq!(preview.rules[1].samples, ["logo.png", "src/ui/logo.png"]);
    assert_eq!(preview.probe, [2, 3]);

    // Écriture, puis renormalisation : les CRLF suivis passent en LF dans l'index.
    attributes::write_attributes(
        r.p(),
        AttributesTarget::Gitattributes,
        "* text=auto\n*.png binary\n",
    )
    .unwrap();
    assert_eq!(
        attributes::read_attributes(r.p(), AttributesTarget::Gitattributes).unwrap(),
        "* text=auto\n*.png binary\n"
    );
    assert_eq!(
        attributes::renormalize(r.p(), &crate::lfs::GitRuntime::default()).unwrap(),
        2
    );
    let repo = git2::Repository::open(r.p()).unwrap();
    let index = repo.index().unwrap();
    let blob = repo
        .find_blob(index.get_path(Path::new("src/app.rs"), 0).unwrap().id)
        .unwrap();
    assert_eq!(blob.content(), b"fn main() {}\n");
    assert_eq!(
        attributes::renormalize(r.p(), &crate::lfs::GitRuntime::default()).unwrap(),
        0
    );

    // Fichier local (.git/info/attributes).
    attributes::write_attributes(r.p(), AttributesTarget::Info, "*.bin -diff\n").unwrap();
    assert!(r.path.join(".git/info/attributes").is_file());
}

/// Git LFS installé sur la machine (sinon les tests LFS réels sont sautés).
fn lfs_present() -> bool {
    use crate::lfs::GitRuntime;
    GitRuntime::default().lfs().is_some() && GitRuntime::default().git().is_some()
}

#[test]
fn lfs_indexation_par_pointeur_et_etat() {
    if !lfs_present() {
        eprintln!("git-lfs absent : test sauté");
        return;
    }
    let runtime = crate::lfs::GitRuntime::default();
    let r = Repo::new();
    r.commit("lisez-moi.md", "# Démo\n", "premier");
    // Image commitée en entier avant le suivi par LFS : elle restera « hors LFS ».
    r.commit("ancien.psd", "ancien contenu binaire", "image hors LFS");
    lfs::lfs_track(r.p(), "*.psd", &runtime).unwrap();
    lfs::lfs_install(r.p(), &runtime).unwrap();

    // Nouveau fichier LFS indexé (seul ou par son dossier) : l'index reçoit le pointeur.
    let content = "x".repeat(4096);
    r.write("assets/logo.psd", &content);
    r.write("assets/sous/fond.psd", &content);
    index::stage_with(r.p(), &[".gitattributes".into(), "assets".into()], &runtime).unwrap();
    let repo = git2::Repository::open(r.p()).unwrap();
    let blob_of = |rel: &str| {
        let index = repo.index().unwrap();
        let id = index.get_path(Path::new(rel), 0).unwrap().id;
        repo.find_blob(id).unwrap().content().to_vec()
    };
    assert_eq!(lfs::pointer_size(&blob_of("assets/logo.psd")), Some(4096));
    assert_eq!(
        lfs::pointer_size(&blob_of("assets/sous/fond.psd")),
        Some(4096)
    );
    // La copie de travail n'apparaît pas modifiée (informations du fichier réel indexées).
    let status = diff::status(r.p(), false).unwrap();
    assert!(
        status.unstaged.iter().all(|c| !c.path.ends_with(".psd")),
        "{:?}",
        status.unstaged
    );

    let status = lfs::lfs_status(r.p(), &runtime).unwrap();
    assert!(status.installed && status.available);
    assert_eq!(status.patterns.len(), 1);
    assert_eq!(status.patterns[0].files, 3);
    assert_eq!((status.files, status.size), (2, 8192));
    assert_eq!(status.unconverted_samples, ["ancien.psd"]);
    assert_eq!(status.missing, 0);
    assert_eq!(status.cache_objects, 1);

    // Conversion du fichier resté hors LFS, puis renormalisation sans dégâts.
    assert_eq!(lfs::lfs_convert(r.p(), &runtime).unwrap(), 1);
    assert_eq!(lfs::lfs_status(r.p(), &runtime).unwrap().unconverted, 0);
    attributes::renormalize(r.p(), &runtime).unwrap();
    assert_eq!(lfs::pointer_size(&blob_of("assets/logo.psd")), Some(4096));

    // Contenu non téléchargé : la copie de travail est le pointeur.
    std::fs::write(r.path.join("assets/logo.psd"), blob_of("assets/logo.psd")).unwrap();
    let status = lfs::lfs_status(r.p(), &runtime).unwrap();
    assert_eq!(status.missing_samples, ["assets/logo.psd"]);
}

/// Renommage d'un remote dont l'URL est un chemin Windows (avec « \\ ») : libgit2 recopie
/// la section sans échapper les antislashs ; la configuration doit rester lisible.
#[test]
fn renommage_d_un_remote_chemin_windows() {
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    let url = r"C:\Users\RUNNER~1\AppData\serveur.git";
    let push = r"D:\Partage\depot.git";
    remote::add_remote(a.p(), "origin", url).unwrap();
    remote::update_remote(a.p(), "origin", "perso", url, Some(push)).unwrap();
    remote::update_remote(a.p(), "perso", "equipe", url, Some(push)).unwrap();
    let info = a.info();
    let remote = info.remotes.iter().find(|r| r.name == "equipe").unwrap();
    assert_eq!(remote.url, url);
    assert_eq!(remote.push_url.as_deref(), Some(push));
    assert!(!info
        .remotes
        .iter()
        .any(|r| r.name == "origin" || r.name == "perso"));
}

#[test]
fn contexte_ia_diff_indexe() {
    let r = Repo::new();
    // Dépôt vide : rien d'indexé, pas d'historique.
    assert_eq!(
        assist::staged_patch(r.p(), assist::DEFAULT_BUDGET)
            .unwrap()
            .files,
        0
    );
    assert!(assist::recent_subjects(r.p(), 5).unwrap().is_empty());

    r.commit("a.txt", "un\n", "feat: premier");
    r.commit("a.txt", "un\ndeux\n", "fix: deuxième");
    r.write("a.txt", "un\ndeux\ntrois\n");
    r.write("Cargo.lock", "version = 3\n");
    r.write("b.bin", "\0\u{1}binaire");
    r.write("non-indexe.txt", "pas dans le commit\n");
    index::stage(
        r.p(),
        &["a.txt".into(), "Cargo.lock".into(), "b.bin".into()],
    )
    .unwrap();

    let patch = assist::staged_patch(r.p(), assist::DEFAULT_BUDGET).unwrap();
    assert_eq!(patch.files, 3);
    assert!(patch.text.contains("+trois"), "{}", patch.text);
    // Verrou : statistiques seulement ; binaire signalé ; non indexé absent.
    assert!(
        patch.text.contains("--- Cargo.lock : +1 -0"),
        "{}",
        patch.text
    );
    assert!(!patch.text.contains("version = 3"));
    assert!(patch.text.contains("--- b.bin : fichier binaire"));
    assert!(!patch.text.contains("pas dans le commit"));
    assert!(patch.truncated.is_empty());

    // Budget dépassé : le fichier n'est plus que résumé, et signalé.
    let small = assist::staged_patch(r.p(), 10).unwrap();
    assert_eq!(small.truncated, ["a.txt"]);
    assert!(small.text.contains("--- a.txt : +1 -0"));

    assert_eq!(
        assist::recent_subjects(r.p(), 5).unwrap(),
        ["fix: deuxième", "feat: premier"]
    );

    // Branche : commits propres et diff depuis l'ancêtre commun avec la base.
    ops::create_branch(r.p(), "feature", "HEAD", true).unwrap();
    r.commit("b.txt", "nouveau\n", "feat: b");
    let ctx =
        assist::branch_context(r.p(), "feature", Some("main"), assist::DEFAULT_BUDGET).unwrap();
    assert_eq!((ctx.ahead, ctx.behind), (1, 0));
    assert_eq!(ctx.commits.len(), 1);
    assert!(ctx.commits[0].contains("feat: b"), "{:?}", ctx.commits);
    assert!(ctx.patch.text.contains("+nouveau"));
    // Sans base (ou base identique) : derniers commits, pas de diff.
    let alone = assist::branch_context(r.p(), "main", Some("main"), 100).unwrap();
    assert!(alone.base.is_none() && alone.patch.text.is_empty());
    assert_eq!(alone.commits.len(), 2);
    ops::checkout(r.p(), "main").unwrap();

    // Diff d'un commit : par rapport à son parent ; premier commit : tout son contenu.
    let second = assist::commit_patch(r.p(), "HEAD", assist::DEFAULT_BUDGET).unwrap();
    assert_eq!(second.message, "fix: deuxième");
    assert!(!second.merge);
    assert!(second.patch.text.contains("+deux"), "{}", second.patch.text);
    assert!(!second.patch.text.contains("+un"));
    let first = assist::commit_patch(r.p(), "HEAD~1", assist::DEFAULT_BUDGET).unwrap();
    assert!(first.patch.text.contains("+un"));
}

#[test]
fn diff_local_d_une_pull_request() {
    let r = Repo::new();
    r.commit("a.txt", "un\ndeux\ntrois\n", "base");
    ops::create_branch(r.p(), "feature", "HEAD", true).unwrap();
    r.commit("a.txt", "un\nDEUX\ntrois\n", "modifie a");
    r.commit("b.txt", "nouveau\n", "ajoute b");
    std::fs::write(r.path.join("image.bin"), [0u8, 159, 146, 150, 0, 1]).unwrap();
    index::stage(r.p(), &["image.bin".into()]).unwrap();
    let head = index::commit(r.p(), "binaire", false).unwrap();
    ops::checkout(r.p(), "main").unwrap();
    // Avancée de la branche visée après la divergence : absente du diff de la PR.
    let base = r.commit("c.txt", "c\n", "sur main");

    let files = gitsune_core_pr(&r, &base, &head).expect("commits présents");
    let paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["a.txt", "b.txt", "image.bin"]);
    let a = &files[0];
    assert_eq!(
        (a.status.as_str(), a.additions, a.deletions),
        ("modified", 1, 1)
    );
    let patch = a.patch.as_deref().unwrap();
    assert!(patch.starts_with("@@ -1,3 +1,3 @@"), "{patch}");
    assert!(patch.contains("\n-deux\n+DEUX\n"));
    assert_eq!(files[1].status, "added");
    assert_eq!(files[2].patch, None, "binaire : pas de patch");

    // Commit inconnu de la copie : rien (un fetch l'apporterait).
    let unknown = "0123456789abcdef0123456789abcdef01234567";
    assert!(pr_diff::range_patches(r.p(), &base, unknown)
        .unwrap()
        .is_none());

    // Diff d'un seul fichier (sans limite de taille) : le même patch.
    let one = pr_diff::range_file_patch(r.p(), &base, &head, "a.txt").unwrap();
    assert_eq!(one.as_deref(), Some(patch));
    assert_eq!(
        pr_diff::range_file_patch(r.p(), &base, &head, "image.bin").unwrap(),
        None
    );
    assert_eq!(
        pr_diff::range_file_patch(r.p(), &base, unknown, "a.txt")
            .unwrap_err()
            .code,
        ErrorCode::MissingCommits
    );
    assert_eq!(
        pr_diff::range_file_patch(r.p(), &base, &head, "c.txt")
            .unwrap_err()
            .code,
        ErrorCode::FileNotInCommit
    );
}

fn gitsune_core_pr(r: &Repo, base: &str, head: &str) -> Option<Vec<pr_diff::RangeFile>> {
    pr_diff::range_patches(r.p(), base, head).unwrap()
}

#[test]
fn instantane_des_depots_pour_l_export() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    let git = git2::Repository::open(r.p()).unwrap();
    git.remote("upstream", "https://example.com/amont/depot.git")
        .unwrap();
    git.remote("origin", "git@example.com:moi/depot.git")
        .unwrap();
    let mut config = git
        .config()
        .unwrap()
        .open_level(git2::ConfigLevel::Local)
        .unwrap();
    config.set_str("gitsune.mainBranch", "trunk").unwrap();
    config.set_bool("gitsune.inherit", false).unwrap();

    let missing = r.path.join("absent").to_str().unwrap().to_string();
    let found = transfer::snapshots(&[r.p().to_string(), missing.clone()]);
    assert_eq!(found.len(), 2);
    let snap = &found[0];
    assert!(snap.exists);
    let remotes: Vec<&str> = snap.remotes.iter().map(|r| r.name.as_str()).collect();
    assert_eq!(remotes, ["origin", "upstream"], "origin d'abord");
    assert_eq!(snap.branch.as_deref(), Some("main"));
    let settings = snap.settings.as_ref().unwrap();
    assert_eq!(settings.main_branch.as_deref(), Some("trunk"));
    assert!(!snap.inherit);

    assert_eq!(found[1].path, missing);
    assert!(!found[1].exists && found[1].remotes.is_empty());
}

#[test]
fn verification_d_un_remote_sans_rien_recuperer() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    ops::create_tag(a.p(), "v1.0.0", "HEAD", None).unwrap();
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let progress = no_progress();
    let options = PushOptions {
        tags: true,
        ..Default::default()
    };
    remote::push(a.p(), &options, &NoCredentials, &progress).unwrap();

    let b = Repo::new();
    let check = remote::verify_remote(b.p(), &url, &NoCredentials, &progress).unwrap();
    assert_eq!(
        check,
        RemoteCheck {
            branches: 1,
            tags: 1,
            default_branch: Some("main".into()),
        }
    );
    // Rien d'écrit dans le dépôt qui vérifie : ni remote, ni référence, ni objet.
    let git = git2::Repository::open(b.p()).unwrap();
    assert!(repo::strings(&git.remotes().unwrap()).is_empty());
    assert!(git.find_reference("FETCH_HEAD").is_err());
    let head = git.refname_to_id("refs/heads/main").ok();
    let remote_head = git2::Repository::open(&url)
        .unwrap()
        .refname_to_id("refs/heads/main")
        .unwrap();
    assert!(head != Some(remote_head) && git.find_commit(remote_head).is_err());

    let missing = format!("{url}-absent");
    assert!(remote::verify_remote(b.p(), &missing, &NoCredentials, &progress).is_err());
}

#[cfg(unix)]
#[test]
fn ecritures_sans_suivre_les_liens_symboliques() {
    let r = Repo::new();
    let outside = r._dir.path().join("dehors.txt");
    std::fs::write(&outside, "intact\n").unwrap();
    // `.gitignore` versionné comme lien vers un fichier hors du dépôt.
    std::os::unix::fs::symlink(&outside, r.path.join(".gitignore")).unwrap();
    assert_eq!(
        gitignore::read_ignore(r.p(), IgnoreTarget::Gitignore).unwrap(),
        ""
    );
    let err = gitignore::append_ignore(r.p(), IgnoreTarget::Gitignore, &["$(id)".into()]);
    assert_eq!(err.unwrap_err().code, ErrorCode::UnsafePath);
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "intact\n");

    // Dossier parent en lien symbolique : refusé ; lien en fin de chemin : remplacé.
    std::os::unix::fs::symlink(r._dir.path(), r.path.join("lien")).unwrap();
    assert_eq!(
        repo::worktree_path(&r.path, "lien/dehors.txt")
            .unwrap_err()
            .code,
        ErrorCode::UnsafePath
    );
    assert!(repo::worktree_path(&r.path, "../dehors.txt").is_err());
    let link = repo::worktree_path(&r.path, ".gitignore").unwrap();
    repo::write_no_follow(&link, b"cible\n", true).unwrap();
    assert!(!link.symlink_metadata().unwrap().file_type().is_symlink());
    assert_eq!(std::fs::read_to_string(&outside).unwrap(), "intact\n");
}

/// Contenu d'un fichier dans l'index.
fn index_text(r: &Repo, file: &str) -> String {
    let repo = git2::Repository::open(&r.path).unwrap();
    let index = repo.index().unwrap();
    let entry = index.get_path(std::path::Path::new(file), 0).unwrap();
    let blob = repo.find_blob(entry.id).unwrap();
    String::from_utf8(blob.content().to_vec()).unwrap()
}

/// Lignes d'un diff affiché (bloc, rang) dont le texte est l'un de ceux donnés.
fn pick(d: &FileDiff, texts: &[&str]) -> Vec<LineRef> {
    let mut out = Vec::new();
    for (h, hunk) in d.hunks.iter().enumerate() {
        for (l, line) in hunk.lines.iter().enumerate() {
            if line.kind != DiffLineKind::Context && texts.contains(&line.text.as_str()) {
                out.push(LineRef { hunk: h, line: l });
            }
        }
    }
    out
}

#[test]
fn indexation_ligne_par_ligne() {
    let r = Repo::new();
    r.commit("f.txt", "a\nb\nc\nd\n", "init");
    // b → B, ajout de x et y après d.
    r.write("f.txt", "a\nB\nc\nd\nx\ny\n");
    let target = |staged| DiffTarget::Workdir {
        path: "f.txt".into(),
        staged,
    };
    let d = diff::diff(r.p(), &target(false), &D).unwrap();

    // Seulement l'ajout de « x » : ni le remplacement de b, ni « y ».
    index::stage_lines(r.p(), "f.txt", false, &pick(&d, &["x"]), &D).unwrap();
    assert_eq!(index_text(&r, "f.txt"), "a\nb\nc\nd\nx\n");
    assert_eq!(r.read("f.txt"), "a\nB\nc\nd\nx\ny\n");

    // La suppression de « b » seule (sans l'ajout de « B ») : b disparaît de l'index.
    let d = diff::diff(r.p(), &target(false), &D).unwrap();
    index::stage_lines(r.p(), "f.txt", false, &pick(&d, &["b"]), &D).unwrap();
    assert_eq!(index_text(&r, "f.txt"), "a\nc\nd\nx\n");

    // Désindexer « x » : l'index le perd, la suppression de b reste indexée.
    let staged = diff::diff(r.p(), &target(true), &D).unwrap();
    index::stage_lines(r.p(), "f.txt", true, &pick(&staged, &["x"]), &D).unwrap();
    assert_eq!(index_text(&r, "f.txt"), "a\nc\nd\n");
    // Désindexer la suppression de b : l'index revient à HEAD.
    let staged = diff::diff(r.p(), &target(true), &D).unwrap();
    index::stage_lines(r.p(), "f.txt", true, &pick(&staged, &["b"]), &D).unwrap();
    assert_eq!(index_text(&r, "f.txt"), "a\nb\nc\nd\n");

    // Abandonner « y » dans la copie de travail ; le reste ne bouge pas.
    let d = diff::diff(r.p(), &target(false), &D).unwrap();
    index::discard_lines(r.p(), "f.txt", &pick(&d, &["y"]), &D).unwrap();
    assert_eq!(r.read("f.txt"), "a\nB\nc\nd\nx\n");
    // Abandonner l'ajout de « B » seul : b supprimé reste supprimé.
    let d = diff::diff(r.p(), &target(false), &D).unwrap();
    index::discard_lines(r.p(), "f.txt", &pick(&d, &["B"]), &D).unwrap();
    assert_eq!(r.read("f.txt"), "a\nc\nd\nx\n");

    // Aucune ligne modifiée choisie.
    let d = diff::diff(r.p(), &target(false), &D).unwrap();
    let err = index::stage_lines(r.p(), "f.txt", false, &[], &D).unwrap_err();
    assert_eq!(err.code, ErrorCode::NoLinesSelected);
    assert!(!d.hunks.is_empty());
}

#[test]
fn indexation_ligne_par_ligne_fichier_nouveau_et_chemin_avec_espaces() {
    let r = Repo::new();
    r.commit("base.txt", "base\n", "init");
    r.write("dossier é/mon fichier.txt", "un\ndeux\ntrois");
    let target = DiffTarget::Workdir {
        path: "dossier é/mon fichier.txt".into(),
        staged: false,
    };
    let d = diff::diff(r.p(), &target, &D).unwrap();
    // Fichier non suivi : seules « un » et « trois » (sans retour à la ligne final).
    index::stage_lines(
        r.p(),
        "dossier é/mon fichier.txt",
        false,
        &pick(&d, &["un", "trois"]),
        &D,
    )
    .unwrap();
    assert_eq!(index_text(&r, "dossier é/mon fichier.txt"), "un\ntrois");
    assert_eq!(r.read("dossier é/mon fichier.txt"), "un\ndeux\ntrois");
}

#[test]
fn blame_copie_de_travail_et_commit() {
    let r = Repo::new();
    let c1 = r.commit("f.txt", "a\nb\nc\n", "premier");
    let c2 = r.commit("f.txt", "a\nB\nc\n", "second (#12)");
    r.write("f.txt", "a\nB\nc\nd\n");

    let b = blame::blame(r.p(), "f.txt", None).unwrap();
    assert_eq!(b.lines, ["a", "B", "c", "d"]);
    // Ligne par ligne : commit du bloc qui la couvre.
    let at = |b: &blame::FileBlame, line: usize| {
        b.hunks
            .iter()
            .find(|h| line >= h.start && line < h.start + h.lines)
            .and_then(|h| h.commit.clone())
    };
    assert_eq!(at(&b, 1).as_deref(), Some(c1.as_str()));
    assert_eq!(at(&b, 2).as_deref(), Some(c2.as_str()));
    assert_eq!(at(&b, 4), None, "ligne non commitée");
    assert!(b
        .commits
        .iter()
        .any(|c| c.id == c2 && c.summary == "second (#12)"));

    // Version d'un commit : celle d'avant la modification de b.
    let old = blame::blame(r.p(), "f.txt", Some(&c1)).unwrap();
    assert_eq!(old.lines, ["a", "b", "c"]);
    assert!(old
        .hunks
        .iter()
        .all(|h| h.commit.as_deref() == Some(c1.as_str())));

    // Fichier jamais commité : tout est à venir.
    r.write("neuf.txt", "x\ny\n");
    let n = blame::blame(r.p(), "neuf.txt", None).unwrap();
    assert_eq!(n.hunks.len(), 1);
    assert_eq!((n.hunks[0].commit.clone(), n.hunks[0].lines), (None, 2));
}

#[test]
fn explorateur_arbre_fichiers_et_contenu() {
    let r = Repo::new();
    // Dépôt sans commit : arbre vide, pas d'erreur.
    let empty = explorer::tree_entries(r.p(), None, "").unwrap();
    assert_eq!((empty.commit, empty.entries.len()), (None, 0));
    assert!(explorer::tree_files(r.p(), None).unwrap().files.is_empty());

    let c1 = r.commit("src/main.rs", "fn main() {}\n", "premier");
    r.commit("README.md", "# Titre\r\nTexte\n", "readme");
    r.write("logo.png", "\u{89}PNG\r\n\u{1a}\n\0\0");
    r.write("src/lib/mod.rs", "pub mod a;\n");
    index::stage(r.p(), &["logo.png".into(), "src/lib/mod.rs".into()]).unwrap();
    let c3 = index::commit(r.p(), "image", false).unwrap();
    // Copie de travail modifiée : l'explorateur lit les objets, pas les fichiers.
    r.write("README.md", "changé\n");

    let root = explorer::tree_entries(r.p(), None, "").unwrap();
    assert_eq!(root.commit.as_deref(), Some(c3.as_str()));
    let names: Vec<(&str, explorer::EntryKind)> = root
        .entries
        .iter()
        .map(|e| (e.name.as_str(), e.kind))
        .collect();
    assert_eq!(
        names,
        [
            ("src", explorer::EntryKind::Dir),
            ("logo.png", explorer::EntryKind::File),
            ("README.md", explorer::EntryKind::File),
        ]
    );
    assert_eq!(root.entries[2].size, Some(15));
    let src = explorer::tree_entries(r.p(), None, "/src/").unwrap();
    let paths: Vec<&str> = src.entries.iter().map(|e| e.path.as_str()).collect();
    assert_eq!(paths, ["src/lib", "src/main.rs"]);
    assert!(explorer::tree_entries(r.p(), None, "src/main.rs").is_err());
    assert!(explorer::tree_entries(r.p(), None, "absent").is_err());
    // Révision plus ancienne : seulement src/main.rs.
    let old = explorer::tree_entries(r.p(), Some(&c1), "").unwrap();
    assert_eq!(old.entries.len(), 1);
    assert!(explorer::tree_entries(r.p(), Some("pas-une-ref"), "").is_err());

    let all = explorer::tree_files(r.p(), Some("HEAD")).unwrap();
    let mut files = all.files.clone();
    files.sort();
    assert_eq!(
        files,
        ["README.md", "logo.png", "src/lib/mod.rs", "src/main.rs"]
    );
    assert!(!all.truncated);

    let readme = explorer::file_at(r.p(), None, "README.md").unwrap();
    assert_eq!(readme.lines, ["# Titre", "Texte"]);
    assert_eq!(readme.commit, c3);
    assert!(!readme.binary && readme.media.is_none());
    let logo = explorer::file_at(r.p(), None, "logo.png").unwrap();
    assert!(logo.binary && logo.lines.is_empty());
    assert_eq!(
        logo.media.as_ref().and_then(|m| m.mime.as_deref()),
        Some("image/png")
    );
    assert!(explorer::file_at(r.p(), Some(&c1), "README.md").is_err());
    assert!(explorer::file_at(r.p(), None, "src").is_err());
}

#[test]
fn historique_d_un_fichier_avec_renommage() {
    let r = Repo::new();
    let c1 = r.commit("ancien.txt", "un\ndeux\ntrois\nquatre\ncinq\n", "création");
    r.commit("autre.txt", "x\n", "sans rapport");
    let c3 = r.commit(
        "ancien.txt",
        "un\ndeux\ntrois\nquatre\ncinq\nsix\n",
        "ajout",
    );
    // Renommage (même contenu) : retiré puis ajouté sous le nouveau nom.
    std::fs::rename(r.path.join("ancien.txt"), r.path.join("nouveau.txt")).unwrap();
    index::stage(r.p(), &["ancien.txt".into(), "nouveau.txt".into()]).unwrap();
    let c4 = index::commit(r.p(), "renommage", false).unwrap();
    let c5 = r.commit(
        "nouveau.txt",
        "un\ndeux\ntrois\nquatre\ncinq\nsix\nsept\n",
        "suite",
    );

    let page = blame::file_history(r.p(), "nouveau.txt", 0, 50, true).unwrap();
    let ids: Vec<&str> = page.entries.iter().map(|e| e.commit.id.as_str()).collect();
    assert_eq!(ids, [c5.as_str(), c4.as_str(), c3.as_str(), c1.as_str()]);
    assert_eq!(page.entries[1].status, ChangeStatus::Renamed);
    assert_eq!(page.entries[1].old_path.as_deref(), Some("ancien.txt"));
    assert_eq!(page.entries[2].path, "ancien.txt");
    assert_eq!(page.entries[3].status, ChangeStatus::Added);
    assert_eq!(page.next, None);

    // Sans suivi : l'historique s'arrête à la création sous le nouveau nom.
    let plain = blame::file_history(r.p(), "nouveau.txt", 0, 50, false).unwrap();
    assert_eq!(plain.entries.len(), 2);

    // Pagination : deux par page, la suite reprend avec l'ancien chemin.
    let first = blame::file_history(r.p(), "nouveau.txt", 0, 2, true).unwrap();
    assert_eq!(first.entries.len(), 2);
    assert_eq!(first.next_path, "ancien.txt");
    let rest = blame::file_history(r.p(), &first.next_path, first.next.unwrap(), 2, true).unwrap();
    let ids: Vec<&str> = rest.entries.iter().map(|e| e.commit.id.as_str()).collect();
    assert_eq!(ids, [c3.as_str(), c1.as_str()]);
}

#[test]
fn historique_d_une_ligne() {
    let r = Repo::new();
    let c1 = r.commit("f.txt", "a\nprix = 1\nc\n", "création");
    r.commit(
        "f.txt",
        "début\na\nprix = 1\nc\n",
        "ligne ajoutée au-dessus",
    );
    let c3 = r.commit("f.txt", "début\na\nprix = 2\nc\n", "prix à 2");
    // Renommage puis nouvelle modification de la ligne.
    std::fs::rename(r.path.join("f.txt"), r.path.join("g.txt")).unwrap();
    index::stage(r.p(), &["f.txt".into(), "g.txt".into()]).unwrap();
    index::commit(r.p(), "renommage", false).unwrap();
    let c5 = r.commit("g.txt", "début\na\nprix = 3\nc\n", "prix à 3");

    let steps = blame::line_history(r.p(), "g.txt", 3, None).unwrap();
    let seen: Vec<(&str, &str, usize, &str)> = steps
        .iter()
        .map(|s| {
            (
                s.commit.id.as_str(),
                s.path.as_str(),
                s.line,
                s.text.as_str(),
            )
        })
        .collect();
    assert_eq!(
        seen,
        [
            (c5.as_str(), "g.txt", 3, "prix = 3"),
            (c3.as_str(), "f.txt", 3, "prix = 2"),
            (c1.as_str(), "f.txt", 2, "prix = 1"),
        ]
    );
    assert!(steps[2].created && !steps[0].created);
}

#[test]
fn worktrees_cycle_complet() {
    let r = Repo::new();
    r.commit("f.txt", "un\n", "init");
    let main_branch = repo::info(r.p()).unwrap().head.branch.unwrap();
    let parent = r._dir.path();
    let wt_path = parent.join("depot.worktrees").join("revue pr");

    // Nouvelle branche depuis HEAD, dans un dossier aux espaces.
    let added = worktree::add(
        r.p(),
        &worktree::NewWorktree {
            path: wt_path.to_string_lossy().into(),
            branch: "revue/pr-12".into(),
            base: Some("HEAD".into()),
        },
    )
    .unwrap();
    assert_eq!(added.branch.as_deref(), Some("revue/pr-12"));
    assert!(wt_path.join("f.txt").is_file());

    let list = worktree::list(r.p()).unwrap();
    assert_eq!(list.len(), 2);
    assert!(list[0].main && list[0].current);
    assert_eq!(list[0].branch.as_deref(), Some(main_branch.as_str()));
    assert_eq!(list[1].name, "revue-pr");
    assert!(!list[1].current && !list[1].missing);
    // Vu depuis le worktree : même liste, lui courant.
    let from_wt = worktree::list(&wt_path.to_string_lossy()).unwrap();
    assert!(from_wt[1].current && !from_wt[0].current);

    // Branche déjà extraite ailleurs : refusé.
    let err = worktree::add(
        r.p(),
        &worktree::NewWorktree {
            path: parent.join("autre").to_string_lossy().into(),
            branch: main_branch.clone(),
            base: None,
        },
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::BranchCheckedOut);

    // Verrouillé : pas de suppression ; modifications : pas sans forcer.
    worktree::set_locked(r.p(), "revue-pr", true, Some("relecture")).unwrap();
    let locked = worktree::list(r.p()).unwrap();
    assert_eq!(locked[1].lock_reason.as_deref(), Some("relecture"));
    assert_eq!(
        worktree::remove(r.p(), "revue-pr", true).unwrap_err().code,
        ErrorCode::WorktreeLocked
    );
    worktree::set_locked(r.p(), "revue-pr", false, None).unwrap();
    std::fs::write(wt_path.join("brouillon.txt"), "x").unwrap();
    assert_eq!(
        worktree::remove(r.p(), "revue-pr", false).unwrap_err().code,
        ErrorCode::WorktreeHasChanges
    );
    worktree::remove(r.p(), "revue-pr", true).unwrap();
    assert!(!wt_path.exists());
    assert_eq!(worktree::list(r.p()).unwrap().len(), 1);

    // Dossier supprimé à la main : signalé, puis nettoyé.
    let gone = parent.join("disparu");
    worktree::add(
        r.p(),
        &worktree::NewWorktree {
            path: gone.to_string_lossy().into(),
            branch: "revue/pr-12".into(),
            base: None,
        },
    )
    .unwrap();
    std::fs::remove_dir_all(&gone).unwrap();
    assert!(worktree::list(r.p()).unwrap()[1].missing);
    assert_eq!(worktree::prune(r.p()).unwrap(), 1);
    assert_eq!(worktree::list(r.p()).unwrap().len(), 1);
}

#[test]
fn mon_travail_branches_a_pousser_et_jamais_poussees() {
    let progress = no_progress();
    let (_origin, origin) = bare_server();
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    remote::add_remote(r.p(), "origin", &origin).unwrap();
    remote::push(r.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let main = repo::info(r.p()).unwrap().head.branch.unwrap();
    // Deux commits à pousser sur la branche principale.
    r.commit("a.txt", "a\nb\n", "deux");
    r.commit("a.txt", "a\nb\nc\n", "trois");
    // Branche à moi jamais poussée ; une autre déjà fusionnée (même commit que main).
    ops::create_branch(r.p(), "feature/neuve", "HEAD", true).unwrap();
    r.commit("n.txt", "n\n", "travail en cours");
    ops::create_branch(r.p(), "ancienne", &format!("origin/{main}"), false).unwrap();

    let emails = vec!["TESTEUR@exemple.fr".to_string()];
    let work = my_work::my_work(&[r.p().to_string(), "/nulle/part".to_string()], &emails);
    assert_eq!(work.len(), 2);
    assert!(work[1].missing);
    let names: Vec<&str> = work[0].branches.iter().map(|b| b.name.as_str()).collect();
    assert!(names.contains(&main.as_str()), "{names:?}");
    assert!(names.contains(&"feature/neuve"), "{names:?}");
    // Jamais poussée mais déjà dans origin/main : rien à faire.
    assert!(!names.contains(&"ancienne"), "{names:?}");
    let pending = work[0].branches.iter().find(|b| b.name == main).unwrap();
    assert_eq!((pending.ahead, pending.behind), (2, 0));
    assert_eq!(
        pending.upstream.as_deref(),
        Some(format!("origin/{main}").as_str())
    );
    let neuve = work[0]
        .branches
        .iter()
        .find(|b| b.name == "feature/neuve")
        .unwrap();
    assert!(neuve.current && neuve.upstream.is_none());
    assert_eq!(
        work[0].branches[0].name, "feature/neuve",
        "branche courante d'abord"
    );

    // Autre auteur : sa branche jamais poussée ne me concerne pas.
    let others = my_work::my_work(&[r.p().to_string()], &["autre@example.com".to_string()]);
    assert!(!others[0].branches.iter().any(|b| b.name == "feature/neuve"));
}

/* ── Modifications locales qu'une opération écraserait ─────────────────────── */

/// État complet d'un dépôt : HEAD, entrées de l'index et contenu de la copie de travail.
type Snapshot = (Option<String>, Vec<(String, String)>, Vec<(String, String)>);

fn snapshot(r: &Repo) -> Snapshot {
    let repo = git2::Repository::open(r.p()).unwrap();
    let head = repo
        .head()
        .ok()
        .and_then(|h| h.target())
        .map(|o| o.to_string());
    let index = repo
        .index()
        .unwrap()
        .iter()
        .map(|e| {
            (
                String::from_utf8_lossy(&e.path).into_owned(),
                e.id.to_string(),
            )
        })
        .collect();
    let mut files: Vec<(String, String)> = std::fs::read_dir(&r.path)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            (name.clone(), r.read(&name))
        })
        .collect();
    files.sort();
    (head, index, files)
}

/// Refus attendu : modifications locales listées, rien de touché.
fn refused(r: &Repo, before: &Snapshot, result: Result<impl std::fmt::Debug>) {
    let err = result.expect_err("l'opération aurait dû être refusée");
    assert_eq!(err.code, ErrorCode::LocalChangesWouldBeOverwritten, "{err}");
    assert_eq!(err.subject.as_deref(), Some("a.txt"));
    assert_eq!(&snapshot(r), before, "rien ne doit changer");
    assert_eq!(r.info().state, RepoState::Clean);
}

#[test]
fn pull_en_avance_rapide_avec_modification_locale() {
    let (_server, url) = bare_server();
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", &url).unwrap();
    let progress = no_progress();
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    let parent = tempfile::tempdir().unwrap();
    let cloned = remote::clone(
        &CloneOptions {
            url: url.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("b".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        },
        &NoCredentials,
        &progress,
    )
    .unwrap();
    configure(Path::new(&cloned));
    let b = Repo {
        _dir: tempfile::tempdir().unwrap(),
        path: PathBuf::from(&cloned),
    };
    a.commit("a.txt", "a2\n", "second");
    a.commit("c.txt", "c\n", "troisième");
    remote::push(a.p(), &PushOptions::default(), &NoCredentials, &progress).unwrap();
    b.write("a.txt", "local\n");
    let before = snapshot(&b);
    let result = remote::pull(b.p(), &PullOptions::default(), &NoCredentials, &progress);
    refused(&b, &before, result);
    assert!(!b.path.join("c.txt").exists());
    assert_eq!(b.read("a.txt"), "local\n");
    // Modification sans rapport avec le distant : le pull passe et la garde.
    ops::reset(b.p(), "HEAD", ResetMode::Hard).unwrap();
    b.write("autre.txt", "x\n");
    index::stage(b.p(), &["autre.txt".to_string()]).unwrap();
    b.write("autre.txt", "y\n");
    let outcome = remote::pull(b.p(), &PullOptions::default(), &NoCredentials, &progress).unwrap();
    assert_eq!(outcome, MergeOutcome::FastForward);
    assert_eq!(b.read("a.txt"), "a2\n");
    assert_eq!(b.read("autre.txt"), "y\n");
}

/// `main` (a.txt = base) et `autre` (a.txt modifié), copie de travail sur `main` avec
/// a.txt modifié localement.
fn local_change_on_main() -> (Repo, String) {
    let r = Repo::new();
    r.commit("a.txt", "base\n", "base");
    ops::create_branch(r.p(), "autre", "main", true).unwrap();
    let other = r.commit("a.txt", "autre\n", "autre");
    r.commit("c.txt", "c\n", "c");
    ops::checkout(r.p(), "main").unwrap();
    r.write("a.txt", "local\n");
    (r, other)
}

#[test]
fn fusion_et_extraction_avec_modification_locale() {
    // Fusion en avance rapide.
    let (r, other) = local_change_on_main();
    let before = snapshot(&r);
    refused(
        &r,
        &before,
        ops::merge(r.p(), "autre", &MergeOptions::default()),
    );
    // Fusion avec commit (avance rapide refusée).
    let no_ff = MergeOptions {
        no_fast_forward: true,
        ..Default::default()
    };
    refused(&r, &before, ops::merge(r.p(), "autre", &no_ff));
    // Changement de branche, extraction d'un commit (HEAD détachée).
    refused(&r, &before, ops::checkout(r.p(), "autre"));
    refused(&r, &before, ops::checkout_commit(r.p(), &other));
    // Nouvelle branche extraite depuis `autre` : la branche est créée, l'extraction refusée.
    let err = ops::create_branch(r.p(), "nouvelle", "autre", true).unwrap_err();
    assert_eq!(err.code, ErrorCode::LocalChangesWouldBeOverwritten, "{err}");
    assert_eq!(r.info().head.branch.as_deref(), Some("main"));
    assert_eq!(r.read("a.txt"), "local\n");
}

#[test]
fn fusion_divergente_avec_modification_locale() {
    let (r, _) = local_change_on_main();
    // Historique divergent : la fusion produirait un commit.
    r.write("a.txt", "base\n");
    r.commit("m.txt", "m\n", "main");
    r.write("a.txt", "local\n");
    let before = snapshot(&r);
    refused(
        &r,
        &before,
        ops::merge(r.p(), "autre", &MergeOptions::default()),
    );
}

#[test]
fn cherry_pick_revert_rebase_avec_modification_locale() {
    let (r, other) = local_change_on_main();
    let before = snapshot(&r);
    refused(&r, &before, ops::cherry_pick(r.p(), &other));
    // Revert d'un commit qui touche a.txt.
    r.write("a.txt", "base\n");
    let change = r.commit("a.txt", "deux\n", "deux");
    r.write("a.txt", "local\n");
    let before = snapshot(&r);
    refused(&r, &before, ops::revert(r.p(), &change));
    // Rebase de main sur autre.
    refused(&r, &before, ops::rebase(r.p(), "autre"));
}

#[test]
fn remise_avec_modification_locale() {
    let r = Repo::new();
    r.commit("a.txt", "base\n", "base");
    r.write("a.txt", "remise\n");
    stash::stash_save(r.p(), "remise", false, false).unwrap();
    r.write("a.txt", "local\n");
    let before = snapshot(&r);
    refused(&r, &before, stash::stash_apply(r.p(), 0, true));
    assert_eq!(stash::stashes(r.p()).unwrap().len(), 1, "remise gardée");
}

#[test]
fn clone_local_d_un_depot_heberge() {
    let a = Repo::new();
    a.commit("a.txt", "a\n", "premier");
    remote::add_remote(a.p(), "origin", "https://github.com/contoso/paie-api.git").unwrap();
    let b = Repo::new();
    remote::add_remote(b.p(), "upstream", "git@gitlab.com:equipe/paie/web.git").unwrap();
    let paths = vec![
        "/chemin/introuvable".to_string(),
        a.p().to_string(),
        b.p().to_string(),
    ];
    let target = hosted::parse_remote_url("https://github.com/Contoso/Paie-API").unwrap();
    assert_eq!(hosted::find_clone(&paths, &target).as_deref(), Some(a.p()));
    let gitlab = hosted::parse_remote_url("https://gitlab.com/equipe/paie/web").unwrap();
    assert_eq!(hosted::find_clone(&paths, &gitlab).as_deref(), Some(b.p()));
    let absent = hosted::parse_remote_url("https://github.com/contoso/autre").unwrap();
    assert_eq!(hosted::find_clone(&paths, &absent), None);
}

/// Détail d'un commit gardé en cache, et diff d'un de ses fichiers limité à ce fichier (son
/// ancien nom compris pour un renommage) : même résultat que le diff de tout le commit.
#[test]
fn detail_en_cache_et_diff_d_un_fichier_renomme() {
    let r = Repo::new();
    let text: String = (1..=40).map(|i| format!("ligne {i}\n")).collect();
    r.commit("ancien.txt", &text, "base");
    r.write("autre.txt", "x\n");
    std::fs::rename(r.path.join("ancien.txt"), r.path.join("nouveau.txt")).unwrap();
    r.write("nouveau.txt", &format!("{text}ajout\n"));
    index::stage(
        r.p(),
        &[
            "ancien.txt".to_string(),
            "nouveau.txt".to_string(),
            "autre.txt".to_string(),
        ],
    )
    .unwrap();
    let id = index::commit(r.p(), "renommage", false).unwrap();
    let target = DiffTarget::Commit {
        id: id.clone(),
        path: "nouveau.txt".into(),
    };
    // Sans détail en cache : diff de tout le commit.
    let full = diff::diff(r.p(), &target, &DiffOptions::default()).unwrap();
    let detail = diff::commit_detail(r.p(), &id, true).unwrap();
    let renamed = detail
        .files
        .iter()
        .find(|f| f.path == "nouveau.txt")
        .unwrap();
    assert_eq!(renamed.status, ChangeStatus::Renamed);
    assert_eq!(renamed.old_path.as_deref(), Some("ancien.txt"));
    // Deuxième appel : depuis le cache, identique.
    let again = diff::commit_detail(r.p(), &id, true).unwrap();
    assert_eq!(again.files.len(), detail.files.len());
    assert_eq!(again.additions, detail.additions);
    // Avec le détail en cache : diff limité au fichier et à son ancien nom.
    let narrow = diff::diff(r.p(), &target, &DiffOptions::default()).unwrap();
    assert_eq!(narrow.status, ChangeStatus::Renamed);
    assert_eq!(narrow.old_path, full.old_path);
    assert_eq!(narrow.hunks.len(), full.hunks.len());
}

/// Abandon de modifications sans changement de texte : BOM, droit d'exécution, encodage,
/// et surtout fins de ligne qu'un filtre (`text=auto`, `core.autocrlf`) normalise. Pour
/// celles-ci, l'extraction jugeait le fichier identique et ne le réécrivait pas, alors que
/// l'état le montrait modifié : il ne pouvait jamais être abandonné.
#[test]
fn abandon_des_modifications_sans_changement_de_texte() {
    let unstaged = |r: &Repo| -> Vec<String> {
        diff::status(r.p(), true)
            .unwrap()
            .unstaged
            .into_iter()
            .map(|f| f.path)
            .collect()
    };
    let r = Repo::new();
    // Fin de ligne extraite fixée : sinon CRLF sous Windows (fin de ligne native, ou
    // `core.autocrlf` de la configuration système de Git pour Windows, qui l'emporte).
    let mut config = git2::Repository::open(&r.path).unwrap().config().unwrap();
    config.set_bool("core.autocrlf", false).unwrap();
    config.set_str("core.eol", "lf").unwrap();
    r.commit(".gitattributes", "* text=auto\n", "attributs");
    r.commit("bom.txt", "texte\n", "bom");
    std::fs::write(r.path.join("bom.txt"), b"\xef\xbb\xbftexte\n").unwrap();
    // Fichier antidaté avant d'être indexé : son entrée n'est jamais « racy ». Sinon, quand
    // elle a la date de l'index (même tic d'horloge du système de fichiers, fréquent sur une
    // machine chargée), la prochaine écriture de l'index par libgit2 (`truncate_racily_clean`)
    // la voit modifiée (tailles 4 et 6) et met sa taille à 0 ; le statut hache alors le
    // fichier filtré (CRLF → LF), identique au blob, et le juge inchangé. Rien de faux pour
    // l'utilisateur (contenu normalisé identique, rien à valider ; Git lui-même le juge
    // propre ou modifié selon l'histoire de l'index), mais ce test veut le cas « modifié ».
    r.write("crlf.txt", "x\ny\n");
    std::fs::File::options()
        .write(true)
        .open(r.path.join("crlf.txt"))
        .unwrap()
        .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600))
        .unwrap();
    index::stage(r.p(), &["crlf.txt".to_string()]).unwrap();
    index::commit(r.p(), "fins de ligne", false).unwrap();
    std::fs::write(r.path.join("crlf.txt"), "x\r\ny\r\n").unwrap();
    r.commit("latin1.txt", "été\n", "encodage");
    std::fs::write(r.path.join("latin1.txt"), b"\xe9t\xe9\n").unwrap();
    r.commit("script.sh", "echo\n", "script");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(r.path.join("script.sh"), mode).unwrap();
    }
    let changed = unstaged(&r);
    assert!(changed.contains(&"crlf.txt".to_string()), "{changed:?}");
    index::discard(r.p(), &changed).unwrap();
    assert_eq!(unstaged(&r), Vec::<String>::new());
    assert_eq!(r.read("crlf.txt"), "x\ny\n");

    // `core.autocrlf` (Windows) : fichier passé en LF dans la copie de travail.
    let r = Repo::new();
    git2::Repository::open(&r.path)
        .unwrap()
        .config()
        .unwrap()
        .set_bool("core.autocrlf", true)
        .unwrap();
    r.commit("win.txt", "a\r\nb\r\n", "fichier Windows");
    std::fs::write(r.path.join("win.txt"), "a\nb\n").unwrap();
    let changed = unstaged(&r);
    index::discard(r.p(), &changed).unwrap();
    assert_eq!(unstaged(&r), Vec::<String>::new());
}

/// Abandon d'un fichier non suivi : jamais hors du dépôt (chemin absolu, `..`, `.git`, dossier
/// lié vers l'extérieur) ; un lien non suivi se retire lui-même, sa cible reste.
#[test]
fn abandon_confine_au_depot() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "base");
    let outside = r.path.parent().unwrap().join("dehors");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("precieux.txt"), "x").unwrap();
    let absolute = outside.join("precieux.txt").to_string_lossy().into_owned();
    for bad in [
        absolute.as_str(),
        "../dehors/precieux.txt",
        "../dehors",
        "sous/../../dehors",
        ".git/config",
        ".git",
        "",
    ] {
        let err = index::discard(r.p(), &[bad.to_string()]).unwrap_err();
        assert_eq!(err.code, crate::error::ErrorCode::UnsafePath, "{bad}");
    }
    assert!(outside.join("precieux.txt").exists());
    assert!(r.path.join(".git/config").exists());

    #[cfg(unix)]
    {
        // Dossier lié vers l'extérieur : rien n'est supprimé à travers lui.
        std::os::unix::fs::symlink(&outside, r.path.join("lien")).unwrap();
        index::discard(r.p(), &["lien/precieux.txt".into()]).unwrap_err();
        assert!(outside.join("precieux.txt").exists());
        // Le lien lui-même (non suivi) se retire, pas sa cible.
        index::discard(r.p(), &["lien".into()]).unwrap();
        assert!(r.path.join("lien").symlink_metadata().is_err());
        assert!(outside.join("precieux.txt").exists());
    }

    // Cas ordinaires : fichier et dossier non suivis (barre finale du statut comprise).
    r.write("neuf/x.txt", "x");
    r.write("seul.txt", "x");
    index::discard(r.p(), &["neuf/".into(), "seul.txt".into()]).unwrap();
    assert!(!r.path.join("neuf").exists() && !r.path.join("seul.txt").exists());
}

/// Icône d'un dépôt : SVG suivis proposés (casse de l'extension ignorée, non suivis exclus).
#[test]
fn svg_suivis_pour_l_icone() {
    let r = Repo::new();
    r.commit("docs/logo.svg", "<svg/>", "logo");
    r.commit("public/ICONE.SVG", "<svg/>", "icône");
    r.commit("README.md", "x", "lisez-moi");
    std::fs::write(r.path.join("brouillon.svg"), "<svg/>").unwrap();
    assert_eq!(
        crate::ai::tracked_files_with(r.p(), ".svg", 10).unwrap(),
        ["docs/logo.svg", "public/ICONE.SVG"]
    );
    assert_eq!(
        crate::ai::tracked_files_with(r.p(), ".svg", 1)
            .unwrap()
            .len(),
        1
    );
}

/// Bascule HEAD sur la branche `name` (créée depuis `from` si absente), copie de travail comprise.
fn switch_to(r: &Repo, name: &str, from: &str) {
    let repo = git2::Repository::open(&r.path).unwrap();
    if repo.find_branch(name, git2::BranchType::Local).is_err() {
        let commit = repo
            .find_commit(git2::Oid::from_str(from).unwrap())
            .unwrap();
        repo.branch(name, &commit, false).unwrap();
    }
    repo.set_head(&format!("refs/heads/{name}")).unwrap();
    repo.checkout_head(Some(git2::build::CheckoutBuilder::new().force()))
        .unwrap();
}

/// Comparaison de deux branches : fichiers, écart, patch, et extraction de fichiers dans la
/// copie de travail (préparation d'un hotfix).
#[test]
fn comparaison_de_branches_et_extraction_pour_un_hotfix() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "a");
    let base = r.commit("b.txt", "b\n", "b");
    switch_to(&r, "feature", &base);
    r.commit("a.txt", "a\nmodifié\n", "a modifié");
    std::fs::remove_file(r.path.join("b.txt")).unwrap();
    index::stage(r.p(), &["b.txt".to_string()]).unwrap();
    index::commit(r.p(), "b supprimé", false).unwrap();
    let tip = r.commit("src/c.txt", "c\n", "c ajouté");
    switch_to(&r, "main", &base);
    r.commit("d.txt", "d\n", "d sur main");

    // Directe : main contre feature, d.txt (seulement sur main) compris.
    let direct = compare::compare(r.p(), "main", "feature", CompareMode::Direct).unwrap();
    let mut files: Vec<_> = direct
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.status))
        .collect();
    files.sort_by_key(|(path, _)| *path);
    assert_eq!(
        files,
        [
            ("a.txt", ChangeStatus::Modified),
            ("b.txt", ChangeStatus::Deleted),
            ("d.txt", ChangeStatus::Deleted),
            ("src/c.txt", ChangeStatus::Added),
        ]
    );
    assert_eq!((direct.ahead, direct.behind), (3, 1));
    assert_eq!(direct.to.id, tip);
    assert!(direct.base.is_none());
    // Depuis la divergence : seulement ce que feature apporte.
    let since = compare::compare(r.p(), "main", "feature", CompareMode::MergeBase).unwrap();
    assert_eq!(since.files.len(), 3);
    assert_eq!(since.base.as_deref(), Some(base.as_str()));
    // Révision inconnue : erreur explicite.
    assert_eq!(
        compare::compare(r.p(), "main", "inconnue", CompareMode::Direct)
            .unwrap_err()
            .code,
        ErrorCode::RefNotFound
    );

    // Diff d'un fichier de la comparaison.
    let a = diff::diff(
        r.p(),
        &DiffTarget::Range {
            from: direct.from.id.clone(),
            to: direct.to.id.clone(),
            path: "a.txt".into(),
            old_path: None,
        },
        &DiffOptions::default(),
    )
    .unwrap();
    assert!(a.hunks[0].lines.iter().any(|l| l.text == "modifié"));

    // Patch des fichiers choisis, applicable par git apply.
    let patch = compare::compare_patch(
        r.p(),
        "main",
        "feature",
        CompareMode::MergeBase,
        &["a.txt".into(), "src/c.txt".into()],
    )
    .unwrap();
    assert!(patch.contains("+++ b/src/c.txt") && patch.contains("+modifié"));
    assert!(!patch.contains("b.txt"));

    // Hotfix : sur main, a.txt et c.txt pris dans feature, b.txt supprimé comme dans feature.
    compare::checkout_files(
        r.p(),
        "feature",
        &["a.txt".into(), "src/c.txt".into(), "b.txt".into()],
    )
    .unwrap();
    assert_eq!(r.read("a.txt"), "a\nmodifié\n");
    assert_eq!(r.read("src/c.txt"), "c\n");
    assert!(!r.path.join("b.txt").exists());
    assert_eq!(r.read("d.txt"), "d\n");
    let status = diff::status(r.p(), false).unwrap();
    let mut staged: Vec<_> = status.staged.iter().map(|f| f.path.as_str()).collect();
    staged.sort();
    assert_eq!(staged, ["a.txt", "b.txt", "src/c.txt"]);
    assert!(compare::checkout_files(r.p(), "feature", &["../dehors.txt".into()]).is_err());
}

/* ── Rebase interactif ─────────────────────────────────────────────────────── */

/// Messages des commits de HEAD, du plus récent au plus ancien (premiers parents).
fn first_parent_messages(r: &Repo) -> Vec<String> {
    let repo = git2::Repository::open(r.p()).unwrap();
    let mut out = Vec::new();
    let mut current = repo.head().unwrap().peel_to_commit().ok();
    while let Some(c) = current {
        out.push(c.message().unwrap().trim().to_string());
        current = c.parent(0).ok();
    }
    out
}

fn step(id: &str, action: interactive::TodoAction, message: Option<&str>) -> interactive::TodoStep {
    interactive::TodoStep {
        id: id.into(),
        action,
        message: message.map(str::to_string),
    }
}

#[test]
fn rebase_interactif_reordonner_renommer_fusionner_supprimer() {
    use interactive::{InteractiveOutcome, TodoAction::*};
    let r = Repo::new();
    let base = r.commit("base.txt", "base\n", "base");
    let a = r.commit("a.txt", "a\n", "A");
    let b = r.commit("b.txt", "b\n", "B");
    let c = r.commit("c.txt", "c\n", "C");
    let d = r.commit("d.txt", "d\n", "D");

    // Sans branche suivie : les derniers commits, jusqu'au premier.
    let auto = interactive::todo(r.p(), None).unwrap();
    assert_eq!(auto.base, None);
    assert_eq!(auto.commits.len(), 5);
    // À partir de A : A à D, du plus ancien au plus récent, rejoués sur base.
    let todo = interactive::todo(r.p(), Some(&a)).unwrap();
    assert_eq!(todo.base.as_deref(), Some(base.as_str()));
    let ids: Vec<&str> = todo.commits.iter().map(|c| c.commit.id.as_str()).collect();
    assert_eq!(ids, [a.as_str(), b.as_str(), c.as_str(), d.as_str()]);
    assert_eq!(todo.commits[0].message.trim(), "A");
    assert!(todo.commits.iter().all(|c| !c.pushed));

    // Même ordre, même message : rien ne change.
    let same: Vec<_> = ids.iter().map(|id| step(id, Pick, None)).collect();
    let unchanged = interactive::run(r.p(), todo.base.as_deref(), &todo.head, &same).unwrap();
    assert_eq!(unchanged.outcome, InteractiveOutcome::Unchanged);

    // D en premier, A renommé et B fondu dedans (message du groupe), C supprimé.
    let steps = [
        step(&d, Pick, None),
        step(&a, Reword, Some("A et B\n\ndétail")),
        step(&b, Squash, None),
        step(&c, Drop, None),
    ];
    let done = interactive::run(r.p(), todo.base.as_deref(), &todo.head, &steps).unwrap();
    assert_eq!(done.outcome, InteractiveOutcome::Done);
    assert_eq!(done.rewritten, 3);
    assert_eq!(first_parent_messages(&r), ["A et B\n\ndétail", "D", "base"]);
    // C supprimé : son fichier quitte la copie de travail ; ORIG_HEAD permet de revenir.
    assert!(!r.path.join("c.txt").exists());
    assert_eq!(r.read("a.txt"), "a\n");
    let repo = git2::Repository::open(r.p()).unwrap();
    let orig = repo.find_reference("ORIG_HEAD").unwrap().target().unwrap();
    assert_eq!(orig.to_string(), d);
    // Auteur d'origine gardé, sur la branche courante.
    let head = repo.head().unwrap();
    assert!(head.is_branch());
    assert_eq!(
        head.peel_to_commit().unwrap().author().name(),
        Ok("Testeur")
    );
    assert!(diff::status(r.p(), false).unwrap().unstaged.is_empty());

    // Fixup (message du commit gardé seul) et squash sans message (messages réunis).
    let e = r.commit("e.txt", "e\n", "E");
    let f = r.commit("f.txt", "f\n", "F");
    let g = r.commit("g.txt", "g\n", "G");
    let todo = interactive::todo(r.p(), Some(&e)).unwrap();
    let steps = [
        step(&e, Pick, None),
        step(&f, Fixup, None),
        step(&g, Squash, None),
    ];
    interactive::run(r.p(), todo.base.as_deref(), &todo.head, &steps).unwrap();
    assert_eq!(first_parent_messages(&r)[0], "E\n\nG");
    assert_eq!(r.read("f.txt"), "f\n");
}

#[test]
fn rebase_interactif_conflit_et_refus_sans_rien_toucher() {
    use interactive::TodoAction::*;
    let r = Repo::new();
    r.commit("f.txt", "un\n", "base");
    let x = r.commit("f.txt", "deux\n", "X");
    let y = r.commit("f.txt", "trois\n", "Y");
    let todo = interactive::todo(r.p(), Some(&x)).unwrap();

    // Y avant X : Y ne s'applique plus. Rien n'a bougé.
    let swapped = [step(&y, Pick, None), step(&x, Pick, None)];
    let result = interactive::run(r.p(), todo.base.as_deref(), &todo.head, &swapped).unwrap();
    assert_eq!(result.outcome, interactive::InteractiveOutcome::Conflict);
    let conflict = result.conflict.unwrap();
    assert_eq!(
        (conflict.commit.id.as_str(), conflict.files.as_slice()),
        (y.as_str(), &["f.txt".to_string()][..])
    );
    assert_eq!(first_parent_messages(&r), ["Y", "X", "base"]);
    assert_eq!(r.read("f.txt"), "trois\n");

    // La branche a bougé depuis la préparation.
    let picks = [step(&x, Pick, None), step(&y, Reword, Some("Y2"))];
    let err = interactive::run(r.p(), todo.base.as_deref(), &x, &picks).unwrap_err();
    assert_eq!(err.code, error::ErrorCode::HeadMoved);
    // Étapes incomplètes.
    let err = interactive::run(r.p(), todo.base.as_deref(), &todo.head, &picks[..1]).unwrap_err();
    assert_eq!(err.code, error::ErrorCode::HeadMoved);

    // Supprimer Y changerait f.txt, modifié localement : refus, rien n'est touché.
    r.write("f.txt", "local\n");
    let drop = [step(&x, Pick, None), step(&y, Drop, None)];
    let err = interactive::run(r.p(), todo.base.as_deref(), &todo.head, &drop).unwrap_err();
    assert_eq!(err.code, error::ErrorCode::LocalChangesWouldBeOverwritten);
    assert_eq!(r.read("f.txt"), "local\n");
    assert_eq!(first_parent_messages(&r), ["Y", "X", "base"]);
    // Renommer seulement ne change aucun fichier : la modification locale ne gêne pas.
    interactive::run(r.p(), todo.base.as_deref(), &todo.head, &picks).unwrap();
    assert_eq!(first_parent_messages(&r), ["Y2", "X", "base"]);
    assert_eq!(r.read("f.txt"), "local\n");

    // Commit d'une autre branche : hors de l'historique.
    let head = first_parent_messages(&r).len();
    assert_eq!(head, 3);
    let repo = git2::Repository::open(r.p()).unwrap();
    let tree = repo.head().unwrap().peel_to_tree().unwrap();
    let sig = repo.signature().unwrap();
    let other = repo
        .commit(None, &sig, &sig, "ailleurs", &tree, &[])
        .unwrap();
    let err = interactive::todo(r.p(), Some(&other.to_string())).unwrap_err();
    assert_eq!(err.code, error::ErrorCode::NotInHistory);
}

#[test]
fn rebase_interactif_commits_deja_pousses() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "A");
    let b = r.commit("b.txt", "b\n", "B");
    r.commit("c.txt", "c\n", "C");
    let d = r.commit("d.txt", "d\n", "D");
    let repo = git2::Repository::open(r.p()).unwrap();
    let branch = repo.head().unwrap().shorthand().unwrap().to_string();
    repo.remote("origin", "https://exemple.invalid/depot.git")
        .unwrap();
    repo.reference(
        &format!("refs/remotes/origin/{branch}"),
        git2::Oid::from_str(&b).unwrap(),
        true,
        "test",
    )
    .unwrap();
    let mut config = repo.config().unwrap();
    config
        .set_str(&format!("branch.{branch}.remote"), "origin")
        .unwrap();
    config
        .set_str(
            &format!("branch.{branch}.merge"),
            &format!("refs/heads/{branch}"),
        )
        .unwrap();

    // Sans point de départ : les commits à pousser (C et D).
    let auto = interactive::todo(r.p(), None).unwrap();
    assert_eq!(auto.base.as_deref(), Some(b.as_str()));
    assert_eq!(auto.commits.len(), 2);
    assert_eq!(auto.commits[1].commit.id, d);
    assert!(auto.commits.iter().all(|c| !c.pushed));
    // Depuis B : B est déjà poussé.
    let todo = interactive::todo(r.p(), Some(&b)).unwrap();
    let pushed: Vec<bool> = todo.commits.iter().map(|c| c.pushed).collect();
    assert_eq!(pushed, [true, false, false]);
    assert_eq!(todo.branch.as_deref(), Some(branch.as_str()));
}

/// Dépôt avec `main` (f = 1) et `feature` (f = 2, g ajouté), extrait sur `main`.
fn deux_branches() -> Repo {
    let r = Repo::new();
    r.commit("f.txt", "1\n", "c1");
    ops::create_branch(r.p(), "feature", "main", true).unwrap();
    r.commit("f.txt", "2\n", "c2");
    r.commit("g.txt", "g\n", "c3");
    ops::checkout(r.p(), "main").unwrap();
    r
}

#[test]
fn extraction_attend_le_verrou_de_l_index() {
    // Un autre (rafraîchissement de l'index, `git status` d'un éditeur) tient index.lock :
    // l'extraction attend qu'il le libère au lieu d'échouer à mi-chemin (fichiers de
    // `feature` écrits, HEAD resté sur `main`, tout en changements en cours).
    let r = deux_branches();
    let lock = r.path.join(".git/index.lock");
    std::fs::write(&lock, b"").unwrap();
    let release = {
        let lock = lock.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(200));
            std::fs::remove_file(lock).unwrap();
        })
    };
    ops::checkout(r.p(), "feature").unwrap();
    release.join().unwrap();
    assert_eq!(r.info().head.branch.as_deref(), Some("feature"));
    assert_eq!(r.read("f.txt"), "2\n");
    let st = diff::status(r.p(), false).unwrap();
    assert!(st.staged.is_empty() && st.unstaged.is_empty(), "{st:?}");
}

#[test]
fn extraction_interrompue_par_le_verrou_puis_index_ecrit() {
    // Verrou repris juste avant l'écriture de l'index : libgit2 a déjà écrit les fichiers.
    // L'index resté en mémoire est écrit une fois le verrou libéré.
    let r = deux_branches();
    let repo = git2::Repository::open(r.p()).unwrap();
    let feature = repo.revparse_single("refs/heads/feature").unwrap();
    let lock = r.path.join(".git/index.lock");
    std::fs::write(&lock, b"").unwrap();
    let error = repo
        .checkout_tree(&feature, Some(git2::build::CheckoutBuilder::new().safe()))
        .unwrap_err();
    assert_eq!(error.code(), git2::ErrorCode::Locked);
    assert_eq!(r.read("f.txt"), "2\n");
    std::fs::remove_file(&lock).unwrap();
    ops::finish_index_write(&repo, error).unwrap();
    repo.set_head("refs/heads/feature").unwrap();
    let st = diff::status(r.p(), false).unwrap();
    assert!(st.staged.is_empty() && st.unstaged.is_empty(), "{st:?}");
}

/// Écarts calculés ensemble (`ahead_behind_many`, graphe des commits en mémoire), sur des
/// historiques tirés au hasard (fusions, plusieurs racines) : exacts (comptés sur les
/// ensembles d'ancêtres) quand aucun commit n'est plus ancien que son parent, dates égales
/// comprises, et identiques à ceux de libgit2 quand les dates sont toutes distinctes.
#[test]
fn ecarts_groupes_exacts() {
    use std::collections::HashSet;
    // Générateur déterministe (xorshift) : le test rejoue toujours les mêmes historiques.
    let mut seed = 0x9E37_79B9_7F4A_7C15_u64;
    let mut random = move |below: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % below as u64) as usize
    };
    for round in 0..9 {
        let dir = TempDir::new().unwrap();
        let repo = git2::Repository::init(dir.path()).unwrap();
        let tree = repo
            .find_tree(repo.treebuilder(None).unwrap().write().unwrap())
            .unwrap();
        let mut ids: Vec<git2::Oid> = Vec::new();
        // Ancêtres de chaque commit (lui compris), par rang.
        let mut ancestors: Vec<HashSet<usize>> = Vec::new();
        for n in 0..160 {
            // Dates : croissantes, égales par paquets, ou en désordre selon la passe.
            let time = match round % 3 {
                0 => 1_700_000_000 + n as i64 * 60,
                1 => 1_700_000_000 + (n / 7) as i64 * 60,
                _ => 1_700_000_000 + (n as i64 * 60) - random(600) as i64,
            };
            let who =
                git2::Signature::new("A", "a@example.com", &git2::Time::new(time, 0)).unwrap();
            // Racine (rare après la première), un parent, ou une fusion de deux ou trois.
            let count = if ids.is_empty() || random(40) == 0 {
                0
            } else {
                1 + random(5) / 3
            };
            let mut parents: Vec<usize> = Vec::new();
            while parents.len() < count.min(ids.len()) {
                // Le plus souvent un commit récent : de longues lignées, comme un vrai dépôt.
                let back = if random(4) == 0 {
                    random(ids.len())
                } else {
                    random(ids.len().min(6))
                };
                let parent = ids.len() - 1 - back;
                if !parents.contains(&parent) {
                    parents.push(parent);
                }
            }
            let commits: Vec<git2::Commit> = parents
                .iter()
                .map(|p| repo.find_commit(ids[*p]).unwrap())
                .collect();
            let refs: Vec<&git2::Commit> = commits.iter().collect();
            let message = format!("c{n}");
            ids.push(
                repo.commit(None, &who, &who, &message, &tree, &refs)
                    .unwrap(),
            );
            let mut reached = HashSet::from([n]);
            for parent in parents {
                reached.extend(&ancestors[parent]);
            }
            ancestors.push(reached);
        }
        let mut chosen: Vec<(usize, usize)> = (0..400)
            .map(|_| (random(ids.len()), random(ids.len())))
            .collect();
        // Une paire identique, et une dans les deux sens.
        chosen.extend([(10, 10), (150, 3), (3, 150)]);
        let pairs: Vec<(git2::Oid, git2::Oid)> =
            chosen.iter().map(|&(a, b)| (ids[a], ids[b])).collect();
        let exact: Vec<(usize, usize)> = chosen
            .iter()
            .map(|&(a, b)| {
                (
                    ancestors[a].difference(&ancestors[b]).count(),
                    ancestors[b].difference(&ancestors[a]).count(),
                )
            })
            .collect();
        // Dépôt rouvert : rien en cache pour lui.
        let fresh = git2::Repository::open(dir.path()).unwrap();
        let got = history::ahead_behind_many(&fresh, &pairs);
        match round % 3 {
            0 => {
                assert_eq!(got, exact, "passe {round}");
                let libgit2: Vec<(usize, usize)> = pairs
                    .iter()
                    .map(|(a, b)| repo.graph_ahead_behind(*a, *b).unwrap())
                    .collect();
                assert_eq!(got, libgit2, "passe {round}, libgit2");
            }
            1 => assert_eq!(got, exact, "passe {round}, dates égales"),
            // Commits plus anciens que leur parent (horloges déréglées) : comme git et
            // libgit2, un ancêtre commun peut être compté, jamais l'inverse.
            _ => {
                for ((got, exact), pair) in got.iter().zip(&exact).zip(&chosen) {
                    assert!(
                        got.0 >= exact.0 && got.1 >= exact.1,
                        "passe {round}, {pair:?}"
                    );
                }
            }
        }
        // Second appel : depuis le cache, mêmes valeurs.
        assert_eq!(
            history::ahead_behind_many(&fresh, &pairs),
            got,
            "passe {round}, cache"
        );
    }
    // Commit inconnu : laissé à libgit2, qui rend (0, 0) comme `ahead_behind`.
    let dir = TempDir::new().unwrap();
    let repo = git2::Repository::init(dir.path()).unwrap();
    let missing = git2::Oid::from_str("1234567890123456789012345678901234567890").unwrap();
    let other = git2::Oid::from_str("abcdefabcdefabcdefabcdefabcdefabcdefabcd").unwrap();
    assert_eq!(
        history::ahead_behind_many(&repo, &[(missing, other), (other, missing)]),
        [(0, 0), (0, 0)]
    );
}

/// Un dossier de fichiers LFS indexé d'un coup (pointeurs calculés sur plusieurs fils) :
/// chaque fichier reçoit son propre pointeur, avec sa taille.
#[test]
fn lfs_indexation_de_nombreux_fichiers() {
    if !lfs_present() {
        eprintln!("git-lfs absent : test sauté");
        return;
    }
    let runtime = crate::lfs::GitRuntime::default();
    let r = Repo::new();
    r.commit("lisez-moi.md", "# Démo\n", "premier");
    lfs::lfs_track(r.p(), "*.bin", &runtime).unwrap();
    lfs::lfs_install(r.p(), &runtime).unwrap();
    let count = std::env::var("GITSUNE_LFS_FILES")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(24_usize);
    for n in 0..count {
        r.write(&format!("données/f{n}.bin"), &"y".repeat(100 + n));
    }
    let started = std::time::Instant::now();
    index::stage_with(
        r.p(),
        &[".gitattributes".into(), "données".into()],
        &runtime,
    )
    .unwrap();
    eprintln!("{count} fichiers LFS indexés en {:?}", started.elapsed());
    let repo = git2::Repository::open(r.p()).unwrap();
    let index = repo.index().unwrap();
    for n in 0..count {
        let entry = index
            .get_path(Path::new(&format!("données/f{n}.bin")), 0)
            .unwrap();
        let blob = repo.find_blob(entry.id).unwrap();
        assert_eq!(
            lfs::pointer_size(blob.content()),
            Some(100 + n as u64),
            "f{n}"
        );
    }
    let status = diff::status(r.p(), false).unwrap();
    assert!(status.unstaged.is_empty(), "{:?}", status.unstaged);
}

/// Désindexation : fichier modifié, nouveau, supprimé, sous-dossier ; un dossier entier ou un
/// chemin inconnu passent par libgit2 (`reset_default`), avec le même résultat.
#[test]
fn desindexation_fichier_par_fichier() {
    let r = Repo::new();
    r.commit("a.txt", "a\n", "premier");
    r.commit("dossier/b.txt", "b\n", "second");
    r.commit("dossier/c[1].txt", "c\n", "troisième");
    let staged = |r: &Repo| -> Vec<String> {
        let mut paths: Vec<String> = diff::status(r.p(), false)
            .unwrap()
            .staged
            .into_iter()
            .map(|f| f.path)
            .collect();
        paths.sort();
        paths
    };
    let all = [
        "a.txt",
        "dossier/b.txt",
        "dossier/c[1].txt",
        "dossier/neuf.txt",
        "neuf.txt",
    ];
    let change = |r: &Repo| {
        r.write("a.txt", "a modifié\n");
        // Déjà supprimé au second passage.
        let _ = std::fs::remove_file(r.path.join("dossier/b.txt"));
        r.write("dossier/c[1].txt", "c modifié\n");
        r.write("dossier/neuf.txt", "neuf\n");
        r.write("neuf.txt", "neuf\n");
        let files: Vec<String> = all.iter().map(|f| f.to_string()).collect();
        index::stage(r.p(), &files).unwrap();
        assert_eq!(staged(r), all);
    };

    // Fichier par fichier : plus rien d'indexé, la copie de travail n'a pas bougé.
    change(&r);
    index::unstage(r.p(), &["a.txt".into(), "dossier/b.txt".into()]).unwrap();
    assert_eq!(
        staged(&r),
        ["dossier/c[1].txt", "dossier/neuf.txt", "neuf.txt"]
    );
    index::unstage(r.p(), &["neuf.txt".into(), "dossier/neuf.txt".into()]).unwrap();
    assert_eq!(staged(&r), ["dossier/c[1].txt"]);
    // Nom avec un caractère de motif : laissé à libgit2, même résultat.
    index::unstage(r.p(), &["dossier/c[1].txt".into()]).unwrap();
    assert!(staged(&r).is_empty());
    assert_eq!(r.read("a.txt"), "a modifié\n");
    assert!(!r.path.join("dossier/b.txt").exists());
    assert!(r.path.join("neuf.txt").exists());
    // L'index est de nouveau celui de HEAD.
    let repo = git2::Repository::open(r.p()).unwrap();
    let head = repo.head().unwrap().peel_to_tree().unwrap();
    assert!(
        repo.diff_tree_to_index(Some(&head), None, None)
            .unwrap()
            .deltas()
            .len()
            == 0
    );

    // Un dossier entier (lu comme un motif par libgit2), puis un chemin déjà désindexé.
    change(&r);
    index::unstage(r.p(), &["dossier".into()]).unwrap();
    assert_eq!(staged(&r), ["a.txt", "neuf.txt"]);
    index::unstage(
        r.p(),
        &["a.txt".into(), "neuf.txt".into(), "inconnu.txt".into()],
    )
    .unwrap();
    assert!(staged(&r).is_empty());
}
