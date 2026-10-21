//! Statistiques d'un dépôt : auteurs, activité par jour, heures de travail (« punch card »),
//! fichiers les plus modifiés et lignes ajoutées / supprimées.
//!
//! Les commits sont parcourus du plus récent au plus ancien. Compter les lignes demande un
//! diff par commit (le plus coûteux) : seuls les `MAX_LINE_COMMITS` plus récents sont
//! comptés, les fusions sont ignorées (leurs changements sont déjà dans les commits
//! fusionnés).

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use chrono::{Datelike, FixedOffset, TimeZone, Timelike};
use git2::{BranchType, DiffOptions, Oid, Patch, Repository, Sort};

use crate::error::Result;
use crate::repo::open;
use crate::types::{
    AuthorStats, BranchStats, BranchStatsOptions, BranchStatsReport, DayCount, ExtensionStats,
    FileStats, RefKind, RepoStats, RepoStatsOptions,
};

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

/// Lignes ajoutées / supprimées d'un fichier dans un commit.
struct FileLines {
    path: String,
    additions: u64,
    deletions: u64,
}

/// Lignes déjà comptées par commit (un commit ne change jamais) : changer de période ou
/// rouvrir les statistiques ne refait pas les diffs.
static LINES: Mutex<Option<HashMap<Oid, Arc<Vec<FileLines>>>>> = Mutex::new(None);
/// Commits gardés au plus dans ce cache (il repart de zéro au-delà).
const LINES_CAPACITY: usize = 50_000;

/// Lignes de chaque commit (dans l'ordre de `ids`) : depuis le cache, sinon par des diffs
/// répartis sur plusieurs fils (chacun avec son propre `Repository`, qui n'est pas partageable).
fn commit_lines(repo: &Repository, ids: &[Oid]) -> Vec<Arc<Vec<FileLines>>> {
    let cached: Vec<Option<Arc<Vec<FileLines>>>> = match LINES.lock() {
        Ok(cache) => ids
            .iter()
            .map(|id| cache.as_ref().and_then(|c| c.get(id).cloned()))
            .collect(),
        Err(_) => vec![None; ids.len()],
    };
    let missing: Vec<Oid> = ids
        .iter()
        .zip(&cached)
        .filter(|(_, c)| c.is_none())
        .map(|(id, _)| *id)
        .collect();
    let mut computed: HashMap<Oid, Arc<Vec<FileLines>>> = HashMap::new();
    if !missing.is_empty() {
        let threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .clamp(1, 8)
            .min(missing.len().div_ceil(50).max(1));
        let chunk = missing.len().div_ceil(threads);
        let git_dir = repo.path().to_path_buf();
        std::thread::scope(|scope| {
            let handles: Vec<_> = missing
                .chunks(chunk)
                .map(|ids| {
                    let git_dir = git_dir.clone();
                    scope.spawn(move || {
                        let Ok(repo) = Repository::open(&git_dir) else {
                            return Vec::new();
                        };
                        ids.iter()
                            .map(|id| (*id, Arc::new(lines_of(&repo, *id))))
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            for handle in handles {
                computed.extend(handle.join().unwrap_or_default());
            }
        });
        if let Ok(mut cache) = LINES.lock() {
            let map = cache.get_or_insert_with(Default::default);
            if map.len() + computed.len() > LINES_CAPACITY {
                map.clear();
            }
            map.extend(computed.iter().map(|(id, lines)| (*id, lines.clone())));
        }
    }
    ids.iter()
        .zip(cached)
        .map(|(id, cached)| {
            cached
                .or_else(|| computed.get(id).cloned())
                .unwrap_or_default()
        })
        .collect()
}

/// Lignes d'un commit par rapport à son premier parent (`MAX_FILES_PER_COMMIT` fichiers).
fn lines_of(repo: &Repository, id: Oid) -> Vec<FileLines> {
    let mut out = Vec::new();
    let Ok(commit) = repo.find_commit(id) else {
        return out;
    };
    let mut diff_options = DiffOptions::new();
    diff_options.context_lines(0).ignore_submodules(true);
    let tree = commit.tree().ok();
    let parent = commit.parent(0).ok().and_then(|p| p.tree().ok());
    let Ok(diff) = repo.diff_tree_to_tree(parent.as_ref(), tree.as_ref(), Some(&mut diff_options))
    else {
        return out;
    };
    let count = diff.deltas().len();
    for idx in 0..count.min(MAX_FILES_PER_COMMIT) {
        let Some(delta) = diff.get_delta(idx) else {
            continue;
        };
        let Some(path) = delta
            .new_file()
            .path()
            .or_else(|| delta.old_file().path())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
        else {
            continue;
        };
        let (additions, deletions) = if delta.new_file().is_binary() || delta.old_file().is_binary()
        {
            (0, 0)
        } else {
            Patch::from_diff(&diff, idx)
                .ok()
                .flatten()
                .and_then(|p| p.line_stats().ok())
                .map(|(_, a, d)| (a as u64, d as u64))
                .unwrap_or((0, 0))
        };
        out.push(FileLines {
            path,
            additions,
            deletions,
        });
    }
    out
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
    if options.all_branches {
        let _ = walk.push_head();
    } else if let Some(name) = options.branch.as_deref() {
        walk.push(branch_target(&repo, name).ok_or_else(|| err!(RefNotFound, name))?)?;
    } else if walk.push_head().is_err() {
        // Dépôt vide : aucune statistique.
        return Ok(out);
    }

    let mut authors: HashMap<String, Author> = HashMap::new();
    let mut days: HashMap<String, usize> = HashMap::new();
    let mut files: HashMap<String, File> = HashMap::new();
    let mut extensions: HashMap<String, (u64, u64)> = HashMap::new();
    let mut punch = vec![vec![0u32; 24]; 7];
    let mut line_jobs: Vec<(Oid, String)> = Vec::new();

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
        let author_key = key.clone();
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
        // Lignes comptées ensuite, en parallèle (le plus coûteux : un diff par commit).
        line_jobs.push((id, author_key));
    }

    let lines = commit_lines(
        &repo,
        &line_jobs.iter().map(|(id, _)| *id).collect::<Vec<_>>(),
    );
    for ((_, key), files_of_commit) in line_jobs.iter().zip(lines) {
        let Some(author) = authors.get_mut(key) else {
            continue;
        };
        for change in files_of_commit.iter() {
            let (adds, dels) = (change.additions, change.deletions);
            author.additions += adds;
            author.deletions += dels;
            out.additions += adds;
            out.deletions += dels;
            let ext = extensions.entry(extension(&change.path)).or_default();
            ext.0 += adds;
            ext.1 += dels;
            let file = files.entry(change.path.clone()).or_default();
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

/* ── Statistiques par branche ─────────────────────────────────────────────── */

/// Branches comparées au plus (les plus récentes).
pub const MAX_BRANCHES: usize = 200;
/// Commits parcourus au plus par branche (au-delà : `truncated`).
const MAX_BRANCH_COMMITS: usize = 20_000;
const WEEK: i64 = 7 * 86_400;
/// Semaines de l'activité par branche pour « tout l'historique ».
const DEFAULT_WEEKS: usize = 26;

/// Commit visé par une branche : nom court ou complet, locale puis distante.
pub fn branch_target(repo: &Repository, name: &str) -> Option<Oid> {
    let candidates = [
        name.to_string(),
        format!("refs/heads/{name}"),
        format!("refs/remotes/{name}"),
    ];
    candidates.iter().find_map(|r| {
        repo.find_reference(r)
            .ok()
            .and_then(|r| r.peel_to_commit().ok())
            .map(|c| c.id())
    })
}

/// Branche de référence : cible de `origin/HEAD` (sa version locale si elle existe), sinon
/// main, master, develop, trunk, sinon la branche courante.
fn default_base(repo: &Repository) -> Option<(String, Oid)> {
    let local = |name: &str| {
        repo.find_branch(name, BranchType::Local)
            .ok()
            .and_then(|b| b.get().peel_to_commit().ok())
            .map(|c| (name.to_string(), c.id()))
    };
    if let Ok(head) = repo.find_reference("refs/remotes/origin/HEAD") {
        if let Some(target) = head.symbolic_target().ok().flatten().map(str::to_string) {
            let short = target.trim_start_matches("refs/remotes/").to_string();
            let name = short.trim_start_matches("origin/").to_string();
            if let Some(found) = local(&name) {
                return Some(found);
            }
            if let Ok(commit) = repo
                .find_reference(&target)
                .and_then(|r| r.peel_to_commit())
            {
                return Some((short, commit.id()));
            }
        }
    }
    ["main", "master", "develop", "trunk"]
        .iter()
        .find_map(|name| local(name))
        .or_else(|| {
            let head = repo.head().ok()?;
            let name = head.shorthand().ok()?.to_string();
            Some((name, head.peel_to_commit().ok()?.id()))
        })
}

/// Branches comparées à la branche de référence : avance / retard, dernier commit, et
/// activité propre à chaque branche sur la période (commits absents de la base).
pub fn branch_stats(path: &str, options: &BranchStatsOptions) -> Result<BranchStatsReport> {
    let started = Instant::now();
    let repo = open(path)?;
    let mailmap = repo.mailmap().ok();
    let mut out = BranchStatsReport::default();
    let Some((base_name, base)) = default_base(&repo) else {
        return Ok(out);
    };
    out.base = Some(base_name.clone());
    let current = repo
        .head()
        .ok()
        .filter(|h| h.is_branch())
        .and_then(|h| h.shorthand().ok().map(str::to_string));

    // Branches locales, puis distantes sans équivalent local (sauf `origin/HEAD`).
    let mut refs: Vec<(String, RefKind, Oid)> = Vec::new();
    let mut locals = HashSet::new();
    for (kind, branch_type) in [
        (RefKind::Local, BranchType::Local),
        (RefKind::Remote, BranchType::Remote),
    ] {
        if kind == RefKind::Remote && !options.remotes {
            continue;
        }
        for (branch, _) in repo.branches(Some(branch_type))?.flatten() {
            let Some(name) = branch.name().ok().flatten().map(str::to_string) else {
                continue;
            };
            let Ok(commit) = branch.get().peel_to_commit() else {
                continue;
            };
            if kind == RefKind::Local {
                locals.insert(name.clone());
            } else if name.ends_with("/HEAD")
                || name
                    .split_once('/')
                    .is_some_and(|(_, short)| locals.contains(short))
            {
                continue;
            }
            refs.push((name, kind, commit.id()));
        }
    }

    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or_default();
    let weeks = options
        .since
        .map(|since| (((now - since).max(1) + WEEK - 1) / WEEK) as usize)
        .unwrap_or(DEFAULT_WEEKS)
        .clamp(1, 53);
    let window_start = now - weeks as i64 * WEEK;

    let signature_of = |commit: &git2::Commit| match &mailmap {
        Some(m) => commit
            .author_with_mailmap(m)
            .unwrap_or_else(|_| commit.author())
            .to_owned(),
        None => commit.author().to_owned(),
    };

    // Écarts avec la base, calculés en parallèle (et gardés en mémoire).
    let pairs: Vec<(Oid, Oid)> = refs.iter().map(|(_, _, oid)| (*oid, base)).collect();
    let gaps = crate::history::ahead_behind_many(&repo, &pairs);
    let mut branches = Vec::new();
    for ((name, kind, oid), (ahead, behind)) in refs.into_iter().zip(gaps) {
        let Ok(tip) = repo.find_commit(oid) else {
            continue;
        };
        let signature = signature_of(&tip);
        let is_base = oid == base && name == base_name;
        branches.push(BranchStats {
            current: kind == RefKind::Local && current.as_deref() == Some(name.as_str()),
            name,
            kind,
            is_base,
            commit: oid.to_string(),
            last: signature.when().seconds(),
            author_name: String::from_utf8_lossy(signature.name_bytes()).into_owned(),
            author_email: String::from_utf8_lossy(signature.email_bytes()).to_lowercase(),
            ahead,
            behind,
            commits: 0,
            authors: 0,
            weeks: vec![0; weeks],
        });
    }
    branches.sort_by(|a, b| b.last.cmp(&a.last).then_with(|| a.name.cmp(&b.name)));
    if branches.len() > MAX_BRANCHES {
        // La base et la branche courante restent, même anciennes.
        let mut kept: Vec<BranchStats> = Vec::with_capacity(MAX_BRANCHES);
        let (keep, rest): (Vec<_>, Vec<_>) =
            branches.into_iter().partition(|b| b.is_base || b.current);
        kept.extend(keep);
        kept.extend(
            rest.into_iter()
                .take(MAX_BRANCHES.saturating_sub(kept.len())),
        );
        kept.sort_by(|a, b| b.last.cmp(&a.last).then_with(|| a.name.cmp(&b.name)));
        branches = kept;
        out.truncated = true;
    }

    // Activité propre : commits atteignables depuis la branche mais pas depuis la base (la
    // base elle-même : toute son histoire de la période).
    for branch in &mut branches {
        let Ok(oid) = Oid::from_str(&branch.commit) else {
            continue;
        };
        if !branch.is_base && (oid == base || branch.ahead == 0) {
            // Aucun commit propre (branche fusionnée) : inutile de parcourir la base, ce qui
            // coûte cher pour une vieille branche.
            continue;
        }
        let mut walk = repo.revwalk()?;
        walk.set_sorting(Sort::TIME)?;
        walk.push(oid)?;
        if !branch.is_base {
            walk.hide(base)?;
        }
        let mut people = HashSet::new();
        for (seen, id) in walk.flatten().enumerate() {
            if seen >= MAX_BRANCH_COMMITS {
                out.truncated = true;
                break;
            }
            let Ok(commit) = repo.find_commit(id) else {
                continue;
            };
            let time = signature_of(&commit).when().seconds();
            if let Some(since) = options.since {
                if time < since {
                    if commit.time().seconds() < since - 30 * 86_400 {
                        break;
                    }
                    continue;
                }
            }
            branch.commits += 1;
            let signature = signature_of(&commit);
            let email = String::from_utf8_lossy(signature.email_bytes()).to_lowercase();
            people.insert(email);
            if time >= window_start && time <= now {
                let index = ((time - window_start) / WEEK) as usize;
                if let Some(week) = branch.weeks.get_mut(index.min(weeks - 1)) {
                    *week += 1;
                }
            }
        }
        branch.authors = people.len();
    }

    out.branches = branches;
    out.elapsed_ms = started.elapsed().as_millis() as u64;
    Ok(out)
}
