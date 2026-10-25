//! Outils de fusion externes (WinMerge, Beyond Compare, Araxis Merge, KDiff3, Meld…) pour
//! résoudre un conflit : les trois versions du fichier (base, nôtre, leur) sont écrites dans
//! un dossier temporaire, l'outil est lancé avec ses arguments (comme `git mergetool`) et
//! écrit le résultat dans le fichier du dépôt ; Gitsune regarde ensuite s'il a changé et
//! s'il reste des marqueurs de conflit.
//!
//! Aucun interpréteur de commandes : les arguments sont découpés ici (guillemets compris),
//! puis les variables `$BASE`, `$LOCAL`, `$REMOTE` et `$MERGED` remplacées dans chacun ; un
//! chemin avec des espaces reste un seul argument.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::repo::{self, open};

/// Outil connu : arguments (à la manière de `git mergetool`) et emplacements usuels.
struct Preset {
    id: &'static str,
    name: &'static str,
    args: &'static str,
    /// Chemins sous Windows, relatifs à `%ProgramFiles%`, `%ProgramFiles(x86)%` ou
    /// `%LOCALAPPDATA%`.
    windows: &'static [&'static str],
    macos: &'static [&'static str],
    /// Noms cherchés dans le PATH (Linux, et en dernier recours ailleurs).
    path_names: &'static [&'static str],
}

const PRESETS: &[Preset] = &[
    Preset {
        id: "winmerge",
        name: "WinMerge",
        args: r#"-u -e -wl -wr -dl Local -dm Base -dr Remote -o "$MERGED" "$LOCAL" "$BASE" "$REMOTE""#,
        windows: &[
            "WinMerge\\WinMergeU.exe",
            "Programs\\WinMerge\\WinMergeU.exe",
        ],
        macos: &[],
        path_names: &["WinMergeU.exe"],
    },
    Preset {
        id: "bc",
        name: "Beyond Compare",
        args: r#""$LOCAL" "$REMOTE" "$BASE" -mergeoutput="$MERGED""#,
        windows: &[
            "Beyond Compare 5\\BComp.exe",
            "Beyond Compare 4\\BComp.exe",
            "Programs\\Beyond Compare 5\\BComp.exe",
        ],
        macos: &["/Applications/Beyond Compare.app/Contents/MacOS/bcomp"],
        path_names: &["bcompare", "bcomp", "BComp.exe"],
    },
    Preset {
        id: "araxis",
        name: "Araxis Merge",
        args: r#"-wait -merge -3 -a1 "$BASE" "$LOCAL" "$REMOTE" "$MERGED""#,
        windows: &["Araxis\\Araxis Merge\\Compare.exe"],
        macos: &["/Applications/Araxis Merge.app/Contents/Utilities/compare"],
        path_names: &[],
    },
    Preset {
        id: "kdiff3",
        name: "KDiff3",
        args: r#"--auto --L1 Base --L2 Local --L3 Remote -o "$MERGED" "$BASE" "$LOCAL" "$REMOTE""#,
        windows: &["KDiff3\\kdiff3.exe", "KDiff3\\bin\\kdiff3.exe"],
        macos: &["/Applications/kdiff3.app/Contents/MacOS/kdiff3"],
        path_names: &["kdiff3"],
    },
    Preset {
        id: "meld",
        name: "Meld",
        args: r#""$LOCAL" "$BASE" "$REMOTE" --output "$MERGED""#,
        windows: &["Meld\\Meld.exe"],
        macos: &["/Applications/Meld.app/Contents/MacOS/Meld"],
        path_names: &["meld"],
    },
    Preset {
        id: "p4merge",
        name: "P4Merge",
        args: r#""$BASE" "$LOCAL" "$REMOTE" "$MERGED""#,
        windows: &["Perforce\\p4merge.exe"],
        macos: &["/Applications/p4merge.app/Contents/Resources/launchp4merge"],
        path_names: &["p4merge"],
    },
    Preset {
        id: "smerge",
        name: "Sublime Merge",
        args: r#"mergetool "$BASE" "$LOCAL" "$REMOTE" -o "$MERGED""#,
        windows: &["Sublime Merge\\smerge.exe"],
        macos: &["/Applications/Sublime Merge.app/Contents/SharedSupport/bin/smerge"],
        path_names: &["smerge"],
    },
    Preset {
        id: "tortoisegitmerge",
        name: "TortoiseGitMerge",
        args: r#"-base:"$BASE" -theirs:"$REMOTE" -mine:"$LOCAL" -merged:"$MERGED""#,
        windows: &["TortoiseGit\\bin\\TortoiseGitMerge.exe"],
        macos: &[],
        path_names: &[],
    },
    Preset {
        id: "vscode",
        name: "Visual Studio Code",
        args: r#"--wait --merge "$REMOTE" "$LOCAL" "$BASE" "$MERGED""#,
        windows: &[
            "Programs\\Microsoft VS Code\\bin\\code.cmd",
            "Microsoft VS Code\\bin\\code.cmd",
        ],
        macos: &["/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"],
        path_names: &["code"],
    },
];

/// Outil proposé dans les réglages : arguments par défaut, et chemin trouvé sur ce poste.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MergeToolInfo {
    pub id: String,
    pub name: String,
    pub args: String,
    pub path: Option<String>,
}

/// Outil choisi : programme et arguments (variables `$BASE`, `$LOCAL`, `$REMOTE`, `$MERGED`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeTool {
    pub path: String,
    pub args: String,
}

/// Fichier après le passage de l'outil.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MergeToolResult {
    /// Le fichier du dépôt a été modifié (résultat enregistré par l'outil).
    pub changed: bool,
    /// Il reste des marqueurs de conflit (`<<<<<<<`, `>>>>>>>`).
    pub markers: bool,
    /// Texte du fichier après l'outil (`None` : binaire).
    pub content: Option<String>,
}

fn env_dir(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).map(PathBuf::from)
}

fn in_path(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths)
        .map(|dir| dir.join(name))
        .find(|p| p.is_file())
}

fn detect(preset: &Preset) -> Option<PathBuf> {
    let installed = if cfg!(windows) {
        ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
            .iter()
            .filter_map(|v| env_dir(v))
            .flat_map(|root| preset.windows.iter().map(move |rel| root.join(rel)))
            .find(|p| p.is_file())
    } else if cfg!(target_os = "macos") {
        preset.macos.iter().map(PathBuf::from).find(|p| p.is_file())
    } else {
        None
    };
    installed.or_else(|| preset.path_names.iter().find_map(|n| in_path(n)))
}

/// Outils connus, avec le chemin de ceux trouvés sur ce poste.
pub fn merge_tools() -> Vec<MergeToolInfo> {
    PRESETS
        .iter()
        .map(|p| MergeToolInfo {
            id: p.id.into(),
            name: p.name.into(),
            args: p.args.into(),
            path: detect(p).map(|p| p.to_string_lossy().into_owned()),
        })
        .collect()
}

/// Découpe une ligne d'arguments : espaces hors guillemets, guillemets retirés (`"…"` ou
/// `'…'`, collés au reste de l'argument comme dans `-mergeoutput="$MERGED"`).
pub fn split_args(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut started = false;
    for c in line.chars() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => current.push(c),
            None if c == '"' || c == '\'' => {
                quote = Some(c);
                started = true;
            }
            None if c.is_whitespace() => {
                if started {
                    out.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            None => {
                current.push(c);
                started = true;
            }
        }
    }
    if started {
        out.push(current);
    }
    out
}

/// Remplace les variables d'un argument (`$BASE` et `${BASE}`…).
fn substitute(arg: &str, vars: &[(&str, &Path)]) -> String {
    let mut out = arg.to_string();
    for (name, value) in vars {
        let value = value.to_string_lossy();
        out = out
            .replace(&format!("${{{name}}}"), &value)
            .replace(&format!("${name}"), &value);
    }
    out
}

/// Reste-t-il des marqueurs de conflit dans le texte ?
pub fn has_markers(content: &[u8]) -> bool {
    String::from_utf8_lossy(content).lines().any(|line| {
        (line.starts_with("<<<<<<<") || line.starts_with(">>>>>>>"))
            && (line.len() == 7 || line.as_bytes()[7] == b' ')
    })
}

/// Nom d'une version temporaire : `nom.BASE.ext` (l'extension garde la coloration).
fn temp_name(file: &str, label: &str) -> String {
    let name = Path::new(file)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "fichier".into());
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => format!("{stem}.{label}.{ext}"),
        _ => format!("{name}.{label}"),
    }
}

/// Lance l'outil sur le fichier en conflit `file` et attend sa fermeture (bloquant).
pub fn run_merge_tool(path: &str, file: &str, tool: &MergeTool) -> Result<MergeToolResult> {
    let repo = open(path)?;
    let dir = repo::workdir(&repo)?;
    let index = repo.index()?;
    let conflict = index
        .conflicts()?
        .flatten()
        .find(|c| {
            [&c.our, &c.their, &c.ancestor].iter().any(|e| {
                e.as_ref()
                    .is_some_and(|e| String::from_utf8_lossy(&e.path) == file)
            })
        })
        .ok_or_else(|| err!(NotConflicted, file))?;
    let blob = |entry: &Option<git2::IndexEntry>| -> Vec<u8> {
        entry
            .as_ref()
            .and_then(|e| repo.find_blob(e.id).ok())
            .map(|b| b.content().to_vec())
            .unwrap_or_default()
    };

    // Dossier propre à cette résolution, supprimé ensuite.
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let temp = std::env::temp_dir().join(format!("gitsune-merge-{stamp}"));
    std::fs::create_dir_all(&temp)?;
    let base = temp.join(temp_name(file, "BASE"));
    let local = temp.join(temp_name(file, "LOCAL"));
    let remote = temp.join(temp_name(file, "REMOTE"));
    std::fs::write(&base, blob(&conflict.ancestor))?;
    std::fs::write(&local, blob(&conflict.our))?;
    std::fs::write(&remote, blob(&conflict.their))?;
    let merged = dir.join(file);
    let before = std::fs::read(&merged).unwrap_or_default();

    let vars = [
        ("BASE", base.as_path()),
        ("LOCAL", local.as_path()),
        ("REMOTE", remote.as_path()),
        ("MERGED", merged.as_path()),
    ];
    let args: Vec<String> = split_args(&tool.args)
        .iter()
        .map(|a| substitute(a, &vars))
        .collect();
    let program = tool.path.trim();
    let status = Command::new(program).args(&args).current_dir(&dir).status();
    let _ = std::fs::remove_dir_all(&temp);
    status.map_err(|e| err!(CommandFailed, program).detail(e.to_string()))?;

    let after = std::fs::read(&merged).unwrap_or_default();
    Ok(MergeToolResult {
        changed: after != before,
        markers: has_markers(&after),
        content: (!after.contains(&0))
            .then(|| String::from_utf8(after).ok())
            .flatten(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decoupage_des_arguments() {
        assert_eq!(
            split_args(r#""$LOCAL" "$REMOTE" -mergeoutput="$MERGED" -x 'a b'"#),
            ["$LOCAL", "$REMOTE", "-mergeoutput=$MERGED", "-x", "a b"]
        );
        assert_eq!(split_args(r#"  -a   "" -b "#), ["-a", "", "-b"]);
        let vars = [("MERGED", Path::new("C:/a b/f.txt"))];
        assert_eq!(
            substitute("-mergeoutput=$MERGED", &vars),
            "-mergeoutput=C:/a b/f.txt"
        );
        assert_eq!(substitute("${MERGED}", &vars), "C:/a b/f.txt");
    }

    #[test]
    fn marqueurs_et_noms() {
        assert!(has_markers(b"a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\n"));
        assert!(!has_markers(b"a\n<<<<<<<<< pas un marqueur\n"));
        assert_eq!(temp_name("src/app.ts", "BASE"), "app.BASE.ts");
        assert_eq!(temp_name("Makefile", "LOCAL"), "Makefile.LOCAL");
        assert_eq!(temp_name(".gitignore", "REMOTE"), ".gitignore.REMOTE");
    }

    #[test]
    fn outils_connus() {
        let tools = merge_tools();
        assert!(tools.iter().any(|t| t.id == "winmerge"));
        assert!(tools
            .iter()
            .all(|t| t.args.contains("$MERGED") && t.args.contains("$LOCAL")));
    }
}
