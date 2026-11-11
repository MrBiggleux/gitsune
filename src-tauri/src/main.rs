// Évite l'ouverture d'une console en plus de la fenêtre sous Windows (en release).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Serveur MCP (lancé par un assistant de code, transport stdio) : avant tout le reste,
    // l'instance unique renverrait sinon l'appel à la fenêtre ouverte.
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        std::process::exit(gitsune_lib::run_mcp());
    }
    // Programme de saisie de Git et de SSH (`GIT_ASKPASS`) pendant un transfert par le Git
    // externe : répond à la question posée en argument, puis quitte.
    if std::env::args().nth(1).as_deref() == Some(gitsune_core::external::ASKPASS_ARG) {
        std::process::exit(gitsune_lib::run_askpass());
    }
    gitsune_lib::run()
}
