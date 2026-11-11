//! Sous-modules : liste et état, ajout, mise à jour (init, récupération, extraction du
//! commit enregistré, récursivement), synchronisation des URL et suppression, avec les
//! mêmes identifiants et la même progression que les autres opérations réseau.

use std::fs;
use std::path::Path;

use git2::{build::CheckoutBuilder, Repository, SubmoduleIgnore, SubmoduleUpdateOptions};

use crate::error::Result;
use crate::remote::{done, fetch_options, CredentialProvider, ProgressFn, Throttle};
use crate::repo::open;
use crate::types::{ProgressPhase, SubmoduleInfo, SubmoduleStatus};

/// État lisible d'après les indicateurs de libgit2.
fn status_of(flags: git2::SubmoduleStatus) -> SubmoduleStatus {
    use git2::SubmoduleStatus as S;
    if flags.contains(S::WD_DELETED) {
        SubmoduleStatus::Missing
    } else if flags.contains(S::WD_UNINITIALIZED) || !flags.contains(S::IN_WD) {
        SubmoduleStatus::Uninitialized
    } else if flags.intersects(S::WD_MODIFIED | S::INDEX_MODIFIED) {
        SubmoduleStatus::Modified
    } else if flags.intersects(S::WD_INDEX_MODIFIED | S::WD_WD_MODIFIED | S::WD_UNTRACKED) {
        SubmoduleStatus::Dirty
    } else {
        SubmoduleStatus::UpToDate
    }
}

fn rel_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// Sous-modules du dépôt, triés par chemin.
pub fn list(path: &str) -> Result<Vec<SubmoduleInfo>> {
    let repo = open(path)?;
    let mut out = Vec::new();
    for sub in repo.submodules()? {
        let name = sub.name().unwrap_or_default().to_string();
        let flags = repo
            .submodule_status(&name, SubmoduleIgnore::None)
            .unwrap_or(git2::SubmoduleStatus::empty());
        // Encore dans HEAD mais retiré de l'index et de la configuration : suppression en
        // attente de commit, plus un sous-module.
        if !flags.intersects(git2::SubmoduleStatus::IN_INDEX | git2::SubmoduleStatus::IN_CONFIG) {
            continue;
        }
        out.push(SubmoduleInfo {
            path: rel_path(sub.path()),
            url: sub.url().ok().flatten().map(str::to_string),
            branch: sub.branch().ok().flatten().map(str::to_string),
            head_id: sub.head_id().map(|o| o.to_string()),
            index_id: sub.index_id().map(|o| o.to_string()),
            workdir_id: sub.workdir_id().map(|o| o.to_string()),
            status: status_of(flags),
            name,
        });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// Options de mise à jour : récupération authentifiée et progression de l'extraction.
fn update_options<'a>(
    creds: &'a dyn CredentialProvider,
    throttle: &'a Throttle<'a>,
) -> SubmoduleUpdateOptions<'a> {
    let mut opts = SubmoduleUpdateOptions::new();
    opts.fetch(fetch_options(creds, throttle, None));
    let mut checkout = CheckoutBuilder::new();
    checkout.progress(|_, current, total| {
        throttle.emit(ProgressPhase::Checkout, current, total, 0);
    });
    opts.checkout(checkout);
    opts
}

/// Met à jour les sous-modules (`names` : nom ou chemin ; tous si `None`) : initialisation
/// si `init`, clonage ou récupération, extraction du commit enregistré ; `recursive` :
/// aussi leurs propres sous-modules.
pub fn update(
    path: &str,
    names: Option<&[String]>,
    init: bool,
    recursive: bool,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    let throttle = Throttle::new(progress);
    update_in(Path::new(path), names, init, recursive, creds, &throttle)?;
    done(progress);
    Ok(())
}

fn update_in<'a>(
    path: &Path,
    names: Option<&[String]>,
    init: bool,
    recursive: bool,
    creds: &'a dyn CredentialProvider,
    throttle: &'a Throttle<'a>,
) -> Result<()> {
    let repo = Repository::open(path)?;
    let Some(workdir) = repo.workdir().map(Path::to_path_buf) else {
        return Ok(());
    };
    for mut sub in repo.submodules()? {
        let name = sub.name().unwrap_or_default().to_string();
        let sub_path = rel_path(sub.path());
        if let Some(names) = names {
            if !names.iter().any(|n| *n == name || *n == sub_path) {
                continue;
            }
        }
        if relink(&repo, &name, &workdir.join(sub.path())) {
            // Dossier vide : l'extraction « sûre » de la mise à jour ne recréerait pas les
            // fichiers absents ; on restaure d'abord le contenu de HEAD du sous-module.
            let sub_repo = Repository::open(workdir.join(sub.path()))?;
            sub_repo.checkout_head(Some(CheckoutBuilder::new().force()))?;
        }
        let mut opts = update_options(creds, throttle);
        sub.update(init, Some(&mut opts))
            .map_err(|e| throttle.error(e))?;
        if recursive {
            update_in(&workdir.join(sub.path()), None, true, true, creds, throttle)?;
        }
    }
    Ok(())
}

/// Chemin relatif de `target` depuis `from` (deux dossiers absolus), avec des `/`.
fn relative(from: &Path, target: &Path) -> String {
    let from: Vec<_> = from.components().collect();
    let target: Vec<_> = target.components().collect();
    let common = from.iter().zip(&target).take_while(|(a, b)| a == b).count();
    let mut parts: Vec<String> = vec!["..".into(); from.len() - common];
    parts.extend(
        target[common..]
            .iter()
            .map(|c| c.as_os_str().to_string_lossy().into_owned()),
    );
    parts.join("/")
}

/// Rattache un sous-module dont le dossier de travail a perdu son fichier `.git` (dossier
/// vidé par un changement de branche, un nettoyage…) alors que son dépôt est toujours dans
/// `.git/modules/<nom>`. libgit2 voudrait alors recloner et refuse (« attempt to
/// reinitialize ») ; comme `git submodule update`, on recrée le lien `gitdir:` et
/// `core.worktree`, puis la mise à jour habituelle (récupération, extraction) reprend.
/// Renvoie `true` si un lien a été recréé.
fn relink(repo: &Repository, name: &str, dir: &Path) -> bool {
    let gitlink = dir.join(".git");
    let module = repo.path().join("modules").join(name);
    if gitlink.exists() || !module.join("HEAD").is_file() {
        return false;
    }
    // Chemins canoniques : `repo.path()` et le dossier de travail peuvent différer par des
    // liens symboliques ou un préfixe `\\?\` sous Windows.
    let module = fs::canonicalize(&module).unwrap_or(module);
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let dir = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    let gitdir = relative(&dir, &module);
    if fs::write(&gitlink, format!("gitdir: {gitdir}\n")).is_err() {
        return false;
    }
    if let Ok(mut config) = git2::Config::open(&module.join("config")) {
        let _ = config.set_str("core.worktree", &relative(&module, &dir));
    }
    true
}

/// Ajoute un sous-module : déclaration dans .gitmodules, clonage dans `sub_path`, branche
/// suivie facultative, puis indexation (prêt à commiter).
pub fn add(
    path: &str,
    url: &str,
    sub_path: &str,
    branch: Option<&str>,
    creds: &dyn CredentialProvider,
    progress: ProgressFn<'_>,
) -> Result<()> {
    let repo = open(path)?;
    let Some(workdir) = repo.workdir().map(Path::to_path_buf) else {
        bail!(BareRepo, path);
    };
    let rel = sub_path
        .trim()
        .replace('\\', "/")
        .trim_matches('/')
        .to_string();
    if rel.is_empty() || url.trim().is_empty() {
        bail!(NameRequired);
    }
    let dest = workdir.join(&rel);
    if dest.exists() && fs::read_dir(&dest)?.next().is_some() {
        bail!(DestinationExists, rel);
    }
    let throttle = Throttle::new(progress);
    let mut sub = repo.submodule(url.trim(), Path::new(&rel), true)?;
    let mut opts = update_options(creds, &throttle);
    let cloned = match sub.clone(Some(&mut opts)) {
        Ok(cloned) => cloned,
        Err(e) => {
            drop(sub);
            cleanup(&repo, &rel);
            return Err(throttle.error(e));
        }
    };
    if let Some(branch) = branch.map(str::trim).filter(|b| !b.is_empty()) {
        if let Err(e) = checkout_branch(&cloned, branch) {
            drop(sub);
            cleanup(&repo, &rel);
            return Err(e);
        }
        // Deuxième accès au dépôt : `sub` emprunte déjà `repo`.
        open(path)?.submodule_set_branch(&rel, branch)?;
    }
    sub.add_finalize()?;
    done(progress);
    Ok(())
}

/// Extrait `branch` (suivie depuis `origin`) dans le dépôt du sous-module.
fn checkout_branch(repo: &Repository, branch: &str) -> Result<()> {
    let remote = format!("refs/remotes/origin/{branch}");
    let commit = repo
        .find_reference(&remote)
        .and_then(|r| r.peel_to_commit())
        .map_err(|_| err!(BranchNotFound, branch))?;
    let mut local = repo.branch(branch, &commit, true)?;
    local.set_upstream(Some(&format!("origin/{branch}")))?;
    repo.set_head(&format!("refs/heads/{branch}"))?;
    repo.checkout_head(Some(CheckoutBuilder::new().force()))?;
    Ok(())
}

/// Retire la section `[submodule "name"]` d'un fichier de configuration (texte).
/// Renvoie `true` s'il ne reste rien d'utile dans le fichier.
fn remove_section(file: &Path, name: &str) -> Result<bool> {
    let Ok(text) = fs::read_to_string(file) else {
        return Ok(false);
    };
    let header = format!("[submodule \"{name}\"]");
    let mut kept = Vec::new();
    let mut skipping = false;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            skipping = trimmed.replace(' ', "") == header.replace(' ', "");
        }
        if !skipping {
            kept.push(line);
        }
    }
    let mut out = kept.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    fs::write(file, &out)?;
    Ok(out.trim().is_empty())
}

/// Nettoyage après un ajout raté (au mieux).
fn cleanup(repo: &Repository, rel: &str) {
    if let Some(workdir) = repo.workdir() {
        let gitmodules = workdir.join(".gitmodules");
        if let Ok(true) = remove_section(&gitmodules, rel) {
            let _ = fs::remove_file(&gitmodules);
        }
        let _ = fs::remove_dir_all(workdir.join(rel));
    }
    let _ = remove_section(&repo.path().join("config"), rel);
    let _ = fs::remove_dir_all(repo.path().join("modules").join(rel));
}

/// Supprime un sous-module (comme `git submodule deinit` + `git rm`) : section de
/// .gitmodules et de la configuration, entrée d'index, dépôt dans .git/modules et dossier.
/// Les changements sont indexés, prêts à commiter.
pub fn remove(path: &str, name: &str) -> Result<()> {
    let repo = open(path)?;
    let Some(workdir) = repo.workdir().map(Path::to_path_buf) else {
        bail!(BareRepo, path);
    };
    let (sub_name, rel) = {
        let sub = repo
            .find_submodule(name)
            .map_err(|_| err!(NotFound, name))?;
        (
            sub.name().unwrap_or(name).to_string(),
            sub.path().to_path_buf(),
        )
    };
    let gitmodules = workdir.join(".gitmodules");
    let empty = remove_section(&gitmodules, &sub_name)?;
    if empty {
        fs::remove_file(&gitmodules)?;
    }
    remove_section(&repo.path().join("config"), &sub_name)?;

    let mut index = repo.index()?;
    let _ = index.remove_path(&rel);
    if gitmodules.exists() {
        index.add_path(Path::new(".gitmodules"))?;
    } else {
        let _ = index.remove_path(Path::new(".gitmodules"));
    }
    index.write()?;

    let modules = repo.path().join("modules").join(&sub_name);
    if modules.exists() {
        fs::remove_dir_all(modules)?;
    }
    let dir = workdir.join(&rel);
    if dir.exists() {
        fs::remove_dir_all(dir)?;
    }
    Ok(())
}

/// Recopie l'URL de chaque sous-module de .gitmodules vers la configuration locale.
pub fn sync(path: &str) -> Result<()> {
    let repo = open(path)?;
    for mut sub in repo.submodules()? {
        sub.sync()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::{self, NoCredentials, Progress};
    use crate::types::CloneOptions;
    use std::path::PathBuf;

    fn signature() -> git2::Signature<'static> {
        git2::Signature::now("Testeur", "testeur@exemple.fr").unwrap()
    }

    /// Dépôt avec un commit d'un fichier ; renvoie son chemin.
    fn repo_with_file(dir: &Path, name: &str, file: &str, content: &str) -> PathBuf {
        let path = dir.join(name);
        let repo = Repository::init(&path).unwrap();
        let mut config = repo.config().unwrap();
        config.set_str("user.name", "Testeur").unwrap();
        config.set_str("user.email", "testeur@exemple.fr").unwrap();
        fs::write(path.join(file), content).unwrap();
        commit_all(&repo, "initial");
        path
    }

    /// Commit de tout ce qui est indexé (après avoir indexé les fichiers de travail).
    fn commit_all(repo: &Repository, message: &str) {
        let mut index = repo.index().unwrap();
        index
            .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
            .unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let parent = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
        let parents: Vec<&git2::Commit> = parent.iter().collect();
        repo.commit(
            Some("HEAD"),
            &signature(),
            &signature(),
            message,
            &tree,
            &parents,
        )
        .unwrap();
    }

    fn no_progress() -> impl Fn(Progress) + Sync {
        |_| {}
    }

    #[test]
    fn ajout_etats_clonage_mise_a_jour_et_suppression() {
        let dir = tempfile::tempdir().unwrap();
        let lib = repo_with_file(dir.path(), "lib", "lib.txt", "lib\n");
        let main = repo_with_file(dir.path(), "main", "a.txt", "a\n");
        let main_s = main.to_string_lossy().into_owned();
        let progress = no_progress();

        // Ajout : déclaré, cloné, indexé.
        add(
            &main_s,
            &lib.to_string_lossy(),
            "vendor/lib",
            None,
            &NoCredentials,
            &progress,
        )
        .unwrap();
        assert!(main.join("vendor/lib/lib.txt").is_file());
        assert!(fs::read_to_string(main.join(".gitmodules"))
            .unwrap()
            .contains("vendor/lib"));
        let subs = list(&main_s).unwrap();
        assert_eq!(subs.len(), 1);
        assert_eq!(subs[0].path, "vendor/lib");
        assert_eq!(subs[0].status, SubmoduleStatus::UpToDate);
        commit_all(&Repository::open(&main).unwrap(), "ajout du sous-module");

        // Modification dans le sous-module : « dirty ».
        fs::write(main.join("vendor/lib/lib.txt"), "modifié\n").unwrap();
        assert_eq!(list(&main_s).unwrap()[0].status, SubmoduleStatus::Dirty);
        fs::write(main.join("vendor/lib/lib.txt"), "lib\n").unwrap();

        // Clone sans sous-modules : non initialisé, puis mise à jour.
        let parent = tempfile::tempdir().unwrap();
        let options = |name: &str, submodules: bool| CloneOptions {
            url: main_s.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some(name.into()),
            account_id: None,
            submodules,
            branch: None,
            engine: Default::default(),
        };
        let bare = remote::clone(&options("sans", false), &NoCredentials, &progress).unwrap();
        assert_eq!(
            list(&bare).unwrap()[0].status,
            SubmoduleStatus::Uninitialized
        );
        update(&bare, None, true, true, &NoCredentials, &progress).unwrap();
        assert!(Path::new(&bare).join("vendor/lib/lib.txt").is_file());
        assert_eq!(list(&bare).unwrap()[0].status, SubmoduleStatus::UpToDate);

        // Clone récursif : sous-module récupéré d'emblée.
        let full = remote::clone(&options("avec", true), &NoCredentials, &progress).unwrap();
        assert!(Path::new(&full).join("vendor/lib/lib.txt").is_file());
        sync(&full).unwrap();

        // Suppression : plus de déclaration, de dossier ni de dépôt dans .git/modules.
        remove(&main_s, "vendor/lib").unwrap();
        assert!(list(&main_s).unwrap().is_empty());
        assert!(!main.join("vendor/lib").exists());
        assert!(!main.join(".gitmodules").exists());
        assert!(!main.join(".git/modules/vendor/lib").exists());
    }

    /// Dossier du sous-module vidé (plus de fichier `.git`) mais dépôt encore dans
    /// `.git/modules` : la mise à jour le rattache au lieu d'échouer sur « attempt to
    /// reinitialize ».
    #[test]
    fn mise_a_jour_rattache_un_dossier_vide_au_depot_conserve() {
        let dir = tempfile::tempdir().unwrap();
        let lib = repo_with_file(dir.path(), "lib", "lib.txt", "lib\n");
        let main = repo_with_file(dir.path(), "main", "a.txt", "a\n");
        let main_s = main.to_string_lossy().into_owned();
        let progress = no_progress();
        add(
            &main_s,
            &lib.to_string_lossy(),
            "vendor/lib",
            None,
            &NoCredentials,
            &progress,
        )
        .unwrap();
        commit_all(&Repository::open(&main).unwrap(), "ajout du sous-module");

        let parent = tempfile::tempdir().unwrap();
        let options = CloneOptions {
            url: main_s.clone(),
            parent: parent.path().to_string_lossy().into_owned(),
            name: Some("clone".into()),
            account_id: None,
            submodules: false,
            branch: None,
            engine: Default::default(),
        };
        let clone = remote::clone(&options, &NoCredentials, &progress).unwrap();
        update(&clone, None, true, true, &NoCredentials, &progress).unwrap();
        let sub_dir = Path::new(&clone).join("vendor/lib");
        assert!(sub_dir.join(".git").is_file());

        // Dossier vidé puis recréé vide (comme après un changement de branche), dépôt
        // interne conservé.
        fs::remove_dir_all(&sub_dir).unwrap();
        fs::create_dir_all(&sub_dir).unwrap();
        assert!(Path::new(&clone)
            .join(".git/modules/vendor/lib/HEAD")
            .is_file());
        assert_eq!(
            list(&clone).unwrap()[0].status,
            SubmoduleStatus::Uninitialized
        );

        update(&clone, None, true, true, &NoCredentials, &progress).unwrap();
        assert!(sub_dir.join("lib.txt").is_file());
        assert!(fs::read_to_string(sub_dir.join(".git"))
            .unwrap()
            .starts_with("gitdir: "));
        assert_eq!(list(&clone).unwrap()[0].status, SubmoduleStatus::UpToDate);
        // Une seconde mise à jour, dossier déjà rattaché, passe aussi.
        update(&clone, None, true, true, &NoCredentials, &progress).unwrap();

        // Dossier carrément supprimé : même rattachement.
        fs::remove_dir_all(&sub_dir).unwrap();
        update(&clone, None, true, true, &NoCredentials, &progress).unwrap();
        assert!(sub_dir.join("lib.txt").is_file());
    }

    #[test]
    fn ajout_refuse_sans_chemin_ou_dans_un_dossier_occupe() {
        let dir = tempfile::tempdir().unwrap();
        let lib = repo_with_file(dir.path(), "lib", "lib.txt", "lib\n");
        let main = repo_with_file(dir.path(), "main", "a.txt", "a\n");
        let main_s = main.to_string_lossy().into_owned();
        let progress = no_progress();
        let url = lib.to_string_lossy();
        assert!(add(&main_s, &url, "  ", None, &NoCredentials, &progress).is_err());
        fs::create_dir_all(main.join("occupe")).unwrap();
        fs::write(main.join("occupe/x"), "x").unwrap();
        let err = add(&main_s, &url, "occupe", None, &NoCredentials, &progress).unwrap_err();
        assert_eq!(err.code, crate::ErrorCode::DestinationExists);
        // Branche inconnue : erreur et rien ne reste.
        assert!(add(&main_s, &url, "x", Some("nope"), &NoCredentials, &progress).is_err());
        assert!(!main.join("x").exists());
        assert!(list(&main_s).unwrap().is_empty());
    }
}
