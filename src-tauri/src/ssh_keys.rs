//! Clés SSH ajoutées depuis un autre dossier que ~/.ssh : seuls les chemins de leurs `.pub`
//! sont retenus (`ssh-keys.json`), jamais une clé ni un secret. Les clés restent à leur place.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct ImportedKeys {
    file: PathBuf,
    /// Lecture puis écriture du fichier sans entrelacement.
    lock: Mutex<()>,
}

impl ImportedKeys {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            lock: Mutex::new(()),
        }
    }

    fn read(&self) -> Vec<PathBuf> {
        std::fs::read_to_string(&self.file)
            .ok()
            .and_then(|text| serde_json::from_str::<Vec<PathBuf>>(&text).ok())
            .unwrap_or_default()
    }

    fn write(&self, paths: &[PathBuf]) -> std::io::Result<()> {
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string_pretty(paths).unwrap_or_else(|_| "[]".into());
        std::fs::write(&self.file, text)
    }

    pub fn paths(&self) -> Vec<PathBuf> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        self.read()
    }

    pub fn add(&self, public: &Path) -> std::io::Result<()> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut paths = self.read();
        if !paths.iter().any(|p| p == public) {
            paths.push(public.to_path_buf());
            self.write(&paths)?;
        }
        Ok(())
    }

    /// Oublie la clé dont la clé privée est `private` (les fichiers ne sont pas touchés).
    pub fn remove(&self, private: &Path) -> std::io::Result<()> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut paths = self.read();
        let before = paths.len();
        paths.retain(|p| p.with_extension("") != private);
        if paths.len() != before {
            self.write(&paths)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ajout_sans_doublon_et_oubli() {
        let dir = tempfile::tempdir().unwrap();
        let store = ImportedKeys::new(dir.path().join("config").join("ssh-keys.json"));
        let key = dir.path().join("cles").join("id_travail.pub");
        store.add(&key).unwrap();
        store.add(&key).unwrap();
        assert_eq!(store.paths(), vec![key.clone()]);
        store.remove(&key.with_extension("")).unwrap();
        assert!(store.paths().is_empty());
    }
}
