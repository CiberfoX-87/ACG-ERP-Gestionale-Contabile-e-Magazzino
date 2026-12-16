use acg_shared::ApiErrorResponse;
use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ServerError {
    #[error("{code}: {message}")]
    Business {
        status: StatusCode,
        code: &'static str,
        message: String,
    },

    #[error("CPF8101: Errore crittografia GPG: {0}")]
    Gpg(String),

    #[error("CPF9001: Errore database MariaDB/MySQL: {0}")]
    Database(#[from] sqlx::Error),
}

impl ServerError {
    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self::Business {
            status: StatusCode::BAD_REQUEST,
            code,
            message: message.into(),
        }
    }

    pub fn not_found(code: &'static str, message: impl Into<String>) -> Self {
        Self::Business {
            status: StatusCode::NOT_FOUND,
            code,
            message: message.into(),
        }
    }
}

impl IntoResponse for ServerError {
    fn into_response(self) -> Response {
        match self {
            ServerError::Business {
                status,
                code,
                message,
            } => (
                status,
                Json(ApiErrorResponse {
                    ok: false,
                    code: code.to_string(),
                    error: format!("{code}: {message}"),
                }),
            )
                .into_response(),
            ServerError::Gpg(msg) => {
                tracing::error!(error = %msg, "Errore interno servizio crittografico GPG");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(ApiErrorResponse {
                        ok: false,
                        code: "CPF8101".to_string(),
                        error: "CPF8101: Errore interno servizio crittografico GPG.".to_string(),
                    }),
                )
                    .into_response()
            }
            ServerError::Database(err) => {
                tracing::error!(error = %err, "Errore interno persistenza database MariaDB/MySQL");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(ApiErrorResponse {
                        ok: false,
                        code: "CPF9001".to_string(),
                        error: "CPF9001: Errore interno persistenza database.".to_string(),
                    }),
                )
                    .into_response()
            }
        }
    }
}
