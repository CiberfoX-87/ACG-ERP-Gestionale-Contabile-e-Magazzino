//! Protocollo binario Socket IPC condiviso tra server monolitico (`acg-server`) e client PDL (`acg-pdl`).
//! Sostituisce integralmente ogni trasporto HTTP/WebServer con frame a lunghezza prefissata su Unix/TCP socket.

use std::io::{Read, Write};

use serde::{de::DeserializeOwned, Deserialize, Serialize};

use crate::models::{
    ApiErrorResponse, ApiSuccessResponse, CreateScheduleRequest, CreateWarehouseItemRequest,
    PostJournalRequest, RegisterMovementRequest, UpsertPartnerRequest,
};

/// Limite massimo per singolo frame RPC sul socket (2 MiB) a prevenzione di esaurimento memoria (DoS/OOM).
pub const MAX_SOCKET_FRAME_BYTES: usize = 2 * 1024 * 1024;

/// Indirizzo predefinito del socket nativo su sistemi Unix/Linux/macOS.
#[cfg(unix)]
pub const DEFAULT_SOCKET_ADDR: &str = "unix:///tmp/acg-erp.sock";

/// Indirizzo predefinito del socket nativo su Windows.
#[cfg(not(unix))]
pub const DEFAULT_SOCKET_ADDR: &str = "tcp://127.0.0.1:9443";

/// Endpoint socket validato per la connessione diretta client/server senza webserver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SocketEndpoint {
    Unix(String),
    Tcp(String),
}

impl SocketEndpoint {
    /// Restituisce l'URI canonico dell'endpoint socket (`unix://...` oppure `tcp://...`).
    pub fn to_uri(&self) -> String {
        match self {
            SocketEndpoint::Unix(path) => format!("unix://{path}"),
            SocketEndpoint::Tcp(addr) => format!("tcp://{addr}"),
        }
    }
}

/// Comandi supportati dal protocollo RPC monolitico su socket.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", content = "payload", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SocketCommand {
    Ping,
    GetState,
    PostJournal(PostJournalRequest),
    AddWarehouseItem(CreateWarehouseItemRequest),
    RegisterMovement(RegisterMovementRequest),
    CreatePartner(UpsertPartnerRequest),
    UpdatePartner {
        id: String,
        data: UpsertPartnerRequest,
    },
    CreateSchedule(CreateScheduleRequest),
    SettleSchedule {
        id: String,
        paid_date: String,
    },
    ResetSystem,
}

/// Busta di richiesta inviata dal client monolitico PDL sul socket verso il server monolitico.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SocketRequestEnvelope {
    pub workstation: String,
    pub user: String,
    #[serde(default)]
    pub auth_token: Option<String>,
    pub command: SocketCommand,
}

/// Informazioni diagnostiche restituite dal comando `Ping` su socket nativo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SocketHealthInfo {
    pub engine: String,
    pub transport: String,
    pub auth_required: bool,
}

/// Risposta strutturata restituita dal server monolitico sul socket al client PDL.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SocketResponse {
    Pong(SocketHealthInfo),
    Success(ApiSuccessResponse),
    Error(ApiErrorResponse),
}

/// Valida un indirizzo socket nativo (`unix:///percorso.sock` o `tcp://host:porta`).
/// Rifiuta esplicitamente schemi Web (`http://`, `https://`) e caratteri di controllo.
pub fn validate_socket_addr(raw: &str) -> Result<SocketEndpoint, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(format!(
            "CPF8030: Inserire l'indirizzo socket del server (es. {DEFAULT_SOCKET_ADDR})."
        ));
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err(
            "CPF8032: L'indirizzo socket contiene spazi o caratteri di controllo non ammessi.".into(),
        );
    }

    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return Err(
            "CPF8033: Il server utilizza Socket IPC nativo (unix:// o tcp://), non un webserver HTTP.".into(),
        );
    }

    if let Some(path) = trimmed.strip_prefix("unix://") {
        if path.is_empty() || path == "/" {
            return Err("CPF8034: Percorso Unix Domain Socket non valido.".into());
        }
        if path.contains("..") {
            return Err(
                "CPF8034: Il percorso Unix Domain Socket non può contenere sequenze '..'.".into(),
            );
        }
        return Ok(SocketEndpoint::Unix(path.to_string()));
    }

    if let Some(addr) = trimmed.strip_prefix("tcp://") {
        validate_tcp_host_port(addr)?;
        return Ok(SocketEndpoint::Tcp(addr.to_string()));
    }

    Err(
        "CPF8033: Indirizzo socket non valido. Usare unix:///percorso/acg-erp.sock oppure tcp://host:porta."
            .into(),
    )
}

fn validate_tcp_host_port(addr: &str) -> Result<(), String> {
    let Some((host, port_str)) = addr.rsplit_once(':') else {
        return Err("CPF8034: Specificare host e porta nel formato tcp://host:porta.".into());
    };
    let clean_host = host.trim_matches(|c| c == '[' || c == ']');
    if clean_host.is_empty() {
        return Err("CPF8034: Host TCP non valido nell'indirizzo socket.".into());
    }
    let port: u16 = port_str
        .parse()
        .map_err(|_| "CPF8034: Porta TCP non valida (atteso 1..65535).".to_string())?;
    if port == 0 {
        return Err("CPF8034: La porta TCP deve essere compresa tra 1 e 65535.".into());
    }
    Ok(())
}

/// Codifica un messaggio in un frame `[u32 big-endian lunghezza][payload JSON]` rispettando il limite anti-DoS.
pub fn encode_frame<T: Serialize>(msg: &T) -> Result<Vec<u8>, String> {
    let payload = serde_json::to_vec(msg)
        .map_err(|e| format!("CPF8015: Serializzazione frame socket fallita: {e}"))?;

    if payload.is_empty() || payload.len() > MAX_SOCKET_FRAME_BYTES {
        return Err(format!(
            "CPF8016: Dimensione frame socket non consentita ({} byte, max {MAX_SOCKET_FRAME_BYTES}).",
            payload.len()
        ));
    }

    let len_u32 = u32::try_from(payload.len())
        .map_err(|_| "CPF8016: Overflow lunghezza frame socket.".to_string())?;
    let mut frame = Vec::with_capacity(4 + payload.len());
    frame.extend_from_slice(&len_u32.to_be_bytes());
    frame.extend_from_slice(&payload);
    Ok(frame)
}

/// Scrive un frame sincrono completo su uno stream `Write` (client PDL bloccante).
pub fn write_frame_sync<W: Write, T: Serialize>(writer: &mut W, msg: &T) -> Result<(), String> {
    let frame = encode_frame(msg)?;
    writer
        .write_all(&frame)
        .map_err(|e| format!("CPF8003: Errore invio frame su socket: {e}"))?;
    writer
        .flush()
        .map_err(|e| format!("CPF8003: Errore flush su socket: {e}"))
}

/// Legge un frame sincrono a lunghezza prefissata da uno stream `Read` applicando il tetto anti-DoS.
pub fn read_frame_sync<R: Read, T: DeserializeOwned>(reader: &mut R) -> Result<T, String> {
    let mut len_buf = [0u8; 4];
    reader
        .read_exact(&mut len_buf)
        .map_err(|e| format!("CPF8004: Errore lettura intestazione frame socket: {e}"))?;

    let frame_len = u32::from_be_bytes(len_buf) as usize;
    if frame_len == 0 || frame_len > MAX_SOCKET_FRAME_BYTES {
        return Err(format!(
            "CPF8016: Frame socket ricevuto fuori limite ({frame_len} byte, max {MAX_SOCKET_FRAME_BYTES})."
        ));
    }

    let mut payload = vec![0u8; frame_len];
    reader
        .read_exact(&mut payload)
        .map_err(|e| format!("CPF8004: Errore lettura payload frame socket: {e}"))?;

    serde_json::from_slice(&payload)
        .map_err(|e| format!("CPF8005: Payload frame socket non valido: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn valida_indirizzi_socket_nativi_e_rifiuta_http() {
        assert_eq!(
            validate_socket_addr("unix:///tmp/acg-erp.sock").unwrap(),
            SocketEndpoint::Unix("/tmp/acg-erp.sock".into())
        );
        assert_eq!(
            validate_socket_addr("tcp://127.0.0.1:9443").unwrap(),
            SocketEndpoint::Tcp("127.0.0.1:9443".into())
        );
        assert!(validate_socket_addr("http://127.0.0.1:8443").is_err());
        assert!(validate_socket_addr("https://erp.local:8443").is_err());
        assert!(validate_socket_addr("unix:///tmp/../etc/passwd").is_err());
        assert!(validate_socket_addr("tcp://127.0.0.1:0").is_err());
    }

    #[test]
    fn roundtrip_frame_binario_e_blocco_overflow() {
        let req = SocketRequestEnvelope {
            workstation: "PDL-01".into(),
            user: "CONTAB01".into(),
            auth_token: Some("token-di-test-sicuro-123456".into()),
            command: SocketCommand::Ping,
        };
        let encoded = encode_frame(&req).expect("Codifica frame valida");
        let mut cursor = Cursor::new(encoded);
        let decoded: SocketRequestEnvelope =
            read_frame_sync(&mut cursor).expect("Decodifica frame valida");
        assert_eq!(decoded.workstation, "PDL-01");
        assert!(matches!(decoded.command, SocketCommand::Ping));

        // Simula header malevolo > MAX_SOCKET_FRAME_BYTES
        let malicious_len = ((MAX_SOCKET_FRAME_BYTES as u32) + 1024).to_be_bytes();
        let mut bad_cursor = Cursor::new(malicious_len.to_vec());
        let err = read_frame_sync::<_, SocketRequestEnvelope>(&mut bad_cursor).unwrap_err();
        assert!(err.contains("CPF8016"));
    }
}
