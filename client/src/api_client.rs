//! Client Socket IPC sincrono del terminale monolitico PDL (`acg-pdl`).
//! Comunica direttamente tramite Unix Domain Socket o TCP Stream Socket con frame binari a lunghezza prefissata.

use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use acg_shared::{
    read_frame_sync, validate_socket_addr, write_frame_sync, ApiSuccessResponse,
    PostJournalRequest, RegisterMovementRequest, SocketCommand, SocketEndpoint,
    SocketRequestEnvelope, SocketResponse, UpsertPartnerRequest,
};

use crate::config::{sanitize_pdl_identifier, PdlConfig};

fn sanitize_terminal_text(raw: &str, max_chars: usize) -> String {
    raw.chars()
        .filter(|c| !c.is_control() || *c == ' ')
        .take(max_chars)
        .collect()
}

enum NativeSocketStream {
    #[cfg(unix)]
    Unix(UnixStream),
    Tcp(TcpStream),
}

impl Read for NativeSocketStream {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            #[cfg(unix)]
            NativeSocketStream::Unix(s) => s.read(buf),
            NativeSocketStream::Tcp(s) => s.read(buf),
        }
    }
}

impl Write for NativeSocketStream {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        match self {
            #[cfg(unix)]
            NativeSocketStream::Unix(s) => s.write(buf),
            NativeSocketStream::Tcp(s) => s.write(buf),
        }
    }

    fn flush(&mut self) -> std::io::Result<()> {
        match self {
            #[cfg(unix)]
            NativeSocketStream::Unix(s) => s.flush(),
            NativeSocketStream::Tcp(s) => s.flush(),
        }
    }
}

/// Client monolitico di interconnessione su Socket verso `acg-server`.
pub struct AcgRpcClient {
    config: PdlConfig,
    endpoint: SocketEndpoint,
    stream: Mutex<Option<NativeSocketStream>>,
}

impl AcgRpcClient {
    pub fn new(config: PdlConfig) -> Result<Self, String> {
        let endpoint = validate_socket_addr(&config.socket_addr)?;
        Ok(Self {
            config,
            endpoint,
            stream: Mutex::new(None),
        })
    }

    pub fn config(&self) -> &PdlConfig {
        &self.config
    }

    pub fn reconfigure(&mut self, next: PdlConfig) -> Result<(), String> {
        let endpoint = validate_socket_addr(&next.socket_addr)?;
        if let Ok(mut guard) = self.stream.lock() {
            *guard = None;
        }
        self.endpoint = endpoint;
        self.config = next;
        Ok(())
    }

    /// Verifica connettività diretta sul socket verso `acg-server` misurando la latenza RTT.
    pub fn check_health(&self) -> Result<(u128, String), String> {
        let start = Instant::now();
        let resp = self.send_command(SocketCommand::Ping)?;
        let rtt_ms = start.elapsed().as_millis();

        match resp {
            SocketResponse::Pong(info) => Ok((rtt_ms, info.engine)),
            SocketResponse::Error(err) => Err(sanitize_terminal_text(&err.error, 240)),
            SocketResponse::Success(_) => {
                Err("CPF8005: Risposta Ping inattesa dal server socket.".into())
            }
        }
    }

    pub fn fetch_state(&self) -> Result<ApiSuccessResponse, String> {
        self.call_state_rpc(SocketCommand::GetState)
    }

    pub fn post_journal(&self, req: &PostJournalRequest) -> Result<ApiSuccessResponse, String> {
        self.call_state_rpc(SocketCommand::PostJournal(req.clone()))
    }

    pub fn register_movement(
        &self,
        req: &RegisterMovementRequest,
    ) -> Result<ApiSuccessResponse, String> {
        self.call_state_rpc(SocketCommand::RegisterMovement(req.clone()))
    }

    pub fn create_partner(&self, req: &UpsertPartnerRequest) -> Result<ApiSuccessResponse, String> {
        self.call_state_rpc(SocketCommand::CreatePartner(req.clone()))
    }

    pub fn settle_schedule(
        &self,
        schedule_id: &str,
        paid_date: &str,
    ) -> Result<ApiSuccessResponse, String> {
        self.call_state_rpc(SocketCommand::SettleSchedule {
            id: schedule_id.trim().to_string(),
            paid_date: paid_date.to_string(),
        })
    }

    pub fn reset_system(&self) -> Result<ApiSuccessResponse, String> {
        self.call_state_rpc(SocketCommand::ResetSystem)
    }

    fn call_state_rpc(&self, command: SocketCommand) -> Result<ApiSuccessResponse, String> {
        match self.send_command(command)? {
            SocketResponse::Success(ok) => Ok(ok),
            SocketResponse::Error(err) => Err(sanitize_terminal_text(&err.error, 240)),
            SocketResponse::Pong(_) => {
                Err("CPF8005: Risposta Pong inattesa su operazione contabile.".into())
            }
        }
    }

    fn build_envelope(&self, command: SocketCommand) -> SocketRequestEnvelope {
        SocketRequestEnvelope {
            workstation: sanitize_pdl_identifier(&self.config.workstation_id, "PDL-0001"),
            user: sanitize_pdl_identifier(&self.config.user_id, "CONTAB01"),
            auth_token: self
                .config
                .auth_token
                .as_ref()
                .map(|t| t.trim().to_string())
                .filter(|t| !t.is_empty()),
            command,
        }
    }

    fn connect_stream(&self) -> Result<NativeSocketStream, String> {
        let timeout = Duration::from_secs(self.config.timeout_secs.clamp(3, 120));
        match &self.endpoint {
            SocketEndpoint::Tcp(addr) => {
                let mut addrs = addr.to_socket_addrs().map_err(|e| {
                    format!("CPF8002: Risoluzione indirizzo socket TCP ({addr}) fallita: {e}")
                })?;
                let first = addrs
                    .next()
                    .ok_or_else(|| format!("CPF8002: Nessun indirizzo risolto per {addr}"))?;
                let stream = TcpStream::connect_timeout(&first, timeout).map_err(|e| {
                    format!("CPF8002: Server socket non raggiungibile (tcp://{addr}): {e}")
                })?;
                let _ = stream.set_read_timeout(Some(timeout));
                let _ = stream.set_write_timeout(Some(timeout));
                let _ = stream.set_nodelay(true);
                Ok(NativeSocketStream::Tcp(stream))
            }
            SocketEndpoint::Unix(path) => {
                #[cfg(unix)]
                {
                    let stream = UnixStream::connect(path).map_err(|e| {
                        format!("CPF8002: Unix Socket non raggiungibile (unix://{path}): {e}")
                    })?;
                    let _ = stream.set_read_timeout(Some(timeout));
                    let _ = stream.set_write_timeout(Some(timeout));
                    Ok(NativeSocketStream::Unix(stream))
                }
                #[cfg(not(unix))]
                {
                    let _ = path;
                    Err("CPF8033: Unix Domain Socket non supportato su Windows; usare tcp://host:porta.".into())
                }
            }
        }
    }

    fn send_command(&self, command: SocketCommand) -> Result<SocketResponse, String> {
        let envelope = self.build_envelope(command);
        let mut guard = self
            .stream
            .lock()
            .map_err(|_| "CPF8099: Lock connessione socket corrotto.".to_string())?;

        // Prova a riutilizzare la connessione persistente; in caso di disconnessione tenta una riconnessione trasparente.
        for attempt in 0..2 {
            if guard.is_none() {
                *guard = Some(self.connect_stream()?);
            }
            let Some(sock) = guard.as_mut() else {
                continue;
            };

            let io_res = (|| -> Result<SocketResponse, String> {
                write_frame_sync(sock, &envelope)?;
                read_frame_sync::<_, SocketResponse>(sock)
            })();

            match io_res {
                Ok(resp) => return Ok(resp),
                Err(err) => {
                    *guard = None;
                    if attempt == 1 {
                        return Err(err);
                    }
                }
            }
        }

        Err("CPF8002: Connessione al server socket fallita.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use acg_shared::{write_frame_sync, SocketHealthInfo};
    use std::net::TcpListener;

    #[test]
    fn scambio_ping_su_socket_tcp_nativo() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("Bind socket di test");
        let port = listener.local_addr().unwrap().port();

        let srv = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("Accept client");
            let req: SocketRequestEnvelope = read_frame_sync(&mut stream).expect("Lettura req");
            assert!(matches!(req.command, SocketCommand::Ping));
            let resp = SocketResponse::Pong(SocketHealthInfo {
                engine: "rust-monolith-socket-test".into(),
                transport: format!("tcp://127.0.0.1:{port}"),
                auth_required: true,
            });
            write_frame_sync(&mut stream, &resp).expect("Invio pong");
        });

        let cfg = PdlConfig {
            socket_addr: format!("tcp://127.0.0.1:{port}"),
            ..PdlConfig::default()
        };
        let client = AcgRpcClient::new(cfg).expect("Inizializzazione client socket");
        let (_rtt, engine) = client.check_health().expect("Healthcheck socket");
        assert_eq!(engine, "rust-monolith-socket-test");
        srv.join().unwrap();
    }
}
