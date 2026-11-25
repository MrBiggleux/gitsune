//! Côté application du pont MCP (`gitsune_core::mcp_bridge`) : écoute sur la boucle locale,
//! publie `mcp-bridge.json` tant que les outils d'écriture sont activés, et passe chaque
//! demande à l'interface (`gitsune://mcp-request`), qui la fait confirmer et l'exécute par
//! `actions.ts`, puis répond par `mcp_reply`. Sans réponse à temps, la demande est refusée.

use std::collections::HashMap;
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use gitsune_core::mcp_bridge::{self, BridgeInfo, BridgeReply, BridgeRequest};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

/// Événement Tauri d'une demande à confirmer.
pub const MCP_REQUEST: &str = "gitsune://mcp-request";
/// Attente de la réponse de l'utilisateur (un peu moins que le serveur MCP).
const ANSWER_TIMEOUT: Duration = Duration::from_secs(14 * 60);

/// Demande transmise à l'interface.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpRequest {
    pub id: String,
    pub tool: String,
    pub repository: String,
    pub arguments: Value,
    pub client: Option<String>,
}

pub struct Bridge {
    file: PathBuf,
    info: BridgeInfo,
    app: AppHandle,
    published: AtomicBool,
    pending: Mutex<HashMap<String, mpsc::Sender<BridgeReply>>>,
}

impl Bridge {
    /// Écoute sur 127.0.0.1 (port libre) ; rien n'est publié avant `publish(true)`.
    pub fn start(app: AppHandle, file: PathBuf) -> std::io::Result<Arc<Self>> {
        let listener = TcpListener::bind(("127.0.0.1", 0))?;
        let bridge = Arc::new(Self {
            file,
            info: BridgeInfo {
                port: listener.local_addr()?.port(),
                key: mcp_bridge::new_key(),
                pid: std::process::id(),
            },
            app,
            published: AtomicBool::new(false),
            pending: Mutex::new(HashMap::new()),
        });
        let serving = bridge.clone();
        std::thread::Builder::new()
            .name("mcp-bridge".into())
            .spawn(move || {
                for stream in listener.incoming().flatten() {
                    let bridge = serving.clone();
                    let _ = std::thread::Builder::new()
                        .name("mcp-request".into())
                        .spawn(move || bridge.serve(stream));
                }
            })?;
        Ok(bridge)
    }

    /// Publie (ou retire) le point de rendez-vous : outils d'écriture activés ou non.
    pub fn publish(&self, on: bool) {
        self.published.store(on, Ordering::SeqCst);
        if let Err(e) = mcp_bridge::publish(&self.file, on.then_some(&self.info)) {
            log::warn!("pont MCP : {} non écrit : {e}", self.file.display());
        }
    }

    /// Réponse de l'interface à une demande (`false` : demande inconnue ou expirée).
    pub fn answer(&self, id: &str, reply: BridgeReply) -> bool {
        let sender = self.pending.lock().ok().and_then(|mut p| p.remove(id));
        sender.is_some_and(|s| s.send(reply).is_ok())
    }

    fn serve(&self, mut stream: TcpStream) {
        let Some(request) = mcp_bridge::read_request(&mut stream, &self.info.key) else {
            return;
        };
        let reply = if self.published.load(Ordering::SeqCst) {
            self.ask(request)
        } else {
            BridgeReply::refused("Write tools are turned off in Gitsune.")
        };
        mcp_bridge::write_reply(&mut stream, &reply);
    }

    fn ask(&self, request: BridgeRequest) -> BridgeReply {
        let BridgeRequest {
            tool,
            repository,
            arguments,
            client,
        } = request;
        log::info!("pont MCP : {tool} demandé par {client:?} sur {repository}");
        let id = uuid::Uuid::new_v4().simple().to_string();
        let (sender, receiver) = mpsc::channel();
        if let Ok(mut pending) = self.pending.lock() {
            pending.insert(id.clone(), sender);
        }
        let emitted = self.app.emit(
            MCP_REQUEST,
            McpRequest {
                id: id.clone(),
                tool,
                repository,
                arguments,
                client,
            },
        );
        let reply = match emitted {
            Ok(()) => receiver.recv_timeout(ANSWER_TIMEOUT).unwrap_or_else(|_| {
                BridgeReply::refused("No answer from the user in Gitsune: request dropped.")
            }),
            Err(_) => BridgeReply::refused("Gitsune could not show the request."),
        };
        if let Ok(mut pending) = self.pending.lock() {
            pending.remove(&id);
        }
        reply
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        if self.published.load(Ordering::SeqCst) {
            let _ = mcp_bridge::publish(&self.file, None);
        }
    }
}
