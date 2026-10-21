//! Accueil : résumé des dépôts récents et activité (commits par jour).

use std::collections::{BTreeMap, HashSet};
use std::path::Path;

use chrono::{Duration, Local, NaiveDate, TimeZone};
use git2::{Repository, Sort};

use crate::repo::{self, dir_name};
use crate::types::{ActivityStats, DayCount, LastCommit, RepoActivity, RepoSummary};

fn summary(path: &str) -> RepoSummary {
    let mut out = RepoSummary {
        path: path.to_string(),
        name: dir_name(Path::new(path)),
        exists: false,
        branch: None,
        changes: 0,
        ahead: 0,
        behind: 0,
        last_commit: None,
        hosted: None,
    };
    let Ok(repo) = Repository::open(path) else {
        return out;
    };
    out.exists = true;
    if let Ok(head) = repo::head_info(&repo) {
        out.branch = head.branch;
        out.ahead = head.ahead;
        out.behind = head.behind;
    }
    out.changes = repo::change_counts(&repo).map(|(c, _)| c).unwrap_or(0);
    if let Ok(Some(commit)) = repo::head_commit(&repo) {
        out.last_commit = Some(LastCommit {
            summary: commit
                .summary()
                .ok()
                .flatten()
                .unwrap_or_default()
                .to_string(),
            time: commit.time().seconds(),
            author: String::from_utf8_lossy(commit.author().name_bytes()).into_owned(),
        });
    }
    if let Ok(remotes) = repo::remotes(&repo) {
        out.hosted = remotes
            .iter()
            .find(|r| r.name == "origin")
            .or(remotes.first())
            .and_then(|r| r.hosted.clone());
    }
    out
}

/// Résumé de chaque dépôt (`exists` faux s'il a disparu) ; jamais d'erreur globale.
pub fn summaries(paths: &[String]) -> Vec<RepoSummary> {
    paths.iter().map(|p| summary(p)).collect()
}

fn local_date(time: i64) -> Option<NaiveDate> {
    Local
        .timestamp_opt(time, 0)
        .single()
        .map(|d| d.date_naive())
}

/// Commits des `days` derniers jours (heure locale) dont l'auteur a une des adresses
/// `emails` (toutes si la liste est vide), sur les branches locales.
pub fn activity(paths: &[String], emails: &[String], days: u32) -> ActivityStats {
    let days = days.clamp(1, 3_660);
    let today = Local::now().date_naive();
    let first = today - Duration::days(i64::from(days) - 1);
    let emails: HashSet<String> = emails.iter().map(|e| e.trim().to_lowercase()).collect();
    let mut per_day: BTreeMap<NaiveDate, usize> = BTreeMap::new();
    let mut repos = Vec::new();

    for path in paths {
        let Ok(repo) = Repository::open(path) else {
            continue;
        };
        let Ok(mut walk) = repo.revwalk() else {
            continue;
        };
        let _ = walk.set_sorting(Sort::TIME);
        let _ = walk.push_glob("refs/heads");
        let _ = walk.push_head();
        let mut count = 0;
        for id in walk.flatten() {
            let Ok(commit) = repo.find_commit(id) else {
                continue;
            };
            let Some(date) = local_date(commit.author().when().seconds()) else {
                continue;
            };
            // Tri par date de commit : on s'arrête nettement avant la période.
            let committed = local_date(commit.time().seconds()).unwrap_or(date);
            if committed < first - Duration::days(30) {
                break;
            }
            if date < first || date > today {
                continue;
            }
            let author = commit.author();
            let email = String::from_utf8_lossy(author.email_bytes()).to_lowercase();
            if !emails.is_empty() && !emails.contains(&email) {
                continue;
            }
            *per_day.entry(date).or_default() += 1;
            count += 1;
        }
        if count > 0 {
            repos.push(RepoActivity {
                path: path.clone(),
                name: dir_name(Path::new(path)),
                count,
            });
        }
    }
    repos.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
    repos.truncate(8);

    let mut out = Vec::with_capacity(days as usize);
    let mut date = first;
    while date <= today {
        out.push(DayCount {
            date: date.format("%Y-%m-%d").to_string(),
            count: per_day.get(&date).copied().unwrap_or(0),
        });
        date += Duration::days(1);
    }
    ActivityStats {
        total: out.iter().map(|d| d.count).sum(),
        days: out,
        repos,
    }
}

/// Dossier où cloner par défaut : un dossier de projets usuel s'il existe, sinon le
/// dossier personnel.
pub fn default_clone_dir() -> String {
    let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(std::path::PathBuf::from)
    else {
        return ".".into();
    };
    for sub in [
        "source/repos",
        "source",
        "Projects",
        "projects",
        "Developer",
        "dev",
        "code",
        "git",
    ] {
        let dir = home.join(sub);
        if dir.is_dir() {
            return dir.to_string_lossy().into_owned();
        }
    }
    home.to_string_lossy().into_owned()
}
