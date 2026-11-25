//! Pont entre le serveur MCP (`gitsune --mcp`, processus lancé par un assistant de code) et
//! l'application ouverte : les outils d'écriture du serveur ne touchent jamais un dépôt
//! eux-mêmes. Ils passent la demande à Gitsune, qui la fait confirmer par l'utilisateur puis
//! l'exécute comme ses propres opérations (verrou, notifications, rechargement).
//!
//! - L'application écoute sur la boucle locale (127.0.0.1, port libre) et publie
//!   `mcp-bridge.json` (port, clé, processus) dans son dossier de configuration, lisible par
//!   l'utilisateur seul ; le fichier est retiré quand les outils d'écriture sont coupés.
//! - Une demande par connexion : une ligne JSON (`BridgeRequest` et la clé), une ligne de
//!   réponse (`BridgeReply`). Demande bornée ; clé comparée en temps constant.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;

use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Nom du fichier publié dans le dossier de configuration.
pub const FILE: &str = "mcp-bridge.json";
/// Taille maximale d'une demande.
const MAX_REQUEST: u64 = 64 * 1024;
/// Attente de la réponse de l'utilisateur, côté serveur MCP.
pub const ANSWER_TIMEOUT: Duration = Duration::from_secs(15 * 60);

/// Point de rendez-vous publié par l'application.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeInfo {
    pub port: u16,
    pub key: String,
    pub pid: u32,
}

/// Demande d'un outil d'écriture : dépôt déjà résolu (connu de Gitsune), arguments de l'outil,
/// assistant qui la fait (`clientInfo.name` de MCP).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeRequest {
    pub tool: String,
    pub repository: String,
    #[serde(default)]
    pub arguments: Value,
    #[serde(default)]
    pub client: Option<String>,
}

/// Réponse de l'application : faite ou non, et ce que l'utilisateur a vu (notifications).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeReply {
    pub ok: bool,
    pub message: String,
}

impl BridgeReply {
    pub fn refused(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            message: message.into(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    key: String,
    #[serde(flatten)]
    request: BridgeRequest,
}

/// Clé aléatoire (256 bits, en hexadécimal).
pub fn new_key() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Égalité en temps constant (longueurs publiques).
fn same_key(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

/// Publie le point de rendez-vous (`None` : le retire). Fichier lisible par l'utilisateur
/// seul sous Unix ; sous Windows, le dossier de configuration de l'utilisateur.
pub fn publish(file: &Path, info: Option<&BridgeInfo>) -> std::io::Result<()> {
    let Some(info) = info else {
        return match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        };
    };
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = file.with_extension("json.tmp");
    let _ = std::fs::remove_file(&tmp);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut out = options.open(&tmp)?;
    out.write_all(&serde_json::to_vec(info).unwrap_or_default())?;
    out.sync_all()?;
    drop(out);
    std::fs::rename(&tmp, file)
}

/// Point de rendez-vous publié, s'il y en a un.
pub fn read_info(file: &Path) -> Option<BridgeInfo> {
    serde_json::from_slice(&std::fs::read(file).ok()?).ok()
}

/// Côté application : lit la demande d'une connexion et vérifie sa clé (`None` : demande
/// illisible, trop longue ou clé fausse).
pub fn read_request(stream: &mut TcpStream, key: &str) -> Option<BridgeRequest> {
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut line = String::new();
    BufReader::new(Read::by_ref(stream).take(MAX_REQUEST))
        .read_line(&mut line)
        .ok()?;
    let envelope: Envelope = serde_json::from_str(line.trim_end()).ok()?;
    same_key(&envelope.key, key).then_some(envelope.request)
}

/// Côté application : écrit la réponse et ferme la connexion.
pub fn write_reply(stream: &mut TcpStream, reply: &BridgeReply) {
    let mut line = serde_json::to_vec(reply).unwrap_or_default();
    line.push(b'\n');
    let _ = stream.write_all(&line);
    let _ = stream.shutdown(Shutdown::Both);
}

/// Côté serveur MCP : envoie la demande à l'application et attend la réponse de
/// l'utilisateur. Erreur (en anglais, pour le modèle) : application fermée ou injoignable.
pub fn send(
    file: &Path,
    request: &BridgeRequest,
    timeout: Duration,
) -> Result<BridgeReply, String> {
    const NOT_RUNNING: &str = "Gitsune is not running, or its write tools are turned off \
        (Settings › AI › MCP server). Ask the user to open Gitsune, then try again.";
    let info = read_info(file).ok_or(NOT_RUNNING)?;
    let addr = SocketAddr::from(([127, 0, 0, 1], info.port));
    let mut stream =
        TcpStream::connect_timeout(&addr, Duration::from_secs(3)).map_err(|_| NOT_RUNNING)?;
    stream
        .set_read_timeout(Some(timeout))
        .map_err(|e| e.to_string())?;
    let mut line = serde_json::to_vec(&Envelope {
        key: info.key,
        request: request.clone(),
    })
    .map_err(|e| e.to_string())?;
    line.push(b'\n');
    stream.write_all(&line).map_err(|e| e.to_string())?;
    let mut reply = String::new();
    match BufReader::new(stream).read_line(&mut reply) {
        Ok(0) => Err("Gitsune closed the request without an answer.".into()),
        Ok(_) => serde_json::from_str(reply.trim_end())
            .map_err(|_| "unreadable answer from Gitsune".to_string()),
        Err(e)
            if matches!(
                e.kind(),
                std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
            ) =>
        {
            Err("The user did not answer in Gitsune in time.".into())
        }
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn keys_compare_in_constant_time() {
        let key = new_key();
        assert_eq!(key.len(), 64);
        assert!(same_key(&key, &key.clone()));
        assert!(!same_key(&key, &new_key()));
        assert!(!same_key("ab", "abc"));
    }

    #[test]
    fn request_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE);
        assert!(send(&file, &request(), Duration::from_secs(2)).is_err());

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let info = BridgeInfo {
            port: listener.local_addr().unwrap().port(),
            key: new_key(),
            pid: std::process::id(),
        };
        publish(&file, Some(&info)).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&file).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        assert_eq!(read_info(&file), Some(info.clone()));

        let key = info.key.clone();
        let server = std::thread::spawn(move || {
            // Mauvaise clé : connexion fermée sans réponse.
            let (mut wrong, _) = listener.accept().unwrap();
            assert!(read_request(&mut wrong, &key).is_none());
            drop(wrong);
            let (mut stream, _) = listener.accept().unwrap();
            let got = read_request(&mut stream, &key).unwrap();
            assert_eq!(got, request());
            write_reply(
                &mut stream,
                &BridgeReply {
                    ok: true,
                    message: "Branche feature/x créée".into(),
                },
            );
        });
        let mut forged = TcpStream::connect(("127.0.0.1", info.port)).unwrap();
        forged
            .write_all(b"{\"key\":\"nope\",\"tool\":\"fetch\",\"repository\":\"/r\"}\n")
            .unwrap();
        let mut rest = String::new();
        let _ = forged.read_to_string(&mut rest);
        assert!(rest.is_empty());

        let reply = send(&file, &request(), Duration::from_secs(5)).unwrap();
        assert!(reply.ok);
        server.join().unwrap();

        publish(&file, None).unwrap();
        assert!(!file.exists());
        publish(&file, None).unwrap();
    }

    fn request() -> BridgeRequest {
        BridgeRequest {
            tool: "create_branch".into(),
            repository: "/dev/app".into(),
            arguments: serde_json::json!({ "name": "feature/x" }),
            client: Some("claude-code".into()),
        }
    }
}
