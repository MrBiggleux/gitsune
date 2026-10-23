//! Temps des opérations courantes du moteur sur un dépôt (gros dépôt de préférence) :
//! `cargo run --release -p gitsune-core --example perf -- <dépôt>`
//!
//! Les « 2e appel » montrent l'effet des caches (ordre de l'historique, écarts, lignes).
//! Avec `--write` (sur une copie du dépôt !), mesure aussi la mise à jour de l'ordre après un
//! commit : une branche `gitsune-perf` est créée sur un nouveau commit.

use std::time::Instant;

use gitsune_core::rules::{self, RuleFiles};
use gitsune_core::types::RepoSettings;
use gitsune_core::types::{BranchStatsOptions, LogOptions, RepoStatsOptions};
use gitsune_core::{ai, diff, history, repo, repo_settings, repo_stats, stash};

fn time<T>(label: &str, work: impl FnOnce() -> T) -> T {
    let start = Instant::now();
    let out = work();
    println!(
        "{label:<40} {:>9.1} ms",
        start.elapsed().as_secs_f64() * 1000.0
    );
    out
}

fn main() {
    let path = std::env::args().nth(1).expect("chemin du dépôt");
    let path = path.as_str();
    time("ouverture, sans comptes (open_repo)", || {
        repo::info_with(path, false).unwrap()
    });
    time("ouverture, avec comptes", || repo::info(path).unwrap());
    // Paramètres du dépôt avec les trois niveaux (lus à chaque ouverture) : configuration
    // globale et espace de travail dans un dossier temporaire, jamais le vrai ~/.gitconfig.
    let tmp = std::env::temp_dir().join(format!("gitsune-perf-{}", std::process::id()));
    let files = RuleFiles {
        global: Some(tmp.join("global.gitconfig")),
        common: tmp.join("common.gitconfig"),
        workspaces_dir: tmp.join("workspaces"),
    };
    let parent = std::path::Path::new(path)
        .canonicalize()
        .unwrap()
        .parent()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    let rule = |patterns: &[&str]| RepoSettings {
        protected_branches: patterns.iter().map(|p| p.to_string()).collect(),
        hidden_branches: vec!["dependabot/*".into()],
        ..RepoSettings::default()
    };
    rules::set_common_rules(&files, &rule(&["main", "release/*"])).unwrap();
    rules::set_workspace_rules(&files, &parent, &rule(&["hotfix/*"])).unwrap();
    let roots = vec![parent.clone()];
    time("paramètres du dépôt (3 niveaux)", || {
        repo_settings::repo_settings(path, &files, &roots).unwrap()
    });
    time("paramètres du dépôt (2e appel)", || {
        repo_settings::repo_settings(path, &files, &roots).unwrap()
    });
    let _ = std::fs::remove_dir_all(&tmp);
    let refs = time("références", || repo::refs(path).unwrap());
    println!("  {} références", refs.len());
    time("références (2e appel)", || repo::refs(path).unwrap());
    time("remises", || stash::stashes(path).unwrap());
    let status = time("état de la copie de travail", || {
        diff::status(path, true).unwrap()
    });
    println!(
        "  {} indexés, {} non indexés",
        status.staged.len(),
        status.unstaged.len()
    );
    time("état de la copie de travail (2e appel)", || {
        diff::status(path, true).unwrap()
    });
    time("état sans comptes de lignes", || {
        diff::status(path, false).unwrap()
    });

    let page = |skip, limit| LogOptions {
        skip,
        limit,
        include_stashes: true,
        branch: None,
        hidden: Vec::new(),
    };
    let first = time("historique : 1re page", || {
        repo::log(path, &page(0, 1500)).unwrap()
    });
    time("historique : page suivante", || {
        repo::log(path, &page(1500, 1500)).unwrap()
    });
    time("historique : page lointaine", || {
        repo::log(path, &page(30_000, 1500)).unwrap()
    });
    time("historique : rechargement (6000)", || {
        repo::log(path, &page(0, 6000)).unwrap()
    });
    // Branches masquées (paramètres du dépôt) : premier parcours avec les motifs, cache,
    // puis retour à toutes les branches (mise à jour par morceaux).
    let hidden = |skip, limit| LogOptions {
        hidden: vec!["feature/*".into(), "dependabot/*".into()],
        ..page(skip, limit)
    };
    time("historique masqué : 1re page", || {
        repo::log(path, &hidden(0, 1500)).unwrap()
    });
    time("historique masqué : 1re page (2e appel)", || {
        repo::log(path, &hidden(0, 1500)).unwrap()
    });
    time("historique : retour à toutes les branches", || {
        repo::log(path, &page(0, 1500)).unwrap()
    });
    time("historique masqué : de nouveau (bascule)", || {
        repo::log(path, &hidden(0, 1500)).unwrap()
    });
    time("historique : toutes les branches (bascule)", || {
        repo::log(path, &page(0, 1500)).unwrap()
    });
    let git = git2::Repository::open(path).unwrap();
    // Laisse l'écriture de l'ordre sur disque se terminer (arrière-plan).
    std::thread::sleep(std::time::Duration::from_millis(500));
    history::forget(git.path());
    time("historique : 1re page après redémarrage", || {
        repo::log(path, &page(0, 1500)).unwrap()
    });
    if std::env::args().any(|a| a == "--write") {
        let head = git.head().unwrap().peel_to_commit().unwrap();
        let sig = git2::Signature::now("Perf", "perf@example.com").unwrap();
        let id = git
            .commit(None, &sig, &sig, "perf", &head.tree().unwrap(), &[&head])
            .unwrap();
        git.reference("refs/heads/gitsune-perf", id, true, "perf")
            .unwrap();
        time("historique : 1re page après un commit", || {
            repo::log(path, &page(0, 1500)).unwrap()
        });
        git.find_reference("refs/heads/gitsune-perf")
            .unwrap()
            .delete()
            .unwrap();
        time("historique : 1re page, branche supprimée", || {
            repo::log(path, &page(0, 1500)).unwrap()
        });
    }
    if let Some(commit) = first.commits.get(10) {
        time("détail d'un commit", || {
            diff::commit_detail(path, &commit.id, true).unwrap()
        });
        time("détail d'un commit, sans lignes", || {
            diff::commit_detail(path, &commit.id, false).unwrap()
        });
    }
    // Le plus gros commit : le premier (dépôts synthétiques), souvent le cas extrême.
    if let Some(last) = repo::log(path, &page(0, usize::MAX))
        .unwrap()
        .commits
        .last()
    {
        time("détail du premier commit", || {
            diff::commit_detail(path, &last.id, true).unwrap()
        });
        time("détail du premier commit, sans lignes", || {
            diff::commit_detail(path, &last.id, false).unwrap()
        });
    }

    let stats = RepoStatsOptions {
        since: None,
        all_branches: false,
        branch: None,
    };
    time("statistiques", || {
        repo_stats::repo_stats(path, &stats).unwrap()
    });
    time("statistiques (2e appel)", || {
        repo_stats::repo_stats(path, &stats).unwrap()
    });
    let branches = BranchStatsOptions {
        since: None,
        remotes: false,
    };
    time("statistiques par branche", || {
        repo_stats::branch_stats(path, &branches).unwrap()
    });
    time("statistiques par branche (2e appel)", || {
        repo_stats::branch_stats(path, &branches).unwrap()
    });
    let found = time("assistants IA (catalogue)", || ai::ai_files(path).unwrap());
    println!(
        "  {} fichiers{}",
        found.files.len(),
        if found.truncated {
            ", recherche imbriquée tronquée"
        } else {
            ""
        }
    );
    time("assistants IA (2e appel)", || ai::ai_files(path).unwrap());
}
