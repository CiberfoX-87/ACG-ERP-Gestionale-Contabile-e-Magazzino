//! Gestione centralizzata e sanitizzata degli errori del server monolitico su Socket IPC.

use acg_shared::ApiErrorResponse;
use thiserror::Error;

/// Errori applicativi e infrastrutturali del server monolitico `acg-server`.
#[derive(Debug, Error)]
pub enum ServerError {
    #[error("{code}: {message}")]
    Business {
        code: &'static str,
        message: String,
    },

    #[error("CPF2207: {0}")]
    Unauthorized(String),

    #[error("CPF8101: Errore crittografia GPG: {0}")]
    Gpg(String),

    #[error("CPF9002: Errore persistenza archivio monolitico locale: {0}")]
    Storage(String),

    #[error("CPF9001: Errore database MariaDB/MySQL: {0}")]
    Database(#[from] sqlx::Error),
}

impl ServerError {
    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self::Business {
            code,
            message: message.into(),
        }
    }

    pub fn not_found(code: &'static str, message: impl Into<String>) -> Self {
        Self::Business {
            code,
            message: message.into(),
        }
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::Unauthorized(message.into())
    }

    /// Converte l'errore interno in un payload sicuro da restituire al client PDL sul socket,
    /// registrando nei log lato server eventuali dettagli infrastrutturali senza esporli all'esterno.
    pub fn into_api_error(self) -> ApiErrorResponse {
        match self {
            ServerError::Business { code, message } => ApiErrorResponse {
                ok: false,
                code: code.to_string(),
                error: format!("{code}: {message}"),
            },
            ServerError::Unauthorized(msg) => ApiErrorResponse {
                ok: false,
                code: "CPF2207".to_string(),
                error: format!("CPF2207: {msg}"),
            },
            ServerError::Gpg(msg) => {
                tracing::error!(error = %msg, "Errore interno servizio crittografico GPG");
                ApiErrorResponse {
                    ok: false,
                    code: "CPF8101".to_string(),
                    error: "CPF8101: Errore interno servizio crittografico GPG.".to_string(),
                }
            }
            ServerError::Storage(msg) => {
                tracing::error!(error = %msg, "Errore interno archivio monolitico locale");
                ApiErrorResponse {
                    ok: false,
                    code: "CPF9002".to_string(),
                    error: "CPF9002: Errore interno archivio monolitico locale.".to_string(),
                }
            }
            ServerError::Database(err) => {
                tracing::error!(error = %err, "Errore interno persistenza database MariaDB/MySQL");
                ApiErrorResponse {
                    ok: false,
                    code: "CPF9001".to_string(),
                    error: "CPF9001: Errore interno persistenza database.".to_string(),
                }
            }
        }
    }
}
