fn main() {
    // Sous Windows, l'icône de l'exe (barre de titre, barre des tâches, menu Démarrer) est une
    // ressource compilée ici par tauri-build depuis icons/icon.ico. tauri-build ne surveille que
    // la configuration : sans cette ligne, changer d'icône ne relance pas ce script et une
    // compilation incrémentale garde l'ancienne icône dans l'exe.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
