//! Temps des opérations courantes du moteur sur un dépôt (gros dépôt de préférence) :
//! `cargo run --release -p gitsune-core --example perf -- <dépôt>`
//!
//! Les « 2e appel » montrent l'effet des caches (ordre de l'historique, écarts, lignes).

use std::time::Instant;

use gitsune_core::types::{BranchStatsOptions, LogOptions, RepoStatsOptions};
use gitsune_core::{diff, repo, repo_stats, stash};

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
    time("ouverture (open_repo)", || repo::info(path).unwrap());
    let refs = time("références", || repo::refs(path).unwrap());
    println!("  {} références", refs.len());
    time("références (2e appel)", || repo::refs(path).unwrap());
    time("remises", || stash::stashes(path).unwrap());
    let status = time("état de la copie de travail", || {
        diff::status(path).unwrap()
    });
    println!(
        "  {} indexés, {} non indexés",
        status.staged.len(),
        status.unstaged.len()
    );

    let page = |skip, limit| LogOptions {
        skip,
        limit,
        include_stashes: true,
        branch: None,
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
    if let Some(commit) = first.commits.get(10) {
        time("détail d'un commit", || {
            diff::commit_detail(path, &commit.id).unwrap()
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
}
