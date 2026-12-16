//! Livello di persistenza unificato per il server monolitico `acg-server`:
//! - Modalità `LocalMonolith`: archivio locale atomico auto-contenuto cifrato GnuPG / autenticato HMAC-SHA512 (nessun DB esterno richiesto)
//! - Modalità `MariaDb`: persistenza transazionale relazionale MariaDB/MySQL con payload BLOB OpenPGP e blind index HMAC-SHA512

use std::path::PathBuf;
use std::sync::Arc;

use acg_shared::{
    apply_stock_movement_cmp, build_settlement_journal_entry, initial_accounting_state,
    round_currency, validate_codice_fiscale, validate_codice_sdi, validate_journal_lines,
    validate_partita_iva, AccountingState, BusinessPartner, CompanyProfile,
    CreateScheduleRequest, CreateWarehouseItemRequest, JournalCausal, JournalEntry,
    PostJournalRequest, RegisterMovementRequest, ScheduleDirection, ScheduleItem,
    StockMovement, UpsertPartnerRequest, WarehouseItem, REFERENCE_TODAY,
};
use chrono::Utc;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::Sha512;
use sqlx::{MySql, MySqlPool, Row, Transaction};
use subtle::ConstantTimeEq;
use tokio::io::AsyncWriteExt;
use tokio::sync::RwLock;
use uuid::Uuid;

use crate::error::ServerError;
use crate::gpg::GpgCryptoService;

type HmacSha512 = Hmac<Sha512>;

const VAULT_HMAC_MAGIC: &[u8] = b"ACG-MONOLITH-HMAC1\n";

#[derive(Clone, Serialize, Deserialize)]
struct AuditEventOwned {
    event_code: String,
    workstation: String,
    actor: String,
    detail: String,
    timestamp: String,
}

#[derive(Serialize)]
struct AuditEvent<'a> {
    event_code: &'a str,
    workstation: &'a str,
    actor: &'a str,
    detail: String,
    timestamp: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct MonolithVaultData {
    state: AccountingState,
    audit_log: Vec<AuditEventOwned>,
}

/// Astrazione unificata sui backend di persistenza supportati dal server monolitico.
#[derive(Clone)]
pub enum ErpRepository {
    LocalMonolith(LocalMonolithRepository),
    MariaDb(MariaDbRepository),
}

impl ErpRepository {
    pub fn engine_label(&self) -> &'static str {
        match self {
            ErpRepository::LocalMonolith(_) => "Archivio Monolitico Locale ACG",
            ErpRepository::MariaDb(_) => "MariaDB / MySQL InnoDB",
        }
    }

    pub fn encryption_label(&self) -> String {
        match self {
            ErpRepository::LocalMonolith(repo) => match repo.gpg {
                Some(ref g) => format!("GnuPG OpenPGP ({})", g.key_id()),
                None => "Sigillo HMAC-SHA512 (Sviluppo Locale)".to_string(),
            },
            ErpRepository::MariaDb(repo) => format!("GnuPG OpenPGP ({})", repo.gpg().key_id()),
        }
    }

    pub async fn health_check(&self) -> Result<(), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => repo.health_check().await,
            ErpRepository::MariaDb(repo) => repo.gpg().health_check().await,
        }
    }

    pub async fn bootstrap_if_empty(&self) -> Result<(), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => repo.bootstrap_if_empty().await,
            ErpRepository::MariaDb(repo) => repo.bootstrap_if_empty().await,
        }
    }

    pub async fn reset_to_seed(
        &self,
        workstation: &str,
        actor: &str,
    ) -> Result<AccountingState, ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => repo.reset_to_seed(workstation, actor).await,
            ErpRepository::MariaDb(repo) => repo.reset_to_seed(workstation, actor).await,
        }
    }

    pub async fn load_full_state(&self) -> Result<AccountingState, ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => repo.load_full_state().await,
            ErpRepository::MariaDb(repo) => repo.load_full_state().await,
        }
    }

    pub async fn post_journal_entry(
        &self,
        req: PostJournalRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => {
                repo.post_journal_entry(req, workstation, actor).await
            }
            ErpRepository::MariaDb(repo) => repo.post_journal_entry(req, workstation, actor).await,
        }
    }

    pub async fn add_warehouse_item(
        &self,
        req: CreateWarehouseItemRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => {
                repo.add_warehouse_item(req, workstation, actor).await
            }
            ErpRepository::MariaDb(repo) => repo.add_warehouse_item(req, workstation, actor).await,
        }
    }

    pub async fn register_stock_movement(
        &self,
        req: RegisterMovementRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => {
                repo.register_stock_movement(req, workstation, actor).await
            }
            ErpRepository::MariaDb(repo) => {
                repo.register_stock_movement(req, workstation, actor).await
            }
        }
    }

    pub async fn upsert_partner(
        &self,
        req: UpsertPartnerRequest,
        existing_id: Option<String>,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => {
                repo.upsert_partner(req, existing_id, workstation, actor)
                    .await
            }
            ErpRepository::MariaDb(repo) => {
                repo.upsert_partner(req, existing_id, workstation, actor)
                    .await
            }
        }
    }

    pub async fn add_schedule_item(
        &self,
        req: CreateScheduleRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => {
                repo.add_schedule_item(req, workstation, actor).await
            }
            ErpRepository::MariaDb(repo) => repo.add_schedule_item(req, workstation, actor).await,
        }
    }

    pub async fn settle_schedule_item(
        &self,
        schedule_id: &str,
        paid_date: String,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        match self {
            ErpRepository::LocalMonolith(repo) => {
                repo.settle_schedule_item(schedule_id, paid_date, workstation, actor)
                    .await
            }
            ErpRepository::MariaDb(repo) => {
                repo.settle_schedule_item(schedule_id, paid_date, workstation, actor)
                    .await
            }
        }
    }
}

/// Repository monolitico su file locale atomico (cifrato OpenPGP GnuPG oppure autenticato HMAC-SHA512 in dev).
#[derive(Clone)]
pub struct LocalMonolithRepository {
    vault_path: PathBuf,
    hmac_secret: Vec<u8>,
    gpg: Option<GpgCryptoService>,
    data: Arc<RwLock<Option<MonolithVaultData>>>,
}

impl LocalMonolithRepository {
    pub fn new(
        vault_path: impl Into<PathBuf>,
        hmac_secret: impl AsRef<[u8]>,
        gpg: Option<GpgCryptoService>,
    ) -> Self {
        Self {
            vault_path: vault_path.into(),
            hmac_secret: hmac_secret.as_ref().to_vec(),
            gpg,
            data: Arc::new(RwLock::new(None)),
        }
    }

    pub async fn health_check(&self) -> Result<(), ServerError> {
        if let Some(ref gpg) = self.gpg {
            gpg.health_check().await?;
        }
        Ok(())
    }

    fn compute_hmac(&self, payload: &[u8]) -> Vec<u8> {
        let mut mac = HmacSha512::new_from_slice(&self.hmac_secret)
            .expect("HMAC-SHA512 accetta chiavi di qualsiasi lunghezza");
        mac.update(VAULT_HMAC_MAGIC);
        mac.update(payload);
        mac.finalize().into_bytes().to_vec()
    }

    async fn serialize_vault(&self, vault: &MonolithVaultData) -> Result<Vec<u8>, ServerError> {
        if let Some(ref gpg) = self.gpg {
            return gpg.encrypt_json(vault).await;
        }
        let json_bytes = serde_json::to_vec_pretty(vault)
            .map_err(|e| ServerError::Storage(format!("Serializzazione vault fallita: {e}")))?;
        let tag_hex = hex::encode(self.compute_hmac(&json_bytes));
        let mut out = Vec::with_capacity(VAULT_HMAC_MAGIC.len() + tag_hex.len() + 1 + json_bytes.len());
        out.extend_from_slice(VAULT_HMAC_MAGIC);
        out.extend_from_slice(tag_hex.as_bytes());
        out.push(b'\n');
        out.extend_from_slice(&json_bytes);
        Ok(out)
    }

    async fn deserialize_vault(&self, raw: &[u8]) -> Result<MonolithVaultData, ServerError> {
        if let Some(ref gpg) = self.gpg {
            return gpg.decrypt_json(raw).await;
        }
        let Some(rest) = raw.strip_prefix(VAULT_HMAC_MAGIC) else {
            return Err(ServerError::Storage(
                "Intestazione archivio monolitico locale non riconosciuta.".into(),
            ));
        };
        let Some(nl_pos) = rest.iter().position(|b| *b == b'\n') else {
            return Err(ServerError::Storage(
                "Formato sigillo HMAC dell'archivio locale non valido.".into(),
            ));
        };
        let hex_slice = &rest[..nl_pos];
        let payload = &rest[nl_pos + 1..];
        let provided_tag = hex::decode(hex_slice)
            .map_err(|e| ServerError::Storage(format!("Tag HMAC esadecimale non valido: {e}")))?;
        let expected_tag = self.compute_hmac(payload);

        let valid = provided_tag.len() == expected_tag.len()
            && bool::from(provided_tag.ct_eq(&expected_tag));
        if !valid {
            return Err(ServerError::Storage(
                "Verifica integrità HMAC-SHA512 dell'archivio monolitico fallita.".into(),
            ));
        }

        serde_json::from_slice(payload)
            .map_err(|e| ServerError::Storage(format!("Deserializzazione JSON archivio fallita: {e}")))
    }

    async fn persist_vault_atomic(&self, vault: &MonolithVaultData) -> Result<(), ServerError> {
        if let Some(parent) = self.vault_path.parent() {
            if !parent.as_os_str().is_empty() {
                tokio::fs::create_dir_all(parent)
                    .await
                    .map_err(|e| ServerError::Storage(format!("Creazione directory archivio fallita: {e}")))?;
            }
        }

        let encoded = self.serialize_vault(vault).await?;
        let parent = self
            .vault_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        let tmp_path = parent.join(format!(".acg-vault-{}.tmp", Uuid::new_v4()));

        let write_res: Result<(), ServerError> = async {
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                let mut opts = tokio::fs::OpenOptions::new();
                opts.create_new(true).write(true).mode(0o600);
                let mut f = opts
                    .open(&tmp_path)
                    .await
                    .map_err(|e| ServerError::Storage(e.to_string()))?;
                f.write_all(&encoded)
                    .await
                    .map_err(|e| ServerError::Storage(e.to_string()))?;
                f.flush()
                    .await
                    .map_err(|e| ServerError::Storage(e.to_string()))?;
            }
            #[cfg(not(unix))]
            {
                tokio::fs::write(&tmp_path, &encoded)
                    .await
                    .map_err(|e| ServerError::Storage(e.to_string()))?;
            }
            tokio::fs::rename(&tmp_path, &self.vault_path)
                .await
                .map_err(|e| ServerError::Storage(format!("Sostituzione atomica archivio fallita: {e}")))?;
            Ok(())
        }
        .await;

        if write_res.is_err() {
            let _ = tokio::fs::remove_file(&tmp_path).await;
        }
        write_res
    }

    fn append_audit(
        vault: &mut MonolithVaultData,
        event_code: &str,
        workstation: &str,
        actor: &str,
        detail: impl Into<String>,
    ) {
        vault.audit_log.push(AuditEventOwned {
            event_code: event_code.to_string(),
            workstation: workstation.to_string(),
            actor: actor.to_string(),
            detail: detail.into(),
            timestamp: Utc::now().to_rfc3339(),
        });
        // Mantiene un massimo di 2000 eventi in testa nell'archivio locale compatto
        if vault.audit_log.len() > 2000 {
            let drain_count = vault.audit_log.len() - 2000;
            vault.audit_log.drain(0..drain_count);
        }
    }

    pub async fn bootstrap_if_empty(&self) -> Result<(), ServerError> {
        let mut guard = self.data.write().await;
        if guard.is_some() {
            return Ok(());
        }

        if tokio::fs::try_exists(&self.vault_path)
            .await
            .map_err(|e| ServerError::Storage(e.to_string()))?
        {
            let raw = tokio::fs::read(&self.vault_path)
                .await
                .map_err(|e| ServerError::Storage(format!("Lettura archivio monolitico fallita: {e}")))?;
            let loaded = self.deserialize_vault(&raw).await?;
            *guard = Some(loaded);
            return Ok(());
        }

        let mut initial = MonolithVaultData {
            state: initial_accounting_state(),
            audit_log: Vec::new(),
        };
        Self::append_audit(
            &mut initial,
            "CPC0999",
            "SYSTEM",
            "CONTAB",
            "Inizializzazione archivio monolitico locale ACG ERP",
        );
        self.persist_vault_atomic(&initial).await?;
        *guard = Some(initial);
        Ok(())
    }

    pub async fn load_full_state(&self) -> Result<AccountingState, ServerError> {
        self.bootstrap_if_empty().await?;
        let guard = self.data.read().await;
        let vault = guard
            .as_ref()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;
        Ok(vault.state.clone())
    }

    pub async fn reset_to_seed(
        &self,
        workstation: &str,
        actor: &str,
    ) -> Result<AccountingState, ServerError> {
        let mut guard = self.data.write().await;
        let mut audit_log = guard
            .as_ref()
            .map(|v| v.audit_log.clone())
            .unwrap_or_default();
        let mut candidate = MonolithVaultData {
            state: initial_accounting_state(),
            audit_log: std::mem::take(&mut audit_log),
        };
        Self::append_audit(
            &mut candidate,
            "CPC0999",
            workstation,
            actor,
            "Ripristino archivio monolitico locale ai saldi iniziali",
        );
        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);
        Ok(state)
    }

    pub async fn post_journal_entry(
        &self,
        req: PostJournalRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.date.trim().is_empty()
            || req.document_ref.trim().is_empty()
            || req.description.trim().is_empty()
        {
            return Err(ServerError::bad_request(
                "CPF4101",
                "Data, riferimento documento e descrizione sono obbligatori.",
            ));
        }

        let (total_debit, _) = validate_journal_lines(&req.lines)
            .map_err(|msg| ServerError::bad_request("CPF4102", msg))?;

        self.bootstrap_if_empty().await?;
        let mut guard = self.data.write().await;
        let mut candidate = guard
            .as_ref()
            .cloned()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;

        let next_num = candidate
            .state
            .journal_entries
            .iter()
            .map(|j| j.entry_number)
            .max()
            .unwrap_or(0)
            + 1;

        let doc_ref = req.document_ref.trim().to_string();
        let desc = req.description.trim().to_string();

        let new_entry = JournalEntry {
            id: format!("je-{}", Uuid::new_v4()),
            entry_number: next_num,
            date: req.date.clone(),
            causal: req.causal.clone(),
            document_ref: doc_ref.clone(),
            description: desc.clone(),
            partner_id: req.partner_id.clone(),
            vat_amount: req.vat_amount,
            vat_type: req.vat_type.clone(),
            vat_rate: req.vat_rate,
            lines: req
                .lines
                .into_iter()
                .map(|mut l| {
                    l.debit = round_currency(l.debit);
                    l.credit = round_currency(l.credit);
                    l
                })
                .collect(),
            created_at: Utc::now().to_rfc3339(),
        };

        if let (Some(spec), Some(partner_id)) = (req.create_schedule, req.partner_id) {
            if matches!(
                req.causal,
                JournalCausal::FatturaVendita | JournalCausal::FatturaAcquisto
            ) {
                let is_sale = req.causal == JournalCausal::FatturaVendita;
                let partner_amount = new_entry
                    .lines
                    .iter()
                    .find(|l| {
                        if is_sale {
                            l.account_code == "1100"
                        } else {
                            l.account_code == "2010"
                        }
                    })
                    .map(|l| if is_sale { l.debit } else { l.credit })
                    .unwrap_or(total_debit);

                candidate.state.schedule_items.push(ScheduleItem {
                    id: format!("sc-{}", Uuid::new_v4()),
                    direction: if is_sale {
                        ScheduleDirection::Attiva
                    } else {
                        ScheduleDirection::Passiva
                    },
                    partner_id,
                    document_number: doc_ref.clone(),
                    issue_date: new_entry.date.clone(),
                    due_date: spec.due_date,
                    amount: round_currency(partner_amount),
                    payment_method: spec.payment_method,
                    paid_date: None,
                    journal_entry_id: None,
                    note: Some(desc),
                });
            }
        }

        candidate.state.journal_entries.insert(0, new_entry);
        Self::append_audit(
            &mut candidate,
            "CPC1201",
            workstation,
            actor,
            format!("Contabilizzata scrittura #{next_num} doc. {doc_ref}"),
        );

        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);

        let msg = format!(
            "CPC1201: Scrittura #{next_num} ({doc_ref}) contabilizzata in Prima Nota (Monolith Socket)."
        );
        Ok((state, msg))
    }

    pub async fn add_warehouse_item(
        &self,
        req: CreateWarehouseItemRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.sku.trim().is_empty() || req.name.trim().is_empty() {
            return Err(ServerError::bad_request(
                "CPF5001",
                "Codice SKU e descrizione articolo obbligatori.",
            ));
        }

        let clean_sku = req.sku.trim().to_uppercase();
        self.bootstrap_if_empty().await?;
        let mut guard = self.data.write().await;
        let mut candidate = guard
            .as_ref()
            .cloned()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;

        if candidate
            .state
            .warehouse_items
            .iter()
            .any(|w| w.sku.eq_ignore_ascii_case(&clean_sku))
        {
            return Err(ServerError::bad_request(
                "CPF5009",
                format!("Codice SKU \"{clean_sku}\" già presente in archivio."),
            ));
        }

        let item = WarehouseItem {
            id: format!("wh-{}", Uuid::new_v4()),
            sku: clean_sku.clone(),
            name: req.name.trim().to_string(),
            category: req.category,
            unit: req.unit,
            quantity: round_currency(req.quantity),
            min_stock: round_currency(req.min_stock),
            average_cost: round_currency(req.average_cost),
            vat_rate: req.vat_rate,
            location: req.location,
        };

        candidate.state.warehouse_items.insert(0, item);
        Self::append_audit(
            &mut candidate,
            "CPC5002",
            workstation,
            actor,
            format!("Inserito articolo magazzino {clean_sku}"),
        );

        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);

        Ok((
            state,
            format!("CPC5002: Articolo {clean_sku} salvato in archivio monolitico."),
        ))
    }

    pub async fn register_stock_movement(
        &self,
        req: RegisterMovementRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.document_ref.trim().is_empty() {
            return Err(ServerError::bad_request(
                "CPF5102",
                "Riferimento DDT / Documento obbligatorio.",
            ));
        }

        self.bootstrap_if_empty().await?;
        let mut guard = self.data.write().await;
        let mut candidate = guard
            .as_ref()
            .cloned()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;

        let idx = candidate
            .state
            .warehouse_items
            .iter()
            .position(|w| w.id == req.item_id)
            .ok_or_else(|| {
                ServerError::not_found("CPF5101", "Articolo di magazzino non trovato.")
            })?;

        let target = candidate.state.warehouse_items[idx].clone();
        let updated = apply_stock_movement_cmp(
            &target,
            &req.movement_type,
            req.quantity,
            req.unit_cost,
        )
        .map_err(|msg| ServerError::bad_request("CPF5104", msg))?;

        let mov = StockMovement {
            id: format!("sm-{}", Uuid::new_v4()),
            date: if req.date.trim().is_empty() {
                REFERENCE_TODAY.to_string()
            } else {
                req.date.clone()
            },
            item_id: req.item_id.clone(),
            movement_type: req.movement_type.clone(),
            quantity: round_currency(req.quantity),
            unit_cost: match req.movement_type {
                acg_shared::MovementType::Carico => round_currency(req.unit_cost),
                _ => target.average_cost,
            },
            document_ref: req.document_ref.trim().to_string(),
            partner_id: req.partner_id,
            note: req.note.map(|n| n.trim().to_string()),
        };

        candidate.state.warehouse_items[idx] = updated.clone();
        candidate.state.stock_movements.insert(0, mov);

        let msg = format!(
            "CPC5105: Movimento {:?} su {} registrato (Giacenza: {} {}).",
            req.movement_type, target.sku, updated.quantity, target.unit
        );
        Self::append_audit(&mut candidate, "CPC5105", workstation, actor, &msg);

        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);

        Ok((state, msg))
    }

    pub async fn upsert_partner(
        &self,
        req: UpsertPartnerRequest,
        existing_id: Option<String>,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.ragione_sociale.trim().is_empty() {
            return Err(ServerError::bad_request(
                "CPF3200",
                "La Ragione Sociale è obbligatoria.",
            ));
        }

        validate_partita_iva(&req.partita_iva)
            .map_err(|msg| ServerError::bad_request("CPF3201", msg))?;

        let cf = if req.codice_fiscale.trim().is_empty() {
            req.partita_iva.trim().to_uppercase()
        } else {
            req.codice_fiscale.trim().to_uppercase()
        };
        validate_codice_fiscale(&cf).map_err(|msg| ServerError::bad_request("CPF3202", msg))?;
        validate_codice_sdi(&req.codice_sdi)
            .map_err(|msg| ServerError::bad_request("CPF3203", msg))?;

        let id = existing_id
            .clone()
            .unwrap_or_else(|| format!("p-{}", Uuid::new_v4()));

        let partner = BusinessPartner {
            id: id.clone(),
            role: req.role,
            ragione_sociale: req.ragione_sociale.trim().to_string(),
            partita_iva: req.partita_iva.trim().to_string(),
            codice_fiscale: cf,
            codice_sdi: req.codice_sdi.trim().to_uppercase(),
            pec: req.pec,
            iban: req.iban.map(|i| i.trim().to_uppercase()),
            indirizzo: req.indirizzo,
            citta: req.citta,
            provincia: req.provincia.trim().to_uppercase(),
            payment_terms: req.payment_terms,
            email: req.email,
            telefono: req.telefono,
        };

        self.bootstrap_if_empty().await?;
        let mut guard = self.data.write().await;
        let mut candidate = guard
            .as_ref()
            .cloned()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;

        let msg = if let Some(ref target_id) = existing_id {
            let pos = candidate
                .state
                .partners
                .iter()
                .position(|p| p.id == *target_id)
                .ok_or_else(|| {
                    ServerError::not_found("CPF3204", "Soggetto non trovato in archivio.")
                })?;
            candidate.state.partners[pos] = partner.clone();
            format!(
                "CPC3201: Anagrafica {} aggiornata nell'archivio monolitico.",
                partner.ragione_sociale
            )
        } else {
            let name = partner.ragione_sociale.clone();
            candidate.state.partners.insert(0, partner);
            format!(
                "CPC3202: Nuovo soggetto {name} registrato nell'archivio monolitico."
            )
        };

        Self::append_audit(&mut candidate, "CPC3202", workstation, actor, &msg);
        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);

        Ok((state, msg))
    }

    pub async fn add_schedule_item(
        &self,
        req: CreateScheduleRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.partner_id.trim().is_empty()
            || req.document_number.trim().is_empty()
            || req.amount <= 0.0
        {
            return Err(ServerError::bad_request(
                "CPF6101",
                "Soggetto, numero documento e importo positivo sono obbligatori.",
            ));
        }

        let sc = ScheduleItem {
            id: format!("sc-{}", Uuid::new_v4()),
            direction: req.direction,
            partner_id: req.partner_id,
            document_number: req.document_number.trim().to_string(),
            issue_date: req.issue_date,
            due_date: req.due_date,
            amount: round_currency(req.amount),
            payment_method: req.payment_method,
            paid_date: None,
            journal_entry_id: None,
            note: req.note.map(|n| n.trim().to_string()),
        };

        self.bootstrap_if_empty().await?;
        let mut guard = self.data.write().await;
        let mut candidate = guard
            .as_ref()
            .cloned()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;

        let msg = format!(
            "CPC6102: Scadenza {} inserita nello scadenzario monolitico.",
            sc.document_number
        );
        candidate.state.schedule_items.push(sc);
        Self::append_audit(&mut candidate, "CPC6102", workstation, actor, &msg);

        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);
        Ok((state, msg))
    }

    pub async fn settle_schedule_item(
        &self,
        schedule_id: &str,
        paid_date: String,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        self.bootstrap_if_empty().await?;
        let mut guard = self.data.write().await;
        let mut candidate = guard
            .as_ref()
            .cloned()
            .ok_or_else(|| ServerError::Storage("Archivio monolitico non inizializzato.".into()))?;

        let sc_idx = candidate
            .state
            .schedule_items
            .iter()
            .position(|s| s.id == schedule_id)
            .ok_or_else(|| {
                ServerError::not_found("CPF6201", "Partita scadenzario non trovata.")
            })?;

        if candidate.state.schedule_items[sc_idx].paid_date.is_some() {
            return Err(ServerError::bad_request(
                "CPF6202",
                "La partita risulta già saldata.",
            ));
        }

        let target = candidate.state.schedule_items[sc_idx].clone();
        let partner_name = candidate
            .state
            .partners
            .iter()
            .find(|p| p.id == target.partner_id)
            .map(|p| p.ragione_sociale.clone())
            .unwrap_or_else(|| "Controparte".to_string());

        let next_num = candidate
            .state
            .journal_entries
            .iter()
            .map(|j| j.entry_number)
            .max()
            .unwrap_or(0)
            + 1;

        let clean_paid_date = if paid_date.trim().is_empty() {
            REFERENCE_TODAY.to_string()
        } else {
            paid_date
        };

        let je_id = format!("je-settle-{}", Uuid::new_v4());
        let settlement_entry = build_settlement_journal_entry(
            je_id.clone(),
            next_num,
            clean_paid_date.clone(),
            &target,
            &partner_name,
            Utc::now().to_rfc3339(),
        );

        let msg = format!(
            "CPC6205: Partita {} saldata — generata scrittura #{} in Prima Nota.",
            target.document_number, settlement_entry.entry_number
        );

        candidate.state.journal_entries.insert(0, settlement_entry);
        candidate.state.schedule_items[sc_idx].paid_date = Some(clean_paid_date);
        candidate.state.schedule_items[sc_idx].journal_entry_id = Some(je_id);
        Self::append_audit(&mut candidate, "CPC6205", workstation, actor, &msg);

        self.persist_vault_atomic(&candidate).await?;
        let state = candidate.state.clone();
        *guard = Some(candidate);

        Ok((state, msg))
    }
}

/// Repository enterprise su database relazionale MariaDB/MySQL con cifratura OpenPGP a riposo.
#[derive(Clone)]
pub struct MariaDbRepository {
    pool: MySqlPool,
    gpg: GpgCryptoService,
}

impl MariaDbRepository {
    pub fn new(pool: MySqlPool, gpg: GpgCryptoService) -> Self {
        Self { pool, gpg }
    }

    pub fn gpg(&self) -> &GpgCryptoService {
        &self.gpg
    }

    async fn record_audit(
        &self,
        tx: &mut Transaction<'_, MySql>,
        event_code: &str,
        workstation: &str,
        actor: &str,
        detail: impl Into<String>,
    ) -> Result<(), ServerError> {
        let evt = AuditEvent {
            event_code,
            workstation,
            actor,
            detail: detail.into(),
            timestamp: Utc::now().to_rfc3339(),
        };
        let encrypted = self.gpg.encrypt_json(&evt).await?;
        sqlx::query(
            "INSERT INTO audit_log (event_code, workstation, actor, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(event_code)
        .bind(workstation)
        .bind(actor)
        .bind(self.gpg.key_id())
        .bind(encrypted)
        .execute(&mut **tx)
        .await?;
        Ok(())
    }

    /// Popola MariaDB con i dati iniziali cifrati GPG se la tabella company_vault è vuota.
    pub async fn bootstrap_if_empty(&self) -> Result<(), ServerError> {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM company_vault")
            .fetch_one(&self.pool)
            .await?;

        if count == 0 {
            self.seed_database_internal("SYSTEM", "CONTAB").await?;
        }
        Ok(())
    }

    pub async fn reset_to_seed(
        &self,
        workstation: &str,
        actor: &str,
    ) -> Result<AccountingState, ServerError> {
        self.seed_database_internal(workstation, actor).await?;
        self.load_full_state().await
    }

    async fn seed_database_internal(
        &self,
        workstation: &str,
        actor: &str,
    ) -> Result<(), ServerError> {
        let seed = initial_accounting_state();
        let mut tx = self.pool.begin().await?;

        // Ordine inverso per vincoli di chiave esterna
        sqlx::query("DELETE FROM stock_movements").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM warehouse_items").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM schedule_items").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM journal_entries").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM business_partners").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM accounts").execute(&mut *tx).await?;
        sqlx::query("DELETE FROM company_vault").execute(&mut *tx).await?;

        let key_id = self.gpg.key_id();

        let company_gpg = self.gpg.encrypt_json(&seed.company).await?;
        sqlx::query(
            "INSERT INTO company_vault (id, company_code, gpg_key_id, payload_gpg) VALUES (1, ?, ?, ?)",
        )
        .bind(&seed.company.partita_iva)
        .bind(key_id)
        .bind(company_gpg)
        .execute(&mut *tx)
        .await?;

        for acc in &seed.accounts {
            let blob = self.gpg.encrypt_json(acc).await?;
            sqlx::query("INSERT INTO accounts (code, gpg_key_id, payload_gpg) VALUES (?, ?, ?)")
                .bind(&acc.code)
                .bind(key_id)
                .bind(blob)
                .execute(&mut *tx)
                .await?;
        }

        for p in &seed.partners {
            let blob = self.gpg.encrypt_json(p).await?;
            let piva_idx = self.gpg.blind_index("piva", &p.partita_iva);
            let role_str = serde_json::to_string(&p.role)
                .unwrap_or_default()
                .trim_matches('"')
                .to_string();
            sqlx::query(
                "INSERT INTO business_partners (id, role, piva_blind_idx, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(&p.id)
            .bind(role_str)
            .bind(piva_idx)
            .bind(key_id)
            .bind(blob)
            .execute(&mut *tx)
            .await?;
        }

        for item in &seed.warehouse_items {
            let blob = self.gpg.encrypt_json(item).await?;
            let sku_idx = self.gpg.blind_index("sku", &item.sku);
            sqlx::query(
                "INSERT INTO warehouse_items (id, sku_blind_idx, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?)",
            )
            .bind(&item.id)
            .bind(sku_idx)
            .bind(key_id)
            .bind(blob)
            .execute(&mut *tx)
            .await?;
        }

        for mov in &seed.stock_movements {
            let blob = self.gpg.encrypt_json(mov).await?;
            sqlx::query(
                "INSERT INTO stock_movements (id, movement_date, item_id, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(&mov.id)
            .bind(&mov.date)
            .bind(&mov.item_id)
            .bind(key_id)
            .bind(blob)
            .execute(&mut *tx)
            .await?;
        }

        for je in &seed.journal_entries {
            let blob = self.gpg.encrypt_json(je).await?;
            let causal_str = serde_json::to_string(&je.causal)
                .unwrap_or_default()
                .trim_matches('"')
                .to_string();
            sqlx::query(
                "INSERT INTO journal_entries (id, entry_number, entry_date, causal, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(&je.id)
            .bind(je.entry_number)
            .bind(&je.date)
            .bind(causal_str)
            .bind(key_id)
            .bind(blob)
            .execute(&mut *tx)
            .await?;
        }

        for sc in &seed.schedule_items {
            let blob = self.gpg.encrypt_json(sc).await?;
            let dir_str = serde_json::to_string(&sc.direction)
                .unwrap_or_default()
                .trim_matches('"')
                .to_string();
            sqlx::query(
                "INSERT INTO schedule_items (id, direction, due_date, is_settled, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(&sc.id)
            .bind(dir_str)
            .bind(&sc.due_date)
            .bind(sc.paid_date.is_some())
            .bind(key_id)
            .bind(blob)
            .execute(&mut *tx)
            .await?;
        }

        self.record_audit(
            &mut tx,
            "CPC0999",
            workstation,
            actor,
            "Inizializzazione / ripristino archivi MariaDB cifrati GPG",
        )
        .await?;

        tx.commit().await?;
        Ok(())
    }

    pub async fn load_full_state(&self) -> Result<AccountingState, ServerError> {
        let company_row = sqlx::query("SELECT payload_gpg FROM company_vault WHERE id = 1")
            .fetch_one(&self.pool)
            .await?;
        let company_blob: Vec<u8> = company_row.try_get("payload_gpg")?;
        let company: CompanyProfile = self.gpg.decrypt_json(&company_blob).await?;

        let acc_rows = sqlx::query("SELECT payload_gpg FROM accounts ORDER BY code ASC")
            .fetch_all(&self.pool)
            .await?;
        let mut accounts = Vec::with_capacity(acc_rows.len());
        for row in acc_rows {
            let blob: Vec<u8> = row.try_get("payload_gpg")?;
            accounts.push(self.gpg.decrypt_json(&blob).await?);
        }

        let je_rows =
            sqlx::query("SELECT payload_gpg FROM journal_entries ORDER BY entry_number DESC")
                .fetch_all(&self.pool)
                .await?;
        let mut journal_entries = Vec::with_capacity(je_rows.len());
        for row in je_rows {
            let blob: Vec<u8> = row.try_get("payload_gpg")?;
            journal_entries.push(self.gpg.decrypt_json(&blob).await?);
        }

        let partner_rows =
            sqlx::query("SELECT payload_gpg FROM business_partners ORDER BY created_at DESC")
                .fetch_all(&self.pool)
                .await?;
        let mut partners = Vec::with_capacity(partner_rows.len());
        for row in partner_rows {
            let blob: Vec<u8> = row.try_get("payload_gpg")?;
            partners.push(self.gpg.decrypt_json(&blob).await?);
        }

        let wh_rows =
            sqlx::query("SELECT payload_gpg FROM warehouse_items ORDER BY updated_at DESC")
                .fetch_all(&self.pool)
                .await?;
        let mut warehouse_items = Vec::with_capacity(wh_rows.len());
        for row in wh_rows {
            let blob: Vec<u8> = row.try_get("payload_gpg")?;
            warehouse_items.push(self.gpg.decrypt_json(&blob).await?);
        }

        let mov_rows = sqlx::query(
            "SELECT payload_gpg FROM stock_movements ORDER BY movement_date DESC, created_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;
        let mut stock_movements = Vec::with_capacity(mov_rows.len());
        for row in mov_rows {
            let blob: Vec<u8> = row.try_get("payload_gpg")?;
            stock_movements.push(self.gpg.decrypt_json(&blob).await?);
        }

        let sc_rows =
            sqlx::query("SELECT payload_gpg FROM schedule_items ORDER BY due_date ASC")
                .fetch_all(&self.pool)
                .await?;
        let mut schedule_items = Vec::with_capacity(sc_rows.len());
        for row in sc_rows {
            let blob: Vec<u8> = row.try_get("payload_gpg")?;
            schedule_items.push(self.gpg.decrypt_json(&blob).await?);
        }

        Ok(AccountingState {
            company,
            accounts,
            journal_entries,
            partners,
            warehouse_items,
            stock_movements,
            schedule_items,
        })
    }

    pub async fn post_journal_entry(
        &self,
        req: PostJournalRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.date.trim().is_empty()
            || req.document_ref.trim().is_empty()
            || req.description.trim().is_empty()
        {
            return Err(ServerError::bad_request(
                "CPF4101",
                "Data, riferimento documento e descrizione sono obbligatori.",
            ));
        }

        let (total_debit, _) = validate_journal_lines(&req.lines)
            .map_err(|msg| ServerError::bad_request("CPF4102", msg))?;

        let mut tx = self.pool.begin().await?;

        let next_num: u32 =
            sqlx::query_scalar("SELECT COALESCE(MAX(entry_number), 0) + 1 FROM journal_entries FOR UPDATE")
                .fetch_one(&mut *tx)
                .await?;

        let je_id = format!("je-{}", Uuid::new_v4());
        let doc_ref = req.document_ref.trim().to_string();
        let desc = req.description.trim().to_string();

        let new_entry = JournalEntry {
            id: je_id.clone(),
            entry_number: next_num,
            date: req.date.clone(),
            causal: req.causal.clone(),
            document_ref: doc_ref.clone(),
            description: desc.clone(),
            partner_id: req.partner_id.clone(),
            vat_amount: req.vat_amount,
            vat_type: req.vat_type.clone(),
            vat_rate: req.vat_rate,
            lines: req
                .lines
                .into_iter()
                .map(|mut l| {
                    l.debit = round_currency(l.debit);
                    l.credit = round_currency(l.credit);
                    l
                })
                .collect(),
            created_at: Utc::now().to_rfc3339(),
        };

        let blob = self.gpg.encrypt_json(&new_entry).await?;
        let causal_str = serde_json::to_string(&new_entry.causal)
            .unwrap_or_default()
            .trim_matches('"')
            .to_string();

        sqlx::query(
            "INSERT INTO journal_entries (id, entry_number, entry_date, causal, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&new_entry.id)
        .bind(new_entry.entry_number)
        .bind(&new_entry.date)
        .bind(causal_str)
        .bind(self.gpg.key_id())
        .bind(blob)
        .execute(&mut *tx)
        .await?;

        if let (Some(spec), Some(partner_id)) = (req.create_schedule, req.partner_id) {
            if matches!(
                req.causal,
                JournalCausal::FatturaVendita | JournalCausal::FatturaAcquisto
            ) {
                let is_sale = req.causal == JournalCausal::FatturaVendita;
                let partner_amount = new_entry
                    .lines
                    .iter()
                    .find(|l| {
                        if is_sale {
                            l.account_code == "1100"
                        } else {
                            l.account_code == "2010"
                        }
                    })
                    .map(|l| if is_sale { l.debit } else { l.credit })
                    .unwrap_or(total_debit);

                let sc = ScheduleItem {
                    id: format!("sc-{}", Uuid::new_v4()),
                    direction: if is_sale {
                        ScheduleDirection::Attiva
                    } else {
                        ScheduleDirection::Passiva
                    },
                    partner_id,
                    document_number: doc_ref.clone(),
                    issue_date: new_entry.date.clone(),
                    due_date: spec.due_date,
                    amount: round_currency(partner_amount),
                    payment_method: spec.payment_method,
                    paid_date: None,
                    journal_entry_id: None,
                    note: Some(desc),
                };

                let sc_blob = self.gpg.encrypt_json(&sc).await?;
                let dir_str = if is_sale { "ATTIVA" } else { "PASSIVA" };
                sqlx::query(
                    "INSERT INTO schedule_items (id, direction, due_date, is_settled, gpg_key_id, payload_gpg) VALUES (?, ?, ?, FALSE, ?, ?)",
                )
                .bind(&sc.id)
                .bind(dir_str)
                .bind(&sc.due_date)
                .bind(self.gpg.key_id())
                .bind(sc_blob)
                .execute(&mut *tx)
                .await?;
            }
        }

        self.record_audit(
            &mut tx,
            "CPC1201",
            workstation,
            actor,
            format!("Contabilizzata scrittura #{next_num} doc. {doc_ref}"),
        )
        .await?;

        tx.commit().await?;
        let state = self.load_full_state().await?;
        let msg = format!(
            "CPC1201: Scrittura #{next_num} ({doc_ref}) contabilizzata in Prima Nota (MariaDB+GPG)."
        );
        Ok((state, msg))
    }

    pub async fn add_warehouse_item(
        &self,
        req: CreateWarehouseItemRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.sku.trim().is_empty() || req.name.trim().is_empty() {
            return Err(ServerError::bad_request(
                "CPF5001",
                "Codice SKU e descrizione articolo obbligatori.",
            ));
        }

        let clean_sku = req.sku.trim().to_uppercase();
        let sku_idx = self.gpg.blind_index("sku", &clean_sku);

        let existing: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM warehouse_items WHERE sku_blind_idx = ?")
                .bind(&sku_idx)
                .fetch_one(&self.pool)
                .await?;
        if existing > 0 {
            return Err(ServerError::bad_request(
                "CPF5009",
                format!("Codice SKU \"{clean_sku}\" già presente in archivio."),
            ));
        }

        let item = WarehouseItem {
            id: format!("wh-{}", Uuid::new_v4()),
            sku: clean_sku.clone(),
            name: req.name.trim().to_string(),
            category: req.category,
            unit: req.unit,
            quantity: round_currency(req.quantity),
            min_stock: round_currency(req.min_stock),
            average_cost: round_currency(req.average_cost),
            vat_rate: req.vat_rate,
            location: req.location,
        };

        let mut tx = self.pool.begin().await?;
        let blob = self.gpg.encrypt_json(&item).await?;
        sqlx::query(
            "INSERT INTO warehouse_items (id, sku_blind_idx, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?)",
        )
        .bind(&item.id)
        .bind(sku_idx)
        .bind(self.gpg.key_id())
        .bind(blob)
        .execute(&mut *tx)
        .await?;

        self.record_audit(
            &mut tx,
            "CPC5002",
            workstation,
            actor,
            format!("Inserito articolo magazzino {clean_sku}"),
        )
        .await?;

        tx.commit().await?;
        let state = self.load_full_state().await?;
        Ok((
            state,
            format!("CPC5002: Articolo {clean_sku} salvato su MariaDB (cifrato GPG)."),
        ))
    }

    pub async fn register_stock_movement(
        &self,
        req: RegisterMovementRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.document_ref.trim().is_empty() {
            return Err(ServerError::bad_request(
                "CPF5102",
                "Riferimento DDT / Documento obbligatorio.",
            ));
        }

        let mut tx = self.pool.begin().await?;
        let row = sqlx::query("SELECT payload_gpg FROM warehouse_items WHERE id = ? FOR UPDATE")
            .bind(&req.item_id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| {
                ServerError::not_found("CPF5101", "Articolo di magazzino non trovato.")
            })?;

        let item_blob: Vec<u8> = row.try_get("payload_gpg")?;
        let target: WarehouseItem = self.gpg.decrypt_json(&item_blob).await?;

        let updated = apply_stock_movement_cmp(
            &target,
            &req.movement_type,
            req.quantity,
            req.unit_cost,
        )
        .map_err(|msg| ServerError::bad_request("CPF5104", msg))?;

        let mov = StockMovement {
            id: format!("sm-{}", Uuid::new_v4()),
            date: if req.date.trim().is_empty() {
                REFERENCE_TODAY.to_string()
            } else {
                req.date.clone()
            },
            item_id: req.item_id.clone(),
            movement_type: req.movement_type.clone(),
            quantity: round_currency(req.quantity),
            unit_cost: match req.movement_type {
                acg_shared::MovementType::Carico => round_currency(req.unit_cost),
                _ => target.average_cost,
            },
            document_ref: req.document_ref.trim().to_string(),
            partner_id: req.partner_id,
            note: req.note.map(|n| n.trim().to_string()),
        };

        let updated_blob = self.gpg.encrypt_json(&updated).await?;
        sqlx::query("UPDATE warehouse_items SET payload_gpg = ?, gpg_key_id = ? WHERE id = ?")
            .bind(updated_blob)
            .bind(self.gpg.key_id())
            .bind(&updated.id)
            .execute(&mut *tx)
            .await?;

        let mov_blob = self.gpg.encrypt_json(&mov).await?;
        sqlx::query(
            "INSERT INTO stock_movements (id, movement_date, item_id, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&mov.id)
        .bind(&mov.date)
        .bind(&mov.item_id)
        .bind(self.gpg.key_id())
        .bind(mov_blob)
        .execute(&mut *tx)
        .await?;

        self.record_audit(
            &mut tx,
            "CPC5105",
            workstation,
            actor,
            format!(
                "Movimento {:?} su {} ({} {})",
                req.movement_type, target.sku, updated.quantity, target.unit
            ),
        )
        .await?;

        tx.commit().await?;
        let state = self.load_full_state().await?;
        let msg = format!(
            "CPC5105: Movimento {:?} su {} registrato (Giacenza: {} {}).",
            req.movement_type, target.sku, updated.quantity, target.unit
        );
        Ok((state, msg))
    }

    pub async fn upsert_partner(
        &self,
        req: UpsertPartnerRequest,
        existing_id: Option<String>,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.ragione_sociale.trim().is_empty() {
            return Err(ServerError::bad_request(
                "CPF3200",
                "La Ragione Sociale è obbligatoria.",
            ));
        }

        validate_partita_iva(&req.partita_iva)
            .map_err(|msg| ServerError::bad_request("CPF3201", msg))?;

        let cf = if req.codice_fiscale.trim().is_empty() {
            req.partita_iva.trim().to_uppercase()
        } else {
            req.codice_fiscale.trim().to_uppercase()
        };
        validate_codice_fiscale(&cf).map_err(|msg| ServerError::bad_request("CPF3202", msg))?;
        validate_codice_sdi(&req.codice_sdi)
            .map_err(|msg| ServerError::bad_request("CPF3203", msg))?;

        let id = existing_id
            .clone()
            .unwrap_or_else(|| format!("p-{}", Uuid::new_v4()));

        let partner = BusinessPartner {
            id: id.clone(),
            role: req.role,
            ragione_sociale: req.ragione_sociale.trim().to_string(),
            partita_iva: req.partita_iva.trim().to_string(),
            codice_fiscale: cf,
            codice_sdi: req.codice_sdi.trim().to_uppercase(),
            pec: req.pec,
            iban: req.iban.map(|i| i.trim().to_uppercase()),
            indirizzo: req.indirizzo,
            citta: req.citta,
            provincia: req.provincia.trim().to_uppercase(),
            payment_terms: req.payment_terms,
            email: req.email,
            telefono: req.telefono,
        };

        let piva_idx = self.gpg.blind_index("piva", &partner.partita_iva);
        let role_str = serde_json::to_string(&partner.role)
            .unwrap_or_default()
            .trim_matches('"')
            .to_string();
        let blob = self.gpg.encrypt_json(&partner).await?;

        let mut tx = self.pool.begin().await?;
        let msg = if let Some(ref target_id) = existing_id {
            let res = sqlx::query(
                "UPDATE business_partners SET role = ?, piva_blind_idx = ?, gpg_key_id = ?, payload_gpg = ? WHERE id = ?",
            )
            .bind(&role_str)
            .bind(&piva_idx)
            .bind(self.gpg.key_id())
            .bind(blob)
            .bind(target_id)
            .execute(&mut *tx)
            .await?;

            if res.rows_affected() == 0 {
                return Err(ServerError::not_found(
                    "CPF3204",
                    "Soggetto non trovato in archivio.",
                ));
            }
            format!(
                "CPC3201: Anagrafica {} aggiornata in MariaDB (cifrata GPG).",
                partner.ragione_sociale
            )
        } else {
            sqlx::query(
                "INSERT INTO business_partners (id, role, piva_blind_idx, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(&partner.id)
            .bind(&role_str)
            .bind(&piva_idx)
            .bind(self.gpg.key_id())
            .bind(blob)
            .execute(&mut *tx)
            .await?;
            format!(
                "CPC3202: Nuovo soggetto {} registrato in anagrafica (cifrato GPG).",
                partner.ragione_sociale
            )
        };

        self.record_audit(&mut tx, "CPC3202", workstation, actor, &msg)
            .await?;
        tx.commit().await?;

        let state = self.load_full_state().await?;
        Ok((state, msg))
    }

    pub async fn add_schedule_item(
        &self,
        req: CreateScheduleRequest,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        if req.partner_id.trim().is_empty()
            || req.document_number.trim().is_empty()
            || req.amount <= 0.0
        {
            return Err(ServerError::bad_request(
                "CPF6101",
                "Soggetto, numero documento e importo positivo sono obbligatori.",
            ));
        }

        let sc = ScheduleItem {
            id: format!("sc-{}", Uuid::new_v4()),
            direction: req.direction,
            partner_id: req.partner_id,
            document_number: req.document_number.trim().to_string(),
            issue_date: req.issue_date,
            due_date: req.due_date,
            amount: round_currency(req.amount),
            payment_method: req.payment_method,
            paid_date: None,
            journal_entry_id: None,
            note: req.note.map(|n| n.trim().to_string()),
        };

        let mut tx = self.pool.begin().await?;
        let blob = self.gpg.encrypt_json(&sc).await?;
        let dir_str = serde_json::to_string(&sc.direction)
            .unwrap_or_default()
            .trim_matches('"')
            .to_string();

        sqlx::query(
            "INSERT INTO schedule_items (id, direction, due_date, is_settled, gpg_key_id, payload_gpg) VALUES (?, ?, ?, FALSE, ?, ?)",
        )
        .bind(&sc.id)
        .bind(dir_str)
        .bind(&sc.due_date)
        .bind(self.gpg.key_id())
        .bind(blob)
        .execute(&mut *tx)
        .await?;

        let msg = format!(
            "CPC6102: Scadenza {} inserita nello scadenzario (MariaDB+GPG).",
            sc.document_number
        );
        self.record_audit(&mut tx, "CPC6102", workstation, actor, &msg)
            .await?;
        tx.commit().await?;

        let state = self.load_full_state().await?;
        Ok((state, msg))
    }

    pub async fn settle_schedule_item(
        &self,
        schedule_id: &str,
        paid_date: String,
        workstation: &str,
        actor: &str,
    ) -> Result<(AccountingState, String), ServerError> {
        let mut tx = self.pool.begin().await?;

        let sc_row = sqlx::query("SELECT payload_gpg FROM schedule_items WHERE id = ? FOR UPDATE")
            .bind(schedule_id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| ServerError::not_found("CPF6201", "Partita scadenzario non trovata."))?;

        let sc_blob: Vec<u8> = sc_row.try_get("payload_gpg")?;
        let mut target: ScheduleItem = self.gpg.decrypt_json(&sc_blob).await?;
        if target.paid_date.is_some() {
            return Err(ServerError::bad_request(
                "CPF6202",
                "La partita risulta già saldata.",
            ));
        }

        let partner_name = if let Some(p_row) =
            sqlx::query("SELECT payload_gpg FROM business_partners WHERE id = ?")
                .bind(&target.partner_id)
                .fetch_optional(&mut *tx)
                .await?
        {
            let p_blob: Vec<u8> = p_row.try_get("payload_gpg")?;
            let p: BusinessPartner = self.gpg.decrypt_json(&p_blob).await?;
            p.ragione_sociale
        } else {
            "Controparte".to_string()
        };

        let next_num: u32 =
            sqlx::query_scalar("SELECT COALESCE(MAX(entry_number), 0) + 1 FROM journal_entries FOR UPDATE")
                .fetch_one(&mut *tx)
                .await?;

        let clean_paid_date = if paid_date.trim().is_empty() {
            REFERENCE_TODAY.to_string()
        } else {
            paid_date
        };

        let je_id = format!("je-settle-{}", Uuid::new_v4());
        let settlement_entry = build_settlement_journal_entry(
            je_id.clone(),
            next_num,
            clean_paid_date.clone(),
            &target,
            &partner_name,
            Utc::now().to_rfc3339(),
        );

        let je_blob = self.gpg.encrypt_json(&settlement_entry).await?;
        let causal_str = serde_json::to_string(&settlement_entry.causal)
            .unwrap_or_default()
            .trim_matches('"')
            .to_string();

        sqlx::query(
            "INSERT INTO journal_entries (id, entry_number, entry_date, causal, gpg_key_id, payload_gpg) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&settlement_entry.id)
        .bind(settlement_entry.entry_number)
        .bind(&settlement_entry.date)
        .bind(causal_str)
        .bind(self.gpg.key_id())
        .bind(je_blob)
        .execute(&mut *tx)
        .await?;

        target.paid_date = Some(clean_paid_date);
        target.journal_entry_id = Some(je_id);
        let updated_sc_blob = self.gpg.encrypt_json(&target).await?;

        sqlx::query(
            "UPDATE schedule_items SET is_settled = TRUE, gpg_key_id = ?, payload_gpg = ? WHERE id = ?",
        )
        .bind(self.gpg.key_id())
        .bind(updated_sc_blob)
        .bind(schedule_id)
        .execute(&mut *tx)
        .await?;

        let msg = format!(
            "CPC6205: Partita {} saldata — generata scrittura #{} in Prima Nota.",
            target.document_number, settlement_entry.entry_number
        );
        self.record_audit(&mut tx, "CPC6205", workstation, actor, &msg)
            .await?;

        tx.commit().await?;
        let state = self.load_full_state().await?;
        Ok((state, msg))
    }
}
