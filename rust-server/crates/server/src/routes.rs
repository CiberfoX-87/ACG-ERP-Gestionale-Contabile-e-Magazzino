use acg_shared::{
    ApiErrorResponse, ApiSuccessResponse, CreateScheduleRequest, CreateWarehouseItemRequest,
    PostJournalRequest, RegisterMovementRequest, SessionMeta, SettleScheduleRequest,
    UpsertPartnerRequest,
};
use axum::{
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use chrono::Utc;
use subtle::ConstantTimeEq;

use crate::error::ServerError;
use crate::repository::MariaDbRepository;

#[derive(Clone)]
pub struct AppContext {
    pub repo: MariaDbRepository,
    pub pdl_token: Option<String>,
}

/// Normalizza le intestazioni della postazione e dell'operatore in `[A-Z0-9_-]{1,32}` per prevenire injection ANSI o caratteri di controllo.
fn sanitize_pdl_id(headers: &HeaderMap, header_name: &str, default_val: &str) -> String {
    headers
        .get(header_name)
        .and_then(|v| v.to_str().ok())
        .map(|s| {
            s.trim()
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .take(32)
                .collect::<String>()
                .to_uppercase()
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_val.to_string())
}

fn session_from_headers(headers: &HeaderMap, key_id: &str) -> SessionMeta {
    let workstation = sanitize_pdl_id(headers, "x-pdl-workstation", "PDL-0001");
    let user = sanitize_pdl_id(headers, "x-pdl-user", "CONTAB01");

    SessionMeta {
        system_name: "ACG ERP SERVER (Rust)".into(),
        subsystem: "CONTAB".into(),
        workstation,
        user,
        db_engine: "MariaDB / MySQL InnoDB".into(),
        encryption: format!("GnuPG OpenPGP ({key_id})"),
        server_time: Utc::now().to_rfc3339(),
    }
}

async fn require_pdl_auth(
    State(ctx): State<AppContext>,
    request: Request,
    next: Next,
) -> Response {
    if let Some(ref expected) = ctx.pdl_token {
        let provided = request
            .headers()
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|h| h.strip_prefix("Bearer "))
            .unwrap_or("");

        let valid = provided.as_bytes().len() == expected.as_bytes().len()
            && bool::from(provided.as_bytes().ct_eq(expected.as_bytes()));

        if !valid {
            return (
                StatusCode::UNAUTHORIZED,
                Json(ApiErrorResponse {
                    ok: false,
                    code: "CPF2207".into(),
                    error: "CPF2207: Token di autenticazione PDL non valido o mancante.".into(),
                }),
            )
                .into_response();
        }
    }
    next.run(request).await
}

pub fn api_router(repo: MariaDbRepository, pdl_token: Option<String>) -> Router {
    let ctx = AppContext { repo, pdl_token };

    let protected = Router::new()
        .route("/api/state", get(get_state))
        .route("/api/journal", post(post_journal))
        .route("/api/warehouse/items", post(add_warehouse_item))
        .route("/api/warehouse/movements", post(register_movement))
        .route("/api/partners", post(create_partner))
        .route("/api/partners/:id", put(update_partner))
        .route("/api/schedule", post(create_schedule))
        .route("/api/schedule/:id/settle", post(settle_schedule))
        .route("/api/system/reset", post(reset_system))
        .layer(DefaultBodyLimit::max(2 * 1024 * 1024))
        .route_layer(middleware::from_fn_with_state(ctx.clone(), require_pdl_auth));

    Router::new()
        .route("/api/health", get(health))
        .merge(protected)
        .with_state(ctx)
}

async fn health(State(ctx): State<AppContext>) -> Result<Json<serde_json::Value>, ServerError> {
    ctx.repo.gpg().health_check().await?;
    Ok(Json(serde_json::json!({
        "ok": true,
        "engine": "rust-axum-mariadb-gpg",
        "authRequired": ctx.pdl_token.is_some()
    })))
}

async fn get_state(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
) -> Result<Json<ApiSuccessResponse>, ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let state = ctx.repo.load_full_state().await?;
    Ok(Json(ApiSuccessResponse {
        ok: true,
        session,
        state,
        message: "CPC0001: Sessione client/server sincronizzata (MariaDB cifrato GPG).".into(),
    }))
}

async fn post_journal(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
    Json(payload): Json<PostJournalRequest>,
) -> Result<(StatusCode, Json<ApiSuccessResponse>), ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .post_journal_entry(payload, &session.workstation, &session.user)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ApiSuccessResponse {
            ok: true,
            session,
            state,
            message,
        }),
    ))
}

async fn add_warehouse_item(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
    Json(payload): Json<CreateWarehouseItemRequest>,
) -> Result<(StatusCode, Json<ApiSuccessResponse>), ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .add_warehouse_item(payload, &session.workstation, &session.user)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ApiSuccessResponse {
            ok: true,
            session,
            state,
            message,
        }),
    ))
}

async fn register_movement(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
    Json(payload): Json<RegisterMovementRequest>,
) -> Result<(StatusCode, Json<ApiSuccessResponse>), ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .register_stock_movement(payload, &session.workstation, &session.user)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ApiSuccessResponse {
            ok: true,
            session,
            state,
            message,
        }),
    ))
}

async fn create_partner(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
    Json(payload): Json<UpsertPartnerRequest>,
) -> Result<(StatusCode, Json<ApiSuccessResponse>), ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .upsert_partner(payload, None, &session.workstation, &session.user)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ApiSuccessResponse {
            ok: true,
            session,
            state,
            message,
        }),
    ))
}

async fn update_partner(
    State(ctx): State<AppContext>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpsertPartnerRequest>,
) -> Result<Json<ApiSuccessResponse>, ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .upsert_partner(payload, Some(id), &session.workstation, &session.user)
        .await?;
    Ok(Json(ApiSuccessResponse {
        ok: true,
        session,
        state,
        message,
    }))
}

async fn create_schedule(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
    Json(payload): Json<CreateScheduleRequest>,
) -> Result<(StatusCode, Json<ApiSuccessResponse>), ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .add_schedule_item(payload, &session.workstation, &session.user)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(ApiSuccessResponse {
            ok: true,
            session,
            state,
            message,
        }),
    ))
}

async fn settle_schedule(
    State(ctx): State<AppContext>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<SettleScheduleRequest>,
) -> Result<Json<ApiSuccessResponse>, ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let (state, message) = ctx
        .repo
        .settle_schedule_item(&id, payload.paid_date, &session.workstation, &session.user)
        .await?;
    Ok(Json(ApiSuccessResponse {
        ok: true,
        session,
        state,
        message,
    }))
}

async fn reset_system(
    State(ctx): State<AppContext>,
    headers: HeaderMap,
) -> Result<Json<ApiSuccessResponse>, ServerError> {
    let session = session_from_headers(&headers, ctx.repo.gpg().key_id());
    let state = ctx
        .repo
        .reset_to_seed(&session.workstation, &session.user)
        .await?;
    Ok(Json(ApiSuccessResponse {
        ok: true,
        session,
        state,
        message: "CPC0999: Archivi MariaDB cifrati GPG ripristinati ai saldi iniziali.".into(),
    }))
}
