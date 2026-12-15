use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AccountSection {
    Attivo,
    Passivo,
    PatrimonioNetto,
    Ricavi,
    Costi,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub code: String,
    pub name: String,
    pub section: AccountSection,
    pub cee_code: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum JournalCausal {
    FatturaVendita,
    FatturaAcquisto,
    IncassoCliente,
    PagamentoFornitore,
    PrimaNota,
    LiquidazioneIva,
    RettificaMagazzino,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalLine {
    pub account_code: String,
    pub description: Option<String>,
    pub debit: f64,
    pub credit: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub id: String,
    pub entry_number: u32,
    pub date: String,
    pub causal: JournalCausal,
    pub document_ref: String,
    pub description: String,
    pub partner_id: Option<String>,
    pub vat_amount: Option<f64>,
    pub vat_type: Option<String>,
    pub vat_rate: Option<u8>,
    pub lines: Vec<JournalLine>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PartnerRole {
    Fornitore,
    Cliente,
    Entrambi,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentTerms {
    Immediato,
    #[serde(rename = "BB_30GG")]
    Bb30gg,
    #[serde(rename = "BB_30GG_DFFM")]
    Bb30ggDffm,
    #[serde(rename = "BB_60GG_DFFM")]
    Bb60ggDffm,
    #[serde(rename = "RIBA_30GG")]
    Riba30gg,
    #[serde(rename = "RIBA_60GG")]
    Riba60gg,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BusinessPartner {
    pub id: String,
    pub role: PartnerRole,
    pub ragione_sociale: String,
    pub partita_iva: String,
    pub codice_fiscale: String,
    pub codice_sdi: String,
    pub pec: Option<String>,
    pub iban: Option<String>,
    pub indirizzo: String,
    pub citta: String,
    pub provincia: String,
    pub payment_terms: PaymentTerms,
    pub email: Option<String>,
    pub telefono: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WarehouseItem {
    pub id: String,
    pub sku: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub quantity: f64,
    pub min_stock: f64,
    pub average_cost: f64,
    pub vat_rate: u8,
    pub location: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum MovementType {
    Carico,
    Scarico,
    Rettifica,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockMovement {
    pub id: String,
    pub date: String,
    pub item_id: String,
    #[serde(rename = "type")]
    pub movement_type: MovementType,
    pub quantity: f64,
    pub unit_cost: f64,
    pub document_ref: String,
    pub partner_id: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ScheduleDirection {
    Attiva,
    Passiva,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PaymentMethod {
    BonificoSepa,
    Riba,
    Carta,
    Contanti,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleItem {
    pub id: String,
    pub direction: ScheduleDirection,
    pub partner_id: String,
    pub document_number: String,
    pub issue_date: String,
    pub due_date: String,
    pub amount: f64,
    pub payment_method: PaymentMethod,
    pub paid_date: Option<String>,
    pub journal_entry_id: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyProfile {
    pub ragione_sociale: String,
    pub partita_iva: String,
    pub codice_fiscale: String,
    pub codice_ateco: String,
    pub regime_contabile: String,
    pub indirizzo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingState {
    pub company: CompanyProfile,
    pub accounts: Vec<Account>,
    pub journal_entries: Vec<JournalEntry>,
    pub partners: Vec<BusinessPartner>,
    pub warehouse_items: Vec<WarehouseItem>,
    pub stock_movements: Vec<StockMovement>,
    pub schedule_items: Vec<ScheduleItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMeta {
    pub system_name: String,
    pub subsystem: String,
    pub workstation: String,
    pub user: String,
    pub db_engine: String,
    pub encryption: String,
    pub server_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateScheduleSpec {
    pub due_date: String,
    pub payment_method: PaymentMethod,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostJournalRequest {
    pub date: String,
    pub causal: JournalCausal,
    pub document_ref: String,
    pub description: String,
    pub partner_id: Option<String>,
    pub vat_amount: Option<f64>,
    pub vat_type: Option<String>,
    pub vat_rate: Option<u8>,
    pub lines: Vec<JournalLine>,
    pub create_schedule: Option<CreateScheduleSpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateWarehouseItemRequest {
    pub sku: String,
    pub name: String,
    pub category: String,
    pub unit: String,
    pub quantity: f64,
    pub min_stock: f64,
    pub average_cost: f64,
    pub vat_rate: u8,
    pub location: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterMovementRequest {
    pub date: String,
    pub item_id: String,
    #[serde(rename = "type")]
    pub movement_type: MovementType,
    pub quantity: f64,
    pub unit_cost: f64,
    pub document_ref: String,
    pub partner_id: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertPartnerRequest {
    pub role: PartnerRole,
    pub ragione_sociale: String,
    pub partita_iva: String,
    pub codice_fiscale: String,
    pub codice_sdi: String,
    pub pec: Option<String>,
    pub iban: Option<String>,
    pub indirizzo: String,
    pub citta: String,
    pub provincia: String,
    pub payment_terms: PaymentTerms,
    pub email: Option<String>,
    pub telefono: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateScheduleRequest {
    pub direction: ScheduleDirection,
    pub partner_id: String,
    pub document_number: String,
    pub issue_date: String,
    pub due_date: String,
    pub amount: f64,
    pub payment_method: PaymentMethod,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettleScheduleRequest {
    pub paid_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiSuccessResponse {
    pub ok: bool,
    pub session: SessionMeta,
    pub state: AccountingState,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiErrorResponse {
    pub ok: bool,
    pub code: String,
    pub error: String,
}
