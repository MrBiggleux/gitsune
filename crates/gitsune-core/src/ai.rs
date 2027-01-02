//! Assistants IA du dépôt : instructions (AGENTS.md, CLAUDE.md, Copilot…), skills, prompts,
//! agents et réglages que lisent Claude, Copilot, Codex, Cursor, Gemini ou Windsurf.
//!
//! - Un **catalogue** décrit où chaque outil cherche ses fichiers ; ajouter un outil ou un
//!   emplacement, c'est ajouter une ligne à [`CATALOGUE`].
//! - La recherche reste bon marché : chemins connus testés un à un, dossiers connus listés
//!   sans descendre (sauf les commandes Claude, bornées), instructions imbriquées trouvées
//!   dans l'index (fichiers suivis) puis par un parcours borné qui respecte le .gitignore.
//! - L'accès aux fichiers ([`read_repo_file`], [`write_repo_file`], [`delete_repo_file`]) est
//!   limité à la copie de travail : ni chemin absolu, ni `..`, ni `.git`, ni lien symbolique
//!   qui sortirait du dépôt. Ces briques servent aussi au futur déploiement de skills.

use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::Instant;

use git2::{Repository, Status};

use crate::error::Result;
use crate::repo::{open, workdir};
use crate::types::{AiFile, AiFileState, AiFiles, AiKind, AiTool};

/// Taille maximale d'un fichier ouvert dans l'éditeur.
pub const MAX_READ: u64 = 1024 * 1024;
/// Profondeur et nombre d'éléments du parcours des instructions imbriquées non suivies.
const NESTED_DEPTH: usize = 6;
const NESTED_BUDGET: usize = 10_000;
/// Fichiers comptés au plus dans le dossier d'une skill, et commandes Claude au plus.
const SKILL_FILES_BUDGET: usize = 500;
const COMMANDS_BUDGET: usize = 500;
/// Octets lus pour l'en-tête YAML.
const FRONTMATTER_BYTES: usize = 16 * 1024;

use AiTool::*;

/// Emplacement d'une famille de fichiers.
#[derive(Debug, Clone, Copy)]
pub enum Pattern {
    /// Fichier à un chemin précis.
    File(&'static str),
    /// Fichiers d'un dossier se terminant par `suffix` (`recursive` : sous-dossiers compris).
    Dir {
        dir: &'static str,
        suffix: &'static str,
        recursive: bool,
    },
    /// Une skill par sous-dossier : `<dir>/<nom>/SKILL.md`.
    Skills(&'static str),
    /// Fichier de ce nom dans n'importe quel sous-dossier (instructions imbriquées).
    Nested(&'static str),
}

/// Ligne du catalogue : où chercher, ce que c'est, qui le lit.
#[derive(Debug, Clone, Copy)]
pub struct Entry {
    pub pattern: Pattern,
    pub kind: AiKind,
    pub tools: &'static [AiTool],
    /// Propre au poste (ne pas partager).
    pub local: bool,
}

const fn entry(pattern: Pattern, kind: AiKind, tools: &'static [AiTool]) -> Entry {
    Entry {
        pattern,
        kind,
        tools,
        local: false,
    }
}

const fn local(pattern: Pattern, kind: AiKind, tools: &'static [AiTool]) -> Entry {
    Entry {
        pattern,
        kind,
        tools,
        local: true,
    }
}

const fn dir(dir: &'static str, suffix: &'static str) -> Pattern {
    Pattern::Dir {
        dir,
        suffix,
        recursive: false,
    }
}

/// AGENTS.md : format commun lu par Codex, Copilot (agent et VS Code) et Cursor.
const AGENTS_READERS: &[AiTool] = &[Codex, Copilot, Cursor];

/// Où chaque assistant cherche ses fichiers.
pub const CATALOGUE: &[Entry] = &[
    // Instructions
    entry(
        Pattern::File("AGENTS.md"),
        AiKind::Instructions,
        AGENTS_READERS,
    ),
    entry(
        Pattern::Nested("AGENTS.md"),
        AiKind::Instructions,
        AGENTS_READERS,
    ),
    entry(Pattern::File("CLAUDE.md"), AiKind::Instructions, &[Claude]),
    entry(
        Pattern::File(".claude/CLAUDE.md"),
        AiKind::Instructions,
        &[Claude],
    ),
    local(
        Pattern::File("CLAUDE.local.md"),
        AiKind::Instructions,
        &[Claude],
    ),
    entry(
        Pattern::Nested("CLAUDE.md"),
        AiKind::Instructions,
        &[Claude],
    ),
    entry(
        Pattern::File(".github/copilot-instructions.md"),
        AiKind::Instructions,
        &[Copilot],
    ),
    entry(
        dir(".github/instructions", ".instructions.md"),
        AiKind::Instructions,
        &[Copilot],
    ),
    entry(Pattern::File("GEMINI.md"), AiKind::Instructions, &[Gemini]),
    entry(
        Pattern::Nested("GEMINI.md"),
        AiKind::Instructions,
        &[Gemini],
    ),
    entry(
        dir(".cursor/rules", ".mdc"),
        AiKind::Instructions,
        &[Cursor],
    ),
    entry(
        Pattern::File(".cursorrules"),
        AiKind::Instructions,
        &[Cursor],
    ),
    entry(
        dir(".windsurf/rules", ".md"),
        AiKind::Instructions,
        &[Windsurf],
    ),
    entry(
        Pattern::File(".windsurfrules"),
        AiKind::Instructions,
        &[Windsurf],
    ),
    // Skills
    entry(Pattern::Skills(".claude/skills"), AiKind::Skill, &[Claude]),
    entry(Pattern::Skills(".github/skills"), AiKind::Skill, &[Copilot]),
    // Prompts et commandes
    entry(
        dir(".github/prompts", ".prompt.md"),
        AiKind::Prompt,
        &[Copilot],
    ),
    entry(
        Pattern::Dir {
            dir: ".claude/commands",
            suffix: ".md",
            recursive: true,
        },
        AiKind::Prompt,
        &[Claude],
    ),
    // Agents
    entry(
        dir(".github/agents", ".agent.md"),
        AiKind::Agent,
        &[Copilot],
    ),
    entry(
        dir(".github/chatmodes", ".chatmode.md"),
        AiKind::Agent,
        &[Copilot],
    ),
    entry(dir(".claude/agents", ".md"), AiKind::Agent, &[Claude]),
    // Réglages
    entry(
        Pattern::File(".claude/settings.json"),
        AiKind::Settings,
        &[Claude],
    ),
    local(
        Pattern::File(".claude/settings.local.json"),
        AiKind::Settings,
        &[Claude],
    ),
    entry(Pattern::File(".mcp.json"), AiKind::Settings, &[Claude]),
];

/* ── En-tête YAML ─────────────────────────────────────────────────────────── */

/// Champs utiles de l'en-tête YAML (`---` … `---`) d'un fichier Markdown.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Frontmatter {
    pub name: Option<String>,
    pub description: Option<String>,
    /// `applyTo` (Copilot) ou `globs` (Cursor).
    pub apply_to: Option<String>,
    /// `allowed-tools` d'une skill Claude Code : outils utilisables sans demander.
    pub allowed_tools: Option<String>,
}

/// Lit l'en-tête YAML : paires `clé: valeur` de premier niveau, guillemets retirés, valeurs
/// sur plusieurs lignes (`>`, `|` ou lignes indentées) jointes par une espace. Volontairement
/// simple : ces en-têtes ne contiennent que quelques champs textuels.
pub fn parse_frontmatter(text: &str) -> Frontmatter {
    let mut out = Frontmatter::default();
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines = text.lines();
    if lines.next().map(str::trim_end) != Some("---") {
        return out;
    }
    let mut current: Option<(String, String)> = None;
    let mut fields: Vec<(String, String)> = Vec::new();
    for line in lines {
        if line.trim_end() == "---" {
            break;
        }
        let indented = line.starts_with(' ') || line.starts_with('\t');
        if indented || line.trim().is_empty() {
            if let Some((_, value)) = current.as_mut() {
                let part = line.trim();
                if !part.is_empty() {
                    if !value.is_empty() {
                        value.push(' ');
                    }
                    value.push_str(part.trim_start_matches("- "));
                }
            }
            continue;
        }
        if let Some((key, value)) = line.split_once(':') {
            fields.extend(current.take());
            let value = value.trim();
            let value = if matches!(value, ">" | "|" | ">-" | "|-") {
                ""
            } else {
                value
            };
            current = Some((key.trim().to_string(), value.to_string()));
        }
    }
    fields.extend(current);
    for (key, value) in fields {
        let value = unquote(&value);
        if value.is_empty() {
            continue;
        }
        match key.as_str() {
            "name" => out.name = Some(value),
            // Fragments d'instructions des sources partagées : `title` à défaut de `name`.
            "title" if out.name.is_none() => out.name = Some(value),
            "description" => out.description = Some(value),
            "applyTo" | "globs" | "paths" => out.apply_to = Some(value),
            "allowed-tools" | "allowedTools" | "tools" => out.allowed_tools = Some(value),
            _ => {}
        }
    }
    out
}

fn unquote(value: &str) -> String {
    let v = value.trim();
    let v = v
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .or_else(|| v.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))
        .unwrap_or(v);
    // Liste YAML sur une ligne : `["a", "b"]`.
    let v = v
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .map(|inner| {
            inner
                .split(',')
                .map(|p| p.trim().trim_matches(['"', '\'']))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_else(|| v.to_string());
    v.trim().to_string()
}

/// Début du fichier (assez pour l'en-tête), sans tout lire.
fn head(file: &Path) -> String {
    let mut buf = Vec::new();
    if let Ok(f) = fs::File::open(file) {
        let _ = f.take(FRONTMATTER_BYTES as u64).read_to_end(&mut buf);
    }
    String::from_utf8_lossy(&buf).into_owned()
}

/* ── Recherche ────────────────────────────────────────────────────────────── */

/// Fichier trouvé, avant l'état Git et l'en-tête.
struct Found {
    rel: String,
    entry: &'static Entry,
    extra_files: usize,
}

/// Fichiers d'assistants IA du dépôt.
pub fn ai_files(path: &str) -> Result<AiFiles> {
    let start = Instant::now();
    let repo = open(path)?;
    let root = workdir(&repo)?;
    let mut found: Vec<Found> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut truncated = false;

    // Index chargé une fois : instructions imbriquées suivies et état Git des fichiers.
    let index = repo.index().ok();
    let head = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    let nested: Vec<&'static Entry> = CATALOGUE
        .iter()
        .filter(|e| matches!(e.pattern, Pattern::Nested(_)))
        .collect();
    for entry in CATALOGUE {
        match entry.pattern {
            Pattern::File(rel) => {
                if root.join(rel).is_file() {
                    push(&mut found, &mut seen, rel.to_string(), entry, 0);
                }
            }
            Pattern::Dir {
                dir,
                suffix,
                recursive,
            } => {
                let mut budget = COMMANDS_BUDGET;
                list_dir(&root, dir, suffix, recursive, &mut budget, &mut |rel| {
                    push(&mut found, &mut seen, rel, entry, 0)
                });
            }
            Pattern::Skills(dir) => {
                let Ok(items) = fs::read_dir(root.join(dir)) else {
                    continue;
                };
                for item in items.flatten() {
                    let skill = item.path();
                    let file = skill.join("SKILL.md");
                    if !skill.is_dir() || !file.is_file() {
                        continue;
                    }
                    let name = item.file_name().to_string_lossy().into_owned();
                    let extra = count_files(&skill, SKILL_FILES_BUDGET).saturating_sub(1);
                    push(
                        &mut found,
                        &mut seen,
                        format!("{dir}/{name}/SKILL.md"),
                        entry,
                        extra,
                    );
                }
            }
            Pattern::Nested(_) => {}
        }
    }

    // Instructions imbriquées : suivies (index), puis non suivies (parcours borné).
    if !nested.is_empty() {
        let names: Vec<&str> = nested
            .iter()
            .filter_map(|e| match e.pattern {
                Pattern::Nested(name) => Some(name),
                _ => None,
            })
            .collect();
        let entry_for = |file: &str| {
            nested
                .iter()
                .find(|e| matches!(e.pattern, Pattern::Nested(n) if n == file))
                .copied()
        };
        if let Some(index) = index.as_ref() {
            for item in index.iter() {
                let rel = String::from_utf8_lossy(&item.path).into_owned();
                let Some((parent, file)) = rel.rsplit_once('/') else {
                    continue;
                };
                // `.claude/CLAUDE.md` est une instruction racine, déjà au catalogue.
                if parent.starts_with('.') && !parent.contains('/') {
                    continue;
                }
                if let Some(entry) = entry_for(file) {
                    push(&mut found, &mut seen, rel.clone(), entry, 0);
                }
            }
        }
        truncated = walk_nested(&root, &names, &mut |rel, file| {
            if let Some(entry) = entry_for(file) {
                push(&mut found, &mut seen, rel, entry, 0);
            }
        });
    }

    let git = GitState {
        repo: &repo,
        index: index.as_ref(),
        head: head.as_ref(),
    };
    let mut files: Vec<AiFile> = found
        .into_iter()
        .map(|f| describe(&git, &root, f))
        .collect();
    files.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| order(a).cmp(&order(b))));
    Ok(AiFiles {
        files,
        truncated,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

/// Racine d'abord, fichiers propres au poste ensuite, puis par chemin.
fn order(file: &AiFile) -> (usize, bool, String) {
    (
        file.path.matches('/').count(),
        file.local,
        file.path.to_lowercase(),
    )
}

fn push(
    found: &mut Vec<Found>,
    seen: &mut HashSet<String>,
    rel: String,
    entry: &'static Entry,
    extra_files: usize,
) {
    if seen.insert(rel.clone()) {
        found.push(Found {
            rel,
            entry,
            extra_files,
        });
    }
}

/// Fichiers de `dir` finissant par `suffix` (chemins relatifs à la racine).
fn list_dir(
    root: &Path,
    dir: &str,
    suffix: &str,
    recursive: bool,
    budget: &mut usize,
    out: &mut dyn FnMut(String),
) {
    let Ok(items) = fs::read_dir(root.join(dir)) else {
        return;
    };
    let mut items: Vec<_> = items.flatten().collect();
    items.sort_by_key(|i| i.file_name());
    for item in items {
        if *budget == 0 {
            return;
        }
        let name = item.file_name().to_string_lossy().into_owned();
        let rel = format!("{dir}/{name}");
        let Ok(kind) = item.file_type() else {
            continue;
        };
        if kind.is_dir() {
            if recursive {
                list_dir(root, &rel, suffix, true, budget, out);
            }
        } else if name.to_lowercase().ends_with(suffix) {
            *budget -= 1;
            out(rel);
        }
    }
}

/// Nombre de fichiers d'un dossier (sous-dossiers compris), borné.
fn count_files(dir: &Path, budget: usize) -> usize {
    let mut count = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(items) = fs::read_dir(&current) else {
            continue;
        };
        for item in items.flatten() {
            if count >= budget {
                return count;
            }
            match item.file_type() {
                Ok(t) if t.is_dir() => stack.push(item.path()),
                Ok(_) => count += 1,
                Err(_) => {}
            }
        }
    }
    count
}

/// Parcours borné (profondeur, nombre d'éléments) qui respecte le .gitignore, à la
/// recherche des fichiers `names` hors de la racine. Renvoie `true` si la limite a coupé
/// le parcours.
fn walk_nested(root: &Path, names: &[&str], out: &mut dyn FnMut(String, &str)) -> bool {
    let walker = ignore::WalkBuilder::new(root)
        .max_depth(Some(NESTED_DEPTH))
        .hidden(true)
        .parents(false)
        .git_global(false)
        .require_git(false)
        .build();
    let mut visited = 0usize;
    for item in walker.flatten() {
        visited += 1;
        if visited > NESTED_BUDGET {
            return true;
        }
        if item.depth() < 2 || !item.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let file = item.file_name().to_string_lossy();
        if let Some(name) = names.iter().find(|n| **n == file) {
            if let Ok(rel) = item.path().strip_prefix(root) {
                out(rel_string(rel), name);
            }
        }
    }
    false
}

fn rel_string(rel: &Path) -> String {
    rel.components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

fn describe(git: &GitState, root: &Path, found: Found) -> AiFile {
    let file = root.join(&found.rel);
    let size = fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
    let is_markdown = {
        let lower = found.rel.to_lowercase();
        lower.ends_with(".md") || lower.ends_with(".mdc")
    };
    let mut fm = if is_markdown {
        parse_frontmatter(&head(&file))
    } else {
        Frontmatter::default()
    };
    if found.entry.kind == AiKind::Skill && fm.name.is_none() {
        fm.name = Path::new(&found.rel)
            .parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned());
    }
    let scope = match found.entry.pattern {
        Pattern::Nested(_) => found.rel.rsplit_once('/').map(|(dir, _)| dir.to_string()),
        _ => None,
    };
    AiFile {
        path: found.rel.clone(),
        kind: found.entry.kind,
        tools: found.entry.tools.to_vec(),
        name: fm.name,
        description: fm.description,
        apply_to: fm.apply_to,
        scope,
        size,
        state: git.state_of(root, &found.rel),
        local: found.entry.local,
        extra_files: found.extra_files,
    }
}

/// Index et arbre de HEAD déjà chargés : l'état d'un fichier se lit sans relancer un
/// `status` par fichier (qui coûte quelques millisecondes chacun sur un gros dépôt).
struct GitState<'r> {
    repo: &'r Repository,
    index: Option<&'r git2::Index>,
    head: Option<&'r git2::Tree<'r>>,
}

impl GitState<'_> {
    fn state_of(&self, root: &Path, rel: &str) -> AiFileState {
        let Some(index) = self.index else {
            return self.slow_state(rel);
        };
        let Some(entry) = index.get_path(Path::new(rel), 0) else {
            return match self.repo.is_path_ignored(Path::new(rel)) {
                Ok(true) => AiFileState::Ignored,
                _ => AiFileState::Untracked,
            };
        };
        let in_head = self
            .head
            .and_then(|tree| tree.get_path(Path::new(rel)).ok())
            .map(|e| e.id());
        match in_head {
            None => return AiFileState::Added,
            Some(id) if id != entry.id => return AiFileState::Modified,
            Some(_) => {}
        }
        // Copie de travail : taille et date identiques à l'index, inchangé ; sinon `status`
        // tranche (filtres de fin de ligne, simple changement de date…).
        let unchanged = fs::metadata(root.join(rel)).is_ok_and(|meta| {
            meta.len() == u64::from(entry.file_size) && same_mtime(&meta, entry.mtime)
        });
        if unchanged {
            AiFileState::Tracked
        } else {
            self.slow_state(rel)
        }
    }

    fn slow_state(&self, rel: &str) -> AiFileState {
        let Ok(status) = self.repo.status_file(Path::new(rel)) else {
            return AiFileState::Untracked;
        };
        if status.contains(Status::IGNORED) {
            AiFileState::Ignored
        } else if status.contains(Status::WT_NEW) {
            AiFileState::Untracked
        } else if status.contains(Status::INDEX_NEW) {
            AiFileState::Added
        } else if status.intersects(
            Status::WT_MODIFIED
                | Status::INDEX_MODIFIED
                | Status::WT_RENAMED
                | Status::INDEX_RENAMED
                | Status::WT_TYPECHANGE
                | Status::INDEX_TYPECHANGE,
        ) {
            AiFileState::Modified
        } else {
            AiFileState::Tracked
        }
    }
}

fn same_mtime(meta: &fs::Metadata, time: git2::IndexTime) -> bool {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .is_some_and(|d| {
            d.as_secs() == u64::from(time.seconds() as u32)
                && d.subsec_nanos() == time.nanoseconds()
        })
}

/// Outils qui lisent un fichier à ce chemin (pour un fichier qu'on va créer).
pub fn tools_for(rel: &str) -> BTreeSet<AiTool> {
    let mut tools = BTreeSet::new();
    for entry in CATALOGUE {
        let hit = match entry.pattern {
            Pattern::File(p) => p == rel,
            Pattern::Dir {
                dir,
                suffix,
                recursive,
            } => rel
                .strip_prefix(dir)
                .and_then(|r| r.strip_prefix('/'))
                .is_some_and(|r| {
                    r.to_lowercase().ends_with(suffix) && (recursive || !r.contains('/'))
                }),
            Pattern::Skills(dir) => rel
                .strip_prefix(dir)
                .and_then(|r| r.strip_prefix('/'))
                .and_then(|r| r.strip_suffix("/SKILL.md"))
                .is_some_and(|name| !name.is_empty() && !name.contains('/')),
            Pattern::Nested(name) => rel.ends_with(&format!("/{name}")),
        };
        if hit {
            tools.extend(entry.tools.iter().copied());
        }
    }
    tools
}

/* ── Accès aux fichiers du dépôt ──────────────────────────────────────────── */

/// Chemin sûr d'un fichier de la copie de travail : relatif, sans `..`, hors de `.git`, et
/// qui ne sort pas du dépôt par un lien symbolique (le plus profond dossier existant est
/// résolu). Les séparateurs `\` sont acceptés (Windows).
pub fn safe_path(root: &Path, rel: &str) -> Result<PathBuf> {
    let unsafe_path = || err!(UnsafePath, rel);
    let normalized = rel.trim().replace('\\', "/");
    let rel_path = Path::new(&normalized);
    if normalized.is_empty()
        || normalized.starts_with('/')
        || normalized.contains(':')
        || rel_path.is_absolute()
    {
        return Err(unsafe_path());
    }
    let mut clean = PathBuf::new();
    for part in rel_path.components() {
        match part {
            Component::Normal(name) => {
                if name.to_string_lossy().eq_ignore_ascii_case(".git") {
                    return Err(unsafe_path());
                }
                clean.push(name);
            }
            Component::CurDir => {}
            _ => return Err(unsafe_path()),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(unsafe_path());
    }
    let target = root.join(&clean);
    let canon_root = root.canonicalize().map_err(|_| unsafe_path())?;
    // Le chemin existant le plus profond (le fichier lui-même, sinon un dossier parent).
    let mut existing = target.as_path();
    while !existing.exists() && existing.symlink_metadata().is_err() {
        match existing.parent() {
            Some(parent) => existing = parent,
            None => return Err(unsafe_path()),
        }
    }
    let resolved = existing.canonicalize().map_err(|_| unsafe_path())?;
    if !resolved.starts_with(&canon_root) || resolved.starts_with(canon_root.join(".git")) {
        return Err(unsafe_path());
    }
    Ok(target)
}

/// Comme `safe_path`, pour un élément à supprimer : son dossier ne sort pas du dépôt, mais
/// l'élément lui-même n'est pas suivi s'il est un lien (un lien se retire où qu'il pointe).
pub fn safe_entry(root: &Path, rel: &str) -> Result<PathBuf> {
    let normalized = rel.trim().replace('\\', "/");
    let trimmed = normalized.trim_end_matches('/');
    match trimmed.rsplit_once('/') {
        // Le dossier parent passe par `safe_path` (relatif, sans `..`, hors de `.git`, liens
        // résolus) ; le nom seul est vérifié ensuite.
        Some((parent, name)) => {
            let dir = safe_path(root, parent)?;
            if !plain_name(name) {
                bail!(UnsafePath, rel);
            }
            Ok(dir.join(name))
        }
        None if plain_name(trimmed) => Ok(root.join(trimmed)),
        None => bail!(UnsafePath, rel),
    }
}

/// Nom d'un seul élément : ni vide, ni `.`, ni `..`, ni `.git`, sans séparateur ni lecteur.
fn plain_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.eq_ignore_ascii_case(".git")
        && !name.contains(['/', '\\', ':'])
}

fn root_of(path: &str) -> Result<PathBuf> {
    let repo = open(path)?;
    workdir(&repo)
}

/// Fichiers suivis (index) dont le nom finit par `suffix`, casse ignorée (`.svg` pour
/// l'icône d'un dépôt) : triés, `limit` au plus. Une lecture de l'index, sans le disque.
pub fn tracked_files_with(path: &str, suffix: &str, limit: usize) -> Result<Vec<String>> {
    let repo = open(path)?;
    let index = repo.index()?;
    let suffix = suffix.to_ascii_lowercase();
    let mut files: Vec<String> = index
        .iter()
        .filter_map(|entry| String::from_utf8(entry.path).ok())
        .filter(|file| file.to_ascii_lowercase().ends_with(&suffix))
        .take(limit)
        .collect();
    files.sort();
    Ok(files)
}

/// Contenu texte d'un fichier du dépôt (vide s'il n'existe pas).
pub fn read_repo_file(path: &str, rel: &str) -> Result<String> {
    let file = safe_path(&root_of(path)?, rel)?;
    let meta = match fs::metadata(&file) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(String::new()),
        Err(e) => return Err(e.into()),
    };
    if meta.is_dir() {
        bail!(UnsafePath, rel);
    }
    if meta.len() > MAX_READ {
        bail!(FileTooLarge, rel);
    }
    String::from_utf8(fs::read(&file)?).map_err(|_| err!(NotText, rel))
}

/// Écrit un fichier du dépôt (dossiers créés au besoin). Aucun commit n'est fait.
pub fn write_repo_file(path: &str, rel: &str, content: &str) -> Result<()> {
    let root = root_of(path)?;
    let file = safe_path(&root, rel)?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    // Vérifié de nouveau une fois les dossiers créés (un lien posé entre-temps).
    let file = safe_path(&root, rel)?;
    if file.is_dir() {
        bail!(UnsafePath, rel);
    }
    fs::write(file, content)?;
    Ok(())
}

/// Supprime un fichier du dépôt, puis les dossiers parents devenus vides (jusqu'à la racine,
/// exclue). Sans commit : la suppression apparaît dans les modifications.
pub fn delete_repo_file(path: &str, rel: &str) -> Result<()> {
    let root = root_of(path)?;
    let file = safe_path(&root, rel)?;
    if file.is_dir() {
        bail!(UnsafePath, rel);
    }
    match fs::remove_file(&file) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e.into()),
    }
    let mut dir = file.parent();
    while let Some(current) = dir {
        if current == root || !current.starts_with(&root) {
            break;
        }
        if fs::remove_dir(current).is_err() {
            break;
        }
        dir = current.parent();
    }
    Ok(())
}
