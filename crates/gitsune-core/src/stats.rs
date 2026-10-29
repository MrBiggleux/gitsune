//! Accueil : résumé des dépôts récents et activité (commits par jour).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration as StdDuration, Instant, SystemTime};

use chrono::{Duration, Local, NaiveDate, TimeZone};
use git2::Repository;

use crate::repo::{self, dir_name};
use crate::types::{ActivityStats, DayCount, LastCommit, RepoActivity, RepoProblem, RepoSummary};

fn summary(path: &str) -> RepoSummary {
    let mut out = RepoSummary {
        path: path.to_string(),
        name: dir_name(Path::new(path)),
        exists: false,
        problem: None,
        branch: None,
        changes: 0,
        ahead: 0,
        behind: 0,
        last_commit: None,
        hosted: None,
    };
    let opened = match Repository::open(path) {
        // Refusé pour son propriétaire alors que Git lui fait confiance : nouvel essai.
        Err(e)
            if e.code() == git2::ErrorCode::Owner
                && crate::ownership::repair_trust(Path::new(path)) =>
        {
            Repository::open(path)
        }
        other => other,
    };
    let repo = match opened {
        Ok(repo) => repo,
        Err(error) => {
            out.problem = Some(problem(Path::new(path), &error));
            return out;
        }
    };
    out.exists = true;
    if let Ok(head) = repo::head_info(&repo) {
        out.branch = head.branch;
        out.ahead = head.ahead;
        out.behind = head.behind;
    }
    out.changes = cached_changes(path, &repo);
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

/// Nombre de modifications par dépôt : (index, HEAD) au moment du calcul, moment, nombre.
type ChangesEntry = (
    (Option<(SystemTime, u64)>, Option<git2::Oid>),
    Instant,
    usize,
);
static CHANGES: Mutex<Option<HashMap<String, ChangesEntry>>> = Mutex::new(None);
/// Une modification faite dans un éditeur (sans toucher l'index) apparaît au plus tard après
/// ce délai ; un `git add`, un commit ou un changement de branche, aussitôt.
const CHANGES_TTL: StdDuration = StdDuration::from_secs(180);

/// Nombre de fichiers modifiés (un statut complet, le plus long du résumé), gardé tant que
/// l'index et HEAD n'ont pas bougé : l'accueil rafraîchi chaque minute ne refait pas le
/// statut de tous ses dépôts.
fn cached_changes(path: &str, repo: &Repository) -> usize {
    let index = std::fs::metadata(repo.path().join("index"))
        .ok()
        .and_then(|m| Some((m.modified().ok()?, m.len())));
    let head = repo.head().ok().and_then(|h| h.target());
    let key = (index, head);
    if let Some(count) = CHANGES.lock().ok().and_then(|cache| {
        let (seen, at, count) = cache.as_ref()?.get(path)?;
        (*seen == key && at.elapsed() < CHANGES_TTL).then_some(*count)
    }) {
        return count;
    }
    let count = repo::change_counts(repo).map(|(c, _)| c).unwrap_or(0);
    if let Ok(mut cache) = CHANGES.lock() {
        cache
            .get_or_insert_with(HashMap::new)
            .insert(path.to_string(), (key, Instant::now(), count));
    }
    count
}

/// Cause d'un échec d'ouverture : propriétaire refusé par Git, droits du système (dossier
/// ou `.git` illisible), sinon dossier introuvable (disparu, ou plus un dépôt).
fn problem(path: &Path, error: &git2::Error) -> RepoProblem {
    use std::io::ErrorKind::PermissionDenied;
    if error.code() == git2::ErrorCode::Owner {
        return RepoProblem::NotOwner;
    }
    let denied = match std::fs::metadata(path) {
        Err(e) => e.kind() == PermissionDenied,
        Ok(_) => {
            std::fs::read_dir(path).is_err_and(|e| e.kind() == PermissionDenied)
                || std::fs::read_dir(path.join(".git")).is_err_and(|e| e.kind() == PermissionDenied)
                || (error.class() == git2::ErrorClass::Os
                    && error.message().to_lowercase().contains("permission denied"))
        }
    };
    if denied {
        RepoProblem::Denied
    } else {
        RepoProblem::Missing
    }
}

/// Résumé de chaque dépôt (`exists` faux s'il a disparu) ; jamais d'erreur globale.
pub fn summaries(paths: &[String]) -> Vec<RepoSummary> {
    // Un statut complet par dépôt (le plus long) : plusieurs dépôts à la fois, dans l'ordre.
    in_parallel(paths, summary)
}

/// `work` appliqué à chaque dépôt, sur plusieurs fils (6 au plus), résultats dans l'ordre.
pub(crate) fn in_parallel<T: Send>(paths: &[String], work: impl Fn(&str) -> T + Sync) -> Vec<T> {
    let workers = std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .clamp(1, 6);
    let chunk = paths.len().div_ceil(workers).max(1);
    let work = &work;
    std::thread::scope(|scope| {
        let handles: Vec<_> = paths
            .chunks(chunk)
            .map(|part| scope.spawn(move || part.iter().map(|p| work(p)).collect::<Vec<_>>()))
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    })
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
        // Branches locales et HEAD ; parcours borné à la période (et 30 jours de marge pour
        // les dates d'auteur antérieures à celles de commit) : jamais tout l'historique.
        let mut tips: Vec<git2::Oid> = repo
            .references_glob("refs/heads/*")
            .map(|refs| refs.flatten().filter_map(|r| r.target()).collect())
            .unwrap_or_default();
        tips.extend(repo.head().ok().and_then(|h| h.target()));
        let since = Local
            .from_local_datetime(
                &(first - Duration::days(30))
                    .and_hms_opt(0, 0, 0)
                    .unwrap_or_default(),
            )
            .earliest()
            .map(|d| d.timestamp());
        let mut count = 0;
        for commit in crate::history::recent_commits(&repo, tips, since, usize::MAX) {
            let Some(date) = local_date(commit.author().when().seconds()) else {
                continue;
            };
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

#[cfg(test)]
mod tests {
    use super::*;

    fn init(dir: &Path) {
        crate::isolate_test_config();
        Repository::init(dir).unwrap();
    }

    #[test]
    fn dossier_disparu() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("parti");
        let s = summary(gone.to_str().unwrap());
        assert!(!s.exists);
        assert_eq!(s.problem, Some(RepoProblem::Missing));
    }

    #[test]
    fn depot_lisible() {
        let dir = tempfile::tempdir().unwrap();
        init(dir.path());
        let s = summary(dir.path().to_str().unwrap());
        assert!(s.exists);
        assert_eq!(s.problem, None);
    }

    /// Répertoire d'un autre utilisateur sans droit de lecture (serveur partagé). Sans effet
    /// pour root, qui lit tout : le test se contente alors de ne pas échouer.
    #[cfg(unix)]
    #[test]
    fn acces_refuse() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().join("autre");
        std::fs::create_dir(&repo).unwrap();
        init(&repo);
        std::fs::set_permissions(&repo, std::fs::Permissions::from_mode(0o000)).unwrap();
        let readable = std::fs::read_dir(&repo).is_ok();
        let s = summary(repo.to_str().unwrap());
        std::fs::set_permissions(&repo, std::fs::Permissions::from_mode(0o755)).unwrap();
        if !readable {
            assert!(!s.exists);
            assert_eq!(s.problem, Some(RepoProblem::Denied));
        }
    }

    /// Dépôt d'un autre propriétaire : Git le refuse (`safe.directory`). Il faut être root
    /// pour changer le propriétaire : sinon, test sans effet.
    #[cfg(unix)]
    #[test]
    fn autre_proprietaire() {
        let dir = tempfile::tempdir().unwrap();
        init(dir.path());
        if std::os::unix::fs::chown(dir.path(), Some(54321), None).is_err() {
            return;
        }
        let s = summary(dir.path().to_str().unwrap());
        assert!(!s.exists);
        assert_eq!(s.problem, Some(RepoProblem::NotOwner));
    }
}
