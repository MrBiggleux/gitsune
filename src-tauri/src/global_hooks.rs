//! Hooks globaux de Gitsune : dossier appliqué à tous les dépôts et hooks désactivés,
//! dans `global-hooks.json` (dossier de configuration de l'application).

use std::path::PathBuf;
use std::sync::Mutex;

use gitsune_core::types::GlobalHooks;
use gitsune_core::{err, Error};

pub struct GlobalHooksStore {
    file: PathBuf,
    state: Mutex<GlobalHooks>,
}

impl GlobalHooksStore {
    pub fn load(file: PathBuf) -> Self {
        let state = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            file,
            state: Mutex::new(state),
        }
    }

    pub fn get(&self) -> GlobalHooks {
        self.state.lock().map(|s| s.clone()).unwrap_or_default()
    }

    /// Dossier proposé par défaut, à côté de la configuration de l'application.
    pub fn default_dir(&self) -> PathBuf {
        self.file
            .parent()
            .map(|d| d.join("hooks"))
            .unwrap_or_else(|| PathBuf::from("hooks"))
    }

    pub fn update(&self, change: impl FnOnce(&mut GlobalHooks)) -> Result<GlobalHooks, Error> {
        let mut state = self.state.lock().map_err(|e| err!(Task).detail(e))?;
        change(&mut state);
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(&*state).map_err(|e| err!(Io).detail(e))?;
        std::fs::write(&self.file, text)?;
        Ok(state.clone())
    }
}
