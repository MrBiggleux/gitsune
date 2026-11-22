// Évite l'ouverture d'une console en plus de la fenêtre sous Windows (en release).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Serveur MCP (lancé par un assistant de code, transport stdio) : avant tout le reste,
    // l'instance unique renverrait sinon l'appel à la fenêtre ouverte.
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        std::process::exit(gitsune_lib::run_mcp());
    }
    // Programme de saisie de Git et de SSH (`GIT_ASKPASS`) pendant un transfert par le Git
    // externe : répond à la question posée en argument, puis quitte. Git le lance avec la
    // question pour seul argument (sans `--askpass`) : reconnu à la variable de l'opération.
    let args: Vec<String> = std::env::args().collect();
    let in_operation = std::env::var_os(gitsune_core::external::ASKPASS_ENV).is_some();
    if let Some(prompt) = gitsune_core::external::askpass_prompt(&args, in_operation) {
        std::process::exit(gitsune_lib::run_askpass(&prompt));
    }
    gitsune_lib::run()
}
