//! Écriture de la Jump List par le shell de Windows (COM) : `ICustomDestinationList`, une
//! entrée par raccourci `IShellLinkW` (titre dans la propriété `PKEY_Title`).
//!
//! Tout se passe sur un seul fil initialisé pour COM (`with_com`) : les interfaces créées ne
//! doivent pas en sortir.

use std::path::Path;

use windows::core::{Interface, Result, HSTRING};
use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
    COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
};
use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::{
    DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
    SetCurrentProcessExplicitAppUserModelID, ShellLink,
};

use super::JumpItem;

/// Identifiant d'application du processus (à poser avant toute fenêtre).
pub fn set_process_app_id(app_id: &str) {
    if let Err(e) = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(app_id)) } {
        log::warn!("identifiant d'application non posé : {e}");
    }
}

/// Exécute `f` avec COM initialisé sur ce fil (appartement à thread unique, comme le shell le
/// demande), puis le libère.
pub fn with_com<T>(f: impl FnOnce() -> Result<T>) -> Result<T> {
    let init = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
    // Les interfaces de `f` sont libérées à sa sortie, avant `CoUninitialize`.
    let result = f();
    if init.is_ok() {
        unsafe { CoUninitialize() };
    }
    result
}

/// Vide la Jump List de l'application.
pub fn delete(app_id: &str) -> Result<()> {
    let list: ICustomDestinationList =
        unsafe { CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)? };
    unsafe { list.DeleteList(&HSTRING::from(app_id)) }
}

/// Écriture en cours (entre `BeginList` et `CommitList`) ; abandonnée si elle n'est pas
/// validée.
pub struct Session {
    list: ICustomDestinationList,
    exe: HSTRING,
    committed: bool,
}

impl Session {
    /// Commence une écriture : renvoie aussi le nombre de places des catégories (réglage de
    /// l'utilisateur, 10 par défaut) et les liens des entrées retirées depuis la précédente.
    pub fn begin(app_id: &str, exe: &Path) -> Result<(Self, usize, Vec<String>)> {
        let list: ICustomDestinationList =
            unsafe { CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)? };
        unsafe { list.SetAppID(&HSTRING::from(app_id))? };
        let mut slots = 0u32;
        let removed: IObjectArray = unsafe { list.BeginList(&mut slots)? };
        let session = Self {
            list,
            exe: HSTRING::from(exe.as_os_str()),
            committed: false,
        };
        let links = removed_links(&removed);
        Ok((session, slots as usize, links))
    }

    /// Ajoute une catégorie (titre et entrées), dans l'ordre d'affichage.
    pub fn category(&self, title: &str, items: &[JumpItem]) -> Result<()> {
        let array = self.links(items)?;
        unsafe { self.list.AppendCategory(&HSTRING::from(title), &array) }
    }

    /// Tâches (section du bas, que l'utilisateur ne peut pas retirer).
    pub fn tasks(&self, items: &[JumpItem]) -> Result<()> {
        if items.is_empty() {
            return Ok(());
        }
        let array = self.links(items)?;
        unsafe { self.list.AddUserTasks(&array) }
    }

    pub fn commit(mut self) -> Result<()> {
        self.committed = true;
        unsafe { self.list.CommitList() }
    }

    fn links(&self, items: &[JumpItem]) -> Result<IObjectArray> {
        let collection: IObjectCollection =
            unsafe { CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)? };
        for item in items {
            unsafe { collection.AddObject(&self.link(item)?)? };
        }
        collection.cast()
    }

    /// Raccourci vers Gitsune avec le lien en argument (entre guillemets : il ne contient ni
    /// espace ni guillemet, voir `valid_link`), à l'icône de l'application.
    fn link(&self, item: &JumpItem) -> Result<IShellLinkW> {
        let link: IShellLinkW =
            unsafe { CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)? };
        unsafe {
            link.SetPath(&self.exe)?;
            link.SetArguments(&HSTRING::from(format!("\"{}\"", item.link)))?;
            link.SetIconLocation(&self.exe, 0)?;
            if !item.description.is_empty() {
                link.SetDescription(&HSTRING::from(item.description.as_str()))?;
            }
            let store: IPropertyStore = link.cast()?;
            store.SetValue(&PKEY_Title, &PROPVARIANT::from(item.title.as_str()))?;
            store.Commit()?;
        }
        Ok(link)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        if !self.committed {
            let _ = unsafe { self.list.AbortList() };
        }
    }
}

/// Liens (arguments sans guillemets) des raccourcis retirés par l'utilisateur.
fn removed_links(removed: &IObjectArray) -> Vec<String> {
    let count = unsafe { removed.GetCount() }.unwrap_or(0);
    (0..count)
        .filter_map(|i| {
            let link: IShellLinkW = unsafe { removed.GetAt(i) }.ok()?;
            let mut buffer = [0u16; super::MAX_LINK + 3];
            unsafe { link.GetArguments(&mut buffer) }.ok()?;
            let end = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
            let text = String::from_utf16_lossy(&buffer[..end]);
            let text = text.trim().trim_matches('"');
            (!text.is_empty()).then(|| text.to_string())
        })
        .collect()
}
