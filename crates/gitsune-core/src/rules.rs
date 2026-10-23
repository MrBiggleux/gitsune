//! Hiérarchie des règles : certains paramètres (`gitsune.*`) se définissent à trois niveaux,
//! tous en configuration Git (lisibles par `git config`) :
//!
//! 1. **Commun** : la configuration globale de l'utilisateur (`~/.gitconfig`).
//! 2. **Espace de travail** : un fichier par espace dans le dossier de configuration de
//!    l'application (`<config>/workspaces/<nom>-<empreinte>.gitconfig`), inclus par Git pour
//!    les dépôts du dossier grâce à une entrée de la configuration globale :
//!    `[includeIf "gitdir:/chemin/de/l/espace/"] path = …` (`gitdir/i:` sous Windows, où
//!    les chemins ne tiennent pas compte de la casse).
//! 3. **Dépôt** : son `.git/config`.
//!
//! Résolution (`effective`) : les listes (branches protégées, masquées) s'additionnent ; les
//! valeurs simples (branche principale, portée du graphe, récupération automatique, langues
//! du correcteur, longueur du résumé) et le groupe « convention » (convention, types,
//! portées, blocage) viennent du niveau le plus proche qui les définit. `gitsune.inherit =
//! false` dans un dépôt : seules ses propres règles s'appliquent.
//!
//! Gitsune calcule lui-même la valeur effective (un seul espace : le plus précis) plutôt que
//! de se fier à la configuration fusionnée de libgit2 : il lui faut aussi chaque niveau pour
//! l'affichage, et le retrait (`inherit`) doit être respecté.

use std::path::{Path, PathBuf};

use git2::Config;

use crate::error::Result;
use crate::repo_settings::{read, regex_escape, write_rules};
use crate::types::{CommitConvention, RepoSettings, WorkspaceLevel};

/// Fichiers des niveaux supérieurs, fournis par l'application (le moteur ne connaît pas ses
/// dossiers ; les tests passent des fichiers temporaires).
#[derive(Debug, Clone)]
pub struct RuleFiles {
    /// Configuration globale de Git (règles communes et entrées `includeIf`) ; `None` :
    /// introuvable (ni `HOME` ni `USERPROFILE`).
    pub global: Option<PathBuf>,
    /// Dossier des fichiers des espaces de travail.
    pub workspaces_dir: PathBuf,
}

/* ── Résolution ─────────────────────────────────────────────────────────── */

/// Seulement les clés hiérarchiques d'un niveau (les autres reprennent leur défaut).
pub fn rules_only(settings: &RepoSettings) -> RepoSettings {
    RepoSettings {
        main_branch: settings.main_branch.clone(),
        protected_branches: settings.protected_branches.clone(),
        auto_fetch: settings.auto_fetch,
        spell_languages: settings.spell_languages.clone(),
        convention: settings.convention,
        convention_types: settings.convention_types.clone(),
        convention_scopes: settings.convention_scopes.clone(),
        block_non_conforming: settings.block_non_conforming,
        max_summary: settings.max_summary,
        hidden_branches: settings.hidden_branches.clone(),
        default_scope: settings.default_scope,
        ..Default::default()
    }
}

/// Aucune règle à ce niveau ?
pub fn is_empty(settings: &RepoSettings) -> bool {
    rules_only(settings) == RepoSettings::default()
}

/// Le niveau définit-il la convention des messages (groupe indissociable) ?
fn defines_convention(level: &RepoSettings) -> bool {
    level.convention.is_some()
        || !level.convention_types.is_empty()
        || !level.convention_scopes.is_empty()
        || level.block_non_conforming
}

/// Ajoute à `out` les valeurs absentes (ordre conservé, sans doublon ni vide).
fn union(out: &mut Vec<String>, values: &[String]) {
    for value in values.iter().map(|v| v.trim()).filter(|v| !v.is_empty()) {
        if !out.iter().any(|o| o == value) {
            out.push(value.to_string());
        }
    }
}

/// Ce qui s'applique au dépôt : ses paramètres, complétés (si `inherit`) par ceux de son
/// espace de travail puis par les règles communes. Les clés de Git (pull, signature,
/// élagage, modèle) restent celles du dépôt : elles ont leur propre héritage (Git).
pub fn effective(
    repo: &RepoSettings,
    inherit: bool,
    workspace: Option<&RepoSettings>,
    common: &RepoSettings,
) -> RepoSettings {
    let mut levels: Vec<&RepoSettings> = vec![repo];
    if inherit {
        levels.extend(workspace);
        levels.push(common);
    }
    let mut out = repo.clone();
    // Valeur la plus proche (le dépôt d'abord).
    out.main_branch = levels.iter().find_map(|l| l.main_branch.clone());
    out.auto_fetch = levels.iter().find_map(|l| l.auto_fetch);
    out.max_summary = levels.iter().find_map(|l| l.max_summary);
    out.default_scope = levels.iter().find_map(|l| l.default_scope);
    out.spell_languages = levels
        .iter()
        .find(|l| !l.spell_languages.is_empty())
        .map(|l| l.spell_languages.clone())
        .unwrap_or_default();
    match levels.iter().find(|l| defines_convention(l)) {
        Some(l) => {
            out.convention = Some(l.convention.unwrap_or(CommitConvention::None));
            out.convention_types = l.convention_types.clone();
            out.convention_scopes = l.convention_scopes.clone();
            out.block_non_conforming = l.block_non_conforming;
        }
        None => {
            out.convention = None;
            out.convention_types = Vec::new();
            out.convention_scopes = Vec::new();
            out.block_non_conforming = false;
        }
    }
    // Listes : réunies, du plus général au plus précis.
    out.protected_branches = Vec::new();
    out.hidden_branches = Vec::new();
    for level in levels.iter().rev() {
        union(&mut out.protected_branches, &level.protected_branches);
        union(&mut out.hidden_branches, &level.hidden_branches);
    }
    out
}

/* ── Chemins ────────────────────────────────────────────────────────────── */

/// Chemin comparable : `/` partout, sans `/` final, sans casse sous Windows.
fn normalized(path: &str, case_insensitive: bool) -> String {
    let mut out = path.replace('\\', "/");
    while out.len() > 1 && out.ends_with('/') {
        out.pop();
    }
    if case_insensitive {
        out.to_lowercase()
    } else {
        out
    }
}

/// `path` est-il `root` ou un de ses sous-dossiers ?
fn contains(root: &str, path: &str, case_insensitive: bool) -> bool {
    let (root, path) = (
        normalized(root, case_insensitive),
        normalized(path, case_insensitive),
    );
    path == root || path.starts_with(&format!("{}/", root.trim_end_matches('/')))
}

/// Dernier élément d'un chemin (nom affiché de l'espace).
fn base_name(root: &str) -> String {
    let clean = normalized(root, false);
    clean
        .rsplit('/')
        .find(|s| !s.is_empty())
        .unwrap_or(&clean)
        .to_string()
}

/// Fichier des règles d'un espace : `<nom>-<empreinte>.gitconfig` (le nom pour s'y
/// retrouver, l'empreinte du chemin pour que deux espaces de même nom ne se mélangent pas).
pub fn workspace_file(files: &RuleFiles, root: &str) -> PathBuf {
    let slug: String = base_name(root)
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .take(40)
        .collect();
    let hash = crate::repo_sources::hash_bytes(normalized(root, cfg!(windows)).as_bytes());
    files.workspaces_dir.join(format!(
        "{}-{}.gitconfig",
        slug.trim_matches('-'),
        &hash[..8]
    ))
}

/// Condition `includeIf` qui vise tous les dépôts sous `root` : `gitdir:/racine/` (le `/`
/// final vaut `**`). Sous Windows, `gitdir/i:` (sans casse) et `/` comme séparateur.
fn include_condition(root: &str, windows: bool) -> String {
    let mut dir = normalized(root, false);
    if !windows {
        // Caractères spéciaux des motifs de Git (`*`, `?`, `[`) : pris tels quels.
        let mut escaped = String::with_capacity(dir.len());
        for c in dir.chars() {
            if matches!(c, '*' | '?' | '[' | '\\') {
                escaped.push('\\');
            }
            escaped.push(c);
        }
        dir = escaped;
    }
    if !dir.ends_with('/') {
        dir.push('/');
    }
    format!("{}:{dir}", if windows { "gitdir/i" } else { "gitdir" })
}

/// Clé de l'entrée `includeIf` d'un espace dans la configuration globale.
fn include_key(root: &str, windows: bool) -> String {
    format!("includeIf.{}.path", include_condition(root, windows))
}

/// Chemin écrit dans `path = …` (avec `/`, que Git accepte partout).
fn include_value(file: &Path) -> String {
    file.to_string_lossy().replace('\\', "/")
}

/* ── Lecture et écriture des niveaux ─────────────────────────────────────── */

/// Règles d'un fichier de configuration (vide s'il n'existe pas). Les `includeIf` d'un
/// fichier ouvert seul ne sont pas suivis (libgit2 n'a pas de dépôt pour les évaluer) : les
/// règles communes ne contiennent donc jamais celles d'un espace.
fn rules_at(path: &Path) -> Result<RepoSettings> {
    if !path.is_file() {
        return Ok(RepoSettings::default());
    }
    let config = Config::open(path)?;
    Ok(rules_only(&read(&config)))
}

/// Ouvre (en le créant au besoin) un fichier de configuration à modifier.
fn open_for_write(path: &Path) -> Result<Config> {
    if !path.exists() {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(path, "")?;
    }
    Ok(Config::open(path)?)
}

/// Règles communes (`~/.gitconfig`).
pub fn common_rules(files: &RuleFiles) -> Result<RepoSettings> {
    match &files.global {
        Some(global) => rules_at(global),
        None => Ok(RepoSettings::default()),
    }
}

/// Écrit les règles communes dans la configuration globale (seulement les clés
/// hiérarchiques : identité, alias et autres réglages de l'utilisateur ne sont pas touchés).
pub fn set_common_rules(files: &RuleFiles, settings: &RepoSettings) -> Result<RepoSettings> {
    let Some(global) = &files.global else {
        bail!(PathNotFound, "~/.gitconfig");
    };
    let mut config = open_for_write(global)?;
    write_rules(&mut config, settings)?;
    common_rules(files)
}

/// Règles d'un espace de travail.
pub fn workspace_rules(files: &RuleFiles, root: &str) -> Result<RepoSettings> {
    rules_at(&workspace_file(files, root))
}

/// Espace de travail (le plus précis parmi `roots`) qui contient `location`, avec ses
/// règles. Une simple comparaison de chemins, puis la lecture d'un seul fichier.
pub fn workspace_level(
    files: &RuleFiles,
    roots: &[String],
    location: &Path,
) -> Result<Option<WorkspaceLevel>> {
    let location = location.to_string_lossy();
    let Some(root) = roots
        .iter()
        .filter(|r| !r.trim().is_empty() && contains(r, &location, cfg!(windows)))
        .max_by_key(|r| normalized(r, false).len())
    else {
        return Ok(None);
    };
    Ok(Some(WorkspaceLevel {
        root: root.clone(),
        name: base_name(root),
        settings: workspace_rules(files, root)?,
    }))
}

/// Ajoute (`Some`) ou retire (`None`) l'entrée `includeIf` d'un espace dans la
/// configuration globale. Les autres chemins inclus sous la même condition (écrits par
/// l'utilisateur) sont conservés : seule la valeur qui vise ce fichier est concernée.
fn set_include(files: &RuleFiles, root: &str, file: Option<&Path>) -> Result<()> {
    let Some(global) = &files.global else {
        bail!(PathNotFound, "~/.gitconfig");
    };
    let windows = cfg!(windows);
    let key = include_key(root, windows);
    let value = include_value(&workspace_file(files, root));
    let only_ours = format!("^{}$", regex_escape(&value));
    match file {
        Some(_) => {
            let mut config = open_for_write(global)?;
            config.set_multivar(&key, &only_ours, &value)?;
        }
        None if global.exists() => {
            let mut config = Config::open(global)?;
            match config.remove_multivar(&key, &only_ours) {
                Err(e) if e.code() != git2::ErrorCode::NotFound => return Err(e.into()),
                _ => {}
            }
        }
        None => {}
    }
    Ok(())
}

/// Écrit les règles d'un espace : son fichier, et l'entrée `includeIf` de la configuration
/// globale à la première règle. Plus aucune règle : fichier et entrée sont retirés.
pub fn set_workspace_rules(
    files: &RuleFiles,
    root: &str,
    settings: &RepoSettings,
) -> Result<RepoSettings> {
    let file = workspace_file(files, root);
    if is_empty(settings) {
        remove_workspace_rules(files, root)?;
        return Ok(RepoSettings::default());
    }
    let mut config = open_for_write(&file)?;
    write_rules(&mut config, settings)?;
    set_include(files, root, Some(&file))?;
    workspace_rules(files, root)
}

/// Retire les règles d'un espace (espace supprimé, ou plus aucune règle).
pub fn remove_workspace_rules(files: &RuleFiles, root: &str) -> Result<()> {
    set_include(files, root, None)?;
    let file = workspace_file(files, root);
    match std::fs::remove_file(&file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::DefaultGraphScope;

    fn s(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| v.to_string()).collect()
    }

    #[test]
    fn resolution_des_niveaux() {
        let common = RepoSettings {
            main_branch: Some("main".into()),
            protected_branches: s(&["main", "release/*"]),
            hidden_branches: s(&["dependabot/*"]),
            convention: Some(CommitConvention::Conventional),
            convention_types: s(&["feat", "fix"]),
            block_non_conforming: true,
            auto_fetch: Some(30),
            spell_languages: s(&["fr"]),
            ..Default::default()
        };
        let workspace = RepoSettings {
            hidden_branches: s(&["renovate/*", "dependabot/*"]),
            default_scope: Some(DefaultGraphScope::Current),
            auto_fetch: Some(10),
            ..Default::default()
        };
        let repo = RepoSettings {
            main_branch: Some("develop".into()),
            protected_branches: s(&["develop", "main"]),
            max_summary: Some(50),
            pull: Some(crate::types::PullStrategy::Rebase),
            ..Default::default()
        };
        let e = effective(&repo, true, Some(&workspace), &common);
        assert_eq!(e.main_branch.as_deref(), Some("develop"));
        // Listes : réunies sans doublon, du commun au dépôt.
        assert_eq!(e.protected_branches, s(&["main", "release/*", "develop"]));
        assert_eq!(e.hidden_branches, s(&["dependabot/*", "renovate/*"]));
        // Valeurs simples : la plus proche.
        assert_eq!(e.auto_fetch, Some(10));
        assert_eq!(e.default_scope, Some(DefaultGraphScope::Current));
        assert_eq!(e.max_summary, Some(50));
        assert_eq!(e.spell_languages, s(&["fr"]));
        // Groupe « convention » : celui du commun, entier.
        assert_eq!(e.convention, Some(CommitConvention::Conventional));
        assert_eq!(e.convention_types, s(&["feat", "fix"]));
        assert!(e.block_non_conforming);
        // Clés de Git : celles du dépôt.
        assert_eq!(e.pull, Some(crate::types::PullStrategy::Rebase));

        // Le dépôt choisit « aucune convention » : tout le groupe est remplacé.
        let own = RepoSettings {
            convention: Some(CommitConvention::None),
            ..repo.clone()
        };
        let e = effective(&own, true, Some(&workspace), &common);
        assert_eq!(e.convention, Some(CommitConvention::None));
        assert!(e.convention_types.is_empty() && !e.block_non_conforming);

        // Sans espace de travail.
        let e = effective(&repo, true, None, &common);
        assert_eq!(e.auto_fetch, Some(30));
        assert_eq!(e.hidden_branches, s(&["dependabot/*"]));
        assert_eq!(e.default_scope, None);
    }

    #[test]
    fn un_depot_peut_se_passer_des_regles_heritees() {
        let common = RepoSettings {
            protected_branches: s(&["main"]),
            hidden_branches: s(&["dependabot/*"]),
            convention: Some(CommitConvention::Conventional),
            ..Default::default()
        };
        let repo = RepoSettings {
            protected_branches: s(&["trunk"]),
            ..Default::default()
        };
        let e = effective(&repo, false, Some(&common), &common);
        assert_eq!(e.protected_branches, s(&["trunk"]));
        assert!(e.hidden_branches.is_empty());
        assert_eq!(e.convention, None);
    }

    #[test]
    fn conditions_include_if() {
        assert_eq!(
            include_condition("/home/moi/projets", false),
            "gitdir:/home/moi/projets/"
        );
        assert_eq!(
            include_condition("/home/moi/projets/", false),
            "gitdir:/home/moi/projets/"
        );
        assert_eq!(
            include_condition("/home/moi/[a]*", false),
            "gitdir:/home/moi/\\[a]\\*/"
        );
        assert_eq!(
            include_condition("C:\\Users\\Moi\\Projets", true),
            "gitdir/i:C:/Users/Moi/Projets/"
        );
        assert_eq!(
            include_key("/p", false),
            "includeIf.gitdir:/p/.path".to_string()
        );
        assert!(contains(
            "/home/moi/projets",
            "/home/moi/projets/a/b",
            false
        ));
        assert!(contains("/home/moi/projets/", "/home/moi/projets", false));
        assert!(!contains(
            "/home/moi/projets",
            "/home/moi/projets-2/a",
            false
        ));
        assert!(contains("C:\\Users\\Moi", "c:/users/moi/x", true));
        assert!(!contains("C:\\Users\\Moi", "c:/users/moi/x", false));
        assert!(contains("/", "/x", false));
    }

    fn files(dir: &Path) -> RuleFiles {
        RuleFiles {
            global: Some(dir.join("home").join(".gitconfig")),
            workspaces_dir: dir.join("config").join("workspaces"),
        }
    }

    #[test]
    fn regles_communes_dans_la_configuration_globale() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = files.global.clone().unwrap();
        std::fs::create_dir_all(global.parent().unwrap()).unwrap();
        std::fs::write(
            &global,
            "[user]\n\tname = Moi\n[pull]\n\trebase = true\n[gitsune]\n\tmaxSummary = 60\n",
        )
        .unwrap();
        assert_eq!(common_rules(&files).unwrap().max_summary, Some(60));
        let rules = RepoSettings {
            protected_branches: s(&["main", "release/*"]),
            // Ignoré : seules les clés hiérarchiques sont écrites au niveau commun.
            pull: Some(crate::types::PullStrategy::Merge),
            ..Default::default()
        };
        let back = set_common_rules(&files, &rules).unwrap();
        assert_eq!(back.protected_branches, s(&["main", "release/*"]));
        assert_eq!(back.max_summary, None);
        let text = std::fs::read_to_string(&global).unwrap();
        assert!(text.contains("name = Moi"), "{text}");
        assert!(text.contains("rebase = true"), "{text}");
        assert!(text.contains("protected = release/*"), "{text}");
        assert!(!text.contains("maxSummary"), "{text}");

        // Configuration globale absente : créée à la première règle.
        let other = tempfile::tempdir().unwrap();
        let files = self::files(other.path());
        assert!(common_rules(&files).unwrap() == RepoSettings::default());
        set_common_rules(
            &files,
            &RepoSettings {
                hidden_branches: s(&["wip/*"]),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(files.global.as_ref().unwrap().is_file());
    }

    #[test]
    fn regles_d_un_espace_et_include_if() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = files.global.clone().unwrap();
        std::fs::create_dir_all(global.parent().unwrap()).unwrap();
        let root = dir.path().join("projets").to_string_lossy().into_owned();
        // Un include de l'utilisateur sous la même condition : jamais touché.
        let key = include_key(&root, cfg!(windows));
        let condition = include_condition(&root, cfg!(windows));
        std::fs::write(
            &global,
            format!("[includeIf \"{condition}\"]\n\tpath = ~/.gitconfig-travail\n"),
        )
        .unwrap();

        let rules = RepoSettings {
            hidden_branches: s(&["dependabot/*"]),
            ..Default::default()
        };
        let back = set_workspace_rules(&files, &root, &rules).unwrap();
        assert_eq!(back.hidden_branches, s(&["dependabot/*"]));
        let file = workspace_file(&files, &root);
        assert!(file.is_file());
        assert!(file
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("projets-"));
        let paths = |global: &Path| {
            let config = Config::open(global).unwrap();
            let mut out = Vec::new();
            let mut entries = config.multivar(&key, None).unwrap();
            while let Some(Ok(e)) = entries.next() {
                out.push(e.value().unwrap().to_string());
            }
            out
        };
        assert_eq!(
            paths(&global),
            vec!["~/.gitconfig-travail".to_string(), include_value(&file)]
        );
        // Les règles communes ne voient pas celles de l'espace (include non suivi).
        assert!(common_rules(&files).unwrap().hidden_branches.is_empty());
        // Écrire deux fois ne duplique pas l'entrée.
        set_workspace_rules(
            &files,
            &root,
            &RepoSettings {
                hidden_branches: s(&["dependabot/*", "renovate/*"]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(paths(&global).len(), 2);

        // Un dépôt du dossier trouve l'espace (le plus précis) ; un autre non.
        let roots = vec![
            dir.path().to_string_lossy().into_owned(),
            root.clone(),
            "/ailleurs".to_string(),
        ];
        let inside = Path::new(&root).join("app");
        let level = workspace_level(&files, &roots, &inside).unwrap().unwrap();
        assert_eq!(level.root, root);
        assert_eq!(level.name, "projets");
        assert_eq!(level.settings.hidden_branches.len(), 2);
        assert!(workspace_level(&files, &roots[2..], &inside)
            .unwrap()
            .is_none());

        // Plus aucune règle : fichier et entrée retirés, l'include de l'utilisateur reste.
        set_workspace_rules(&files, &root, &RepoSettings::default()).unwrap();
        assert!(!file.exists());
        assert_eq!(paths(&global), vec!["~/.gitconfig-travail".to_string()]);
        // Retrait d'un espace sans règles : rien à faire, pas d'erreur.
        remove_workspace_rules(&files, &root).unwrap();
    }

    /// Git lui-même suit l'`includeIf` : `git config --get-all` dans un dépôt du dossier
    /// voit les règles de l'espace (avec notre configuration globale, sans celle du système).
    /// Sauté si `git` est absent.
    #[test]
    fn git_suit_l_include_if() {
        crate::isolate_test_config();
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let root = dir.path().join("projets");
        let repo_dir = root.join("app");
        std::fs::create_dir_all(&repo_dir).unwrap();
        git2::Repository::init(&repo_dir).unwrap();
        let outside = dir.path().join("ailleurs");
        std::fs::create_dir_all(&outside).unwrap();
        git2::Repository::init(&outside).unwrap();
        set_workspace_rules(
            &files,
            &root.to_string_lossy(),
            &RepoSettings {
                protected_branches: s(&["prod"]),
                ..Default::default()
            },
        )
        .unwrap();
        set_common_rules(
            &files,
            &RepoSettings {
                protected_branches: s(&["main"]),
                ..Default::default()
            },
        )
        .unwrap();
        let git = |cwd: &Path| {
            std::process::Command::new("git")
                .args(["config", "--get-all", "gitsune.protected"])
                .current_dir(cwd)
                .env("GIT_CONFIG_GLOBAL", files.global.as_ref().unwrap())
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .output()
                .ok()
        };
        let Some(inside) = git(&repo_dir) else {
            eprintln!("git absent : vérification de l'includeIf sautée");
            return;
        };
        let inside = String::from_utf8_lossy(&inside.stdout).into_owned();
        // Ordre du fichier : l'include (écrit en premier) puis la section `gitsune`.
        let mut values: Vec<&str> = inside.lines().collect();
        values.sort();
        assert_eq!(values, ["main", "prod"], "{inside}");
        let other = git(&outside).unwrap();
        assert_eq!(String::from_utf8_lossy(&other.stdout).trim(), "main");
    }
}
