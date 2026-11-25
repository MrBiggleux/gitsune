//! Temps d'un stash sur un dépôt synthétique de type Angular : fichiers suivis, un fichier
//! modifié, `node_modules` ignoré et un cache non suivi (`.angular/cache`, souvent absent des
//! anciens `.gitignore`) : `cargo run --release -p gitsune-core --example stash_perf -- <dossier vide>`
//! (`--no-cache` : sans le cache non suivi).

use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::Instant;

use gitsune_core::{repo, stash};

fn git(dir: &Path, args: &[&str]) {
    let ok = Command::new("git")
        .current_dir(dir)
        .args(args)
        .status()
        .unwrap();
    assert!(ok.success(), "git {args:?}");
}

fn files(root: &Path, dir: &str, count: usize, size: usize) {
    for i in 0..count {
        let d = root.join(dir).join(format!("d{}", i / 200));
        fs::create_dir_all(&d).unwrap();
        fs::write(
            d.join(format!("f{i}.js")),
            "x".repeat(size) + &i.to_string(),
        )
        .unwrap();
    }
}

fn time<T>(label: &str, work: impl FnOnce() -> T) -> T {
    let start = Instant::now();
    let out = work();
    println!(
        "{label:<50} {:>9.1} ms",
        start.elapsed().as_secs_f64() * 1000.0
    );
    out
}

fn main() {
    let root = std::env::args().nth(1).expect("dossier vide");
    let cache = !std::env::args().any(|a| a == "--no-cache");
    let root = Path::new(&root);
    fs::create_dir_all(root).unwrap();
    git(root, &["init", "-q"]);
    git(root, &["config", "user.email", "perf@example.com"]);
    git(root, &["config", "user.name", "perf"]);
    fs::write(root.join(".gitignore"), "node_modules/\ndist/\n").unwrap();
    fs::write(root.join("angular.json"), "{}\n").unwrap();
    files(root, "src", 5_000, 400);
    git(root, &["add", "-A"]);
    git(root, &["commit", "-qm", "base"]);
    files(root, "node_modules", 40_000, 300);
    if cache {
        files(root, ".angular/cache", 15_000, 4_000);
    }
    let path = root.to_str().unwrap();
    for round in 0..2 {
        fs::write(root.join("angular.json"), format!("{{ \"v\": {round} }}\n")).unwrap();
        time("état : comptes (change_counts)", || {
            let r = git2::Repository::open(path).unwrap();
            repo::change_counts(&r).unwrap()
        });
        time(&format!("stash sans les non suivis (tour {round})"), || {
            stash::stash_save(path, "perf", false, false).unwrap()
        });
        stash::stash_apply(path, 0, true).unwrap();
        let done = time(&format!("stash avec les non suivis (tour {round})"), || {
            stash::stash_save(path, "perf", true, false).unwrap()
        });
        println!(
            "  → {} suivi(s), {} non suivi(s)",
            done.files, done.untracked
        );
        time("pop", || stash::stash_apply(path, 0, true).unwrap());
    }
}
