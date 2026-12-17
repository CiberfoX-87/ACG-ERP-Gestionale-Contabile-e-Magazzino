//! Motore Socket IPC nativo del server monolitico `acg-server`.
//! Ascolta direttamente su Unix Domain Socket (`unix://...`) o TCP Socket (`tcp://...`)
//! senza alcun webserver HTTP, parser REST o middleware browser.

use std::io::ErrorKind;
use std::sync::Arc;
use std::time::Duration;

use acg_shared::{
    encode_frame, ApiErrorResponse, ApiSuccessResponse, SessionMeta, SocketCommand,
    SocketEndpoint, SocketHealthInfo, SocketRequestEnvelope, SocketResponse,
    MAX_SOCKET_FRAME_BYTES,
};
use chrono::Utc;
use subtle::ConstantTimeEq;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Semaphore;
use tokio::time::timeout;

use crate::error::ServerError;
use crate::repository::ErpRepository;

const SOCKET_IO_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_CONCURRENT_PDL_CONNECTIONS: usize = 256;

/// Contesto condiviso tra i worker asincroni delle connessioni socket PDL.
#[derive(Clone)]
pub struct SocketServerContext {
    pub repo: ErpRepository,
    pub pdl_token: Option<String>,
    pub transport_label: String,
}

/// Normalizza gli identificativi PDL e utente in `[A-Z0-9_-]{1,32}` per prevenire injection su log o terminale.
fn sanitize_pdl_id(raw: &str, default_val: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(32)
        .collect::<String>()
        .to_uppercase();

    if clean.is_empty() {
        default_val.to_string()
    } else {
        clean
    }
}

fn build_session_meta(ctx: &SocketServerContext, raw_ws: &str, raw_user: &str) -> SessionMeta {
    SessionMeta {
        system_name: "ACG ERP MONOLITH (Rust Socket)".into(),
        subsystem: "CONTAB".into(),
        workstation: sanitize_pdl_id(raw_ws, "PDL-0001"),
        user: sanitize_pdl_id(raw_user, "CONTAB01"),
        db_engine: ctx.repo.engine_label().into(),
        encryption: ctx.repo.encryption_label(),
        server_time: Utc::now().to_rfc3339(),
    }
}

/// Verifica il token di sessione PDL a tempo costante per evitare attacchi timing.
fn verify_pdl_auth(expected: Option<&str>, provided: Option<&str>) -> Result<(), ServerError> {
    if let Some(exp) = expected {
        let prov = provided.unwrap_or("").trim();
        let valid = prov.as_bytes().len() == exp.as_bytes().len()
            && bool::from(prov.as_bytes().ct_eq(exp.as_bytes()));
        if !valid {
            return Err(ServerError::unauthorized(
                "Token di autenticazione PDL non valido o mancante.",
            ));
        }
    }
    Ok(())
}

async fn read_socket_frame<R: AsyncRead + Unpin>(
    reader: &mut R,
) -> Result<Option<SocketRequestEnvelope>, String> {
    let mut len_buf = [0u8; 4];
    match timeout(SOCKET_IO_TIMEOUT, reader.read_exact(&mut len_buf)).await {
        Ok(Ok(_)) => {}
        Ok(Err(e)) if e.kind() == ErrorKind::UnexpectedEof => return Ok(None),
        Ok(Err(e)) => return Err(format!("Lettura intestazione frame fallita: {e}")),
        Err(_) => return Err("Timeout lettura intestazione frame socket.".into()),
    }

    let frame_len = u32::from_be_bytes(len_buf) as usize;
    if frame_len == 0 || frame_len > MAX_SOCKET_FRAME_BYTES {
        return Err(format!(
            "Dimensione frame non ammessa: {frame_len} byte (max {MAX_SOCKET_FRAME_BYTES})."
        ));
    }

    let mut payload = vec![0u8; frame_len];
    match timeout(SOCKET_IO_TIMEOUT, reader.read_exact(&mut payload)).await {
        Ok(Ok(_)) => {}
        Ok(Err(e)) => return Err(format!("Lettura payload frame fallita: {e}")),
        Err(_) => return Err("Timeout lettura payload frame socket.".into()),
    }

    let req = serde_json::from_slice::<SocketRequestEnvelope>(&payload)
        .map_err(|e| format!("Richiesta JSON sul socket malformata: {e}"))?;
    Ok(Some(req))
}

async fn write_socket_frame<W: AsyncWrite + Unpin>(
    writer: &mut W,
    resp: &SocketResponse,
) -> Result<(), String> {
    let encoded = encode_frame(resp)?;
    timeout(SOCKET_IO_TIMEOUT, writer.write_all(&encoded))
        .await
        .map_err(|_| "Timeout scrittura risposta su socket.".to_string())?
        .map_err(|e| format!("Errore scrittura risposta su socket: {e}"))?;
    timeout(SOCKET_IO_TIMEOUT, writer.flush())
        .await
        .map_err(|_| "Timeout flush risposta su socket.".to_string())?
        .map_err(|e| format!("Errore flush risposta su socket: {e}"))?;
    Ok(())
}

async fn dispatch_command(
    ctx: &SocketServerContext,
    envelope: SocketRequestEnvelope,
) -> SocketResponse {
    if matches!(envelope.command, SocketCommand::Ping) {
        return match ctx.repo.health_check().await {
            Ok(()) => SocketResponse::Pong(SocketHealthInfo {
                engine: format!("rust-monolith-socket ({})", ctx.repo.engine_label()),
                transport: ctx.transport_label.clone(),
                auth_required: ctx.pdl_token.is_some(),
            }),
            Err(err) => SocketResponse::Error(err.into_api_error()),
        };
    }

    if let Err(err) = verify_pdl_auth(ctx.pdl_token.as_deref(), envelope.auth_token.as_deref()) {
        return SocketResponse::Error(err.into_api_error());
    }

    let session = build_session_meta(ctx, &envelope.workstation, &envelope.user);

    let result: Result<(acg_shared::AccountingState, String), ServerError> = match envelope.command
    {
        SocketCommand::Ping => unreachable!(),
        SocketCommand::GetState => ctx.repo.load_full_state().await.map(|state| {
            (
                state,
                format!(
                    "CPC0001: Sessione socket monolitica sincronizzata ({}).",
                    ctx.repo.engine_label()
                ),
            )
        }),
        SocketCommand::PostJournal(req) => {
            ctx.repo
                .post_journal_entry(req, &session.workstation, &session.user)
                .await
        }
        SocketCommand::AddWarehouseItem(req) => {
            ctx.repo
                .add_warehouse_item(req, &session.workstation, &session.user)
                .await
        }
        SocketCommand::RegisterMovement(req) => {
            ctx.repo
                .register_stock_movement(req, &session.workstation, &session.user)
                .await
        }
        SocketCommand::CreatePartner(req) => {
            ctx.repo
                .upsert_partner(req, None, &session.workstation, &session.user)
                .await
        }
        SocketCommand::UpdatePartner { id, data } => {
            ctx.repo
                .upsert_partner(data, Some(id), &session.workstation, &session.user)
                .await
        }
        SocketCommand::CreateSchedule(req) => {
            ctx.repo
                .add_schedule_item(req, &session.workstation, &session.user)
                .await
        }
        SocketCommand::SettleSchedule { id, paid_date } => {
            ctx.repo
                .settle_schedule_item(&id, paid_date, &session.workstation, &session.user)
                .await
        }
        SocketCommand::ResetSystem => {
            ctx.repo
                .reset_to_seed(&session.workstation, &session.user)
                .await
                .map(|state| {
                    (
                        state,
                        "CPC0999: Archivi server monolitico ripristinati ai saldi iniziali.".into(),
                    )
                })
        }
    };

    match result {
        Ok((state, message)) => SocketResponse::Success(ApiSuccessResponse {
            ok: true,
            session,
            state,
            message,
        }),
        Err(err) => SocketResponse::Error(err.into_api_error()),
    }
}

/// Gestisce una singola connessione client PDL persistente su stream Unix o TCP.
pub async fn handle_socket_connection<S>(mut stream: S, ctx: SocketServerContext)
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    loop {
        match read_socket_frame(&mut stream).await {
            Ok(Some(envelope)) => {
                let response = dispatch_command(&ctx, envelope).await;
                if let Err(err) = write_socket_frame(&mut stream, &response).await {
                    tracing::warn!("Errore invio risposta socket PDL: {err}");
                    break;
                }
            }
            Ok(None) => break,
            Err(err) => {
                tracing::warn!("Connessione socket chiusa per errore protocollo: {err}");
                let err_resp = SocketResponse::Error(acg_shared::ApiErrorResponse {
                    ok: false,
                    code: "CPF8015".into(),
                    error: "CPF8015: Frame socket non valido o timeout di lettura.".into(),
                });
                let _ = write_socket_frame(&mut stream, &err_resp).await;
                break;
            }
        }
    }
}

/// Avvia il listener nativo su Unix Domain Socket o TCP Socket con tetto connessioni concorrenti
/// e arresto controllato su segnale CTRL+C.
pub async fn serve_socket(
    endpoint: SocketEndpoint,
    ctx: SocketServerContext,
) -> Result<(), Box<dyn std::error::Error>> {
    let conn_limiter = Arc::new(Semaphore::new(MAX_CONCURRENT_PDL_CONNECTIONS));

    match endpoint {
        SocketEndpoint::Tcp(addr) => {
            let listener = TcpListener::bind(&addr).await?;
            tracing::info!("[ACG-SERVER-MONOLITH] In ascolto su TCP Socket tcp://{addr}");
            loop {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {
                        tracing::info!("Arresto controllato server socket TCP completato.");
                        break;
                    }
                    accepted = listener.accept() => {
                        let (mut stream, peer) = accepted?;
                        let Ok(permit) = conn_limiter.clone().try_acquire_owned() else {
                            tracing::warn!("Limite connessioni PDL raggiunto ({MAX_CONCURRENT_PDL_CONNECTIONS}); rifiutato {peer}");
                            let busy_resp = SocketResponse::Error(ApiErrorResponse {
                                ok: false,
                                code: "CPF8016".into(),
                                error: "CPF8016: Server socket occupato, troppe connessioni PDL simultanee.".into(),
                            });
                            let _ = write_socket_frame(&mut stream, &busy_resp).await;
                            continue;
                        };
                        tracing::debug!("Connessione PDL accettata da {peer}");
                        let peer_ctx = ctx.clone();
                        tokio::spawn(async move {
                            let _permit = permit;
                            handle_socket_connection(stream, peer_ctx).await;
                        });
                    }
                }
            }
            Ok(())
        }
        SocketEndpoint::Unix(path_str) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                use std::path::Path;

                let sock_path = Path::new(&path_str);
                if let Some(parent) = sock_path.parent().filter(|p| !p.as_os_str().is_empty()) {
                    std::fs::create_dir_all(parent)?;
                    std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700))?;
                }
                if sock_path.exists() {
                    std::fs::remove_file(sock_path)?;
                }

                let listener = tokio::net::UnixListener::bind(sock_path)?;
                std::fs::set_permissions(sock_path, std::fs::Permissions::from_mode(0o660))?;
                tracing::info!(
                    "[ACG-SERVER-MONOLITH] In ascolto su Unix Domain Socket unix://{path_str} (permessi 0660)"
                );

                loop {
                    tokio::select! {
                        _ = tokio::signal::ctrl_c() => {
                            let _ = std::fs::remove_file(sock_path);
                            tracing::info!("Arresto controllato Unix Socket completato.");
                            break;
                        }
                        accepted = listener.accept() => {
                            let (mut stream, _) = accepted?;
                            let Ok(permit) = conn_limiter.clone().try_acquire_owned() else {
                                tracing::warn!("Limite connessioni PDL raggiunto ({MAX_CONCURRENT_PDL_CONNECTIONS}) su Unix Socket");
                                let busy_resp = SocketResponse::Error(ApiErrorResponse {
                                    ok: false,
                                    code: "CPF8016".into(),
                                    error: "CPF8016: Server socket occupato, troppe connessioni PDL simultanee.".into(),
                                });
                                let _ = write_socket_frame(&mut stream, &busy_resp).await;
                                continue;
                            };
                            let peer_ctx = ctx.clone();
                            tokio::spawn(async move {
                                let _permit = permit;
                                handle_socket_connection(stream, peer_ctx).await;
                            });
                        }
                    }
                }
                Ok(())
            }
            #[cfg(not(unix))]
            {
                let _ = (path_str, ctx, conn_limiter);
                Err("Unix Domain Socket non supportato su questa piattaforma Windows; usare tcp://127.0.0.1:9443.".into())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repository::LocalMonolithRepository;
    use acg_shared::read_frame_sync;
    use std::io::Cursor;
    use uuid::Uuid;

    fn test_ctx(vault_path: std::path::PathBuf) -> SocketServerContext {
        let repo = ErpRepository::LocalMonolith(LocalMonolithRepository::new(
            vault_path,
            b"chiave-hmac-di-test-super-lunga-32-byte-minimo",
            None,
        ));
        SocketServerContext {
            repo,
            pdl_token: Some("token-segreto-pdl-test-123456".into()),
            transport_label: "duplex-in-memory".into(),
        }
    }

    #[tokio::test]
    async fn flusso_rpc_socket_monolitico_autenticato() {
        let vault_path =
            std::env::temp_dir().join(format!("acg-test-vault-{}.dat", Uuid::new_v4()));
        let ctx = test_ctx(vault_path.clone());
        let (mut client_side, server_side) = tokio::io::duplex(256 * 1024);

        let srv_handle = tokio::spawn(handle_socket_connection(server_side, ctx));

        // 1. Ping diagnostico
        let ping_req = encode_frame(&SocketRequestEnvelope {
            workstation: "PDL-TEST".into(),
            user: "CONTAB01".into(),
            auth_token: None,
            command: SocketCommand::Ping,
        })
        .unwrap();
        client_side.write_all(&ping_req).await.unwrap();

        let mut hdr = [0u8; 4];
        client_side.read_exact(&mut hdr).await.unwrap();
        let len = u32::from_be_bytes(hdr) as usize;
        let mut buf = vec![0u8; len];
        client_side.read_exact(&mut buf).await.unwrap();
        let mut full = hdr.to_vec();
        full.extend_from_slice(&buf);
        let pong: SocketResponse = read_frame_sync(&mut Cursor::new(full)).unwrap();
        assert!(matches!(pong, SocketResponse::Pong(_)));

        // 2. GetState senza token valido deve fallire (fail-closed CPF2207)
        let unauth_req = encode_frame(&SocketRequestEnvelope {
            workstation: "PDL-TEST".into(),
            user: "CONTAB01".into(),
            auth_token: Some("errato".into()),
            command: SocketCommand::GetState,
        })
        .unwrap();
        client_side.write_all(&unauth_req).await.unwrap();
        client_side.read_exact(&mut hdr).await.unwrap();
        let len = u32::from_be_bytes(hdr) as usize;
        let mut buf2 = vec![0u8; len];
        client_side.read_exact(&mut buf2).await.unwrap();
        let mut full2 = hdr.to_vec();
        full2.extend_from_slice(&buf2);
        let denied: SocketResponse = read_frame_sync(&mut Cursor::new(full2)).unwrap();
        assert!(matches!(denied, SocketResponse::Error(ref e) if e.code == "CPF2207"));

        // 3. GetState con token valido deve restituire stato contabile completo
        let ok_req = encode_frame(&SocketRequestEnvelope {
            workstation: "PDL-TEST".into(),
            user: "CONTAB01".into(),
            auth_token: Some("token-segreto-pdl-test-123456".into()),
            command: SocketCommand::GetState,
        })
        .unwrap();
        client_side.write_all(&ok_req).await.unwrap();
        client_side.read_exact(&mut hdr).await.unwrap();
        let len = u32::from_be_bytes(hdr) as usize;
        let mut buf3 = vec![0u8; len];
        client_side.read_exact(&mut buf3).await.unwrap();
        let mut full3 = hdr.to_vec();
        full3.extend_from_slice(&buf3);
        let ok_resp: SocketResponse = read_frame_sync(&mut Cursor::new(full3)).unwrap();
        assert!(matches!(ok_resp, SocketResponse::Success(_)));

        drop(client_side);
        let _ = srv_handle.await;
        let _ = std::fs::remove_file(vault_path);
    }
}
