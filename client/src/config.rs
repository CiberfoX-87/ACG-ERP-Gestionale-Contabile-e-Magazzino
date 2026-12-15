use std::fs;
use std::io::Write;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdlConfig {
    pub server_url: String,
    pub workstation_id: String,
    pub user_id: String,
    #[serde(default)]
    pub auth_token: Option<String>,
    #[serde(default)]
    pub ca_cert_path: Option<String>,
    #[serde(default)]
    pub client_identity_pem: Option<String>,
    #[serde(default = "default_timeout")]
    pub timeout_secs: u64,
}

fn default_timeout() -> u64 {
    15
}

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

pub fn validate_server_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("CPF8030: Inserire l'URL del server ACG ERP (es. https://192.168.1.10:8443).".into());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("CPF8032: L'URL del server contiene caratteri di controllo o spazi non ammessi.".into());
    }
    let after_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .ok_or_else(|| "CPF8033: L'URL del server deve iniziare con https:// oppure http://.".to_string())?;

    let host = after_scheme.split('/').next().unwrap_or("");
    if host.is_empty() || host.starts_with(':') {
        return Err("CPF8034: Host del server non valido nell'URL.".into());
    }
    Ok(trimmed.to_string())
}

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
            server_url: "http://127.0.0.1:8443".into(),
            workstation_id: detect_default_workstation(),
            user_id: "CONTAB01".into(),
            auth_token: None,
            ca_cert_path: None,
            client_identity_pem: None,
            timeout_secs: default_timeout(),
        }
    }
}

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

pub fn candidate_config_paths() -> Vec<PathBuf> {
    let mut paths = vec![PathBuf::from("pdl-config.toml"), user_profile_path()];
    paths.push(PathBuf::from("/etc/acg-pdl/config.toml"));
    paths
}

pub struct CliOverrides {
    pub server: Option<String>,
    pub workstation: Option<String>,
    pub user: Option<String>,
    pub token: Option<String>,
    pub ca_cert: Option<String>,
    pub identity: Option<String>,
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

        for path in search_paths {
            if path.exists() {
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(parsed) = toml::from_str::<PdlConfig>(&raw) {
                        cfg = parsed;
                        break;
                    }
                }
            }
        }

        if let Ok(v) = std::env::var("ACG_SERVER_URL") {
            if !v.trim().is_empty() {
                cfg.server_url = v;
            }
        }
        if let Ok(v) = std::env::var("ACG_WORKSTATION") {
            if !v.trim().is_empty() {
                cfg.workstation_id = v;
            }
        }
        if let Ok(v) = std::env::var("ACG_USER") {
            if !v.trim().is_empty() {
                cfg.user_id = v;
            }
        }
        if let Ok(v) = std::env::var("ACG_PDL_TOKEN") {
            if !v.trim().is_empty() {
                cfg.auth_token = Some(v);
            }
        }
        if let Ok(v) = std::env::var("ACG_CA_CERT") {
            if !v.trim().is_empty() {
                cfg.ca_cert_path = Some(v);
            }
        }

        if let Some(s) = overrides.server {
            cfg.server_url = s;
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
        if let Some(ca) = overrides.ca_cert {
            cfg.ca_cert_path = Some(ca);
        }
        if let Some(id) = overrides.identity {
            cfg.client_identity_pem = Some(id);
        }

        cfg.server_url = cfg.server_url.trim().trim_end_matches('/').to_string();
        cfg.workstation_id = sanitize_pdl_identifier(&cfg.workstation_id, "PDL-0001");
        cfg.user_id = sanitize_pdl_identifier(&cfg.user_id, "CONTAB01");
        cfg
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
