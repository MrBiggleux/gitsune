//! Sources partagées déployées **dans un dépôt** : skills (`.claude/skills`,
//! `.github/skills`), hooks et fragments d'instructions (blocs gérés dans `AGENTS.md`,
//! `CLAUDE.md`… ou fichier d'instructions Copilot entier).
//!
//! Deux modes :
//! - **local** : rien n'est commité — lien (macOS, Linux), jonction (Windows) ou copie, et
//!   règle ajoutée à `.git/info/exclude` ; les copies inchangées suivent les mises à jour
//!   de la source d'elles-mêmes ;
//! - **partagé** : de vrais fichiers dans la copie de travail, à commiter pour toute
//!   l'équipe ; une mise à jour n'est **jamais** appliquée en silence (bandeau, puis les
//!   fichiers arrivent dans les modifications).
//!
//! Chaque déploiement est noté dans `.git/gitsune/deployed.json` (hors de la copie de
//! travail) avec l'empreinte de chaque fichier écrit : un fichier modifié depuis est un
//! conflit, jamais écrasé sans l'accord de l'utilisateur, et Gitsune ne touche jamais ce
//! qu'il n'a pas créé.
//!
//! Blocs gérés :
//! ```text
//! <!-- gitsune:begin <source>/<nom>@<version> -->
//! …contenu…
//! <!-- gitsune:end <source>/<nom> -->
//! ```
//! Seul le contenu du bloc est remplacé à la mise à jour ; le texte autour n'est jamais
//! modifié.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use git2::Repository;
use serde::{Deserialize, Serialize};

use crate::ai::{parse_frontmatter, safe_path};
use crate::error::Result;
use crate::repo::{open, workdir};
use crate::sources::{
    deploy, hook_files, hooks_root, instruction_source_file, list, remove_dir_all_safe,
    safe_skill_dir, scan, skill_source_dir, write_json, DeployMode, Source, SourcesStore,
};
use crate::types::IgnoreTarget;

/* ── Types ────────────────────────────────────────────────────────────────── */

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum RepoItemKind {
    Skill,
    Hooks,
    Instruction,
}

/// Où va un élément dans le dépôt.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum RepoTarget {
    /// `.claude/skills/<nom>`.
    Claude,
    /// `.github/skills/<nom>`.
    Copilot,
    /// Hooks : `core.hooksPath` vers la source (local) ou `.githooks/` (partagé).
    Hooks,
    /// Bloc géré dans `AGENTS.md`.
    AgentsMd,
    /// Bloc géré dans `CLAUDE.md`.
    ClaudeMd,
    /// Bloc géré dans `CLAUDE.local.md` (consignes personnelles, mode local seulement).
    ClaudeLocalMd,
    /// Bloc géré dans `.github/copilot-instructions.md`.
    CopilotInstructions,
    /// Fichier entier `.github/instructions/<source>-<nom>.instructions.md`.
    CopilotFile,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum RepoMode {
    /// Non commité (lien, jonction ou copie, exclu de Git).
    Local,
    /// Fichiers commités, partagés avec l'équipe.
    Shared,
}

/// Identifie un déploiement dans un dépôt.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "camelCase")]
pub struct RepoDeploymentKey {
    pub source_id: String,
    pub kind: RepoItemKind,
    /// Dossier de la skill, nom du fragment d'instructions, ou `hooks`.
    pub item: String,
    pub target: RepoTarget,
}

/// Déploiement noté dans `.git/gitsune/deployed.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoDeployment {
    #[serde(flatten)]
    pub key: RepoDeploymentKey,
    pub source_name: String,
    pub mode: RepoMode,
    /// Chemin dans le dépôt (relatif) ; hooks locaux : valeur de `core.hooksPath`.
    pub path: String,
    /// Mode local : lien, jonction ou copie.
    #[serde(default)]
    pub link: Option<DeployMode>,
    /// Version de la source déployée (commit ou empreinte) et son libellé.
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub version_label: Option<String>,
    /// Empreinte de chaque fichier écrit (chemin relatif au dépôt) ; bloc géré : `#bloc`.
    #[serde(default)]
    pub files: BTreeMap<String, String>,
    /// Version que l'utilisateur a choisi d'ignorer (« Ignorer cette version »).
    #[serde(default)]
    pub ignored: Option<String>,
    /// Posé par une règle de déploiement (vue « Déploiements ») : une règle ne retire que
    /// ce qu'une règle a posé, jamais un élément déployé à la main.
    #[serde(default)]
    pub by_rule: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoManifest {
    #[serde(default)]
    pub deployments: Vec<RepoDeployment>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RepoDeploymentStatus {
    UpToDate,
    /// Nouvelle version de la source à appliquer (partagé : jamais d'office).
    UpdateAvailable,
    /// Modifié dans le dépôt depuis le déploiement : conflit si une version arrive.
    Modified,
    /// Fichiers (ou bloc, ou lien) disparus.
    Missing,
    /// L'élément n'existe plus dans la source.
    Orphan,
    /// Source retirée de Gitsune, ou pas encore installée.
    SourceMissing,
}

/// Déploiement et son état, pour l'interface.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoDeploymentView {
    #[serde(flatten)]
    pub deployment: RepoDeployment,
    pub status: RepoDeploymentStatus,
    /// Une version plus récente de la source existe (même si l'élément est modifié).
    pub update: bool,
    pub available_label: Option<String>,
    /// La version disponible a été ignorée (« Ignorer cette version »).
    pub version_ignored: bool,
    /// Fichiers modifiés depuis le déploiement (relatifs au dépôt).
    pub modified: Vec<String>,
    pub detail: Option<String>,
}

/// Élément qu'une source propose au déploiement dans un dépôt.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSourceItem {
    pub kind: RepoItemKind,
    pub item: String,
    pub title: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSourceOffer {
    pub source_id: String,
    pub source_name: String,
    pub version_label: Option<String>,
    pub items: Vec<RepoSourceItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSourcesInfo {
    pub deployments: Vec<RepoDeploymentView>,
    pub offers: Vec<RepoSourceOffer>,
}

/// Demande de déploiement d'un élément dans un dépôt.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoDeployInput {
    #[serde(flatten)]
    pub key: RepoDeploymentKey,
    pub mode: RepoMode,
}

/// Résultat d'une mise à jour : éléments mis à jour, éléments en conflit (non touchés).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoUpdateReport {
    pub applied: Vec<RepoDeploymentKey>,
    pub conflicts: Vec<RepoDeploymentKey>,
}

/// Fichier en conflit : contenu actuel dans le dépôt et nouvelle version de la source.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SourceConflictFile {
    pub path: String,
    pub local: String,
    pub incoming: String,
}

/// État des sources d'un dépôt (contrôle après une mise à jour de source).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RepoSourcesSummary {
    pub path: String,
    /// Sources déployées dans ce dépôt (identifiants).
    pub sources: Vec<String>,
    /// Déploiements partagés avec une mise à jour à appliquer (non ignorée).
    pub pending: usize,
    pub conflicts: usize,
    /// Copies locales rafraîchies d'office.
    pub refreshed: usize,
}

/* ── Blocs gérés ──────────────────────────────────────────────────────────── */

const BEGIN: &str = "<!-- gitsune:begin ";
const END: &str = "<!-- gitsune:end ";
const CLOSE: &str = " -->";

/// Bloc géré trouvé dans un texte (positions en octets, lignes de balises comprises).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManagedBlock {
    /// `<source>/<nom>`.
    pub key: String,
    pub version: String,
    /// Début de la ligne d'ouverture, fin de la ligne de fermeture (saut de ligne compris).
    pub start: usize,
    pub end: usize,
    /// Contenu entre les deux balises (sauts de ligne d'origine).
    pub content_start: usize,
    pub content_end: usize,
}

/// Blocs gérés d'un texte. Balises mal formées (ouverture sans fermeture, fermeture
/// orpheline, blocs imbriqués, clés différentes) : erreur, jamais de réparation hasardeuse.
pub fn find_blocks(text: &str, file: &str) -> Result<Vec<ManagedBlock>> {
    let mut blocks = Vec::new();
    let mut open: Option<(String, String, usize, usize)> = None;
    let mut pos = 0;
    for line in text.split_inclusive('\n') {
        let start = pos;
        pos += line.len();
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix(BEGIN.trim_end()) {
            let inner = rest.trim().strip_suffix("-->").map(str::trim);
            let Some(inner) = inner else {
                bail!(ManagedBlock, file);
            };
            if open.is_some() {
                bail!(ManagedBlock, file);
            }
            let (key, version) = inner.rsplit_once('@').unwrap_or((inner, ""));
            if key.is_empty() {
                bail!(ManagedBlock, file);
            }
            open = Some((key.to_string(), version.to_string(), start, pos));
        } else if let Some(rest) = trimmed.strip_prefix(END.trim_end()) {
            let Some(key) = rest.trim().strip_suffix("-->").map(str::trim) else {
                bail!(ManagedBlock, file);
            };
            match open.take() {
                Some((k, version, s, content_start)) if k == key => blocks.push(ManagedBlock {
                    key: k,
                    version,
                    start: s,
                    end: pos,
                    content_start,
                    content_end: start,
                }),
                _ => bail!(ManagedBlock, file),
            }
        }
    }
    if open.is_some() {
        bail!(ManagedBlock, file);
    }
    Ok(blocks)
}

/// Contenu d'un bloc, normalisé pour l'empreinte (sauts de ligne `\n`, blancs de fin ôtés).
pub fn block_content(text: &str, block: &ManagedBlock) -> String {
    normalize(&text[block.content_start..block.content_end])
}

fn normalize(text: &str) -> String {
    text.replace("\r\n", "\n").trim_end().to_string()
}

/// Le fichier utilise-t-il des fins de ligne Windows ?
fn uses_crlf(text: &str) -> bool {
    let crlf = text.matches("\r\n").count();
    crlf > 0 && crlf * 2 >= text.matches('\n').count()
}

/// Lignes d'un bloc complet (balises comprises), avec les fins de ligne du fichier.
fn render_block(key: &str, version: &str, content: &str, crlf: bool) -> String {
    let body = normalize(content);
    let mut out = format!("{BEGIN}{key}@{version}{CLOSE}\n");
    if !body.is_empty() {
        out.push_str(&body);
        out.push('\n');
    }
    out.push_str(&format!("{END}{key}{CLOSE}\n"));
    if crlf {
        out = out.replace('\n', "\r\n");
    }
    out
}

/// Ajoute le bloc (en fin de texte, séparé par une ligne vide) ou remplace celui qui a la
/// même clé ; le reste du texte n'est pas modifié.
pub fn upsert_block(
    text: &str,
    file: &str,
    key: &str,
    version: &str,
    content: &str,
) -> Result<String> {
    let blocks = find_blocks(text, file)?;
    let crlf = uses_crlf(text);
    let rendered = render_block(key, version, content, crlf);
    if let Some(b) = blocks.iter().find(|b| b.key == key) {
        return Ok(format!(
            "{}{}{}",
            &text[..b.start],
            rendered,
            &text[b.end..]
        ));
    }
    let nl = if crlf { "\r\n" } else { "\n" };
    let mut out = text.to_string();
    if !out.is_empty() {
        if !out.ends_with('\n') {
            out.push_str(nl);
        }
        if !out.ends_with(&format!("{nl}{nl}")) && !out.trim().is_empty() {
            out.push_str(nl);
        }
    }
    out.push_str(&rendered);
    Ok(out)
}

/// Retire un bloc (balises comprises) et la ligne vide qui le précédait.
pub fn remove_block(text: &str, file: &str, key: &str) -> Result<String> {
    let blocks = find_blocks(text, file)?;
    let Some(b) = blocks.iter().find(|b| b.key == key) else {
        return Ok(text.to_string());
    };
    let mut before = &text[..b.start];
    for blank in ["\r\n\r\n", "\n\n"] {
        if before.ends_with(blank) {
            before = &before[..before.len() - blank.len() / 2];
            break;
        }
    }
    Ok(format!("{before}{}", &text[b.end..]))
}

/* ── Empreintes ───────────────────────────────────────────────────────────── */

/// Empreinte FNV-1a 64 bits (comme les empreintes de dossiers des sources).
pub fn hash_bytes(data: &[u8]) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in data {
        hash ^= u64::from(*b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

const BLOCK_FILE: &str = "#bloc";
const MAX_ITEM_FILES: usize = 1000;

/* ── Contenu d'un élément dans la source ──────────────────────────────────── */

/// Fichiers d'un dossier (relatifs, `/`), `.git` exclu, bornés.
fn files_of(dir: &Path) -> Result<Vec<String>> {
    let mut out = Vec::new();
    let mut stack = vec![PathBuf::new()];
    while let Some(rel) = stack.pop() {
        for (name, path) in list(&dir.join(&rel)) {
            if name == ".git" {
                continue;
            }
            let child = rel.join(&name);
            let meta = path.symlink_metadata()?;
            if meta.is_dir() {
                stack.push(child);
            } else if meta.is_file() {
                out.push(child.to_string_lossy().replace('\\', "/"));
                if out.len() > MAX_ITEM_FILES {
                    bail!(FileTooLarge, dir.to_string_lossy());
                }
            }
        }
    }
    out.sort();
    Ok(out)
}

/// Corps d'un fragment d'instructions (sans son en-tête YAML).
fn strip_frontmatter(text: &str) -> &str {
    let t = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines = t.split_inclusive('\n');
    if lines.next().map(str::trim_end) != Some("---") {
        return t;
    }
    let mut pos = t.find('\n').map_or(t.len(), |i| i + 1);
    for line in lines {
        pos += line.len();
        if line.trim_end() == "---" {
            return t[pos..].trim_start_matches(['\r', '\n']);
        }
    }
    t
}

/// Nom de source utilisable dans une balise et un nom de fichier.
pub fn source_slug(name: &str) -> String {
    // Lettres accentuées ramenées à leur base (« Équipe » → « equipe »).
    let fold = |c: char| match c {
        'à' | 'â' | 'ä' | 'á' | 'ã' => 'a',
        'é' | 'è' | 'ê' | 'ë' => 'e',
        'î' | 'ï' | 'í' => 'i',
        'ô' | 'ö' | 'ó' | 'õ' => 'o',
        'ù' | 'û' | 'ü' | 'ú' => 'u',
        'ç' | 'ć' | 'č' => 'c',
        'š' => 's',
        'ž' => 'z',
        'đ' => 'd',
        'ñ' => 'n',
        c => c,
    };
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(fold)
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let slug = slug.trim_matches('-').to_string();
    if slug.is_empty() {
        "source".into()
    } else {
        slug
    }
}

fn block_key(source: &Source, item: &str) -> String {
    format!("{}/{item}", source_slug(&source.name))
}

/// Chemin d'un déploiement dans le dépôt.
fn target_path(source: &Source, key: &RepoDeploymentKey) -> String {
    match key.target {
        RepoTarget::Claude => format!(".claude/skills/{}", key.item),
        RepoTarget::Copilot => format!(".github/skills/{}", key.item),
        RepoTarget::Hooks => ".githooks".into(),
        RepoTarget::AgentsMd => "AGENTS.md".into(),
        RepoTarget::ClaudeMd => "CLAUDE.md".into(),
        RepoTarget::ClaudeLocalMd => "CLAUDE.local.md".into(),
        RepoTarget::CopilotInstructions => ".github/copilot-instructions.md".into(),
        RepoTarget::CopilotFile => format!(
            ".github/instructions/{}-{}.instructions.md",
            source_slug(&source.name),
            key.item
        ),
    }
}

pub(crate) fn is_block(target: RepoTarget) -> bool {
    matches!(
        target,
        RepoTarget::AgentsMd
            | RepoTarget::ClaudeMd
            | RepoTarget::ClaudeLocalMd
            | RepoTarget::CopilotInstructions
    )
}

/// Combinaisons permises (élément × cible × mode).
fn check_combination(key: &RepoDeploymentKey, mode: RepoMode) -> Result<()> {
    let ok = match key.kind {
        RepoItemKind::Skill => {
            matches!(key.target, RepoTarget::Claude | RepoTarget::Copilot)
                && safe_skill_dir(&key.item)
        }
        RepoItemKind::Hooks => key.target == RepoTarget::Hooks,
        RepoItemKind::Instruction => {
            safe_skill_dir(&key.item)
                && match key.target {
                    RepoTarget::ClaudeLocalMd => mode == RepoMode::Local,
                    RepoTarget::AgentsMd
                    | RepoTarget::ClaudeMd
                    | RepoTarget::CopilotInstructions => mode == RepoMode::Shared,
                    RepoTarget::CopilotFile => true,
                    _ => false,
                }
        }
    };
    if !ok {
        bail!(UnsafePath, format!("{:?}/{}", key.target, key.item));
    }
    Ok(())
}

/// En-tête d'un fichier d'instructions créé pour recevoir un bloc.
fn new_file_header(target: RepoTarget) -> &'static str {
    match target {
        RepoTarget::AgentsMd => "# Consignes pour les agents\n\n",
        RepoTarget::ClaudeMd => "# Notes pour Claude\n\n",
        RepoTarget::ClaudeLocalMd => "# Notes personnelles pour Claude (non commitées)\n\n",
        RepoTarget::CopilotInstructions => "# Instructions pour GitHub Copilot\n\n",
        _ => "",
    }
}

/// Contenu attendu d'un élément d'après la source : fichiers (chemin dans le dépôt →
/// contenu), ou contenu du bloc.
enum Wanted {
    Files(BTreeMap<String, Vec<u8>>),
    Block(String),
}

/// La source propose-t-elle encore l'élément déployé ? Test d'existence seulement (sans lire
/// chaque fichier d'une skill ou des hooks, comme `wanted`).
fn still_offered(cache: &Path, source: &Source, d: &RepoDeployment) -> Result<bool> {
    match d.key.kind {
        RepoItemKind::Skill => Ok(skill_source_dir(cache, source, &d.key.item).is_some()),
        RepoItemKind::Hooks => Ok(hooks_root(cache)
            .filter(|_| source.scope.hooks())
            .is_some_and(|dir| !hook_files(cache, &dir).is_empty())),
        _ => Ok(wanted(cache, source, d)?.is_some()),
    }
}

fn wanted(cache: &Path, source: &Source, d: &RepoDeployment) -> Result<Option<Wanted>> {
    let key = &d.key;
    Ok(match key.kind {
        RepoItemKind::Skill => {
            let Some(dir) = skill_source_dir(cache, source, &key.item) else {
                return Ok(None);
            };
            let mut files = BTreeMap::new();
            for rel in files_of(&dir)? {
                files.insert(format!("{}/{rel}", d.path), fs::read(dir.join(&rel))?);
            }
            Some(Wanted::Files(files))
        }
        RepoItemKind::Hooks => {
            let Some(dir) = hooks_root(cache).filter(|_| source.scope.hooks()) else {
                return Ok(None);
            };
            let hooks = hook_files(cache, &dir);
            if hooks.is_empty() {
                return Ok(None);
            }
            let mut files = BTreeMap::new();
            for name in hooks {
                files.insert(format!("{}/{name}", d.path), fs::read(dir.join(&name))?);
            }
            Some(Wanted::Files(files))
        }
        RepoItemKind::Instruction => {
            let Some(text) = instruction_source_file(cache, source, &key.item)
                .and_then(|file| fs::read_to_string(file).ok())
            else {
                return Ok(None);
            };
            let body = strip_frontmatter(&text);
            if key.target == RepoTarget::CopilotFile {
                let apply = parse_frontmatter(&text)
                    .apply_to
                    .unwrap_or_else(|| "**".into());
                let content = format!(
                    "---\napplyTo: \"{}\"\n---\n\n<!-- Fichier géré par Gitsune (source « {} ») : il est remplacé à chaque mise à jour. -->\n\n{}\n",
                    apply.replace('"', "'"),
                    source.name,
                    normalize(body)
                );
                Some(Wanted::Files(BTreeMap::from([(
                    d.path.clone(),
                    content.into_bytes(),
                )])))
            } else {
                Some(Wanted::Block(normalize(body)))
            }
        }
    })
}

/* ── Lecture et écriture dans le dépôt ────────────────────────────────────── */

fn manifest_path(repo: &Repository) -> PathBuf {
    repo.path().join("gitsune").join("deployed.json")
}

pub fn read_manifest(repo: &Repository) -> RepoManifest {
    fs::read_to_string(manifest_path(repo))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub(crate) fn save_manifest(repo: &Repository, manifest: &RepoManifest) -> Result<()> {
    let path = manifest_path(repo);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    write_json(&path, manifest)
}

fn read_bytes(root: &Path, rel: &str) -> Option<Vec<u8>> {
    let file = safe_path(root, rel).ok()?;
    fs::read(file).ok()
}

fn write_bytes(root: &Path, rel: &str, data: &[u8]) -> Result<()> {
    let file = safe_path(root, rel)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    // Vérifié de nouveau une fois les dossiers créés (un lien posé entre-temps).
    let file = safe_path(root, rel)?;
    fs::write(file, data)?;
    Ok(())
}

/// Supprime un fichier écrit par Gitsune, puis ses dossiers devenus vides.
fn delete_file(root: &Path, rel: &str) -> Result<()> {
    let file = safe_path(root, rel)?;
    match fs::remove_file(&file) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.into()),
    }
    let mut dir = file.parent();
    while let Some(current) = dir {
        if current == root || !current.starts_with(root) || fs::remove_dir(current).is_err() {
            break;
        }
        dir = current.parent();
    }
    Ok(())
}

#[cfg(unix)]
fn set_executable(root: &Path, rel: &str) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(file) = safe_path(root, rel) {
        if let Ok(meta) = fs::metadata(&file) {
            let mut perms = meta.permissions();
            perms.set_mode(perms.mode() | 0o755);
            let _ = fs::set_permissions(&file, perms);
        }
    }
}

#[cfg(not(unix))]
fn set_executable(_root: &Path, _rel: &str) {}

/// Fichiers modifiés depuis le déploiement (ou disparus).
pub(crate) fn modified_files(root: &Path, d: &RepoDeployment) -> Result<Vec<String>> {
    let mut out = Vec::new();
    if is_block(d.key.target) {
        let text = read_bytes(root, &d.path)
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default();
        let blocks = find_blocks(&text, &d.path)?;
        let key = d.files.keys().next().filter(|k| *k != BLOCK_FILE).cloned();
        let block = blocks
            .iter()
            .find(|b| Some(&b.key) == key.as_ref() || key.is_none());
        let expected = d.files.values().next();
        match block {
            Some(b) if Some(&hash_bytes(block_content(&text, b).as_bytes())) == expected => {}
            _ => out.push(d.path.clone()),
        }
        return Ok(out);
    }
    if d.link.is_some_and(|l| l != DeployMode::Copy) {
        return Ok(out);
    }
    for (rel, hash) in &d.files {
        if read_bytes(root, rel).map(|b| hash_bytes(&b)).as_ref() != Some(hash) {
            out.push(rel.clone());
        }
    }
    Ok(out)
}

/// L'élément est-il encore là (lien, fichiers, bloc, réglage des hooks) ?
fn present(repo: &Repository, root: &Path, d: &RepoDeployment) -> bool {
    match (d.key.kind, d.mode, d.link) {
        (RepoItemKind::Hooks, RepoMode::Local, _) => {
            local_hooks_path(repo).as_deref() == Some(d.path.as_str())
        }
        (_, RepoMode::Local, Some(DeployMode::Link | DeployMode::Junction)) => {
            root.join(&d.path).symlink_metadata().is_ok()
        }
        _ if is_block(d.key.target) => true,
        _ => d.files.keys().any(|rel| read_bytes(root, rel).is_some()),
    }
}

fn local_hooks_path(repo: &Repository) -> Option<String> {
    repo.config()
        .ok()?
        .open_level(git2::ConfigLevel::Local)
        .ok()?
        .get_string("core.hooksPath")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// Écrit (ou réécrit) le contenu voulu d'un élément ; renvoie les empreintes à noter.
fn write_wanted(
    root: &Path,
    d: &RepoDeployment,
    wanted: &Wanted,
    block_key: &str,
    version_label: &str,
) -> Result<BTreeMap<String, String>> {
    match wanted {
        Wanted::Files(files) => {
            // Fichiers retirés de la source : supprimés s'ils sont restés intacts.
            for (rel, hash) in &d.files {
                if !files.contains_key(rel)
                    && read_bytes(root, rel).map(|b| hash_bytes(&b)).as_ref() == Some(hash)
                {
                    delete_file(root, rel)?;
                }
            }
            let mut hashes = BTreeMap::new();
            for (rel, data) in files {
                write_bytes(root, rel, data)?;
                if d.key.kind == RepoItemKind::Hooks {
                    set_executable(root, rel);
                }
                hashes.insert(rel.clone(), hash_bytes(data));
            }
            Ok(hashes)
        }
        Wanted::Block(content) => {
            let current = read_bytes(root, &d.path)
                .map(|b| String::from_utf8(b).map_err(|_| err!(NotText, &d.path)))
                .transpose()?
                .unwrap_or_else(|| new_file_header(d.key.target).to_string());
            let text = upsert_block(&current, &d.path, block_key, version_label, content)?;
            write_bytes(root, &d.path, text.as_bytes())?;
            Ok(BTreeMap::from([(
                block_key.to_string(),
                hash_bytes(normalize(content).as_bytes()),
            )]))
        }
    }
}

/// Règle d'exclusion locale (`.git/info/exclude`) d'un déploiement non commité.
fn exclude(path: &str, rel: &str, dir: bool) -> Result<()> {
    let rule = if dir {
        format!("/{rel}/")
    } else {
        format!("/{rel}")
    };
    crate::gitignore::append_ignore(path, IgnoreTarget::Exclude, &[rule])?;
    Ok(())
}

/* ── Opérations (magasin des sources) ─────────────────────────────────────── */

impl SourcesStore {
    /// Source installée (avec sa copie locale), ou `None`.
    fn installed(&self, id: &str) -> Option<(Source, PathBuf)> {
        let source = self.source(id).ok()?;
        let cache = self.cache_dir(id);
        (source.current.is_some() && cache.is_dir()).then_some((source, cache))
    }

    /// Déploiements du dépôt et ce que les sources peuvent y ajouter.
    pub fn repo_sources(&self, path: &str) -> Result<RepoSourcesInfo> {
        let repo = open(path)?;
        let root = workdir(&repo)?;
        let manifest = read_manifest(&repo);
        let deployments = manifest
            .deployments
            .iter()
            .map(|d| self.view_of(&repo, &root, d))
            .collect();
        let offers = self
            .config()
            .sources
            .iter()
            .filter_map(|s| {
                let (source, cache) = self.installed(&s.id)?;
                let content = scan(&cache, source.scope, source.recursive);
                let mut items: Vec<RepoSourceItem> = content
                    .skills
                    .iter()
                    .map(|k| RepoSourceItem {
                        kind: RepoItemKind::Skill,
                        item: k.dir.clone(),
                        title: k.name.clone(),
                        description: k.description.clone(),
                    })
                    .collect();
                if !content.hooks.is_empty() {
                    items.push(RepoSourceItem {
                        kind: RepoItemKind::Hooks,
                        item: "hooks".into(),
                        title: content.hooks.join(", "),
                        description: None,
                    });
                }
                items.extend(content.instruction_items.iter().map(|i| RepoSourceItem {
                    kind: RepoItemKind::Instruction,
                    item: i.name.clone(),
                    title: i.title.clone(),
                    description: i.description.clone(),
                }));
                Some(RepoSourceOffer {
                    source_id: source.id.clone(),
                    source_name: source.name.clone(),
                    version_label: source.current_label.clone(),
                    items,
                })
            })
            .collect();
        Ok(RepoSourcesInfo {
            deployments,
            offers,
        })
    }

    fn view_of(&self, repo: &Repository, root: &Path, d: &RepoDeployment) -> RepoDeploymentView {
        let mut view = RepoDeploymentView {
            deployment: d.clone(),
            status: RepoDeploymentStatus::UpToDate,
            update: false,
            available_label: None,
            version_ignored: false,
            modified: Vec::new(),
            detail: None,
        };
        let Some((source, cache)) = self.installed(&d.key.source_id) else {
            view.status = RepoDeploymentStatus::SourceMissing;
            return view;
        };
        match still_offered(&cache, &source, d) {
            Ok(true) => {}
            Ok(false) => {
                view.status = RepoDeploymentStatus::Orphan;
                return view;
            }
            Err(e) => {
                view.status = RepoDeploymentStatus::Orphan;
                view.detail = Some(e.to_string());
                return view;
            }
        }
        // Lien ou réglage des hooks vers la source : toujours à jour (il la suit).
        let follows = matches!(d.link, Some(DeployMode::Link | DeployMode::Junction))
            || (d.key.kind == RepoItemKind::Hooks && d.mode == RepoMode::Local);
        view.update = !follows && d.version != source.current;
        if view.update {
            view.available_label = source.current_label.clone();
            view.version_ignored = d.ignored.is_some() && d.ignored == source.current;
        }
        if !present(repo, root, d) {
            view.status = RepoDeploymentStatus::Missing;
            return view;
        }
        match modified_files(root, d) {
            Ok(files) if !files.is_empty() => {
                view.modified = files;
                view.status = RepoDeploymentStatus::Modified;
            }
            Ok(_) if view.update => view.status = RepoDeploymentStatus::UpdateAvailable,
            Ok(_) => {}
            Err(e) => {
                view.status = RepoDeploymentStatus::Modified;
                view.detail = Some(e.to_string());
            }
        }
        view
    }

    /// Déploie un élément d'une source dans le dépôt.
    pub fn deploy_to_repo(&self, path: &str, input: &RepoDeployInput) -> Result<RepoSourcesInfo> {
        let op = self.lock_op()?;
        self.deploy_locked(path, input, false)?;
        drop(op);
        self.repo_sources(path)
    }

    /// Déploiement, verrou du magasin déjà pris (`by_rule` : posé par une règle).
    pub(crate) fn deploy_locked(
        &self,
        path: &str,
        input: &RepoDeployInput,
        by_rule: bool,
    ) -> Result<()> {
        let key = &input.key;
        check_combination(key, input.mode)?;
        let repo = open(path)?;
        let root = workdir(&repo)?;
        let mut manifest = read_manifest(&repo);
        if manifest.deployments.iter().any(|d| d.key == *key) {
            bail!(AlreadyExists, &key.item);
        }
        let (source, cache) = self
            .installed(&key.source_id)
            .ok_or_else(|| err!(NotFound, &key.source_id))?;
        let mut d = RepoDeployment {
            key: key.clone(),
            source_name: source.name.clone(),
            mode: input.mode,
            path: target_path(&source, key),
            link: None,
            version: source.current.clone(),
            version_label: source.current_label.clone(),
            files: BTreeMap::new(),
            ignored: None,
            by_rule,
        };
        let label = source.current_label.clone().unwrap_or_default();
        let bkey = block_key(&source, &key.item);
        match (key.kind, input.mode) {
            (RepoItemKind::Hooks, RepoMode::Local) => {
                if let Some(current) = local_hooks_path(&repo) {
                    bail!(HooksPathInUse, current);
                }
                let dir =
                    hooks_root(&cache).ok_or_else(|| err!(NoHooks, cache.to_string_lossy()))?;
                crate::hooks::link_hooks(path, &dir.to_string_lossy())?;
                d.path = local_hooks_path(&repo).unwrap_or_else(|| dir.to_string_lossy().into());
            }
            (RepoItemKind::Skill, RepoMode::Local) => {
                safe_path(&root, &d.path)?;
                let dest = root.join(&d.path);
                if dest.symlink_metadata().is_ok() {
                    bail!(ForeignPath, &d.path);
                }
                let from = skill_source_dir(&cache, &source, &key.item)
                    .ok_or_else(|| err!(NotFound, &key.item))?;
                let mode = deploy(&from, &dest, self.prefer_copy())?;
                d.link = Some(mode);
                if mode == DeployMode::Copy {
                    for rel in files_of(&dest)? {
                        let full = format!("{}/{rel}", d.path);
                        let data = fs::read(dest.join(&rel))?;
                        d.files.insert(full, hash_bytes(&data));
                    }
                }
                exclude(path, &d.path, true)?;
            }
            _ => {
                let want = wanted(&cache, &source, &d)?.ok_or_else(|| err!(NotFound, &key.item))?;
                match &want {
                    Wanted::Files(files) => {
                        // Jamais par-dessus un fichier que Gitsune n'a pas écrit.
                        if let Some(rel) = files.keys().find(|rel| read_bytes(&root, rel).is_some())
                        {
                            bail!(ForeignPath, rel);
                        }
                        if key.kind == RepoItemKind::Hooks {
                            if let Some(current) = local_hooks_path(&repo) {
                                bail!(HooksPathInUse, current);
                            }
                        }
                    }
                    Wanted::Block(_) => {
                        let text = read_bytes(&root, &d.path)
                            .map(|b| String::from_utf8_lossy(&b).into_owned())
                            .unwrap_or_default();
                        if find_blocks(&text, &d.path)?.iter().any(|b| b.key == bkey) {
                            bail!(AlreadyExists, &bkey);
                        }
                    }
                }
                d.files = write_wanted(&root, &d, &want, &bkey, &label)?;
                if key.kind == RepoItemKind::Hooks {
                    crate::hooks::link_hooks(path, &d.path)?;
                }
                if input.mode == RepoMode::Local {
                    exclude(path, &d.path, false)?;
                }
            }
        }
        log::info!(
            "source « {} » : {} « {} » déployé dans {path} ({:?}, {})",
            source.name,
            format!("{:?}", key.kind).to_lowercase(),
            key.item,
            input.mode,
            d.path
        );
        manifest.deployments.push(d);
        save_manifest(&repo, &manifest)
    }

    /// Applique les mises à jour (toutes, ou les éléments donnés). Un élément modifié dans
    /// le dépôt n'est pas touché (conflit), sauf `force` (« Prendre la nouvelle version »).
    pub fn update_repo(
        &self,
        path: &str,
        keys: Option<&[RepoDeploymentKey]>,
        force: bool,
    ) -> Result<RepoUpdateReport> {
        let _op = self.lock_op()?;
        self.update_repo_locked(path, keys, force, false)
    }

    fn update_repo_locked(
        &self,
        path: &str,
        keys: Option<&[RepoDeploymentKey]>,
        force: bool,
        local_only: bool,
    ) -> Result<RepoUpdateReport> {
        let repo = open(path)?;
        let root = workdir(&repo)?;
        let mut manifest = read_manifest(&repo);
        let mut report = RepoUpdateReport::default();
        for d in manifest.deployments.iter_mut() {
            if keys.is_some_and(|k| !k.contains(&d.key)) {
                continue;
            }
            if local_only && d.mode != RepoMode::Local {
                continue;
            }
            let follows = matches!(d.link, Some(DeployMode::Link | DeployMode::Junction))
                || (d.key.kind == RepoItemKind::Hooks && d.mode == RepoMode::Local);
            if follows {
                continue;
            }
            let Some((source, cache)) = self.installed(&d.key.source_id) else {
                continue;
            };
            if d.version == source.current && !force {
                continue;
            }
            let Some(want) = wanted(&cache, &source, d)? else {
                continue;
            };
            let modified = !modified_files(&root, d).unwrap_or_default().is_empty();
            if modified && !force {
                report.conflicts.push(d.key.clone());
                continue;
            }
            let label = source.current_label.clone().unwrap_or_default();
            // Mode forcé : les fichiers modifiés sont réécrits (l'utilisateur l'a choisi).
            let mut target = d.clone();
            if force {
                target.files.clear();
            }
            d.files = write_wanted(
                &root,
                &target,
                &want,
                &block_key(&source, &d.key.item),
                &label,
            )?;
            d.version = source.current.clone();
            d.version_label = source.current_label.clone();
            d.ignored = None;
            log::info!(
                "source « {} » : « {} » mis à jour vers {label} dans {path}",
                source.name,
                d.key.item
            );
            report.applied.push(d.key.clone());
        }
        save_manifest(&repo, &manifest)?;
        Ok(report)
    }

    /// Conflit : « Garder le mien » (le contenu actuel devient la référence, la version de la
    /// source est notée comme appliquée) ou « Prendre la nouvelle version ».
    pub fn resolve_repo(
        &self,
        path: &str,
        key: &RepoDeploymentKey,
        keep: bool,
    ) -> Result<RepoSourcesInfo> {
        if !keep {
            self.update_repo(path, Some(std::slice::from_ref(key)), true)?;
            return self.repo_sources(path);
        }
        let _op = self.lock_op()?;
        let repo = open(path)?;
        let root = workdir(&repo)?;
        let mut manifest = read_manifest(&repo);
        let d = manifest
            .deployments
            .iter_mut()
            .find(|d| d.key == *key)
            .ok_or_else(|| err!(NotFound, &key.item))?;
        if is_block(d.key.target) {
            let text = read_bytes(&root, &d.path)
                .map(|b| String::from_utf8_lossy(&b).into_owned())
                .unwrap_or_default();
            let bkey = d.files.keys().next().cloned().unwrap_or_default();
            let block = find_blocks(&text, &d.path)?
                .into_iter()
                .find(|b| b.key == bkey)
                .ok_or_else(|| err!(NotFound, &d.path))?;
            d.files
                .insert(bkey, hash_bytes(block_content(&text, &block).as_bytes()));
        } else {
            for (rel, hash) in d.files.iter_mut() {
                if let Some(data) = read_bytes(&root, rel) {
                    *hash = hash_bytes(&data);
                }
            }
        }
        if let Some((source, _)) = self.installed(&key.source_id) {
            d.version = source.current;
            d.version_label = source.current_label;
        }
        save_manifest(&repo, &manifest)?;
        drop(_op);
        self.repo_sources(path)
    }

    /// « Ignorer cette version » : plus de bandeau pour cette version de la source.
    pub fn ignore_repo_version(&self, path: &str, source_id: &str) -> Result<RepoSourcesInfo> {
        let repo = open(path)?;
        let mut manifest = read_manifest(&repo);
        let current = self.source(source_id)?.current;
        for d in manifest
            .deployments
            .iter_mut()
            .filter(|d| d.key.source_id == source_id)
        {
            d.ignored = current.clone();
        }
        save_manifest(&repo, &manifest)?;
        self.repo_sources(path)
    }

    /// Retire un déploiement : seulement ce que Gitsune a écrit et qui n'a pas été modifié
    /// (un bloc modifié : erreur, le conflit est à régler d'abord ; un fichier modifié reste
    /// en place, oublié de Gitsune).
    pub fn remove_from_repo(&self, path: &str, key: &RepoDeploymentKey) -> Result<RepoSourcesInfo> {
        let op = self.lock_op()?;
        self.remove_locked(path, key)?;
        drop(op);
        self.repo_sources(path)
    }

    /// Retrait, verrou du magasin déjà pris.
    pub(crate) fn remove_locked(&self, path: &str, key: &RepoDeploymentKey) -> Result<()> {
        let repo = open(path)?;
        let root = workdir(&repo)?;
        let mut manifest = read_manifest(&repo);
        let index = manifest
            .deployments
            .iter()
            .position(|d| d.key == *key)
            .ok_or_else(|| err!(NotFound, &key.item))?;
        let d = manifest.deployments[index].clone();
        match (d.key.kind, d.mode, d.link) {
            (RepoItemKind::Hooks, RepoMode::Local, _) => {
                if local_hooks_path(&repo).as_deref() == Some(d.path.as_str()) {
                    crate::hooks::unset_hooks_path(path)?;
                }
            }
            (_, _, Some(DeployMode::Link | DeployMode::Junction)) => {
                // Chemin lu dans le manifeste du dépôt : jamais hors de la copie de travail.
                let dest = crate::ai::safe_entry(&root, &d.path)?;
                if dest
                    .symlink_metadata()
                    .is_ok_and(|m| m.file_type().is_symlink() || cfg!(windows))
                {
                    remove_dir_all_safe(&dest)?;
                }
            }
            _ if is_block(d.key.target) => {
                if !modified_files(&root, &d)?.is_empty() {
                    bail!(LocallyModified, &d.path);
                }
                let text = read_bytes(&root, &d.path)
                    .map(|b| String::from_utf8_lossy(&b).into_owned())
                    .unwrap_or_default();
                let bkey = d.files.keys().next().cloned().unwrap_or_default();
                let out = remove_block(&text, &d.path, &bkey)?;
                write_bytes(&root, &d.path, out.as_bytes())?;
            }
            _ => {
                for (rel, hash) in &d.files {
                    if read_bytes(&root, rel).map(|b| hash_bytes(&b)).as_ref() == Some(hash) {
                        delete_file(&root, rel)?;
                    }
                }
                if d.key.kind == RepoItemKind::Hooks
                    && local_hooks_path(&repo).as_deref() == Some(d.path.as_str())
                {
                    crate::hooks::unset_hooks_path(path)?;
                }
            }
        }
        manifest.deployments.remove(index);
        save_manifest(&repo, &manifest)?;
        log::info!("« {} » retiré de {path}", d.key.item);
        Ok(())
    }

    /// Différences entre le dépôt et la version actuelle de la source (conflit, ou aperçu
    /// d'une mise à jour) : contenu de chaque fichier qui diffère, borné.
    pub fn repo_conflict(
        &self,
        path: &str,
        key: &RepoDeploymentKey,
    ) -> Result<Vec<SourceConflictFile>> {
        const MAX: usize = 512 * 1024;
        let repo = open(path)?;
        let root = workdir(&repo)?;
        let manifest = read_manifest(&repo);
        let d = manifest
            .deployments
            .iter()
            .find(|d| d.key == *key)
            .ok_or_else(|| err!(NotFound, &key.item))?;
        let (source, cache) = self
            .installed(&key.source_id)
            .ok_or_else(|| err!(NotFound, &key.source_id))?;
        let want = wanted(&cache, &source, d)?.ok_or_else(|| err!(NotFound, &key.item))?;
        let text = |data: Option<Vec<u8>>| {
            let mut s = String::from_utf8_lossy(&data.unwrap_or_default()).into_owned();
            s.truncate(MAX);
            s
        };
        let mut out = Vec::new();
        match want {
            Wanted::Files(files) => {
                // Fichiers déployés et fichiers de la nouvelle version : seuls ceux qui
                // diffèrent du dépôt (modifiés sur place ou changés dans la source).
                let rels: std::collections::BTreeSet<&String> =
                    d.files.keys().chain(files.keys()).collect();
                for rel in rels.into_iter().take(200) {
                    let local = read_bytes(&root, rel);
                    let incoming = files.get(rel).cloned();
                    if local == incoming {
                        continue;
                    }
                    out.push(SourceConflictFile {
                        local: text(local),
                        incoming: text(incoming),
                        path: rel.clone(),
                    });
                }
            }
            Wanted::Block(content) => {
                let file = text(read_bytes(&root, &d.path));
                let bkey = block_key(&source, &key.item);
                let local = find_blocks(&file, &d.path)
                    .ok()
                    .and_then(|blocks| blocks.into_iter().find(|b| b.key == bkey))
                    .map(|b| block_content(&file, &b))
                    .unwrap_or_default();
                out.push(SourceConflictFile {
                    path: d.path.clone(),
                    local,
                    incoming: content,
                });
            }
        }
        Ok(out)
    }

    /// Après une mise à jour de source : pour chaque dépôt (borné), copies locales
    /// inchangées rafraîchies d'office, et décompte des mises à jour partagées à proposer.
    pub fn refresh_repos(&self, paths: &[String]) -> Vec<RepoSourcesSummary> {
        const MAX_REPOS: usize = 50;
        let Ok(_op) = self.lock_op() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for path in paths.iter().take(MAX_REPOS) {
            let Ok(repo) = open(path) else {
                continue;
            };
            if !manifest_path(&repo).is_file() {
                continue;
            }
            let refreshed = self
                .update_repo_locked(path, None, false, true)
                .map(|r| r.applied.len())
                .unwrap_or(0);
            let Ok(root) = workdir(&repo) else {
                continue;
            };
            let manifest = read_manifest(&repo);
            let mut summary = RepoSourcesSummary {
                path: path.clone(),
                sources: Vec::new(),
                pending: 0,
                conflicts: 0,
                refreshed,
            };
            for d in &manifest.deployments {
                if !summary.sources.contains(&d.key.source_id) {
                    summary.sources.push(d.key.source_id.clone());
                }
                let view = self.view_of(&repo, &root, d);
                match view.status {
                    RepoDeploymentStatus::UpdateAvailable if !view.version_ignored => {
                        summary.pending += 1
                    }
                    RepoDeploymentStatus::Modified if view.update && !view.version_ignored => {
                        summary.conflicts += 1
                    }
                    _ => {}
                }
            }
            out.push(summary);
        }
        out
    }
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::NoCredentials;
    use crate::sources::{NewSource, SourceKind, SourcesDirs};

    #[test]
    fn blocs_inseres_mis_a_jour_retires() {
        // Fichier absent (vide) : le bloc seul.
        let t = upsert_block("", "AGENTS.md", "equipe/conv", "v1", "Règle A").unwrap();
        assert_eq!(
            t,
            "<!-- gitsune:begin equipe/conv@v1 -->\nRègle A\n<!-- gitsune:end equipe/conv -->\n"
        );
        // Texte existant : séparé par une ligne vide, texte d'origine intact.
        let base = "# Titre\n\nMes notes.";
        let t = upsert_block(base, "AGENTS.md", "equipe/conv", "v1", "Règle A\n").unwrap();
        assert!(t.starts_with("# Titre\n\nMes notes.\n\n<!-- gitsune:begin"));
        // Mise à jour : seul le bloc change.
        let t2 = upsert_block(
            &format!("{t}\nAprès.\n"),
            "AGENTS.md",
            "equipe/conv",
            "v2",
            "Règle B",
        )
        .unwrap();
        assert!(t2.contains("@v2 -->\nRègle B\n<!-- gitsune:end"));
        assert!(t2.starts_with("# Titre\n\nMes notes.\n\n"));
        assert!(t2.ends_with("\nAprès.\n"));
        // Plusieurs blocs : chacun à sa place.
        let t3 = upsert_block(&t2, "AGENTS.md", "equipe/securite", "v1", "Règle S").unwrap();
        let blocks = find_blocks(&t3, "AGENTS.md").unwrap();
        assert_eq!(blocks.len(), 2);
        assert_eq!(block_content(&t3, &blocks[0]), "Règle B");
        assert_eq!(block_content(&t3, &blocks[1]), "Règle S");
        // Retrait : le reste du texte est rendu tel quel.
        let t4 = remove_block(&t3, "AGENTS.md", "equipe/securite").unwrap();
        assert_eq!(t4, t2);
        let t5 = remove_block(&t2, "AGENTS.md", "equipe/conv").unwrap();
        assert_eq!(t5, "# Titre\n\nMes notes.\n\nAprès.\n");
    }

    #[test]
    fn blocs_crlf_et_balises_mal_formees() {
        let base = "# Titre\r\n\r\nNotes.\r\n";
        let t = upsert_block(base, "CLAUDE.md", "s/a", "v1", "Ligne 1\nLigne 2").unwrap();
        assert!(t.contains("<!-- gitsune:begin s/a@v1 -->\r\nLigne 1\r\nLigne 2\r\n"));
        assert!(
            !t.replace("\r\n", "").contains('\n'),
            "toutes les fins de ligne en CRLF"
        );
        let b = &find_blocks(&t, "CLAUDE.md").unwrap()[0];
        assert_eq!(block_content(&t, b), "Ligne 1\nLigne 2");
        // Balises mal formées : erreur, rien n'est réécrit.
        for bad in [
            "<!-- gitsune:begin s/a@v1 -->\nx\n",
            "x\n<!-- gitsune:end s/a -->\n",
            "<!-- gitsune:begin s/a@v1 -->\n<!-- gitsune:begin s/b@v1 -->\n<!-- gitsune:end s/b -->\n<!-- gitsune:end s/a -->\n",
            "<!-- gitsune:begin s/a@v1 -->\nx\n<!-- gitsune:end s/b -->\n",
        ] {
            let err = upsert_block(bad, "F.md", "s/a", "v2", "y").unwrap_err();
            assert_eq!(err.code, crate::error::ErrorCode::ManagedBlock);
        }
    }

    #[test]
    fn en_tete_retire_et_slug() {
        assert_eq!(
            strip_frontmatter("---\ntitle: T\n---\n\nCorps\n"),
            "Corps\n"
        );
        assert_eq!(strip_frontmatter("Sans en-tête"), "Sans en-tête");
        assert_eq!(source_slug("Équipe Skills!"), "equipe-skills");
        assert_eq!(source_slug("***"), "source");
    }

    /// Source « dossier » installée, et dépôt Git vide.
    struct Env {
        _tmp: tempfile::TempDir,
        store: SourcesStore,
        origin: PathBuf,
        repo: PathBuf,
        id: String,
    }

    fn env() -> Env {
        let tmp = tempfile::tempdir().unwrap();
        let origin = tmp.path().join("origin");
        let w = |rel: &str, text: &str| {
            let f = origin.join(rel);
            fs::create_dir_all(f.parent().unwrap()).unwrap();
            fs::write(f, text).unwrap();
        };
        w(
            "skills/revue/SKILL.md",
            "---\nname: revue\n---\n# Revue v1\n",
        );
        w("skills/revue/guide.md", "Guide v1\n");
        w("hooks/pre-commit", "#!/bin/sh\nexit 0\n");
        w(
            "instructions/conventions.md",
            "---\ntitle: Conventions\napplyTo: \"src/**\"\n---\n\nRègle v1\n",
        );
        let store = SourcesStore::load(SourcesDirs {
            config: tmp.path().join("config"),
            cache: tmp.path().join("cache"),
            claude_skills: tmp.path().join("home/.claude/skills"),
            copilot_skills: tmp.path().join("home/.copilot/skills"),
            agents_skills: tmp.path().join("home/.agents/skills"),
            prefer_copy: true,
        });
        let info = store
            .add(
                &NewSource {
                    kind: Some(SourceKind::Folder),
                    location: origin.to_string_lossy().into(),
                    name: Some("Équipe".into()),
                    ..Default::default()
                },
                &NoCredentials,
            )
            .unwrap();
        let id = info.sources[0].source.id.clone();
        let repo = tmp.path().join("depot");
        Repository::init(&repo).unwrap();
        Env {
            _tmp: tmp,
            store,
            origin,
            repo,
            id,
        }
    }

    impl Env {
        fn key(&self, kind: RepoItemKind, item: &str, target: RepoTarget) -> RepoDeploymentKey {
            RepoDeploymentKey {
                source_id: self.id.clone(),
                kind,
                item: item.into(),
                target,
            }
        }
        fn p(&self) -> &str {
            self.repo.to_str().unwrap()
        }
        fn deploy(&self, key: &RepoDeploymentKey, mode: RepoMode) -> Result<RepoSourcesInfo> {
            self.store.deploy_to_repo(
                self.p(),
                &RepoDeployInput {
                    key: key.clone(),
                    mode,
                },
            )
        }
        /// Nouvelle version de la source (dossier) et application dans le cache.
        fn bump(&self, rel: &str, text: &str) {
            fs::write(self.origin.join(rel), text).unwrap();
            let creds = |_: &Source| -> Box<dyn crate::remote::CredentialProvider> {
                Box::new(NoCredentials)
            };
            self.store.check(Some(&self.id), &creds).unwrap();
            self.store.update(&self.id).unwrap();
        }
        fn status(&self, key: &RepoDeploymentKey) -> RepoDeploymentStatus {
            self.store
                .repo_sources(self.p())
                .unwrap()
                .deployments
                .into_iter()
                .find(|d| d.deployment.key == *key)
                .unwrap()
                .status
        }
        fn read(&self, rel: &str) -> String {
            fs::read_to_string(self.repo.join(rel)).unwrap()
        }
    }

    #[test]
    fn plan_des_regles_ajoute_retire_et_epargne_le_manuel() {
        use crate::deploy_rules::PlanRequest;
        let e = env();
        let skill = e.key(RepoItemKind::Skill, "revue", RepoTarget::Claude);
        let block = e.key(
            RepoItemKind::Instruction,
            "conventions",
            RepoTarget::AgentsMd,
        );
        let hooks = e.key(RepoItemKind::Hooks, "hooks", RepoTarget::Hooks);
        // Hooks déployés à la main : une règle ne les retire jamais.
        e.deploy(&hooks, RepoMode::Shared).unwrap();
        let want = |keys: &[&RepoDeploymentKey]| {
            vec![PlanRequest {
                path: e.p().into(),
                wanted: keys
                    .iter()
                    .map(|k| RepoDeployInput {
                        key: (*k).clone(),
                        mode: RepoMode::Shared,
                    })
                    .collect(),
            }]
        };

        let plan = e.store.deploy_plan(&e.id, &want(&[&skill, &block, &hooks]));
        assert_eq!(plan[0].add.len(), 2);
        assert_eq!(plan[0].unchanged, 1);
        let done = e.store.apply_deploy_plan(&plan).unwrap();
        assert_eq!((done[0].added, done[0].failures.len()), (2, 0));
        assert!(e.read("AGENTS.md").contains("Règle v1"));
        // Plan refait : plus rien à faire.
        let again = e.store.deploy_plan(&e.id, &want(&[&skill, &block, &hooks]));
        assert!(again[0].add.is_empty() && again[0].remove.is_empty());

        // Tout décocher : la règle vide est gardée, pour que le plan retire ce qu'elle a posé.
        let rules = e
            .store
            .set_deploy_rule(crate::deploy_rules::DeployRule {
                source_id: e.id.clone(),
                root: e.p().into(),
                items: Vec::new(),
                skill_targets: vec![RepoTarget::Claude],
                instruction_target: RepoTarget::AgentsMd,
                mode: RepoMode::Shared,
                repos: Default::default(),
            })
            .unwrap();
        assert!(rules
            .iter()
            .any(|r| r.source_id == e.id && r.root == e.p() && r.items.is_empty()));

        // Bloc modifié dans le dépôt puis retiré de la règle : laissé en place.
        let text = e.read("AGENTS.md").replace("Règle v1", "Règle à moi");
        fs::write(e.repo.join("AGENTS.md"), text).unwrap();
        let plan = e.store.deploy_plan(&e.id, &want(&[]));
        assert_eq!(plan[0].remove, vec![skill.clone()]);
        assert_eq!(plan[0].kept.len(), 1);
        assert_eq!(plan[0].kept[0].key, block);
        e.store.apply_deploy_plan(&plan).unwrap();
        assert!(!e.repo.join(".claude/skills/revue").exists());
        assert!(e.read("AGENTS.md").contains("Règle à moi"));
        let left: Vec<_> = read_manifest(&Repository::open(&e.repo).unwrap())
            .deployments
            .into_iter()
            .map(|d| d.key)
            .collect();
        assert_eq!(left, vec![hooks, block]);

        // Dépôt introuvable : signalé, sans arrêter le plan.
        let missing = e.store.deploy_plan(
            &e.id,
            &[PlanRequest {
                path: e.repo.join("absent").to_string_lossy().into(),
                wanted: Vec::new(),
            }],
        );
        assert!(missing[0].error.is_some());
    }

    #[test]
    fn skill_partagee_mise_a_jour_et_conflit() {
        let e = env();
        let key = e.key(RepoItemKind::Skill, "revue", RepoTarget::Claude);
        let info = e.deploy(&key, RepoMode::Shared).unwrap();
        assert_eq!(info.offers[0].items.len(), 3);
        assert_eq!(e.read(".claude/skills/revue/guide.md"), "Guide v1\n");
        assert_eq!(e.status(&key), RepoDeploymentStatus::UpToDate);
        // Déjà déployée : refusé.
        assert!(e.deploy(&key, RepoMode::Shared).is_err());

        // Nouvelle version : proposée, jamais appliquée d'office aux fichiers partagés.
        e.bump("skills/revue/guide.md", "Guide v2\n");
        let summary = e.store.refresh_repos(&[e.p().to_string()]);
        assert_eq!((summary[0].pending, summary[0].refreshed), (1, 0));
        assert_eq!(e.read(".claude/skills/revue/guide.md"), "Guide v1\n");
        assert_eq!(e.status(&key), RepoDeploymentStatus::UpdateAvailable);
        let report = e.store.update_repo(e.p(), None, false).unwrap();
        assert_eq!(report.applied, vec![key.clone()]);
        assert_eq!(e.read(".claude/skills/revue/guide.md"), "Guide v2\n");

        // Modifié localement puis nouvelle version : conflit, rien d'écrasé.
        fs::write(e.repo.join(".claude/skills/revue/guide.md"), "À moi\n").unwrap();
        e.bump("skills/revue/guide.md", "Guide v3\n");
        let report = e.store.update_repo(e.p(), None, false).unwrap();
        assert_eq!(report.conflicts, vec![key.clone()]);
        assert_eq!(e.read(".claude/skills/revue/guide.md"), "À moi\n");
        let conflict = e.store.repo_conflict(e.p(), &key).unwrap();
        assert_eq!(conflict[0].local, "À moi\n");
        assert_eq!(conflict[0].incoming, "Guide v3\n");
        // « Garder le mien » : plus de conflit pour cette version.
        e.store.resolve_repo(e.p(), &key, true).unwrap();
        assert_eq!(e.status(&key), RepoDeploymentStatus::UpToDate);
        assert_eq!(e.read(".claude/skills/revue/guide.md"), "À moi\n");
        // « Prendre la nouvelle version » à la suivante.
        e.bump("skills/revue/guide.md", "Guide v4\n");
        e.store.resolve_repo(e.p(), &key, false).unwrap();
        assert_eq!(e.read(".claude/skills/revue/guide.md"), "Guide v4\n");

        // Retrait : les fichiers écrits par Gitsune disparaissent, dossiers vides compris.
        e.store.remove_from_repo(e.p(), &key).unwrap();
        assert!(!e.repo.join(".claude").exists());
    }

    #[test]
    fn skill_locale_copiee_exclue_et_rafraichie() {
        let e = env();
        let key = e.key(RepoItemKind::Skill, "revue", RepoTarget::Copilot);
        e.deploy(&key, RepoMode::Local).unwrap();
        let exclude = fs::read_to_string(e.repo.join(".git/info/exclude")).unwrap();
        assert!(exclude.contains("/.github/skills/revue/"));
        // Copie locale inchangée : suit la source d'elle-même.
        e.bump("skills/revue/guide.md", "Guide v2\n");
        let summary = e.store.refresh_repos(&[e.p().to_string()]);
        assert_eq!(summary[0].refreshed, 1);
        assert_eq!(e.read(".github/skills/revue/guide.md"), "Guide v2\n");
        // Un dossier existant que Gitsune n'a pas créé : refusé.
        let other = e.key(RepoItemKind::Skill, "revue", RepoTarget::Claude);
        fs::create_dir_all(e.repo.join(".claude/skills/revue")).unwrap();
        let err = e.deploy(&other, RepoMode::Local).unwrap_err();
        assert_eq!(err.code, crate::error::ErrorCode::ForeignPath);
    }

    #[test]
    fn bloc_gere_dans_agents_md() {
        let e = env();
        fs::write(e.repo.join("AGENTS.md"), "# Consignes\r\n\r\nÀ nous.\r\n").unwrap();
        let key = e.key(
            RepoItemKind::Instruction,
            "conventions",
            RepoTarget::AgentsMd,
        );
        // Mode local refusé pour un fichier commité.
        assert!(e.deploy(&key, RepoMode::Local).is_err());
        e.deploy(&key, RepoMode::Shared).unwrap();
        let text = e.read("AGENTS.md");
        assert!(text.starts_with(
            "# Consignes\r\n\r\nÀ nous.\r\n\r\n<!-- gitsune:begin equipe/conventions@"
        ));
        assert!(text.contains("\r\nRègle v1\r\n<!-- gitsune:end equipe/conventions -->"));

        // Mise à jour : seul le bloc change.
        e.bump("instructions/conventions.md", "Règle v2\n");
        e.store.update_repo(e.p(), None, false).unwrap();
        let text = e.read("AGENTS.md");
        assert!(text.starts_with("# Consignes\r\n\r\nÀ nous.\r\n"));
        assert!(text.contains("Règle v2"));

        // Texte autour du bloc modifié : pas un conflit ; contenu du bloc modifié : conflit.
        fs::write(
            e.repo.join("AGENTS.md"),
            format!("{text}Encore à nous.\r\n"),
        )
        .unwrap();
        assert_eq!(e.status(&key), RepoDeploymentStatus::UpToDate);
        let edited = e.read("AGENTS.md").replace("Règle v2", "Règle à moi");
        fs::write(e.repo.join("AGENTS.md"), &edited).unwrap();
        e.bump("instructions/conventions.md", "Règle v3\n");
        assert_eq!(e.status(&key), RepoDeploymentStatus::Modified);
        assert!(
            e.store
                .update_repo(e.p(), None, false)
                .unwrap()
                .conflicts
                .len()
                == 1
        );
        assert!(e.read("AGENTS.md").contains("Règle à moi"));
        let c = e.store.repo_conflict(e.p(), &key).unwrap();
        assert_eq!(
            (c[0].local.as_str(), c[0].incoming.as_str()),
            ("Règle à moi", "Règle v3")
        );
        // Retrait d'un bloc modifié : refusé ; après « Prendre », le bloc part proprement.
        assert!(e.store.remove_from_repo(e.p(), &key).is_err());
        e.store.resolve_repo(e.p(), &key, false).unwrap();
        e.store.remove_from_repo(e.p(), &key).unwrap();
        assert_eq!(
            e.read("AGENTS.md"),
            "# Consignes\r\n\r\nÀ nous.\r\nEncore à nous.\r\n"
        );
    }

    #[test]
    fn fichier_copilot_et_hooks() {
        let e = env();
        let file = e.key(
            RepoItemKind::Instruction,
            "conventions",
            RepoTarget::CopilotFile,
        );
        e.deploy(&file, RepoMode::Shared).unwrap();
        let text = e.read(".github/instructions/equipe-conventions.instructions.md");
        assert!(text.starts_with("---\napplyTo: \"src/**\"\n---\n"));
        assert!(text.contains("Règle v1"));

        // Hooks partagés : .githooks commité, core.hooksPath vers lui.
        let hooks = e.key(RepoItemKind::Hooks, "hooks", RepoTarget::Hooks);
        e.deploy(&hooks, RepoMode::Shared).unwrap();
        assert!(e.repo.join(".githooks/pre-commit").is_file());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(e.repo.join(".githooks/pre-commit"))
                .unwrap()
                .permissions()
                .mode();
            assert!(mode & 0o111 != 0);
        }
        let repo = Repository::open(&e.repo).unwrap();
        assert_eq!(local_hooks_path(&repo).as_deref(), Some(".githooks"));
        e.store.remove_from_repo(e.p(), &hooks).unwrap();
        assert_eq!(local_hooks_path(&repo), None);
        assert!(!e.repo.join(".githooks").exists());

        // Hooks locaux : core.hooksPath vers la copie de la source (rien dans le dépôt).
        e.deploy(&hooks, RepoMode::Local).unwrap();
        assert!(local_hooks_path(&repo).unwrap().ends_with("hooks"));
        assert!(!e.repo.join(".githooks").exists());
        // Un autre dossier de hooks déjà lié : refusé.
        e.store.remove_from_repo(e.p(), &hooks).unwrap();
        repo.config()
            .unwrap()
            .set_str("core.hooksPath", "outils/hooks")
            .unwrap();
        let err = e.deploy(&hooks, RepoMode::Local).unwrap_err();
        assert_eq!(err.code, crate::error::ErrorCode::HooksPathInUse);
    }
}
