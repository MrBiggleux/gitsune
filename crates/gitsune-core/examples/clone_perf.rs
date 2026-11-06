//! Temps d'un clonage par le moteur, phase par phase (comptage, réception, résolution des
//! deltas, extraction) : `cargo run --release -p gitsune-core --example clone_perf -- <url> [dossier parent]`.
//! À comparer avec `git clone <url>` sur la même adresse (dépôt servi en local par
//! `git daemon` pour écarter le réseau).

use std::sync::Mutex;
use std::time::Instant;

use gitsune_core::remote::{self, NoCredentials, Progress};
use gitsune_core::types::{CloneOptions, ProgressPhase};

fn main() {
    let url = std::env::args().nth(1).expect("url du dépôt");
    let parent = std::env::args()
        .nth(2)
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
    };
    let result = remote::clone(&options, &NoCredentials, &report);
    println!(
        "{:>8.1} s  total : {:?}",
        start.elapsed().as_secs_f64(),
        result.as_ref().map(|_| ())
    );
    if let Ok(path) = result {
        let _ = std::fs::remove_dir_all(path);
    }
}
