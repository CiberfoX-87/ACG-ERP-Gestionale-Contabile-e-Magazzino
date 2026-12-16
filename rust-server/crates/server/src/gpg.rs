use std::path::PathBuf;
use std::process::Stdio;

use hmac::{Hmac, Mac};
use serde::{de::DeserializeOwned, Serialize};
use sha2::Sha512;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use uuid::Uuid;

use crate::error::ServerError;

type HmacSha512 = Hmac<Sha512>;

/// Servizio di crittografia OpenPGP (GnuPG) Quantum-Ready per proteggere a riposo
/// tutti i record contabili, fiscali e di magazzino salvati in MariaDB/MySQL
/// (AES-256 + SHA-512 + supporto chiavi PQC Kyber/ML-KEM su GnuPG >= 2.5).
#[derive(Clone)]
pub struct GpgCryptoService {
    gpg_binary: String,
    gpg_homedir: PathBuf,
    recipient_key_id: String,
    passphrase: Option<String>,
    hmac_secret: Vec<u8>,
}

impl GpgCryptoService {
    pub fn new(
        gpg_binary: impl Into<String>,
        gpg_homedir: impl Into<PathBuf>,
        recipient_key_id: impl Into<String>,
        passphrase: Option<String>,
        hmac_secret: impl AsRef<[u8]>,
    ) -> Self {
        Self {
            gpg_binary: gpg_binary.into(),
            gpg_homedir: gpg_homedir.into(),
            recipient_key_id: recipient_key_id.into(),
            passphrase,
            hmac_secret: hmac_secret.as_ref().to_vec(),
        }
    }

    pub fn key_id(&self) -> &str {
        &self.recipient_key_id
    }

    /// Calcola un blind index deterministico HMAC-SHA512 (margine post-quantistico 256-bit)
    /// per consentire ricerche e vincoli UNIQUE su MariaDB senza esporre P.IVA o SKU in chiaro.
    pub fn blind_index(&self, domain: &str, value: &str) -> String {
        let mut mac = HmacSha512::new_from_slice(&self.hmac_secret)
            .expect("HMAC accettato per qualsiasi lunghezza");
        mac.update(domain.as_bytes());
        mac.update(b":");
        mac.update(value.trim().to_uppercase().as_bytes());
        hex::encode(mac.finalize().into_bytes())
    }

    /// Verifica all'avvio che il binario GPG e la chiave destinatario siano operativi.
    pub async fn health_check(&self) -> Result<(), ServerError> {
        let probe = serde_json::json!({ "probe": "ACG_GPG_HEALTHCHECK" });
        let encrypted = self.encrypt_json(&probe).await?;
        let decrypted: serde_json::Value = self.decrypt_json(&encrypted).await?;
        if decrypted.get("probe").and_then(|v| v.as_str()) != Some("ACG_GPG_HEALTHCHECK") {
            return Err(ServerError::Gpg(
                "Verifica round-trip chiave GPG fallita.".into(),
            ));
        }
        Ok(())
    }

    /// Serializza un record in JSON e lo cifra con chiave pubblica GPG (formato binario OpenPGP).
    pub async fn encrypt_json<T: Serialize>(&self, value: &T) -> Result<Vec<u8>, ServerError> {
        let plaintext =
            serde_json::to_vec(value).map_err(|e| ServerError::Gpg(e.to_string()))?;
        self.encrypt_bytes(&plaintext).await
    }

    /// Decifra un BLOB OpenPGP da MariaDB tramite la chiave privata GPG e deserializza in JSON.
    pub async fn decrypt_json<T: DeserializeOwned>(&self, ciphertext: &[u8]) -> Result<T, ServerError> {
        let plaintext = self.decrypt_bytes(ciphertext).await?;
        serde_json::from_slice(&plaintext).map_err(|e| ServerError::Gpg(e.to_string()))
    }

    pub async fn encrypt_bytes(&self, plaintext: &[u8]) -> Result<Vec<u8>, ServerError> {
        let mut cmd = Command::new(&self.gpg_binary);
        cmd.arg("--homedir")
            .arg(&self.gpg_homedir)
            .arg("--batch")
            .arg("--yes")
            .arg("--trust-model")
            .arg("always")
            .arg("--no-emit-version")
            .arg("--cipher-algo")
            .arg("AES256")
            .arg("--digest-algo")
            .arg("SHA512")
            .arg("--encrypt")
            .arg("--recipient")
            .arg(&self.recipient_key_id)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| ServerError::Gpg(format!("Impossibile avviare {}: {e}", self.gpg_binary)))?;

        run_piped_io(&mut child, plaintext, "gpg --encrypt").await
    }

    pub async fn decrypt_bytes(&self, ciphertext: &[u8]) -> Result<Vec<u8>, ServerError> {
        let mut cmd = Command::new(&self.gpg_binary);
        cmd.arg("--homedir")
            .arg(&self.gpg_homedir)
            .arg("--batch")
            .arg("--yes")
            .arg("--quiet");

        if let Some(ref pass) = self.passphrase {
            if !pass.is_empty() {
                // Passphrase passata via stdin (--passphrase-fd 0), mai negli argomenti CLI;
                // il ciphertext viene letto da file temporaneo 0600 rimosso subito dopo.
                let tmp_path = std::env::temp_dir().join(format!("acg-gpg-{}.bin", Uuid::new_v4()));
                let _tmp_guard = TempFileGuard(tmp_path.clone());
                write_restricted_temp(&tmp_path, ciphertext).await?;

                cmd.arg("--pinentry-mode")
                    .arg("loopback")
                    .arg("--passphrase-fd")
                    .arg("0")
                    .arg("--decrypt")
                    .arg(&tmp_path)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());

                let mut child = cmd.spawn().map_err(|e| {
                    ServerError::Gpg(format!("Impossibile avviare {}: {e}", self.gpg_binary))
                })?;

                let pass_line = format!("{pass}\n");
                return run_piped_io(&mut child, pass_line.as_bytes(), "gpg --decrypt").await;
            }
        }

        cmd.arg("--decrypt")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| ServerError::Gpg(format!("Impossibile avviare {}: {e}", self.gpg_binary)))?;

        run_piped_io(&mut child, ciphertext, "gpg --decrypt").await
    }
}

/// Guardia RAII che garantisce l'eliminazione del file temporaneo anche su cancellazione async o errore anticipato.
struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

async fn write_restricted_temp(path: &PathBuf, data: &[u8]) -> Result<(), ServerError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let mut opts = tokio::fs::OpenOptions::new();
        opts.create_new(true).write(true).mode(0o600);
        let mut file = opts
            .open(path)
            .await
            .map_err(|e| ServerError::Gpg(e.to_string()))?;
        file.write_all(data)
            .await
            .map_err(|e| ServerError::Gpg(e.to_string()))?;
        file.flush().await.map_err(|e| ServerError::Gpg(e.to_string()))?;
    }
    #[cfg(not(unix))]
    {
        tokio::fs::write(path, data)
            .await
            .map_err(|e| ServerError::Gpg(e.to_string()))?;
    }
    Ok(())
}

/// Scrive stdin ed esegue lettura concorrente di stdout/stderr per evitare deadlock oltre 64KB.
async fn run_piped_io(
    child: &mut tokio::process::Child,
    input: &[u8],
    op_name: &str,
) -> Result<Vec<u8>, ServerError> {
    let mut stdin = child.stdin.take();
    let mut stdout = child.stdout.take();
    let mut stderr = child.stderr.take();

    let write_fut = async {
        if let Some(ref mut s) = stdin {
            s.write_all(input).await?;
            s.shutdown().await?;
        }
        drop(stdin);
        Ok::<(), std::io::Error>(())
    };

    let read_out_fut = async {
        let mut buf = Vec::new();
        if let Some(ref mut out) = stdout {
            out.read_to_end(&mut buf).await?;
        }
        Ok::<Vec<u8>, std::io::Error>(buf)
    };

    let read_err_fut = async {
        let mut buf = Vec::new();
        if let Some(ref mut err) = stderr {
            err.read_to_end(&mut buf).await?;
        }
        Ok::<Vec<u8>, std::io::Error>(buf)
    };

    let (w_res, out_res, err_res) = tokio::join!(write_fut, read_out_fut, read_err_fut);
    w_res.map_err(|e| ServerError::Gpg(e.to_string()))?;
    let out_bytes = out_res.map_err(|e| ServerError::Gpg(e.to_string()))?;
    let err_bytes = err_res.map_err(|e| ServerError::Gpg(e.to_string()))?;

    let status = child
        .wait()
        .await
        .map_err(|e| ServerError::Gpg(e.to_string()))?;
    if !status.success() {
        let err_msg = String::from_utf8_lossy(&err_bytes);
        return Err(ServerError::Gpg(format!("{op_name} fallito: {err_msg}")));
    }
    Ok(out_bytes)
}
