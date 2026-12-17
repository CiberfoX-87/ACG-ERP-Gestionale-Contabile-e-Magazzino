//! Punto di ingresso del server monolitico `acg-server` su Socket IPC nativo.
//! Nessun webserver HTTP integrato: i client monolitici `acg-pdl` comunicano direttamente su Unix/TCP socket.

mod error;
mod gpg;
mod repository;
mod socket_server;

use std::path::PathBuf;

use acg_shared::{validate_socket_addr, DEFAULT_SOCKET_ADDR};
use sqlx::mysql::MySqlPoolOptions;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::gpg::GpgCryptoService;
use crate::repository::{ErpRepository, LocalMonolithRepository, MariaDbRepository};
use crate::socket_server::SocketServerContext;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "acg_server=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let raw_socket = std::env::var("ACG_SOCKET_ADDR")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_SOCKET_ADDR.to_string());

    let endpoint = validate_socket_addr(&raw_socket).map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("Configurazione ACG_SOCKET_ADDR non valida ({raw_socket}): {e}"),
        )
    })?;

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

    match pdl_token.as_deref() {
        Some(token) if token.trim().len() < 16 => {
            return Err("ACG_PDL_TOKEN deve avere almeno 16 caratteri per sicurezza.".into());
        }
        Some(_) => {}
        None if allow_insecure_dev => {
            tracing::warn!(
                "ATTENZIONE: ACG_ALLOW_INSECURE_DEV=true e ACG_PDL_TOKEN assente — autenticazione PDL sul socket disabilitata!"
            );
        }
        None => {
            return Err(
                "Variabile ACG_PDL_TOKEN obbligatoria (>= 16 caratteri). Impostare ACG_ALLOW_INSECURE_DEV=true solo per sviluppo locale isolato.".into(),
            );
        }
    }

    let gpg_binary = std::env::var("GPG_BINARY").unwrap_or_else(|_| "gpg".into());
    let gpg_homedir = std::env::var("GPG_HOMEDIR").unwrap_or_else(|_| "./gnupg-vault".into());
    let gpg_recipient = std::env::var("GPG_RECIPIENT")
        .ok()
        .filter(|s| !s.trim().is_empty());
    let gpg_passphrase = std::env::var("GPG_PASSPHRASE").ok();

    let gpg_service = if let Some(recipient) = gpg_recipient {
        tracing::info!("Inizializzazione servizio GnuPG ({gpg_homedir})...");
        let service = GpgCryptoService::new(
            gpg_binary,
            gpg_homedir,
            recipient,
            gpg_passphrase,
            hmac_secret.as_bytes(),
        );
        service.health_check().await?;
        tracing::info!("Chiave GPG verificata e attiva ({})", service.key_id());
        Some(service)
    } else {
        None
    };

    let database_url = std::env::var("DATABASE_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "file://./data/acg-monolith-vault.dat".to_string());

    let repo = if database_url.starts_with("mysql://") || database_url.starts_with("mariadb://") {
        let gpg = gpg_service.ok_or(
            "Variabile GPG_RECIPIENT obbligatoria in modalità database MariaDB/MySQL.",
        )?;
        tracing::info!("Connessione a MariaDB / MySQL...");
        let pool = MySqlPoolOptions::new()
            .max_connections(16)
            .connect(&database_url)
            .await?;
        sqlx::migrate!("./migrations").run(&pool).await?;
        tracing::info!("Migrazioni schema MariaDB applicate.");
        let maria = MariaDbRepository::new(pool, gpg);
        maria.bootstrap_if_empty().await?;
        ErpRepository::MariaDb(maria)
    } else {
        if gpg_service.is_none() && !allow_insecure_dev {
            return Err(
                "Variabile GPG_RECIPIENT obbligatoria per cifrare l'archivio monolitico locale (oppure ACG_ALLOW_INSECURE_DEV=true solo in sviluppo isolato).".into(),
            );
        }
        let vault_path_str = database_url
            .strip_prefix("file://")
            .unwrap_or(&database_url);
        let vault_path = PathBuf::from(vault_path_str);
        tracing::info!(
            "Avvio archivio monolitico locale su {}...",
            vault_path.display()
        );
        let monolith = LocalMonolithRepository::new(vault_path, hmac_secret.as_bytes(), gpg_service);
        monolith.bootstrap_if_empty().await?;
        ErpRepository::LocalMonolith(monolith)
    };

    tracing::info!(
        "Persistenza attiva: {} ({})",
        repo.engine_label(),
        repo.encryption_label()
    );

    let ctx = SocketServerContext {
        repo,
        pdl_token,
        transport_label: endpoint.to_uri(),
    };

    socket_server::serve_socket(endpoint, ctx).await?;
    Ok(())
}
