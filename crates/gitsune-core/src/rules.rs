//! Hiérarchie des règles : certains paramètres (`gitsune.*`) se définissent à trois niveaux,
//! tous en configuration Git (lisibles par `git config`) :
//!
//! 1. **Commun** : un fichier de Gitsune (`<config>/common.gitconfig`), inclus par la
//!    configuration globale de l'utilisateur (`[include] path = …` dans `~/.gitconfig`).
//! 2. **Espace de travail** : un fichier par espace dans le dossier de configuration de
//!    l'application (`<config>/workspaces/<nom>-<empreinte>.gitconfig`), inclus par Git pour
//!    les dépôts du dossier grâce à une entrée de la configuration globale :
//!    `[includeIf "gitdir:/chemin/de/l/espace/"] path = …` (`gitdir/i:` sous Windows, où
//!    les chemins ne tiennent pas compte de la casse).
//! 3. **Dépôt** : son `.git/config`.
//!
//! Les fichiers de Gitsune (commun, espaces) sont régénérés entiers à chaque enregistrement
//! (texte déterministe, section `[gitsune]` seule, écriture atomique) et lus seuls (ils
//! n'incluent rien). Dans `~/.gitconfig`, Gitsune n'ajoute ou ne retire que ses propres
//! entrées `include.path` et `includeIf.<condition>.path`, et retire l'en-tête d'une section
//! qu'il a vidée (libgit2 ne le fait pas) : les clés `gitsune.*` d'un fichier d'équipe inclus
//! par l'utilisateur ne sont jamais prises pour des règles communes ni modifiées.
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
use std::sync::Mutex;

use git2::Config;

use crate::config_text;
use crate::error::Result;
use crate::repo_settings::{read, regex_escape, remove, rules_text, RULE_KEYS};
use crate::types::{RepoSettings, WorkspaceLevel};

/// Fichiers des niveaux supérieurs, fournis par l'application (le moteur ne connaît pas ses
/// dossiers ; les tests passent des fichiers temporaires).
#[derive(Debug, Clone)]
pub struct RuleFiles {
    /// Configuration globale de Git, où Gitsune ne fait qu'ajouter ses entrées `include` et
    /// `includeIf` (pour que `git` voie aussi les règles) ; `None` : introuvable (ni `HOME`
    /// ni `USERPROFILE`), les règles s'appliquent alors dans Gitsune seulement.
    pub global: Option<PathBuf>,
    /// Fichier des règles communes, propre à Gitsune (`<config>/common.gitconfig`).
    pub common: PathBuf,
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

/// Le niveau définit-il la convention des messages (groupe indissociable) ? Seulement si
/// `gitsune.convention` y est écrit (`none` compris) : des types, portées ou un blocage seuls
/// sont des restes (la 0.2 ne retirait que `gitsune.convention` au choix « Aucune ») et ne
/// doivent pas masquer la convention héritée.
fn defines_convention(level: &RepoSettings) -> bool {
    level.convention.is_some()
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
            out.convention = l.convention;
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
/// Caractères spéciaux des motifs de Git (`*`, `?`, `[`) échappés partout, Windows compris
/// (un dossier peut y contenir `[`) : le chemin n'a plus de `\` (tous changés en `/`), le
/// `\` d'échappement de wildmatch y est donc sans ambiguïté.
fn include_condition(root: &str, windows: bool) -> String {
    let mut dir = String::with_capacity(root.len() + 8);
    for c in normalized(root, false).chars() {
        if matches!(c, '*' | '?' | '[') {
            dir.push('\\');
        }
        dir.push(c);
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

/* ── Fichiers de Gitsune ────────────────────────────────────────────────── */

/// En-tête du fichier des règles communes.
const COMMON_HEADER: &str = "Règles communes de Gitsune, pour tous les dépôts (incluses par ~/.gitconfig).\n\
    Fichier régénéré à chaque enregistrement : le modifier depuis Gitsune (Réglages › Règles communes).";

/// En-tête du fichier d'un espace de travail (le dossier, pour s'y retrouver).
fn workspace_header(root: &str) -> String {
    let root: String = root
        .chars()
        .map(|c| if c.is_control() { '?' } else { c })
        .collect();
    format!(
        "Règles de Gitsune pour les dépôts de l'espace de travail {root}\n\
         (inclus par ~/.gitconfig avec includeIf). Fichier régénéré à chaque enregistrement."
    )
}

/// Règles d'un fichier de Gitsune (vide s'il n'existe pas). Ces fichiers n'incluent rien ;
/// les `includeIf` d'un fichier ouvert seul ne seraient de toute façon pas suivis (libgit2
/// n'a pas de dépôt pour les évaluer).
fn rules_at(path: &Path) -> Result<RepoSettings> {
    if !path.is_file() {
        return Ok(RepoSettings::default());
    }
    let config = Config::open(path)?;
    Ok(rules_only(&read(&config)))
}

/// Régénère un fichier de règles de Gitsune : texte entier, écrit d'un coup (jamais de
/// modification clé par clé : un échec ne laisse pas un fichier à moitié écrit).
fn write_rules_file(path: &Path, settings: &RepoSettings, header: &str) -> Result<()> {
    config_text::write_atomic(path, rules_text(settings, header).as_bytes())
}

/* ── Entrées de Gitsune dans la configuration globale ───────────────────── */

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

/// La configuration a-t-elle, en propre (pas dans un fichier qu'elle inclut), `key = value` ?
fn has_own_entry(config: &Config, key: &str, value: &str) -> bool {
    let Ok(mut entries) = config.multivar(key, None) else {
        return false;
    };
    while let Some(Ok(entry)) = entries.next() {
        if entry.include_depth() == 0
            && entry.has_value()
            && entry.value_bytes() == value.as_bytes()
        {
            return true;
        }
    }
    false
}

/// Expression qui ne vise que `value` (les autres valeurs de la clé ne sont pas touchées).
fn only(value: &str) -> String {
    format!("^{}$", regex_escape(value))
}

/// Ajoute `key = value` à la configuration globale s'il n'y est pas déjà. libgit2 n'écrit
/// que dans ce fichier, jamais dans ceux qu'il inclut.
fn add_global_entry(global: &Path, key: &str, value: &str) -> Result<()> {
    let mut config = open_for_write(global)?;
    if !has_own_entry(&config, key, value) {
        config.set_multivar(key, &only(value), value)?;
    }
    Ok(())
}

/// Retire `key = value` de la configuration globale, puis l'en-tête de la section s'il ne
/// reste rien dessous (seulement cette section : un autre `path` de l'utilisateur sous la
/// même condition la garde).
fn remove_global_entry(
    global: &Path,
    key: &str,
    value: &str,
    section: &str,
    subsection: Option<&str>,
) -> Result<()> {
    if !global.is_file() {
        return Ok(());
    }
    let mut config = Config::open(global)?;
    if has_own_entry(&config, key, value) {
        config.remove_multivar(key, &only(value))?;
    }
    drop(config);
    config_text::prune_file(global, section, subsection)
}

/// Inclut le fichier commun dans la configuration globale (une fois : l'entrée n'est jamais
/// retirée, un fichier vide ne gêne pas). Ajoutée aussi à la première règle d'un espace,
/// pour précéder les `includeIf` : pour `git`, la dernière valeur d'une clé simple l'emporte,
/// l'espace passe ainsi avant le commun, comme dans Gitsune. Échec (configuration en lecture
/// seule…) : seulement noté ; Gitsune applique ses fichiers de toute façon.
fn link_common(files: &RuleFiles) {
    let Some(global) = &files.global else {
        return;
    };
    if let Err(e) = add_global_entry(global, "include.path", &include_value(&files.common)) {
        log::warn!("règles communes non incluses par la configuration globale : {e}");
    }
}

/* ── Migration ──────────────────────────────────────────────────────────── */

/// Règles communes écrites dans `~/.gitconfig` même (premières versions de la hiérarchie) :
/// déplacées dans le fichier commun, une seule fois (seulement s'il n'existe pas encore).
/// Seules les entrées propres au fichier comptent : celles d'un fichier inclus (règles
/// d'équipe…) ne sont ni déplacées ni prises pour des règles communes.
fn migrate(files: &RuleFiles) -> Result<()> {
    let Some(global) = &files.global else {
        return Ok(());
    };
    if files.common.exists() || !global.is_file() {
        return Ok(());
    }
    let mut found: Vec<(String, Option<String>)> = Vec::new();
    {
        let config = Config::open(global)?;
        let mut entries = config.entries(Some("^gitsune\\."))?;
        while let Some(Ok(entry)) = entries.next() {
            let Ok(name) = entry.name() else { continue };
            if entry.include_depth() != 0 || !RULE_KEYS.iter().any(|k| k.eq_ignore_ascii_case(name))
            {
                continue;
            }
            let value = entry
                .has_value()
                .then(|| String::from_utf8_lossy(entry.value_bytes()).into_owned());
            found.push((name.to_ascii_lowercase(), value));
        }
    }
    if found.is_empty() {
        return Ok(());
    }
    log::info!(
        "règles communes déplacées de ~/.gitconfig vers {}",
        files.common.display()
    );
    // 1. Le fichier commun : les valeurs telles quelles, relues puis régénérées proprement.
    let mut raw = String::from("[gitsune]\n");
    for (name, value) in &found {
        let short = name.trim_start_matches("gitsune.");
        match value {
            Some(v) => raw.push_str(&format!("\t{short} = {}\n", config_text::quote_value(v))),
            None => raw.push_str(&format!("\t{short}\n")),
        }
    }
    config_text::write_atomic(&files.common, raw.as_bytes())?;
    let settings = rules_at(&files.common)?;
    write_rules_file(&files.common, &settings, COMMON_HEADER)?;
    // 2. L'include, pour que `git` les voie toujours.
    add_global_entry(global, "include.path", &include_value(&files.common))?;
    // 3. Retrait de `~/.gitconfig` (le fichier seul, pas ceux qu'il inclut), puis de
    //    l'en-tête `[gitsune]` resté vide.
    {
        let mut config = Config::open(global)?;
        let mut done: Vec<&str> = Vec::new();
        for (name, _) in &found {
            if !done.contains(&name.as_str()) {
                done.push(name);
                remove(&mut config, name)?;
            }
        }
    }
    config_text::prune_file(global, "gitsune", None)
}

/// `migrate`, au plus une fois par fichier commun et par processus : `common_rules` est lu à
/// chaque ouverture de dépôt, la vérification ne doit rien coûter ensuite. Un échec est
/// seulement noté (les règles restent alors dans `~/.gitconfig`, où `git` les voit).
fn migrate_once(files: &RuleFiles) {
    static CHECKED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
    let mut checked = CHECKED.lock().unwrap_or_else(|e| e.into_inner());
    if checked.contains(&files.common) {
        return;
    }
    checked.push(files.common.clone());
    if let Err(e) = migrate(files) {
        log::warn!("règles communes de la configuration globale non déplacées : {e}");
    }
}

/* ── Lecture et écriture des niveaux ─────────────────────────────────────── */

/// Règles communes (fichier commun de Gitsune).
pub fn common_rules(files: &RuleFiles) -> Result<RepoSettings> {
    migrate_once(files);
    rules_at(&files.common)
}

/// Écrit les règles communes (seulement les clés hiérarchiques) dans le fichier commun, et
/// l'inclut depuis la configuration globale à la première règle.
pub fn set_common_rules(files: &RuleFiles, settings: &RepoSettings) -> Result<RepoSettings> {
    migrate_once(files);
    write_rules_file(&files.common, settings, COMMON_HEADER)?;
    if !is_empty(settings) {
        link_common(files);
    }
    common_rules(files)
}

/// Règles d'un espace de travail.
pub fn workspace_rules(files: &RuleFiles, root: &str) -> Result<RepoSettings> {
    rules_at(&workspace_file(files, root))
}

/// Espace de travail (le plus précis parmi `roots`) qui contient `location`, avec ses
/// règles. Une simple comparaison de chemins, puis la lecture d'un seul fichier.
/// `location` est un chemin réel, tel que libgit2 le donne (`workdir`, `path`) : seules
/// les racines sont résolues ici.
pub fn workspace_level(
    files: &RuleFiles,
    roots: &[String],
    location: &Path,
) -> Result<Option<WorkspaceLevel>> {
    let location = location.to_string_lossy();
    // Le dépôt ouvert a son chemin réel (libgit2 résout les liens symboliques) : une racine
    // choisie derrière un lien est aussi comparée une fois résolue (quelques appels système,
    // une fois par racine).
    let matched = |root: &String| -> Option<usize> {
        if root.trim().is_empty() {
            return None;
        }
        if contains(root, &location, cfg!(windows)) {
            return Some(normalized(root, false).len());
        }
        let real = real_path(root)?;
        contains(&real, &location, cfg!(windows)).then(|| normalized(&real, false).len())
    };
    let Some((root, _)) = roots
        .iter()
        .filter_map(|r| matched(r).map(|len| (r, len)))
        .max_by_key(|(_, len)| *len)
    else {
        return Ok(None);
    };
    Ok(Some(WorkspaceLevel {
        root: root.clone(),
        name: base_name(root),
        settings: workspace_rules(files, root)?,
    }))
}

/// Chemin réel d'un dossier (liens symboliques résolus), au format de libgit2 : `/` sous
/// Windows, sans le préfixe `\\?\` de `canonicalize`. `None` s'il n'existe pas ou est
/// déjà réel.
fn real_path(path: &str) -> Option<String> {
    let real = std::fs::canonicalize(path).ok()?;
    let text = real.to_string_lossy();
    let text = if cfg!(windows) {
        text.strip_prefix(r"\\?\")
            .unwrap_or(&text)
            .replace('\\', "/")
    } else {
        text.into_owned()
    };
    (normalized(&text, cfg!(windows)) != normalized(path, cfg!(windows))).then_some(text)
}

/// Écrit les règles d'un espace : son fichier, et l'entrée `includeIf` de la configuration
/// globale à la première règle. Plus aucune règle : le fichier reste (vide) avec son entrée,
/// pour ne pas modifier `~/.gitconfig` à chaque bascule ; ils partent avec l'espace
/// (`remove_workspace_rules`). Un espace qui n'a jamais eu de règle ne crée rien.
pub fn set_workspace_rules(
    files: &RuleFiles,
    root: &str,
    settings: &RepoSettings,
) -> Result<RepoSettings> {
    let file = workspace_file(files, root);
    let empty = is_empty(settings);
    if empty && !file.exists() {
        return Ok(RepoSettings::default());
    }
    write_rules_file(&file, settings, &workspace_header(root))?;
    if !empty {
        migrate_once(files);
        link_common(files);
        if let Some(global) = &files.global {
            let key = include_key(root, cfg!(windows));
            if let Err(e) = add_global_entry(global, &key, &include_value(&file)) {
                log::warn!(
                    "règles de l'espace {root} non incluses par la configuration globale : {e}"
                );
            }
        }
    }
    workspace_rules(files, root)
}

/// Retire les règles d'un espace supprimé : son entrée `includeIf` (et l'en-tête de section
/// s'il ne reste rien dessous), puis son fichier.
pub fn remove_workspace_rules(files: &RuleFiles, root: &str) -> Result<()> {
    let file = workspace_file(files, root);
    if let Some(global) = &files.global {
        let condition = include_condition(root, cfg!(windows));
        let removed = remove_global_entry(
            global,
            &include_key(root, cfg!(windows)),
            &include_value(&file),
            "includeIf",
            Some(&condition),
        );
        if let Err(e) = removed {
            // Une entrée qui vise un fichier absent ne gêne pas Git (il l'ignore).
            log::warn!("entrée includeIf de l'espace {root} non retirée : {e}");
        }
    }
    match std::fs::remove_file(&file) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{CommitConvention, DefaultGraphScope};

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

        // Restes de la 0.2 (types, blocage sans `gitsune.convention`) : ils ne définissent
        // pas le groupe, la convention héritée s'applique.
        let leftovers = RepoSettings {
            convention_types: s(&["chore"]),
            convention_scopes: s(&["ui"]),
            block_non_conforming: true,
            ..repo.clone()
        };
        let e = effective(&leftovers, true, Some(&workspace), &common);
        assert_eq!(e.convention, Some(CommitConvention::Conventional));
        assert_eq!(e.convention_types, s(&["feat", "fix"]));
        assert!(e.convention_scopes.is_empty());
        // Nulle part : aucune convention, les restes ne comptent pas.
        let e = effective(&leftovers, true, None, &RepoSettings::default());
        assert_eq!(e.convention, None);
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
        // Sous Windows aussi, `[`, `*` et `?` sont échappés (un dossier peut contenir `[`).
        assert_eq!(
            include_condition("C:\\Users\\Moi\\[Pro]*\\", true),
            "gitdir/i:C:/Users/Moi/\\[Pro]\\*/"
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

    /// Fichiers dans un dossier temporaire ; des caractères qui comptent dans les expressions
    /// régulières et les motifs de Git dans le chemin, pour vérifier les échappements.
    fn files(dir: &Path) -> RuleFiles {
        let config = dir.join("config (x86) [a]+");
        RuleFiles {
            global: Some(dir.join("home").join(".gitconfig")),
            common: config.join("common.gitconfig"),
            workspaces_dir: config.join("workspaces"),
        }
    }

    /// Espace de travail choisi derrière un lien symbolique : le dépôt ouvert a son chemin
    /// réel, l'espace (et ses règles) s'applique quand même. L'emplacement vient de libgit2,
    /// comme dans l'application : sous macOS, le dossier temporaire (`/var/folders/…`) est
    /// lui-même derrière un lien (`/private/var/…`), que libgit2 résout aussi.
    #[cfg(unix)]
    #[test]
    fn espace_derriere_un_lien() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let real = dir.path().join("vrai");
        let repo = git2::Repository::init(real.join("app")).unwrap();
        let link = dir.path().join("lien");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let roots = vec![link.to_string_lossy().into_owned()];
        let level = workspace_level(&files, &roots, repo.workdir().unwrap()).unwrap();
        assert_eq!(level.map(|l| l.root), Some(roots[0].clone()));
        // Hors de l'espace : rien.
        let other = dir.path().join("ailleurs");
        std::fs::create_dir_all(&other).unwrap();
        assert!(workspace_level(&files, &roots, &other).unwrap().is_none());
    }

    fn global_of(files: &RuleFiles) -> PathBuf {
        let global = files.global.clone().unwrap();
        std::fs::create_dir_all(global.parent().unwrap()).unwrap();
        global
    }

    fn read_text(path: &Path) -> String {
        std::fs::read_to_string(path).unwrap()
    }

    /// Valeurs propres à `path` (pas celles des fichiers inclus) d'une clé.
    fn own_values(path: &Path, key: &str) -> Vec<String> {
        let config = Config::open(path).unwrap();
        let mut out = Vec::new();
        let mut entries = config.multivar(key, None).unwrap();
        while let Some(Ok(e)) = entries.next() {
            if e.include_depth() == 0 {
                out.push(e.value().unwrap().to_string());
            }
        }
        out
    }

    #[test]
    fn texte_des_fichiers_de_regles() {
        let settings = RepoSettings {
            main_branch: Some("trunk".into()),
            protected_branches: s(&["main", "release/*", "main", "a#b;c"]),
            auto_fetch: Some(0),
            spell_languages: s(&["fr", "en"]),
            convention: Some(CommitConvention::Conventional),
            convention_types: s(&["feat", "fix"]),
            convention_scopes: s(&["ui"]),
            block_non_conforming: true,
            max_summary: Some(50),
            hidden_branches: s(&["dit \"oui\"", "C:\\x"]),
            default_scope: Some(DefaultGraphScope::Last),
            // Pas une règle : jamais écrit.
            pull: Some(crate::types::PullStrategy::Rebase),
            ..Default::default()
        };
        let text = rules_text(&settings, "Ligne 1\nLigne 2");
        assert_eq!(
            text,
            "# Ligne 1\n# Ligne 2\n[gitsune]\n\tmainBranch = trunk\n\tprotected = main\n\
             \tprotected = release/*\n\tprotected = \"a#b;c\"\n\tautoFetch = off\n\
             \tspellLanguages = fr,en\n\tconvention = conventional\n\tconventionTypes = feat,fix\n\
             \tconventionScopes = ui\n\tblockNonConforming = true\n\tmaxSummary = 50\n\
             \thidden = dit \\\"oui\\\"\n\thidden = C:\\\\x\n\tdefaultScope = last\n"
        );
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("r.gitconfig");
        std::fs::write(&file, &text).unwrap();
        let mut expected = rules_only(&settings);
        expected.protected_branches = s(&["main", "release/*", "a#b;c"]);
        assert_eq!(rules_at(&file).unwrap(), expected);
        // Aucune règle : seulement l'en-tête. Sans convention, ses restes ne sont pas écrits.
        assert_eq!(rules_text(&RepoSettings::default(), "x"), "# x\n");
        let leftovers = RepoSettings {
            convention_types: s(&["feat"]),
            block_non_conforming: true,
            ..Default::default()
        };
        assert_eq!(rules_text(&leftovers, ""), "");
    }

    #[test]
    fn regles_communes_dans_un_fichier_de_gitsune() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = global_of(&files);
        let user = "[user]\n\tname = Moi\n[pull]\n\trebase = true\n";
        std::fs::write(&global, user).unwrap();
        assert_eq!(common_rules(&files).unwrap(), RepoSettings::default());
        let rules = RepoSettings {
            protected_branches: s(&["main", "release/*"]),
            // Ignoré : seules les clés hiérarchiques sont écrites au niveau commun.
            pull: Some(crate::types::PullStrategy::Merge),
            ..Default::default()
        };
        let back = set_common_rules(&files, &rules).unwrap();
        assert_eq!(back.protected_branches, s(&["main", "release/*"]));
        assert_eq!(back.pull, None);
        // Le fichier commun, régénéré entier.
        assert!(read_text(&files.common)
            .ends_with("[gitsune]\n\tprotected = main\n\tprotected = release/*\n"));
        // La configuration globale : intacte, plus une entrée `include`.
        let text = read_text(&global);
        assert!(text.starts_with(user), "{text}");
        assert!(!text.contains("protected"), "{text}");
        assert_eq!(
            own_values(&global, "include.path"),
            [include_value(&files.common)]
        );
        // Réécrire : pas de seconde entrée, configuration globale inchangée.
        set_common_rules(
            &files,
            &RepoSettings {
                max_summary: Some(60),
                ..rules.clone()
            },
        )
        .unwrap();
        assert_eq!(read_text(&global), text);
        assert_eq!(common_rules(&files).unwrap().max_summary, Some(60));
        // Plus aucune règle : le fichier reste (vide de règles), l'include aussi.
        set_common_rules(&files, &RepoSettings::default()).unwrap();
        assert!(!read_text(&files.common).contains("[gitsune]"));
        assert_eq!(read_text(&global), text);
        assert_eq!(common_rules(&files).unwrap(), RepoSettings::default());

        // Configuration globale absente : créée à la première règle, avec l'include seul.
        let other = tempfile::tempdir().unwrap();
        let files = self::files(other.path());
        set_common_rules(
            &files,
            &RepoSettings {
                hidden_branches: s(&["wip/*"]),
                ..Default::default()
            },
        )
        .unwrap();
        let global = files.global.clone().unwrap();
        assert_eq!(own_values(&global, "include.path").len(), 1);
        // Introuvable : les règles s'enregistrent quand même (Gitsune les applique).
        let none = RuleFiles {
            global: None,
            ..files.clone()
        };
        let back = set_common_rules(
            &none,
            &RepoSettings {
                hidden_branches: s(&["x/*"]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(back.hidden_branches, s(&["x/*"]));
    }

    /// Un fichier d'équipe inclus par l'utilisateur qui contient des clés `gitsune.*` : ni
    /// règles communes, ni obstacle à leur enregistrement (libgit2 refusait de modifier une
    /// clé « pas unique car incluse »), ni modifié.
    #[test]
    fn include_d_equipe_ignore() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = global_of(&files);
        let team = dir.path().join("equipe.gitconfig");
        let team_text =
            "[gitsune]\n\tmainBranch = develop\n\tprotected = prod\n\tprotected = main\n\
                         \tconvention = conventional\n";
        std::fs::write(&team, team_text).unwrap();
        let user = format!(
            "[include]\n\tpath = {}\n[user]\n\tname = Moi\n",
            include_value(&team)
        );
        std::fs::write(&global, &user).unwrap();

        assert_eq!(common_rules(&files).unwrap(), RepoSettings::default());
        for _ in 0..2 {
            let back = set_common_rules(
                &files,
                &RepoSettings {
                    main_branch: Some("main".into()),
                    protected_branches: s(&["release/*"]),
                    ..Default::default()
                },
            )
            .unwrap();
            assert_eq!(back.main_branch.as_deref(), Some("main"));
            assert_eq!(back.protected_branches, s(&["release/*"]));
            assert_eq!(back.convention, None);
        }
        assert_eq!(read_text(&team), team_text);
        // Un seul ajout à la configuration globale : notre include.
        assert_eq!(
            own_values(&global, "include.path"),
            [include_value(&team), include_value(&files.common)]
        );
        assert_eq!(
            read_text(&global),
            format!(
                "{user}[include]\n\tpath = {}\n",
                include_value(&files.common)
            )
        );
        // Rien n'est migré depuis le fichier d'équipe (il n'est pas dans ~/.gitconfig).
        let other = tempfile::tempdir().unwrap();
        let fresh = RuleFiles {
            global: Some(global.clone()),
            ..self::files(other.path())
        };
        assert_eq!(common_rules(&fresh).unwrap(), RepoSettings::default());
        assert!(!fresh.common.exists());
    }

    #[test]
    fn regles_d_un_espace_et_include_if() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = global_of(&files);
        let root = dir.path().join("projets").to_string_lossy().into_owned();
        // Un include de l'utilisateur sous la même condition : jamais touché.
        let key = include_key(&root, cfg!(windows));
        let condition = include_condition(&root, cfg!(windows));
        let header = format!(
            "[includeIf \"{}\"]\n",
            condition.replace('\\', "\\\\").replace('"', "\\\"")
        );
        std::fs::write(&global, format!("{header}\tpath = ~/.gitconfig-travail\n")).unwrap();

        // Pas de règle pour un espace qui n'en a jamais eu : rien n'est créé.
        let file = workspace_file(&files, &root);
        set_workspace_rules(&files, &root, &RepoSettings::default()).unwrap();
        assert!(!file.exists());

        let rules = RepoSettings {
            hidden_branches: s(&["dependabot/*"]),
            ..Default::default()
        };
        let back = set_workspace_rules(&files, &root, &rules).unwrap();
        assert_eq!(back.hidden_branches, s(&["dependabot/*"]));
        assert!(file.is_file());
        assert!(file
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("projets-"));
        assert_eq!(
            own_values(&global, &key),
            vec!["~/.gitconfig-travail".to_string(), include_value(&file)]
        );
        // Le fichier commun est inclus avant l'espace (la dernière valeur l'emporte pour git).
        let text = read_text(&global);
        assert!(
            text.find("[include]").unwrap() < text.rfind("[includeIf").unwrap(),
            "{text}"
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
        assert_eq!(own_values(&global, &key).len(), 2);
        let text = read_text(&global);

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

        // Plus aucune règle : le fichier reste (vide de règles), la configuration globale ne
        // bouge pas.
        set_workspace_rules(&files, &root, &RepoSettings::default()).unwrap();
        assert!(file.is_file());
        assert_eq!(
            workspace_rules(&files, &root).unwrap(),
            RepoSettings::default()
        );
        assert_eq!(read_text(&global), text);

        // Espace supprimé : fichier et entrée retirés ; l'include de l'utilisateur reste, et
        // avec lui l'en-tête de la section.
        remove_workspace_rules(&files, &root).unwrap();
        assert!(!file.exists());
        assert_eq!(own_values(&global, &key), ["~/.gitconfig-travail"]);
        assert!(read_text(&global).contains(&header));
        // Retrait d'un espace sans règles : rien à faire, pas d'erreur.
        remove_workspace_rules(&files, &root).unwrap();
    }

    /// Des allers-retours répétés (règles posées puis retirées, espace ajouté puis supprimé)
    /// ne laissent aucun en-tête vide dans la configuration globale de l'utilisateur, et
    /// celle-ci revient octet pour octet à son état (fins de ligne CRLF comprises).
    #[test]
    fn pas_d_en_tetes_vides_dans_la_configuration_globale() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = global_of(&files);
        let user = "[user]\r\n\tname = Moi\r\n# mon commentaire\r\n[core]\r\n\tautocrlf = true";
        std::fs::write(&global, user).unwrap();
        let root = dir.path().join("espace [1]").to_string_lossy().into_owned();
        let rules = RepoSettings {
            protected_branches: s(&["main"]),
            ..Default::default()
        };
        let mut after_first: Option<String> = None;
        for _ in 0..4 {
            set_common_rules(&files, &rules).unwrap();
            set_workspace_rules(&files, &root, &rules).unwrap();
            set_workspace_rules(&files, &root, &RepoSettings::default()).unwrap();
            set_common_rules(&files, &RepoSettings::default()).unwrap();
            remove_workspace_rules(&files, &root).unwrap();
            let text = read_text(&global);
            match &after_first {
                Some(first) => assert_eq!(&text, first),
                None => after_first = Some(text),
            }
        }
        let text = after_first.unwrap();
        // Seul l'include du fichier commun reste (il n'est jamais retiré).
        assert!(text.starts_with(user), "{text:?}");
        let headers = text.lines().filter(|l| l.starts_with('[')).count();
        assert_eq!(headers, 3, "{text:?}");
        assert!(!text.contains("includeIf"), "{text:?}");
        assert!(!text.contains("[gitsune]"), "{text:?}");
    }

    /// Règles communes écrites dans `~/.gitconfig` par les premières versions : déplacées
    /// dans le fichier commun à la première lecture, en gardant le reste du fichier.
    #[test]
    fn migration_des_regles_de_la_configuration_globale() {
        let dir = tempfile::tempdir().unwrap();
        let files = files(dir.path());
        let global = global_of(&files);
        let team = dir.path().join("equipe.gitconfig");
        std::fs::write(&team, "[gitsune]\n\thidden = equipe/*\n").unwrap();
        std::fs::write(
            &global,
            format!(
                "[user]\n\tname = Moi\n[include]\n\tpath = {}\n[gitsune]\n\tmainBranch = main\n\
                 \tprotected = main\n\tglobalHooks = true\n\tprotected = release/*\n\
                 [gitsune]\n\tconvention = conventional\n[pull]\n\trebase = true\n",
                include_value(&team)
            ),
        )
        .unwrap();
        let common = common_rules(&files).unwrap();
        assert_eq!(common.main_branch.as_deref(), Some("main"));
        assert_eq!(common.protected_branches, s(&["main", "release/*"]));
        assert_eq!(common.convention, Some(CommitConvention::Conventional));
        // Les valeurs du fichier inclus ne sont pas déplacées.
        assert!(common.hidden_branches.is_empty());
        assert_eq!(read_text(&team), "[gitsune]\n\thidden = equipe/*\n");
        // Le fichier commun, régénéré ; la configuration globale garde le reste (la clé non
        // hiérarchique et sa section), perd la section devenue vide et inclut le fichier.
        assert!(read_text(&files.common).contains("\tmainBranch = main\n"));
        let text = read_text(&global);
        assert_eq!(
            text,
            format!(
                "[user]\n\tname = Moi\n[include]\n\tpath = {}\n[gitsune]\n\
                 \tglobalHooks = true\n[pull]\n\trebase = true\n[include]\n\tpath = {}\n",
                include_value(&team),
                include_value(&files.common)
            )
        );
        // Une seule fois : le fichier commun existe, plus rien à déplacer.
        set_common_rules(&files, &RepoSettings::default()).unwrap();
        assert_eq!(read_text(&global), text);
        assert_eq!(common_rules(&files).unwrap(), RepoSettings::default());

        // Seulement des règles : la section `[gitsune]` disparaît entièrement.
        let other = tempfile::tempdir().unwrap();
        let files = self::files(other.path());
        let global = global_of(&files);
        std::fs::write(
            &global,
            "[gitsune]\n\thidden = wip/*\n[user]\n\tname = Moi\n",
        )
        .unwrap();
        let back = set_common_rules(
            &files,
            &RepoSettings {
                hidden_branches: s(&["wip/*", "dependabot/*"]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(back.hidden_branches, s(&["wip/*", "dependabot/*"]));
        assert_eq!(
            read_text(&global),
            format!(
                "[user]\n\tname = Moi\n[include]\n\tpath = {}\n",
                include_value(&files.common)
            )
        );
    }

    /// Git lui-même suit l'`include` et l'`includeIf` : `git config` dans un dépôt du dossier
    /// voit les règles communes et celles de l'espace, ailleurs les communes seules (avec
    /// notre configuration globale, sans celle du système). Sauté si `git` est absent.
    #[test]
    fn git_suit_l_include_if() {
        crate::isolate_test_config();
        let dir = tempfile::tempdir().unwrap();
        // Sous Windows, le dossier temporaire peut être en nom court 8.3 (`RUNNER~1`) : Git
        // compare l'`includeIf` au chemin réel du dépôt, en noms longs. On part donc de
        // celui-ci (sans le préfixe `\\?\` de `canonicalize`).
        let base = std::fs::canonicalize(dir.path()).unwrap();
        let base = PathBuf::from(base.to_string_lossy().trim_start_matches(r"\\?\"));
        let files = files(&base);
        // Un `[` dans le dossier de l'espace : échappé dans la condition.
        let root = base.join("projets [1]");
        let repo_dir = root.join("app");
        std::fs::create_dir_all(&repo_dir).unwrap();
        git2::Repository::init(&repo_dir).unwrap();
        let outside = base.join("ailleurs");
        std::fs::create_dir_all(&outside).unwrap();
        git2::Repository::init(&outside).unwrap();
        set_workspace_rules(
            &files,
            &root.to_string_lossy(),
            &RepoSettings {
                main_branch: Some("develop".into()),
                protected_branches: s(&["prod"]),
                ..Default::default()
            },
        )
        .unwrap();
        set_common_rules(
            &files,
            &RepoSettings {
                main_branch: Some("main".into()),
                protected_branches: s(&["main"]),
                ..Default::default()
            },
        )
        .unwrap();
        let git = |cwd: &Path, args: &[&str]| {
            std::process::Command::new("git")
                .arg("config")
                .args(args)
                .current_dir(cwd)
                .env("GIT_CONFIG_GLOBAL", files.global.as_ref().unwrap())
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .output()
                .ok()
                .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        };
        let Some(inside) = git(&repo_dir, &["--get-all", "gitsune.protected"]) else {
            eprintln!("git absent : vérification de l'includeIf sautée");
            return;
        };
        let mut values: Vec<&str> = inside.lines().collect();
        values.sort();
        assert_eq!(values, ["main", "prod"], "{inside}");
        // Valeur simple : l'espace l'emporte sur le commun, comme dans Gitsune.
        let main = git(&repo_dir, &["--get", "gitsune.mainBranch"]).unwrap();
        assert_eq!(main.trim(), "develop");
        let other = git(&outside, &["--get-all", "gitsune.protected"]).unwrap();
        assert_eq!(other.trim(), "main");
        let main = git(&outside, &["--get", "gitsune.mainBranch"]).unwrap();
        assert_eq!(main.trim(), "main");
    }
}
