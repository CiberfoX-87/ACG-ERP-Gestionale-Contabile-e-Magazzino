use std::fs;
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
        "QPADEV0001".into()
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
            .join("AS400-ACG")
            .join("pdl-config.toml");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join(".config")
            .join("as400-pdl")
            .join("config.toml");
    }
    PathBuf::from("pdl-config.toml")
}

pub fn candidate_config_paths() -> Vec<PathBuf> {
    let mut paths = vec![PathBuf::from("pdl-config.toml"), user_profile_path()];
    paths.push(PathBuf::from("/etc/as400-pdl/config.toml"));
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

        if let Ok(v) = std::env::var("AS400_SERVER_URL") {
            if !v.trim().is_empty() {
                cfg.server_url = v;
            }
        }
        if let Ok(v) = std::env::var("AS400_WORKSTATION") {
            if !v.trim().is_empty() {
                cfg.workstation_id = v;
            }
        }
        if let Ok(v) = std::env::var("AS400_USER") {
            if !v.trim().is_empty() {
                cfg.user_id = v;
            }
        }
        if let Ok(v) = std::env::var("AS400_PDL_TOKEN") {
            if !v.trim().is_empty() {
                cfg.auth_token = Some(v);
            }
        }
        if let Ok(v) = std::env::var("AS400_CA_CERT") {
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
        cfg.workstation_id = cfg.workstation_id.trim().to_uppercase();
        cfg.user_id = cfg.user_id.trim().to_uppercase();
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
        fs::write(&path, body)
            .map_err(|e| format!("CPF8012: Scrittura profilo PDL fallita: {e}"))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
        }

        Ok(path)
    }
}
