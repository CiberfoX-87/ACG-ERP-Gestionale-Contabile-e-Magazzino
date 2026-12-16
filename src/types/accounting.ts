export type AccountSection =
  | 'ATTIVO'
  | 'PASSIVO'
  | 'PATRIMONIO_NETTO'
  | 'COSTI'
  | 'RICAVI';

export interface Account {
  code: string;
  name: string;
  section: AccountSection;
  ceeCode: string; // e.g. "SP C.II.1", "CE A.1", "CE B.6"
  description?: string;
}

export type VatRate = 22 | 10 | 4 | 0;

export type ReverseChargeNatura =
  | 'N6.1'
  | 'N6.2'
  | 'N6.3'
  | 'N6.4'
  | 'N6.5'
  | 'N6.6'
  | 'N6.7'
  | 'N6.8'
  | 'N6.9';

export type DocumentTipo = 'TD01' | 'TD04' | 'TD16' | 'TD17' | 'TD18' | 'TD19';

export type SdiStatus =
  | 'BOZZA'
  | 'INVIATA_SDI'
  | 'CONSEGNATA'
  | 'MANCATA_CONSEGNA'
  | 'ACCETTATA'
  | 'SCARTATA';

export type JournalCausal =
  | 'FATTURA_VENDITA'
  | 'FATTURA_ACQUISTO'
  | 'INCASSO_CLIENTE'
  | 'PAGAMENTO_FORNITORE'
  | 'PRIMA_NOTA'
  | 'LIQUIDAZIONE_IVA'
  | 'RETTIFICA_MAGAZZINO';

export interface JournalLine {
  id: string;
  accountCode: string;
  debit: number;
  credit: number;
  note?: string;
}

export interface JournalEntry {
  id: string;
  entryNumber: number;
  date: string; // YYYY-MM-DD
  causal: JournalCausal;
  documentRef: string;
  description: string;
  partnerId?: string;
  vatAmount?: number;
  vatType?: 'DEBITO' | 'CREDITO';
  vatRate?: VatRate;
  reverseCharge?: boolean;
  reverseChargeNatura?: ReverseChargeNatura;
  reverseChargeVatAmount?: number;
  documentTipo?: DocumentTipo;
  lines: JournalLine[];
  createdAt: string;
}

export type PartnerType = 'FORNITORE' | 'CLIENTE' | 'ENTRAMBI';

export type PaymentTerms =
  | 'IMMEDIATO'
  | 'BB_30GG'
  | 'BB_30GG_DF_FM'
  | 'BB_60GG_DF_FM'
  | 'RIBA_30GG'
  | 'RIBA_60GG';

export interface BusinessPartner {
  id: string;
  type: PartnerType;
  ragioneSociale: string;
  partitaIva: string;
  codiceFiscale: string;
  codiceSdi: string;
  pec: string;
  indirizzo: string;
  cap: string;
  citta: string;
  provincia: string;
  iban: string;
  email: string;
  telefono: string;
  paymentTerms: PaymentTerms;
  regimeFiscale: 'ORDINARIO' | 'FORFETTARIO' | 'SEMPLIFICATO';
  note?: string;
}

export type MovementType = 'CARICO' | 'SCARICO' | 'RETTIFICA';

export interface WarehouseItem {
  id: string;
  sku: string;
  barcode?: string;
  name: string;
  category: string;
  unit: 'PZ' | 'KG' | 'LT' | 'MT' | 'CF';
  vatRate: VatRate;
  quantity: number;
  minStock: number;
  averageCost: number; // CMP (Costo Medio Ponderato) OIC 13
  lastPurchaseCost: number;
  sellingPrice: number;
  preferredSupplierId?: string;
  location?: string;
  oemCode?: string;
  manufacturer?: string;
  vehicleCompatibility?: string;
}

export interface StockMovement {
  id: string;
  date: string; // YYYY-MM-DD
  itemId: string;
  type: MovementType;
  quantity: number;
  unitCost: number;
  documentRef: string;
  partnerId?: string;
  note?: string;
}

export type ScheduleDirection = 'ATTIVA' | 'PASSIVA';

export type PaymentMethod =
  | 'BONIFICO_SEPA'
  | 'RIBA'
  | 'F24'
  | 'CARTA_AZIENDALE'
  | 'CONTANTI';

export type ScheduleStatus = 'APERTA' | 'IN_SCADENZA' | 'SCADUTA' | 'SALDATA';

export interface ScheduleItem {
  id: string;
  direction: ScheduleDirection;
  partnerId: string;
  documentNumber: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  amount: number;
  paymentMethod: PaymentMethod;
  paidDate?: string; // YYYY-MM-DD
  journalEntryId?: string;
  bankAccountId?: string;
  note?: string;
}

export interface InvoiceLine {
  id: string;
  itemId?: string;
  sku?: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPct: number;
  vatRate: VatRate;
  reverseChargeNatura?: ReverseChargeNatura;
}

export interface ElectronicInvoice {
  id: string;
  documentNumber: string;
  documentTipo: DocumentTipo;
  direction: 'EMESSA' | 'INTEGRAZIONE_RC';
  issueDate: string;
  partnerId: string;
  lines: InvoiceLine[];
  reverseCharge: boolean;
  reverseChargeNatura?: ReverseChargeNatura;
  virtualVatRate?: VatRate;
  causale: string;
  paymentMethod: PaymentMethod;
  dueDate: string;
  sdiStatus: SdiStatus;
  sdiIdentifier?: string;
  sdiProgressivo?: string;
  sdiTransmittedAt?: string;
  sdiNotificationNote?: string;
  journalEntryId?: string;
  scheduleItemId?: string;
  linkedDdtId?: string;
  bankAccountId?: string;
  xmlContent?: string;
}

export interface DdtLine {
  id: string;
  itemId?: string;
  sku: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

export interface TransportDocument {
  id: string;
  ddtNumber: string;
  issueDate: string;
  partnerId: string;
  destinationAddress: string;
  transportCausal: string;
  carrierName: string;
  appearance: string;
  packagesCount: number;
  grossWeightKg: number;
  transportStartedAt: string;
  lines: DdtLine[];
  warehouseDeducted: boolean;
  convertedInvoiceId?: string;
  notes?: string;
}

export type TerminalTheme = 'VERDE_P39' | 'AMBRA_P3' | 'CIANO_ICE' | 'ALTO_CONTRASTO';
export type TerminalDensity = 'COMPACT' | 'STANDARD' | 'CONFORTEVOLE';
export type PdfLayoutPreset = 'CLASSICO_FORMALE' | 'MODERNO_INDUSTRIALE' | 'MINIMALE_COMPATTO';

export interface CsvMappingPreset {
  id: string;
  name: string;
  target: 'MAGAZZINO' | 'PARTNERS' | 'SCADENZARIO' | 'PRIMA_NOTA';
  delimiter: ';' | ',' | 'AUTO';
  mapping: Record<string, string>;
  defaults?: Record<string, string>;
}

export interface BankAccount {
  id: string;
  bankName: string;
  iban: string;
  bicSwift?: string;
  holder?: string;
  isDefault: boolean;
  active: boolean;
  note?: string;
}

export interface CustomizationProfile {
  systemName: string;
  terminalTheme: TerminalTheme;
  terminalDensity: TerminalDensity;
  workstationId: string;
  operatorUser: string;
  pdfLayout: PdfLayoutPreset;
  pdfPrimaryColor: string;
  pdfAccentColor: string;
  pdfFontFamily: 'helvetica' | 'times' | 'courier';
  pdfPageFormat: 'a4' | 'letter';
  companyMonogram: string;
  companyTagline: string;
  courtesyWatermark: boolean;
  showPaymentBox: boolean;
  showSdiMetadata: boolean;
  showPricesOnDdt: boolean;
  showAuditSignature: boolean;
  administrativeOfficer: string;
  invoiceFooterNote: string;
  ddtFooterNote: string;
  invoicePrefix: string;
  ddtPrefix: string;
  reverseChargePrefix: string;
  defaultVatRate: VatRate;
  defaultPaymentMethod: PaymentMethod;
  enableAutoSdiValidation: boolean;
  csvMappingPresets: CsvMappingPreset[];
}

export interface CompanyProfile {
  ragioneSociale: string;
  partitaIva: string;
  codiceFiscale: string;
  rea: string;
  codiceAteco: string;
  regimeContabile: string;
  liquidazioneIva: 'MENSILE' | 'TRIMESTRALE';
  indirizzo: string;
  iban?: string;
  bankAccounts: BankAccount[];
}

export interface AccountingState {
  company: CompanyProfile;
  accounts: Account[];
  journalEntries: JournalEntry[];
  partners: BusinessPartner[];
  warehouseItems: WarehouseItem[];
  stockMovements: StockMovement[];
  scheduleItems: ScheduleItem[];
  invoices: ElectronicInvoice[];
  transportDocuments: TransportDocument[];
  customization: CustomizationProfile;
}

export type LogStream = 'APP' | 'SYS_ADMIN';
export type LogSeverity = 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';

export interface AuditLogEntry {
  id: string;
  sequence: number;
  timestamp: string;
  stream: LogStream;
  severity: LogSeverity;
  category: string;
  code: string;
  actor: string;
  workstation: string;
  sourceIp: string;
  action: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  details: string;
  nis2Tag?: string;
  prevHash: string;
  entryHash: string;
}

export interface LogChainVerification {
  valid: boolean;
  checkedEntries: number;
  brokenAtSequence?: number;
  reason?: string;
  verifiedAt: string;
}

export type MailAuthMode =
  | 'SMTP_PLAIN'
  | 'SMTP_STARTTLS'
  | 'SMTP_SSL'
  | 'OAUTH2_GOOGLE'
  | 'OAUTH2_MICROSOFT'
  | 'OAUTH2_CUSTOM';

export interface MailConfigPublic {
  enabled: boolean;
  providerLabel: string;
  authMode: MailAuthMode;
  host: string;
  port: number;
  secure: boolean;
  requireTls: boolean;
  rejectUnauthorized: boolean;
  fromName: string;
  fromEmail: string;
  username: string;
  hasPassword: boolean;
  oauthClientId: string;
  oauthTenantId?: string;
  oauthTokenUrl?: string;
  oauthScope?: string;
  hasOauthClientSecret: boolean;
  hasOauthRefreshToken: boolean;
  hasOauthAccessToken: boolean;
  updatedAt?: string;
  lastTestAt?: string;
  lastTestStatus?: 'OK' | 'ERROR';
  lastTestMessage?: string;
}

export interface MailDispatchRecord {
  id: string;
  sentAt: string;
  to: string;
  subject: string;
  authMode: MailAuthMode;
  status: 'SENT' | 'SIMULATED' | 'ERROR';
  messageId?: string;
  error?: string;
}

export interface ExternalApiKeySummary {
  id: string;
  label: string;
  keyPrefix: string;
  scopes: ('items:read' | 'items:write' | 'prices:write')[];
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

export interface ExternalRestConnector {
  id: string;
  name: string;
  endpointUrl: string;
  method: 'GET' | 'POST';
  authHeaderName: string;
  hasApiKey: boolean;
  skuField: string;
  priceField: string;
  costField?: string;
  barcodeField?: string;
  oemField?: string;
  active: boolean;
  lastSyncAt?: string;
  lastSyncSummary?: string;
}

export interface PriceSkuUpdatePayload {
  sku: string;
  barcode?: string;
  sellingPrice?: number;
  averageCost?: number;
  lastPurchaseCost?: number;
  vatRate?: VatRate;
  oemCode?: string;
  manufacturer?: string;
  vehicleCompatibility?: string;
  name?: string;
  category?: string;
  unit?: WarehouseItem['unit'];
  minStock?: number;
  quantity?: number;
}

export interface ExternalSyncResult {
  processed: number;
  updatedCount: number;
  createdCount: number;
  skippedCount: number;
  errors: string[];
  syncedAt: string;
}

export type Nis2ControlStatus = 'CONFORME' | 'PARZIALE' | 'NON_CONFORME';

export interface Nis2ControlItem {
  id: string;
  article: string;
  domain: string;
  title: string;
  status: Nis2ControlStatus;
  score: number;
  maxScore: number;
  evidence: string;
  remediation?: string;
}

export interface Nis2AssessmentReport {
  assessedAt: string;
  systemName: string;
  companyName: string;
  overallScore: number;
  maxScore: number;
  percentage: number;
  complianceLevel: 'CONFORME_NIS2' | 'ADEGUAMENTO_RICHIESTO' | 'CRITICO';
  logChainValid: boolean;
  checkedLogEntries: number;
  controls: Nis2ControlItem[];
  csirtReadiness: {
    earlyWarning24h: boolean;
    incidentNotification72h: boolean;
    finalReport30d: boolean;
    recentSecurityEvents24h: number;
  };
}

export type GdprLawfulBasis =
  | 'OBBLIGO_LEGALE'
  | 'ESECUZIONE_CONTRATTO'
  | 'LEGITTIMO_INTERESSE'
  | 'CONSENSO';

export interface GdprProcessingRecord {
  id: string;
  activityName: string;
  purpose: string;
  dataCategories: string[];
  dataSubjects: string;
  lawfulBasis: GdprLawfulBasis;
  legalReference: string;
  retentionPeriod: string;
  recipients: string;
  technicalMeasures: string;
}

export interface GdprBreachRecord {
  id: string;
  detectedAt: string;
  reportedBy: string;
  severity: 'BASSA' | 'MEDIA' | 'ALTA' | 'CRITICA';
  summary: string;
  affectedDataCategories: string;
  estimatedSubjects: number;
  garanteNotified72h: boolean;
  subjectsNotified: boolean;
  containmentActions: string;
  status: 'APERTO' | 'CONTENUTO' | 'CHIUSO';
}

export interface GdprControlItem {
  id: string;
  article: string;
  domain: string;
  title: string;
  status: Nis2ControlStatus;
  score: number;
  maxScore: number;
  evidence: string;
  remediation?: string;
}

export interface GdprAssessmentReport {
  assessedAt: string;
  controllerName: string;
  partitaIva: string;
  overallScore: number;
  maxScore: number;
  percentage: number;
  complianceLevel: 'CONFORME_GDPR' | 'ADEGUAMENTO_RICHIESTO' | 'CRITICO';
  dpoContact: string;
  activePartnersCount: number;
  anonymizedPartnersCount: number;
  processingActivities: GdprProcessingRecord[];
  breaches: GdprBreachRecord[];
  controls: GdprControlItem[];
}

export interface GdprDataSubjectExport {
  exportedAt: string;
  legalBasis: string;
  controller: {
    ragioneSociale: string;
    partitaIva: string;
  };
  partner: BusinessPartner;
  invoicesCount: number;
  ddtCount: number;
  scheduleItemsCount: number;
  journalEntriesCount: number;
  invoices: ElectronicInvoice[];
  transportDocuments: TransportDocument[];
  scheduleItems: ScheduleItem[];
  journalEntries: JournalEntry[];
}

export interface CryptoPostureReport {
  quantumReady: boolean;
  securityLevel: string;
  kemAlgorithm: string;
  signatureAlgorithm: string;
  symmetricCipher: string;
  hashAlgorithm: string;
  passwordKdf: string;
  rustServerBlindIndex: string;
  keySource: 'ENV_MASTER_KEY' | 'LOCAL_SEALED_VAULT';
  keyFingerprint: string;
  mlKemPublicFingerprint: string;
  mlDsaPublicFingerprint: string;
  vaultInitialized: boolean;
  assessedAt: string;
}

export interface PqcSelfTestResult {
  ok: boolean;
  verified: boolean;
  kemCiphertextBytes: number;
  x25519EphemeralBytes: number;
  sharedSecretBits: number;
  signatureBytes: number;
  signatureVerified: boolean;
  vaultSealVerified: boolean;
  durationMs: number;
  testedAt: string;
}


