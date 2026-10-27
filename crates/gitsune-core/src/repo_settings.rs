//! Paramètres propres à un dépôt, dans son `.git/config` : clés de Git quand elles
//! existent (`pull.rebase`, `pull.ff`, `fetch.prune`, `commit.gpgsign`, `gpg.format`,
//! `user.signingkey`, `commit.template`…), clés `gitsune.*` pour le reste (branche
//! principale, branches protégées ou masquées, convention des messages…).
//!
//! Les clés `gitsune.*` hiérarchiques peuvent aussi venir des règles communes et de
//! l'espace de travail : voir `rules.rs`.
//!
//! Les motifs de branches (`gitsune.protected`, `gitsune.hidden`) suivent une syntaxe
//! simple : `*` remplace n'importe quels caractères (`/` compris), `?` un seul.

use std::path::PathBuf;

use git2::{Config, ConfigLevel};

use crate::error::Result;
use crate::repo::open;
use crate::rules::{self, RuleFiles};
use crate::types::{
    CommitConvention, DefaultGraphScope, InheritedSettings, PullStrategy, RepoSettings,
    RepoSettingsInfo, SigningFormat, SigningSettings,
};

const MAIN_BRANCH: &str = "gitsune.mainBranch";
const PROTECTED: &str = "gitsune.protected";
const HIDDEN: &str = "gitsune.hidden";
const AUTO_FETCH: &str = "gitsune.autoFetch";
const SPELL_LANGUAGES: &str = "gitsune.spellLanguages";
const CONVENTION: &str = "gitsune.convention";
const CONVENTION_TYPES: &str = "gitsune.conventionTypes";
const CONVENTION_SCOPES: &str = "gitsune.conventionScopes";
const BLOCK: &str = "gitsune.blockNonConforming";
const MAX_SUMMARY: &str = "gitsune.maxSummary";
const DEFAULT_SCOPE: &str = "gitsune.defaultScope";
/// `false` : le dépôt n'applique pas les règles communes ni celles de l'espace de travail.
pub(crate) const INHERIT: &str = "gitsune.inherit";
const PULL_REBASE: &str = "pull.rebase";
const PULL_FF: &str = "pull.ff";
const PRUNE: &str = "fetch.prune";
const GPG_SIGN: &str = "commit.gpgsign";
const GPG_FORMAT: &str = "gpg.format";
const SIGNING_KEY: &str = "user.signingkey";
const TEMPLATE: &str = "commit.template";
/// Modèle de message lu au plus (au-delà, ce n'est pas un modèle).
const TEMPLATE_MAX: u64 = 64 * 1024;

/* ── Motifs ─────────────────────────────────────────────────────────────── */

/// `text` correspond-il au motif ? `*` : n'importe quels caractères (`/` compris), `?` :
/// un caractère ; le reste est comparé tel quel (sensible à la casse, comme Git).
pub fn glob_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    // Algorithme glouton avec retour arrière sur la dernière étoile : linéaire en pratique.
    let (mut i, mut j) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while j < t.len() {
        if i < p.len() && (p[i] == '?' || p[i] == t[j]) && p[i] != '*' {
            i += 1;
            j += 1;
        } else if i < p.len() && p[i] == '*' {
            star = Some((i, j));
            i += 1;
        } else if let Some((si, sj)) = star {
            i = si + 1;
            j = sj + 1;
            star = Some((si, sj + 1));
        } else {
            return false;
        }
    }
    p[i..].iter().all(|c| *c == '*')
}

/// Une référence (`refs/heads/x`, `refs/remotes/origin/x`) correspond-elle à l'un des
/// motifs ? Un motif vise le nom court de la branche (`x`), ou celui d'une branche
/// distante avec ou sans son remote (`origin/x` ou `x`). Les tags ne sont jamais visés.
pub fn ref_matches(refname: &str, patterns: &[String]) -> bool {
    if patterns.is_empty() {
        return false;
    }
    let names: Vec<&str> = if let Some(short) = refname.strip_prefix("refs/heads/") {
        vec![short]
    } else if let Some(short) = refname.strip_prefix("refs/remotes/") {
        // `origin/HEAD` suit la branche par défaut : jamais masquée à elle seule.
        match short.split_once('/') {
            Some((_, "HEAD")) | None => return false,
            Some((_, branch)) => vec![short, branch],
        }
    } else {
        return false;
    };
    patterns
        .iter()
        .map(|p| p.trim())
        .filter(|p| !p.is_empty())
        .any(|p| names.iter().any(|n| glob_match(p, n)))
}

/* ── Lecture et écriture ─────────────────────────────────────────────────── */

pub(crate) fn get(config: &Config, key: &str) -> Option<String> {
    config
        .get_string(key)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn multi(config: &Config, key: &str) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(mut entries) = config.multivar(key, None) {
        while let Some(Ok(entry)) = entries.next() {
            // Clé sans valeur (`protected` seul) : `value()` paniquerait.
            if !entry.has_value() {
                continue;
            }
            if let Some(value) = entry.value().ok().map(str::trim).filter(|v| !v.is_empty()) {
                if !out.iter().any(|o| o == value) {
                    out.push(value.to_string());
                }
            }
        }
    }
    out
}

/// Liste écrite sur une seule valeur, séparée par des virgules ou des espaces.
fn list(config: &Config, key: &str) -> Vec<String> {
    get(config, key)
        .map(|v| {
            v.split([',', ' '])
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Booléen au sens de Git (`true`, `yes`, `on`, `1`…) ; `None` si absent ou illisible.
pub(crate) fn boolean(config: &Config, key: &str) -> Option<bool> {
    config.get_bool(key).ok()
}

fn format_of(value: Option<String>) -> Option<SigningFormat> {
    match value?.to_ascii_lowercase().as_str() {
        "openpgp" => Some(SigningFormat::Openpgp),
        "ssh" => Some(SigningFormat::Ssh),
        "x509" => Some(SigningFormat::X509),
        _ => None,
    }
}

fn format_name(format: SigningFormat) -> &'static str {
    match format {
        SigningFormat::Openpgp => "openpgp",
        SigningFormat::Ssh => "ssh",
        SigningFormat::X509 => "x509",
    }
}

/// Clé du programme de signature selon le format (`gpg.program` pour OpenPGP, comme Git).
pub fn program_key(format: SigningFormat) -> &'static str {
    match format {
        SigningFormat::Openpgp => "gpg.program",
        SigningFormat::Ssh => "gpg.ssh.program",
        SigningFormat::X509 => "gpg.x509.program",
    }
}

fn pull_of(config: &Config) -> Option<PullStrategy> {
    if get(config, PULL_FF).is_some_and(|v| v.eq_ignore_ascii_case("only")) {
        return Some(PullStrategy::FfOnly);
    }
    // `pull.rebase` accepte aussi `merges` et `interactive` : un rebase dans les deux cas.
    let raw = get(config, PULL_REBASE)?;
    Some(match boolean(config, PULL_REBASE) {
        Some(false) => PullStrategy::Merge,
        Some(true) => PullStrategy::Rebase,
        None if raw.eq_ignore_ascii_case("merges") || raw.eq_ignore_ascii_case("interactive") => {
            PullStrategy::Rebase
        }
        None => return None,
    })
}

/// Paramètres écrits dans une configuration (le niveau local d'un dépôt).
pub fn read(config: &Config) -> RepoSettings {
    let format = format_of(get(config, GPG_FORMAT));
    RepoSettings {
        main_branch: get(config, MAIN_BRANCH),
        protected_branches: multi(config, PROTECTED),
        pull: pull_of(config),
        prune: boolean(config, PRUNE),
        auto_fetch: get(config, AUTO_FETCH).and_then(|v| match v.as_str() {
            "off" | "false" | "never" => Some(0),
            n => n.parse().ok(),
        }),
        signing: SigningSettings {
            enabled: boolean(config, GPG_SIGN),
            format,
            key: get(config, SIGNING_KEY),
            program: get(config, program_key(format.unwrap_or_default())),
        },
        spell_languages: list(config, SPELL_LANGUAGES),
        convention: match get(config, CONVENTION).as_deref() {
            Some("conventional") => Some(CommitConvention::Conventional),
            Some(_) => Some(CommitConvention::None),
            None => None,
        },
        convention_types: list(config, CONVENTION_TYPES),
        convention_scopes: list(config, CONVENTION_SCOPES),
        block_non_conforming: boolean(config, BLOCK).unwrap_or(false),
        max_summary: get(config, MAX_SUMMARY)
            .and_then(|v| v.parse().ok())
            .filter(|n| *n > 0),
        template: get(config, TEMPLATE),
        hidden_branches: multi(config, HIDDEN),
        default_scope: match get(config, DEFAULT_SCOPE).as_deref() {
            Some("all") => Some(DefaultGraphScope::All),
            Some("current") => Some(DefaultGraphScope::Current),
            Some("last") => Some(DefaultGraphScope::Last),
            _ => None,
        },
    }
}

/// Retire une clé (toutes ses valeurs), sans erreur si elle n'existe pas.
pub(crate) fn remove(config: &mut Config, key: &str) -> Result<()> {
    match config.remove_multivar(key, ".*") {
        Err(e) if e.code() != git2::ErrorCode::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

fn set_opt(config: &mut Config, key: &str, value: Option<&str>) -> Result<()> {
    match value.map(str::trim).filter(|v| !v.is_empty()) {
        Some(v) => Ok(config.set_str(key, v)?),
        None => remove(config, key),
    }
}

fn set_multi(config: &mut Config, key: &str, values: &[String]) -> Result<()> {
    remove(config, key)?;
    let mut seen: Vec<&str> = Vec::new();
    for value in values.iter().map(|v| v.trim()).filter(|v| !v.is_empty()) {
        if seen.contains(&value) {
            continue;
        }
        seen.push(value);
        // Une expression qui ne vise que cette valeur : les autres sont gardées, celle-ci
        // est ajoutée.
        config.set_multivar(key, &format!("^{}$", regex_escape(value)), value)?;
    }
    Ok(())
}

pub(crate) fn regex_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for c in text.chars() {
        if "\\.+*?()|[]{}^$".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

pub(crate) fn set_bool(config: &mut Config, key: &str, value: Option<bool>) -> Result<()> {
    match value {
        Some(v) => Ok(config.set_bool(key, v)?),
        None => remove(config, key),
    }
}

/// Clés hiérarchiques (`gitsune.*` que les règles communes et d'espace de travail
/// partagent), dans l'ordre d'écriture.
pub(crate) const RULE_KEYS: [&str; 11] = [
    MAIN_BRANCH,
    PROTECTED,
    AUTO_FETCH,
    SPELL_LANGUAGES,
    CONVENTION,
    CONVENTION_TYPES,
    CONVENTION_SCOPES,
    BLOCK,
    MAX_SUMMARY,
    HIDDEN,
    DEFAULT_SCOPE,
];

/// Clés à plusieurs valeurs (une ligne par motif).
fn is_multi(key: &str) -> bool {
    key == PROTECTED || key == HIDDEN
}

/// Valeurs écrites pour chaque clé hiérarchique (liste vide : clé absente), dans l'ordre de
/// `RULE_KEYS`. Une seule description pour les deux écritures : clé par clé dans le
/// `.git/config` d'un dépôt (`write_rules`), texte entier pour les fichiers de Gitsune
/// (`rules_text`). Sans convention, types, portées et blocage ne sont pas écrits : ils ne
/// valent rien seuls (restes d'une version précédente, effacés au prochain enregistrement).
pub(crate) fn rule_values(settings: &RepoSettings) -> Vec<(&'static str, Vec<String>)> {
    let one = |value: Option<String>| -> Vec<String> {
        value
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .into_iter()
            .collect()
    };
    let cleaned = |values: &[String]| -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for value in values.iter().map(|v| v.trim()).filter(|v| !v.is_empty()) {
            if !out.iter().any(|o| o == value) {
                out.push(value.to_string());
            }
        }
        out
    };
    let joined = |values: &[String]| one(Some(cleaned(values).join(",")));
    let convention = settings.convention.is_some();
    vec![
        (MAIN_BRANCH, one(settings.main_branch.clone())),
        (PROTECTED, cleaned(&settings.protected_branches)),
        (
            AUTO_FETCH,
            one(settings.auto_fetch.map(|n| match n {
                0 => "off".to_string(),
                n => n.to_string(),
            })),
        ),
        (SPELL_LANGUAGES, joined(&settings.spell_languages)),
        (
            CONVENTION,
            one(settings.convention.map(|c| {
                match c {
                    CommitConvention::Conventional => "conventional",
                    CommitConvention::None => "none",
                }
                .to_string()
            })),
        ),
        (
            CONVENTION_TYPES,
            if convention {
                joined(&settings.convention_types)
            } else {
                Vec::new()
            },
        ),
        (
            CONVENTION_SCOPES,
            if convention {
                joined(&settings.convention_scopes)
            } else {
                Vec::new()
            },
        ),
        (
            BLOCK,
            one((convention && settings.block_non_conforming).then(|| "true".to_string())),
        ),
        (
            MAX_SUMMARY,
            one(settings.max_summary.map(|n| n.to_string())),
        ),
        (HIDDEN, cleaned(&settings.hidden_branches)),
        (
            DEFAULT_SCOPE,
            one(settings.default_scope.map(|s| {
                match s {
                    DefaultGraphScope::All => "all",
                    DefaultGraphScope::Current => "current",
                    DefaultGraphScope::Last => "last",
                }
                .to_string()
            })),
        ),
    ]
}

/// Écrit les clés hiérarchiques ; une valeur absente ou vide retire la clé. Rien d'autre
/// n'est touché.
pub fn write_rules(config: &mut Config, settings: &RepoSettings) -> Result<()> {
    for (key, values) in rule_values(settings) {
        if is_multi(key) {
            set_multi(config, key, &values)?;
        } else {
            set_opt(config, key, values.first().map(String::as_str))?;
        }
    }
    Ok(())
}

/// Texte entier d'un fichier de règles de Gitsune : `header` (lignes de commentaire), puis
/// la section `[gitsune]` avec les clés hiérarchiques (rien si aucune règle). Toujours le
/// même texte pour les mêmes règles.
pub(crate) fn rules_text(settings: &RepoSettings, header: &str) -> String {
    let mut out = String::new();
    for line in header.lines() {
        out.push_str("# ");
        out.push_str(line);
        out.push('\n');
    }
    let mut section = String::new();
    for (key, values) in rule_values(settings) {
        let name = key.trim_start_matches("gitsune.");
        for value in values {
            section.push_str(&format!(
                "\t{name} = {}\n",
                crate::config_text::quote_value(&value)
            ));
        }
    }
    if !section.is_empty() {
        out.push_str("[gitsune]\n");
        out.push_str(&section);
    }
    out
}

/// Écrit les paramètres dans une configuration ; une valeur absente ou vide retire la clé.
pub fn write(config: &mut Config, settings: &RepoSettings) -> Result<()> {
    write_rules(config, settings)?;
    match settings.pull {
        Some(PullStrategy::Merge) => {
            config.set_bool(PULL_REBASE, false)?;
            remove(config, PULL_FF)?;
        }
        Some(PullStrategy::Rebase) => {
            config.set_bool(PULL_REBASE, true)?;
            remove(config, PULL_FF)?;
        }
        Some(PullStrategy::FfOnly) => {
            remove(config, PULL_REBASE)?;
            config.set_str(PULL_FF, "only")?;
        }
        None => {
            remove(config, PULL_REBASE)?;
            remove(config, PULL_FF)?;
        }
    }
    set_bool(config, PRUNE, settings.prune)?;
    let signing = &settings.signing;
    set_bool(config, GPG_SIGN, signing.enabled)?;
    set_opt(config, GPG_FORMAT, signing.format.map(format_name))?;
    set_opt(config, SIGNING_KEY, signing.key.as_deref())?;
    // Un seul programme à la fois : celui du format choisi.
    for format in [
        SigningFormat::Openpgp,
        SigningFormat::Ssh,
        SigningFormat::X509,
    ] {
        let chosen = format == signing.format.unwrap_or_default();
        set_opt(
            config,
            program_key(format),
            if chosen {
                signing.program.as_deref()
            } else {
                None
            },
        )?;
    }
    set_opt(config, TEMPLATE, settings.template.as_deref())?;
    Ok(())
}

/// Chemin d'un fichier de configuration (`~/…` développé ; relatif : depuis le dossier de
/// travail, comme Git).
fn expand(raw: &str, workdir: Option<&std::path::Path>) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
            return PathBuf::from(home).join(rest);
        }
    }
    let path = PathBuf::from(raw);
    match workdir {
        Some(dir) if path.is_relative() => dir.join(path),
        _ => path,
    }
}

/// Texte du modèle de message, s'il est lisible et raisonnable.
fn template_text(path: &std::path::Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > TEMPLATE_MAX {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

/// Paramètres propres au dépôt (`.git/config`) et `gitsune.inherit`, sans les niveaux
/// supérieurs : ce qu'un export des réglages emporte.
pub fn local_settings(repo: &git2::Repository) -> Result<(RepoSettings, bool)> {
    let local = repo.config()?.open_level(ConfigLevel::Local)?;
    Ok((read(&local), boolean(&local, INHERIT).unwrap_or(true)))
}

/// Paramètres du dépôt, règles communes et de son espace de travail (`roots` : dossiers
/// des espaces connus de l'interface), valeurs héritées de la configuration globale de Git
/// et modèle de message.
pub fn repo_settings(path: &str, files: &RuleFiles, roots: &[String]) -> Result<RepoSettingsInfo> {
    let repo = open(path)?;
    let mut config = repo.config()?;
    let (settings, inherit) = config
        .open_level(ConfigLevel::Local)
        .map(|c| (read(&c), boolean(&c, INHERIT).unwrap_or(true)))
        .unwrap_or_else(|_| (RepoSettings::default(), true));
    // Tous les niveaux sauf le dépôt : ce qui s'appliquerait sans réglage local.
    let snapshot = config.snapshot()?;
    let global = Config::open_default().and_then(|mut c| c.snapshot()).ok();
    let inherited = match &global {
        Some(g) => {
            let format = format_of(get(g, GPG_FORMAT)).unwrap_or_default();
            InheritedSettings {
                signing_enabled: boolean(g, GPG_SIGN).unwrap_or(false),
                signing_format: format,
                signing_key: get(g, SIGNING_KEY),
                signing_program: get(g, program_key(format)),
                prune: boolean(g, PRUNE),
                template: get(g, TEMPLATE),
            }
        }
        None => InheritedSettings::default(),
    };
    let workdir = repo.workdir().map(|p| p.to_path_buf());
    let template_text = get(&snapshot, TEMPLATE)
        .map(|raw| expand(&raw, workdir.as_deref()))
        .and_then(|p| template_text(&p));
    // Règles des niveaux supérieurs : chaque fichier lu une fois. Un fichier illisible (mal
    // formé) ne rend pas les paramètres du dépôt inaccessibles : ses règles sont ignorées.
    let common = rules::common_rules(files).unwrap_or_else(|e| {
        log::warn!("règles communes illisibles : {e}");
        RepoSettings::default()
    });
    let location = workdir.as_deref().unwrap_or_else(|| repo.path());
    let workspace = rules::workspace_level(files, roots, location).unwrap_or_else(|e| {
        log::warn!("règles de l'espace de travail illisibles : {e}");
        None
    });
    let effective = rules::effective(
        &settings,
        inherit,
        workspace.as_ref().map(|w| &w.settings),
        &common,
    );
    Ok(RepoSettingsInfo {
        settings,
        inherited,
        template_text,
        common,
        workspace,
        inherit,
        effective,
    })
}

/// Enregistre les paramètres du dépôt (`.git/config`).
pub fn set_repo_settings(
    path: &str,
    settings: &RepoSettings,
    files: &RuleFiles,
    roots: &[String],
) -> Result<RepoSettingsInfo> {
    let repo = open(path)?;
    let mut local = repo.config()?.open_level(ConfigLevel::Local)?;
    write(&mut local, settings)?;
    repo_settings(path, files, roots)
}

/// Le dépôt applique-t-il les règles communes et celles de son espace de travail ?
/// (`gitsune.inherit = false` pour s'en passer ; la clé est retirée pour revenir au défaut.)
pub fn set_repo_inherit(
    path: &str,
    inherit: bool,
    files: &RuleFiles,
    roots: &[String],
) -> Result<RepoSettingsInfo> {
    let repo = open(path)?;
    let mut local = repo.config()?.open_level(ConfigLevel::Local)?;
    set_bool(&mut local, INHERIT, (!inherit).then_some(false))?;
    repo_settings(path, files, roots)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn motifs() {
        assert!(glob_match("main", "main"));
        assert!(!glob_match("main", "mainline"));
        assert!(glob_match("release/*", "release/1.2"));
        assert!(glob_match("release/*", "release/1.2/hotfix"));
        assert!(!glob_match("release/*", "releases/1.2"));
        assert!(glob_match(
            "dependabot/*",
            "dependabot/npm_and_yarn/vite-5.0"
        ));
        assert!(glob_match("*", ""));
        assert!(glob_match("v?.?", "v1.2"));
        assert!(!glob_match("v?.?", "v1.22"));
        assert!(glob_match("*fix*", "feature/hotfix-1"));
        assert!(glob_match("a*b*c", "aXbYbZc"));
        assert!(!glob_match("a*b*c", "aXbYbZ"));
    }

    #[test]
    fn references_visees() {
        let p = vec!["dependabot/*".to_string(), "origin/wip".to_string()];
        assert!(ref_matches("refs/heads/dependabot/npm/x", &p));
        assert!(ref_matches("refs/remotes/origin/dependabot/npm/x", &p));
        assert!(ref_matches("refs/remotes/origin/wip", &p));
        assert!(!ref_matches("refs/remotes/upstream/wip", &p));
        assert!(!ref_matches("refs/heads/main", &p));
        assert!(!ref_matches("refs/tags/dependabot/x", &p));
        assert!(!ref_matches("refs/remotes/origin/HEAD", &["*".to_string()]));
        assert!(!ref_matches("refs/heads/x", &[]));
    }

    #[test]
    fn lecture_et_ecriture() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("config");
        std::fs::write(&file, "").unwrap();
        let mut config = Config::open(&file).unwrap();
        let settings = RepoSettings {
            main_branch: Some("trunk".into()),
            protected_branches: vec!["main".into(), "release/*".into(), "main".into()],
            pull: Some(PullStrategy::FfOnly),
            prune: Some(false),
            auto_fetch: Some(0),
            signing: SigningSettings {
                enabled: Some(true),
                format: Some(SigningFormat::Ssh),
                key: Some("~/.ssh/id_ed25519".into()),
                program: Some("/usr/bin/ssh-keygen".into()),
            },
            spell_languages: vec!["fr".into(), "en".into()],
            convention: Some(CommitConvention::Conventional),
            convention_types: vec!["feat".into(), "fix".into()],
            convention_scopes: vec!["ui".into()],
            block_non_conforming: true,
            max_summary: Some(50),
            template: Some(".gitmessage".into()),
            hidden_branches: vec!["dependabot/*".into()],
            default_scope: Some(DefaultGraphScope::Current),
        };
        write(&mut config, &settings).unwrap();
        let back = read(&Config::open(&file).unwrap());
        let mut expected = settings.clone();
        expected.protected_branches.pop();
        assert_eq!(back, expected);
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("ff = only"), "{text}");
        assert!(text.contains("program = /usr/bin/ssh-keygen"), "{text}");

        // Tout retirer : plus aucune clé.
        write(&mut config, &RepoSettings::default()).unwrap();
        assert_eq!(read(&Config::open(&file).unwrap()), RepoSettings::default());
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(!text.contains('='), "{text}");

        // Valeurs écrites par Git lui-même.
        std::fs::write(
            &file,
            "[pull]\n\trebase = merges\n[gitsune]\n\tautoFetch = 15\n",
        )
        .unwrap();
        let back = read(&Config::open(&file).unwrap());
        assert_eq!(back.pull, Some(PullStrategy::Rebase));
        assert_eq!(back.auto_fetch, Some(15));
    }
}
