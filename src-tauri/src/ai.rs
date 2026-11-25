//! Aides IA : consignes des messages de commit, explications, revues, conflits, fichiers
//! d'assistant et hooks, envoyées au modèle choisi dans Réglages › IA.
//!
//! Le transport vient du kit du Bestiaire (`bestiaire-ai`, docs/ARCHITECTURE.md) : Claude,
//! OpenAI et Gemini en HTTP direct, GitHub Copilot par sa CLI, modèle local et point d'accès
//! compatible OpenAI, réponse en flux annulable, clés au trousseau (`ai:<fournisseur>`, jamais
//! envoyées à l'interface). Ce module ne garde que les consignes propres à Gitsune ; les
//! commandes Tauri (`commands.rs`) passent par le service `bestiaire_ai::Ai`.
//!
//! Seul ce que l'utilisateur demande est envoyé (diff indexé, derniers résumés de commit…).

use bestiaire_ai::{Effort, Prompt, Target};
use serde::Deserialize;

/* ── Message de commit ───────────────────────────────────────────────────── */

/// Convention des messages du dépôt (Conventional Commits), telle que l'interface l'applique.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Convention {
    pub types: Vec<String>,
    #[serde(default)]
    pub scopes: Vec<String>,
}

/// Ce que l'interface sait du dépôt et de l'utilisateur pour rédiger le message.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitMessageRequest {
    pub path: String,
    /// Fournisseur, modèle et adresse (modèle local, point d'accès compatible OpenAI).
    #[serde(flatten)]
    pub target: Target,
    /// Langue de l'interface (« français »…), à défaut de commits existants.
    pub language: String,
    pub convention: Option<Convention>,
    pub max_summary: usize,
}

/// Consigne et message pour rédiger un message de commit.
pub fn commit_message_prompt(
    request: &CommitMessageRequest,
    recent: &[String],
    patch: &gitsune_core::assist::PatchText,
) -> Prompt {
    let style = match &request.convention {
        Some(c) => {
            let scopes = if c.scopes.is_empty() {
                "a short scope of your choice, optional".to_string()
            } else {
                format!("one of {} (optional)", c.scopes.join(", "))
            };
            format!(
                "Follow Conventional Commits: `type(scope): description`. Type: one of {}. \
                 Scope: {scopes}.",
                c.types.join(", ")
            )
        }
        None => "Match the style of the recent commit subjects.".to_string(),
    };
    let system = format!(
        "You write the Git commit message for the changes a developer is about to commit.\n\
         Rules:\n\
         - Reply with the commit message only: a summary line, then, if useful, a blank line \
         and a body. No preamble, no code fence, no quotes.\n\
         - Summary: imperative mood, at most {max} characters, no final period.\n\
         - {style}\n\
         - Body only when the change needs explaining (why, notable consequences), wrapped at \
         72 columns; `-` bullets allowed.\n\
         - Language: the language of the recent commit subjects; if there are none, {language}.\n\
         - Describe only what the diff shows: no invented motivation, issue number or file. \
         Lines `--- path : +N -M` only give a file's line counts (content left out).",
        max = request.max_summary,
        language = request.language,
    );
    let mut user = String::new();
    if !recent.is_empty() {
        user.push_str("Recent commit subjects:\n");
        for subject in recent {
            user.push_str(&format!("- {subject}\n"));
        }
        user.push('\n');
    }
    user.push_str(&format!(
        "Staged changes ({} files):\n<diff>\n{}</diff>",
        patch.files, patch.text
    ));
    Prompt::new(system, user)
        .max_tokens(4000)
        .effort(Effort::Low)
}

/* ── Explication d'un commit ─────────────────────────────────────────────── */

/// Demande commune aux aides qui ne portent que sur un dépôt (et un commit) : modèle et
/// langue de la réponse.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoRequest {
    pub path: String,
    /// Fournisseur, modèle et adresse (modèle local, point d'accès compatible OpenAI).
    #[serde(flatten)]
    pub target: Target,
    /// Langue de la réponse, en toutes lettres et en anglais (« French »).
    pub language: String,
    /// Commit concerné (explication) ; ignoré pour la revue du diff indexé.
    #[serde(default)]
    pub commit: Option<String>,
    /// Branche à expliquer, et sa base de comparaison (branche principale…).
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
}

/// Consigne et message pour expliquer un commit.
pub fn explain_commit_prompt(
    request: &RepoRequest,
    commit: &gitsune_core::assist::CommitPatch,
) -> Prompt {
    let system = format!(
        "You explain a Git commit to a developer who is reading the history.\n\
         Rules:\n\
         - Answer in {language}, in Markdown, without preamble or title.\n\
         - Start with one or two sentences: what the commit does and why, as far as the \
         message and the diff show it.\n\
         - Then a short `-` list of the notable changes, grouped by area, with file names in \
         backticks. Skip trivial details.\n\
         - End with a line about risks or things to check only if there is something \
         concrete (behaviour change, migration, removed API…).\n\
         - Stay factual: no invented motivation, issue or file. Lines `--- path : +N -M` only \
         give a file's line counts (content left out).",
        language = request.language,
    );
    let kind = if commit.merge {
        "Merge commit (diff against its first parent: what the merge brought in)"
    } else {
        "Commit"
    };
    let user = format!(
        "{kind} message:\n<message>\n{}\n</message>\n\nChanges ({} files):\n<diff>\n{}</diff>",
        commit.message, commit.patch.files, commit.patch.text
    );
    Prompt::new(system, user)
        .max_tokens(4000)
        .effort(Effort::Low)
}

/* ── Explication d'une branche ───────────────────────────────────────────── */

/// Consigne et message pour expliquer ce qui se passe sur une branche.
pub fn explain_branch_prompt(
    request: &RepoRequest,
    context: &gitsune_core::assist::BranchContext,
) -> Prompt {
    let system = format!(
        "You explain a Git branch to a developer who wants to know what is going on there.\n\
         Rules:\n\
         - Answer in {language}, in Markdown, without preamble or title.\n\
         - Start with two or three sentences: the purpose of the branch and where it stands, \
         as far as the commits and the diff show it.\n\
         - Then a `###` section of the main changes, grouped by theme, with file names in \
         backticks; then a short section on the state of the branch (commits ahead and \
         behind its base, authors, last activity) only with the facts given.\n\
         - End with what to check before merging (risky changes, missing tests, likely \
         conflicts with the base if it moved on) only when there is something concrete.\n\
         - Stay factual: no invented intent, issue or file. Lines `--- path : +N -M` only \
         give a file's line counts (content left out).",
        language = request.language,
    );
    let mut user = match &context.base {
        Some(base) => format!(
            "Branch `{}` compared to `{base}`: {} commits ahead, {} behind.\n",
            context.branch, context.ahead, context.behind
        ),
        None => format!(
            "Branch `{}` (no base to compare with: its latest commits).\n",
            context.branch
        ),
    };
    user.push_str("\nCommits (newest first):\n");
    for line in &context.commits {
        user.push_str(&format!("- {line}\n"));
    }
    if context.more_commits > 0 {
        user.push_str(&format!("- … and {} older commits\n", context.more_commits));
    }
    if !context.patch.text.is_empty() {
        user.push_str(&format!(
            "\nChanges since the common ancestor ({} files):\n<diff>\n{}</diff>",
            context.patch.files, context.patch.text
        ));
    }
    Prompt::new(system, user)
        .max_tokens(6000)
        .effort(Effort::Medium)
}

/* ── Revue avant commit ──────────────────────────────────────────────────── */

/// Consigne et message pour relire le diff indexé avant de le commiter.
pub fn review_prompt(request: &RepoRequest, patch: &gitsune_core::assist::PatchText) -> Prompt {
    let system = format!(
        "You review the changes a developer is about to commit, like a careful senior \
         colleague.\n\
         Rules:\n\
         - Answer in {language}, in Markdown, without preamble or title.\n\
         - Report only real problems, most serious first: bugs and logic errors, security \
         issues (secrets, tokens, injections), leftovers (debug output, commented-out code, \
         temporary files), missing error handling, inconsistencies with the surrounding code.\n\
         - One `-` item per finding: a bold severity word (blocking, to check, suggestion — \
         translated), the location as `path:line` when the diff gives it, then the problem and \
         the fix in one or two sentences.\n\
         - No praise, no summary of the changes, no style nitpicks a formatter would fix.\n\
         - If nothing deserves attention, say so in one sentence.\n\
         - Lines `--- path : +N -M` only give a file's line counts (content left out): do not \
         guess their content.",
        language = request.language,
    );
    let user = format!(
        "Staged changes ({} files):\n<diff>\n{}</diff>",
        patch.files, patch.text
    );
    Prompt::new(system, user)
        .max_tokens(8000)
        .effort(Effort::Medium)
}

/* ── Revue d'une pull request ────────────────────────────────────────────── */

/// Fichier de la PR envoyé à l'IA : son patch unifié tel que l'hébergeur le donne.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewFile {
    pub path: String,
    #[serde(default)]
    pub patch: Option<String>,
    #[serde(default)]
    pub additions: u64,
    #[serde(default)]
    pub deletions: u64,
}

/// Revue d'une PR par l'IA : titre, description et fichiers modifiés.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewRequest {
    /// Fournisseur, modèle et adresse (modèle local, point d'accès compatible OpenAI).
    #[serde(flatten)]
    pub target: Target,
    pub language: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub files: Vec<PrReviewFile>,
}

/// Patch annoté de ses numéros de ligne, pour que les remarques visent la bonne ligne :
/// `R12 +` ligne ajoutée (nouvelle ligne 12), `L7 -` ligne supprimée (ancienne ligne 7),
/// `R13  ` contexte (repéré dans la nouvelle version). Les en-têtes `@@` sont gardés.
pub fn annotate_patch(patch: &str) -> String {
    let mut out = String::with_capacity(patch.len() + patch.len() / 4);
    let (mut old, mut new) = (0u64, 0u64);
    for line in patch.lines() {
        if let Some(rest) = line.strip_prefix("@@") {
            // @@ -a,b +c,d @@
            let mut parts = rest.split_whitespace();
            let start = |p: Option<&str>, sign: char| {
                p.and_then(|p| p.strip_prefix(sign))
                    .and_then(|p| p.split(',').next())
                    .and_then(|n| n.parse::<u64>().ok())
                    .unwrap_or(1)
            };
            old = start(parts.next(), '-');
            new = start(parts.next(), '+');
            out.push_str(line);
        } else if let Some(text) = line.strip_prefix('+') {
            out.push_str(&format!("R{new} +{text}"));
            new += 1;
        } else if let Some(text) = line.strip_prefix('-') {
            out.push_str(&format!("L{old} -{text}"));
            old += 1;
        } else if line.starts_with('\\') {
            out.push_str(line);
        } else {
            let text = line.strip_prefix(' ').unwrap_or(line);
            out.push_str(&format!("R{new}  {text}"));
            old += 1;
            new += 1;
        }
        out.push('\n');
    }
    out
}

/// Consigne et message de la revue d'une PR, et les fichiers résumés faute de place.
pub fn pr_review_prompt(request: &PrReviewRequest) -> (Prompt, Vec<String>) {
    let budget = request.target.provider.input_budget();
    let mut diff = String::new();
    let mut truncated = Vec::new();
    for file in &request.files {
        let stats = format!(
            "--- {} : +{} -{}\n",
            file.path, file.additions, file.deletions
        );
        match &file.patch {
            Some(patch) if !gitsune_core::assist::summarized(&file.path) => {
                let annotated = annotate_patch(patch);
                if diff.len() + annotated.len() > budget {
                    truncated.push(file.path.clone());
                    diff.push_str(&stats);
                } else {
                    diff.push_str(&format!("=== {}\n{annotated}", file.path));
                }
            }
            _ => diff.push_str(&stats),
        }
    }
    let system = format!(
        "You review a pull request like a careful senior colleague, before it is merged.\n\
         Rules:\n\
         - Report only real problems, most serious first: bugs and logic errors, security \
         issues (secrets, injections, unchecked input), missing error handling, race \
         conditions, leftovers (debug output, commented-out code), inconsistencies with the \
         surrounding code, missing tests for risky changes.\n\
         - No praise, no style nitpicks a formatter would fix, no restating of the changes.\n\
         - Each diff line starts with its number: `R12 +` added line 12 of the new file, \
         `L7 -` removed line 7 of the old file, `R13  ` unchanged line 13. Point each finding \
         at one of these lines (side \"right\" for R, \"left\" for L).\n\
         - Lines `--- path : +N -M` only give a file's line counts: do not guess their content.\n\
         - Answer with JSON only, no Markdown fence, exactly this shape:\n\
         {{\"summary\": \"…\", \"findings\": [{{\"path\": \"src/a.ts\", \"line\": 12, \
         \"side\": \"right\", \"severity\": \"blocking\", \"body\": \"…\"}}]}}\n\
         - severity is one of \"blocking\", \"warning\", \"suggestion\".\n\
         - body: the problem and the fix in one to three sentences, in {language}, Markdown \
         allowed, addressed to the author.\n\
         - summary: two or three sentences in {language} for the review's overall comment \
         (what the PR does well enough to merge or not, and the main risks).\n\
         - If nothing deserves attention, return an empty findings array.",
        language = request.language,
    );
    let mut user = format!("Pull request title: {}\n", request.title);
    if !request.description.trim().is_empty() {
        user.push_str(&format!(
            "Description:\n<description>\n{}\n</description>\n",
            request.description.trim()
        ));
    }
    user.push_str(&format!(
        "Changed files ({}):\n<diff>\n{diff}</diff>",
        request.files.len()
    ));
    (
        Prompt::new(system, user)
            .max_tokens(8000)
            .effort(Effort::Medium),
        truncated,
    )
}

/* ── Conflits ────────────────────────────────────────────────────────────── */

/// Un conflit du fichier, avec quelques lignes de contexte de chaque côté.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictPart {
    /// Rang du conflit dans le fichier (0, 1…).
    pub index: usize,
    pub before: String,
    pub ours: String,
    pub theirs: String,
    /// Version d'origine (style diff3), si connue.
    pub base: Option<String>,
    pub after: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictsRequest {
    /// Fournisseur, modèle et adresse (modèle local, point d'accès compatible OpenAI).
    #[serde(flatten)]
    pub target: Target,
    pub language: String,
    /// Fichier en conflit, relatif au dépôt.
    pub file: String,
    pub ours_label: String,
    pub theirs_label: String,
    pub conflicts: Vec<ConflictPart>,
}

/// Consigne et message pour proposer une résolution de chaque conflit d'un fichier ; le
/// second élément : nombre de conflits omis faute de place.
pub fn conflicts_prompt(request: &ConflictsRequest) -> (Prompt, usize) {
    let budget = request.target.provider.input_budget();
    let system = format!(
        "You help a developer resolve Git conflicts in the file `{file}`.\n\
         For each conflict, propose the resolved code: combine both sides when their intents \
         are compatible; when they contradict, keep the most plausible one and say so.\n\
         Output format, for each conflict in order, and nothing else:\n\
         <conflict n=\"N\">\n<why>One short sentence in {language} explaining the \
         resolution.</why>\n<result>\nthe resolved lines\n</result>\n</conflict>\n\
         Rules for <result>: exact code with the original indentation, no conflict markers, \
         only the lines replacing the conflict (not the context); empty if the right \
         resolution removes everything.",
        file = request.file,
        language = request.language,
    );
    let mut user = String::new();
    let mut skipped = 0;
    for part in &request.conflicts {
        let mut block = format!(
            "Conflict {n}\nContext before:\n<before>\n{before}\n</before>\n\
             Ours ({ours_label}):\n<ours>\n{ours}\n</ours>\n",
            n = part.index + 1,
            before = part.before,
            ours_label = request.ours_label,
            ours = part.ours,
        );
        if let Some(base) = &part.base {
            block.push_str(&format!(
                "Base (common ancestor):\n<base>\n{base}\n</base>\n"
            ));
        }
        block.push_str(&format!(
            "Theirs ({theirs_label}):\n<theirs>\n{theirs}\n</theirs>\n\
             Context after:\n<after>\n{after}\n</after>\n\n",
            theirs_label = request.theirs_label,
            theirs = part.theirs,
            after = part.after,
        ));
        if user.len() + block.len() > budget && !user.is_empty() {
            skipped += 1;
        } else {
            user.push_str(&block);
        }
    }
    (
        Prompt::new(system, user)
            .max_tokens(16000)
            .effort(Effort::Medium),
        skipped,
    )
}

/* ── Fichiers des assistants (skills, instructions…) ─────────────────────── */

/// Demande de rédaction d'un fichier lu par les assistants de code : ce qu'il doit dire,
/// d'après son contenu actuel.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantFileRequest {
    /// Fournisseur, modèle et adresse (modèle local, point d'accès compatible OpenAI).
    #[serde(flatten)]
    pub target: Target,
    pub language: String,
    /// `skill`, `instructions`, `prompt` ou `agent`.
    pub kind: String,
    /// Chemin (ou nom) du fichier, pour le contexte.
    pub path: String,
    /// Assistants qui le lisent (« Claude Code », « GitHub Copilot »…).
    pub tools: Vec<String>,
    pub content: String,
    pub instruction: String,
}

/// Consigne et message pour écrire (ou modifier) un fichier d'assistant.
pub fn assistant_file_prompt(request: &AssistantFileRequest) -> Prompt {
    let format = match request.kind.as_str() {
        "skill" => {
            "A skill: a `SKILL.md` file. Start with a YAML front matter between `---` lines \
             containing `name` (lowercase letters, digits and hyphens, matching the skill \
             folder) and `description` (one or two sentences saying what the skill does AND \
             when the assistant should use it, in the third person, under 1024 characters). \
             Then the Markdown body: the instructions the assistant follows when the skill is \
             used — purpose, numbered steps, rules, short examples; concise, imperative, no \
             filler."
        }
        "prompt" => {
            "A reusable prompt (slash command): Markdown instructions the assistant runs on \
             demand; keep any existing front matter fields."
        }
        "agent" => {
            "A custom agent definition: front matter (`name`, `description`, and existing \
             fields such as tools or model) then the agent's system instructions in Markdown."
        }
        _ => {
            "Project instructions read at the start of every session: concise Markdown \
             sections (overview, commands, conventions, rules), facts the assistant cannot \
             guess, no generic advice; keep any existing front matter (`applyTo`, `globs`)."
        }
    };
    let system = format!(
        "You write files that AI coding assistants ({tools}) read, inside a Git client.\n\
         File: `{path}`. Kind: {format}\n\
         Rules:\n\
         - Reply with the complete file only. No preamble, no explanation, no code fence \
         around it.\n\
         - Write the content in {language}, except identifiers, commands and the `name` field.\n\
         - If the current file is empty or only a template, write it from the request; \
         otherwise apply the request and keep the rest unchanged.\n\
         - Never invent project facts (commands, paths, names) that the request or the \
         current file do not give: leave a clearly marked placeholder instead.",
        tools = if request.tools.is_empty() {
            "Claude Code, GitHub Copilot".to_string()
        } else {
            request.tools.join(", ")
        },
        path = request.path,
        language = request.language,
    );
    let content: String = request.content.chars().take(MAX_SCRIPT).collect();
    let user = format!(
        "Current file:\n<file>\n{content}\n</file>\n\nRequest:\n<request>\n{}\n</request>",
        request.instruction.trim()
    );
    Prompt::new(system, user)
        .max_tokens(8000)
        .effort(Effort::Medium)
}

/* ── Script de hook ──────────────────────────────────────────────────────── */

/// Taille maximale du script actuel envoyé avec la demande, en caractères.
const MAX_SCRIPT: usize = 40_000;

/// Demande de script pour un hook global : ce que le hook doit faire, et le script actuel
/// (modèle d'un nouveau hook, ou script à modifier).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookScriptRequest {
    /// Fournisseur, modèle et adresse (modèle local, point d'accès compatible OpenAI).
    #[serde(flatten)]
    pub target: Target,
    /// Langue de l'interface, pour les commentaires et les messages du script.
    pub language: String,
    /// Nom du hook (`pre-commit`…).
    pub hook: String,
    /// Paramètres du hook tels que l'aide de Gitsune les décrit (arguments, entrée).
    pub params: String,
    pub script: String,
    pub instruction: String,
}

/// Consigne et message pour écrire (ou modifier) le script d'un hook.
pub fn hook_script_prompt(request: &HookScriptRequest) -> Prompt {
    let system = format!(
        "You write Git hook scripts for a developer, inside the hook editor of a Git client.\n\
         Rules:\n\
         - Reply with the complete script only, starting with its shebang line. No preamble, \
         no explanation outside the script, no code fence.\n\
         - The hook is `{hook}`. Its parameters: {params}\n\
         - The developer is on {os}; hooks run through Git's shell (Git Bash on Windows). \
         Prefer portable POSIX sh (`#!/bin/sh`) and tools every Git install has (git, sed, \
         grep, awk); keep the current script's interpreter if it is not sh.\n\
         - To refuse the operation, print a clear message to stderr and exit with a non-zero \
         status; otherwise exit 0.\n\
         - Quote variables, handle file names with spaces, keep the script short and readable.\n\
         - Comments and messages in {language}.\n\
         - If the current script is only a template (comments and `exit 0`), replace it; \
         otherwise apply the request to it and keep the rest unchanged.\n\
         - Never put secrets, tokens or network calls in the script unless explicitly asked.",
        hook = request.hook,
        params = request.params.trim(),
        os = bestiaire_ai::prompt::os_name(),
        language = request.language,
    );
    let script: String = request.script.chars().take(MAX_SCRIPT).collect();
    let user = format!(
        "Current script:\n<script>\n{script}\n</script>\n\nRequest:\n<request>\n{}\n</request>",
        request.instruction.trim()
    );
    Prompt::new(system, user)
        .max_tokens(8000)
        .effort(Effort::Medium)
}

/// Message envoyé à un agent de l'assistant : la demande de l'utilisateur, précédée au premier
/// tour du contexte du fil (worktree, branche) et suivie des skills jointes (l'agent lit
/// leur `SKILL.md` : même chemin pour Copilot CLI et Claude Code, quelle que soit la cible où
/// Gitsune les a déployées).
pub fn assistant_prompt(
    text: &str,
    skills: &[crate::assistant::SkillRef],
    first: Option<&crate::assistant::AssistantThread>,
    masked: bool,
) -> String {
    let mut message = String::new();
    if let Some(thread) = first {
        if let (Some(branch), Some(_)) = (&thread.branch, &thread.worktree) {
            message.push_str(&format!(
                "Context: Gitsune (a Git client) started you in a dedicated Git worktree, on the \
                 branch `{branch}`, created for this conversation. Work in this folder and stay \
                 on this branch: do not switch branches or touch other worktrees.\n\n"
            ));
        }
    }
    message.push_str(text.trim());
    if masked {
        message.push_str(&format!("\n\n({})", bestiaire_ai::prompt::MASK_RULE));
    }
    if !skills.is_empty() {
        message.push_str(
            "\n\nUse these skills for this request: read each SKILL.md first (and the files it \
             points to), then follow its instructions.\n",
        );
        for skill in skills {
            message.push_str(&format!("- {}: {}\n", skill.name, skill.path));
        }
    }
    message
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demande_a_un_agent() {
        let skills = [crate::assistant::SkillRef {
            name: "revue".into(),
            path: "/s/revue/SKILL.md".into(),
        }];
        let plain = assistant_prompt("Relis le diff", &[], None, false);
        assert_eq!(plain, "Relis le diff");
        let full = assistant_prompt("Relis", &skills, None, true);
        assert!(full.starts_with("Relis\n\n("));
        assert!(full.contains("never ask for it"));
        assert!(full.contains("- revue: /s/revue/SKILL.md"));
    }

    use bestiaire_ai::Provider;

    #[test]
    fn revue_de_pr_annotee() {
        let patch = "@@ -10,4 +10,5 @@ fn main() {\n contexte\n-ancien\n+nouveau\n+ajout\n fin\n\\ No newline at end of file";
        let annotated = annotate_patch(patch);
        let lines: Vec<&str> = annotated.lines().collect();
        assert_eq!(lines[0], "@@ -10,4 +10,5 @@ fn main() {");
        assert_eq!(lines[1], "R10  contexte");
        assert_eq!(lines[2], "L11 -ancien");
        assert_eq!(lines[3], "R11 +nouveau");
        assert_eq!(lines[4], "R12 +ajout");
        assert_eq!(lines[5], "R13  fin");
        assert_eq!(lines[6], "\\ No newline at end of file");

        let request = PrReviewRequest {
            target: Target::new(Provider::Anthropic, "m"),
            language: "French".into(),
            title: "Pagination".into(),
            description: "Ajoute la pagination.".into(),
            files: vec![
                PrReviewFile {
                    path: "src/a.ts".into(),
                    patch: Some(patch.into()),
                    additions: 2,
                    deletions: 1,
                },
                PrReviewFile {
                    path: "package-lock.json".into(),
                    patch: Some("@@ -1 +1 @@\n-a\n+b".into()),
                    additions: 1,
                    deletions: 1,
                },
                PrReviewFile {
                    path: "image.png".into(),
                    patch: None,
                    additions: 0,
                    deletions: 0,
                },
            ],
        };
        let (prompt, truncated) = pr_review_prompt(&request);
        assert!(truncated.is_empty());
        assert!(prompt.user.contains("=== src/a.ts\n@@ -10,4"));
        assert!(prompt.user.contains("R11 +nouveau"));
        // Verrou et binaire : statistiques seulement.
        assert!(prompt.user.contains("--- package-lock.json : +1 -1"));
        assert!(!prompt.user.contains("-a\n+b"));
        assert!(prompt.user.contains("--- image.png : +0 -0"));
        assert!(prompt.user.contains("<description>\nAjoute la pagination."));
        assert!(prompt.system.contains("in French"));

        // Au-delà du budget : fichier résumé et signalé.
        let big = PrReviewRequest {
            files: vec![PrReviewFile {
                path: "gros.ts".into(),
                patch: Some(format!("@@ -1 +1,9000 @@\n{}", "+x\n".repeat(90_000))),
                additions: 90_000,
                deletions: 0,
            }],
            ..request
        };
        let (prompt, truncated) = pr_review_prompt(&big);
        assert_eq!(truncated, ["gros.ts"]);
        assert!(prompt.user.contains("--- gros.ts : +90000 -0"));
    }

    #[test]
    fn consigne_du_message_de_commit() {
        let request = CommitMessageRequest {
            path: "/d".into(),
            target: Target::new(Provider::Anthropic, "claude-haiku-5-5"),
            language: "français".into(),
            convention: Some(Convention {
                types: vec!["feat".into(), "fix".into()],
                scopes: vec![],
            }),
            max_summary: 72,
        };
        let patch = gitsune_core::assist::PatchText {
            text: "+ligne\n".into(),
            files: 1,
            truncated: vec![],
        };
        let prompt = commit_message_prompt(&request, &["fix: a".into()], &patch);
        assert!(prompt.system.contains("Type: one of feat, fix"));
        assert!(prompt.system.contains("at most 72 characters"));
        assert!(prompt.system.contains("if there are none, français"));
        assert!(prompt.user.contains("- fix: a"));
        assert!(prompt.user.contains("<diff>\n+ligne\n</diff>"));
    }

    #[test]
    fn consigne_du_script_de_hook() {
        let request = HookScriptRequest {
            target: Target::new(Provider::Anthropic, "claude-haiku-5-5"),
            language: "French".into(),
            hook: "commit-msg".into(),
            params: "$1 : fichier du message".into(),
            script: "#!/bin/sh\nexit 0\n".into(),
            instruction: "  refuser les messages sans numéro de ticket ".into(),
        };
        let prompt = hook_script_prompt(&request);
        assert!(prompt.system.contains("The hook is `commit-msg`"));
        assert!(prompt.system.contains("$1 : fichier du message"));
        assert!(prompt.system.contains("Comments and messages in French"));
        assert!(prompt
            .user
            .contains("<script>\n#!/bin/sh\nexit 0\n\n</script>"));
        assert!(prompt
            .user
            .contains("<request>\nrefuser les messages sans numéro de ticket\n</request>"));
    }

    #[test]
    fn consignes_explication_revue_conflits() {
        let request = RepoRequest {
            path: "/d".into(),
            target: Target::new(Provider::Anthropic, "claude-haiku-5-5"),
            language: "French".into(),
            commit: Some("HEAD".into()),
            branch: None,
            base: None,
        };
        let commit = gitsune_core::assist::CommitPatch {
            message: "feat: a".into(),
            merge: true,
            patch: gitsune_core::assist::PatchText {
                text: "+x\n".into(),
                files: 1,
                truncated: vec![],
            },
        };
        let explain = explain_commit_prompt(&request, &commit);
        assert!(explain.system.contains("Answer in French"));
        assert!(explain.user.starts_with("Merge commit"));
        assert!(explain.user.contains("<message>\nfeat: a\n</message>"));
        let review = review_prompt(&request, &commit.patch);
        assert!(review.user.contains("<diff>\n+x\n</diff>"));
        assert_eq!(review.effort, Effort::Medium);

        let part = |index, ours: &str| ConflictPart {
            index,
            before: "avant".into(),
            ours: ours.into(),
            theirs: "eux".into(),
            base: None,
            after: "après".into(),
        };
        let conflicts = ConflictsRequest {
            target: Target::new(Provider::Copilot, "claude-haiku-5-5"),
            language: "French".into(),
            file: "src/a.rs".into(),
            ours_label: "HEAD".into(),
            theirs_label: "feature/x".into(),
            conflicts: vec![
                part(0, "nous"),
                part(1, &"x".repeat(bestiaire_ai::DEFAULT_BUDGET)),
            ],
        };
        let (prompt, skipped) = conflicts_prompt(&conflicts);
        assert!(prompt.system.contains("`src/a.rs`"));
        assert!(prompt.user.contains("Conflict 1\n"));
        assert!(prompt.user.contains("Ours (HEAD):\n<ours>\nnous\n</ours>"));
        assert!(!prompt.user.contains("<base>"));
        // Second conflit trop long : omis et compté.
        assert_eq!(skipped, 1);
        assert!(!prompt.user.contains("Conflict 2"));
    }

    #[test]
    fn consigne_des_fichiers_d_assistant() {
        let request = AssistantFileRequest {
            target: Target::new(Provider::Anthropic, "claude-haiku-5-5"),
            language: "French".into(),
            kind: "skill".into(),
            path: "~/.claude/skills/revue/SKILL.md".into(),
            tools: vec!["Claude Code".into()],
            content: "---\nname: revue\n---\n".into(),
            instruction: " relire une PR ".into(),
        };
        let prompt = assistant_file_prompt(&request);
        assert!(prompt.system.contains("`SKILL.md`"));
        assert!(prompt.system.contains("(Claude Code)"));
        assert!(prompt.system.contains("in French"));
        assert!(prompt.user.contains("<request>\nrelire une PR\n</request>"));
    }

    #[test]
    fn consigne_de_l_explication_d_une_branche() {
        let request = RepoRequest {
            path: "/d".into(),
            target: Target::new(Provider::Anthropic, "claude-haiku-5-5"),
            language: "French".into(),
            commit: None,
            branch: Some("feature/x".into()),
            base: Some("main".into()),
        };
        let context = gitsune_core::assist::BranchContext {
            branch: "feature/x".into(),
            base: Some("main".into()),
            ahead: 2,
            behind: 5,
            commits: vec!["abc1234 feat: a — Moi, 2026-10-25".into()],
            more_commits: 1,
            patch: gitsune_core::assist::PatchText {
                text: "+x\n".into(),
                files: 1,
                truncated: vec![],
            },
        };
        let prompt = explain_branch_prompt(&request, &context);
        assert!(prompt
            .user
            .starts_with("Branch `feature/x` compared to `main`: 2 commits ahead, 5 behind."));
        assert!(prompt.user.contains("- abc1234 feat: a"));
        assert!(prompt.user.contains("1 older commits"));
        assert!(prompt.user.contains("<diff>\n+x\n</diff>"));
    }

    /// Contrat de l'interface inchangé : `provider`, `model`, `endpoint?` à plat dans la demande.
    #[test]
    fn demandes_de_l_interface() {
        let request: CommitMessageRequest = serde_json::from_value(serde_json::json!({
            "path": "/d",
            "provider": "local",
            "model": "qwen3-8b",
            "endpoint": "http://localhost:1234/v1",
            "language": "French",
            "convention": null,
            "maxSummary": 72,
        }))
        .unwrap();
        assert_eq!(
            request.target,
            Target::new(Provider::Local, "qwen3-8b").endpoint("http://localhost:1234/v1")
        );
        assert_eq!(request.max_summary, 72);
        let request: RepoRequest = serde_json::from_value(serde_json::json!({
            "path": "/d",
            "provider": "compatible",
            "model": "",
            "language": "French",
            "commit": "HEAD",
        }))
        .unwrap();
        assert_eq!(request.target.provider, Provider::Compatible);
        assert_eq!(request.target.endpoint, None);
        assert_eq!(request.commit.as_deref(), Some("HEAD"));
    }
}
