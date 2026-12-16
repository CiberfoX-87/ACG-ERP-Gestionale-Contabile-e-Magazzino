mod error;
mod gpg;
mod repository;
mod routes;

use std::net::SocketAddr;

use axum::http::HeaderValue;
use sqlx::mysql::MySqlPoolOptions;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::gpg::GpgCryptoService;
use crate::repository::MariaDbRepository;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "acg_server=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let database_url = std::env::var("DATABASE_URL")
        .expect("Variabile DATABASE_URL obbligatoria (es. mysql://user:pass@127.0.0.1:3306/acg_erp?ssl-mode=REQUIRED)");
    let bind_addr: SocketAddr = std::env::var("SERVER_BIND_ADDR")
        .unwrap_or_else(|_| "0.0.0.0:8443".into())
        .parse()?;

    let gpg_binary = std::env::var("GPG_BINARY").unwrap_or_else(|_| "gpg".into());
    let gpg_homedir = std::env::var("GPG_HOMEDIR").unwrap_or_else(|_| "./gnupg-vault".into());
    let gpg_recipient = std::env::var("GPG_RECIPIENT")
        .expect("Variabile GPG_RECIPIENT obbligatoria (fingerprint o email chiave OpenPGP)");
    let gpg_passphrase = std::env::var("GPG_PASSPHRASE").ok();
    let hmac_secret = std::env::var("BLIND_INDEX_HMAC_KEY")
        .expect("Variabile BLIND_INDEX_HMAC_KEY obbligatoria (chiave segreta random minimo 32 byte)");

    if hmac_secret.trim().len() < 32 {
        return Err("BLIND_INDEX_HMAC_KEY deve avere almeno 32 caratteri per sicurezza HMAC.".into());
    }

    let pdl_token = std::env::var("ACG_PDL_TOKEN")
        .ok()
        .filter(|s| !s.trim().is_empty());

    let allow_insecure_dev = std::env::var("ACG_ALLOW_INSECURE_DEV")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false);

    if let Some(ref token) = pdl_token {
        if token.trim().len() < 16 {
            return Err("ACG_PDL_TOKEN deve avere almeno 16 caratteri per sicurezza.".into());
        }
    } else if allow_insecure_dev {
        tracing::warn!(
            "ATTENZIONE: ACG_ALLOW_INSECURE_DEV=true e ACG_PDL_TOKEN assente — autenticazione Bearer PDL disabilitata!"
        );
    } else {
        return Err(
            "Variabile ACG_PDL_TOKEN obbligatoria (>= 16 caratteri). Impostare ACG_ALLOW_INSECURE_DEV=true solo per sviluppo locale isolato.".into(),
        );
    }

    tracing::info!("Inizializzazione servizio GnuPG ({gpg_homedir})...");
    let gpg = GpgCryptoService::new(
        gpg_binary,
        gpg_homedir,
        gpg_recipient,
        gpg_passphrase,
        hmac_secret.as_bytes(),
    );
    gpg.health_check().await?;
    tracing::info!("Chiave GPG verificata e attiva ({})", gpg.key_id());

    tracing::info!("Connessione a MariaDB / MySQL...");
    let pool = MySqlPoolOptions::new()
        .max_connections(16)
        .connect(&database_url)
        .await?;

    sqlx::migrate!("./migrations").run(&pool).await?;
    tracing::info!("Migrazioni schema MariaDB applicate.");

    let repo = MariaDbRepository::new(pool, gpg);
    repo.bootstrap_if_empty().await?;
    tracing::info!("Archivi MariaDB cifrati GPG pronti.");

    let cors = match std::env::var("ALLOWED_ORIGINS") {
        Ok(raw) if !raw.trim().is_empty() => {
            let origins: Vec<HeaderValue> = raw
                .split(',')
                .filter_map(|o| HeaderValue::from_str(o.trim()).ok())
                .collect();
            CorsLayer::new().allow_origin(origins)
        }
        _ => CorsLayer::new(),
    };

    let app = routes::api_router(repo, pdl_token)
        .layer(TraceLayer::new_for_http())
        .layer(cors);

    tracing::info!("[ACG-ERP-SERVER] In ascolto su http://{bind_addr}");
    let listener = tokio::net::TcpListener::bind(bind_addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}
