use std::fs;
use std::time::{Duration, Instant};

use acg_shared::{
    ApiErrorResponse, ApiSuccessResponse, PostJournalRequest, RegisterMovementRequest,
    SettleScheduleRequest, UpsertPartnerRequest,
};
use reqwest::blocking::{Client, RequestBuilder};
use reqwest::{Certificate, Identity};
use serde::Serialize;

use crate::config::{sanitize_pdl_identifier, validate_server_url, PdlConfig};

fn sanitize_terminal_text(raw: &str, max_chars: usize) -> String {
    raw.chars()
        .filter(|c| !c.is_control() || *c == ' ')
        .take(max_chars)
        .collect()
}

pub struct AcgRpcClient {
    http: Client,
    config: PdlConfig,
}

impl AcgRpcClient {
    pub fn new(config: PdlConfig) -> Result<Self, String> {
        let http = build_http_client(&config)?;
        Ok(Self { http, config })
    }

    pub fn config(&self) -> &PdlConfig {
        &self.config
    }

    pub fn reconfigure(&mut self, next: PdlConfig) -> Result<(), String> {
        let http = build_http_client(&next)?;
        self.http = http;
        self.config = next;
        Ok(())
    }

    /// Verifica connettività di rete/TLS verso il server Rust e stato MariaDB+GPG.
    pub fn check_health(&self) -> Result<(u128, String), String> {
        let url = format!("{}/api/health", self.config.server_url);
        let start = Instant::now();
        let resp = self
            .http
            .get(&url)
            .send()
            .map_err(|e| format!("CPF8002: Server non raggiungibile ({url}): {e}"))?;
        let rtt_ms = start.elapsed().as_millis();

        if !resp.status().is_success() {
            return Err(format!("CPF8006: Healthcheck HTTP {}", resp.status()));
        }
        let body: serde_json::Value = resp
            .json()
            .map_err(|e| format!("CPF8005: Risposta healthcheck non valida: {e}"))?;
        let engine = body
            .get("engine")
            .and_then(|v| v.as_str())
            .unwrap_or("rust-axum-mariadb-gpg");
        Ok((rtt_ms, engine.to_string()))
    }

    pub fn fetch_state(&self) -> Result<ApiSuccessResponse, String> {
        let url = format!("{}/api/state", self.config.server_url);
        let resp = self
            .apply_pdl_headers(self.http.get(&url))
            .send()
            .map_err(|e| format!("CPF8002: Server Rust non raggiungibile ({url}): {e}"))?;

        self.decode_response(resp)
    }

    pub fn post_journal(&self, req: &PostJournalRequest) -> Result<ApiSuccessResponse, String> {
        self.post_json("/api/journal", req)
    }

    pub fn register_movement(
        &self,
        req: &RegisterMovementRequest,
    ) -> Result<ApiSuccessResponse, String> {
        self.post_json("/api/warehouse/movements", req)
    }

    pub fn create_partner(&self, req: &UpsertPartnerRequest) -> Result<ApiSuccessResponse, String> {
        self.post_json("/api/partners", req)
    }

    pub fn settle_schedule(
        &self,
        schedule_id: &str,
        paid_date: &str,
    ) -> Result<ApiSuccessResponse, String> {
        let encoded_id = urlencoding::encode(schedule_id.trim());
        let path = format!("/api/schedule/{encoded_id}/settle");
        let payload = SettleScheduleRequest {
            paid_date: paid_date.to_string(),
        };
        self.post_json(&path, &payload)
    }

    pub fn reset_system(&self) -> Result<ApiSuccessResponse, String> {
        self.post_json("/api/system/reset", &serde_json::json!({}))
    }

    fn apply_pdl_headers(&self, mut req: RequestBuilder) -> RequestBuilder {
        let ws = sanitize_pdl_identifier(&self.config.workstation_id, "PDL-0001");
        let usr = sanitize_pdl_identifier(&self.config.user_id, "CONTAB01");
        req = req
            .header("X-PDL-Workstation", ws)
            .header("X-PDL-User", usr);

        if let Some(ref token) = self.config.auth_token {
            if !token.trim().is_empty() {
                req = req.bearer_auth(token.trim());
            }
        }
        req
    }

    fn post_json<T: Serialize>(
        &self,
        path: &str,
        body: &T,
    ) -> Result<ApiSuccessResponse, String> {
        let url = format!("{}{path}", self.config.server_url);
        let resp = self
            .apply_pdl_headers(self.http.post(&url))
            .json(body)
            .send()
            .map_err(|e| format!("CPF8003: Errore trasmissione verso server ({url}): {e}"))?;

        self.decode_response(resp)
    }

    fn decode_response(&self, resp: reqwest::blocking::Response) -> Result<ApiSuccessResponse, String> {
        let status = resp.status();
        let text = resp
            .text()
            .map_err(|e| format!("CPF8004: Errore lettura risposta server: {e}"))?;

        if status.is_success() {
            serde_json::from_str::<ApiSuccessResponse>(&text)
                .map_err(|e| format!("CPF8005: Risposta JSON non valida dal server: {e}"))
        } else if let Ok(err) = serde_json::from_str::<ApiErrorResponse>(&text) {
            Err(sanitize_terminal_text(&err.error, 240))
        } else {
            let safe_snippet = sanitize_terminal_text(&text, 240);
            Err(format!("CPF8099: Errore HTTP {status}: {safe_snippet}"))
        }
    }
}

fn build_http_client(config: &PdlConfig) -> Result<Client, String> {
    validate_server_url(&config.server_url)?;
    let mut builder = Client::builder().timeout(Duration::from_secs(config.timeout_secs.clamp(3, 120)));

    if let Some(ref ca_path) = config.ca_cert_path {
        let clean = ca_path.trim();
        if !clean.is_empty() {
            let pem = fs::read(clean)
                .map_err(|e| format!("CPF8020: Lettura certificato CA ({clean}) fallita: {e}"))?;
            let cert = Certificate::from_pem(&pem)
                .map_err(|e| format!("CPF8021: Certificato CA PEM non valido: {e}"))?;
            builder = builder.add_root_certificate(cert);
        }
    }

    if let Some(ref id_path) = config.client_identity_pem {
        let clean = id_path.trim();
        if !clean.is_empty() {
            let pem = fs::read(clean)
                .map_err(|e| format!("CPF8022: Lettura identità mTLS ({clean}) fallita: {e}"))?;
            let identity = Identity::from_pem(&pem)
                .map_err(|e| format!("CPF8023: Identità client mTLS PEM non valida: {e}"))?;
            builder = builder.identity(identity);
        }
    }

    builder
        .build()
        .map_err(|e| format!("CPF8001: Impossibile inizializzare client HTTP/TLS PDL: {e}"))
}
