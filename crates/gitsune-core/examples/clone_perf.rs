//! Temps d'un clonage par le moteur, phase par phase (comptage, réception, résolution des
//! deltas, extraction) : `cargo run --release -p gitsune-core --example clone_perf -- <url>
//! [dossier parent] [--external]`. `--external` : par le Git externe (système) au lieu de
//! libgit2. À comparer avec `git clone <url>` sur la même adresse (dépôt servi en local par
//! `git daemon` pour écarter le réseau).

use std::sync::Mutex;
use std::time::Instant;

use gitsune_core::external::ExternalGit;
use gitsune_core::remote::{self, NoCredentials, Progress};
use gitsune_core::types::{CloneOptions, GitEngine, ProgressPhase};
use gitsune_core::GitRuntime;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let external = args.iter().any(|a| a == "--external");
    let mut positional = args.iter().filter(|a| *a != "--external");
    let url = positional.next().expect("url du dépôt").clone();
    let parent = positional
        .next()
        .cloned()
        .unwrap_or_else(|| std::env::temp_dir().to_string_lossy().into_owned());
    let name = format!("clone-perf-{}", std::process::id());
    let start = Instant::now();
    let state: Mutex<Option<(ProgressPhase, Instant)>> = Mutex::new(None);
    let report = |p: Progress| {
        let mut last = state.lock().unwrap();
        let changed = last.as_ref().is_none_or(|(phase, _)| *phase != p.phase);
        if changed {
            if let Some((phase, since)) = last.take() {
                println!(
                    "{:>8.1} s  fin {phase:?} ({:.1} s)",
                    start.elapsed().as_secs_f64(),
                    since.elapsed().as_secs_f64()
                );
            }
            println!(
                "{:>8.1} s  début {:?} ({}/{}, {} octets)",
                start.elapsed().as_secs_f64(),
                p.phase,
                p.current,
                p.total,
                p.bytes
            );
            *last = Some((p.phase, Instant::now()));
        }
    };
    let options = CloneOptions {
        url,
        parent: parent.clone(),
        name: Some(name.clone()),
        account_id: None,
        submodules: false,
        branch: None,
        engine: if external {
            GitEngine::External
        } else {
            GitEngine::Embedded
        },
    };
    let result = if external {
        let git = ExternalGit::new(&GitRuntime::new(None), std::env::current_exe().unwrap())
            .expect("git introuvable dans le PATH");
        git.clone(&options, &NoCredentials, &report)
    } else {
        remote::clone(&options, &NoCredentials, &report)
    };
    println!(
        "{:>8.1} s  total : {:?}",
        start.elapsed().as_secs_f64(),
        result.as_ref().map(|_| ())
    );
    if let Ok(path) = result {
        let _ = std::fs::remove_dir_all(path);
    }
}
