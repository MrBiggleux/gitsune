// Évite l'ouverture d'une console en plus de la fenêtre sous Windows (en release).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Serveur MCP (lancé par un assistant de code, transport stdio) : avant tout le reste,
    // l'instance unique renverrait sinon l'appel à la fenêtre ouverte.
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        std::process::exit(gitsune_lib::run_mcp());
    }
    gitsune_lib::run()
}
