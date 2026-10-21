//! Statistiques d'un dépôt : auteurs, activité par jour, heures de travail (« punch card »),
//! fichiers les plus modifiés et lignes ajoutées / supprimées.
//!
//! Les commits sont parcourus du plus récent au plus ancien. Compter les lignes demande un
//! diff par commit (le plus coûteux) : seuls les `MAX_LINE_COMMITS` plus récents sont
//! comptés, les fusions sont ignorées (leurs changements sont déjà dans les commits
//! fusionnés).

use std::collections::HashMap;
use std::time::Instant;

use chrono::{Datelike, FixedOffset, TimeZone, Timelike};
use git2::{DiffOptions, Patch, Sort};

use crate::error::Result;
use crate::repo::open;
use crate::types::{AuthorStats, DayCount, ExtensionStats, FileStats, RepoStats, RepoStatsOptions};

/// Commits dont les lignes sont comptées (les plus récents de la période).
pub const MAX_LINE_COMMITS: usize = 3_000;
/// Au-delà, un fichier n'est plus détaillé (diffs générés, dépendances copiées…).
const MAX_FILES_PER_COMMIT: usize = 500;
const TOP_FILES: usize = 15;
const TOP_EXTENSIONS: usize = 8;

#[derive(Default)]
struct Author {
    name: String,
    email: String,
    commit: String,
    commits: usize,
    additions: u64,
    deletions: u64,
    first: i64,
    last: i64,
}

#[derive(Default)]
struct File {
    commits: usize,
    additions: u64,
    deletions: u64,
}

/// Extension en minuscules (`rs`, `tsx`) ou nom du fichier sans extension (`Dockerfile`).
fn extension(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    match name.rfind('.') {
        Some(i) if i > 0 => name[i + 1..].to_ascii_lowercase(),
        _ => name.to_string(),
    }
}

pub fn repo_stats(path: &str, options: &RepoStatsOptions) -> Result<RepoStats> {
    let started = Instant::now();
    let repo = open(path)?;
    let mailmap = repo.mailmap().ok();
    let mut out = RepoStats::default();

    let mut walk = repo.revwalk()?;
    walk.set_sorting(Sort::TIME)?;
    if options.all_branches {
        for glob in ["refs/heads", "refs/remotes", "refs/tags"] {
            let _ = walk.push_glob(glob);
        }
    }
    if walk.push_head().is_err() && !options.all_branches {
        // Dépôt vide : aucune statistique.
        return Ok(out);
    }

    let mut authors: HashMap<String, Author> = HashMap::new();
    let mut days: HashMap<String, usize> = HashMap::new();
    let mut files: HashMap<String, File> = HashMap::new();
    let mut extensions: HashMap<String, (u64, u64)> = HashMap::new();
    let mut punch = vec![vec![0u32; 24]; 7];
    let mut diff_options = DiffOptions::new();
    diff_options.context_lines(0).ignore_submodules(true);

    for id in walk.flatten() {
        let Ok(commit) = repo.find_commit(id) else {
            continue;
        };
        let signature = match &mailmap {
            Some(m) => commit
                .author_with_mailmap(m)
                .unwrap_or_else(|_| commit.author()),
            None => commit.author(),
        };
        let when = signature.when();
        let time = when.seconds();
        if let Some(since) = options.since {
            if time < since {
                // Tri par date de commit : on s'arrête nettement avant la période (les dates
                // d'auteur d'un rebase peuvent précéder celles des commits).
                if commit.time().seconds() < since - 30 * 86_400 {
                    break;
                }
                continue;
            }
        }

        out.commits += 1;
        out.first = Some(out.first.map_or(time, |f| f.min(time)));
        out.last = Some(out.last.map_or(time, |l| l.max(time)));
        let merge = commit.parent_count() > 1;
        if merge {
            out.merges += 1;
        }

        // Jour et heure dans le fuseau de l'auteur : son rythme de travail, pas le nôtre.
        let offset = FixedOffset::east_opt(when.offset_minutes() * 60)
            .unwrap_or_else(|| FixedOffset::east_opt(0).expect("décalage nul"));
        if let Some(local) = offset.timestamp_opt(time, 0).single() {
            *days
                .entry(local.format("%Y-%m-%d").to_string())
                .or_default() += 1;
            let weekday = local.weekday().num_days_from_monday() as usize;
            punch[weekday][local.hour() as usize] += 1;
        }

        let email = String::from_utf8_lossy(signature.email_bytes()).to_lowercase();
        let name = String::from_utf8_lossy(signature.name_bytes()).into_owned();
        let key = if email.is_empty() {
            name.to_lowercase()
        } else {
            email.clone()
        };
        let author = authors.entry(key).or_insert_with(|| Author {
            // Parcours du plus récent au plus ancien : on garde le nom le plus récent.
            name: name.clone(),
            email: email.clone(),
            commit: id.to_string(),
            first: time,
            last: time,
            ..Default::default()
        });
        author.commits += 1;
        author.first = author.first.min(time);
        author.last = author.last.max(time);

        if merge {
            continue;
        }
        if out.line_commits >= MAX_LINE_COMMITS {
            out.truncated = true;
            continue;
        }
        out.line_commits += 1;
        let tree = commit.tree().ok();
        let parent = commit.parent(0).ok().and_then(|p| p.tree().ok());
        let Ok(diff) =
            repo.diff_tree_to_tree(parent.as_ref(), tree.as_ref(), Some(&mut diff_options))
        else {
            continue;
        };
        let count = diff.deltas().len();
        for idx in 0..count.min(MAX_FILES_PER_COMMIT) {
            let Some(delta) = diff.get_delta(idx) else {
                continue;
            };
            let Some(file_path) = delta
                .new_file()
                .path()
                .or_else(|| delta.old_file().path())
                .map(|p| p.to_string_lossy().replace('\\', "/"))
            else {
                continue;
            };
            let (adds, dels) = if delta.new_file().is_binary() || delta.old_file().is_binary() {
                (0, 0)
            } else {
                Patch::from_diff(&diff, idx)
                    .ok()
                    .flatten()
                    .and_then(|p| p.line_stats().ok())
                    .map(|(_, a, d)| (a as u64, d as u64))
                    .unwrap_or((0, 0))
            };
            author.additions += adds;
            author.deletions += dels;
            out.additions += adds;
            out.deletions += dels;
            let ext = extensions.entry(extension(&file_path)).or_default();
            ext.0 += adds;
            ext.1 += dels;
            let file = files.entry(file_path).or_default();
            file.commits += 1;
            file.additions += adds;
            file.deletions += dels;
        }
    }

    out.authors = authors
        .into_values()
        .map(|a| AuthorStats {
            name: a.name,
            email: a.email,
            commit: a.commit,
            commits: a.commits,
            additions: a.additions,
            deletions: a.deletions,
            first: a.first,
            last: a.last,
        })
        .collect();
    out.authors.sort_by(|a, b| {
        b.commits
            .cmp(&a.commits)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    let mut days: Vec<DayCount> = days
        .into_iter()
        .map(|(date, count)| DayCount { date, count })
        .collect();
    days.sort_by(|a, b| a.date.cmp(&b.date));
    out.active_days = days.len();
    out.days = days;

    let mut files: Vec<FileStats> = files
        .into_iter()
        .map(|(path, f)| FileStats {
            path,
            commits: f.commits,
            additions: f.additions,
            deletions: f.deletions,
        })
        .collect();
    files.sort_by(|a, b| {
        b.commits
            .cmp(&a.commits)
            .then_with(|| (b.additions + b.deletions).cmp(&(a.additions + a.deletions)))
            .then_with(|| a.path.cmp(&b.path))
    });
    files.truncate(TOP_FILES);
    out.files = files;

    let mut extensions: Vec<ExtensionStats> = extensions
        .into_iter()
        .filter(|(_, (a, d))| a + d > 0)
        .map(|(extension, (additions, deletions))| ExtensionStats {
            extension,
            additions,
            deletions,
        })
        .collect();
    extensions.sort_by(|a, b| {
        (b.additions + b.deletions)
            .cmp(&(a.additions + a.deletions))
            .then_with(|| a.extension.cmp(&b.extension))
    });
    extensions.truncate(TOP_EXTENSIONS);
    out.extensions = extensions;

    out.punch_card = punch;
    out.elapsed_ms = started.elapsed().as_millis() as u64;
    Ok(out)
}
