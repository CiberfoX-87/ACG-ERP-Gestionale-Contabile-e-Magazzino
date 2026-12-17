//! Configurazione del client monolitico PDL (`acg-pdl`) per connessione diretta su Socket IPC.

use std::fs;
use std::io::Write;
use std::path::PathBuf;

use acg_shared::{validate_socket_addr, DEFAULT_SOCKET_ADDR};
use serde::{Deserialize, Serialize};

/// Parametri di collegamento della Postazione di Lavoro (PDL) verso il server monolitico.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdlConfig {
    pub socket_addr: String,
    pub workstation_id: String,
    pub user_id: String,
    #[serde(default)]
    pub auth_token: Option<String>,
    #[serde(default = "default_timeout")]
    pub timeout_secs: u64,
}

fn default_timeout() -> u64 {
    15
}

/// Normalizza l'identificativo PDL o utente in `[A-Z0-9_-]{1,32}`.
pub fn sanitize_pdl_identifier(raw: &str, fallback: &str) -> String {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(32)
        .collect::<String>()
        .to_uppercase();
    if clean.is_empty() {
        fallback.to_string()
    } else {
        clean
    }
}

/// Rileva l'ID PDL predefinito derivandolo dal nome host della postazione.
pub fn detect_default_workstation() -> String {
    let raw = hostname::get()
        .ok()
        .and_then(|s| s.into_string().ok())
        .unwrap_or_else(|| "0001".into());

    let clean: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(10)
        .collect::<String>()
        .to_uppercase();

    if clean.is_empty() {
        "PDL-0001".into()
    } else {
        format!("PDL-{clean}")
    }
}

impl Default for PdlConfig {
    fn default() -> Self {
        Self {
            socket_addr: DEFAULT_SOCKET_ADDR.into(),
            workstation_id: detect_default_workstation(),
            user_id: "CONTAB01".into(),
            auth_token: None,
            timeout_secs: default_timeout(),
        }
    }
}

/// Percorso del file di profilo utente locale (permessi `0600` su sistemi POSIX).
pub fn user_profile_path() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata)
            .join("ACG-ERP")
            .join("pdl-config.toml");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join(".config")
            .join("acg-pdl")
            .join("config.toml");
    }
    PathBuf::from("pdl-config.toml")
}

/// Elenco ordinato dei file configurazione esaminati all'avvio.
pub fn candidate_config_paths() -> Vec<PathBuf> {
    let mut paths = vec![PathBuf::from("pdl-config.toml"), user_profile_path()];
    paths.push(PathBuf::from("/etc/acg-pdl/config.toml"));
    paths
}

/// Parametri passati da riga di comando per sovrascrivere la configurazione locale.
pub struct CliOverrides {
    pub socket: Option<String>,
    pub workstation: Option<String>,
    pub user: Option<String>,
    pub token: Option<String>,
    pub config: Option<PathBuf>,
}

impl PdlConfig {
    pub fn load(overrides: CliOverrides) -> Self {
        let mut cfg = Self::default();

        let search_paths = if let Some(custom) = overrides.config {
            vec![custom]
        } else {
            candidate_config_paths()
        };

        if let Some(parsed) = search_paths
            .into_iter()
            .filter(|p| p.exists())
            .filter_map(|p| fs::read_to_string(p).ok())
            .find_map(|raw| toml::from_str::<PdlConfig>(&raw).ok())
        {
            cfg = parsed;
        }

        if let Some(v) = std::env::var("ACG_SOCKET_ADDR")
            .ok()
            .filter(|s| !s.trim().is_empty())
        {
            cfg.socket_addr = v;
        }
        if let Some(v) = std::env::var("ACG_WORKSTATION")
            .ok()
            .filter(|s| !s.trim().is_empty())
        {
            cfg.workstation_id = v;
        }
        if let Some(v) = std::env::var("ACG_USER")
            .ok()
            .filter(|s| !s.trim().is_empty())
        {
            cfg.user_id = v;
        }
        if let Some(v) = std::env::var("ACG_PDL_TOKEN")
            .ok()
            .filter(|s| !s.trim().is_empty())
        {
            cfg.auth_token = Some(v);
        }

        if let Some(s) = overrides.socket {
            cfg.socket_addr = s;
        }
        if let Some(w) = overrides.workstation {
            cfg.workstation_id = w;
        }
        if let Some(u) = overrides.user {
            cfg.user_id = u;
        }
        if let Some(t) = overrides.token {
            cfg.auth_token = Some(t);
        }

        cfg.socket_addr = cfg.socket_addr.trim().to_string();
        cfg.workstation_id = sanitize_pdl_identifier(&cfg.workstation_id, "PDL-0001");
        cfg.user_id = sanitize_pdl_identifier(&cfg.user_id, "CONTAB01");
        cfg
    }

    pub fn validate(&self) -> Result<(), String> {
        validate_socket_addr(&self.socket_addr).map(|_| ())
    }

    pub fn save_user_profile(&self) -> Result<PathBuf, String> {
        let path = user_profile_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("CPF8010: Impossibile creare directory profilo: {e}"))?;
        }
        let body = toml::to_string_pretty(self)
            .map_err(|e| format!("CPF8011: Serializzazione profilo TOML fallita: {e}"))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            let mut file = fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .mode(0o600)
                .open(&path)
                .map_err(|e| format!("CPF8012: Scrittura profilo PDL fallita: {e}"))?;
            file.write_all(body.as_bytes())
                .map_err(|e| format!("CPF8012: Scrittura profilo PDL fallita: {e}"))?;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }

        #[cfg(not(unix))]
        {
            let mut file = fs::OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&path)
                .map_err(|e| format!("CPF8012: Scrittura profilo PDL fallita: {e}"))?;
            file.write_all(body.as_bytes())
                .map_err(|e| format!("CPF8012: Scrittura profilo PDL fallita: {e}"))?;
        }

        Ok(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizza_identificativi_pdl() {
        assert_eq!(
            sanitize_pdl_identifier(" pdl-auto_01\x1b[31m ", "PDL-0001"),
            "PDL-AUTO_0131M"
        );
        assert_eq!(sanitize_pdl_identifier("   ", "PDL-0001"), "PDL-0001");
    }

    #[test]
    fn rifiuta_url_web_nella_configurazione_socket() {
        let mut cfg = PdlConfig {
            socket_addr: "https://127.0.0.1:8443".into(),
            ..PdlConfig::default()
        };
        assert!(cfg.validate().is_err());

        cfg.socket_addr = "tcp://127.0.0.1:9443".into();
        assert!(cfg.validate().is_ok());
    }
}
