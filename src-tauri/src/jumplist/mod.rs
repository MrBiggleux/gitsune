//! Jump List de Windows (clic droit sur l'icône de Gitsune dans la barre des tâches ou le menu
//! Démarrer) : dépôts épinglés et récents, espaces de travail, et quelques tâches.
//!
//! Chaque entrée est un raccourci vers `gitsune.exe "<lien gitsune://…>"`. Si Gitsune tourne,
//! l'instance ouverte reçoit le lien (plugins single-instance et deep-link) ; sinon Gitsune
//! démarre avec. Les liens passent donc par le même chemin que ceux des autres applications
//! de la suite (`src/lib/gitsuneLinks.ts`, qui les vérifie).
//!
//! L'interface construit la liste (`src/lib/jumpList.ts` : libellés traduits, liens). Ici, on la
//! vérifie, on répartit les places entre les catégories et on l'écrit (COM : `shell.rs`).
//!
//! Entrées retirées par l'utilisateur (« Supprimer de cette liste ») : Windows ne les signale
//! qu'une fois, au début de l'écriture suivante, et refuse toute la catégorie si on les remet.
//! On les garde donc dans `jump-list.json` et elles ne reviennent plus. Désactiver puis
//! réactiver le réglage vide cette liste.
//!
//! macOS : les mêmes entrées dans le menu du Dock (`dock.rs`), tant que Gitsune tourne ; un
//! clic remet le lien à `links::push` sans relancer l'application. Pas d'entrée retirée.

// Hors de Windows, une partie (fichier des entrées retirées) ne sert qu'aux tests.
#![cfg_attr(not(windows), allow(dead_code))]

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

#[cfg(target_os = "macos")]
mod dock;
#[cfg(windows)]
mod shell;

/// Longueur maximale d'un lien (arguments d'un raccourci, sûr pour l'Explorateur).
pub const MAX_LINK: usize = 1024;
/// Longueur maximale d'un titre (en caractères).
const MAX_TITLE: usize = 260;
/// Longueur maximale d'une info-bulle (`INFOTIPSIZE`, zéro final compris).
const MAX_DESCRIPTION: usize = 1023;
/// Entrées reçues au plus par catégorie, et entrées retirées gardées au plus.
const MAX_ITEMS: usize = 50;
const MAX_REMOVED: usize = 500;
/// Places des catégories dans le menu du Dock (macOS), qui n'a pas de réglage pour cela.
#[cfg(target_os = "macos")]
const DOCK_SLOTS: usize = 15;

/// Entrée : titre affiché, lien `gitsune://` passé à Gitsune, info-bulle (chemin…).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JumpItem {
    pub title: String,
    pub link: String,
    #[serde(default)]
    pub description: String,
}

/// Catégorie (« Épinglés », « Récents »…), dans l'ordre d'affichage.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct JumpCategory {
    pub title: String,
    pub items: Vec<JumpItem>,
}

/// Liste complète envoyée par l'interface.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct JumpList {
    pub categories: Vec<JumpCategory>,
    pub tasks: Vec<JumpItem>,
}

/// Lien accepté : `gitsune://`, encodé (ASCII visible, sans guillemet : il est passé entre
/// guillemets sur la ligne de commande), pas trop long.
pub fn valid_link(link: &str) -> bool {
    link.len() <= MAX_LINK
        && link
            .get(..10)
            .is_some_and(|s| s.eq_ignore_ascii_case("gitsune://"))
        && link.bytes().all(|b| b.is_ascii_graphic() && b != b'"')
}

/// Texte affichable : sans caractères de contrôle, borné.
fn clean(text: &str, max: usize) -> String {
    text.chars().filter(|c| !c.is_control()).take(max).collect()
}

/// Entrée vérifiée, ou rien (lien refusé, titre vide).
fn clean_item(item: &JumpItem) -> Option<JumpItem> {
    let title = clean(item.title.trim(), MAX_TITLE);
    (valid_link(&item.link) && !title.is_empty()).then(|| JumpItem {
        title,
        link: item.link.clone(),
        description: clean(&item.description, MAX_DESCRIPTION),
    })
}

/// Places de chaque catégorie : chacune à son tour, une entrée à la fois et dans l'ordre,
/// jusqu'à `slots`. Une catégorie courte laisse ses places aux suivantes.
pub fn allocate(counts: &[usize], slots: usize) -> Vec<usize> {
    let mut taken = vec![0; counts.len()];
    let mut left = slots;
    while left > 0 {
        let mut progressed = false;
        for (taken, &count) in taken.iter_mut().zip(counts) {
            if left > 0 && *taken < count {
                *taken += 1;
                left -= 1;
                progressed = true;
            }
        }
        if !progressed {
            break;
        }
    }
    taken
}

/// Liste prête à écrire : entrées vérifiées, sans doublon ni entrée retirée, catégories vides
/// ôtées, places réparties.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Prepared {
    pub categories: Vec<(String, Vec<JumpItem>)>,
    pub tasks: Vec<JumpItem>,
}

pub fn prepare(list: &JumpList, removed: &HashSet<String>, slots: usize) -> Prepared {
    let mut seen = HashSet::new();
    let categories: Vec<(String, Vec<JumpItem>)> = list
        .categories
        .iter()
        .map(|category| {
            let items = category
                .items
                .iter()
                .take(MAX_ITEMS)
                .filter_map(clean_item)
                .filter(|item| !removed.contains(&item.link) && seen.insert(item.link.clone()))
                .collect();
            (clean(category.title.trim(), MAX_TITLE), items)
        })
        .filter(|(title, items): &(String, Vec<JumpItem>)| !title.is_empty() && !items.is_empty())
        .collect();
    let counts: Vec<usize> = categories.iter().map(|(_, items)| items.len()).collect();
    let places = allocate(&counts, slots);
    Prepared {
        categories: categories
            .into_iter()
            .zip(places)
            .filter(|(_, n)| *n > 0)
            .map(|((title, mut items), n)| {
                items.truncate(n);
                (title, items)
            })
            .collect(),
        tasks: list
            .tasks
            .iter()
            .take(MAX_ITEMS)
            .filter_map(clean_item)
            .collect(),
    }
}

/// Fichier des entrées retirées par l'utilisateur.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Saved {
    #[serde(default)]
    removed: Vec<String>,
}

fn load_removed(file: &Path) -> Vec<String> {
    std::fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Saved>(&bytes).ok())
        .map(|saved| saved.removed)
        .unwrap_or_default()
}

fn save_removed(file: &Path, removed: &[String]) {
    let saved = Saved {
        removed: removed.to_vec(),
    };
    let result = serde_json::to_vec_pretty(&saved)
        .map_err(std::io::Error::other)
        .and_then(|bytes| std::fs::write(file, bytes));
    if let Err(e) = result {
        log::warn!("Jump List : entrées retirées non enregistrées : {e}");
    }
}

/// Ajoute les entrées nouvellement retirées (les plus anciennes partent au-delà de la limite).
/// Vrai si la liste a changé.
fn merge_removed(removed: &mut Vec<String>, new: impl IntoIterator<Item = String>) -> bool {
    let before = removed.len();
    for link in new {
        if !removed.contains(&link) {
            removed.push(link);
        }
    }
    let changed = removed.len() != before;
    if removed.len() > MAX_REMOVED {
        removed.drain(..removed.len() - MAX_REMOVED);
    }
    changed
}

/// État de la Jump List : fichier des entrées retirées, et verrou (une écriture à la fois).
#[derive(Clone)]
pub struct JumpListState {
    file: PathBuf,
    lock: Arc<Mutex<()>>,
}

impl JumpListState {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            lock: Arc::default(),
        }
    }
}

/// Associe le processus à l'identifiant d'application des raccourcis posés par les
/// installateurs (NSIS et MSI de Tauri : l'identifiant de `tauri.conf.json`). Sans cela, une
/// fenêtre lancée autrement que par ce raccourci (lien, exécutable) n'aurait pas la Jump List.
/// À appeler avant de créer la moindre fenêtre.
pub fn set_process_app_id() {
    #[cfg(windows)]
    shell::set_process_app_id(crate::IDENTIFIER);
}

/// Branche ce qui doit l'être au démarrage (macOS : menu du Dock). À appeler depuis `setup`.
pub fn install(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    dock::install(app);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// Écrit la Jump List (Windows ; `None` : la vide et oublie les entrées retirées) ou le menu du
/// Dock (macOS ; `None` : le retire). Sans effet ailleurs. Les erreurs ne sont que journalisées
/// par l'interface : rien à montrer.
#[tauri::command]
pub async fn set_jump_list(
    app: tauri::AppHandle,
    state: tauri::State<'_, JumpListState>,
    list: Option<JumpList>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = app;
        let state = state.inner().clone();
        // Fil à part, initialisé pour COM comme le demande le shell (celui du pool peut
        // l'être autrement).
        tauri::async_runtime::spawn_blocking(move || {
            std::thread::spawn(move || apply(&state, list))
                .join()
                .map_err(|_| "Jump List : tâche interrompue".to_string())?
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(target_os = "macos")]
    {
        let _ = state;
        let prepared = list.map(|list| prepare(&list, &HashSet::new(), DOCK_SLOTS));
        dock::update(&app, prepared)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (app, state, list);
        Ok(())
    }
}

#[cfg(windows)]
fn apply(state: &JumpListState, list: Option<JumpList>) -> Result<(), String> {
    let _guard = state.lock.lock().unwrap_or_else(|e| e.into_inner());
    let Some(list) = list else {
        save_removed(&state.file, &[]);
        return shell::with_com(|| shell::delete(crate::IDENTIFIER)).map_err(|e| e.to_string());
    };
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    shell::with_com(|| {
        let (session, slots, newly_removed) = shell::Session::begin(crate::IDENTIFIER, &exe)?;
        let mut removed = load_removed(&state.file);
        if merge_removed(&mut removed, newly_removed) {
            save_removed(&state.file, &removed);
        }
        let prepared = prepare(&list, &removed.into_iter().collect(), slots);
        for (title, items) in &prepared.categories {
            // Catégorie refusée (historique désactivé dans les réglages de confidentialité de
            // Windows : E_ACCESSDENIED) : les suivantes et les tâches s'écrivent quand même.
            if let Err(e) = session.category(title, items) {
                log::warn!("Jump List : catégorie non ajoutée : {e}");
            }
        }
        session.tasks(&prepared.tasks)?;
        session.commit()
    })
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(title: &str, link: &str) -> JumpItem {
        JumpItem {
            title: title.into(),
            link: link.into(),
            description: String::new(),
        }
    }

    fn category(title: &str, items: &[JumpItem]) -> JumpCategory {
        JumpCategory {
            title: title.into(),
            items: items.to_vec(),
        }
    }

    #[test]
    fn links() {
        assert!(valid_link("gitsune://open?repo=C%3A%5Csrc%5Cprojet"));
        assert!(valid_link("GITSUNE://command?id=clone"));
        assert!(!valid_link("gitsune:open?repo=x"));
        assert!(!valid_link("https://exemple.fr"));
        assert!(!valid_link("gitsune://open?repo=C:\\mon dépôt"));
        assert!(!valid_link("gitsune://open?repo=\"x\""));
        assert!(!valid_link("gitsune://open?repo=a\tb"));
        assert!(!valid_link(&format!(
            "gitsune://open?repo={}",
            "a".repeat(MAX_LINK)
        )));
    }

    #[test]
    fn places_shared_in_turn() {
        assert_eq!(allocate(&[5, 10, 3], 10), vec![4, 3, 3]);
        assert_eq!(allocate(&[1, 10, 0], 10), vec![1, 9, 0]);
        assert_eq!(allocate(&[2, 3], 10), vec![2, 3]);
        assert_eq!(allocate(&[4, 4], 0), vec![0, 0]);
        assert_eq!(allocate(&[], 10), Vec::<usize>::new());
    }

    #[test]
    fn prepared_list() {
        let a = item("a", "gitsune://open?repo=%2Fa");
        let b = item("b", "gitsune://open?repo=%2Fb");
        let c = item("c", "gitsune://open?repo=%2Fc");
        let list = JumpList {
            categories: vec![
                category("Épinglés", std::slice::from_ref(&a)),
                // Doublon d'une catégorie précédente, lien refusé, entrée retirée.
                category(
                    "Récents",
                    &[a.clone(), item("x", "https://x"), b.clone(), c.clone()],
                ),
                category("Vide", &[]),
            ],
            tasks: vec![
                item("Cloner\u{7}", "gitsune://command?id=clone"),
                item("  ", "gitsune://command?id=init"),
            ],
        };
        let removed = HashSet::from([b.link.clone()]);
        assert_eq!(
            prepare(&list, &removed, 10),
            Prepared {
                categories: vec![
                    ("Épinglés".into(), vec![a.clone()]),
                    ("Récents".into(), vec![c.clone()])
                ],
                tasks: vec![item("Cloner", "gitsune://command?id=clone")],
            }
        );
        // Une seule place : la première catégorie seulement.
        assert_eq!(
            prepare(&list, &removed, 1).categories,
            vec![("Épinglés".to_string(), vec![a])]
        );
    }

    #[test]
    fn removed_entries_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("jump-list.json");
        assert!(load_removed(&file).is_empty());
        let mut removed = Vec::new();
        assert!(merge_removed(
            &mut removed,
            ["a".to_string(), "b".to_string()]
        ));
        assert!(!merge_removed(&mut removed, ["a".to_string()]));
        save_removed(&file, &removed);
        assert_eq!(load_removed(&file), vec!["a", "b"]);

        let mut many: Vec<String> = Vec::new();
        merge_removed(&mut many, (0..MAX_REMOVED + 2).map(|i| i.to_string()));
        assert_eq!(many.len(), MAX_REMOVED);
        assert_eq!(many[0], "2");
    }
}
