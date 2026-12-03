//! Menu du Dock (macOS, clic droit sur l'icône de Gitsune) : l'équivalent de la Jump List de
//! Windows, avec les mêmes entrées. Il n'existe que pendant que Gitsune tourne : c'est AppKit
//! qui le demande à l'application, à chaque ouverture.
//!
//! - Le menu est un `muda::Menu` (la bibliothèque de menus de Tauri) : un clic émet son
//!   événement, que Tauri relaie à `on_menu_event`. L'identifiant de chaque entrée est son
//!   lien `gitsune://`, remis à `links::push` comme un lien venu de l'extérieur.
//! - AppKit demande le menu au délégué de l'application (`applicationDockMenu:`). Tauri ne
//!   l'expose pas : la méthode est ajoutée à la classe du délégué de tao, puis le délégué est
//!   reposé pour qu'AppKit relise ce qu'il sait faire.
//!
//! Tout se passe sur le fil principal (menu, délégué) : `update` y renvoie son travail.

use std::cell::RefCell;

use muda::{ContextMenu, Menu, MenuId, MenuItem, PredefinedMenuItem};
use objc2::runtime::{AnyClass, AnyObject, Imp, Sel};
use objc2::{ffi, sel, MainThreadMarker};
use objc2_app_kit::NSApplication;
use tauri::AppHandle;

use super::Prepared;

thread_local! {
    /// Menu courant (fil principal seulement) ; `None` : pas de menu propre à Gitsune.
    static MENU: RefCell<Option<Menu>> = const { RefCell::new(None) };
}

/// Méthode `applicationDockMenu:` ajoutée au délégué : le menu courant (non retenu : AppKit
/// ne prend pas possession d'un objet rendu par une méthode qui n'est pas `new` ou `copy`).
extern "C-unwind" fn application_dock_menu(
    _this: &AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) -> *mut AnyObject {
    MENU.with(|menu| {
        menu.borrow()
            .as_ref()
            .map_or(std::ptr::null_mut(), |menu| menu.ns_menu().cast())
    })
}

/// Branche le menu du Dock : clics relayés aux liens, méthode ajoutée au délégué. À appeler
/// une fois, depuis `setup` (fil principal, application lancée).
pub fn install(app: &AppHandle) {
    app.on_menu_event(|app, event| {
        let id = &event.id().0;
        if id.starts_with("gitsune://") {
            crate::links::push(app, [id.clone()]);
        }
    });

    let Some(mtm) = MainThreadMarker::new() else {
        log::warn!("menu du Dock : pas sur le fil principal, non installé");
        return;
    };
    let ns_app = NSApplication::sharedApplication(mtm);
    let Some(delegate) = ns_app.delegate() else {
        log::warn!("menu du Dock : application sans délégué, non installé");
        return;
    };
    let object: &AnyObject = (*delegate).as_ref();
    let class: *const AnyClass = object.class();
    let method: extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> *mut AnyObject =
        application_dock_menu;
    // SAFETY : la signature correspond aux types « @@:@ » (objet rendu ; self, _cmd, un objet).
    let added = unsafe {
        let imp: Imp = std::mem::transmute(method);
        ffi::class_addMethod(
            class.cast_mut(),
            sel!(applicationDockMenu:),
            imp,
            c"@@:@".as_ptr(),
        )
    };
    if !added.as_bool() {
        // Déjà là (tao l'implémenterait un jour) : on ne remplace rien.
        log::warn!("menu du Dock : le délégué fournit déjà applicationDockMenu:");
        return;
    }
    // AppKit retient ce que le délégué sait faire quand on le pose : le reposer. tao garde le
    // délégué en vie de son côté.
    ns_app.setDelegate(None);
    ns_app.setDelegate(Some(&delegate));
}

/// Remplace le menu (`None` : le retire), sur le fil principal.
pub fn update(app: &AppHandle, prepared: Option<Prepared>) -> Result<(), String> {
    app.run_on_main_thread(move || {
        let menu = prepared.and_then(|prepared| build(&prepared));
        MENU.with(|current| *current.borrow_mut() = menu);
    })
    .map_err(|e| e.to_string())
}

/// Menu : chaque catégorie sous son titre (grisé), séparées par un trait, puis les tâches.
fn build(prepared: &Prepared) -> Option<Menu> {
    if prepared.categories.is_empty() && prepared.tasks.is_empty() {
        return None;
    }
    let menu = Menu::new();
    let mut result = Ok(());
    let mut append = |item: &dyn muda::IsMenuItem| {
        if result.is_ok() {
            result = menu.append(item);
        }
    };
    for (index, (title, items)) in prepared.categories.iter().enumerate() {
        if index > 0 {
            append(&PredefinedMenuItem::separator());
        }
        append(&MenuItem::new(title, false, None));
        for item in items {
            append(&MenuItem::with_id(
                MenuId::new(&item.link),
                &item.title,
                true,
                None,
            ));
        }
    }
    if !prepared.tasks.is_empty() && !prepared.categories.is_empty() {
        append(&PredefinedMenuItem::separator());
    }
    for task in &prepared.tasks {
        append(&MenuItem::with_id(
            MenuId::new(&task.link),
            &task.title,
            true,
            None,
        ));
    }
    match result {
        Ok(()) => Some(menu),
        Err(e) => {
            log::warn!("menu du Dock non construit : {e}");
            None
        }
    }
}
