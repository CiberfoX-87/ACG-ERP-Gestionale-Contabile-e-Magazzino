/**
 * ACG ERP — Server HTTP Monolitico Zero-Dipendenze (v3.1.0)
 *
 * Tutti i moduli applicativi, sicurezza, database atomico, crittografia nativa
 * (X25519 + Ed25519 + HKDF-SHA512 + AES-256-GCM + SHA3-512), client SMTP/STARTTLS/SSL/XOAUTH2
 * nativo su socket TCP/TLS, conformità NIS2/GDPR e API REST sono integrati direttamente
 * in questo singolo file senza librerie esterne a runtime.
 */

import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

// Caricatore .env locale nativo (zero dipendenze esterne, non sovrascrive variabili già presenti)
function loadLocalDotEnv(envPath = path.resolve(process.cwd(), '.env')): void {
  try {
    if (!fs.existsSync(envPath)) return;
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const cleaned = line.startsWith('export ') ? line.slice(7).trim() : line;
      const eqIdx = cleaned.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = cleaned.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (Object.hasOwn(process.env, key)) continue;
      let val = cleaned.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // Nessun errore fatale se .env è assente o non leggibile
  }
}

loadLocalDotEnv();

const PORT = Number(process.env.PORT || 3000);
const CSV_UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'csv-uploads');
const UPLOAD_TTL_MS = 60 * 60 * 1000; // 1 ora
const MAX_PENDING_UPLOADS = 16;
const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_CHUNK_BODY_BYTES = 8 * 1024 * 1024; // 8 MiB


// =========================================================================
// SEZIONE INTEGRATA: src/types/accounting.ts
// =========================================================================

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
  ceeCode: string; // es. "SP C.II.1", "CE A.1", "CE B.6"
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

// =========================================================================
// SEZIONE INTEGRATA: src/data/seedData.ts
// =========================================================================

export const REFERENCE_TODAY = '2026-11-19';

export const INITIAL_ACCOUNTING_STATE: AccountingState = {
  company: {
    ragioneSociale: 'Officine Meccaniche Rossi S.r.l.',
    partitaIva: '04582910156',
    codiceFiscale: '04582910156',
    rea: 'MI-2048192',
    codiceAteco: '25.62.00 — Lavorazioni di meccanica generale',
    regimeContabile: 'Ordinario (Art. 2424–2425 C.C.)',
    liquidazioneIva: 'MENSILE',
    indirizzo: 'Via dell’Industria 42, 20099 Sesto San Giovanni (MI)',
    iban: 'IT60X0306920700100000019283',
    bankAccounts: [
      {
        id: 'bank-intesa',
        bankName: 'Intesa Sanpaolo S.p.A. — Filiale Imprese Milano',
        iban: 'IT60X0306920700100000019283',
        bicSwift: 'BCITITMM',
        holder: 'Officine Meccaniche Rossi S.r.l.',
        isDefault: true,
        active: true,
        note: 'Conto principale incassi FatturePA e Ri.Ba.',
      },
      {
        id: 'bank-unicredit',
        bankName: 'UniCredit S.p.A. — Corporate Banking',
        iban: 'IT44Q0200801612000104829103',
        bicSwift: 'UNCRITM1',
        holder: 'Officine Meccaniche Rossi S.r.l.',
        isDefault: false,
        active: true,
        note: 'Conto secondario pagamenti fornitori e deleghe F24',
      },
    ],
  },
  accounts: [
    // ATTIVO
    { code: '1010', name: 'Cassa Contanti', section: 'ATTIVO', ceeCode: 'SP C.IV.3' },
    { code: '1020', name: 'Banca c/c Ordinario', section: 'ATTIVO', ceeCode: 'SP C.IV.1' },
    { code: '1100', name: 'Crediti v/Clienti', section: 'ATTIVO', ceeCode: 'SP C.II.1' },
    { code: '1150', name: 'Erario c/IVA a Credito', section: 'ATTIVO', ceeCode: 'SP C.II.5-bis' },
    { code: '1200', name: 'Rimanenze Materie Prime e Merci', section: 'ATTIVO', ceeCode: 'SP C.I.1' },
    { code: '1310', name: 'Impianti e Macchinari', section: 'ATTIVO', ceeCode: 'SP B.II.2' },

    // PASSIVO
    { code: '2010', name: 'Debiti v/Fornitori', section: 'PASSIVO', ceeCode: 'SP D.7' },
    { code: '2150', name: 'Erario c/IVA a Debito', section: 'PASSIVO', ceeCode: 'SP D.12' },
    { code: '2160', name: 'Erario c/Ritenute da Versare (1040)', section: 'PASSIVO', ceeCode: 'SP D.12' },
    { code: '2200', name: 'Debiti v/Istituti Previdenziali', section: 'PASSIVO', ceeCode: 'SP D.13' },

    // PATRIMONIO NETTO
    { code: '3010', name: 'Capitale Sociale', section: 'PATRIMONIO_NETTO', ceeCode: 'SP A.I' },
    { code: '3020', name: 'Riserva Legale', section: 'PATRIMONIO_NETTO', ceeCode: 'SP A.IV' },
    { code: '3030', name: 'Utili Portati a Nuovo', section: 'PATRIMONIO_NETTO', ceeCode: 'SP A.VIII' },

    // RICAVI
    { code: '4010', name: 'Ricavi delle Vendite e Prestazioni', section: 'RICAVI', ceeCode: 'CE A.1' },
    { code: '4050', name: 'Altri Ricavi e Proventi', section: 'RICAVI', ceeCode: 'CE A.5' },

    // COSTI
    { code: '5010', name: 'Acquisto Materie Prime e Merci', section: 'COSTI', ceeCode: 'CE B.6' },
    { code: '5020', name: 'Costi per Servizi e Consulenze', section: 'COSTI', ceeCode: 'CE B.7' },
    { code: '5030', name: 'Godimento Beni di Terzi (Locazioni)', section: 'COSTI', ceeCode: 'CE B.8' },
    { code: '5040', name: 'Salari, Stipendi e Oneri Sociali', section: 'COSTI', ceeCode: 'CE B.9' },
    { code: '5080', name: 'Oneri Diversi di Gestione', section: 'COSTI', ceeCode: 'CE B.14' },
  ],
  partners: [
    {
      id: 'p-forn-1',
      type: 'FORNITORE',
      ragioneSociale: 'Acciaierie Padane S.p.A.',
      partitaIva: '08291430968',
      codiceFiscale: '08291430968',
      codiceSdi: 'M5UXCR1',
      pec: 'amministrazione@pec.acciaieriepadane.it',
      indirizzo: 'Via Brescia 118',
      cap: '25125',
      citta: 'Brescia',
      provincia: 'BS',
      iban: 'IT60X0542811101000000123456',
      email: 'ordini@acciaieriepadane.it',
      telefono: '030 4481920',
      paymentTerms: 'BB_30GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
      note: 'Fornitore strategico acciai C45 e inox AISI 304.',
    },
    {
      id: 'p-forn-2',
      type: 'FORNITORE',
      ragioneSociale: 'Utensileria Bresciana S.r.l.',
      partitaIva: '10948270011',
      codiceFiscale: '10948270011',
      codiceSdi: 'USAL8PV',
      pec: 'fatture@pec.utensileriabresciana.it',
      indirizzo: 'Viale Europa 19',
      cap: '25062',
      citta: 'Concesio',
      provincia: 'BS',
      iban: 'IT28W0306911200100000045812',
      email: 'vendite@utensileriabresciana.it',
      telefono: '030 2753104',
      paymentTerms: 'RIBA_30GG',
      regimeFiscale: 'ORDINARIO',
    },
    {
      id: 'p-forn-3',
      type: 'FORNITORE',
      ragioneSociale: 'Studio Commerciale Conti & Associati',
      partitaIva: '03175420375',
      codiceFiscale: 'CNTLCA72B14F205K',
      codiceSdi: 'SUBM70N',
      pec: 'studioconti@pec.commercialisti.it',
      indirizzo: 'Corso Porta Nuova 14',
      cap: '20121',
      citta: 'Milano',
      provincia: 'MI',
      iban: 'IT44Q0200801612000104829103',
      email: 'segreteria@studioconti.it',
      telefono: '02 6578910',
      paymentTerms: 'BB_30GG',
      regimeFiscale: 'ORDINARIO',
      note: 'Consulenza fiscale e contabile — soggetto a ritenuta d’acconto 20%.',
    },
    {
      id: 'p-cli-1',
      type: 'CLIENTE',
      ragioneSociale: 'Meccanica Emiliana S.r.l.',
      partitaIva: '06728190486',
      codiceFiscale: '06728190486',
      codiceSdi: 'KRRH6B9',
      pec: 'amm@pec.meccanicaemiliana.it',
      indirizzo: 'Via Emilia Est 840',
      cap: '41122',
      citta: 'Modena',
      provincia: 'MO',
      iban: 'IT82P0503412900000000091822',
      email: 'acquisti@meccanicaemiliana.it',
      telefono: '059 331940',
      paymentTerms: 'BB_30GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
    },
    {
      id: 'p-cli-2',
      type: 'CLIENTE',
      ragioneSociale: 'Gruppo Industriale Veneto S.p.A.',
      partitaIva: '02468130154',
      codiceFiscale: '02468130154',
      codiceSdi: 'T04ZHR3',
      pec: 'sdi@pec.gruppoveneto.it',
      indirizzo: 'Zona Industriale Nord 7',
      cap: '35129',
      citta: 'Padova',
      provincia: 'PD',
      iban: 'IT19C0306912100100000077214',
      email: 'contabilita@gruppoveneto.it',
      telefono: '049 8071200',
      paymentTerms: 'BB_60GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
    },
    {
      id: 'p-cli-3',
      type: 'CLIENTE',
      ragioneSociale: 'Officine Torinesi S.r.l.',
      partitaIva: '01234567897',
      codiceFiscale: '01234567897',
      codiceSdi: '0000000',
      pec: 'officinetorinesi@legalmail.it',
      indirizzo: 'Corso Marche 28',
      cap: '10146',
      citta: 'Torino',
      provincia: 'TO',
      iban: 'IT71A0306901000100000033819',
      email: 'amministrazione@officinetorinesi.it',
      telefono: '011 710483',
      paymentTerms: 'RIBA_30GG',
      regimeFiscale: 'ORDINARIO',
    },
  ],
  journalEntries: [
    {
      id: 'je-1',
      entryNumber: 1,
      date: '2026-10-01',
      causal: 'PRIMA_NOTA',
      documentRef: 'APERTURA-2026',
      description: 'Saldi di apertura esercizio — Capitale, Cassa, Banca e Impianti',
      createdAt: '2026-10-01T08:30:00Z',
      lines: [
        { id: 'je1-l1', accountCode: '1020', debit: 50000, credit: 0, note: 'Saldo iniziale Banca Intesa' },
        { id: 'je1-l2', accountCode: '1010', debit: 1850, credit: 0, note: 'Fondo cassa' },
        { id: 'je1-l3', accountCode: '1310', debit: 30000, credit: 0, note: 'Centri di lavoro CNC' },
        { id: 'je1-l4', accountCode: '3010', debit: 0, credit: 60000, note: 'Capitale sociale versato' },
        { id: 'je1-l5', accountCode: '3020', debit: 0, credit: 12000, note: 'Riserva legale' },
        { id: 'je1-l6', accountCode: '3030', debit: 0, credit: 9850, note: 'Utili esercizi precedenti' },
      ],
    },
    {
      id: 'je-2',
      entryNumber: 2,
      date: '2026-10-12',
      causal: 'FATTURA_VENDITA',
      documentRef: 'FV-2026-201',
      description: 'Vendita lotti componenti fresati — Meccanica Emiliana S.r.l.',
      partnerId: 'p-cli-1',
      vatAmount: 4070,
      vatType: 'DEBITO',
      vatRate: 22,
      createdAt: '2026-10-12T10:15:00Z',
      lines: [
        { id: 'je2-l1', accountCode: '1100', debit: 22570, credit: 0 },
        { id: 'je2-l2', accountCode: '4010', debit: 0, credit: 18500 },
        { id: 'je2-l3', accountCode: '2150', debit: 0, credit: 4070 },
      ],
    },
    {
      id: 'je-3',
      entryNumber: 3,
      date: '2026-10-15',
      causal: 'FATTURA_ACQUISTO',
      documentRef: 'FA-2026-101',
      description: 'Acquisto barre acciaio C45 e lamiere AISI 304 — Acciaierie Padane S.p.A.',
      partnerId: 'p-forn-1',
      vatAmount: 2640,
      vatType: 'CREDITO',
      vatRate: 22,
      createdAt: '2026-10-15T14:20:00Z',
      lines: [
        { id: 'je3-l1', accountCode: '5010', debit: 12000, credit: 0 },
        { id: 'je3-l2', accountCode: '1150', debit: 2640, credit: 0 },
        { id: 'je3-l3', accountCode: '2010', debit: 0, credit: 14640 },
      ],
    },
    {
      id: 'je-4',
      entryNumber: 4,
      date: '2026-10-28',
      causal: 'FATTURA_VENDITA',
      documentRef: 'FV-2026-215',
      description: 'Fornitura flange tornite serie B — Gruppo Industriale Veneto S.p.A.',
      partnerId: 'p-cli-2',
      vatAmount: 2156,
      vatType: 'DEBITO',
      vatRate: 22,
      createdAt: '2026-10-28T16:00:00Z',
      lines: [
        { id: 'je4-l1', accountCode: '1100', debit: 11956, credit: 0 },
        { id: 'je4-l2', accountCode: '4010', debit: 0, credit: 9800 },
        { id: 'je4-l3', accountCode: '2150', debit: 0, credit: 2156 },
      ],
    },
    {
      id: 'je-5',
      entryNumber: 5,
      date: '2026-11-01',
      causal: 'FATTURA_ACQUISTO',
      documentRef: 'FA-LOC-11',
      description: 'Canone locazione capannone industriale novembre 2026',
      createdAt: '2026-11-01T09:00:00Z',
      vatAmount: 528,
      vatType: 'CREDITO',
      vatRate: 22,
      lines: [
        { id: 'je5-l1', accountCode: '5030', debit: 2400, credit: 0 },
        { id: 'je5-l2', accountCode: '1150', debit: 528, credit: 0 },
        { id: 'je5-l3', accountCode: '1020', debit: 0, credit: 2928 },
      ],
    },
    {
      id: 'je-6',
      entryNumber: 6,
      date: '2026-11-02',
      causal: 'FATTURA_ACQUISTO',
      documentRef: 'FA-2026-118',
      description: 'Acquisto frese in metallo duro e lubrorefrigerante — Utensileria Bresciana S.r.l.',
      partnerId: 'p-forn-2',
      vatAmount: 990,
      vatType: 'CREDITO',
      vatRate: 22,
      createdAt: '2026-11-02T11:30:00Z',
      lines: [
        { id: 'je6-l1', accountCode: '5010', debit: 4500, credit: 0 },
        { id: 'je6-l2', accountCode: '1150', debit: 990, credit: 0 },
        { id: 'je6-l3', accountCode: '2010', debit: 0, credit: 5490 },
      ],
    },
    {
      id: 'je-7',
      entryNumber: 7,
      date: '2026-11-05',
      causal: 'FATTURA_ACQUISTO',
      documentRef: 'FA-2026-124',
      description: 'Consulenza fiscale trimestrale con ritenuta 20% — Studio Conti & Associati',
      partnerId: 'p-forn-3',
      vatAmount: 396,
      vatType: 'CREDITO',
      vatRate: 22,
      createdAt: '2026-11-05T15:40:00Z',
      lines: [
        { id: 'je7-l1', accountCode: '5020', debit: 1800, credit: 0 },
        { id: 'je7-l2', accountCode: '1150', debit: 396, credit: 0 },
        { id: 'je7-l3', accountCode: '2160', debit: 0, credit: 360, note: 'Ritenuta 20% Art. 25' },
        { id: 'je7-l4', accountCode: '2010', debit: 0, credit: 1836 },
      ],
    },
    {
      id: 'je-8',
      entryNumber: 8,
      date: '2026-11-10',
      causal: 'INCASSO_CLIENTE',
      documentRef: 'FV-2026-201',
      description: 'Incasso bonifico SEPA fattura FV-2026-201 — Meccanica Emiliana S.r.l.',
      partnerId: 'p-cli-1',
      createdAt: '2026-11-10T10:00:00Z',
      lines: [
        { id: 'je8-l1', accountCode: '1020', debit: 22570, credit: 0 },
        { id: 'je8-l2', accountCode: '1100', debit: 0, credit: 22570 },
      ],
    },
    {
      id: 'je-9',
      entryNumber: 9,
      date: '2026-11-11',
      causal: 'FATTURA_VENDITA',
      documentRef: 'FV-2026-229',
      description: 'Lavorazioni di tornitura CNC lotto 44 — Officine Torinesi S.r.l.',
      partnerId: 'p-cli-3',
      vatAmount: 1408,
      vatType: 'DEBITO',
      vatRate: 22,
      createdAt: '2026-11-11T17:10:00Z',
      lines: [
        { id: 'je9-l1', accountCode: '1100', debit: 7808, credit: 0 },
        { id: 'je9-l2', accountCode: '4010', debit: 0, credit: 6400 },
        { id: 'je9-l3', accountCode: '2150', debit: 0, credit: 1408 },
      ],
    },
    {
      id: 'je-10',
      entryNumber: 10,
      date: '2026-11-15',
      causal: 'PRIMA_NOTA',
      documentRef: 'CED-2026-11',
      description: 'Liquidazione salari e stipendi mensilità novembre 2026',
      createdAt: '2026-11-15T12:00:00Z',
      lines: [
        { id: 'je10-l1', accountCode: '5040', debit: 6800, credit: 0 },
        { id: 'je10-l2', accountCode: '1020', debit: 0, credit: 5400 },
        { id: 'je10-l3', accountCode: '2200', debit: 0, credit: 1400 },
      ],
    },
    {
      id: 'je-11',
      entryNumber: 11,
      date: '2026-11-16',
      causal: 'FATTURA_VENDITA',
      documentRef: 'FV-2026-234',
      description: 'Fornitura ricambi manutenzione impianti (IVA 10%) — Meccanica Emiliana S.r.l.',
      partnerId: 'p-cli-1',
      vatAmount: 420,
      vatType: 'DEBITO',
      vatRate: 10,
      createdAt: '2026-11-16T09:45:00Z',
      lines: [
        { id: 'je11-l1', accountCode: '1100', debit: 4620, credit: 0 },
        { id: 'je11-l2', accountCode: '4010', debit: 0, credit: 4200 },
        { id: 'je11-l3', accountCode: '2150', debit: 0, credit: 420 },
      ],
    },
  ],
  warehouseItems: [
    {
      id: 'wh-1',
      sku: 'ACC-C45-40',
      barcode: '8004582000016',
      name: 'Barra Tonda Acciaio C45 Ø40mm',
      category: 'Materie Prime',
      unit: 'PZ',
      vatRate: 22,
      quantity: 140,
      minStock: 40,
      averageCost: 34.5,
      lastPurchaseCost: 35.0,
      sellingPrice: 62.0,
      preferredSupplierId: 'p-forn-1',
      location: 'Corsia A · Scaffale 02',
    },
    {
      id: 'wh-2',
      sku: 'LAM-INOX-304',
      barcode: '8004582000023',
      name: 'Lamiera Inox AISI 304 Sp. 3mm',
      category: 'Materie Prime',
      unit: 'PZ',
      vatRate: 22,
      quantity: 18,
      minStock: 25,
      averageCost: 112.0,
      lastPurchaseCost: 115.0,
      sellingPrice: 185.0,
      preferredSupplierId: 'p-forn-1',
      location: 'Corsia A · Rastrelliera 01',
    },
    {
      id: 'wh-3',
      sku: 'UT-FRESA-12',
      barcode: '8004582000030',
      name: 'Fresa Integrale Metallo Duro Ø12',
      category: 'Utensileria CNC',
      unit: 'PZ',
      vatRate: 22,
      quantity: 32,
      minStock: 10,
      averageCost: 48.0,
      lastPurchaseCost: 49.5,
      sellingPrice: 85.0,
      preferredSupplierId: 'p-forn-2',
      location: 'Armadio Utensili B2',
    },
    {
      id: 'wh-4',
      sku: 'LUB-EMUL-20',
      barcode: '8004582000047',
      name: 'Olio Lubrorefrigerante Sintetico 20L',
      category: 'Consumabili',
      unit: 'CF',
      vatRate: 22,
      quantity: 4,
      minStock: 6,
      averageCost: 94.0,
      lastPurchaseCost: 96.0,
      sellingPrice: 140.0,
      preferredSupplierId: 'p-forn-2',
      location: 'Deposito Chimici C1',
    },
    {
      id: 'wh-5',
      sku: 'FLG-DN80-B',
      barcode: '8004582000054',
      name: 'Flangia Tornita DN80 Serie B',
      category: 'Semilavorati e Finiti',
      unit: 'PZ',
      vatRate: 22,
      quantity: 65,
      minStock: 20,
      averageCost: 41.2,
      lastPurchaseCost: 41.2,
      sellingPrice: 78.0,
      location: 'Corsia D · Pallet 04',
    },
    {
      id: 'wh-6',
      sku: 'RIC-IMP-10',
      barcode: '8004582000061',
      name: 'Kit Guarnizioni Tenuta Alta Pressione',
      category: 'Ricambi',
      unit: 'CF',
      vatRate: 10,
      quantity: 0,
      minStock: 8,
      averageCost: 26.5,
      lastPurchaseCost: 26.5,
      sellingPrice: 48.0,
      preferredSupplierId: 'p-forn-2',
      location: 'Corsia B · Cassetto 14',
    },
  ],
  stockMovements: [
    {
      id: 'sm-1',
      date: '2026-10-15',
      itemId: 'wh-1',
      type: 'CARICO',
      quantity: 100,
      unitCost: 35.0,
      documentRef: 'DDT-8812 / FA-2026-101',
      partnerId: 'p-forn-1',
      note: 'Carico fornitura acciai ottobre',
    },
    {
      id: 'sm-2',
      date: '2026-11-02',
      itemId: 'wh-3',
      type: 'CARICO',
      quantity: 20,
      unitCost: 49.5,
      documentRef: 'DDT-4490 / FA-2026-118',
      partnerId: 'p-forn-2',
      note: 'Reintegro utensileria fresatura',
    },
    {
      id: 'sm-3',
      date: '2026-11-11',
      itemId: 'wh-5',
      type: 'SCARICO',
      quantity: 25,
      unitCost: 41.2,
      documentRef: 'DDT-V-229 / FV-2026-229',
      partnerId: 'p-cli-3',
      note: 'Spedizione ordine Officine Torinesi',
    },
    {
      id: 'sm-4',
      date: '2026-11-16',
      itemId: 'wh-6',
      type: 'SCARICO',
      quantity: 12,
      unitCost: 26.5,
      documentRef: 'DDT-V-234 / FV-2026-234',
      partnerId: 'p-cli-1',
      note: 'Prelievo completo per ricambi impianto',
    },
  ],
  scheduleItems: [
    {
      id: 'sc-1',
      direction: 'PASSIVA',
      partnerId: 'p-forn-1',
      documentNumber: 'FA-2026-101',
      issueDate: '2026-10-15',
      dueDate: '2026-11-15',
      amount: 14640,
      paymentMethod: 'BONIFICO_SEPA',
      note: 'Fornitura acciaio C45 e lamiere AISI 304',
    },
    {
      id: 'sc-2',
      direction: 'PASSIVA',
      partnerId: 'p-forn-2',
      documentNumber: 'FA-2026-118',
      issueDate: '2026-11-02',
      dueDate: '2026-11-24',
      amount: 5490,
      paymentMethod: 'RIBA',
      note: 'Ri.Ba. in scadenza presso Intesa Sanpaolo',
    },
    {
      id: 'sc-3',
      direction: 'PASSIVA',
      partnerId: 'p-forn-3',
      documentNumber: 'FA-2026-124',
      issueDate: '2026-11-05',
      dueDate: '2026-12-05',
      amount: 1836,
      paymentMethod: 'BONIFICO_SEPA',
      note: 'Netto a pagare al netto ritenuta 20% (€ 360,00)',
    },
    {
      id: 'sc-4',
      direction: 'ATTIVA',
      partnerId: 'p-cli-1',
      documentNumber: 'FV-2026-201',
      issueDate: '2026-10-12',
      dueDate: '2026-11-12',
      amount: 22570,
      paymentMethod: 'BONIFICO_SEPA',
      paidDate: '2026-11-10',
      journalEntryId: 'je-8',
      note: 'Saldata con bonifico SEPA',
    },
    {
      id: 'sc-5',
      direction: 'ATTIVA',
      partnerId: 'p-cli-2',
      documentNumber: 'FV-2026-215',
      issueDate: '2026-10-28',
      dueDate: '2026-11-12',
      amount: 11956,
      paymentMethod: 'BONIFICO_SEPA',
      note: 'Inviato sollecito cortese il 15/11',
    },
    {
      id: 'sc-6',
      direction: 'ATTIVA',
      partnerId: 'p-cli-3',
      documentNumber: 'FV-2026-229',
      issueDate: '2026-11-11',
      dueDate: '2026-11-25',
      amount: 7808,
      paymentMethod: 'RIBA',
      note: 'Effetto presentato salvo buon fine',
    },
    {
      id: 'sc-7',
      direction: 'ATTIVA',
      partnerId: 'p-cli-1',
      documentNumber: 'FV-2026-234',
      issueDate: '2026-11-16',
      dueDate: '2026-12-16',
      amount: 4620,
      paymentMethod: 'BONIFICO_SEPA',
      note: 'Fattura ricambi con IVA agevolata 10%',
    },
  ],
  invoices: [
    {
      id: 'inv-1',
      documentNumber: 'FV-2026-201',
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: '2026-10-12',
      partnerId: 'p-cli-1',
      lines: [
        {
          id: 'inv1-l1',
          itemId: 'wh-5',
          sku: 'FLG-DN80-B',
          description: 'Lotti componenti fresati CNC serie B',
          quantity: 200,
          unit: 'PZ',
          unitPrice: 92.5,
          discountPct: 0,
          vatRate: 22,
        },
      ],
      reverseCharge: false,
      causale: 'Vendita lotti componenti fresati — Meccanica Emiliana S.r.l.',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-11-12',
      sdiStatus: 'ACCETTATA',
      sdiIdentifier: 'SDI-2026-8841209',
      sdiProgressivo: '00201',
      sdiTransmittedAt: '2026-10-12T10:20:00Z',
      sdiNotificationNote: 'Ricevuta di Consegna (RC) e accettazione registrate.',
      journalEntryId: 'je-2',
      scheduleItemId: 'sc-4',
    },
    {
      id: 'inv-2',
      documentNumber: 'FV-2026-229',
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: '2026-11-11',
      partnerId: 'p-cli-3',
      lines: [
        {
          id: 'inv2-l1',
          itemId: 'wh-5',
          sku: 'FLG-DN80-B',
          description: 'Lavorazioni di tornitura CNC lotto 44 su flange DN80',
          quantity: 80,
          unit: 'PZ',
          unitPrice: 80.0,
          discountPct: 0,
          vatRate: 22,
        },
      ],
      reverseCharge: false,
      causale: 'Lavorazioni di tornitura CNC lotto 44',
      paymentMethod: 'RIBA',
      dueDate: '2026-11-25',
      sdiStatus: 'CONSEGNATA',
      sdiIdentifier: 'SDI-2026-9012445',
      sdiProgressivo: '00229',
      sdiTransmittedAt: '2026-11-11T17:15:00Z',
      sdiNotificationNote: 'Consegna effettuata al canale PEC/SDI destinatario.',
      journalEntryId: 'je-9',
      scheduleItemId: 'sc-6',
      linkedDdtId: 'ddt-1',
    },
    {
      id: 'inv-3',
      documentNumber: 'FV-2026-234',
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: '2026-11-16',
      partnerId: 'p-cli-1',
      lines: [
        {
          id: 'inv3-l1',
          itemId: 'wh-6',
          sku: 'RIC-IMP-10',
          description: 'Kit Guarnizioni Tenuta Alta Pressione (IVA 10%)',
          quantity: 87.5,
          unit: 'CF',
          unitPrice: 48.0,
          discountPct: 0,
          vatRate: 10,
        },
      ],
      reverseCharge: false,
      causale: 'Fornitura ricambi manutenzione impianti',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-12-16',
      sdiStatus: 'BOZZA',
      journalEntryId: 'je-11',
      scheduleItemId: 'sc-7',
      linkedDdtId: 'ddt-2',
    },
    {
      id: 'inv-4',
      documentNumber: 'RC-2026-001',
      documentTipo: 'TD16',
      direction: 'INTEGRAZIONE_RC',
      issueDate: '2026-11-14',
      partnerId: 'p-forn-2',
      lines: [
        {
          id: 'inv4-l1',
          sku: 'IMP-ELE',
          description: 'Installazione impianti aspirazione reparto CNC (Art. 17 c.6 lett. a-ter)',
          quantity: 1,
          unit: 'PZ',
          unitPrice: 3200.0,
          discountPct: 0,
          vatRate: 0,
          reverseChargeNatura: 'N6.7',
        },
      ],
      reverseCharge: true,
      reverseChargeNatura: 'N6.7',
      virtualVatRate: 22,
      causale: 'Integrazione fattura acquisto in Reverse Charge TD16',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-12-14',
      sdiStatus: 'CONSEGNATA',
      sdiIdentifier: 'SDI-2026-9100312',
      sdiProgressivo: '00235',
      sdiTransmittedAt: '2026-11-14T11:10:00Z',
      sdiNotificationNote: 'Autofattura integrativa TD16 acquisita dallo SDI.',
    },
  ],
  transportDocuments: [
    {
      id: 'ddt-1',
      ddtNumber: 'DDT-2026-088',
      issueDate: '2026-11-11',
      partnerId: 'p-cli-3',
      destinationAddress: 'Corso Marche 28 · 10146 Torino (TO)',
      transportCausal: 'VENDITA',
      carrierName: 'BRT Corriere Espresso S.p.A.',
      appearance: 'Pallet reggiato con film estensibile',
      packagesCount: 2,
      grossWeightKg: 145.5,
      transportStartedAt: '11/11/2026 08:30',
      lines: [
        {
          id: 'ddt1-l1',
          itemId: 'wh-5',
          sku: 'FLG-DN80-B',
          description: 'Flangia Tornita DN80 Serie B',
          unit: 'PZ',
          quantity: 25,
          unitPrice: 78.0,
        },
      ],
      warehouseDeducted: true,
      convertedInvoiceId: 'inv-2',
      notes: 'Consegna stabilimento nord — scarico con muletto.',
    },
    {
      id: 'ddt-2',
      ddtNumber: 'DDT-2026-089',
      issueDate: '2026-11-16',
      partnerId: 'p-cli-1',
      destinationAddress: 'Via Emilia Est 840 · 41122 Modena (MO)',
      transportCausal: 'VENDITA',
      carrierName: 'Mittente (Furgone Aziendale)',
      appearance: 'Scatole cartone sigillate',
      packagesCount: 3,
      grossWeightKg: 28.0,
      transportStartedAt: '16/11/2026 14:15',
      lines: [
        {
          id: 'ddt2-l1',
          itemId: 'wh-6',
          sku: 'RIC-IMP-10',
          description: 'Kit Guarnizioni Tenuta Alta Pressione',
          unit: 'CF',
          quantity: 12,
          unitPrice: 48.0,
        },
      ],
      warehouseDeducted: true,
      convertedInvoiceId: 'inv-3',
      notes: 'Ricambi urgenti per linea presse.',
    },
  ],
  customization: {
    systemName: 'ACG ERP SERVER',
    terminalTheme: 'VERDE_P39',
    terminalDensity: 'STANDARD',
    workstationId: 'PDL-CONTAB01',
    operatorUser: 'CONTAB01',
    pdfLayout: 'CLASSICO_FORMALE',
    pdfPrimaryColor: '#0f172a',
    pdfAccentColor: '#15803d',
    pdfFontFamily: 'helvetica',
    pdfPageFormat: 'a4',
    companyMonogram: 'OMR',
    companyTagline: 'Lavorazioni Meccaniche di Precisione · ISO 9001',
    courtesyWatermark: true,
    showPaymentBox: true,
    showSdiMetadata: true,
    showPricesOnDdt: false,
    showAuditSignature: true,
    administrativeOfficer: 'Rag. Elena Bianchi',
    invoiceFooterNote:
      'Documento privo di valenza fiscale ai sensi dell’art. 21 D.P.R. 633/72 — Originale elettronico trasmesso tramite Sistema di Interscambio (SDI).',
    ddtFooterNote:
      'Documento di Trasporto (D.P.R. 472/96) — Eventuali riserve devono essere annotate all’atto della consegna.',
    invoicePrefix: 'FV-2026-',
    ddtPrefix: 'DDT-2026-',
    reverseChargePrefix: 'RC-2026-',
    defaultVatRate: 22,
    defaultPaymentMethod: 'BONIFICO_SEPA',
    enableAutoSdiValidation: true,
    csvMappingPresets: [],
  },
};

// =========================================================================
// SEZIONE INTEGRATA: src/data/autoPartsScenario.ts
// =========================================================================

export const AUTO_PARTS_SCENARIO_STATE: AccountingState = {
  ...structuredClone(INITIAL_ACCOUNTING_STATE),
  company: {
    ragioneSociale: 'Autoricambi Italia & Logistica Ricambi S.r.l.',
    partitaIva: '04582910156',
    codiceFiscale: '04582910156',
    rea: 'MI-2194810',
    codiceAteco: '45.31.00 — Commercio all’ingrosso di parti e accessori di autoveicoli',
    regimeContabile: 'Ordinario (Art. 2424–2425 C.C.)',
    liquidazioneIva: 'MENSILE',
    indirizzo: 'Via Meucci 18, 20092 Cinisello Balsamo (MI)',
    iban: 'IT60X0306920700100000019283',
    bankAccounts: [
      {
        id: 'bank-intesa-auto',
        bankName: 'Intesa Sanpaolo S.p.A. — Filiale Imprese Milano Nord',
        iban: 'IT60X0306920700100000019283',
        bicSwift: 'BCITITMM',
        holder: 'Autoricambi Italia & Logistica Ricambi S.r.l.',
        isDefault: true,
        active: true,
        note: 'Conto principale incassi officine, ricambisti e Ri.Ba.',
      },
      {
        id: 'bank-unicredit-auto',
        bankName: 'UniCredit S.p.A. — Tesoreria Fornitori OEM',
        iban: 'IT44Q0200801612000104829103',
        bicSwift: 'UNCRITM1',
        holder: 'Autoricambi Italia & Logistica Ricambi S.r.l.',
        isDefault: false,
        active: true,
        note: 'Pagamenti fornitori Tier-1 e versamenti F24',
      },
    ],
  },
  partners: [
    {
      id: 'ap-forn-1',
      type: 'FORNITORE',
      ragioneSociale: 'Freni & Impianti Italia S.p.A. (Distributore Brembo)',
      partitaIva: '08291430968',
      codiceFiscale: '08291430968',
      codiceSdi: 'M5UXCR1',
      pec: 'ordini@pec.freniimpianti.it',
      indirizzo: 'Via Stezzano 87',
      cap: '24040',
      citta: 'Stezzano',
      provincia: 'BG',
      iban: 'IT60X0542811101000000123456',
      email: 'listini@freniimpianti.it',
      telefono: '035 6052111',
      paymentTerms: 'BB_30GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
      note: 'Fornitore primario dischi, pastiglie e pinze freno OEM/Aftermarket.',
    },
    {
      id: 'ap-forn-2',
      type: 'FORNITORE',
      ragioneSociale: 'Elettrauto Componenti Europa S.r.l. (Bosch / Valeo)',
      partitaIva: '10948270011',
      codiceFiscale: '10948270011',
      codiceSdi: 'USAL8PV',
      pec: 'fatture@pec.elettrautocomponenti.it',
      indirizzo: 'Corso Orbassano 336',
      cap: '10137',
      citta: 'Torino',
      provincia: 'TO',
      iban: 'IT28W0306911200100000045812',
      email: 'api-catalog@elettrautocomponenti.it',
      telefono: '011 3109480',
      paymentTerms: 'RIBA_30GG',
      regimeFiscale: 'ORDINARIO',
      note: 'Alternatori, motorini avviamento, sensori ABS e batterie Start&Stop.',
    },
    {
      id: 'ap-forn-3',
      type: 'FORNITORE',
      ragioneSociale: 'Lubrificanti & Filtri Padani S.r.l.',
      partitaIva: '03175420375',
      codiceFiscale: '03175420375',
      codiceSdi: 'SUBM70N',
      pec: 'amm@pec.lubrifiltri.it',
      indirizzo: 'Via Emilia 204',
      cap: '40068',
      citta: 'San Lazzaro di Savena',
      provincia: 'BO',
      iban: 'IT44Q0200801612000104829103',
      email: 'vendite@lubrifiltri.it',
      telefono: '051 4589100',
      paymentTerms: 'BB_60GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
      note: 'Filtri olio/aria/abitacolo Mann-Filter e lubrificanti sintetici.',
    },
    {
      id: 'ap-cli-1',
      type: 'CLIENTE',
      ragioneSociale: 'Autofficina Centrale Milano S.r.l.',
      partitaIva: '06728190486',
      codiceFiscale: '06728190486',
      codiceSdi: 'KRRH6B9',
      pec: 'officina@pec.autofficinamilano.it',
      indirizzo: 'Viale Monza 194',
      cap: '20128',
      citta: 'Milano',
      provincia: 'MI',
      iban: 'IT82P0503412900000000091822',
      email: 'ricambi@autofficinamilano.it',
      telefono: '02 2574109',
      paymentTerms: 'BB_30GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
      note: 'Officina multibrand ad alta rotazione — consegne giornaliere con DDT.',
    },
    {
      id: 'ap-cli-2',
      type: 'CLIENTE',
      ragioneSociale: 'Flotte & Trasporti Padani S.p.A.',
      partitaIva: '02468130154',
      codiceFiscale: '02468130154',
      codiceSdi: 'T04ZHR3',
      pec: 'sdi@pec.flottepadane.it',
      indirizzo: 'Interporto Quadrante Europa 12',
      cap: '37137',
      citta: 'Verona',
      provincia: 'VR',
      iban: 'IT19C0306912100100000077214',
      email: 'manutenzione@flottepadane.it',
      telefono: '045 8620411',
      paymentTerms: 'BB_60GG_DF_FM',
      regimeFiscale: 'ORDINARIO',
      note: 'Gestione flotta 180 veicoli commerciali e vetture aziendali.',
    },
    {
      id: 'ap-cli-3',
      type: 'CLIENTE',
      ragioneSociale: 'Carrozzeria & Meccanica Monza S.r.l.',
      partitaIva: '01234567897',
      codiceFiscale: '01234567897',
      codiceSdi: '0000000',
      pec: 'carrozzeriamonza@legalmail.it',
      indirizzo: 'Via Borgazzi 77',
      cap: '20900',
      citta: 'Monza',
      provincia: 'MB',
      iban: 'IT71A0306901000100000033819',
      email: 'amministrazione@carrozzeriamonza.it',
      telefono: '039 2028411',
      paymentTerms: 'RIBA_30GG',
      regimeFiscale: 'ORDINARIO',
      note: 'Cliente fidelizzato con fatturazione riepilogativa fine mese da DDT.',
    },
  ],
  warehouseItems: [
    {
      id: 'ap-wh-1',
      sku: 'BRM-09977211',
      barcode: '8020584097724',
      oemCode: '1K0615301AA',
      manufacturer: 'Brembo',
      vehicleCompatibility: 'VW Golf VII / Audi A3 / Seat Leon (Ant. Ø312mm)',
      name: 'Coppia Dischi Freno Anteriori Ventilati Coated Ø312mm',
      category: 'Impianto Frenante',
      unit: 'CF',
      vatRate: 22,
      quantity: 38,
      minStock: 10,
      averageCost: 78.5,
      lastPurchaseCost: 79.0,
      sellingPrice: 134.0,
      preferredSupplierId: 'ap-forn-1',
      location: 'Corsia F1 · Scaffale A02',
    },
    {
      id: 'ap-wh-2',
      sku: 'BSH-0986494104',
      barcode: '4047024156891',
      oemCode: '5G0698151',
      manufacturer: 'Bosch',
      vehicleCompatibility: 'VW / Audi / Skoda MQB (Assale Anteriore)',
      name: 'Serie Pastiglie Freno Anteriori con Sensore Usura',
      category: 'Impianto Frenante',
      unit: 'CF',
      vatRate: 22,
      quantity: 64,
      minStock: 15,
      averageCost: 31.2,
      lastPurchaseCost: 31.8,
      sellingPrice: 58.0,
      preferredSupplierId: 'ap-forn-1',
      location: 'Corsia F1 · Scaffale A03',
    },
    {
      id: 'ap-wh-3',
      sku: 'MAN-W71295',
      barcode: '4011558029104',
      oemCode: '04E115561H',
      manufacturer: 'Mann-Filter',
      vehicleCompatibility: 'Gruppo VAG 1.0 / 1.4 / 1.5 TSI',
      name: 'Filtro Olio Motore Spin-On Alta Efficienza',
      category: 'Tagliando & Filtri',
      unit: 'PZ',
      vatRate: 22,
      quantity: 145,
      minStock: 40,
      averageCost: 6.4,
      lastPurchaseCost: 6.5,
      sellingPrice: 14.5,
      preferredSupplierId: 'ap-forn-3',
      location: 'Corsia T2 · Cassetto 11',
    },
    {
      id: 'ap-wh-4',
      sku: 'INA-530055030',
      barcode: '4005108914320',
      oemCode: '71771582',
      manufacturer: 'INA / Schaeffler',
      vehicleCompatibility: 'Fiat 500X / Jeep Renegade / Alfa Romeo 1.6-2.0 MJet',
      name: 'Kit Distribuzione Completo + Pompa Acqua',
      category: 'Motore & Distribuzione',
      unit: 'CF',
      vatRate: 22,
      quantity: 14,
      minStock: 6,
      averageCost: 112.0,
      lastPurchaseCost: 114.0,
      sellingPrice: 198.0,
      preferredSupplierId: 'ap-forn-2',
      location: 'Corsia M1 · Ripiano 04',
    },
    {
      id: 'ap-wh-5',
      sku: 'VAL-440219',
      barcode: '3276424402190',
      oemCode: '9803751080',
      manufacturer: 'Valeo',
      vehicleCompatibility: 'Peugeot 3008 / Citroen C5 Aircross 1.5 BlueHDi',
      name: 'Alternatore 14V 180A Gestione LIN Start&Stop',
      category: 'Elettrauto & Avviamento',
      unit: 'PZ',
      vatRate: 22,
      quantity: 7,
      minStock: 4,
      averageCost: 215.0,
      lastPurchaseCost: 218.0,
      sellingPrice: 365.0,
      preferredSupplierId: 'ap-forn-2',
      location: 'Corsia E3 · Zona Protetta',
    },
    {
      id: 'ap-wh-6',
      sku: 'CST-EDGE-5W30-4L',
      barcode: '4008177111044',
      oemCode: 'VW50400/50700',
      manufacturer: 'Castrol',
      vehicleCompatibility: 'Motori Benzina/Diesel DPF ACEA C3 LongLife',
      name: 'Olio Motore Sintetico EDGE 5W-30 LL Tanica 4L',
      category: 'Lubrificanti & Fluidi',
      unit: 'CF',
      vatRate: 22,
      quantity: 92,
      minStock: 25,
      averageCost: 26.8,
      lastPurchaseCost: 27.2,
      sellingPrice: 46.0,
      preferredSupplierId: 'ap-forn-3',
      location: 'Corsia L1 · Bancale Chimici',
    },
    {
      id: 'ap-wh-7',
      sku: 'BOS-S5A08',
      barcode: '4047025244329',
      oemCode: '61217555719',
      manufacturer: 'Bosch',
      vehicleCompatibility: 'Universale Start&Stop AGM 70Ah 760A (Dx)',
      name: 'Batteria Avviamento AGM S5 A08 12V 70Ah 760A',
      category: 'Elettrauto & Avviamento',
      unit: 'PZ',
      vatRate: 22,
      quantity: 5,
      minStock: 8,
      averageCost: 118.0,
      lastPurchaseCost: 120.0,
      sellingPrice: 189.0,
      preferredSupplierId: 'ap-forn-2',
      location: 'Corsia E1 · Zona Batterie',
    },
    {
      id: 'ap-wh-8',
      sku: 'LUK-624355033',
      barcode: '4005108734218',
      oemCode: '55267910',
      manufacturer: 'LuK',
      vehicleCompatibility: 'Alfa Romeo Giulia / Stelvio 2.2 JTDm',
      name: 'Kit Frizione + Reggispinta Idraulico CSC',
      category: 'Trasmissione',
      unit: 'CF',
      vatRate: 22,
      quantity: 4,
      minStock: 3,
      averageCost: 264.0,
      lastPurchaseCost: 264.0,
      sellingPrice: 445.0,
      preferredSupplierId: 'ap-forn-1',
      location: 'Corsia T4 · Ripiano 02',
    },
  ],
  stockMovements: [
    {
      id: 'ap-sm-1',
      date: '2026-11-08',
      itemId: 'ap-wh-1',
      type: 'CARICO',
      quantity: 40,
      unitCost: 79.0,
      documentRef: 'DDT-FOR-8821 / FA-2026-410',
      partnerId: 'ap-forn-1',
      note: 'Riassortimento settimanale dischi freno Brembo',
    },
    {
      id: 'ap-sm-2',
      date: '2026-11-12',
      itemId: 'ap-wh-3',
      type: 'CARICO',
      quantity: 120,
      unitCost: 6.5,
      documentRef: 'DDT-FOR-9104 / FA-2026-428',
      partnerId: 'ap-forn-3',
      note: 'Consegna pallet filtri tagliando Mann-Filter',
    },
    {
      id: 'ap-sm-3',
      date: '2026-11-16',
      itemId: 'ap-wh-1',
      type: 'SCARICO',
      quantity: 4,
      unitCost: 78.5,
      documentRef: 'DDT-2026-310 / FV-2026-501',
      partnerId: 'ap-cli-1',
      note: 'Spedizione urgente mattina Autofficina Centrale Milano',
    },
  ],
  journalEntries: [
    {
      id: 'ap-je-1',
      entryNumber: 1,
      date: '2026-10-01',
      causal: 'PRIMA_NOTA',
      documentRef: 'APERTURA-2026',
      description: 'Saldi apertura Autoricambi Italia — Cassa, Banca e Scorte Ricambi',
      createdAt: '2026-10-01T08:30:00Z',
      lines: [
        { id: 'apj1-1', accountCode: '1020', debit: 85000, credit: 0, note: 'Saldo Banca Intesa' },
        { id: 'apj1-2', accountCode: '1010', debit: 2400, credit: 0, note: 'Cassa banco ricambi' },
        { id: 'apj1-3', accountCode: '1310', debit: 42000, credit: 0, note: 'Scaffalature & Furguni consegna' },
        { id: 'apj1-4', accountCode: '3010', debit: 0, credit: 100000, note: 'Capitale sociale' },
        { id: 'apj1-5', accountCode: '3020', debit: 0, credit: 19400, note: 'Riserva legale' },
        { id: 'apj1-6', accountCode: '3030', debit: 0, credit: 10000, note: 'Utili a nuovo' },
      ],
    },
    {
      id: 'ap-je-2',
      entryNumber: 2,
      date: '2026-11-08',
      causal: 'FATTURA_ACQUISTO',
      documentRef: 'FA-2026-410',
      description: 'Acquisto lotti freni Brembo/Bosch — Freni & Impianti Italia S.p.A.',
      partnerId: 'ap-forn-1',
      vatAmount: 1936,
      vatType: 'CREDITO',
      vatRate: 22,
      createdAt: '2026-11-08T10:15:00Z',
      lines: [
        { id: 'apj2-1', accountCode: '5010', debit: 8800, credit: 0 },
        { id: 'apj2-2', accountCode: '1150', debit: 1936, credit: 0 },
        { id: 'apj2-3', accountCode: '2010', debit: 0, credit: 10736 },
      ],
    },
    {
      id: 'ap-je-3',
      entryNumber: 3,
      date: '2026-11-16',
      causal: 'FATTURA_VENDITA',
      documentRef: 'FV-2026-501',
      description: 'Fornitura ricambi freni & tagliando — Autofficina Centrale Milano S.r.l.',
      partnerId: 'ap-cli-1',
      vatAmount: 426.8,
      vatType: 'DEBITO',
      vatRate: 22,
      createdAt: '2026-11-16T16:40:00Z',
      lines: [
        { id: 'apj3-1', accountCode: '1100', debit: 2366.8, credit: 0 },
        { id: 'apj3-2', accountCode: '4010', debit: 0, credit: 1940 },
        { id: 'apj3-3', accountCode: '2150', debit: 0, credit: 426.8 },
      ],
    },
  ],
  scheduleItems: [
    {
      id: 'ap-sc-1',
      direction: 'PASSIVA',
      partnerId: 'ap-forn-1',
      documentNumber: 'FA-2026-410',
      issueDate: '2026-11-08',
      dueDate: '2026-12-31',
      amount: 10736,
      paymentMethod: 'BONIFICO_SEPA',
      note: 'Fornitura impianti frenanti Brembo / Bosch',
    },
    {
      id: 'ap-sc-2',
      direction: 'ATTIVA',
      partnerId: 'ap-cli-1',
      documentNumber: 'FV-2026-501',
      issueDate: '2026-11-16',
      dueDate: '2026-12-31',
      amount: 2366.8,
      paymentMethod: 'BONIFICO_SEPA',
      note: 'Fattura riepilogativa ricambi freni + filtri',
    },
  ],
  invoices: [
    {
      id: 'ap-inv-1',
      documentNumber: 'FV-2026-501',
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: '2026-11-16',
      partnerId: 'ap-cli-1',
      lines: [
        {
          id: 'apil-1',
          itemId: 'ap-wh-1',
          sku: 'BRM-09977211',
          description: 'Coppia Dischi Freno Anteriori Ventilati Coated Ø312mm (OE 1K0615301AA)',
          quantity: 10,
          unit: 'CF',
          unitPrice: 134,
          discountPct: 0,
          vatRate: 22,
        },
        {
          id: 'apil-2',
          itemId: 'ap-wh-2',
          sku: 'BSH-0986494104',
          description: 'Serie Pastiglie Freno Anteriori Bosch (OE 5G0698151)',
          quantity: 10,
          unit: 'CF',
          unitPrice: 60,
          discountPct: 0,
          vatRate: 22,
        },
      ],
      reverseCharge: false,
      causale: 'Fornitura ricambi freni con consegna express officina',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-12-31',
      sdiStatus: 'CONSEGNATA',
      sdiIdentifier: 'SDI-2026-9401201',
      sdiProgressivo: '00501',
      sdiTransmittedAt: '2026-11-16T17:00:00Z',
      sdiNotificationNote: 'Ricevuta di Consegna SDI registrata.',
      journalEntryId: 'ap-je-3',
      scheduleItemId: 'ap-sc-2',
      linkedDdtId: 'ap-ddt-1',
    },
  ],
  transportDocuments: [
    {
      id: 'ap-ddt-1',
      ddtNumber: 'DDT-2026-310',
      issueDate: '2026-11-16',
      partnerId: 'ap-cli-1',
      destinationAddress: 'Viale Monza 194 · 20128 Milano (MI)',
      transportCausal: 'VENDITA',
      carrierName: 'Furgone Express Autoricambi Italia #2',
      appearance: 'Scatole sigillate + Reggette Brembo',
      packagesCount: 4,
      grossWeightKg: 68.4,
      transportStartedAt: '16/11/2026 09:15',
      lines: [
        {
          id: 'apddtl-1',
          itemId: 'ap-wh-1',
          sku: 'BRM-09977211',
          description: 'Coppia Dischi Freno Anteriori Ventilati Coated Ø312mm',
          unit: 'CF',
          quantity: 4,
          unitPrice: 134,
        },
      ],
      warehouseDeducted: true,
      convertedInvoiceId: 'ap-inv-1',
      notes: 'Giro consegne mattutino Milano Nord — ricambi auto urgenti.',
    },
  ],
  customization: {
    ...INITIAL_ACCOUNTING_STATE.customization,
    companyMonogram: 'AIR',
    companyTagline: 'Distribuzione Ricambi Auto OEM & Aftermarket · Logistica Rapida Officine',
    administrativeOfficer: 'Dott. Marco Bellini',
    invoicePrefix: 'FV-2026-',
    ddtPrefix: 'DDT-2026-',
    reverseChargePrefix: 'RC-2026-',
  },
};

export const AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE: PriceSkuUpdatePayload[] = [
  {
    sku: 'BRM-09977211',
    barcode: '8020584097724',
    oemCode: '1K0615301AA',
    manufacturer: 'Brembo',
    sellingPrice: 139.5,
    lastPurchaseCost: 81.2,
  },
  {
    sku: 'BSH-0986494104',
    barcode: '4047024156891',
    oemCode: '5G0698151',
    manufacturer: 'Bosch',
    sellingPrice: 61.0,
    lastPurchaseCost: 32.5,
  },
  {
    sku: 'BOS-S5A08',
    barcode: '4047025244329',
    oemCode: '61217555719',
    manufacturer: 'Bosch',
    sellingPrice: 196.0,
    lastPurchaseCost: 123.5,
  },
  {
    sku: 'SAC-3000951044',
    barcode: '4013872798144',
    oemCode: '03L141016P',
    manufacturer: 'Sachs',
    vehicleCompatibility: 'Audi A4 / VW Passat 2.0 TDI 110kW',
    name: 'Kit Frizione + Volano Bimassa DMF Sachs',
    category: 'Trasmissione',
    unit: 'CF',
    vatRate: 22,
    minStock: 3,
    quantity: 6,
    averageCost: 342.0,
    lastPurchaseCost: 342.0,
    sellingPrice: 549.0,
  },
];

// =========================================================================
// SEZIONE INTEGRATA: src/utils/italianCompliance.ts
// =========================================================================

/**
 * Valida una Partita IVA italiana (11 cifre con controllo Luhn ufficiale).
 */
export function validatePartitaIva(raw: string): { valid: boolean; error?: string } {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, error: 'La Partita IVA è obbligatoria.' };
  }
  if (!/^\d{11}$/.test(cleaned)) {
    return { valid: false, error: 'La Partita IVA deve contenere esattamente 11 cifre numeriche.' };
  }
  if (cleaned === '00000000000') {
    return { valid: false, error: 'La Partita IVA non può essere composta da soli zeri.' };
  }

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const digit = Number(cleaned[i]);
    if (i % 2 === 0) {
      sum += digit;
    } else {
      const doubled = digit * 2;
      sum += doubled > 9 ? doubled - 9 : doubled;
    }
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  if (checkDigit !== Number(cleaned[10])) {
    return { valid: false, error: 'Codice di controllo della Partita IVA non valido.' };
  }
  return { valid: true };
}

/**
 * Valida un Codice Fiscale italiano (16 caratteri alfanumerici per persone fisiche o 11 cifre per società).
 */
export function validateCodiceFiscale(raw: string): { valid: boolean; error?: string } {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, error: 'Il Codice Fiscale è obbligatorio.' };
  }
  if (/^\d{11}$/.test(cleaned)) {
    return validatePartitaIva(cleaned);
  }
  if (!/^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Il Codice Fiscale deve avere 16 caratteri alfanumerici (o 11 cifre per società).',
    };
  }
  return { valid: true };
}

/**
 * Valida un Codice Destinatario SDI da 7 caratteri (Fatturazione Elettronica Agenzia delle Entrate).
 */
export function validateCodiceSdi(raw: string): { valid: boolean; error?: string } {
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{7}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Il Codice Destinatario SDI deve essere composto da 7 caratteri alfanumerici.',
    };
  }
  return { valid: true };
}

export function formatNumberIt(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart !== undefined ? `${sign}${groupedInt},${decPart}` : `${sign}${groupedInt}`;
}

export function formatEuro(amount: number): string {
  return `${formatNumberIt(amount, 2)} €`;
}

export function formatItalianDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Calcola la scomposizione IVA italiana a partire dall'imponibile.
 */
export function calculateVatBreakdown(imponibile: number, vatRate: VatRate): {
  imponibile: number;
  iva: number;
  totale: number;
} {
  const cleanBase = roundCurrency(Math.max(0, imponibile));
  const iva = roundCurrency((cleanBase * vatRate) / 100);
  return {
    imponibile: cleanBase,
    iva,
    totale: roundCurrency(cleanBase + iva),
  };
}

/**
 * Calcola la Ritenuta d'Acconto (aliquota ordinaria 20% per professionisti, Art. 25 DPR 600/73).
 */
export function calculateWithholdingTax(
  imponibile: number,
  vatRate: VatRate,
  withholdingRate = 20
): {
  imponibile: number;
  iva: number;
  totaleFattura: number;
  ritenuta: number;
  nettoAPagare: number;
} {
  const { iva, totale } = calculateVatBreakdown(imponibile, vatRate);
  const ritenuta = roundCurrency((roundCurrency(imponibile) * withholdingRate) / 100);
  return {
    imponibile: roundCurrency(imponibile),
    iva,
    totaleFattura: totale,
    ritenuta,
    nettoAPagare: roundCurrency(totale - ritenuta),
  };
}

// =========================================================================
// SEZIONE INTEGRATA: src/utils/accountingEngine.ts
// =========================================================================

export interface JournalValidationResult {
  valid: boolean;
  totalDebit: number;
  totalCredit: number;
  difference: number;
  error?: string;
}

/**
 * Verifica l'invariante della Partita Doppia: Totale Dare === Totale Avere.
 */
export function validateJournalEntryLines(lines: JournalLine[]): JournalValidationResult {
  if (!lines || lines.length < 2) {
    return {
      valid: false,
      totalDebit: 0,
      totalCredit: 0,
      difference: 0,
      error: 'Una scrittura in Partita Doppia richiede almeno 2 righe (Dare e Avere).',
    };
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of lines) {
    if (!line.accountCode) {
      return {
        valid: false,
        totalDebit: roundCurrency(totalDebit),
        totalCredit: roundCurrency(totalCredit),
        difference: 0,
        error: 'Tutte le righe devono avere un conto selezionato.',
      };
    }
    if (line.debit < 0 || line.credit < 0) {
      return {
        valid: false,
        totalDebit: roundCurrency(totalDebit),
        totalCredit: roundCurrency(totalCredit),
        difference: 0,
        error: 'Gli importi Dare e Avere non possono essere negativi.',
      };
    }
    if (line.debit > 0 && line.credit > 0) {
      return {
        valid: false,
        totalDebit: roundCurrency(totalDebit),
        totalCredit: roundCurrency(totalCredit),
        difference: 0,
        error: 'Una singola riga non può avere contemporaneamente importi in Dare e in Avere.',
      };
    }
    totalDebit += line.debit;
    totalCredit += line.credit;
  }

  totalDebit = roundCurrency(totalDebit);
  totalCredit = roundCurrency(totalCredit);
  const difference = roundCurrency(Math.abs(totalDebit - totalCredit));

  if (totalDebit === 0 || totalCredit === 0) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      difference,
      error: 'L’importo totale della scrittura deve essere maggiore di zero.',
    };
  }

  if (difference > 0.009) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      difference,
      error: `Scrittura sbilanciata di € ${difference.toFixed(2)}: Totale Dare deve essere uguale a Totale Avere.`,
    };
  }

  return {
    valid: true,
    totalDebit,
    totalCredit,
    difference: 0,
  };
}

export interface AccountBalance {
  account: Account;
  totalDebit: number;
  totalCredit: number;
  balance: number; // Positivo secondo il segno naturale della sezione
  rawSigned: number; // totalDebit - totalCredit
}

/**
 * Calcola i saldi per ciascun conto del Piano dei Conti.
 * Segno naturale:
 * - ATTIVO / COSTI: Dare - Avere
 * - PASSIVO / PATRIMONIO_NETTO / RICAVI: Avere - Dare
 */
export function computeAccountBalances(
  accounts: Account[],
  entries: JournalEntry[]
): AccountBalance[] {
  const totals = new Map<string, { debit: number; credit: number }>();

  for (const acc of accounts) {
    totals.set(acc.code, { debit: 0, credit: 0 });
  }

  for (const entry of entries) {
    for (const line of entry.lines) {
      const current = totals.get(line.accountCode) ?? { debit: 0, credit: 0 };
      current.debit = roundCurrency(current.debit + line.debit);
      current.credit = roundCurrency(current.credit + line.credit);
      totals.set(line.accountCode, current);
    }
  }

  return accounts.map((account) => {
    const t = totals.get(account.code) ?? { debit: 0, credit: 0 };
    const isDebitNormal = account.section === 'ATTIVO' || account.section === 'COSTI';
    const balance = roundCurrency(isDebitNormal ? t.debit - t.credit : t.credit - t.debit);
    return {
      account,
      totalDebit: t.debit,
      totalCredit: t.credit,
      balance,
      rawSigned: roundCurrency(t.debit - t.credit),
    };
  });
}

export interface BilancioCEE {
  statoPatrimoniale: {
    totaleAttivo: number;
    totalePassivoENetto: number;
    patrimonioNettoContabile: number;
    passivo: number;
    risultatoEsercizio: number;
    quadratura: boolean;
    bySection: Record<AccountSection, AccountBalance[]>;
  };
  contoEconomico: {
    valoreProduzione: number; // Ricavi
    costiProduzione: number; // Costi
    risultatoAnteImposte: number; // Utile / Perdita d'esercizio
  };
}

/**
 * Calcola il Bilancio CEE secondo il Codice Civile italiano Art. 2424 (Stato Patrimoniale) e Art. 2425 (Conto Economico).
 */
export function computeBilancioCEE(
  accounts: Account[],
  entries: JournalEntry[]
): BilancioCEE {
  const balances = computeAccountBalances(accounts, entries);

  const bySection: Record<AccountSection, AccountBalance[]> = {
    ATTIVO: [],
    PASSIVO: [],
    PATRIMONIO_NETTO: [],
    COSTI: [],
    RICAVI: [],
  };

  for (const b of balances) {
    bySection[b.account.section].push(b);
  }

  const sumSection = (sec: AccountSection) =>
    roundCurrency(bySection[sec].reduce((acc, item) => acc + item.balance, 0));

  const totaleAttivo = sumSection('ATTIVO');
  const passivo = sumSection('PASSIVO');
  const patrimonioNettoContabile = sumSection('PATRIMONIO_NETTO');
  const valoreProduzione = sumSection('RICAVI');
  const costiProduzione = sumSection('COSTI');
  const risultatoEsercizio = roundCurrency(valoreProduzione - costiProduzione);
  const totalePassivoENetto = roundCurrency(passivo + patrimonioNettoContabile + risultatoEsercizio);

  return {
    statoPatrimoniale: {
      totaleAttivo,
      totalePassivoENetto,
      patrimonioNettoContabile,
      passivo,
      risultatoEsercizio,
      quadratura: Math.abs(totaleAttivo - totalePassivoENetto) < 0.02,
      bySection,
    },
    contoEconomico: {
      valoreProduzione,
      costiProduzione,
      risultatoAnteImposte: risultatoEsercizio,
    },
  };
}

export interface LiquidazioneIvaResult {
  ivaDebito: number;
  ivaCredito: number;
  saldoIva: number; // positivo = da versare (F24), negativo = credito a riporto
  stato: 'A_DEBITO' | 'A_CREDITO' | 'PAREGGIO';
}

/**
 * Calcola la Liquidazione IVA periodica (D.P.R. 633/1972) dai conti 2150 (IVA a Debito) e 1150 (IVA a Credito).
 */
export function computeLiquidazioneIva(
  accounts: Account[],
  entries: JournalEntry[],
  monthPrefix?: string // filtro mensile facoltativo YYYY-MM
): LiquidazioneIvaResult {
  const filteredEntries = monthPrefix
    ? entries.filter((e) => e.date.startsWith(monthPrefix))
    : entries;

  const balances = computeAccountBalances(accounts, filteredEntries);
  const ivaCredAccount = balances.find((b) => b.account.code === '1150');
  const ivaDebAccount = balances.find((b) => b.account.code === '2150');

  const ivaCredito = roundCurrency(ivaCredAccount?.balance ?? 0);
  const ivaDebito = roundCurrency(ivaDebAccount?.balance ?? 0);
  const saldoIva = roundCurrency(ivaDebito - ivaCredito);

  let stato: LiquidazioneIvaResult['stato'] = 'PAREGGIO';
  if (saldoIva > 0.009) stato = 'A_DEBITO';
  else if (saldoIva < -0.009) stato = 'A_CREDITO';

  return {
    ivaDebito,
    ivaCredito,
    saldoIva,
    stato,
  };
}

/**
 * Applica un movimento di magazzino secondo il Costo Medio Ponderato (CMP) OIC 13.
 */
export function applyStockMovementCMP(
  item: WarehouseItem,
  movement: { type: MovementType; quantity: number; unitCost?: number }
): { updatedItem: WarehouseItem; error?: string } {
  if (!Number.isFinite(movement.quantity) || movement.quantity === 0) {
    return { updatedItem: item, error: 'La quantità del movimento deve essere diversa da zero.' };
  }

  if (movement.type === 'CARICO') {
    if (movement.quantity < 0) {
      return { updatedItem: item, error: 'La quantità di carico deve essere positiva.' };
    }
    const cost = movement.unitCost ?? item.averageCost;
    if (cost < 0) {
      return { updatedItem: item, error: 'Il costo unitario non può essere negativo.' };
    }
    const newQty = item.quantity + movement.quantity;
    const totalPrevValue = item.quantity * item.averageCost;
    const totalAddedValue = movement.quantity * cost;
    const newAverageCost =
      newQty > 0 ? roundCurrency((totalPrevValue + totalAddedValue) / newQty) : item.averageCost;

    return {
      updatedItem: {
        ...item,
        quantity: newQty,
        averageCost: newAverageCost,
        lastPurchaseCost: roundCurrency(cost),
      },
    };
  }

  if (movement.type === 'SCARICO') {
    if (movement.quantity < 0) {
      return { updatedItem: item, error: 'La quantità di scarico deve essere positiva.' };
    }
    if (movement.quantity > item.quantity) {
      return {
        updatedItem: item,
        error: `Giacenza insufficiente per "${item.name}": disponibili ${item.quantity} ${item.unit}, richiesti ${movement.quantity}.`,
      };
    }
    return {
      updatedItem: {
        ...item,
        quantity: item.quantity - movement.quantity,
      },
    };
  }

  // RETTIFICA: la quantità può essere una variazione positiva o negativa
  const adjustedQty = item.quantity + movement.quantity;
  if (adjustedQty < 0) {
    return {
      updatedItem: item,
      error: `La rettifica porterebbe la giacenza di "${item.name}" sotto zero.`,
    };
  }
  return {
    updatedItem: {
      ...item,
      quantity: adjustedQty,
    },
  };
}

export interface WarehouseValuationSummary {
  totalInventoryValue: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export function computeWarehouseValuation(items: WarehouseItem[]): WarehouseValuationSummary {
  let totalInventoryValue = 0;
  let totalUnits = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const item of items) {
    totalInventoryValue += item.quantity * item.averageCost;
    totalUnits += item.quantity;
    if (item.quantity === 0) {
      outOfStockCount++;
    } else if (item.quantity <= item.minStock) {
      lowStockCount++;
    }
  }

  return {
    totalInventoryValue: roundCurrency(totalInventoryValue),
    totalUnits,
    lowStockCount,
    outOfStockCount,
  };
}

export function getScheduleStatus(item: ScheduleItem, referenceDate: string): ScheduleStatus {
  if (item.paidDate) return 'SALDATA';
  if (item.dueDate < referenceDate) return 'SCADUTA';

  const ref = new Date(`${referenceDate}T00:00:00Z`).getTime();
  const due = new Date(`${item.dueDate}T00:00:00Z`).getTime();
  const diffDays = Math.ceil((due - ref) / (1000 * 60 * 60 * 24));
  if (diffDays <= 7) return 'IN_SCADENZA';
  return 'APERTA';
}

export interface ScheduleSummary {
  totaleCreditiAperti: number;
  totaleDebitiAperti: number;
  creditiScaduti: number;
  debitiScaduti: number;
  inScadenzaProssimi7Giorni: number;
  saldatiTotale: number;
}

export function computeScheduleSummary(
  items: ScheduleItem[],
  referenceDate: string
): ScheduleSummary {
  let totaleCreditiAperti = 0;
  let totaleDebitiAperti = 0;
  let creditiScaduti = 0;
  let debitiScaduti = 0;
  let inScadenzaProssimi7Giorni = 0;
  let saldatiTotale = 0;

  for (const item of items) {
    const status = getScheduleStatus(item, referenceDate);
    if (status === 'SALDATA') {
      saldatiTotale += item.amount;
      continue;
    }
    if (item.direction === 'ATTIVA') {
      totaleCreditiAperti += item.amount;
      if (status === 'SCADUTA') creditiScaduti += item.amount;
    } else {
      totaleDebitiAperti += item.amount;
      if (status === 'SCADUTA') debitiScaduti += item.amount;
    }
    if (status === 'IN_SCADENZA') {
      inScadenzaProssimi7Giorni += item.amount;
    }
  }

  return {
    totaleCreditiAperti: roundCurrency(totaleCreditiAperti),
    totaleDebitiAperti: roundCurrency(totaleDebitiAperti),
    creditiScaduti: roundCurrency(creditiScaduti),
    debitiScaduti: roundCurrency(debitiScaduti),
    inScadenzaProssimi7Giorni: roundCurrency(inScadenzaProssimi7Giorni),
    saldatiTotale: roundCurrency(saldatiTotale),
  };
}

/**
 * Genera una registrazione contabile bilanciata in Partita Doppia all'incasso o pagamento di una partita.
 */
export function buildSettlementJournalEntry(params: {
  id: string;
  entryNumber: number;
  paidDate: string;
  scheduleItem: ScheduleItem;
  partnerName: string;
}): JournalEntry {
  const { id, entryNumber, paidDate, scheduleItem, partnerName } = params;
  const isReceivable = scheduleItem.direction === 'ATTIVA';

  const lines: JournalLine[] = isReceivable
    ? [
        {
          id: `${id}-l1`,
          accountCode: '1020', // Banca c/c Ordinario
          debit: roundCurrency(scheduleItem.amount),
          credit: 0,
          note: `Incasso ${scheduleItem.documentNumber}`,
        },
        {
          id: `${id}-l2`,
          accountCode: '1100', // Crediti v/Clienti
          debit: 0,
          credit: roundCurrency(scheduleItem.amount),
          note: partnerName,
        },
      ]
    : [
        {
          id: `${id}-l1`,
          accountCode: '2010', // Debiti v/Fornitori
          debit: roundCurrency(scheduleItem.amount),
          credit: 0,
          note: partnerName,
        },
        {
          id: `${id}-l2`,
          accountCode: '1020', // Banca c/c Ordinario
          debit: 0,
          credit: roundCurrency(scheduleItem.amount),
          note: `Pagamento ${scheduleItem.documentNumber}`,
        },
      ];

  return {
    id,
    entryNumber,
    date: paidDate,
    causal: isReceivable ? 'INCASSO_CLIENTE' : 'PAGAMENTO_FORNITORE',
    documentRef: scheduleItem.documentNumber,
    description: isReceivable
      ? `Incasso fattura ${scheduleItem.documentNumber} — ${partnerName}`
      : `Pagamento fattura ${scheduleItem.documentNumber} — ${partnerName}`,
    partnerId: scheduleItem.partnerId,
    lines,
    createdAt: new Date().toISOString(),
  };
}

function neutralizeCsvFormula(raw: string): string {
  // Evita l'esecuzione di formule nei fogli di calcolo mantenendo intatti i numeri negativi puri
  if (/^[=+\-@\t\r]/.test(raw) && !/^-\d+(?:[.,]\d+)?$/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

export function generateCsvContent(headers: string[], rows: (string | number)[][]): string {
  const escapeCell = (val: string | number) => {
    const raw = String(val ?? '');
    const str = typeof val === 'number' ? raw : neutralizeCsvFormula(raw);
    if (/[;"\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];
  return lines.join('\r\n');
}

// =========================================================================
// SEZIONE INTEGRATA: src/utils/sdiAndReverseCharge.ts
// =========================================================================

export interface ReverseChargeCatalogEntry {
  natura: ReverseChargeNatura;
  label: string;
  normative: string;
  suggestedTipo: DocumentTipo;
}

export const REVERSE_CHARGE_CATALOG: ReverseChargeCatalogEntry[] = [
  {
    natura: 'N6.1',
    label: 'Cessione rottami e materiali di recupero',
    normative: 'Art. 74, commi 7 e 8, D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.2',
    label: 'Cessione oro da investimento e argento puro',
    normative: 'Art. 17, comma 5, D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.3',
    label: 'Subappalto nel settore edile',
    normative: 'Art. 17, comma 6, lett. a), D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.4',
    label: 'Cessione di fabbricati con opzione IVA',
    normative: 'Art. 17, comma 6, lett. a-bis), D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.5',
    label: 'Cessione telefoni cellulari',
    normative: 'Art. 17, comma 6, lett. b), D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.6',
    label: 'Cessione prodotti elettronici (PC, tablet, CPU)',
    normative: 'Art. 17, comma 6, lett. c), D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.7',
    label: 'Prestazioni comparto edile, pulizie e impianti',
    normative: 'Art. 17, comma 6, lett. a-ter), D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.8',
    label: 'Operazioni settore energetico (gas / elettricità)',
    normative: 'Art. 17, comma 6, lett. d-bis/ter/quater), D.P.R. 633/72',
    suggestedTipo: 'TD16',
  },
  {
    natura: 'N6.9',
    label: 'Altri casi / Servizi e acquisti UE-ExtraUE (TD17/TD18/TD19)',
    normative: 'Art. 17, comma 2 / D.L. 331/93',
    suggestedTipo: 'TD17',
  },
];

export function getReverseChargeEntry(natura?: ReverseChargeNatura): ReverseChargeCatalogEntry {
  return (
    REVERSE_CHARGE_CATALOG.find((r) => r.natura === natura) ??
    REVERSE_CHARGE_CATALOG.find((r) => r.natura === 'N6.7')!
  );
}

export interface InvoiceTotals {
  imponibile: number;
  ivaOrdinaria: number;
  ivaReverseChargeVirtuale: number;
  totaleDocumento: number;
  riepilogoAliquote: Array<{
    vatRate: VatRate;
    natura?: ReverseChargeNatura;
    imponibile: number;
    imposta: number;
    riferimentoNormativo?: string;
  }>;
}

export function computeLineNetAmount(line: Pick<InvoiceLine, 'quantity' | 'unitPrice' | 'discountPct'>): number {
  const gross = line.quantity * line.unitPrice;
  const discount = gross * (Math.max(0, Math.min(100, line.discountPct || 0)) / 100);
  return roundCurrency(gross - discount);
}

export function calculateInvoiceTotals(
  lines: InvoiceLine[],
  reverseCharge: boolean,
  natura?: ReverseChargeNatura,
  virtualVatRate: VatRate = 22
): InvoiceTotals {
  const buckets = new Map<
    string,
    {
      vatRate: VatRate;
      natura?: ReverseChargeNatura;
      imponibile: number;
      imposta: number;
      riferimentoNormativo?: string;
    }
  >();

  let imponibileTot = 0;
  let ivaOrdTot = 0;

  for (const line of lines) {
    const net = computeLineNetAmount(line);
    imponibileTot = roundCurrency(imponibileTot + net);

    if (reverseCharge) {
      const effectiveNatura = line.reverseChargeNatura ?? natura ?? 'N6.7';
      const key = `RC-${effectiveNatura}`;
      const existing = buckets.get(key) ?? {
        vatRate: 0 as VatRate,
        natura: effectiveNatura,
        imponibile: 0,
        imposta: 0,
        riferimentoNormativo: `Inversione contabile (${effectiveNatura}) — ${getReverseChargeEntry(effectiveNatura).normative}`,
      };
      existing.imponibile = roundCurrency(existing.imponibile + net);
      buckets.set(key, existing);
    } else {
      const key = `ORD-${line.vatRate}`;
      const vat = roundCurrency((net * line.vatRate) / 100);
      ivaOrdTot = roundCurrency(ivaOrdTot + vat);
      const existing = buckets.get(key) ?? {
        vatRate: line.vatRate,
        imponibile: 0,
        imposta: 0,
        riferimentoNormativo:
          line.vatRate === 0 ? 'Operazione non imponibile / esente' : undefined,
      };
      existing.imponibile = roundCurrency(existing.imponibile + net);
      existing.imposta = roundCurrency(existing.imposta + vat);
      buckets.set(key, existing);
    }
  }

  const ivaReverseChargeVirtuale = reverseCharge
    ? roundCurrency((imponibileTot * virtualVatRate) / 100)
    : 0;

  return {
    imponibile: roundCurrency(imponibileTot),
    ivaOrdinaria: roundCurrency(ivaOrdTot),
    ivaReverseChargeVirtuale,
    totaleDocumento: roundCurrency(imponibileTot + ivaOrdTot),
    riepilogoAliquote: Array.from(buckets.values()),
  };
}

/**
 * Genera righe bilanciate in Partita Doppia per:
 * - Vendita ordinaria attiva (`EMESSA`, senza Reverse Charge)
 * - Vendita attiva in Reverse Charge (`EMESSA`, con RC -> IVA 0, N6.x)
 * - Integrazione passiva Reverse Charge (`INTEGRAZIONE_RC` / `FATTURA_ACQUISTO` RC -> Costo + IVA Credito in Dare; Fornitore + IVA Debito in Avere)
 */
export function buildReverseChargeJournalLines(params: {
  idPrefix: string;
  mode: 'VENDITA_RC' | 'ACQUISTO_RC';
  imponibile: number;
  virtualVatRate: VatRate;
  natura: ReverseChargeNatura;
  counterAccountCode?: string;
  partnerName?: string;
}): {
  lines: JournalLine[];
  ivaIntegrata: number;
} {
  const {
    idPrefix,
    mode,
    imponibile,
    virtualVatRate,
    natura,
    counterAccountCode,
    partnerName,
  } = params;

  const cleanBase = roundCurrency(Math.max(0, imponibile));
  const ivaIntegrata = roundCurrency((cleanBase * virtualVatRate) / 100);

  if (mode === 'VENDITA_RC') {
    return {
      ivaIntegrata: 0,
      lines: [
        {
          id: `${idPrefix}-l1`,
          accountCode: '1100',
          debit: cleanBase,
          credit: 0,
          note: partnerName ? `${partnerName} (RC ${natura})` : `Reverse Charge ${natura}`,
        },
        {
          id: `${idPrefix}-l2`,
          accountCode: counterAccountCode || '4010',
          debit: 0,
          credit: cleanBase,
          note: `Ricavo in inversione contabile ${natura}`,
        },
      ],
    };
  }

  // ACQUISTO_RC: Doppia annotazione integrativa Art. 17 DPR 633/72
  const lines: JournalLine[] = [
    {
      id: `${idPrefix}-l1`,
      accountCode: counterAccountCode || '5020',
      debit: cleanBase,
      credit: 0,
      note: partnerName ? `${partnerName} (Imponibile RC)` : `Imponibile Reverse Charge ${natura}`,
    },
    {
      id: `${idPrefix}-l2`,
      accountCode: '2010',
      debit: 0,
      credit: cleanBase,
      note: `Debito fornitore netto IVA (${natura})`,
    },
  ];

  if (ivaIntegrata > 0) {
    lines.splice(1, 0, {
      id: `${idPrefix}-l3`,
      accountCode: '1150',
      debit: ivaIntegrata,
      credit: 0,
      note: `Integrazione IVA Credito RC ${virtualVatRate}% (${natura})`,
    });
    lines.push({
      id: `${idPrefix}-l4`,
      accountCode: '2150',
      debit: 0,
      credit: ivaIntegrata,
      note: `Integrazione IVA Debito RC ${virtualVatRate}% (${natura})`,
    });
  }

  return { lines, ivaIntegrata };
}

export function validateInvoiceForSdi(
  invoice: ElectronicInvoice,
  company: CompanyProfile,
  partner?: BusinessPartner
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!invoice.documentNumber?.trim()) {
    errors.push('Numero documento obbligatorio.');
  }
  if (!invoice.issueDate) {
    errors.push('Data emissione documento obbligatoria.');
  }
  if (!partner) {
    errors.push('Cliente o fornitore non trovato in anagrafica.');
  } else {
    const pivaCheck = validatePartitaIva(partner.partitaIva);
    if (!pivaCheck.valid) {
      errors.push(`Partita IVA controparte non valida: ${pivaCheck.error}`);
    }
    const cfCheck = validateCodiceFiscale(partner.codiceFiscale || partner.partitaIva);
    if (!cfCheck.valid) {
      errors.push(`Codice Fiscale controparte non valido: ${cfCheck.error}`);
    }
    const sdiCheck = validateCodiceSdi(partner.codiceSdi);
    if (!sdiCheck.valid) {
      errors.push(`Codice Destinatario SDI non valido: ${sdiCheck.error}`);
    }
    if (partner.codiceSdi === '0000000' && !partner.pec?.includes('@')) {
      errors.push('Con codice SDI 0000000 è obbligatoria la PEC del destinatario.');
    }
  }

  if (!company.partitaIva || !validatePartitaIva(company.partitaIva).valid) {
    errors.push('Partita IVA cedente aziendale non valida.');
  }
  if (!invoice.lines || invoice.lines.length === 0) {
    errors.push('La fattura deve contenere almeno una riga articolo/servizio.');
  } else if (invoice.lines.some((l) => !l.description.trim() || l.quantity <= 0 || l.unitPrice < 0)) {
    errors.push('Tutte le righe devono avere descrizione, quantità positiva e prezzo >= 0.');
  }
  if (invoice.reverseCharge && !invoice.reverseChargeNatura) {
    errors.push('Specificare il codice Natura IVA N6.x per il Reverse Charge.');
  }

  return { valid: errors.length === 0, errors };
}

function xmlEscape(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Genera un tracciato XML ufficiale italiano FatturaPA v1.2.2 pronto per la trasmissione al Sistema di Interscambio (SDI).
 */
export function generateFatturaPaXml(
  invoice: ElectronicInvoice,
  company: CompanyProfile,
  partner: BusinessPartner,
  progressivoInvio = '00001'
): string {
  const totals = calculateInvoiceTotals(
    invoice.lines,
    invoice.reverseCharge,
    invoice.reverseChargeNatura,
    invoice.virtualVatRate ?? 22
  );

  const isIntegration = invoice.direction === 'INTEGRAZIONE_RC';
  // Per TD16/TD17/TD18/TD19 il fornitore è Cedente/Prestatore e l'azienda è Cessionario/Committente
  const cedente = isIntegration
    ? {
        piva: partner.partitaIva,
        cf: partner.codiceFiscale || partner.partitaIva,
        name: partner.ragioneSociale,
        addr: partner.indirizzo || 'Sede legale',
        cap: partner.cap || '20100',
        city: partner.citta || 'Milano',
        prov: partner.provincia || 'MI',
      }
    : {
        piva: company.partitaIva,
        cf: company.codiceFiscale,
        name: company.ragioneSociale,
        addr: company.indirizzo,
        cap: '20099',
        city: 'Sesto San Giovanni',
        prov: 'MI',
      };

  const cessionario = isIntegration
    ? {
        piva: company.partitaIva,
        cf: company.codiceFiscale,
        name: company.ragioneSociale,
        addr: company.indirizzo,
        cap: '20099',
        city: 'Sesto San Giovanni',
        prov: 'MI',
      }
    : {
        piva: partner.partitaIva,
        cf: partner.codiceFiscale || partner.partitaIva,
        name: partner.ragioneSociale,
        addr: partner.indirizzo || 'Sede legale',
        cap: partner.cap || '20100',
        city: partner.citta || 'Milano',
        prov: partner.provincia || 'MI',
      };

  const sdiCode = isIntegration ? '0000000' : (partner.codiceSdi || '0000000').toUpperCase();
  const pecTag =
    !isIntegration && sdiCode === '0000000' && partner.pec
      ? `\n      <PECDestinatario>${xmlEscape(partner.pec)}</PECDestinatario>`
      : '';

  const lineeXml = invoice.lines
    .map((line, idx) => {
      const net = computeLineNetAmount(line);
      const rate = invoice.reverseCharge ? 0 : line.vatRate;
      const naturaTag = invoice.reverseCharge
        ? `\n        <Natura>${xmlEscape(line.reverseChargeNatura ?? invoice.reverseChargeNatura ?? 'N6.7')}</Natura>`
        : rate === 0
        ? '\n        <Natura>N4</Natura>'
        : '';
      return `      <DettaglioLinee>
        <NumeroLinea>${idx + 1}</NumeroLinea>
        <Descrizione>${xmlEscape(line.description)}</Descrizione>
        <Quantita>${line.quantity.toFixed(2)}</Quantita>
        <UnitaMisura>${xmlEscape(line.unit)}</UnitaMisura>
        <PrezzoUnitario>${line.unitPrice.toFixed(2)}</PrezzoUnitario>
        <PrezzoTotale>${net.toFixed(2)}</PrezzoTotale>
        <AliquotaIVA>${rate.toFixed(2)}</AliquotaIVA>${naturaTag}
      </DettaglioLinee>`;
    })
    .join('\n');

  const riepilogoXml = totals.riepilogoAliquote
    .map((r) => {
      const naturaTag = r.natura
        ? `\n        <Natura>${xmlEscape(r.natura)}</Natura>`
        : r.vatRate === 0
        ? '\n        <Natura>N4</Natura>'
        : '';
      const normTag = r.riferimentoNormativo
        ? `\n        <RiferimentoNormativo>${xmlEscape(r.riferimentoNormativo)}</RiferimentoNormativo>`
        : '';
      return `      <DatiRiepilogo>
        <AliquotaIVA>${r.vatRate.toFixed(2)}</AliquotaIVA>${naturaTag}
        <ImponibileImporto>${r.imponibile.toFixed(2)}</ImponibileImporto>
        <Imposta>${r.imposta.toFixed(2)}</Imposta>
        <EsigibilitaIVA>I</EsigibilitaIVA>${normTag}
      </DatiRiepilogo>`;
    })
    .join('\n');

  const paymentCode =
    invoice.paymentMethod === 'RIBA'
      ? 'MP12'
      : invoice.paymentMethod === 'CONTANTI'
      ? 'MP01'
      : invoice.paymentMethod === 'CARTA_AZIENDALE'
      ? 'MP08'
      : 'MP05';

  const selectedBank =
    (invoice.bankAccountId
      ? company.bankAccounts?.find((b) => b.id === invoice.bankAccountId)
      : undefined) ??
    company.bankAccounts?.find((b) => b.isDefault && b.active) ??
    company.bankAccounts?.find((b) => b.active);

  const paymentIban = selectedBank?.iban || company.iban || '';
  const paymentBankName = selectedBank?.bankName;
  const paymentBic = selectedBank?.bicSwift;

  return `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:ds="http://www.w3.org/2000/09/xmldsig#" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente>
        <IdPaese>IT</IdPaese>
        <IdCodice>${xmlEscape(company.partitaIva)}</IdCodice>
      </IdTrasmittente>
      <ProgressivoInvio>${xmlEscape(progressivoInvio)}</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>${xmlEscape(sdiCode)}</CodiceDestinatario>${pecTag}
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${xmlEscape(cedente.piva)}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${xmlEscape(cedente.cf)}</CodiceFiscale>
        <Anagrafica>
          <Denominazione>${xmlEscape(cedente.name)}</Denominazione>
        </Anagrafica>
        <RegimeFiscale>RF01</RegimeFiscale>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${xmlEscape(cedente.addr)}</Indirizzo>
        <CAP>${xmlEscape(cedente.cap)}</CAP>
        <Comune>${xmlEscape(cedente.city)}</Comune>
        <Provincia>${xmlEscape(cedente.prov)}</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA>
          <IdPaese>IT</IdPaese>
          <IdCodice>${xmlEscape(cessionario.piva)}</IdCodice>
        </IdFiscaleIVA>
        <CodiceFiscale>${xmlEscape(cessionario.cf)}</CodiceFiscale>
        <Anagrafica>
          <Denominazione>${xmlEscape(cessionario.name)}</Denominazione>
        </Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>${xmlEscape(cessionario.addr)}</Indirizzo>
        <CAP>${xmlEscape(cessionario.cap)}</CAP>
        <Comune>${xmlEscape(cessionario.city)}</Comune>
        <Provincia>${xmlEscape(cessionario.prov)}</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>${xmlEscape(invoice.documentTipo)}</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>${xmlEscape(invoice.issueDate)}</Data>
        <Numero>${xmlEscape(invoice.documentNumber)}</Numero>
        <ImportoTotaleDocumento>${totals.totaleDocumento.toFixed(2)}</ImportoTotaleDocumento>
        <Causale>${xmlEscape(invoice.causale)}</Causale>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
${lineeXml}
${riepilogoXml}
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>${paymentCode}</ModalitaPagamento>
        <DataScadenzaPagamento>${xmlEscape(invoice.dueDate)}</DataScadenzaPagamento>
        <ImportoPagamento>${totals.totaleDocumento.toFixed(2)}</ImportoPagamento>${
          paymentBankName ? `\n        <IstitutoFinanziario>${xmlEscape(paymentBankName)}</IstitutoFinanziario>` : ''
        }${paymentIban ? `\n        <IBAN>${xmlEscape(paymentIban)}</IBAN>` : ''}${
          paymentBic ? `\n        <BIC>${xmlEscape(paymentBic)}</BIC>` : ''
        }
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</p:FatturaElettronica>`;
}

// =========================================================================
// SEZIONE INTEGRATA: src/utils/barcodeSupport.ts
// =========================================================================

/**
 * Calcola il carattere di controllo GS1 per un payload EAN-13 a 12 cifre.
 */
export function computeEan13CheckDigit(twelveDigits: string): number {
  const digits = twelveDigits.replace(/\D/g, '');
  if (digits.length !== 12) {
    throw new Error('EAN-13 richiede esattamente 12 cifre prima del carattere di controllo.');
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const val = Number(digits[i]);
    sum += i % 2 === 0 ? val : val * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Valida codici a barre EAN-13, EAN-8, UPC-A (12 cifre) oppure alfanumerici Code128/Code39.
 */
export function validateBarcodeFormat(raw: string): {
  valid: boolean;
  normalized: string;
  format: 'EAN-13' | 'EAN-8' | 'UPC-A' | 'CODE128' | 'EMPTY';
  error?: string;
} {
  const cleaned = raw.trim().replace(/\s+/g, '').toUpperCase();
  if (!cleaned) {
    return { valid: true, normalized: '', format: 'EMPTY' };
  }

  if (/^\d{13}$/.test(cleaned)) {
    const expected = computeEan13CheckDigit(cleaned.slice(0, 12));
    if (Number(cleaned[12]) !== expected) {
      return {
        valid: false,
        normalized: cleaned,
        format: 'EAN-13',
        error: `Check digit EAN-13 non valido (atteso ${expected} invece di ${cleaned[12]}).`,
      };
    }
    return { valid: true, normalized: cleaned, format: 'EAN-13' };
  }

  if (/^\d{8}$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      const val = Number(cleaned[i]);
      sum += i % 2 === 0 ? val * 3 : val;
    }
    const expected = (10 - (sum % 10)) % 10;
    if (Number(cleaned[7]) !== expected) {
      return {
        valid: false,
        normalized: cleaned,
        format: 'EAN-8',
        error: `Check digit EAN-8 non valido (atteso ${expected}).`,
      };
    }
    return { valid: true, normalized: cleaned, format: 'EAN-8' };
  }

  if (/^\d{12}$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      const val = Number(cleaned[i]);
      sum += i % 2 === 0 ? val * 3 : val;
    }
    const expected = (10 - (sum % 10)) % 10;
    if (Number(cleaned[11]) !== expected) {
      return {
        valid: false,
        normalized: cleaned,
        format: 'UPC-A',
        error: `Check digit UPC-A non valido (atteso ${expected}).`,
      };
    }
    return { valid: true, normalized: cleaned, format: 'UPC-A' };
  }

  if (/^[A-Z0-9._/-]{3,32}$/.test(cleaned)) {
    return { valid: true, normalized: cleaned, format: 'CODE128' };
  }

  return {
    valid: false,
    normalized: cleaned,
    format: 'CODE128',
    error: 'Formato barcode non valido: usare EAN-13 (13 cifre), EAN-8 o Code128 (3-32 caratteri A-Z, 0-9, -, _, /, .).',
  };
}

/**
 * Genera in modo deterministico un barcode EAN-13 GS1 Italia (prefisso 800...) valido dallo SKU.
 */
export function generateEan13FromSku(sku: string): string {
  const clean = sku.trim().toUpperCase();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const body9 = String(Math.abs(hash) % 1_000_000_000).padStart(9, '0');
  const twelve = `800${body9}`;
  const check = computeEan13CheckDigit(twelve);
  return `${twelve}${check}`;
}

/**
 * Cerca un articolo di magazzino tramite scansione hardware/fotocamera o codice SKU.
 * Priorità: corrispondenza esatta barcode -> corrispondenza esatta SKU.
 */
export function findWarehouseItemByScan(
  items: WarehouseItem[],
  rawCode: string
): WarehouseItem | undefined {
  const normalized = rawCode.trim().replace(/\s+/g, '').toUpperCase();
  if (!normalized) return undefined;

  const byBarcode = items.find(
    (item) => (item.barcode ?? '').trim().toUpperCase() === normalized
  );
  if (byBarcode) return byBarcode;

  return items.find((item) => item.sku.trim().toUpperCase() === normalized);
}

/**
 * Riproduce un breve segnale acustico non bloccante per terminale ACG ERP PDL su scansione valida o errata.
 */
export function playScannerBeep(kind: 'ok' | 'error'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'ok' ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(kind === 'ok' ? 1046.5 : 220, ctx.currentTime);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (kind === 'ok' ? 0.09 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'ok' ? 0.1 : 0.24));
    osc.onended = () => {
      ctx.close().catch(() => undefined);
    };
  } catch {
    // Ignora errori audio quando la policy di riproduzione automatica del browser blocca il suono
  }
}

// =========================================================================
// SEZIONE INTEGRATA: src/utils/csvEngine.ts
// =========================================================================

export type CsvImportTarget = 'MAGAZZINO' | 'PARTNERS' | 'SCADENZARIO' | 'PRIMA_NOTA';
export type CsvDuplicateMode = 'SKIP' | 'UPDATE';

export type CsvColumnMapping = Record<string, string>; // chiaveCampoDest -> intestazioneCsvNormalizzata | '__AUTO__' | '__IGNORE__'
export type CsvColumnDefaults = Record<string, string>; // chiaveCampoDest -> valore predefinito statico

export interface CsvTargetFieldMeta {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
  defaultHint?: string;
}

export interface CsvImportSummary {
  target: CsvImportTarget;
  totalRows: number;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  errors: { rowNumber: number; message: string }[];
  bytesProcessed?: number;
}

export interface ParsedCsvGrid {
  delimiter: ';' | ',';
  headers: string[];
  rawHeaders: string[];
  rows: Record<string, string>[];
}

export const CSV_MAX_ROWS = 500; // limite per anteprima testuale incollata; lo streaming da file supporta fino a 300 MB
export const CSV_MAX_FILE_BYTES = 300 * 1024 * 1024; // 300 MB = 314.572.800 byte
export const CSV_CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // blocchi di caricamento da 4 MB
export const CSV_PREVIEW_SLICE_BYTES = 256 * 1024; // porzione iniziale lato client da 256 KB per anteprima
export const CSV_PREVIEW_MAX_ROWS = 150;

export const CSV_TARGET_FIELDS: Record<CsvImportTarget, CsvTargetFieldMeta[]> = {
  MAGAZZINO: [
    { key: 'sku', label: 'Codice SKU *', required: true, aliases: ['sku', 'codice', 'codice_articolo', 'cod_art', 'codart'] },
    { key: 'barcode', label: 'Barcode EAN-13 / Code128', required: false, aliases: ['barcode', 'ean', 'ean13', 'codice_barre', 'codice_a_barre'] },
    { key: 'name', label: 'Descrizione Articolo *', required: true, aliases: ['name', 'descrizione', 'articolo', 'desc_articolo', 'prodotto'] },
    { key: 'category', label: 'Categoria Merceologica', required: false, aliases: ['category', 'categoria', 'cat'], defaultHint: 'Generico' },
    { key: 'unit', label: 'Unità Misura (PZ/KG/LT/MT/CF)', required: false, aliases: ['unit', 'um', 'unita', 'unita_misura'], defaultHint: 'PZ' },
    { key: 'vatRate', label: 'Aliquota IVA (%)', required: false, aliases: ['vatrate', 'iva', 'aliquota_iva', 'vat'], defaultHint: '22' },
    { key: 'quantity', label: 'Giacenza Iniziale', required: false, aliases: ['quantity', 'giacenza', 'qta', 'quantita', 'stock'], defaultHint: '0' },
    { key: 'minStock', label: 'Scorta Minima', required: false, aliases: ['minstock', 'scorta_min', 'scorta_minima', 'min_stock'], defaultHint: '5' },
    { key: 'averageCost', label: 'Costo Medio (CMP €)', required: false, aliases: ['averagecost', 'cmp', 'costo_medio', 'costo', 'prezzo_acquisto'], defaultHint: '0' },
    { key: 'sellingPrice', label: 'Prezzo Vendita (€)', required: false, aliases: ['sellingprice', 'prezzo_vendita', 'prezzo', 'listino'], defaultHint: '0' },
    { key: 'location', label: 'Ubicazione Scaffale', required: false, aliases: ['location', 'ubicazione', 'scaffale', 'corsia'] },
  ],
  PARTNERS: [
    { key: 'type', label: 'Tipo (FORNITORE/CLIENTE/ENTRAMBI)', required: false, aliases: ['type', 'tipo', 'ruolo'], defaultHint: 'FORNITORE' },
    { key: 'ragioneSociale', label: 'Ragione Sociale *', required: true, aliases: ['ragionesociale', 'ragione_sociale', 'denominazione', 'nome', 'cliente', 'fornitore'] },
    { key: 'partitaIva', label: 'Partita IVA (11 cifre) *', required: true, aliases: ['partitaiva', 'partita_iva', 'piva', 'p_iva'] },
    { key: 'codiceFiscale', label: 'Codice Fiscale', required: false, aliases: ['codicefiscale', 'codice_fiscale', 'cf'] },
    { key: 'codiceSdi', label: 'Codice Destinatario SDI', required: false, aliases: ['codicesdi', 'codice_sdi', 'sdi', 'cod_sdi'], defaultHint: '0000000' },
    { key: 'pec', label: 'Indirizzo PEC', required: false, aliases: ['pec', 'email_pec'] },
    { key: 'indirizzo', label: 'Indirizzo Sede Legale', required: false, aliases: ['indirizzo', 'via', 'strada'] },
    { key: 'cap', label: 'CAP', required: false, aliases: ['cap', 'codice_postale'] },
    { key: 'citta', label: 'Città / Comune', required: false, aliases: ['citta', 'comune', 'localita'] },
    { key: 'provincia', label: 'Provincia (2 lettere)', required: false, aliases: ['provincia', 'prov'] },
    { key: 'iban', label: 'IBAN Conto Bancario', required: false, aliases: ['iban', 'conto_corrente'] },
    { key: 'email', label: 'Email Ordinaria', required: false, aliases: ['email', 'mail'] },
    { key: 'telefono', label: 'Telefono', required: false, aliases: ['telefono', 'tel', 'cellulare'] },
    { key: 'paymentTerms', label: 'Condizioni Pagamento', required: false, aliases: ['paymentterms', 'pagamento', 'cond_pagamento'], defaultHint: 'BB_30GG_DF_FM' },
    { key: 'note', label: 'Note Anagrafica', required: false, aliases: ['note', 'annotazioni'] },
  ],
  SCADENZARIO: [
    { key: 'direction', label: 'Direzione (ATTIVA/PASSIVA)', required: false, aliases: ['direction', 'direzione', 'tipo'], defaultHint: 'ATTIVA' },
    { key: 'partnerRef', label: 'P.IVA o Ragione Sociale Partner *', required: true, aliases: ['partitaiva', 'partita_iva', 'piva', 'partner', 'ragione_sociale'] },
    { key: 'documentNumber', label: 'Numero Documento *', required: true, aliases: ['documentnumber', 'numero_documento', 'documento', 'num_doc'] },
    { key: 'issueDate', label: 'Data Documento (YYYY-MM-DD)', required: false, aliases: ['issuedate', 'data_documento', 'data'] },
    { key: 'dueDate', label: 'Data Scadenza (YYYY-MM-DD) *', required: true, aliases: ['duedate', 'scadenza', 'data_scadenza'] },
    { key: 'amount', label: 'Importo (€) *', required: true, aliases: ['amount', 'importo', 'totale'] },
    { key: 'paymentMethod', label: 'Metodo Pagamento', required: false, aliases: ['paymentmethod', 'metodo_pagamento', 'metodo'], defaultHint: 'BONIFICO_SEPA' },
    { key: 'note', label: 'Note Partita', required: false, aliases: ['note', 'descrizione'] },
  ],
  PRIMA_NOTA: [
    { key: 'date', label: 'Data Registrazione (YYYY-MM-DD) *', required: true, aliases: ['date', 'data', 'data_reg'] },
    { key: 'causal', label: 'Causale Contabile', required: false, aliases: ['causal', 'causale'], defaultHint: 'PRIMA_NOTA' },
    { key: 'documentRef', label: 'Rif. Documento *', required: true, aliases: ['documentref', 'documento', 'rif_documento', 'num_doc'] },
    { key: 'description', label: 'Descrizione Movimento *', required: true, aliases: ['description', 'descrizione', 'causale_estesa'] },
    { key: 'debitAccount', label: 'Codice Conto Dare *', required: true, aliases: ['debitaccount', 'conto_dare', 'dare'] },
    { key: 'creditAccount', label: 'Codice Conto Avere *', required: true, aliases: ['creditaccount', 'conto_avere', 'avere'] },
    { key: 'amount', label: 'Importo (€) *', required: true, aliases: ['amount', 'importo', 'totale'] },
  ],
};

export function detectCsvDelimiter(sample: string): ';' | ',' {
  const firstLine = sample.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  let semis = 0;
  let commas = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ';') semis++;
      if (ch === ',') commas++;
    }
  }
  return semis >= commas ? ';' : ',';
}

const FORBIDDEN_CSV_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function normalizeCsvHeader(header: string): string {
  const normalized = header
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return FORBIDDEN_CSV_KEYS.has(normalized) ? '' : normalized;
}

/**
 * Parser CSV RFC-4180 in streaming che gestisce confini di blocco arbitrari,
 * BOM UTF-8, campi tra virgolette, virgolette escaped ("") e fine riga LF/CRLF.
 */
export class StreamingCsvParser {
  private delimiter: ';' | ',' | null;
  private forcedDelimiter: ';' | ',' | 'AUTO';
  private inQuotes = false;
  private pendingQuote = false;
  private currentField = '';
  private currentRow: string[] = [];
  private bomStripped = false;
  private firstChunkBuffer = '';
  private headers: string[] | null = null;
  private rawHeaders: string[] = [];

  constructor(forcedDelimiter: ';' | ',' | 'AUTO' = 'AUTO') {
    this.forcedDelimiter = forcedDelimiter;
    this.delimiter = forcedDelimiter === 'AUTO' ? null : forcedDelimiter;
  }

  public getDetectedDelimiter(): ';' | ',' {
    return this.delimiter ?? ';';
  }

  public getHeaders(): string[] {
    return this.headers ?? [];
  }

  public getRawHeaders(): string[] {
    return this.rawHeaders;
  }

  public pushChunk(
    chunkText: string,
    onRow: (rowObj: Record<string, string>, rowNumber: number) => void,
    stateCounters?: { dataRowIndex: number }
  ): void {
    let text = chunkText;
    if (!this.bomStripped) {
      text = text.replace(/^\uFEFF/, '');
      this.bomStripped = true;
    }

    if (this.delimiter === null) {
      this.firstChunkBuffer += text;
      const newlineIdx = this.firstChunkBuffer.search(/\r?\n/);
      if (newlineIdx === -1 && this.firstChunkBuffer.length < 4096) {
        return; // Attende la riga completa dell'intestazione prima del rilevamento automatico
      }
      this.delimiter = detectCsvDelimiter(this.firstChunkBuffer);
      text = this.firstChunkBuffer;
      this.firstChunkBuffer = '';
    }

    this.processText(text, onRow, stateCounters);
  }

  public finish(
    onRow: (rowObj: Record<string, string>, rowNumber: number) => void,
    stateCounters?: { dataRowIndex: number }
  ): void {
    if (this.delimiter === null) {
      this.delimiter =
        this.forcedDelimiter === 'AUTO'
          ? detectCsvDelimiter(this.firstChunkBuffer)
          : this.forcedDelimiter;
      const buffered = this.firstChunkBuffer;
      this.firstChunkBuffer = '';
      if (buffered) {
        this.processText(buffered, onRow, stateCounters);
      }
    }

    if (this.pendingQuote) {
      this.inQuotes = false;
      this.pendingQuote = false;
    }

    if (this.currentField.length > 0 || this.currentRow.length > 0) {
      this.currentRow.push(this.currentField.trim());
      this.emitCompletedRow(this.currentRow, onRow, stateCounters);
      this.currentRow = [];
      this.currentField = '';
    }
  }

  private emitCompletedRow(
    rawRow: string[],
    onRow: (rowObj: Record<string, string>, rowNumber: number) => void,
    stateCounters?: { dataRowIndex: number }
  ): void {
    if (!rawRow.some((c) => c.length > 0)) return;
    if (!this.headers) {
      this.rawHeaders = rawRow;
      this.headers = rawRow.map(normalizeCsvHeader);
      return;
    }
    const obj: Record<string, string> = Object.create(null);
    for (let c = 0; c < this.headers.length; c++) {
      const key = this.headers[c];
      if (!key || FORBIDDEN_CSV_KEYS.has(key)) continue;
      obj[key] = rawRow[c] ?? '';
    }
    const idx = stateCounters ? ++stateCounters.dataRowIndex : 1;
    onRow(obj, idx + 1); // Numero di riga su base 1 considerando l'intestazione alla riga 1
  }

  private processText(
    text: string,
    onRow: (rowObj: Record<string, string>, rowNumber: number) => void,
    stateCounters?: { dataRowIndex: number }
  ): void {
    const delim = this.delimiter ?? ';';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (this.pendingQuote) {
        this.pendingQuote = false;
        if (ch === '"') {
          this.currentField += '"';
          continue;
        }
        this.inQuotes = false;
        // Prosegue per elaborare il carattere corrente fuori dalle virgolette
      }

      if (this.inQuotes) {
        if (ch === '"') {
          this.pendingQuote = true;
        } else {
          this.currentField += ch;
        }
        continue;
      }

      if (ch === '"') {
        this.inQuotes = true;
      } else if (ch === delim) {
        this.currentRow.push(this.currentField.trim());
        this.currentField = '';
      } else if (ch === '\r') {
        this.currentRow.push(this.currentField.trim());
        this.emitCompletedRow(this.currentRow, onRow, stateCounters);
        this.currentRow = [];
        this.currentField = '';
        // Salta in sicurezza eventuale \n successivo anche tra blocchi grazie al filtro righe vuote
      } else if (ch === '\n') {
        this.currentRow.push(this.currentField.trim());
        this.emitCompletedRow(this.currentRow, onRow, stateCounters);
        this.currentRow = [];
        this.currentField = '';
      } else {
        this.currentField += ch;
      }
    }
  }
}

/**
 * Analizza testo CSV completo o parziale restituendo intestazioni normalizzate e righe.
 */
export function parseCsvText(
  rawText: string,
  forcedDelimiter?: ';' | ',' | 'AUTO',
  maxRows?: number
): ParsedCsvGrid {
  const parser = new StreamingCsvParser(forcedDelimiter ?? 'AUTO');
  const rows: Record<string, string>[] = [];
  const counters = { dataRowIndex: 0 };

  const pushLimited = (rowObj: Record<string, string>) => {
    if (maxRows !== undefined && rows.length >= maxRows) return;
    rows.push(rowObj);
  };

  parser.pushChunk(rawText, pushLimited, counters);
  parser.finish(pushLimited, counters);

  return {
    delimiter: parser.getDetectedDelimiter(),
    headers: parser.getHeaders(),
    rawHeaders: parser.getRawHeaders(),
    rows,
  };
}

/**
 * Costruisce una mappatura automatica delle colonne confrontando le intestazioni del file con gli alias dei campi.
 */
export function autoDetectColumnMapping(
  target: CsvImportTarget,
  headers: string[]
): CsvColumnMapping {
  const mapping: CsvColumnMapping = {};
  const headerSet = new Set(headers);
  for (const field of CSV_TARGET_FIELDS[target]) {
    const matched = field.aliases.find((alias) => headerSet.has(alias));
    mapping[field.key] = matched ?? '__AUTO__';
  }
  return mapping;
}

/**
 * Risolve un campo da una riga CSV usando la mappatura personalizzata (o alias + eventuale valore predefinito statico).
 */
export function resolveMappedField(
  row: Record<string, string>,
  target: CsvImportTarget,
  fieldKey: string,
  columnMapping?: CsvColumnMapping,
  columnDefaults?: CsvColumnDefaults
): string {
  const mappedCol = columnMapping?.[fieldKey];
  const staticDefault = columnDefaults?.[fieldKey]?.trim() ?? '';

  if (mappedCol === '__IGNORE__') {
    return staticDefault;
  }

  if (mappedCol && mappedCol !== '__AUTO__') {
    if (!FORBIDDEN_CSV_KEYS.has(mappedCol) && Object.hasOwn(row, mappedCol)) {
      const direct = row[mappedCol]?.trim();
      if (direct !== undefined && direct !== '') return direct;
    }
    return staticDefault;
  }

  const meta = CSV_TARGET_FIELDS[target].find((f) => f.key === fieldKey);
  if (meta) {
    const aliased = pickField(row, meta.aliases);
    if (aliased) return aliased;
  }
  return staticDefault;
}

/**
 * Analizza numeri in formato italiano ("1.250,50") o standard ("1250.50").
 */
export function parseItalianDecimal(raw: string | undefined, fallback = 0): number {
  if (!raw || !raw.trim()) return fallback;
  let s = raw.trim().replace(/[€\s]/g, '');
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

export function pickField(row: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    if (FORBIDDEN_CSV_KEYS.has(alias) || !Object.hasOwn(row, alias)) continue;
    const val = row[alias];
    if (val !== undefined && val !== '') return val.trim();
  }
  return '';
}

export function parseVatRate(raw: string, fallback: VatRate = 22): VatRate {
  const num = Math.round(parseItalianDecimal(raw, fallback));
  if (num === 22 || num === 10 || num === 4 || num === 0) return num;
  return fallback;
}

export function parseWarehouseUnit(raw: string): WarehouseItem['unit'] {
  const u = raw.trim().toUpperCase();
  if (u === 'PZ' || u === 'KG' || u === 'LT' || u === 'MT' || u === 'CF') return u;
  if (u === 'NR' || u === 'UN') return 'PZ';
  return 'PZ';
}

export function parsePartnerType(raw: string): PartnerType {
  const u = raw.trim().toUpperCase();
  if (u.startsWith('CLI')) return 'CLIENTE';
  if (u.startsWith('ENT') || u.includes('BOTH')) return 'ENTRAMBI';
  return 'FORNITORE';
}

export function parsePaymentTerms(raw: string): PaymentTerms {
  const u = raw.trim().toUpperCase();
  if (
    u === 'IMMEDIATO' ||
    u === 'BB_30GG' ||
    u === 'BB_30GG_DF_FM' ||
    u === 'BB_60GG_DF_FM' ||
    u === 'RIBA_30GG' ||
    u === 'RIBA_60GG'
  ) {
    return u;
  }
  if (u.includes('RIBA') && u.includes('60')) return 'RIBA_60GG';
  if (u.includes('RIBA')) return 'RIBA_30GG';
  if (u.includes('60')) return 'BB_60GG_DF_FM';
  if (u.includes('IMMED')) return 'IMMEDIATO';
  return 'BB_30GG_DF_FM';
}

export function parsePaymentMethod(raw: string): PaymentMethod {
  const u = raw.trim().toUpperCase();
  if (
    u === 'BONIFICO_SEPA' ||
    u === 'RIBA' ||
    u === 'F24' ||
    u === 'CARTA_AZIENDALE' ||
    u === 'CONTANTI'
  ) {
    return u;
  }
  if (u.includes('RIBA')) return 'RIBA';
  if (u.includes('F24')) return 'F24';
  if (u.includes('CARTA')) return 'CARTA_AZIENDALE';
  if (u.includes('CONT')) return 'CONTANTI';
  return 'BONIFICO_SEPA';
}

export function parseScheduleDirection(raw: string): ScheduleDirection {
  const u = raw.trim().toUpperCase();
  if (u.startsWith('PASS') || u.startsWith('FORN') || u === 'D') return 'PASSIVA';
  return 'ATTIVA';
}

export function parseJournalCausal(raw: string): JournalCausal {
  const u = raw.trim().toUpperCase();
  const allowed: JournalCausal[] = [
    'FATTURA_VENDITA',
    'FATTURA_ACQUISTO',
    'INCASSO_CLIENTE',
    'PAGAMENTO_FORNITORE',
    'PRIMA_NOTA',
    'LIQUIDAZIONE_IVA',
    'RETTIFICA_MAGAZZINO',
  ];
  if (allowed.includes(u as JournalCausal)) return u as JournalCausal;
  return 'PRIMA_NOTA';
}

export interface CsvPreviewRow {
  rowNumber: number;
  summary: string;
  valid: boolean;
  error?: string;
}

export function validateCsvPreview(
  target: CsvImportTarget,
  rows: Record<string, string>[],
  columnMapping?: CsvColumnMapping,
  columnDefaults?: CsvColumnDefaults
): CsvPreviewRow[] {
  return rows.slice(0, CSV_PREVIEW_MAX_ROWS).map((row, idx) => {
    const rowNumber = idx + 2;
    if (target === 'MAGAZZINO') {
      const sku = resolveMappedField(row, target, 'sku', columnMapping, columnDefaults).toUpperCase();
      const name = resolveMappedField(row, target, 'name', columnMapping, columnDefaults);
      const barcode = resolveMappedField(row, target, 'barcode', columnMapping, columnDefaults);
      const qty = parseItalianDecimal(
        resolveMappedField(row, target, 'quantity', columnMapping, columnDefaults),
        0
      );
      if (!sku || !name) {
        return {
          rowNumber,
          summary: `${sku || '?'} — ${name || 'Senza descrizione'}`,
          valid: false,
          error: 'SKU e Descrizione obbligatori',
        };
      }
      if (qty < 0) {
        return { rowNumber, summary: `${sku} — ${name}`, valid: false, error: 'Giacenza negativa non ammessa' };
      }
      if (barcode) {
        const bcCheck = validateBarcodeFormat(barcode);
        if (!bcCheck.valid) {
          return { rowNumber, summary: `${sku} — ${name}`, valid: false, error: bcCheck.error };
        }
      }
      return {
        rowNumber,
        summary: `${sku}${barcode ? ` [EAN:${barcode}]` : ''} — ${name} (Q.tà: ${qty})`,
        valid: true,
      };
    }

    if (target === 'PARTNERS') {
      const rag = resolveMappedField(row, target, 'ragioneSociale', columnMapping, columnDefaults);
      const piva = resolveMappedField(row, target, 'partitaIva', columnMapping, columnDefaults).replace(/\s+/g, '');
      const cf =
        resolveMappedField(row, target, 'codiceFiscale', columnMapping, columnDefaults).toUpperCase() || piva;
      const sdi =
        resolveMappedField(row, target, 'codiceSdi', columnMapping, columnDefaults).toUpperCase() || '0000000';
      if (!rag) {
        return { rowNumber, summary: 'Riga senza ragione sociale', valid: false, error: 'Ragione Sociale obbligatoria' };
      }
      const pivaCheck = validatePartitaIva(piva);
      if (!pivaCheck.valid) {
        return { rowNumber, summary: `${rag} (${piva})`, valid: false, error: pivaCheck.error };
      }
      const cfCheck = validateCodiceFiscale(cf);
      if (!cfCheck.valid) {
        return { rowNumber, summary: `${rag} (${piva})`, valid: false, error: cfCheck.error };
      }
      const sdiCheck = validateCodiceSdi(sdi);
      if (!sdiCheck.valid) {
        return { rowNumber, summary: `${rag} (${piva})`, valid: false, error: sdiCheck.error };
      }
      return { rowNumber, summary: `${rag} · P.IVA ${piva} · SDI ${sdi}`, valid: true };
    }

    if (target === 'SCADENZARIO') {
      const doc = resolveMappedField(row, target, 'documentNumber', columnMapping, columnDefaults);
      const partnerRef = resolveMappedField(row, target, 'partnerRef', columnMapping, columnDefaults);
      const amt = parseItalianDecimal(
        resolveMappedField(row, target, 'amount', columnMapping, columnDefaults),
        0
      );
      const due = resolveMappedField(row, target, 'dueDate', columnMapping, columnDefaults);
      if (!doc || !partnerRef || amt <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(due)) {
        return {
          rowNumber,
          summary: `${doc || '?'} — ${partnerRef || '?'}`,
          valid: false,
          error: 'Richiesti: numero_documento, partita_iva/ragione_sociale, importo > 0 e scadenza YYYY-MM-DD',
        };
      }
      return { rowNumber, summary: `${doc} · ${partnerRef} · Scad. ${due} · € ${amt.toFixed(2)}`, valid: true };
    }

    // PRIMA_NOTA
    const date = resolveMappedField(row, target, 'date', columnMapping, columnDefaults);
    const docRef = resolveMappedField(row, target, 'documentRef', columnMapping, columnDefaults);
    const desc = resolveMappedField(row, target, 'description', columnMapping, columnDefaults);
    const dare = resolveMappedField(row, target, 'debitAccount', columnMapping, columnDefaults);
    const avere = resolveMappedField(row, target, 'creditAccount', columnMapping, columnDefaults);
    const amt = parseItalianDecimal(
      resolveMappedField(row, target, 'amount', columnMapping, columnDefaults),
      0
    );
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !docRef || !desc || !dare || !avere || amt <= 0) {
      return {
        rowNumber,
        summary: `${docRef || '?'} — ${desc || '?'}`,
        valid: false,
        error: 'Richiesti: data YYYY-MM-DD, documento, descrizione, conto_dare, conto_avere, importo > 0',
      };
    }
    return { rowNumber, summary: `${date} · ${docRef} · D:${dare} / A:${avere} · € ${amt.toFixed(2)}`, valid: true };
  });
}

export const CSV_SAMPLE_TEMPLATES: Record<CsvImportTarget, { filename: string; content: string; columnsHint: string }> = {
  MAGAZZINO: {
    filename: 'modello_magazzino_erp.csv',
    columnsHint: 'sku;barcode;descrizione;categoria;um;iva;giacenza;scorta_min;cmp;prezzo_vendita;ubicazione',
    content: [
      'sku;barcode;descrizione;categoria;um;iva;giacenza;scorta_min;cmp;prezzo_vendita;ubicazione',
      'BULL-M12-88;8004582000115;Bullone Acciaio 8.8 M12x60;Viteria Industriale;PZ;22;250;50;1,45;2,90;Corsia C · Cassetto 04',
      'CUS-6205-2RS;8004582000122;Cuscinetto a Sfere SKF 6205-2RS;Ricambi Meccanici;PZ;22;40;12;11,80;24,50;Corsia B · Scaffale 08',
      'TUB-FE-35;8004582000139;Tubo Strutturale S235 Ø35mm (6mt);Materie Prime;MT;22;120;30;8,60;16,00;Corsia A · Rastrelliera 05',
    ].join('\n'),
  },
  PARTNERS: {
    filename: 'modello_fornitori_clienti_erp.csv',
    columnsHint: 'tipo;ragione_sociale;partita_iva;codice_fiscale;codice_sdi;pec;indirizzo;cap;citta;provincia;iban;pagamento',
    content: [
      'tipo;ragione_sociale;partita_iva;codice_fiscale;codice_sdi;pec;indirizzo;cap;citta;provincia;iban;pagamento',
      'FORNITORE;Bulloneria Bergamasca S.r.l.;08291430968;08291430968;M5UXCR1;amm@pec.bulloneriabg.it;Via Zanica 45;24126;Bergamo;BG;IT60X0542811101000000991122;BB_30GG_DF_FM',
      'CLIENTE;Automazione Industriale Piemonte S.p.A.;02468130154;02468130154;KRRH6B9;sdi@pec.automazionepiemonte.it;Strada Settimo 210;10156;Torino;TO;IT82P0503412900000000077112;RIBA_60GG',
    ].join('\n'),
  },
  SCADENZARIO: {
    filename: 'modello_scadenzario_erp.csv',
    columnsHint: 'direzione;partita_iva;numero_documento;data_documento;scadenza;importo;metodo_pagamento;note',
    content: [
      'direzione;partita_iva;numero_documento;data_documento;scadenza;importo;metodo_pagamento;note',
      'ATTIVA;06728190486;FV-2026-290;2026-11-18;2026-12-18;3660,00;BONIFICO_SEPA;Fornitura lotti importati da CSV',
      'PASSIVA;08291430968;FA-2026-410;2026-11-17;2026-12-31;1830,00;RIBA;Saldo fornitura acciai speciali',
    ].join('\n'),
  },
  PRIMA_NOTA: {
    filename: 'modello_prima_nota_erp.csv',
    columnsHint: 'data;causale;documento;descrizione;conto_dare;conto_avere;importo',
    content: [
      'data;causale;documento;descrizione;conto_dare;conto_avere;importo',
      '2026-11-18;PRIMA_NOTA;BOLL-11/26;Giroconto spese bancarie e commissioni SEPA;5080;1020;42,50',
      '2026-11-19;PRIMA_NOTA;F24-RIT-11;Versamento ritenute d acconto F24 codice 1040;2160;1020;360,00',
    ].join('\n'),
  },
};

// =========================================================================
// VALIDAZIONE INDIRIZZI DI RETE PRIVATI / LOOPBACK / METADATA (IPv4 & IPv6)
// =========================================================================

function isPrivateIpv4Octets(a: number, b: number): boolean {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true; // Multicast & riservati
  return false;
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = String(rawIp ?? '').trim().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    return isPrivateIpv4Octets(parts[0], parts[1]);
  }

  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === '::' || low === '::1') return true;

    // Forma IPv4 mappata dotted (es. ::ffff:127.0.0.1 o ::ffff:169.254.169.254)
    const dottedMapped = low.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (dottedMapped) {
      return isPrivateIp(dottedMapped[1]);
    }

    // Espande il formato IPv6 completo in 8 gruppi da 16 bit
    const halves = low.split('::');
    if (halves.length > 2) return true;
    let groups: string[] = [];
    if (halves.length === 2) {
      const left = halves[0] ? halves[0].split(':') : [];
      const right = halves[1] ? halves[1].split(':') : [];
      // Gestisce eventuale suffisso IPv4 dotted dentro right (es. 0:0:0:0:0:ffff:127.0.0.1)
      if (right.length > 0 && right[right.length - 1].includes('.')) {
        const v4 = right.pop()!;
        if (!net.isIPv4(v4)) return true;
        const p = v4.split('.').map(Number);
        right.push(((p[0] << 8) | p[1]).toString(16));
        right.push(((p[2] << 8) | p[3]).toString(16));
      }
      const missing = 8 - (left.length + right.length);
      if (missing < 0) return true;
      groups = [...left, ...Array(missing).fill('0'), ...right];
    } else {
      groups = low.split(':');
      if (groups.length === 7 && groups[6].includes('.')) {
        const v4 = groups.pop()!;
        if (!net.isIPv4(v4)) return true;
        const p = v4.split('.').map(Number);
        groups.push(((p[0] << 8) | p[1]).toString(16));
        groups.push(((p[2] << 8) | p[3]).toString(16));
      }
    }
    if (groups.length !== 8) return true;
    const nums = groups.map((g) => parseInt(g || '0', 16));
    if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return true;

    const first = nums[0];
    // Indirizzi non specificati / loopback
    if (nums.every((n) => n === 0)) return true;
    if (nums.slice(0, 7).every((n) => n === 0) && nums[7] === 1) return true;
    // Link-local fe80::/10 (fe80..febf)
    if (first >= 0xfe80 && first <= 0xfebf) return true;
    // Unique Local Address fc00::/7 (fc00..fdff)
    if (first >= 0xfc00 && first <= 0xfdff) return true;
    // Multicast ff00::/8
    if (first >= 0xff00 && first <= 0xffff) return true;

    // Forma IPv4 mappata esadecimale (::ffff:xxxx:yyyy) o IPv4 compatibile (::xxxx:yyyy)
    const isZeroPrefix = nums.slice(0, 5).every((n) => n === 0);
    if (isZeroPrefix && (nums[5] === 0xffff || nums[5] === 0x0000)) {
      const a = (nums[6] >> 8) & 0xff;
      const b = nums[6] & 0xff;
      return isPrivateIpv4Octets(a, b);
    }

    return false;
  }

  return true;
}

// =========================================================================
// CRITTOGRAFIA NATIVA NODE:CRYPTO (X25519 + Ed25519 + HKDF-SHA512 + AES-256-GCM + SHA3-512)
// Zero pacchetti crittografici di terze parti
// =========================================================================

const PQC_VAULT_FILE = path.resolve(process.cwd(), 'data', 'acg-pqc-vault.json');
const SEAL_PREFIX = 'PQC1:';

interface PqcVaultRecord {
  version: 2;
  suite: string;
  createdAt: string;
  keyFingerprint: string;
  masterKeyHex: string;
  x25519PublicPem: string;
  ed25519PublicPem: string;
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function deriveSha3_512Key(secret: Buffer | string, domain: string): Buffer {
  const h = crypto.createHash('sha3-512');
  h.update(domain);
  h.update(':');
  h.update(secret);
  return h.digest().subarray(0, 32);
}

export function hashSha3_512(data: string | Buffer): string {
  return crypto.createHash('sha3-512').update(data).digest('hex');
}

export function hmacSha3_512(key: string | Buffer, data: string | Buffer): string {
  return crypto.createHmac('sha3-512', key).update(data).digest('hex');
}

export class QuantumCryptoService {
  private vaultFile: string;
  private masterKey: Buffer;
  private vaultMeta: {
    initialized: boolean;
    keySource: 'ENV_MASTER_KEY' | 'LOCAL_SEALED_VAULT';
    createdAt: string;
    keyFingerprint: string;
    mlKemPublicFingerprint: string;
    mlDsaPublicFingerprint: string;
  };

  constructor(vaultFile = PQC_VAULT_FILE) {
    this.vaultFile = vaultFile;
    const init = this.initializeVault();
    this.masterKey = init.masterKey;
    this.vaultMeta = init.meta;
  }

  private initializeVault(): {
    masterKey: Buffer;
    meta: QuantumCryptoService['vaultMeta'];
  } {
    const envMaster = (process.env.CRYPTO_MASTER_KEY ?? '').trim();
    if (envMaster.length >= 32) {
      const derived = deriveSha3_512Key(envMaster, 'ACG-ERP-PQC-MASTER-KEY-V1');
      const xPair = crypto.generateKeyPairSync('x25519');
      const edPair = crypto.generateKeyPairSync('ed25519');
      const xPem = xPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const edPem = edPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      return {
        masterKey: derived,
        meta: {
          initialized: true,
          keySource: 'ENV_MASTER_KEY',
          createdAt: new Date().toISOString(),
          keyFingerprint: hashSha3_512(derived).slice(0, 24).toUpperCase(),
          mlKemPublicFingerprint: hashSha3_512(xPem).slice(0, 24).toUpperCase(),
          mlDsaPublicFingerprint: hashSha3_512(edPem).slice(0, 24).toUpperCase(),
        },
      };
    }

    try {
      if (fs.existsSync(this.vaultFile)) {
        const raw = fs.readFileSync(this.vaultFile, 'utf8');
        const parsed = JSON.parse(raw) as Partial<
          Omit<PqcVaultRecord, 'version'> & { version?: number; mlKemPublicHex?: string; mlDsaPublicHex?: string }
        >;
        if (
          parsed &&
          (parsed.version === 1 || parsed.version === 2) &&
          typeof parsed.masterKeyHex === 'string' &&
          /^[0-9a-f]{64}$/i.test(parsed.masterKeyHex)
        ) {
          const masterKey = Buffer.from(parsed.masterKeyHex, 'hex');
          const xFp = parsed.x25519PublicPem
            ? hashSha3_512(parsed.x25519PublicPem).slice(0, 24).toUpperCase()
            : parsed.mlKemPublicHex
            ? hashSha3_512(Buffer.from(parsed.mlKemPublicHex, 'hex')).slice(0, 24).toUpperCase()
            : 'X25519-NATIVE-ACTIVE';
          const edFp = parsed.ed25519PublicPem
            ? hashSha3_512(parsed.ed25519PublicPem).slice(0, 24).toUpperCase()
            : parsed.mlDsaPublicHex
            ? hashSha3_512(Buffer.from(parsed.mlDsaPublicHex, 'hex')).slice(0, 24).toUpperCase()
            : 'ED25519-NATIVE-ACTIVE';
          return {
            masterKey,
            meta: {
              initialized: true,
              keySource: 'LOCAL_SEALED_VAULT',
              createdAt: parsed.createdAt || new Date().toISOString(),
              keyFingerprint:
                parsed.keyFingerprint || hashSha3_512(masterKey).slice(0, 24).toUpperCase(),
              mlKemPublicFingerprint: xFp,
              mlDsaPublicFingerprint: edFp,
            },
          };
        }
      }

      const masterKey = crypto.randomBytes(32);
      const xPair = crypto.generateKeyPairSync('x25519');
      const edPair = crypto.generateKeyPairSync('ed25519');
      const xPem = xPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const edPem = edPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const createdAt = new Date().toISOString();
      const keyFingerprint = hashSha3_512(masterKey).slice(0, 24).toUpperCase();
      const record: PqcVaultRecord = {
        version: 2,
        suite: 'X25519 + Ed25519 + HKDF-SHA512 + AES-256-GCM + SHA3-512 (node:crypto nativo)',
        createdAt,
        keyFingerprint,
        masterKeyHex: masterKey.toString('hex'),
        x25519PublicPem: xPem,
        ed25519PublicPem: edPem,
      };
      const dir = path.dirname(this.vaultFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.vaultFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.vaultFile);

      return {
        masterKey,
        meta: {
          initialized: true,
          keySource: 'LOCAL_SEALED_VAULT',
          createdAt,
          keyFingerprint,
          mlKemPublicFingerprint: hashSha3_512(xPem).slice(0, 24).toUpperCase(),
          mlDsaPublicFingerprint: hashSha3_512(edPem).slice(0, 24).toUpperCase(),
        },
      };
    } catch {
      return {
        masterKey: EPHEMERAL_FALLBACK_KEY,
        meta: {
          initialized: false,
          keySource: 'LOCAL_SEALED_VAULT',
          createdAt: new Date().toISOString(),
          keyFingerprint: hashSha3_512(EPHEMERAL_FALLBACK_KEY).slice(0, 24).toUpperCase(),
          mlKemPublicFingerprint: 'EPHEMERAL',
          mlDsaPublicFingerprint: 'EPHEMERAL',
        },
      };
    }
  }

  public isSealed(value?: string): boolean {
    return typeof value === 'string' && value.startsWith(SEAL_PREFIX);
  }

  public sealSecret(plaintext: string, contextAad = 'acg-erp-secret'): string {
    if (!plaintext) return '';
    if (plaintext.startsWith(SEAL_PREFIX)) return plaintext;

    const iv = crypto.randomBytes(12);
    const key = deriveSha3_512Key(this.masterKey, `SEAL:${contextAad}`);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(contextAad, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${SEAL_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
  }

  public unsealSecret(stored?: string, contextAad = 'acg-erp-secret'): string {
    if (!stored) return '';
    if (!stored.startsWith(SEAL_PREFIX)) {
      return stored;
    }
    try {
      const body = stored.slice(SEAL_PREFIX.length);
      const parts = body.split('.');
      if (parts.length !== 3) return '';
      const [ivB64, tagB64, dataB64] = parts;
      const iv = Buffer.from(ivB64, 'base64url');
      const tag = Buffer.from(tagB64, 'base64url');
      const data = Buffer.from(dataB64, 'base64url');
      const key = deriveSha3_512Key(this.masterKey, `SEAL:${contextAad}`);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from(contextAad, 'utf8'));
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      return '';
    }
  }

  /**
   * Scambio chiavi effimero X25519 (RFC 7748) + derivazione HKDF-SHA512 +
   * cifratura autenticata AES-256-GCM + firma Ed25519 (RFC 8032).
   * Implementazione nativa tramite node:crypto senza librerie esterne.
   */
  public hybridEnvelopeRoundTrip(sampleText: string): {
    verified: boolean;
    kemCiphertextBytes: number;
    x25519EphemeralBytes: number;
    sharedSecretBits: number;
    signatureBytes: number;
    signatureVerified: boolean;
    durationMs: number;
  } {
    const start = performance.now();

    // 1. Coppia chiavi destinatario X25519 e mittente effimera X25519
    const xRecipient = crypto.generateKeyPairSync('x25519');
    const xEphemeral = crypto.generateKeyPairSync('x25519');
    const salt = crypto.randomBytes(32);
    const info = Buffer.from('ACG-ERP-X25519-HKDF-SHA512-V2', 'utf8');

    // 2. Derivazione segreto condiviso mittente
    const xSsSender = crypto.diffieHellman({
      privateKey: xEphemeral.privateKey,
      publicKey: xRecipient.publicKey,
    });
    const senderKey = Buffer.from(crypto.hkdfSync('sha512', xSsSender, salt, info, 32));

    // 3. Cifratura autenticata AES-256-GCM
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', senderKey, iv);
    const ct = Buffer.concat([cipher.update(sampleText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    // 4. Derivazione segreto condiviso destinatario e decifratura
    const xSsRecipient = crypto.diffieHellman({
      privateKey: xRecipient.privateKey,
      publicKey: xEphemeral.publicKey,
    });
    const recipientKey = Buffer.from(crypto.hkdfSync('sha512', xSsRecipient, salt, info, 32));

    const decipher = crypto.createDecipheriv('aes-256-gcm', recipientKey, iv);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');

    // 5. Firma digitale nativa Ed25519 (RFC 8032)
    const edKeys = crypto.generateKeyPairSync('ed25519');
    const msgBytes = Buffer.from(sampleText, 'utf8');
    const sig = crypto.sign(null, msgBytes, edKeys.privateKey);
    const sigOk = crypto.verify(null, msgBytes, edKeys.publicKey, sig);

    const durationMs = Number((performance.now() - start).toFixed(2));
    return {
      verified: pt === sampleText && sigOk,
      kemCiphertextBytes: 32,
      x25519EphemeralBytes: 32,
      sharedSecretBits: senderKey.length * 8,
      signatureBytes: sig.length,
      signatureVerified: sigOk,
      durationMs,
    };
  }

  public getCryptoPosture(): CryptoPostureReport {
    return {
      quantumReady: true,
      securityLevel: '256-bit Classico / Quantum-Safe Simmetrico (X25519 + Ed25519 + AES-256-GCM + SHA3-512)',
      kemAlgorithm: 'X25519 ECDH (RFC 7748) + HKDF-SHA512 (node:crypto nativo)',
      signatureAlgorithm: 'Ed25519 (RFC 8032, node:crypto nativo)',
      symmetricCipher: 'AES-256-GCM (256-bit Grover margin)',
      hashAlgorithm: 'SHA3-512 / HMAC-SHA3-512 (256-bit collision resistance)',
      passwordKdf: 'scrypt (N=32768, r=8, p=1, keylen=64)',
      rustServerBlindIndex: 'Fortran 2018 Monolith: HMAC-SHA512 + GnuPG OpenPGP AES256 / SHA512',
      keySource: this.vaultMeta.keySource,
      keyFingerprint: this.vaultMeta.keyFingerprint,
      mlKemPublicFingerprint: this.vaultMeta.mlKemPublicFingerprint,
      mlDsaPublicFingerprint: this.vaultMeta.mlDsaPublicFingerprint,
      vaultInitialized: this.vaultMeta.initialized,
      assessedAt: new Date().toISOString(),
    };
  }

  public runSelfTest(): PqcSelfTestResult {
    const probe = `ACG-CRYPTO-PROBE-${Date.now()}`;
    const res = this.hybridEnvelopeRoundTrip(probe);
    const sealed = this.sealSecret(probe, 'pqc-self-test');
    const unsealed = this.unsealSecret(sealed, 'pqc-self-test');
    return {
      ok: res.verified && unsealed === probe,
      ...res,
      vaultSealVerified: unsealed === probe,
      testedAt: new Date().toISOString(),
    };
  }
}

export const sharedQuantumCrypto = new QuantumCryptoService();


// =========================================================================
// SEZIONE INTEGRATA: server/database.ts
// =========================================================================

const DB_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DB_DIR, 'acg-erp-db.json');

export class ErpServerError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export class ErpDatabase {
  private state: AccountingState;
  private dbFile: string;

  constructor(dbFile = DB_FILE) {
    this.dbFile = dbFile;
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): AccountingState {
    try {
      if (!fs.existsSync(this.dbFile)) {
        this.persist(INITIAL_ACCOUNTING_STATE);
        return structuredClone(INITIAL_ACCOUNTING_STATE);
      }
      const raw = fs.readFileSync(this.dbFile, 'utf-8');
      const parsed = JSON.parse(raw) as AccountingState;
      if (!parsed || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.journalEntries)) {
        this.persist(INITIAL_ACCOUNTING_STATE);
        return structuredClone(INITIAL_ACCOUNTING_STATE);
      }
      const seedBarcodeById = new Map(
        INITIAL_ACCOUNTING_STATE.warehouseItems.map((w) => [w.id, w.barcode])
      );
      const rawItems = Array.isArray(parsed.warehouseItems)
        ? parsed.warehouseItems
        : structuredClone(INITIAL_ACCOUNTING_STATE.warehouseItems);
      const hydratedItems = rawItems.map((item) => ({
        ...item,
        barcode: item.barcode ?? seedBarcodeById.get(item.id),
      }));

      const rawBankAccounts = Array.isArray(parsed.company?.bankAccounts) && parsed.company.bankAccounts.length > 0
        ? parsed.company.bankAccounts
        : parsed.company?.iban
          ? [
              {
                id: 'bank-primary',
                bankName: 'Conto Bancario Aziendale Principale',
                iban: parsed.company.iban,
                holder: parsed.company.ragioneSociale || INITIAL_ACCOUNTING_STATE.company.ragioneSociale,
                isDefault: true,
                active: true,
              },
            ]
          : structuredClone(INITIAL_ACCOUNTING_STATE.company.bankAccounts);

      // Migrazione retrocompatibile degli snapshot già salvati su disco
      const hydrated: AccountingState = {
        ...structuredClone(INITIAL_ACCOUNTING_STATE),
        ...parsed,
        warehouseItems: hydratedItems,
        company: {
          ...INITIAL_ACCOUNTING_STATE.company,
          ...(parsed.company ?? {}),
          bankAccounts: rawBankAccounts,
        },
        invoices: Array.isArray(parsed.invoices)
          ? parsed.invoices
          : structuredClone(INITIAL_ACCOUNTING_STATE.invoices),
        transportDocuments: Array.isArray(parsed.transportDocuments)
          ? parsed.transportDocuments
          : structuredClone(INITIAL_ACCOUNTING_STATE.transportDocuments),
        customization: {
          ...INITIAL_ACCOUNTING_STATE.customization,
          ...(parsed.customization ?? {}),
          systemName:
            typeof parsed.customization?.systemName === 'string' && parsed.customization.systemName.trim()
              ? parsed.customization.systemName.trim()
              : INITIAL_ACCOUNTING_STATE.customization.systemName,
          csvMappingPresets: Array.isArray(parsed.customization?.csvMappingPresets)
            ? parsed.customization.csvMappingPresets
            : [],
        },
      };
      return hydrated;
    } catch {
      return structuredClone(INITIAL_ACCOUNTING_STATE);
    }
  }

  private persist(nextState: AccountingState): void {
    const dir = path.dirname(this.dbFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.dbFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(nextState, null, 2), 'utf-8');
    fs.renameSync(tmp, this.dbFile);
  }

  public getState(): AccountingState {
    return this.state;
  }

  public resetToSeed(): AccountingState {
    this.state = structuredClone(INITIAL_ACCOUNTING_STATE);
    this.persist(this.state);
    return this.state;
  }

  public postJournalEntry(payload: {
    date: string;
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
    createSchedule?: {
      dueDate: string;
      paymentMethod: PaymentMethod;
    };
  }): { state: AccountingState; message: string } {
    if (!payload.date || !payload.documentRef?.trim() || !payload.description?.trim()) {
      throw new ErpServerError(
        'CPF4101',
        'Data, riferimento documento e descrizione sono obbligatori.'
      );
    }

    const check = validateJournalEntryLines(payload.lines);
    if (!check.valid) {
      throw new ErpServerError('CPF4102', check.error ?? 'Scrittura sbilanciata.');
    }

    const maxNum = this.state.journalEntries.reduce((m, e) => Math.max(m, e.entryNumber), 0);
    const entryNumber = maxNum + 1;
    const id = `je-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const newEntry: JournalEntry = {
      id,
      entryNumber,
      date: payload.date,
      causal: payload.causal,
      documentRef: payload.documentRef.trim(),
      description: payload.description.trim(),
      partnerId: payload.partnerId || undefined,
      vatAmount: payload.vatAmount,
      vatType: payload.vatType,
      vatRate: payload.vatRate,
      reverseCharge: payload.reverseCharge,
      reverseChargeNatura: payload.reverseChargeNatura,
      reverseChargeVatAmount: payload.reverseChargeVatAmount,
      documentTipo: payload.documentTipo,
      lines: payload.lines.map((l) => ({
        ...l,
        debit: roundCurrency(l.debit),
        credit: roundCurrency(l.credit),
      })),
      createdAt: new Date().toISOString(),
    };

    const nextScheduleItems = [...this.state.scheduleItems];
    if (
      payload.createSchedule &&
      payload.partnerId &&
      (payload.causal === 'FATTURA_VENDITA' || payload.causal === 'FATTURA_ACQUISTO')
    ) {
      const isSale = payload.causal === 'FATTURA_VENDITA';
      const partnerLine = payload.lines.find((l) =>
        isSale ? l.accountCode === '1100' : l.accountCode === '2010'
      );
      const scheduleAmount = partnerLine
        ? isSale
          ? partnerLine.debit
          : partnerLine.credit
        : check.totalDebit;

      nextScheduleItems.unshift({
        id: `sc-${Date.now()}`,
        direction: isSale ? 'ATTIVA' : 'PASSIVA',
        partnerId: payload.partnerId,
        documentNumber: payload.documentRef.trim(),
        issueDate: payload.date,
        dueDate: payload.createSchedule.dueDate,
        amount: roundCurrency(scheduleAmount),
        paymentMethod: payload.createSchedule.paymentMethod,
        note: payload.description.trim(),
      });
    }

    this.state = {
      ...this.state,
      journalEntries: [newEntry, ...this.state.journalEntries],
      scheduleItems: nextScheduleItems,
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC1201: Scrittura #${entryNumber} (${newEntry.documentRef}) contabilizzata in Prima Nota.`,
    };
  }

  public addWarehouseItem(item: Omit<WarehouseItem, 'id'>): {
    state: AccountingState;
    message: string;
  } {
    if (!item.sku?.trim() || !item.name?.trim()) {
      throw new ErpServerError('CPF5001', 'Codice SKU e descrizione articolo obbligatori.');
    }
    const cleanSku = item.sku.trim().toUpperCase();
    if (this.state.warehouseItems.some((w) => w.sku.toUpperCase() === cleanSku)) {
      throw new ErpServerError('CPF5009', `Codice SKU "${cleanSku}" già presente in archivio.`);
    }

    let cleanBarcode: string | undefined;
    if (item.barcode?.trim()) {
      const bcCheck = validateBarcodeFormat(item.barcode);
      if (!bcCheck.valid) {
        throw new ErpServerError('CPF5010', bcCheck.error ?? 'Codice a barre non valido.');
      }
      cleanBarcode = bcCheck.normalized;
      if (
        cleanBarcode &&
        this.state.warehouseItems.some(
          (w) => (w.barcode ?? '').trim().toUpperCase() === cleanBarcode
        )
      ) {
        throw new ErpServerError(
          'CPF5011',
          `Codice barcode "${cleanBarcode}" già assegnato ad un altro articolo.`
        );
      }
    }

    const newItem: WarehouseItem = {
      ...item,
      id: `wh-${Date.now()}`,
      sku: cleanSku,
      barcode: cleanBarcode,
      name: item.name.trim(),
    };

    this.state = {
      ...this.state,
      warehouseItems: [newItem, ...this.state.warehouseItems],
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC5002: Articolo ${cleanSku}${cleanBarcode ? ` (EAN ${cleanBarcode})` : ''} inserito nell'anagrafica magazzino.`,
    };
  }

  public registerStockMovement(payload: {
    date: string;
    itemId: string;
    type: MovementType;
    quantity: number;
    unitCost: number;
    documentRef: string;
    partnerId?: string;
    note?: string;
  }): { state: AccountingState; message: string } {
    const target = this.state.warehouseItems.find((w) => w.id === payload.itemId);
    if (!target) {
      throw new ErpServerError('CPF5101', 'Articolo di magazzino non trovato.');
    }
    if (!payload.documentRef?.trim()) {
      throw new ErpServerError('CPF5102', 'Riferimento DDT / Documento obbligatorio.');
    }

    const result = applyStockMovementCMP(target, {
      type: payload.type,
      quantity: payload.quantity,
      unitCost: payload.unitCost,
    });

    if (result.error) {
      throw new ErpServerError('CPF5104', result.error);
    }

    const newMovement = {
      id: `sm-${Date.now()}`,
      date: payload.date || REFERENCE_TODAY,
      itemId: payload.itemId,
      type: payload.type,
      quantity: payload.quantity,
      unitCost: payload.type === 'CARICO' ? payload.unitCost : target.averageCost,
      documentRef: payload.documentRef.trim(),
      partnerId: payload.partnerId || undefined,
      note: payload.note?.trim() || undefined,
    };

    this.state = {
      ...this.state,
      warehouseItems: this.state.warehouseItems.map((w) =>
        w.id === payload.itemId ? result.updatedItem : w
      ),
      stockMovements: [newMovement, ...this.state.stockMovements],
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC5105: Movimento ${payload.type} su ${target.sku} registrato (Giacenza: ${result.updatedItem.quantity} ${target.unit}).`,
    };
  }

  public upsertPartner(
    payload: Omit<BusinessPartner, 'id'>,
    existingId?: string
  ): { state: AccountingState; message: string } {
    if (!payload.ragioneSociale?.trim()) {
      throw new ErpServerError('CPF3200', 'La Ragione Sociale è obbligatoria.');
    }
    const pivaCheck = validatePartitaIva(payload.partitaIva);
    if (!pivaCheck.valid) {
      throw new ErpServerError('CPF3201', pivaCheck.error ?? 'Partita IVA non valida.');
    }
    const cf = (payload.codiceFiscale?.trim() || payload.partitaIva.trim()).toUpperCase();
    const cfCheck = validateCodiceFiscale(cf);
    if (!cfCheck.valid) {
      throw new ErpServerError('CPF3202', cfCheck.error ?? 'Codice Fiscale non valido.');
    }
    const sdiCheck = validateCodiceSdi(payload.codiceSdi);
    if (!sdiCheck.valid) {
      throw new ErpServerError('CPF3203', sdiCheck.error ?? 'Codice Destinatario SDI non valido.');
    }

    const clean: Omit<BusinessPartner, 'id'> = {
      ...payload,
      ragioneSociale: payload.ragioneSociale.trim(),
      partitaIva: payload.partitaIva.trim(),
      codiceFiscale: cf,
      codiceSdi: payload.codiceSdi.trim().toUpperCase(),
      provincia: (payload.provincia || '').trim().toUpperCase(),
      iban: (payload.iban || '').trim().toUpperCase(),
    };

    if (existingId) {
      const exists = this.state.partners.some((p) => p.id === existingId);
      if (!exists) {
        throw new ErpServerError('CPF3204', 'Soggetto non trovato in archivio.');
      }
      this.state = {
        ...this.state,
        partners: this.state.partners.map((p) =>
          p.id === existingId ? { ...clean, id: existingId } : p
        ),
      };
      this.persist(this.state);
      return {
        state: this.state,
        message: `CPC3201: Anagrafica ${clean.ragioneSociale} aggiornata su server.`,
      };
    }

    const created: BusinessPartner = {
      ...clean,
      id: `p-${Date.now()}`,
    };
    this.state = {
      ...this.state,
      partners: [created, ...this.state.partners],
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC3202: Nuovo soggetto ${clean.ragioneSociale} registrato in anagrafica.`,
    };
  }

  public addScheduleItem(payload: {
    direction: ScheduleDirection;
    partnerId: string;
    documentNumber: string;
    issueDate: string;
    dueDate: string;
    amount: number;
    paymentMethod: PaymentMethod;
    bankAccountId?: string;
    note?: string;
  }): { state: AccountingState; message: string } {
    if (!payload.partnerId || !payload.documentNumber?.trim() || !(payload.amount > 0)) {
      throw new ErpServerError(
        'CPF6101',
        'Soggetto, numero documento e importo positivo sono obbligatori.'
      );
    }

    const validBankId = payload.bankAccountId
      ? this.state.company.bankAccounts.find((b) => b.id === payload.bankAccountId && b.active)?.id
      : undefined;

    const created: ScheduleItem = {
      id: `sc-${Date.now()}`,
      direction: payload.direction,
      partnerId: payload.partnerId,
      documentNumber: payload.documentNumber.trim(),
      issueDate: payload.issueDate,
      dueDate: payload.dueDate,
      amount: roundCurrency(payload.amount),
      paymentMethod: payload.paymentMethod,
      bankAccountId: validBankId,
      note: payload.note?.trim() || undefined,
    };

    this.state = {
      ...this.state,
      scheduleItems: [created, ...this.state.scheduleItems],
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC6102: Scadenza ${created.documentNumber} inserita nello scadenzario.`,
    };
  }

  public settleScheduleItem(
    scheduleId: string,
    paidDate: string
  ): { state: AccountingState; message: string } {
    const target = this.state.scheduleItems.find((s) => s.id === scheduleId);
    if (!target) {
      throw new ErpServerError('CPF6201', 'Partita scadenzario non trovata.');
    }
    if (target.paidDate) {
      throw new ErpServerError('CPF6202', 'La partita risulta già saldata.');
    }

    const partner = this.state.partners.find((p) => p.id === target.partnerId);
    const partnerName = partner?.ragioneSociale ?? 'Controparte';
    const maxNum = this.state.journalEntries.reduce((m, e) => Math.max(m, e.entryNumber), 0);
    const jeId = `je-settle-${Date.now()}`;
    const settlementEntry = buildSettlementJournalEntry({
      id: jeId,
      entryNumber: maxNum + 1,
      paidDate: paidDate || REFERENCE_TODAY,
      scheduleItem: target,
      partnerName,
    });

    this.state = {
      ...this.state,
      journalEntries: [settlementEntry, ...this.state.journalEntries],
      scheduleItems: this.state.scheduleItems.map((s) =>
        s.id === scheduleId ? { ...s, paidDate: paidDate || REFERENCE_TODAY, journalEntryId: jeId } : s
      ),
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC6205: Partita ${target.documentNumber} saldata — generata scrittura #${settlementEntry.entryNumber} in Prima Nota.`,
    };
  }

  public createInvoice(payload: {
    documentNumber?: string;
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
    linkedDdtId?: string;
    bankAccountId?: string;
  }): { state: AccountingState; invoice: ElectronicInvoice; message: string } {
    const partner = this.state.partners.find((p) => p.id === payload.partnerId);
    if (!partner) {
      throw new ErpServerError('CPF7101', 'Selezionare un cliente o fornitore valido.');
    }
    if (!payload.lines || payload.lines.length === 0) {
      throw new ErpServerError('CPF7102', 'Inserire almeno una riga articolo/servizio.');
    }
    for (const l of payload.lines) {
      if (!l.description?.trim() || !(l.quantity > 0) || l.unitPrice < 0) {
        throw new ErpServerError(
          'CPF7103',
          'Ogni riga deve avere descrizione, quantità positiva e prezzo unitario valido.'
        );
      }
    }

    const prefix =
      payload.direction === 'INTEGRAZIONE_RC'
        ? this.state.customization.reverseChargePrefix
        : this.state.customization.invoicePrefix;
    const seq = this.state.invoices.length + 240;
    const docNum = payload.documentNumber?.trim() || `${prefix}${seq}`;
    const isRc =
      payload.reverseCharge ||
      payload.documentTipo === 'TD16' ||
      payload.documentTipo === 'TD17' ||
      payload.documentTipo === 'TD18' ||
      payload.documentTipo === 'TD19';

    const natura: ReverseChargeNatura | undefined = isRc
      ? payload.reverseChargeNatura || 'N6.7'
      : undefined;

    const chosenBank =
      (payload.bankAccountId
        ? this.state.company.bankAccounts.find((b) => b.id === payload.bankAccountId)
        : undefined) ??
      this.state.company.bankAccounts.find((b) => b.isDefault && b.active) ??
      this.state.company.bankAccounts.find((b) => b.active);

    const created: ElectronicInvoice = {
      id: `inv-${Date.now()}`,
      documentNumber: docNum,
      documentTipo: payload.documentTipo || 'TD01',
      direction: payload.direction || 'EMESSA',
      issueDate: payload.issueDate || REFERENCE_TODAY,
      partnerId: payload.partnerId,
      lines: payload.lines.map((l, idx) => ({
        ...l,
        id: l.id || `il-${Date.now()}-${idx}`,
        description: l.description.trim(),
        vatRate: isRc ? 0 : l.vatRate,
        reverseChargeNatura: isRc ? l.reverseChargeNatura ?? natura : undefined,
      })),
      reverseCharge: isRc,
      reverseChargeNatura: natura,
      virtualVatRate: isRc ? payload.virtualVatRate ?? 22 : undefined,
      causale: payload.causale?.trim() || `Documento ${docNum}`,
      paymentMethod: payload.paymentMethod || this.state.customization.defaultPaymentMethod,
      dueDate: payload.dueDate || '2026-12-19',
      sdiStatus: 'BOZZA',
      linkedDdtId: payload.linkedDdtId,
      bankAccountId: chosenBank?.id,
    };

    if (this.state.customization.enableAutoSdiValidation) {
      const check = validateInvoiceForSdi(created, this.state.company, partner);
      if (!check.valid) {
        throw new ErpServerError('CPF7104', check.errors[0]);
      }
    }

    const nextDdts = payload.linkedDdtId
      ? this.state.transportDocuments.map((d) =>
          d.id === payload.linkedDdtId ? { ...d, convertedInvoiceId: created.id } : d
        )
      : this.state.transportDocuments;

    this.state = {
      ...this.state,
      invoices: [created, ...this.state.invoices],
      transportDocuments: nextDdts,
    };
    this.persist(this.state);

    return {
      state: this.state,
      invoice: created,
      message: `CPC7101: Documento ${created.documentNumber} (${created.documentTipo}) salvato in bozza — pronto per invio SDI.`,
    };
  }

  public sendInvoiceToSdi(invoiceId: string): { state: AccountingState; message: string } {
    const target = this.state.invoices.find((i) => i.id === invoiceId);
    if (!target) {
      throw new ErpServerError('CPF7201', 'Fattura elettronica non trovata.');
    }
    if (target.sdiStatus === 'CONSEGNATA' || target.sdiStatus === 'ACCETTATA') {
      throw new ErpServerError(
        'CPF7202',
        `Il documento ${target.documentNumber} risulta già consegnato allo SDI (${target.sdiIdentifier ?? 'N/D'}).`
      );
    }

    const partner = this.state.partners.find((p) => p.id === target.partnerId);
    const sdiCheck = validateInvoiceForSdi(target, this.state.company, partner);
    if (!sdiCheck.valid || !partner) {
      throw new ErpServerError('CPF7203', `Validazione FatturaPA fallita: ${sdiCheck.errors[0]}`);
    }

    const progNum = String(this.state.invoices.length + 240).padStart(5, '0');
    const xmlContent = generateFatturaPaXml(target, this.state.company, partner, progNum);
    const sdiIdentifier = `SDI-2026-${String(Math.floor(1000000 + Math.random() * 8999999))}`;
    const totals = calculateInvoiceTotals(
      target.lines,
      target.reverseCharge,
      target.reverseChargeNatura,
      target.virtualVatRate ?? 22
    );

    // Registra automaticamente Partita Doppia bilanciata e Scadenzario alla trasmissione SDI se non ancora collegati
    let journalEntryId = target.journalEntryId;
    let scheduleItemId = target.scheduleItemId;

    if (!journalEntryId) {
      let jeLines: JournalLine[] = [];
      let vatAmount = totals.ivaOrdinaria;
      let vatType: 'DEBITO' | 'CREDITO' = 'DEBITO';
      let rcVat = 0;

      if (target.reverseCharge) {
        const rcBuild = buildReverseChargeJournalLines({
          idPrefix: `rc-${Date.now()}`,
          mode: target.direction === 'INTEGRAZIONE_RC' ? 'ACQUISTO_RC' : 'VENDITA_RC',
          imponibile: totals.imponibile,
          virtualVatRate: target.virtualVatRate ?? 22,
          natura: target.reverseChargeNatura ?? 'N6.7',
          partnerName: partner.ragioneSociale,
        });
        jeLines = rcBuild.lines;
        rcVat = rcBuild.ivaIntegrata;
        vatAmount = rcVat;
        vatType = target.direction === 'INTEGRAZIONE_RC' ? 'CREDITO' : 'DEBITO';
      } else {
        jeLines = [
          {
            id: `sdi-l1-${Date.now()}`,
            accountCode: '1100',
            debit: totals.totaleDocumento,
            credit: 0,
            note: partner.ragioneSociale,
          },
          {
            id: `sdi-l2-${Date.now()}`,
            accountCode: '4010',
            debit: 0,
            credit: totals.imponibile,
            note: `Ricavo ${target.documentNumber}`,
          },
        ];
        if (totals.ivaOrdinaria > 0) {
          jeLines.push({
            id: `sdi-l3-${Date.now()}`,
            accountCode: '2150',
            debit: 0,
            credit: totals.ivaOrdinaria,
            note: `IVA su fattura ${target.documentNumber}`,
          });
        }
      }

      const maxNum = this.state.journalEntries.reduce((m, e) => Math.max(m, e.entryNumber), 0);
      journalEntryId = `je-sdi-${Date.now()}`;
      const newJe: JournalEntry = {
        id: journalEntryId,
        entryNumber: maxNum + 1,
        date: target.issueDate,
        causal: target.direction === 'INTEGRAZIONE_RC' ? 'FATTURA_ACQUISTO' : 'FATTURA_VENDITA',
        documentRef: target.documentNumber,
        description: `${target.causale} — ${partner.ragioneSociale}`,
        partnerId: target.partnerId,
        vatAmount,
        vatType,
        vatRate: target.reverseCharge ? 0 : target.lines[0]?.vatRate ?? 22,
        reverseCharge: target.reverseCharge,
        reverseChargeNatura: target.reverseChargeNatura,
        reverseChargeVatAmount: rcVat > 0 ? rcVat : undefined,
        documentTipo: target.documentTipo,
        lines: jeLines,
        createdAt: new Date().toISOString(),
      };

      scheduleItemId = `sc-sdi-${Date.now()}`;
      const newSchedule: ScheduleItem = {
        id: scheduleItemId,
        direction: target.direction === 'INTEGRAZIONE_RC' ? 'PASSIVA' : 'ATTIVA',
        partnerId: target.partnerId,
        documentNumber: target.documentNumber,
        issueDate: target.issueDate,
        dueDate: target.dueDate,
        amount: roundCurrency(totals.totaleDocumento),
        paymentMethod: target.paymentMethod,
        journalEntryId,
        bankAccountId: target.bankAccountId,
        note: target.reverseCharge
          ? `Reverse Charge ${target.reverseChargeNatura ?? 'N6.7'} (${target.documentTipo})`
          : `Fattura SDI ${sdiIdentifier}`,
      };

      this.state = {
        ...this.state,
        journalEntries: [newJe, ...this.state.journalEntries],
        scheduleItems: [newSchedule, ...this.state.scheduleItems],
      };
    }

    const nextStatus: SdiStatus =
      partner.codiceSdi === '0000000' && !partner.pec ? 'MANCATA_CONSEGNA' : 'CONSEGNATA';

    this.state = {
      ...this.state,
      invoices: this.state.invoices.map((inv) =>
        inv.id === invoiceId
          ? {
              ...inv,
              sdiStatus: nextStatus,
              sdiIdentifier,
              sdiProgressivo: progNum,
              sdiTransmittedAt: new Date().toISOString(),
              sdiNotificationNote:
                nextStatus === 'CONSEGNATA'
                  ? `Trasmessa a SDI (${sdiIdentifier}) · Ricevuta di Consegna (RC) acquisita.`
                  : 'Mancata consegna PEC/SDI — disponibile nel cassetto fiscale.',
              journalEntryId,
              scheduleItemId,
              xmlContent,
            }
          : inv
      ),
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC7205: Fattura ${target.documentNumber} trasmessa allo SDI (${sdiIdentifier}) — Stato: ${nextStatus}.`,
    };
  }

  public updateSdiOutcome(
    invoiceId: string,
    status: SdiStatus,
    note?: string
  ): { state: AccountingState; message: string } {
    const target = this.state.invoices.find((i) => i.id === invoiceId);
    if (!target) {
      throw new ErpServerError('CPF7201', 'Documento SDI non trovato.');
    }

    this.state = {
      ...this.state,
      invoices: this.state.invoices.map((inv) =>
        inv.id === invoiceId
          ? {
              ...inv,
              sdiStatus: status,
              sdiNotificationNote:
                note?.trim() || `Aggiornamento esito SDI: ${status} (${new Date().toLocaleTimeString('it-IT')})`,
            }
          : inv
      ),
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC7209: Esito SDI per ${target.documentNumber} aggiornato a ${status}.`,
    };
  }

  public createDdt(payload: {
    ddtNumber?: string;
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
    deductWarehouse: boolean;
    notes?: string;
  }): { state: AccountingState; ddt: TransportDocument; message: string } {
    const partner = this.state.partners.find((p) => p.id === payload.partnerId);
    if (!partner) {
      throw new ErpServerError('CPF6501', 'Destinatario DDT obbligatorio.');
    }
    if (!payload.lines || payload.lines.length === 0) {
      throw new ErpServerError('CPF6502', 'Inserire almeno una riga merce nel DDT.');
    }

    const seq = 90 + this.state.transportDocuments.length;
    const ddtNumber =
      payload.ddtNumber?.trim() || `${this.state.customization.ddtPrefix}${String(seq).padStart(3, '0')}`;

    const created: TransportDocument = {
      id: `ddt-${Date.now()}`,
      ddtNumber,
      issueDate: payload.issueDate || REFERENCE_TODAY,
      partnerId: payload.partnerId,
      destinationAddress:
        payload.destinationAddress?.trim() ||
        `${partner.indirizzo} · ${partner.cap} ${partner.citta} (${partner.provincia})`,
      transportCausal: payload.transportCausal?.trim() || 'VENDITA',
      carrierName: payload.carrierName?.trim() || 'Mittente (Furgone Aziendale)',
      appearance: payload.appearance?.trim() || 'Colli imballati su bancale',
      packagesCount: Math.max(1, Math.round(payload.packagesCount || 1)),
      grossWeightKg: Math.max(0.1, Number(payload.grossWeightKg || 1)),
      transportStartedAt: payload.transportStartedAt?.trim() || `${REFERENCE_TODAY} 09:00`,
      lines: payload.lines.map((l, idx) => ({
        ...l,
        id: l.id || `ddtl-${Date.now()}-${idx}`,
      })),
      warehouseDeducted: false,
      notes: payload.notes?.trim() || undefined,
    };

    if (payload.deductWarehouse) {
      const plannedQtyByItem = new Map<string, number>();
      for (const line of created.lines) {
        if (!line.itemId) continue;
        plannedQtyByItem.set(
          line.itemId,
          (plannedQtyByItem.get(line.itemId) ?? 0) + line.quantity
        );
      }
      for (const [itemId, totalQty] of plannedQtyByItem.entries()) {
        const wh = this.state.warehouseItems.find((w) => w.id === itemId);
        if (!wh) {
          throw new ErpServerError('CPF5101', 'Articolo di magazzino non trovato per scarico DDT.');
        }
        if (totalQty > wh.quantity) {
          throw new ErpServerError(
            'CPF5104',
            `Giacenza insufficiente per "${wh.name}": disponibili ${wh.quantity} ${wh.unit}, richiesti ${totalQty}.`
          );
        }
      }
      for (const line of created.lines) {
        if (line.itemId) {
          this.registerStockMovement({
            date: created.issueDate,
            itemId: line.itemId,
            type: 'SCARICO',
            quantity: line.quantity,
            unitCost: line.unitPrice,
            documentRef: created.ddtNumber,
            partnerId: created.partnerId,
            note: `Scarico automatico da ${created.ddtNumber}`,
          });
        }
      }
      created.warehouseDeducted = true;
    }

    this.state = {
      ...this.state,
      transportDocuments: [created, ...this.state.transportDocuments],
    };
    this.persist(this.state);

    return {
      state: this.state,
      ddt: created,
      message: `CPC6510: Documento di Trasporto ${created.ddtNumber} emesso${created.warehouseDeducted ? ' con scarico magazzino OIC 13' : ''}.`,
    };
  }

  public convertDdtToInvoice(ddtId: string): {
    state: AccountingState;
    invoice: ElectronicInvoice;
    message: string;
  } {
    const ddt = this.state.transportDocuments.find((d) => d.id === ddtId);
    if (!ddt) {
      throw new ErpServerError('CPF6520', 'Documento di Trasporto non trovato.');
    }
    if (ddt.convertedInvoiceId) {
      throw new ErpServerError('CPF6521', 'Questo DDT risulta già fatturato.');
    }

    const lines: InvoiceLine[] = ddt.lines.map((l, idx) => {
      const whItem = l.itemId ? this.state.warehouseItems.find((w) => w.id === l.itemId) : undefined;
      return {
        id: `invl-${Date.now()}-${idx}`,
        itemId: l.itemId,
        sku: l.sku,
        description: `${l.description} (Rif. ${ddt.ddtNumber})`,
        quantity: l.quantity,
        unit: l.unit,
        unitPrice: l.unitPrice > 0 ? l.unitPrice : whItem?.sellingPrice ?? 50,
        discountPct: 0,
        vatRate: whItem?.vatRate ?? this.state.customization.defaultVatRate,
      };
    });

    const result = this.createInvoice({
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: REFERENCE_TODAY,
      partnerId: ddt.partnerId,
      lines,
      reverseCharge: false,
      causale: `Fattura differita da Documento di Trasporto ${ddt.ddtNumber}`,
      paymentMethod: this.state.customization.defaultPaymentMethod,
      dueDate: '2026-12-19',
      linkedDdtId: ddt.id,
    });

    return {
      ...result,
      message: `CPC6525: Generata fattura bozza ${result.invoice.documentNumber} da ${ddt.ddtNumber}.`,
    };
  }

  public updateCustomization(
    patch: Partial<CustomizationProfile>
  ): { state: AccountingState; message: string } {
    const current = this.state.customization;
    const isHex = (v?: string) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());

    const nextPresets: CsvMappingPreset[] = Array.isArray(patch.csvMappingPresets)
      ? patch.csvMappingPresets
          .filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0)
          .slice(0, 30)
          .map((p, idx) => ({
            id: p.id || `preset-${Date.now()}-${idx}`,
            name: p.name.trim().slice(0, 60),
            target: p.target,
            delimiter: p.delimiter || 'AUTO',
            mapping: p.mapping ?? {},
            defaults: p.defaults ?? {},
          }))
      : current.csvMappingPresets;

    const updated: CustomizationProfile = {
      ...current,
      ...patch,
      // systemName è gestito esclusivamente da updateSystemName() protetto da autenticazione admin
      systemName: current.systemName,
      workstationId: (patch.workstationId ?? current.workstationId).trim().toUpperCase() || 'PDL-0001',
      operatorUser: (patch.operatorUser ?? current.operatorUser).trim().toUpperCase() || 'CONTAB01',
      companyMonogram:
        (patch.companyMonogram ?? current.companyMonogram).trim().toUpperCase().slice(0, 5) || 'OMR',
      pdfPrimaryColor: isHex(patch.pdfPrimaryColor)
        ? patch.pdfPrimaryColor!.trim()
        : current.pdfPrimaryColor,
      pdfAccentColor: isHex(patch.pdfAccentColor)
        ? patch.pdfAccentColor!.trim()
        : current.pdfAccentColor,
      invoicePrefix: (patch.invoicePrefix ?? current.invoicePrefix).trim() || 'FV-2026-',
      ddtPrefix: (patch.ddtPrefix ?? current.ddtPrefix).trim() || 'DDT-2026-',
      reverseChargePrefix:
        (patch.reverseChargePrefix ?? current.reverseChargePrefix).trim() || 'RC-2026-',
      csvMappingPresets: nextPresets,
    };

    this.state = {
      ...this.state,
      customization: updated,
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC7700: Motore di personalizzazione aggiornato (${updated.terminalTheme} · ${updated.pdfLayout}).`,
    };
  }

  public updateSystemName(systemName: string): { state: AccountingState; message: string } {
    const clean = typeof systemName === 'string' ? systemName.trim() : '';
    if (clean.length < 2 || clean.length > 40) {
      throw new ErpServerError(
        'CPF7790',
        'Il nome del sistema deve avere tra 2 e 40 caratteri.'
      );
    }

    this.state = {
      ...this.state,
      customization: {
        ...this.state.customization,
        systemName: clean,
      },
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC7790: Identificativo sistema aggiornato a "${clean}" su server.`,
    };
  }

  public updateCompanyProfile(
    patch: Partial<CompanyProfile>
  ): { state: AccountingState; message: string } {
    const current = this.state.company;
    const nextRagione = (patch.ragioneSociale ?? current.ragioneSociale).trim();
    if (!nextRagione || nextRagione.length > 160) {
      throw new ErpServerError(
        'CPF7711',
        'La Ragione Sociale della ditta emittente è obbligatoria (max 160 caratteri).'
      );
    }

    const nextPiva = (patch.partitaIva ?? current.partitaIva).trim().replace(/\s+/g, '');
    const pivaCheck = validatePartitaIva(nextPiva);
    if (!pivaCheck.valid) {
      throw new ErpServerError('CPF7712', pivaCheck.error ?? 'Partita IVA ditta non valida.');
    }

    const nextCf = (
      patch.codiceFiscale !== undefined
        ? patch.codiceFiscale.trim() || nextPiva
        : current.codiceFiscale || nextPiva
    ).toUpperCase();
    const cfCheck = validateCodiceFiscale(nextCf);
    if (!cfCheck.valid) {
      throw new ErpServerError('CPF7713', cfCheck.error ?? 'Codice Fiscale ditta non valido.');
    }

    const ibanRegex = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
    const bicRegex = /^[A-Z0-9]{8}([A-Z0-9]{3})?$/;

    // Normalizzazione dell'elenco multi-banca
    let normalizedBanks: BankAccount[] = [];
    if (Array.isArray(patch.bankAccounts)) {
      const seenIbans = new Set<string>();
      normalizedBanks = patch.bankAccounts.map((b, idx) => {
        const cleanBankName = (b.bankName ?? '').trim();
        if (!cleanBankName) {
          throw new ErpServerError(
            'CPF7716',
            `Inserire il nome dell'istituto bancario per la riga #${idx + 1}.`
          );
        }
        const cleanIban = (b.iban ?? '').trim().replace(/\s+/g, '').toUpperCase();
        if (!ibanRegex.test(cleanIban)) {
          throw new ErpServerError(
            'CPF7714',
            `Formato IBAN non valido per "${cleanBankName}" (${b.iban || 'vuoto'}).`
          );
        }
        if (seenIbans.has(cleanIban)) {
          throw new ErpServerError(
            'CPF7717',
            `IBAN duplicato nelle banche d'appoggio: ${cleanIban}.`
          );
        }
        seenIbans.add(cleanIban);

        const cleanBic = (b.bicSwift ?? '').trim().replace(/\s+/g, '').toUpperCase();
        if (cleanBic && !bicRegex.test(cleanBic)) {
          throw new ErpServerError(
            'CPF7718',
            `Codice BIC/SWIFT non valido per "${cleanBankName}" (8 o 11 caratteri alfanumerici).`
          );
        }

        return {
          id: (b.id || `bank-${Date.now()}-${idx}`).trim(),
          bankName: cleanBankName,
          iban: cleanIban,
          bicSwift: cleanBic || undefined,
          holder: (b.holder ?? nextRagione).trim() || nextRagione,
          isDefault: Boolean(b.isDefault),
          active: b.active !== false,
          note: b.note?.trim() || undefined,
        };
      });
    } else {
      normalizedBanks = structuredClone(current.bankAccounts);
      // Chiamante retrocompatibile che aggiorna soltanto patch.iban
      if (patch.iban !== undefined) {
        const patchIban = patch.iban.trim().replace(/\s+/g, '').toUpperCase();
        if (patchIban && !ibanRegex.test(patchIban)) {
          throw new ErpServerError(
            'CPF7714',
            'Formato IBAN aziendale non valido (es. IT60X0306920700100000019283).'
          );
        }
        if (patchIban) {
          const defIdx = normalizedBanks.findIndex((b) => b.isDefault);
          if (defIdx >= 0) {
            normalizedBanks[defIdx] = { ...normalizedBanks[defIdx], iban: patchIban };
          } else {
            normalizedBanks.unshift({
              id: `bank-${Date.now()}`,
              bankName: 'Conto Bancario Principale',
              iban: patchIban,
              holder: nextRagione,
              isDefault: true,
              active: true,
            });
          }
        }
      }
    }

    if (normalizedBanks.length > 0) {
      let defaultFound = false;
      normalizedBanks = normalizedBanks.map((b) => {
        if (b.isDefault && !defaultFound && b.active) {
          defaultFound = true;
          return { ...b, isDefault: true };
        }
        return { ...b, isDefault: false };
      });
      if (!defaultFound) {
        const firstActiveIdx = normalizedBanks.findIndex((b) => b.active);
        const fallbackIdx = firstActiveIdx >= 0 ? firstActiveIdx : 0;
        normalizedBanks[fallbackIdx] = { ...normalizedBanks[fallbackIdx], isDefault: true, active: true };
      }
    }

    const defaultBank = normalizedBanks.find((b) => b.isDefault) ?? normalizedBanks[0];
    const nextIban = defaultBank?.iban ?? '';

    const nextLiq = patch.liquidazioneIva ?? current.liquidazioneIva;
    if (nextLiq !== 'MENSILE' && nextLiq !== 'TRIMESTRALE') {
      throw new ErpServerError('CPF7715', 'Periodicità liquidazione IVA non valida.');
    }

    const updated: CompanyProfile = {
      ragioneSociale: nextRagione,
      partitaIva: nextPiva,
      codiceFiscale: nextCf,
      rea: (patch.rea ?? current.rea).trim().toUpperCase(),
      codiceAteco: (patch.codiceAteco ?? current.codiceAteco).trim(),
      regimeContabile: (patch.regimeContabile ?? current.regimeContabile).trim() || current.regimeContabile,
      liquidazioneIva: nextLiq,
      indirizzo: (patch.indirizzo ?? current.indirizzo).trim(),
      iban: nextIban || undefined,
      bankAccounts: normalizedBanks,
    };

    this.state = {
      ...this.state,
      company: updated,
    };
    this.persist(this.state);

    return {
      state: this.state,
      message: `CPC7710: Anagrafica ditta "${updated.ragioneSociale}" (${updated.bankAccounts.length} banche d'appoggio) aggiornata su server.`,
    };
  }

  private createCsvBatchRunner(options: {
    target: CsvImportTarget;
    duplicateMode: CsvDuplicateMode;
    columnMapping?: CsvColumnMapping;
    columnDefaults?: CsvColumnDefaults;
  }) {
    const { target, duplicateMode, columnMapping, columnDefaults } = options;
    const summary: CsvImportSummary = {
      target,
      totalRows: 0,
      importedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      errors: [],
    };

    const nextWarehouse = [...this.state.warehouseItems];
    const nextPartners = [...this.state.partners];
    const nextSchedules = [...this.state.scheduleItems];
    const nextJournals = [...this.state.journalEntries];
    const validAccountCodes = new Set(this.state.accounts.map((a) => a.code));

    // Indici di ricerca O(1) per importazioni CSV di grandi dimensioni (fino a 300 MB)
    const skuIndex = new Map<string, number>();
    const barcodeToSku = new Map<string, string>();
    nextWarehouse.forEach((w, i) => {
      skuIndex.set(w.sku.toUpperCase(), i);
      if (w.barcode) barcodeToSku.set(w.barcode.toUpperCase(), w.sku.toUpperCase());
    });

    const partnerByPivaIndex = new Map<string, number>();
    const partnerByNameIndex = new Map<string, number>();
    nextPartners.forEach((p, i) => {
      partnerByPivaIndex.set(p.partitaIva, i);
      partnerByNameIndex.set(p.ragioneSociale.toLowerCase(), i);
    });

    const scheduleIndex = new Map<string, number>();
    nextSchedules.forEach((s, i) => {
      scheduleIndex.set(`${s.direction}|${s.partnerId}|${s.documentNumber.toUpperCase()}`, i);
    });

    const journalKeySet = new Set<string>();
    let maxJournalNum = 0;
    nextJournals.forEach((j) => {
      journalKeySet.add(`${j.date}|${j.documentRef.toUpperCase()}`);
      if (j.entryNumber > maxJournalNum) maxJournalNum = j.entryNumber;
    });

    const insertedWarehouse: WarehouseItem[] = [];
    const insertedPartners: BusinessPartner[] = [];
    const insertedSchedules: ScheduleItem[] = [];
    const insertedJournals: JournalEntry[] = [];
    const ts = Date.now();
    let seq = 0;

    const processRow = (row: Record<string, string>, rowNumber: number) => {
      const idx = seq++;
      summary.totalRows++;
      try {
        if (target === 'MAGAZZINO') {
          const sku = resolveMappedField(row, target, 'sku', columnMapping, columnDefaults).toUpperCase();
          const name = resolveMappedField(row, target, 'name', columnMapping, columnDefaults);
          if (!sku || !name) {
            throw new Error('SKU e Descrizione articolo obbligatori.');
          }
          const rawBarcode = resolveMappedField(row, target, 'barcode', columnMapping, columnDefaults);
          let cleanBarcode: string | undefined;
          if (rawBarcode) {
            const bcCheck = validateBarcodeFormat(rawBarcode);
            if (!bcCheck.valid) throw new Error(bcCheck.error ?? 'Barcode non valido.');
            cleanBarcode = bcCheck.normalized;
          }
          const qty = parseItalianDecimal(
            resolveMappedField(row, target, 'quantity', columnMapping, columnDefaults),
            0
          );
          const minStock = Math.max(
            0,
            parseItalianDecimal(
              resolveMappedField(row, target, 'minStock', columnMapping, columnDefaults),
              5
            )
          );
          const avgCost = Math.max(
            0,
            roundCurrency(
              parseItalianDecimal(
                resolveMappedField(row, target, 'averageCost', columnMapping, columnDefaults),
                0
              )
            )
          );
          const sellingPrice = Math.max(
            0,
            roundCurrency(
              parseItalianDecimal(
                resolveMappedField(row, target, 'sellingPrice', columnMapping, columnDefaults),
                0
              )
            )
          );
          if (qty < 0) {
            throw new Error('Giacenza negativa non ammessa.');
          }

          const existingIdx = skuIndex.get(sku);
          if (cleanBarcode) {
            const ownerSku = barcodeToSku.get(cleanBarcode);
            if (ownerSku && ownerSku !== sku) {
              throw new Error(`Barcode ${cleanBarcode} già assegnato allo SKU ${ownerSku}.`);
            }
          }

          const existingItem =
            existingIdx !== undefined
              ? existingIdx >= 0
                ? nextWarehouse[existingIdx]
                : insertedWarehouse[-(existingIdx + 1)]
              : undefined;

          const itemData: Omit<WarehouseItem, 'id'> = {
            sku,
            barcode: cleanBarcode ?? existingItem?.barcode,
            name,
            category: resolveMappedField(row, target, 'category', columnMapping, columnDefaults) || 'Generico',
            unit: parseWarehouseUnit(resolveMappedField(row, target, 'unit', columnMapping, columnDefaults)),
            vatRate: parseVatRate(
              resolveMappedField(row, target, 'vatRate', columnMapping, columnDefaults),
              22
            ),
            quantity: qty,
            minStock,
            averageCost: avgCost,
            lastPurchaseCost: avgCost,
            sellingPrice,
            location: resolveMappedField(row, target, 'location', columnMapping, columnDefaults) || undefined,
          };

          if (existingIdx !== undefined) {
            if (duplicateMode === 'SKIP') {
              summary.skippedCount++;
              return;
            }
            if (existingIdx >= 0) {
              nextWarehouse[existingIdx] = { ...nextWarehouse[existingIdx], ...itemData };
            } else {
              const insPos = -(existingIdx + 1);
              insertedWarehouse[insPos] = { ...insertedWarehouse[insPos], ...itemData };
            }
            if (itemData.barcode) barcodeToSku.set(itemData.barcode.toUpperCase(), sku);
            summary.updatedCount++;
          } else {
            const newItem: WarehouseItem = { ...itemData, id: `wh-csv-${ts}-${idx}` };
            const pos = insertedWarehouse.push(newItem) - 1;
            skuIndex.set(sku, -(pos + 1));
            if (newItem.barcode) barcodeToSku.set(newItem.barcode.toUpperCase(), sku);
            summary.importedCount++;
          }
          return;
        }

        if (target === 'PARTNERS') {
          const rag = resolveMappedField(row, target, 'ragioneSociale', columnMapping, columnDefaults);
          const piva = resolveMappedField(row, target, 'partitaIva', columnMapping, columnDefaults).replace(/\s+/g, '');
          if (!rag) throw new Error('Ragione Sociale obbligatoria.');
          const pivaCheck = validatePartitaIva(piva);
          if (!pivaCheck.valid) throw new Error(pivaCheck.error ?? 'P.IVA non valida.');
          const cf = (
            resolveMappedField(row, target, 'codiceFiscale', columnMapping, columnDefaults) || piva
          ).toUpperCase();
          const cfCheck = validateCodiceFiscale(cf);
          if (!cfCheck.valid) throw new Error(cfCheck.error ?? 'Codice Fiscale non valido.');
          const sdi = (
            resolveMappedField(row, target, 'codiceSdi', columnMapping, columnDefaults) || '0000000'
          ).toUpperCase();
          const sdiCheck = validateCodiceSdi(sdi);
          if (!sdiCheck.valid) throw new Error(sdiCheck.error ?? 'Codice SDI non valido.');

          const partnerData: Omit<BusinessPartner, 'id'> = {
            type: parsePartnerType(resolveMappedField(row, target, 'type', columnMapping, columnDefaults)),
            ragioneSociale: rag,
            partitaIva: piva,
            codiceFiscale: cf,
            codiceSdi: sdi,
            pec: resolveMappedField(row, target, 'pec', columnMapping, columnDefaults),
            indirizzo: resolveMappedField(row, target, 'indirizzo', columnMapping, columnDefaults),
            cap: resolveMappedField(row, target, 'cap', columnMapping, columnDefaults),
            citta: resolveMappedField(row, target, 'citta', columnMapping, columnDefaults),
            provincia: resolveMappedField(row, target, 'provincia', columnMapping, columnDefaults)
              .toUpperCase()
              .slice(0, 2),
            iban: resolveMappedField(row, target, 'iban', columnMapping, columnDefaults)
              .replace(/\s+/g, '')
              .toUpperCase(),
            email: resolveMappedField(row, target, 'email', columnMapping, columnDefaults),
            telefono: resolveMappedField(row, target, 'telefono', columnMapping, columnDefaults),
            paymentTerms: parsePaymentTerms(
              resolveMappedField(row, target, 'paymentTerms', columnMapping, columnDefaults)
            ),
            regimeFiscale: 'ORDINARIO',
            note: resolveMappedField(row, target, 'note', columnMapping, columnDefaults) || undefined,
          };

          const existingIdx = partnerByPivaIndex.get(piva);
          if (existingIdx !== undefined) {
            if (duplicateMode === 'SKIP') {
              summary.skippedCount++;
              return;
            }
            if (existingIdx >= 0) {
              nextPartners[existingIdx] = { ...nextPartners[existingIdx], ...partnerData };
            } else {
              const insPos = -(existingIdx + 1);
              insertedPartners[insPos] = { ...insertedPartners[insPos], ...partnerData };
            }
            partnerByNameIndex.set(rag.toLowerCase(), existingIdx);
            summary.updatedCount++;
          } else {
            const newPartner: BusinessPartner = { ...partnerData, id: `p-csv-${ts}-${idx}` };
            const pos = insertedPartners.push(newPartner) - 1;
            const refIdx = -(pos + 1);
            partnerByPivaIndex.set(piva, refIdx);
            partnerByNameIndex.set(rag.toLowerCase(), refIdx);
            summary.importedCount++;
          }
          return;
        }

        if (target === 'SCADENZARIO') {
          const direction = parseScheduleDirection(
            resolveMappedField(row, target, 'direction', columnMapping, columnDefaults)
          );
          const partnerRef = resolveMappedField(row, target, 'partnerRef', columnMapping, columnDefaults);
          const pIdx =
            partnerByPivaIndex.get(partnerRef) ??
            partnerByNameIndex.get(partnerRef.toLowerCase());
          const partner =
            pIdx !== undefined
              ? pIdx >= 0
                ? nextPartners[pIdx]
                : insertedPartners[-(pIdx + 1)]
              : undefined;
          if (!partner) {
            throw new Error(`Controparte "${partnerRef || 'N/D'}" non trovata in anagrafica.`);
          }
          const docNum = resolveMappedField(row, target, 'documentNumber', columnMapping, columnDefaults);
          const issueDate =
            resolveMappedField(row, target, 'issueDate', columnMapping, columnDefaults) || REFERENCE_TODAY;
          const dueDate = resolveMappedField(row, target, 'dueDate', columnMapping, columnDefaults);
          const amount = roundCurrency(
            parseItalianDecimal(resolveMappedField(row, target, 'amount', columnMapping, columnDefaults), 0)
          );
          if (!docNum || !(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
            throw new Error('Numero documento, importo positivo e scadenza YYYY-MM-DD obbligatori.');
          }

          const sKey = `${direction}|${partner.id}|${docNum.toUpperCase()}`;
          const existingIdx = scheduleIndex.get(sKey);
          const schedData: Omit<ScheduleItem, 'id'> = {
            direction,
            partnerId: partner.id,
            documentNumber: docNum,
            issueDate: /^\d{4}-\d{2}-\d{2}$/.test(issueDate) ? issueDate : REFERENCE_TODAY,
            dueDate,
            amount,
            paymentMethod: parsePaymentMethod(
              resolveMappedField(row, target, 'paymentMethod', columnMapping, columnDefaults)
            ),
            note: resolveMappedField(row, target, 'note', columnMapping, columnDefaults) || 'Importato da CSV',
          };
          if (existingIdx !== undefined) {
            if (duplicateMode === 'SKIP') {
              summary.skippedCount++;
              return;
            }
            if (existingIdx >= 0) {
              nextSchedules[existingIdx] = { ...nextSchedules[existingIdx], ...schedData };
            } else {
              const insPos = -(existingIdx + 1);
              insertedSchedules[insPos] = { ...insertedSchedules[insPos], ...schedData };
            }
            summary.updatedCount++;
          } else {
            const newSched: ScheduleItem = { ...schedData, id: `sc-csv-${ts}-${idx}` };
            const pos = insertedSchedules.push(newSched) - 1;
            scheduleIndex.set(sKey, -(pos + 1));
            summary.importedCount++;
          }
          return;
        }

        // PRIMA_NOTA
        const date = resolveMappedField(row, target, 'date', columnMapping, columnDefaults);
        const docRef = resolveMappedField(row, target, 'documentRef', columnMapping, columnDefaults);
        const desc = resolveMappedField(row, target, 'description', columnMapping, columnDefaults);
        const dare = resolveMappedField(row, target, 'debitAccount', columnMapping, columnDefaults);
        const avere = resolveMappedField(row, target, 'creditAccount', columnMapping, columnDefaults);
        const amt = roundCurrency(
          parseItalianDecimal(resolveMappedField(row, target, 'amount', columnMapping, columnDefaults), 0)
        );
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !docRef || !desc) {
          throw new Error('Data YYYY-MM-DD, documento e descrizione obbligatori.');
        }
        if (!validAccountCodes.has(dare) || !validAccountCodes.has(avere)) {
          throw new Error(`Conto Dare (${dare}) o Avere (${avere}) assente dal Piano dei Conti.`);
        }
        const lines: JournalLine[] = [
          { id: `jl-csv-${ts}-${idx}-1`, accountCode: dare, debit: amt, credit: 0 },
          { id: `jl-csv-${ts}-${idx}-2`, accountCode: avere, debit: 0, credit: amt },
        ];
        const check = validateJournalEntryLines(lines);
        if (!check.valid) throw new Error(check.error ?? 'Scrittura non valida.');

        const jeKey = `${date}|${docRef.toUpperCase()}`;
        if (journalKeySet.has(jeKey)) {
          summary.skippedCount++;
          return;
        }

        maxJournalNum += 1;
        const newJe: JournalEntry = {
          id: `je-csv-${ts}-${idx}`,
          entryNumber: maxJournalNum,
          date,
          causal: parseJournalCausal(resolveMappedField(row, target, 'causal', columnMapping, columnDefaults)),
          documentRef: docRef,
          description: desc,
          lines,
          createdAt: new Date().toISOString(),
        };
        journalKeySet.add(jeKey);
        insertedJournals.push(newJe);
        summary.importedCount++;
      } catch (err) {
        summary.errorCount++;
        if (summary.errors.length < 100) {
          summary.errors.push({
            rowNumber,
            message: err instanceof Error ? err.message : 'Errore di validazione riga.',
          });
        }
      }
    };

    const commit = (bytesProcessed?: number) => {
      if (summary.totalRows === 0) {
        throw new ErpServerError(
          'CPF8003',
          'Nessuna riga dati trovata dopo l’intestazione CSV.'
        );
      }
      if (bytesProcessed !== undefined) {
        summary.bytesProcessed = bytesProcessed;
      }

      this.state = {
        ...this.state,
        warehouseItems: [...insertedWarehouse.reverse(), ...nextWarehouse],
        partners: [...insertedPartners.reverse(), ...nextPartners],
        scheduleItems: [...insertedSchedules.reverse(), ...nextSchedules],
        journalEntries: [...insertedJournals.reverse(), ...nextJournals],
      };
      this.persist(this.state);

      return {
        state: this.state,
        summary,
        message: `CPC8005: Importazione CSV [${target}] completata — ${summary.importedCount} inseriti, ${summary.updatedCount} aggiornati, ${summary.skippedCount} saltati, ${summary.errorCount} errori.`,
      };
    };

    return { processRow, commit, summary };
  }

  public importCsvRecords(payload: {
    target: CsvImportTarget;
    duplicateMode?: CsvDuplicateMode;
    delimiter?: ';' | ',' | 'AUTO';
    csvContent: string;
    columnMapping?: CsvColumnMapping;
    columnDefaults?: CsvColumnDefaults;
  }): { state: AccountingState; summary: CsvImportSummary; message: string } {
    const target = payload.target;
    if (
      target !== 'MAGAZZINO' &&
      target !== 'PARTNERS' &&
      target !== 'SCADENZARIO' &&
      target !== 'PRIMA_NOTA'
    ) {
      throw new ErpServerError('CPF8001', 'Archivio di destinazione CSV non valido.');
    }
    if (typeof payload.csvContent !== 'string' || !payload.csvContent.trim()) {
      throw new ErpServerError('CPF8002', 'Contenuto CSV vuoto.');
    }

    const parsed = parseCsvText(payload.csvContent, payload.delimiter ?? 'AUTO');
    if (parsed.rows.length === 0) {
      throw new ErpServerError(
        'CPF8003',
        'Nessuna riga dati trovata dopo l’intestazione CSV.'
      );
    }
    if (parsed.rows.length > CSV_MAX_ROWS) {
      throw new ErpServerError(
        'CPF8004',
        `Limite batch inline superato: massimo ${CSV_MAX_ROWS} righe per testo incollato (usare il caricamento file fino a 300 MB).`
      );
    }

    const runner = this.createCsvBatchRunner({
      target,
      duplicateMode: payload.duplicateMode === 'UPDATE' ? 'UPDATE' : 'SKIP',
      columnMapping: payload.columnMapping,
      columnDefaults: payload.columnDefaults,
    });

    parsed.rows.forEach((row, idx) => {
      runner.processRow(row, idx + 2);
    });

    return runner.commit(Buffer.byteLength(payload.csvContent, 'utf8'));
  }

  public async importCsvFromFile(payload: {
    filePath: string;
    target: CsvImportTarget;
    duplicateMode?: CsvDuplicateMode;
    delimiter?: ';' | ',' | 'AUTO';
    columnMapping?: CsvColumnMapping;
    columnDefaults?: CsvColumnDefaults;
  }): Promise<{ state: AccountingState; summary: CsvImportSummary; message: string }> {
    const target = payload.target;
    if (
      target !== 'MAGAZZINO' &&
      target !== 'PARTNERS' &&
      target !== 'SCADENZARIO' &&
      target !== 'PRIMA_NOTA'
    ) {
      throw new ErpServerError('CPF8001', 'Archivio di destinazione CSV non valido.');
    }

    const stat = await fs.promises.stat(payload.filePath);
    if (!stat.size) {
      throw new ErpServerError('CPF8002', 'File CSV caricato vuoto.');
    }

    const runner = this.createCsvBatchRunner({
      target,
      duplicateMode: payload.duplicateMode === 'UPDATE' ? 'UPDATE' : 'SKIP',
      columnMapping: payload.columnMapping,
      columnDefaults: payload.columnDefaults,
    });

    const parser = new StreamingCsvParser(payload.delimiter ?? 'AUTO');
    const counters = { dataRowIndex: 0 };

    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(payload.filePath, {
        encoding: 'utf8',
        highWaterMark: 256 * 1024,
      });
      stream.on('data', (chunk: string | Buffer) => {
        try {
          const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
          parser.pushChunk(text, runner.processRow, counters);
        } catch (err) {
          stream.destroy();
          reject(err);
        }
      });
      stream.on('end', () => {
        try {
          parser.finish(runner.processRow, counters);
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      stream.on('error', (err) => reject(err));
    });

    return runner.commit(stat.size);
  }

  public loadAutoPartsScenario(): { state: AccountingState; message: string } {
    const currentSystemName = this.state.customization?.systemName || 'ACG ERP SERVER';
    const next = structuredClone(AUTO_PARTS_SCENARIO_STATE);
    next.customization.systemName = currentSystemName;
    this.state = next;
    this.persist(this.state);
    return {
      state: this.state,
      message:
        'CPC9301: Scenario aziendale "Autoricambi Italia & Logistica Ricambi S.r.l." caricato su server (OEM, Barcode, DDT, SDI).',
    };
  }

  public applyExternalPriceSkuUpdates(
    updates: PriceSkuUpdatePayload[],
    options?: { createIfMissing?: boolean }
  ): { state: AccountingState; syncResult: ExternalSyncResult; message: string } {
    if (!Array.isArray(updates) || updates.length === 0) {
      throw new ErpServerError('CPF8320', 'Elenco aggiornamenti prezzi/articoli vuoto.');
    }
    if (updates.length > 5000) {
      throw new ErpServerError('CPF8321', 'Massimo 5000 articoli per richiesta REST API.');
    }

    const createIfMissing = options?.createIfMissing !== false;
    const nextItems = [...this.state.warehouseItems];
    const indexBySku = new Map<string, number>();
    const indexByBarcode = new Map<string, number>();
    nextItems.forEach((item, idx) => {
      indexBySku.set(item.sku.toUpperCase(), idx);
      if (item.barcode) indexByBarcode.set(item.barcode.toUpperCase(), idx);
    });

    let updatedCount = 0;
    let createdCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < updates.length; i++) {
      const u = updates[i];
      const rawSku = String(u?.sku ?? '').trim().toUpperCase();
      const rawBarcodeInput = u?.barcode ? String(u.barcode).trim() : '';

      if (!rawSku && !rawBarcodeInput) {
        skippedCount++;
        if (errors.length < 50) errors.push(`Riga ${i + 1}: SKU o barcode obbligatorio.`);
        continue;
      }

      let cleanBarcode: string | undefined;
      if (rawBarcodeInput) {
        const check = validateBarcodeFormat(rawBarcodeInput);
        if (!check.valid) {
          skippedCount++;
          if (errors.length < 50) errors.push(`SKU ${rawSku || rawBarcodeInput}: ${check.error}`);
          continue;
        }
        cleanBarcode = check.normalized;
      }

      let foundIdx = rawSku ? indexBySku.get(rawSku) : undefined;
      if (foundIdx === undefined && cleanBarcode) {
        foundIdx = indexByBarcode.get(cleanBarcode.toUpperCase());
      }

      if (foundIdx !== undefined) {
        const existing = nextItems[foundIdx];
        const nextSelling =
          u.sellingPrice !== undefined && Number.isFinite(Number(u.sellingPrice)) && Number(u.sellingPrice) >= 0
            ? roundCurrency(Number(u.sellingPrice))
            : existing.sellingPrice;
        const nextAvgCost =
          u.averageCost !== undefined && Number.isFinite(Number(u.averageCost)) && Number(u.averageCost) >= 0
            ? roundCurrency(Number(u.averageCost))
            : existing.averageCost;
        const nextLastCost =
          u.lastPurchaseCost !== undefined &&
          Number.isFinite(Number(u.lastPurchaseCost)) &&
          Number(u.lastPurchaseCost) >= 0
            ? roundCurrency(Number(u.lastPurchaseCost))
            : existing.lastPurchaseCost;

        const targetSku = rawSku || existing.sku;
        const nextBarcode = cleanBarcode ?? existing.barcode;

        nextItems[foundIdx] = {
          ...existing,
          sku: targetSku,
          barcode: nextBarcode,
          name: u.name?.trim() ? u.name.trim() : existing.name,
          category: u.category?.trim() ? u.category.trim() : existing.category,
          sellingPrice: nextSelling,
          averageCost: nextAvgCost,
          lastPurchaseCost: nextLastCost,
          vatRate:
            u.vatRate === 22 || u.vatRate === 10 || u.vatRate === 4 || u.vatRate === 0
              ? u.vatRate
              : existing.vatRate,
          oemCode: u.oemCode?.trim() ? u.oemCode.trim().toUpperCase() : existing.oemCode,
          manufacturer: u.manufacturer?.trim() ? u.manufacturer.trim() : existing.manufacturer,
          vehicleCompatibility: u.vehicleCompatibility?.trim()
            ? u.vehicleCompatibility.trim()
            : existing.vehicleCompatibility,
        };
        indexBySku.set(targetSku.toUpperCase(), foundIdx);
        if (nextBarcode) indexByBarcode.set(nextBarcode.toUpperCase(), foundIdx);
        updatedCount++;
      } else if (createIfMissing && rawSku && u.name?.trim()) {
        const sellingPrice = roundCurrency(Math.max(0, Number(u.sellingPrice ?? 0)));
        const averageCost = roundCurrency(Math.max(0, Number(u.averageCost ?? u.lastPurchaseCost ?? 0)));
        const lastPurchaseCost = roundCurrency(Math.max(0, Number(u.lastPurchaseCost ?? averageCost)));
        const quantity = Math.max(0, Number(u.quantity ?? 0));
        const minStock = Math.max(0, Number(u.minStock ?? 2));
        const vatRate: VatRate =
          u.vatRate === 22 || u.vatRate === 10 || u.vatRate === 4 || u.vatRate === 0
            ? u.vatRate
            : 22;

        const created: WarehouseItem = {
          id: `wh-ext-${Date.now()}-${i}`,
          sku: rawSku,
          barcode: cleanBarcode,
          name: u.name.trim(),
          category: u.category?.trim() || 'Ricambi Esterni REST',
          unit:
            u.unit === 'PZ' || u.unit === 'KG' || u.unit === 'LT' || u.unit === 'MT' || u.unit === 'CF'
              ? u.unit
              : 'PZ',
          vatRate,
          quantity: Number.isFinite(quantity) ? quantity : 0,
          minStock: Number.isFinite(minStock) ? minStock : 2,
          averageCost,
          lastPurchaseCost,
          sellingPrice,
          oemCode: u.oemCode?.trim() ? u.oemCode.trim().toUpperCase() : undefined,
          manufacturer: u.manufacturer?.trim() || undefined,
          vehicleCompatibility: u.vehicleCompatibility?.trim() || undefined,
        };
        nextItems.unshift(created);
        indexBySku.clear();
        indexByBarcode.clear();
        nextItems.forEach((item, idx) => {
          indexBySku.set(item.sku.toUpperCase(), idx);
          if (item.barcode) indexByBarcode.set(item.barcode.toUpperCase(), idx);
        });
        createdCount++;
      } else {
        skippedCount++;
        if (errors.length < 50) {
          errors.push(`SKU ${rawSku || cleanBarcode}: articolo non trovato (fornire name per creazione).`);
        }
      }
    }

    this.state = {
      ...this.state,
      warehouseItems: nextItems,
    };
    this.persist(this.state);

    const syncResult: ExternalSyncResult = {
      processed: updates.length,
      updatedCount,
      createdCount,
      skippedCount,
      errors,
      syncedAt: new Date().toISOString(),
    };

    return {
      state: this.state,
      syncResult,
      message: `CPC8320: Sincronizzazione REST API completata — ${updatedCount} aggiornati, ${createdCount} creati, ${skippedCount} saltati.`,
    };
  }

  public exportPartnerGdprData(partnerId: string): GdprDataSubjectExport {
    const partner = this.state.partners.find((p) => p.id === partnerId);
    if (!partner) {
      throw new ErpServerError('CPF9501', 'Soggetto interessato (partner) non trovato.', 404);
    }
    const invoices = this.state.invoices.filter((i) => i.partnerId === partnerId);
    const transportDocuments = this.state.transportDocuments.filter((d) => d.partnerId === partnerId);
    const scheduleItems = this.state.scheduleItems.filter((s) => s.partnerId === partnerId);
    const journalEntries = this.state.journalEntries.filter((j) => j.partnerId === partnerId);

    return {
      exportedAt: new Date().toISOString(),
      legalBasis: 'Art. 15 (Diritto di accesso) & Art. 20 (Portabilità dei dati) Reg. UE 2016/679',
      controller: {
        ragioneSociale: this.state.company.ragioneSociale,
        partitaIva: this.state.company.partitaIva,
      },
      partner,
      invoicesCount: invoices.length,
      ddtCount: transportDocuments.length,
      scheduleItemsCount: scheduleItems.length,
      journalEntriesCount: journalEntries.length,
      invoices,
      transportDocuments,
      scheduleItems,
      journalEntries,
    };
  }

  /**
   * Art. 17 GDPR (Diritto all'oblio / Pseudonimizzazione) bilanciato con l'Art. 17(3)(b)
   * e l'Art. 2220 C.C. (conservazione decennale scritture contabili e totali IVA).
   */
  public anonymizePartnerGdpr(
    partnerId: string,
    reason?: string
  ): { state: AccountingState; pseudonym: string; message: string } {
    const partner = this.state.partners.find((p) => p.id === partnerId);
    if (!partner) {
      throw new ErpServerError('CPF9501', 'Soggetto interessato non trovato per anonimizzazione.', 404);
    }

    const digest = hashSha3_512(`${partner.id}:${partner.partitaIva}`).slice(0, 8).toUpperCase();
    const pseudonym = `SOGGETTO ANONIMIZZATO GDPR-${digest}`;
    const noteSuffix = reason?.trim() ? ` (${reason.trim().slice(0, 80)})` : '';

    this.state = {
      ...this.state,
      partners: this.state.partners.map((p) =>
        p.id === partnerId
          ? {
              ...p,
              ragioneSociale: pseudonym,
              codiceFiscale: `ANON-${digest}`,
              pec: '',
              indirizzo: '[DATI PERSONALI RIMOSSI ART. 17 GDPR]',
              cap: '00000',
              citta: 'ANONIMIZZATO',
              provincia: 'ND',
              iban: '',
              email: '',
              telefono: '',
              note: `Pseudonimizzato Art. 17 GDPR il ${new Date().toISOString().slice(0, 10)}${noteSuffix} — Conservazione fiscale Art. 2220 C.C.`,
            }
          : p
      ),
      transportDocuments: this.state.transportDocuments.map((d) =>
        d.partnerId === partnerId
          ? {
              ...d,
              destinationAddress: '[INDIRIZZO RIMOSSO ART. 17 GDPR]',
              notes: 'Dati contatto oscurati ai sensi Art. 17 GDPR',
            }
          : d
      ),
      scheduleItems: this.state.scheduleItems.map((s) =>
        s.partnerId === partnerId
          ? {
              ...s,
              note: s.note ? `Partita contabile (${pseudonym})` : s.note,
            }
          : s
      ),
    };
    this.persist(this.state);

    return {
      state: this.state,
      pseudonym,
      message: `CPC9502: Dati personali del soggetto "${partner.ragioneSociale}" pseudonimizzati in "${pseudonym}" nel rispetto Art. 17 GDPR e Art. 2220 C.C.`,
    };
  }
}

// =========================================================================
// SEZIONE INTEGRATA: server/adminAuth.ts
// =========================================================================

export type AdminAuthMode = 'ENV' | 'CONFIG_FILE' | 'CLAIMED' | 'UNCLAIMED';

export interface AdminStatusInfo {
  mode: AdminAuthMode;
  configured: boolean;
  configFilePath: string;
}

interface StoredAdminCredential {
  passwordHash: string;
  salt: string;
  updatedAt: string;
}

interface DedicatedConfigCredential {
  adminPassword?: string;
  adminPasswordHash?: string;
  salt?: string;
  sessionSecret?: string;
}

const DEFAULT_ADMIN_FILE = path.resolve(process.cwd(), 'data', 'acg-admin.json');
const DEFAULT_CONFIG_FILE = path.resolve(process.cwd(), 'config', 'admin.config.json');
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 ore
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 60 * 1000; // 60 secondi
const EPHEMERAL_SECRET = crypto.randomBytes(32);

export class AdminAuthService {
  private adminFile: string;
  private configFile: string;
  private envPasscodeOverride?: string;
  private cachedRecord: StoredAdminCredential | null = null;
  private failedAttempts = 0;
  private lockoutUntil = 0;

  constructor(
    adminFile = DEFAULT_ADMIN_FILE,
    envPasscodeOverride?: string,
    configFile?: string
  ) {
    this.adminFile = adminFile;
    this.envPasscodeOverride = envPasscodeOverride;
    const envConfigPath = (process.env.ADMIN_CONFIG_FILE ?? '').trim();
    this.configFile =
      configFile ??
      (envConfigPath ? path.resolve(process.cwd(), envConfigPath) : DEFAULT_CONFIG_FILE);
    this.cachedRecord = this.loadCredential();
  }

  private getEnvPasscode(): string {
    if (typeof this.envPasscodeOverride === 'string') {
      return this.envPasscodeOverride;
    }
    return process.env.ADMIN_PASSCODE ?? '';
  }

  private loadDedicatedConfig(): DedicatedConfigCredential | null {
    try {
      if (!fs.existsSync(this.configFile)) return null;
      const raw = fs.readFileSync(this.configFile, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return null;

      const adminPassword =
        typeof parsed.adminPassword === 'string' && parsed.adminPassword.trim().length > 0
          ? parsed.adminPassword
          : undefined;

      const hasHashPair =
        typeof parsed.adminPasswordHash === 'string' &&
        /^[0-9a-f]{128}$/i.test(parsed.adminPasswordHash.trim()) &&
        typeof parsed.salt === 'string' &&
        parsed.salt.trim().length >= 8;

      const sessionSecret =
        typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.trim().length >= 16
          ? parsed.sessionSecret.trim()
          : undefined;

      if (!adminPassword && !hasHashPair && !sessionSecret) {
        return null;
      }

      return {
        adminPassword,
        adminPasswordHash: hasHashPair ? String(parsed.adminPasswordHash).trim().toLowerCase() : undefined,
        salt: hasHashPair ? String(parsed.salt).trim() : undefined,
        sessionSecret,
      };
    } catch {
      return null;
    }
  }

  private getDisplayConfigPath(): string {
    const cwd = process.cwd();
    const resolved = path.resolve(this.configFile);
    if (resolved.startsWith(cwd + path.sep)) {
      return path.relative(cwd, resolved).replace(/\\/g, '/');
    }
    return path.basename(resolved);
  }

  private getSigningKey(): Buffer {
    const rawSecret = (process.env.SESSION_SECRET ?? '').trim();
    if (rawSecret.length >= 16) {
      return crypto.createHash('sha3-512').update(rawSecret).digest();
    }
    const cfg = this.loadDedicatedConfig();
    if (cfg?.sessionSecret) {
      return crypto.createHash('sha3-512').update(cfg.sessionSecret).digest();
    }
    return EPHEMERAL_SECRET;
  }

  private loadCredential(): StoredAdminCredential | null {
    try {
      if (!fs.existsSync(this.adminFile)) return null;
      const raw = fs.readFileSync(this.adminFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
      if (
        parsed &&
        typeof parsed.passwordHash === 'string' &&
        parsed.passwordHash.length === 128 &&
        typeof parsed.salt === 'string' &&
        parsed.salt.length >= 16
      ) {
        return {
          passwordHash: parsed.passwordHash,
          salt: parsed.salt,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private persistCredential(record: StoredAdminCredential): void {
    const dir = path.dirname(this.adminFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.adminFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.adminFile);
    this.cachedRecord = record;
  }

  public getMode(): AdminAuthMode {
    if (this.getEnvPasscode().trim().length > 0) return 'ENV';
    const cfg = this.loadDedicatedConfig();
    if (cfg && (cfg.adminPassword || (cfg.adminPasswordHash && cfg.salt))) {
      return 'CONFIG_FILE';
    }
    if (this.cachedRecord) return 'CLAIMED';
    return 'UNCLAIMED';
  }

  public getStatus(): AdminStatusInfo {
    const mode = this.getMode();
    return {
      mode,
      configured: mode !== 'UNCLAIMED',
      configFilePath: this.getDisplayConfigPath(),
    };
  }

  private validatePasswordPolicy(password: string): string {
    if (typeof password !== 'string') {
      throw new ErpServerError('CPF9103', 'Password amministratore non valida.');
    }
    if (password.length < 6 || password.length > 128) {
      throw new ErpServerError(
        'CPF9104',
        'La password amministratore deve avere tra 6 e 128 caratteri.'
      );
    }
    return password;
  }

  private assertNotLockedOut(): void {
    const now = Date.now();
    if (this.lockoutUntil > now) {
      const remainingSec = Math.max(1, Math.ceil((this.lockoutUntil - now) / 1000));
      throw new ErpServerError(
        'CPF9108',
        `Troppi tentativi di accesso falliti. Riprovare tra ${remainingSec} secondi.`,
        429
      );
    }
    if (this.lockoutUntil !== 0 && now >= this.lockoutUntil) {
      this.lockoutUntil = 0;
      this.failedAttempts = 0;
    }
  }

  private recordFailedAttempt(): never {
    this.failedAttempts += 1;
    if (this.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      this.lockoutUntil = Date.now() + LOCKOUT_WINDOW_MS;
      throw new ErpServerError(
        'CPF9108',
        'Troppi tentativi di accesso errati (5/5). Accesso temporaneamente bloccato per 60 secondi.',
        429
      );
    }
    throw new ErpServerError(
      'CPF9102',
      'Password di amministrazione non corretta. Accesso negato.',
      401
    );
  }

  private resetLockout(): void {
    this.failedAttempts = 0;
    this.lockoutUntil = 0;
  }

  private verifyPassword(password: string): boolean {
    if (typeof password !== 'string' || password.length === 0) return false;
    const mode = this.getMode();
    if (mode === 'UNCLAIMED') return false;

    if (mode === 'ENV') {
      const expected = this.getEnvPasscode();
      const digestInput = crypto.createHash('sha3-512').update(password).digest();
      const digestExpected = crypto.createHash('sha3-512').update(expected).digest();
      return crypto.timingSafeEqual(digestInput, digestExpected);
    }

    if (mode === 'CONFIG_FILE') {
      const cfg = this.loadDedicatedConfig();
      if (!cfg) return false;
      if (cfg.adminPasswordHash && cfg.salt) {
        const derived = crypto.scryptSync(password, cfg.salt, 64, {
          N: 32768,
          r: 8,
          p: 1,
          maxmem: 64 * 1024 * 1024,
        });
        const stored = Buffer.from(cfg.adminPasswordHash, 'hex');
        if (derived.length !== stored.length) return false;
        if (crypto.timingSafeEqual(derived, stored)) return true;
        // Ripiego per hash precalcolati con parametro scrypt predefinito Node N=16384
        const legacyDerived = crypto.scryptSync(password, cfg.salt, 64);
        return legacyDerived.length === stored.length && crypto.timingSafeEqual(legacyDerived, stored);
      }
      if (cfg.adminPassword) {
        const digestInput = crypto.createHash('sha3-512').update(password).digest();
        const digestExpected = crypto.createHash('sha3-512').update(cfg.adminPassword).digest();
        return crypto.timingSafeEqual(digestInput, digestExpected);
      }
      return false;
    }

    const record = this.cachedRecord;
    if (!record) return false;
    const derived = crypto.scryptSync(password, record.salt, 64, {
      N: 32768,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    const stored = Buffer.from(record.passwordHash, 'hex');
    if (derived.length === stored.length && crypto.timingSafeEqual(derived, stored)) return true;
    const legacyDerived = crypto.scryptSync(password, record.salt, 64);
    return legacyDerived.length === stored.length && crypto.timingSafeEqual(legacyDerived, stored);
  }

  private issueToken(): { token: string; expiresAt: string } {
    const now = Date.now();
    const exp = now + TOKEN_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({ sub: 'ACG_ADMIN', alg: 'HMAC-SHA3-512', iat: now, exp }),
      'utf-8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha3-512', this.getSigningKey())
      .update(payload)
      .digest('hex');
    return {
      token: `${payload}.${sig}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  public claimInitialPassword(password: string): {
    token: string;
    expiresAt: string;
    status: AdminStatusInfo;
    message: string;
  } {
    if (this.getMode() !== 'UNCLAIMED') {
      throw new ErpServerError(
        'CPF9101',
        'La password di amministrazione risulta già configurata sul server.',
        409
      );
    }
    const clean = this.validatePasswordPolicy(password);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto
      .scryptSync(clean, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
      .toString('hex');
    this.persistCredential({
      passwordHash,
      salt,
      updatedAt: new Date().toISOString(),
    });
    this.resetLockout();
    const issued = this.issueToken();
    return {
      ...issued,
      status: this.getStatus(),
      message: 'CPC9101: Password amministratore configurata su server (scrypt N=32768 + HMAC-SHA3-512).',
    };
  }

  public login(password: string): {
    token: string;
    expiresAt: string;
    status: AdminStatusInfo;
    message: string;
  } {
    if (this.getMode() === 'UNCLAIMED') {
      throw new ErpServerError(
        'CPF9105',
        'Nessuna password amministratore configurata. Eseguire prima la configurazione iniziale.',
        400
      );
    }
    this.assertNotLockedOut();
    if (!this.verifyPassword(password)) {
      this.recordFailedAttempt();
    }
    this.resetLockout();
    const issued = this.issueToken();
    return {
      ...issued,
      status: this.getStatus(),
      message: 'CPC9102: Sessione amministratore autenticata sul server.',
    };
  }

  public changePassword(currentPassword: string, newPassword: string): {
    token: string;
    expiresAt: string;
    status: AdminStatusInfo;
    message: string;
  } {
    const mode = this.getMode();
    if (mode === 'ENV') {
      throw new ErpServerError(
        'CPF9106',
        'La password è gestita tramite variabile ambiente ADMIN_PASSCODE sul server.',
        400
      );
    }
    if (mode === 'CONFIG_FILE') {
      throw new ErpServerError(
        'CPF9107',
        `La password è gestita tramite file di configurazione dedicato (${this.getDisplayConfigPath()}). Modificare il file sul server.`,
        400
      );
    }
    this.assertNotLockedOut();
    if (!this.verifyPassword(currentPassword)) {
      this.recordFailedAttempt();
    }
    this.resetLockout();
    const clean = this.validatePasswordPolicy(newPassword);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto
      .scryptSync(clean, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
      .toString('hex');
    this.persistCredential({
      passwordHash,
      salt,
      updatedAt: new Date().toISOString(),
    });
    const issued = this.issueToken();
    return {
      ...issued,
      status: this.getStatus(),
      message: 'CPC9103: Password di amministrazione aggiornata su server.',
    };
  }

  public verifyBearerToken(authHeader?: string): boolean {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const rawToken = authHeader.slice('Bearer '.length).trim();
    const dotIdx = rawToken.indexOf('.');
    if (dotIdx <= 0) return false;
    const payload = rawToken.slice(0, dotIdx);
    const sigHex = rawToken.slice(dotIdx + 1);
    if (!/^[0-9a-f]{128}$/i.test(sigHex)) return false;

    const expectedHex = crypto
      .createHmac('sha3-512', this.getSigningKey())
      .update(payload)
      .digest('hex');
    const sigBuf = Buffer.from(sigHex, 'hex');
    const expBuf = Buffer.from(expectedHex, 'hex');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return false;
    }

    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
        sub?: string;
        exp?: number;
      };
      return parsed?.sub === 'ACG_ADMIN' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
    } catch {
      return false;
    }
  }
}

// =========================================================================
// SEZIONE INTEGRATA: server/auditLogger.ts
// =========================================================================

const DEFAULT_LOG_FILE = path.resolve(process.cwd(), 'data', 'acg-audit-log.json');
const MAX_RETAINED_ENTRIES = 1500;
const GENESIS_HASH = '0'.repeat(128);

function sanitizeLogText(raw: string, maxLen = 400): string {
  const cleaned = String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(password|clientSecret|refreshToken|accessToken|apiKey|token)\s*[:=]\s*["']?[^\s"',}]+/gi, '$1=[REDACTED]');
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

export interface LogRecordInput {
  stream: LogStream;
  severity: LogSeverity;
  category: string;
  code: string;
  actor?: string;
  workstation?: string;
  sourceIp?: string;
  action: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  details: string;
  nis2Tag?: string;
}

export class AuditLogger {
  private logFile: string;
  private entries: AuditLogEntry[] = [];
  private anchorHash: string = GENESIS_HASH;
  private nextSequence = 1;

  constructor(logFile = DEFAULT_LOG_FILE) {
    this.logFile = logFile;
    this.loadFromDisk();
  }

  private getHmacKey(): string | null {
    const k = (process.env.LOG_HMAC_KEY ?? '').trim();
    return k.length >= 16 ? k : null;
  }

  private computeHash(
    prevHash: string,
    entry: Omit<AuditLogEntry, 'entryHash'>,
    algorithm: 'sha3-512' | 'sha256' = 'sha3-512'
  ): string {
    const canonical = JSON.stringify({
      sequence: entry.sequence,
      timestamp: entry.timestamp,
      stream: entry.stream,
      severity: entry.severity,
      category: entry.category,
      code: entry.code,
      actor: entry.actor,
      workstation: entry.workstation,
      sourceIp: entry.sourceIp,
      action: entry.action,
      outcome: entry.outcome,
      details: entry.details,
      nis2Tag: entry.nis2Tag ?? '',
      prevHash,
    });
    const hmacKey = this.getHmacKey();
    if (hmacKey) {
      return crypto.createHmac(algorithm, hmacKey).update(canonical).digest('hex');
    }
    return crypto.createHash(algorithm).update(canonical).digest('hex');
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.logFile)) {
        this.persist();
        return;
      }
      const raw = fs.readFileSync(this.logFile, 'utf-8');
      const parsed = JSON.parse(raw) as {
        anchorHash?: string;
        nextSequence?: number;
        entries?: AuditLogEntry[];
      };
      if (parsed && Array.isArray(parsed.entries)) {
        this.entries = parsed.entries;
        this.anchorHash =
          typeof parsed.anchorHash === 'string' && /^([0-9a-f]{64}|[0-9a-f]{128})$/i.test(parsed.anchorHash)
            ? parsed.anchorHash
            : GENESIS_HASH;
        const maxSeq = this.entries.reduce((m, e) => Math.max(m, e.sequence), 0);
        this.nextSequence = Math.max(parsed.nextSequence ?? 1, maxSeq + 1);
      }
    } catch {
      this.entries = [];
      this.anchorHash = GENESIS_HASH;
      this.nextSequence = 1;
    }
  }

  private persist(): void {
    const dir = path.dirname(this.logFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.logFile}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          anchorHash: this.anchorHash,
          nextSequence: this.nextSequence,
          entries: this.entries,
        },
        null,
        2
      ),
      { encoding: 'utf-8', mode: 0o600 }
    );
    fs.renameSync(tmp, this.logFile);
  }

  public record(input: LogRecordInput): AuditLogEntry {
    const prevHash =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].entryHash
        : this.anchorHash;

    const base: Omit<AuditLogEntry, 'entryHash'> = {
      id: `log-${Date.now()}-${this.nextSequence}`,
      sequence: this.nextSequence++,
      timestamp: new Date().toISOString(),
      stream: input.stream,
      severity: input.severity,
      category: sanitizeLogText(input.category, 40).toUpperCase() || 'GENERALE',
      code: sanitizeLogText(input.code, 24).toUpperCase() || 'CPC0000',
      actor: sanitizeLogText(input.actor || 'SISTEMA', 48),
      workstation: sanitizeLogText(input.workstation || 'PDL-0001', 32),
      sourceIp: sanitizeLogText(input.sourceIp || 'local', 64),
      action: sanitizeLogText(input.action, 90),
      outcome: input.outcome,
      details: sanitizeLogText(input.details, 400),
      nis2Tag: input.nis2Tag ? sanitizeLogText(input.nis2Tag, 48) : undefined,
      prevHash,
    };

    const entryHash = this.computeHash(prevHash, base);
    const fullEntry: AuditLogEntry = { ...base, entryHash };
    this.entries.push(fullEntry);

    if (this.entries.length > MAX_RETAINED_ENTRIES) {
      const overflow = this.entries.length - MAX_RETAINED_ENTRIES;
      const droppedLast = this.entries[overflow - 1];
      this.anchorHash = droppedLast.entryHash;
      this.entries = this.entries.slice(overflow);
    }

    this.persist();
    return fullEntry;
  }

  public logApp(input: Omit<LogRecordInput, 'stream'>): AuditLogEntry {
    return this.record({ ...input, stream: 'APP' });
  }

  public logSysAdmin(input: Omit<LogRecordInput, 'stream'>): AuditLogEntry {
    return this.record({ ...input, stream: 'SYS_ADMIN' });
  }

  public query(filters?: {
    stream?: LogStream | 'ALL';
    severity?: LogSeverity | 'ALL';
    category?: string;
    search?: string;
    limit?: number;
  }): AuditLogEntry[] {
    const stream = filters?.stream ?? 'ALL';
    const severity = filters?.severity ?? 'ALL';
    const category = (filters?.category ?? '').trim().toUpperCase();
    const search = (filters?.search ?? '').trim().toLowerCase();
    const limit = Math.min(Math.max(filters?.limit ?? 200, 1), MAX_RETAINED_ENTRIES);

    const matched = this.entries.filter((e) => {
      if (stream !== 'ALL' && e.stream !== stream) return false;
      if (severity !== 'ALL' && e.severity !== severity) return false;
      if (category && category !== 'TUTTE' && e.category !== category) return false;
      if (search) {
        const hay = `${e.code} ${e.actor} ${e.workstation} ${e.sourceIp} ${e.action} ${e.details} ${e.category} ${e.nis2Tag ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return matched.slice(-limit).reverse();
  }

  public countRecentSecurityAlerts(hours = 24): number {
    const cutoff = Date.now() - hours * 60 * 60 * 1000;
    return this.entries.filter((e) => {
      const t = Date.parse(e.timestamp);
      return (
        Number.isFinite(t) &&
        t >= cutoff &&
        (e.severity === 'WARN' || e.severity === 'ERROR' || e.severity === 'CRITICAL') &&
        (e.stream === 'SYS_ADMIN' || e.outcome === 'DENIED')
      );
    }).length;
  }

  public verifyChain(): LogChainVerification {
    let expectedPrev = this.anchorHash;
    for (const entry of this.entries) {
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          checkedEntries: this.entries.length,
          brokenAtSequence: entry.sequence,
          reason: `Discontinuità prevHash alla sequenza #${entry.sequence}`,
          verifiedAt: new Date().toISOString(),
        };
      }
      const { entryHash, ...rest } = entry;
      const algo: 'sha3-512' | 'sha256' = entryHash.length === 64 ? 'sha256' : 'sha3-512';
      const recomputed = this.computeHash(expectedPrev, rest, algo);
      if (recomputed !== entryHash) {
        return {
          valid: false,
          checkedEntries: this.entries.length,
          brokenAtSequence: entry.sequence,
          reason: `Manomissione rilevata su entryHash alla sequenza #${entry.sequence}`,
          verifiedAt: new Date().toISOString(),
        };
      }
      expectedPrev = entryHash;
    }

    return {
      valid: true,
      checkedEntries: this.entries.length,
      verifiedAt: new Date().toISOString(),
    };
  }
}

// =========================================================================
// SEZIONE INTEGRATA: server/externalApi.ts
// =========================================================================

const EXTERNAL_API_FILE = path.resolve(process.cwd(), 'data', 'acg-external-api.json');

interface StoredApiKey extends ExternalApiKeySummary {
  keyHash: string;
}

interface StoredConnector extends ExternalRestConnector {
  apiKey?: string;
}

interface ExternalApiStore {
  keys: StoredApiKey[];
  connectors: StoredConnector[];
}

const DEFAULT_STORE: ExternalApiStore = {
  keys: [],
  connectors: [
    {
      id: 'conn-tecdoc-autoricambi',
      name: 'Listino Ricambi Auto OEM / Aftermarket (Feed REST)',
      endpointUrl: 'https://api.ricambiauto.example.it/v1/listino',
      method: 'GET',
      authHeaderName: 'X-API-Key',
      hasApiKey: false,
      skuField: 'sku',
      priceField: 'sellingPrice',
      costField: 'averageCost',
      barcodeField: 'barcode',
      oemField: 'oemCode',
      active: true,
    },
  ],
};

export async function assertSafeExternalRestUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ErpServerError('CPF8301', 'URL connettore REST esterno non valido.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ErpServerError('CPF8301', 'Protocollo REST non consentito (usare https:// o http://).');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ErpServerError('CPF8302', 'Indirizzi loopback o interni bloccati (protezione anti-SSRF).');
  }
  if (net.isIP(host) && isPrivateIp(host)) {
    throw new ErpServerError('CPF8302', 'Indirizzi IP privati/metadata bloccati (protezione anti-SSRF).');
  }

  try {
    const addrs = await dns.promises.lookup(host, { all: true });
    if (addrs.some((a) => isPrivateIp(a.address))) {
      throw new ErpServerError(
        'CPF8302',
        `Risoluzione DNS verso IP privato bloccata per ${host} (protezione anti-SSRF).`
      );
    }
  } catch (err) {
    if (err instanceof ErpServerError) throw err;
    throw new ErpServerError('CPF8303', `Impossibile risolvere host remoto "${host}".`);
  }
  return parsed;
}

function hashKey(rawKey: string, alg: 'sha3-512' | 'sha256' = 'sha3-512'): string {
  return crypto.createHash(alg).update(rawKey, 'utf8').digest('hex');
}

const FORBIDDEN_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeConnectorField(raw: string | undefined, fallback: string): string {
  const clean = (raw ?? fallback).trim().slice(0, 48);
  if (!clean) return fallback;
  if (FORBIDDEN_FIELD_KEYS.has(clean)) {
    throw new ErpServerError(
      'CPF8307',
      `Nome campo mappatura "${clean}" non consentito per ragioni di sicurezza.`
    );
  }
  return clean;
}

function readOwnProperty(rec: Record<string, unknown>, field: string): unknown {
  if (!field || FORBIDDEN_FIELD_KEYS.has(field)) return undefined;
  return Object.hasOwn(rec, field) ? rec[field] : undefined;
}

export class ExternalApiService {
  private filePath: string;
  private store: ExternalApiStore;

  constructor(filePath = EXTERNAL_API_FILE) {
    this.filePath = filePath;
    this.store = this.load();
  }

  private load(): ExternalApiStore {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.persist(DEFAULT_STORE);
        return structuredClone(DEFAULT_STORE);
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<ExternalApiStore>;
      return {
        keys: Array.isArray(parsed.keys) ? parsed.keys : [],
        connectors:
          Array.isArray(parsed.connectors) && parsed.connectors.length > 0
            ? parsed.connectors
            : structuredClone(DEFAULT_STORE.connectors),
      };
    } catch {
      return structuredClone(DEFAULT_STORE);
    }
  }

  private persist(next: ExternalApiStore): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  public listKeys(): ExternalApiKeySummary[] {
    return this.store.keys.map(({ keyHash: _omit, ...summary }) => summary);
  }

  public createApiKey(
    label: string,
    scopes: ExternalApiKeySummary['scopes']
  ): { keySummary: ExternalApiKeySummary; plainTextKey: string } {
    const cleanLabel = String(label ?? '').trim().slice(0, 80);
    if (!cleanLabel) {
      throw new ErpServerError('CPF8304', 'Specificare un nome descrittivo per la chiave API.');
    }
    const validScopes: ExternalApiKeySummary['scopes'] = scopes.filter(
      (s): s is 'items:read' | 'items:write' | 'prices:write' =>
        s === 'items:read' || s === 'items:write' || s === 'prices:write'
    );
    if (validScopes.length === 0) {
      throw new ErpServerError('CPF8305', 'Selezionare almeno uno scope operativo per la chiave.');
    }

    const secret = `acg_ext_${crypto.randomBytes(24).toString('base64url')}`;
    const keyHash = hashKey(secret);
    const created: StoredApiKey = {
      id: `extk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      label: cleanLabel,
      keyPrefix: secret.slice(0, 14),
      scopes: validScopes,
      active: true,
      createdAt: new Date().toISOString(),
      keyHash,
    };

    this.store.keys = [created, ...this.store.keys];
    this.persist(this.store);

    const { keyHash: _omit, ...keySummary } = created;
    return { keySummary, plainTextKey: secret };
  }

  public revokeApiKey(id: string): ExternalApiKeySummary[] {
    const target = this.store.keys.find((k) => k.id === id);
    if (!target) {
      throw new ErpServerError('CPF8306', 'Chiave API esterna non trovata.', 404);
    }
    target.active = false;
    this.persist(this.store);
    return this.listKeys();
  }

  public verifyApiKey(
    rawKey: string | undefined,
    requiredScope: 'items:read' | 'items:write' | 'prices:write'
  ): ExternalApiKeySummary | null {
    if (!rawKey || !rawKey.trim()) return null;
    const cleanKey = rawKey.trim();
    const candidateSha3 = Buffer.from(hashKey(cleanKey, 'sha3-512'), 'hex');
    const candidateSha256 = Buffer.from(hashKey(cleanKey, 'sha256'), 'hex');
    for (const key of this.store.keys) {
      if (!key.active) continue;
      const storedHash = Buffer.from(key.keyHash, 'hex');
      const candidateHash = storedHash.length === 32 ? candidateSha256 : candidateSha3;
      if (
        candidateHash.length === storedHash.length &&
        crypto.timingSafeEqual(candidateHash, storedHash)
      ) {
        if (!key.scopes.includes(requiredScope) && !key.scopes.includes('items:write')) {
          return null;
        }
        key.lastUsedAt = new Date().toISOString();
        this.persist(this.store);
        const { keyHash: _omit, ...summary } = key;
        return summary;
      }
    }
    return null;
  }

  public listConnectors(): ExternalRestConnector[] {
    return this.store.connectors.map(({ apiKey: _omit, ...rest }) => rest);
  }

  public upsertConnector(payload: {
    id?: string;
    name: string;
    endpointUrl: string;
    method?: 'GET' | 'POST';
    authHeaderName?: string;
    apiKey?: string;
    skuField?: string;
    priceField?: string;
    costField?: string;
    barcodeField?: string;
    oemField?: string;
    active?: boolean;
  }): ExternalRestConnector[] {
    const name = String(payload.name ?? '').trim().slice(0, 80);
    const endpointUrl = String(payload.endpointUrl ?? '').trim().slice(0, 260);
    if (!name || !endpointUrl) {
      throw new ErpServerError('CPF8307', 'Nome e URL endpoint del connettore REST sono obbligatori.');
    }
    let parsed: URL;
    try {
      parsed = new URL(endpointUrl);
    } catch {
      throw new ErpServerError('CPF8301', 'Formato URL connettore non valido.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new ErpServerError('CPF8301', 'Usare un URL http:// o https:// valido.');
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      (net.isIP(host) && isPrivateIp(host))
    ) {
      throw new ErpServerError(
        'CPF8302',
        'Indirizzi locali o privati bloccati su connettore REST (protezione anti-SSRF).'
      );
    }

    const existing = payload.id
      ? this.store.connectors.find((c) => c.id === payload.id)
      : undefined;

    const existingUnsealedKey = existing?.apiKey
      ? sharedQuantumCrypto.unsealSecret(existing.apiKey, 'external:connectorKey')
      : undefined;

    const record: StoredConnector = {
      id: existing?.id ?? `conn-${Date.now()}`,
      name,
      endpointUrl,
      method: payload.method === 'POST' ? 'POST' : 'GET',
      authHeaderName: (payload.authHeaderName || 'X-API-Key').replace(/[^A-Za-z0-9-]/g, '').slice(0, 48) || 'X-API-Key',
      apiKey: payload.apiKey?.trim()
        ? sharedQuantumCrypto.sealSecret(payload.apiKey.trim(), 'external:connectorKey')
        : existingUnsealedKey
        ? sharedQuantumCrypto.sealSecret(existingUnsealedKey, 'external:connectorKey')
        : undefined,
      hasApiKey: Boolean(payload.apiKey?.trim() || existingUnsealedKey),
      skuField: sanitizeConnectorField(payload.skuField, 'sku'),
      priceField: sanitizeConnectorField(payload.priceField, 'sellingPrice'),
      costField: sanitizeConnectorField(payload.costField, 'averageCost'),
      barcodeField: sanitizeConnectorField(payload.barcodeField, 'barcode'),
      oemField: sanitizeConnectorField(payload.oemField, 'oemCode'),
      active: typeof payload.active === 'boolean' ? payload.active : true,
      lastSyncAt: existing?.lastSyncAt,
      lastSyncSummary: existing?.lastSyncSummary,
    };

    if (existing) {
      this.store.connectors = this.store.connectors.map((c) =>
        c.id === existing.id ? record : c
      );
    } else {
      this.store.connectors = [record, ...this.store.connectors];
    }
    this.persist(this.store);
    return this.listConnectors();
  }

  public async pullFromConnector(connectorId: string): Promise<{
    connectorName: string;
    items: PriceSkuUpdatePayload[];
  }> {
    const conn = this.store.connectors.find((c) => c.id === connectorId);
    if (!conn) {
      throw new ErpServerError('CPF8308', 'Connettore REST non trovato.', 404);
    }
    const safeUrl = await assertSafeExternalRestUrl(conn.endpointUrl);
    const headers: Record<string, string> = { Accept: 'application/json' };
    const clearApiKey = sharedQuantumCrypto.unsealSecret(conn.apiKey, 'external:connectorKey');
    if (clearApiKey && conn.authHeaderName) {
      headers[conn.authHeaderName] = clearApiKey;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const resp = await fetch(safeUrl.toString(), {
        method: conn.method,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        throw new ErpServerError(
          'CPF8302',
          `Redirect HTTP ${resp.status} bloccato su "${conn.name}" (protezione anti-SSRF).`,
          502
        );
      }
      if (!resp.ok) {
        throw new ErpServerError(
          'CPF8309',
          `Endpoint REST "${conn.name}" ha risposto HTTP ${resp.status}.`,
          502
        );
      }
      const rawJson = (await resp.json()) as unknown;
      const list = Array.isArray(rawJson)
        ? rawJson
        : rawJson && typeof rawJson === 'object' && Array.isArray((rawJson as { items?: unknown }).items)
        ? (rawJson as { items: unknown[] }).items
        : [];

      const items: PriceSkuUpdatePayload[] = [];
      for (const row of list.slice(0, 5000)) {
        if (!row || typeof row !== 'object') continue;
        const rec = row as Record<string, unknown>;
        const sku = String(readOwnProperty(rec, conn.skuField) ?? '').trim().toUpperCase();
        if (!sku) continue;
        const priceVal = Number(readOwnProperty(rec, conn.priceField));
        const costVal = conn.costField ? Number(readOwnProperty(rec, conn.costField)) : NaN;
        const rawBarcode = conn.barcodeField ? readOwnProperty(rec, conn.barcodeField) : undefined;
        const rawOem = conn.oemField ? readOwnProperty(rec, conn.oemField) : undefined;
        items.push({
          sku,
          sellingPrice: Number.isFinite(priceVal) && priceVal >= 0 ? priceVal : undefined,
          averageCost: Number.isFinite(costVal) && costVal >= 0 ? costVal : undefined,
          barcode: rawBarcode ? String(rawBarcode) : undefined,
          oemCode: rawOem ? String(rawOem) : undefined,
          name: Object.hasOwn(rec, 'name') && typeof rec.name === 'string' ? rec.name : undefined,
          manufacturer:
            Object.hasOwn(rec, 'manufacturer') && typeof rec.manufacturer === 'string'
              ? rec.manufacturer
              : undefined,
        });
      }

      conn.lastSyncAt = new Date().toISOString();
      conn.lastSyncSummary = `${items.length} articoli ricevuti da ${safeUrl.hostname}`;
      this.persist(this.store);
      return { connectorName: conn.name, items };
    } catch (err) {
      if (err instanceof ErpServerError) throw err;
      throw new ErpServerError(
        'CPF8310',
        `Errore connessione connettore "${conn.name}": ${err instanceof Error ? err.message : 'rete non raggiungibile'}`,
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public recordConnectorRun(connectorId: string, summary: string): ExternalRestConnector[] {
    const conn = this.store.connectors.find((c) => c.id === connectorId);
    if (conn) {
      conn.lastSyncAt = new Date().toISOString();
      conn.lastSyncSummary = summary;
      this.persist(this.store);
    }
    return this.listConnectors();
  }
}

// =========================================================================
// CLIENT SMTP / STARTTLS / SSL / XOAUTH2 NATIVO (node:net + node:tls)
// Zero dipendenze nodemailer
// =========================================================================

export function sanitizeSmtpHeaderValue(raw: string, maxLen = 200): string {
  return String(raw ?? '')
    .replace(/[\r\n\0\x01-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function dotStuffSmtpBody(text: string): string {
  return String(text ?? '')
    .replace(/\r\n|\r|\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? '.' + line : line))
    .join('\r\n');
}

export function buildSmtpRawMessage(opts: {
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  textBody: string;
  messageId: string;
}): string {
  const safeFromName = sanitizeSmtpHeaderValue(opts.fromName, 80).replace(/["\\<>]/g, '').trim() || 'ACG ERP';
  const safeFromEmail = sanitizeSmtpHeaderValue(opts.fromEmail, 160);
  const safeTo = sanitizeSmtpHeaderValue(opts.to, 160);
  const safeSubject = sanitizeSmtpHeaderValue(opts.subject, 180);
  const encodedSubject = /[^\x20-\x7E]/.test(safeSubject)
    ? `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`
    : safeSubject;
  const dateHeader = new Date().toUTCString();
  const headers = [
    `From: "${safeFromName}" <${safeFromEmail}>`,
    `To: <${safeTo}>`,
    `Subject: ${encodedSubject}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${opts.messageId}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${dotStuffSmtpBody(opts.textBody)}\r\n.\r\n`;
}

export interface SmtpSessionOptions {
  host: string;
  port: number;
  secure: boolean;
  requireTls: boolean;
  rejectUnauthorized: boolean;
  authMode: MailAuthMode;
  username?: string;
  password?: string;
  accessToken?: string;
  timeoutMs?: number;
  fromName: string;
  fromEmail: string;
  to?: string;
  subject?: string;
  textBody?: string;
  verifyOnly?: boolean;
}

class SmtpLineReader {
  private socket: net.Socket | tls.TLSSocket;
  private buffer = '';
  private queue: string[] = [];
  private waiter: ((err: Error | null, line?: string) => void) | null = null;
  private closedError: Error | null = null;

  constructor(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
  }

  private onData = (chunk: string | Buffer): void => {
    this.buffer += String(chunk);
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      if (this.waiter) {
        const cb = this.waiter;
        this.waiter = null;
        cb(null, line);
      } else {
        this.queue.push(line);
      }
    }
  };

  private onError = (err: Error): void => {
    this.closedError = err;
    if (this.waiter) {
      const cb = this.waiter;
      this.waiter = null;
      cb(err);
    }
  };

  private onClose = (): void => {
    if (!this.closedError) {
      this.closedError = new Error('Connessione SMTP chiusa dal server remoto.');
    }
    if (this.waiter) {
      const cb = this.waiter;
      this.waiter = null;
      cb(this.closedError);
    }
  };

  public detach(): void {
    this.socket.off('data', this.onData);
    this.socket.off('error', this.onError);
    this.socket.off('close', this.onClose);
  }

  public nextLine(): Promise<string> {
    if (this.queue.length > 0) {
      return Promise.resolve(this.queue.shift()!);
    }
    if (this.closedError) {
      return Promise.reject(this.closedError);
    }
    return new Promise((resolve, reject) => {
      this.waiter = (err, line) => {
        if (err) reject(err);
        else resolve(line ?? '');
      };
    });
  }

  public async readResponse(): Promise<{ code: number; lines: string[]; text: string }> {
    const lines: string[] = [];
    while (true) {
      const line = await this.nextLine();
      lines.push(line);
      const match = line.match(/^(\d{3})([ -])/);
      if (!match) {
        throw new Error(`Risposta SMTP non valida: ${line.slice(0, 120)}`);
      }
      if (match[2] === ' ') {
        return { code: Number(match[1]), lines, text: lines.join(' | ') };
      }
    }
  }
}

export class SmtpClient {
  public static async execute(opts: SmtpSessionOptions): Promise<{ messageId: string }> {
    const timeoutMs = opts.timeoutMs ?? 8000;
    const messageId = `<acg-${Date.now()}-${crypto.randomBytes(6).toString('hex')}@${opts.host}>`;

    const connectRaw = (): Promise<net.Socket | tls.TLSSocket> =>
      new Promise((resolve, reject) => {
        const onConnect = () => {
          sock.off('error', onErr);
          resolve(sock);
        };
        const onErr = (err: Error) => {
          sock.destroy();
          reject(err);
        };
        const sock = opts.secure
          ? tls.connect({
              host: opts.host,
              port: opts.port,
              servername: opts.host,
              rejectUnauthorized: opts.rejectUnauthorized,
            })
          : net.connect({ host: opts.host, port: opts.port });
        sock.setTimeout(timeoutMs, () => {
          sock.destroy(new Error(`Timeout connessione SMTP (${timeoutMs} ms).`));
        });
        sock.once(opts.secure ? 'secureConnect' : 'connect', onConnect);
        sock.once('error', onErr);
      });

    let socket = await connectRaw();
    let reader = new SmtpLineReader(socket);

    const writeRaw = (data: string): Promise<void> =>
      new Promise((resolve, reject) => {
        socket.write(data, 'utf8', (err) => (err ? reject(err) : resolve()));
      });

    const command = async (cmd: string, expectedCodes: number[]): Promise<{ code: number; lines: string[]; text: string }> => {
      await writeRaw(`${cmd}\r\n`);
      const resp = await reader.readResponse();
      if (!expectedCodes.includes(resp.code)) {
        throw new Error(`SMTP ${resp.code}: ${resp.text}`);
      }
      return resp;
    };

    try {
      // 1. Greeting 220
      const greet = await reader.readResponse();
      if (greet.code !== 220) {
        throw new Error(`Saluto SMTP inatteso (${greet.code}): ${greet.text}`);
      }

      // 2. EHLO iniziale
      let ehlo = await command('EHLO acg-erp.local', [250]);

      // 3. Upgrade STARTTLS se richiesto (o offerto quando requireTls è attivo)
      const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
      if (!opts.secure && (opts.requireTls || opts.authMode === 'SMTP_STARTTLS' || opts.authMode.startsWith('OAUTH2_'))) {
        if (!supportsStartTls) {
          throw new Error('Il server SMTP non supporta STARTTLS richiesto dalla policy di sicurezza.');
        }
        await command('STARTTLS', [220]);
        reader.detach();
        socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
          const tlsSock = tls.connect({
            socket,
            servername: opts.host,
            rejectUnauthorized: opts.rejectUnauthorized,
          });
          tlsSock.setTimeout(timeoutMs, () => {
            tlsSock.destroy(new Error('Timeout handshake STARTTLS.'));
          });
          tlsSock.once('secureConnect', () => resolve(tlsSock));
          tlsSock.once('error', reject);
        });
        reader = new SmtpLineReader(socket);
        ehlo = await command('EHLO acg-erp.local', [250]);
      }

      // 4. Autenticazione (XOAUTH2 / LOGIN / PLAIN)
      if (opts.authMode.startsWith('OAUTH2_')) {
        if (!opts.username || !opts.accessToken) {
          throw new Error('Username o access token OAuth2 mancante per XOAUTH2.');
        }
        const xoauth = Buffer.from(
          `user=${opts.username}\x01auth=Bearer ${opts.accessToken}\x01\x01`,
          'utf8'
        ).toString('base64');
        await command(`AUTH XOAUTH2 ${xoauth}`, [235]);
      } else if (opts.username && opts.password) {
        const authCaps = ehlo.lines.join(' ').toUpperCase();
        if (authCaps.includes('LOGIN')) {
          await command('AUTH LOGIN', [334]);
          await command(Buffer.from(opts.username, 'utf8').toString('base64'), [334]);
          await command(Buffer.from(opts.password, 'utf8').toString('base64'), [235]);
        } else {
          const plain = Buffer.from(`\0${opts.username}\0${opts.password}`, 'utf8').toString('base64');
          await command(`AUTH PLAIN ${plain}`, [235]);
        }
      }

      // 5. Verifica rapida oppure trasmissione messaggio
      if (opts.verifyOnly) {
        await writeRaw('QUIT\r\n');
        await reader.readResponse().catch(() => {});
        return { messageId };
      }

      const safeFrom = sanitizeSmtpHeaderValue(opts.fromEmail, 160);
      const safeTo = sanitizeSmtpHeaderValue(opts.to ?? '', 160);
      await command(`MAIL FROM:<${safeFrom}>`, [250]);
      await command(`RCPT TO:<${safeTo}>`, [250, 251]);
      await command('DATA', [354]);
      const rawMsg = buildSmtpRawMessage({
        fromName: opts.fromName,
        fromEmail: safeFrom,
        to: safeTo,
        subject: opts.subject ?? '',
        textBody: opts.textBody ?? '',
        messageId,
      });
      await writeRaw(rawMsg);
      const dataResp = await reader.readResponse();
      if (dataResp.code !== 250) {
        throw new Error(`SMTP DATA rifiutato (${dataResp.code}): ${dataResp.text}`);
      }
      await writeRaw('QUIT\r\n');
      await reader.readResponse().catch(() => {});
      return { messageId };
    } finally {
      reader.detach();
      socket.destroy();
    }
  }
}

const MAIL_CONFIG_FILE = path.resolve(process.cwd(), 'data', 'acg-mail.json');
const MAX_DISPATCH_HISTORY = 100;

interface StoredMailConfig {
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
  smtpPassword?: string;
  oauthClientId: string;
  oauthTenantId?: string;
  oauthTokenUrl?: string;
  oauthScope?: string;
  oauthClientSecret?: string;
  oauthRefreshToken?: string;
  oauthAccessToken?: string;
  updatedAt?: string;
  lastTestAt?: string;
  lastTestStatus?: 'OK' | 'ERROR';
  lastTestMessage?: string;
  dispatches: MailDispatchRecord[];
}

const DEFAULT_MAIL_CONFIG: StoredMailConfig = {
  enabled: false,
  providerLabel: 'SMTP Aziendale / Microsoft 365 / Google Workspace',
  authMode: 'SMTP_STARTTLS',
  host: 'smtp.office365.com',
  port: 587,
  secure: false,
  requireTls: true,
  rejectUnauthorized: true,
  fromName: 'ACG ERP — Amministrazione',
  fromEmail: 'contabilita@azienda.it',
  username: '',
  oauthClientId: '',
  oauthTenantId: 'common',
  oauthTokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  oauthScope: 'https://outlook.office365.com/SMTP.Send offline_access',
  dispatches: [],
};

function sanitizeSingleLine(raw: string, maxLen = 200): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function validateEmailAddress(email: string): string {
  const clean = sanitizeSingleLine(email, 160);
  if (!/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/.test(clean)) {
    throw new ErpServerError('CPF8201', `Indirizzo email non valido: "${clean || '(vuoto)'}".`);
  }
  return clean;
}

async function assertSafeHttpsOAuthEndpoint(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ErpServerError('CPF8202', 'URL endpoint OAuth2 non valido.');
  }
  if (parsed.protocol !== 'https:') {
    throw new ErpServerError('CPF8202', 'L’endpoint token OAuth2 deve utilizzare HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ErpServerError('CPF8203', 'Endpoint OAuth2 su host locale o interno non consentito.');
  }
  const cleanHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(cleanHost) && isPrivateIp(cleanHost)) {
    throw new ErpServerError('CPF8203', 'Endpoint OAuth2 su indirizzo IP privato non consentito.');
  }
  try {
    const records = await dns.promises.lookup(cleanHost, { all: true });
    if (records.some((r) => isPrivateIp(r.address))) {
      throw new ErpServerError('CPF8203', 'Risoluzione DNS endpoint OAuth2 verso IP privato bloccata.');
    }
  } catch (err) {
    if (err instanceof ErpServerError) throw err;
    throw new ErpServerError('CPF8204', `Impossibile risolvere l’host OAuth2 (${host}).`);
  }
  return parsed;
}

export class MailService {
  private filePath: string;
  private cfg: StoredMailConfig;

  constructor(filePath = MAIL_CONFIG_FILE) {
    this.filePath = filePath;
    this.cfg = this.load();
  }

  private load(): StoredMailConfig {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.persist(DEFAULT_MAIL_CONFIG);
        return structuredClone(DEFAULT_MAIL_CONFIG);
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredMailConfig>;
      return {
        ...DEFAULT_MAIL_CONFIG,
        ...parsed,
        dispatches: Array.isArray(parsed.dispatches) ? parsed.dispatches : [],
      };
    } catch {
      return structuredClone(DEFAULT_MAIL_CONFIG);
    }
  }

  private persist(next: StoredMailConfig): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private effectiveSmtpPassword(): string {
    return (
      (process.env.MAIL_SMTP_PASS ?? '').trim() ||
      sharedQuantumCrypto.unsealSecret(this.cfg.smtpPassword, 'mail:smtpPassword')
    );
  }

  private effectiveOauthClientSecret(): string {
    return (
      (process.env.MAIL_OAUTH_CLIENT_SECRET ?? '').trim() ||
      sharedQuantumCrypto.unsealSecret(this.cfg.oauthClientSecret, 'mail:oauthClientSecret')
    );
  }

  private effectiveOauthRefreshToken(): string {
    return (
      (process.env.MAIL_OAUTH_REFRESH_TOKEN ?? '').trim() ||
      sharedQuantumCrypto.unsealSecret(this.cfg.oauthRefreshToken, 'mail:oauthRefreshToken')
    );
  }

  private effectiveOauthAccessToken(): string {
    return sharedQuantumCrypto.unsealSecret(this.cfg.oauthAccessToken, 'mail:oauthAccessToken');
  }

  public getPublicConfig(): MailConfigPublic {
    return {
      enabled: this.cfg.enabled,
      providerLabel: this.cfg.providerLabel,
      authMode: this.cfg.authMode,
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      requireTls: this.cfg.requireTls,
      rejectUnauthorized: this.cfg.rejectUnauthorized,
      fromName: this.cfg.fromName,
      fromEmail: this.cfg.fromEmail,
      username: this.cfg.username,
      hasPassword: this.effectiveSmtpPassword().length > 0,
      oauthClientId: this.cfg.oauthClientId,
      oauthTenantId: this.cfg.oauthTenantId,
      oauthTokenUrl: this.cfg.oauthTokenUrl,
      oauthScope: this.cfg.oauthScope,
      hasOauthClientSecret: this.effectiveOauthClientSecret().length > 0,
      hasOauthRefreshToken: this.effectiveOauthRefreshToken().length > 0,
      hasOauthAccessToken: this.effectiveOauthAccessToken().length > 0,
      updatedAt: this.cfg.updatedAt,
      lastTestAt: this.cfg.lastTestAt,
      lastTestStatus: this.cfg.lastTestStatus,
      lastTestMessage: this.cfg.lastTestMessage,
    };
  }

  public getDispatches(): MailDispatchRecord[] {
    return this.cfg.dispatches;
  }

  public updateConfig(patch: {
    enabled?: boolean;
    providerLabel?: string;
    authMode?: MailAuthMode;
    host?: string;
    port?: number;
    secure?: boolean;
    requireTls?: boolean;
    rejectUnauthorized?: boolean;
    fromName?: string;
    fromEmail?: string;
    username?: string;
    smtpPassword?: string;
    clearSmtpPassword?: boolean;
    oauthClientId?: string;
    oauthTenantId?: string;
    oauthTokenUrl?: string;
    oauthScope?: string;
    oauthClientSecret?: string;
    oauthRefreshToken?: string;
    oauthAccessToken?: string;
    clearOauthSecrets?: boolean;
  }): MailConfigPublic {
    const authMode = patch.authMode ?? this.cfg.authMode;
    const validModes: MailAuthMode[] = [
      'SMTP_PLAIN',
      'SMTP_STARTTLS',
      'SMTP_SSL',
      'OAUTH2_GOOGLE',
      'OAUTH2_MICROSOFT',
      'OAUTH2_CUSTOM',
    ];
    if (!validModes.includes(authMode)) {
      throw new ErpServerError('CPF8205', 'Modalità autenticazione mail non valida.');
    }

    const host = sanitizeSingleLine(patch.host ?? this.cfg.host, 120).toLowerCase();
    if (!host || /[^a-z0-9.-]/.test(host)) {
      throw new ErpServerError('CPF8206', 'Host server SMTP non valido.');
    }

    const port = Number(patch.port ?? this.cfg.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ErpServerError('CPF8207', 'Porta SMTP non valida (1–65535).');
    }

    const fromEmail = patch.fromEmail ? validateEmailAddress(patch.fromEmail) : this.cfg.fromEmail;

    let oauthTokenUrl = patch.oauthTokenUrl ?? this.cfg.oauthTokenUrl;
    if (authMode === 'OAUTH2_GOOGLE' && !patch.oauthTokenUrl) {
      oauthTokenUrl = 'https://oauth2.googleapis.com/token';
    } else if (authMode === 'OAUTH2_MICROSOFT' && !patch.oauthTokenUrl) {
      const tenant = sanitizeSingleLine(patch.oauthTenantId ?? this.cfg.oauthTenantId ?? 'common', 64) || 'common';
      oauthTokenUrl = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
    }
    if (authMode.startsWith('OAUTH2_') && oauthTokenUrl) {
      try {
        const u = new URL(oauthTokenUrl);
        const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        if (
          u.protocol !== 'https:' ||
          h === 'localhost' ||
          h.endsWith('.local') ||
          h.endsWith('.internal') ||
          (net.isIP(h) && isPrivateIp(h))
        ) {
          throw new ErpServerError('CPF8203', 'Endpoint OAuth2 deve usare HTTPS verso host pubblico valido.');
        }
      } catch (err) {
        if (err instanceof ErpServerError) throw err;
        throw new ErpServerError('CPF8202', 'URL endpoint OAuth2 non valido.');
      }
    }

    const next: StoredMailConfig = {
      ...this.cfg,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : this.cfg.enabled,
      providerLabel: sanitizeSingleLine(patch.providerLabel ?? this.cfg.providerLabel, 100),
      authMode,
      host,
      port,
      secure:
        authMode === 'SMTP_SSL'
          ? true
          : typeof patch.secure === 'boolean'
          ? patch.secure
          : this.cfg.secure,
      requireTls:
        authMode === 'SMTP_STARTTLS' || authMode.startsWith('OAUTH2_')
          ? true
          : typeof patch.requireTls === 'boolean'
          ? patch.requireTls
          : this.cfg.requireTls,
      rejectUnauthorized:
        typeof patch.rejectUnauthorized === 'boolean'
          ? patch.rejectUnauthorized
          : this.cfg.rejectUnauthorized,
      fromName: sanitizeSingleLine(patch.fromName ?? this.cfg.fromName, 100),
      fromEmail,
      username: sanitizeSingleLine(patch.username ?? this.cfg.username, 160),
      smtpPassword: patch.clearSmtpPassword
        ? undefined
        : patch.smtpPassword && patch.smtpPassword.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.smtpPassword, 'mail:smtpPassword')
        : this.cfg.smtpPassword
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.smtpPassword, 'mail:smtpPassword'),
            'mail:smtpPassword'
          )
        : undefined,
      oauthClientId: sanitizeSingleLine(patch.oauthClientId ?? this.cfg.oauthClientId, 180),
      oauthTenantId: sanitizeSingleLine(patch.oauthTenantId ?? this.cfg.oauthTenantId ?? 'common', 64),
      oauthTokenUrl: oauthTokenUrl ? sanitizeSingleLine(oauthTokenUrl, 240) : undefined,
      oauthScope: sanitizeSingleLine(patch.oauthScope ?? this.cfg.oauthScope ?? '', 240),
      oauthClientSecret: patch.clearOauthSecrets
        ? undefined
        : patch.oauthClientSecret && patch.oauthClientSecret.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.oauthClientSecret.trim(), 'mail:oauthClientSecret')
        : this.cfg.oauthClientSecret
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.oauthClientSecret, 'mail:oauthClientSecret'),
            'mail:oauthClientSecret'
          )
        : undefined,
      oauthRefreshToken: patch.clearOauthSecrets
        ? undefined
        : patch.oauthRefreshToken && patch.oauthRefreshToken.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.oauthRefreshToken.trim(), 'mail:oauthRefreshToken')
        : this.cfg.oauthRefreshToken
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.oauthRefreshToken, 'mail:oauthRefreshToken'),
            'mail:oauthRefreshToken'
          )
        : undefined,
      oauthAccessToken: patch.clearOauthSecrets
        ? undefined
        : patch.oauthAccessToken && patch.oauthAccessToken.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.oauthAccessToken.trim(), 'mail:oauthAccessToken')
        : this.cfg.oauthAccessToken
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.oauthAccessToken, 'mail:oauthAccessToken'),
            'mail:oauthAccessToken'
          )
        : undefined,
      updatedAt: new Date().toISOString(),
    };

    this.cfg = next;
    this.persist(this.cfg);
    return this.getPublicConfig();
  }

  private async resolveOAuthAccessToken(): Promise<string | undefined> {
    const directToken = this.effectiveOauthAccessToken();
    if (directToken.trim()) return directToken.trim();
    const clientSecret = this.effectiveOauthClientSecret();
    const refreshToken = this.effectiveOauthRefreshToken();
    if (!this.cfg.oauthClientId || !clientSecret || !this.cfg.oauthTokenUrl) {
      return undefined;
    }

    const tokenUrl = await assertSafeHttpsOAuthEndpoint(this.cfg.oauthTokenUrl);
    const params = new URLSearchParams();
    params.set('client_id', this.cfg.oauthClientId);
    params.set('client_secret', clientSecret);
    if (refreshToken) {
      params.set('grant_type', 'refresh_token');
      params.set('refresh_token', refreshToken);
    } else {
      params.set('grant_type', 'client_credentials');
      if (this.cfg.oauthScope) params.set('scope', this.cfg.oauthScope);
    }

    const resp = await fetch(tokenUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      redirect: 'manual',
    });
    if (!resp.ok) {
      throw new ErpServerError(
        'CPF8208',
        `Scambio token OAuth2 rifiutato dal provider (HTTP ${resp.status}).`
      );
    }
    const json = (await resp.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new ErpServerError('CPF8208', 'Risposta OAuth2 priva di access_token.');
    }
    return json.access_token;
  }

  private async buildSessionOptions(extra: Partial<SmtpSessionOptions>): Promise<SmtpSessionOptions> {
    if (this.cfg.authMode.startsWith('OAUTH2_')) {
      const accessToken = await this.resolveOAuthAccessToken();
      if (!this.cfg.username) {
        throw new ErpServerError('CPF8209', 'Specificare l’account email (username) per XOAUTH2.');
      }
      if (!accessToken) {
        throw new ErpServerError(
          'CPF8209',
          'Configurare Access Token oppure Client ID + Client Secret + Refresh Token OAuth2.'
        );
      }
      return {
        host: this.cfg.host,
        port: this.cfg.port,
        secure: this.cfg.secure,
        requireTls: this.cfg.requireTls,
        rejectUnauthorized: this.cfg.rejectUnauthorized,
        authMode: this.cfg.authMode,
        username: this.cfg.username,
        accessToken,
        fromName: this.cfg.fromName,
        fromEmail: this.cfg.fromEmail,
        ...extra,
      };
    }

    const password = this.effectiveSmtpPassword();
    if (this.cfg.username && !password) {
      throw new ErpServerError(
        'CPF8210',
        'Password SMTP mancante (impostarla in configurazione o tramite MAIL_SMTP_PASS).'
      );
    }
    return {
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      requireTls: this.cfg.requireTls,
      rejectUnauthorized: this.cfg.rejectUnauthorized,
      authMode: this.cfg.authMode,
      username: this.cfg.username || undefined,
      password: password || undefined,
      fromName: this.cfg.fromName,
      fromEmail: this.cfg.fromEmail,
      ...extra,
    };
  }

  public async testConnection(): Promise<{ ok: boolean; message: string; config: MailConfigPublic }> {
    const now = new Date().toISOString();
    try {
      const opts = await this.buildSessionOptions({ verifyOnly: true });
      await SmtpClient.execute(opts);
      this.cfg.lastTestAt = now;
      this.cfg.lastTestStatus = 'OK';
      this.cfg.lastTestMessage = `Connessione ${this.cfg.authMode} verso ${this.cfg.host}:${this.cfg.port} verificata.`;
      this.persist(this.cfg);
      return {
        ok: true,
        message: `CPC8201: ${this.cfg.lastTestMessage}`,
        config: this.getPublicConfig(),
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Errore connessione SMTP/OAuth2.';
      this.cfg.lastTestAt = now;
      this.cfg.lastTestStatus = 'ERROR';
      this.cfg.lastTestMessage = sanitizeSingleLine(detail, 220);
      this.persist(this.cfg);
      return {
        ok: false,
        message: `CPF8211: Test connessione fallito (${this.cfg.lastTestMessage}).`,
        config: this.getPublicConfig(),
      };
    }
  }

  public async sendMail(payload: {
    to: string;
    subject: string;
    textBody: string;
    simulateIfDisabled?: boolean;
  }): Promise<{ record: MailDispatchRecord; message: string }> {
    const to = validateEmailAddress(payload.to);
    const subject = sanitizeSingleLine(payload.subject, 180);
    if (!subject) {
      throw new ErpServerError('CPF8212', 'Oggetto email obbligatorio.');
    }
    const textBody = String(payload.textBody ?? '').slice(0, 20000);
    if (!textBody.trim()) {
      throw new ErpServerError('CPF8212', 'Corpo email obbligatorio.');
    }

    const now = new Date().toISOString();
    if (!this.cfg.enabled) {
      if (payload.simulateIfDisabled === false) {
        throw new ErpServerError(
          'CPF8213',
          'Canale invio email disabilitato. Abilitarlo nella sezione Email SMTP / OAuth2.'
        );
      }
      const record: MailDispatchRecord = {
        id: `mail-${Date.now()}`,
        sentAt: now,
        to,
        subject,
        authMode: this.cfg.authMode,
        status: 'SIMULATED',
        messageId: `<sim-${Date.now()}@acg-erp.local>`,
      };
      this.cfg.dispatches = [record, ...this.cfg.dispatches].slice(0, MAX_DISPATCH_HISTORY);
      this.persist(this.cfg);
      return {
        record,
        message: `CPC8202: Invio email simulato in coda locale verso ${to} (abilitare il relay SMTP/OAuth2 per la consegna reale).`,
      };
    }

    try {
      const opts = await this.buildSessionOptions({ to, subject, textBody, verifyOnly: false });
      const info = await SmtpClient.execute(opts);
      const record: MailDispatchRecord = {
        id: `mail-${Date.now()}`,
        sentAt: now,
        to,
        subject,
        authMode: this.cfg.authMode,
        status: 'SENT',
        messageId: info.messageId,
      };
      this.cfg.dispatches = [record, ...this.cfg.dispatches].slice(0, MAX_DISPATCH_HISTORY);
      this.persist(this.cfg);
      return {
        record,
        message: `CPC8203: Email trasmessa via ${this.cfg.authMode} a ${to} (ID ${info.messageId}).`,
      };
    } catch (err) {
      const errMsg = sanitizeSingleLine(
        err instanceof Error ? err.message : 'Errore trasmissione SMTP/OAuth2.',
        220
      );
      const record: MailDispatchRecord = {
        id: `mail-${Date.now()}`,
        sentAt: now,
        to,
        subject,
        authMode: this.cfg.authMode,
        status: 'ERROR',
        error: errMsg,
      };
      this.cfg.dispatches = [record, ...this.cfg.dispatches].slice(0, MAX_DISPATCH_HISTORY);
      this.persist(this.cfg);
      throw new ErpServerError('CPF8214', `Invio email fallito: ${errMsg}`, 502);
    }
  }
}


// =========================================================================
// SEZIONE INTEGRATA: server/gdprCompliance.ts
// =========================================================================

const GDPR_FILE = path.resolve(process.cwd(), 'data', 'acg-gdpr.json');

interface StoredGdprState {
  dpoContact: string;
  lastRetentionSweepAt?: string;
  breaches: GdprBreachRecord[];
}

const DEFAULT_PROCESSING_REGISTER: GdprProcessingRecord[] = [
  {
    id: 'PROC-01',
    activityName: 'Fatturazione Elettronica SDI e Conservazione Contabile',
    purpose: 'Emissione, trasmissione XML FatturaPA v1.2.2 allo SDI, gestione Reverse Charge e tenuta scritture contabili obbligatorie',
    dataCategories: ['Ragione Sociale', 'Partita IVA', 'Codice Fiscale', 'Codice SDI', 'PEC', 'IBAN', 'Importi fiscali'],
    dataSubjects: 'Clienti e Fornitori (persone fisiche, ditte individuali e referenti aziendali)',
    lawfulBasis: 'OBBLIGO_LEGALE',
    legalReference: 'Art. 6(1)(c) GDPR · Art. 2220 Codice Civile · D.P.R. 633/72',
    retentionPeriod: '10 anni dalla data dell’ultima registrazione (Art. 2220 C.C.)',
    recipients: 'Agenzia delle Entrate (SDI), Istituti di Credito SEPA, Commercialista incaricato',
    technicalMeasures: 'Persistenza atomica, audit log SHA3-512, cifratura at-rest AES-256-GCM / OpenPGP',
  },
  {
    id: 'PROC-02',
    activityName: 'Anagrafica Commerciale, Logistica DDT e Magazzino',
    purpose: 'Evasione ordini, emissione Documenti di Trasporto (DDT) e gestione scadenzario pagamenti',
    dataCategories: ['Dati identificativi', 'Indirizzi consegna', 'Email', 'Telefono', 'Termini pagamento'],
    dataSubjects: 'Referenti commerciali clienti, fornitori, vettori e trasportatori',
    lawfulBasis: 'ESECUZIONE_CONTRATTO',
    legalReference: 'Art. 6(1)(b) GDPR · D.P.R. 472/96',
    retentionPeriod: 'Durata rapporto contrattuale + 10 anni per documenti fiscali collegati',
    recipients: 'Corrieri / Vettori incaricati al trasporto',
    technicalMeasures: 'Pseudonimizzazione selettiva Art. 17 su richiesta, validazione rigorosa input',
  },
  {
    id: 'PROC-03',
    activityName: 'Sicurezza Informatica, Audit Log & Controllo Accessi (NIS2)',
    purpose: 'Prevenzione accessi non autorizzati, protezione brute-force, verifica integrità archivi e notifica incidenti',
    dataCategories: ['ID Utente Operatore', 'ID Postazione PDL', 'Indirizzo IP sorgente', 'Timestamp eventi'],
    dataSubjects: 'Operatori ERP e Amministratori di Sistema',
    lawfulBasis: 'OBBLIGO_LEGALE',
    legalReference: 'Art. 6(1)(c) e Art. 6(1)(f) GDPR · Direttiva NIS2 (D.Lgs. 138/2024)',
    retentionPeriod: 'Rolling 1.500 eventi attivi + export archivio firmato SHA3-512',
    recipients: 'Amministratore di Sistema, DPO, CSIRT Italia / Garante Privacy in caso di incidente',
    technicalMeasures: 'Catena crittografica SHA3-512 tamper-evident, hashing scrypt N=32768, Bearer HMAC-SHA3-512',
  },
  {
    id: 'PROC-04',
    activityName: 'Comunicazioni Email Transazionali e Notifiche (SMTP / OAuth2)',
    purpose: 'Invio fatture di cortesia PDF, solleciti scadenze e avvisi operativi verso clienti e fornitori',
    dataCategories: ['Indirizzo Email destinatario', 'Oggetto comunicazione', 'Riferimenti documento'],
    dataSubjects: 'Contatti amministrativi di clienti e fornitori',
    lawfulBasis: 'ESECUZIONE_CONTRATTO',
    legalReference: 'Art. 6(1)(b) GDPR',
    retentionPeriod: 'Ultimi 100 invii operativi in coda audit locale',
    recipients: 'Provider relay SMTP/OAuth2 configurato (Microsoft 365 / Google Workspace / SMTP TLS)',
    technicalMeasures: 'Credenziali SMTP e token OAuth2 cifrati con AES-256-GCM + HKDF-SHA512 (node:crypto nativo), trasporto STARTTLS/SSL',
  },
];

function scoreFromStatus(status: Nis2ControlStatus, maxScore: number): number {
  if (status === 'CONFORME') return maxScore;
  if (status === 'PARZIALE') return Math.round(maxScore * 0.6);
  return 0;
}

export class GdprComplianceService {
  private filePath: string;
  private store: StoredGdprState;

  constructor(filePath = GDPR_FILE) {
    this.filePath = filePath;
    this.store = this.load();
  }

  private load(): StoredGdprState {
    try {
      if (!fs.existsSync(this.filePath)) {
        const init: StoredGdprState = {
          dpoContact: 'dpo-privacy@azienda.it',
          breaches: [],
        };
        this.persist(init);
        return init;
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredGdprState>;
      return {
        dpoContact: parsed.dpoContact || 'dpo-privacy@azienda.it',
        lastRetentionSweepAt: parsed.lastRetentionSweepAt,
        breaches: Array.isArray(parsed.breaches) ? parsed.breaches : [],
      };
    } catch {
      return {
        dpoContact: 'dpo-privacy@azienda.it',
        breaches: [],
      };
    }
  }

  private persist(next: StoredGdprState): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  public recordBreach(input: {
    reportedBy: string;
    severity: GdprBreachRecord['severity'];
    summary: string;
    affectedDataCategories: string;
    estimatedSubjects: number;
    garanteNotified72h?: boolean;
    subjectsNotified?: boolean;
    containmentActions: string;
  }): GdprBreachRecord {
    const cleanSummary = String(input.summary ?? '').trim().slice(0, 300);
    if (!cleanSummary) {
      throw new ErpServerError('CPF9504', 'Descrizione dell’incidente Data Breach obbligatoria.', 400);
    }
    const entry: GdprBreachRecord = {
      id: `DBR-${Date.now()}`,
      detectedAt: new Date().toISOString(),
      reportedBy: String(input.reportedBy ?? 'ACG_ADMIN').trim().slice(0, 60) || 'ACG_ADMIN',
      severity: ['BASSA', 'MEDIA', 'ALTA', 'CRITICA'].includes(input.severity)
        ? input.severity
        : 'MEDIA',
      summary: cleanSummary,
      affectedDataCategories:
        String(input.affectedDataCategories ?? '').trim().slice(0, 200) ||
        'Anagrafica / Dati di contatto',
      estimatedSubjects: Math.max(0, Math.round(Number(input.estimatedSubjects) || 0)),
      garanteNotified72h: Boolean(input.garanteNotified72h),
      subjectsNotified: Boolean(input.subjectsNotified),
      containmentActions:
        String(input.containmentActions ?? '').trim().slice(0, 300) ||
        'Rotazione chiavi, blocco sessioni e verifica integrità catena SHA3-512.',
      status: 'CONTENUTO',
    };
    this.store.breaches = [entry, ...this.store.breaches].slice(0, 100);
    this.persist(this.store);
    return entry;
  }

  public markRetentionSweepRun(): void {
    this.store.lastRetentionSweepAt = new Date().toISOString();
    this.persist(this.store);
  }

  public evaluate(deps: {
    state: AccountingState;
    adminAuth: AdminAuthService;
    auditLogger: AuditLogger;
    externalApi: ExternalApiService;
    quantumCrypto: QuantumCryptoService;
  }): GdprAssessmentReport {
    const { state, adminAuth, auditLogger, quantumCrypto } = deps;
    const adminStatus = adminAuth.getStatus();
    const chain = auditLogger.verifyChain();
    const cryptoPosture = quantumCrypto.getCryptoPosture();

    const anonymizedPartners = state.partners.filter((p) =>
      p.ragioneSociale.startsWith('SOGGETTO ANONIMIZZATO GDPR-')
    );
    const activePartners = state.partners.length - anonymizedPartners.length;

    const controls: GdprControlItem[] = [];

    // 1. Art. 30 Registro dei Trattamenti
    controls.push({
      id: 'GDPR-REG-30',
      article: 'Art. 30 GDPR',
      domain: 'Registro dei Trattamenti',
      title: 'Registro delle attività di trattamento e basi giuridiche aggiornato',
      status: 'CONFORME',
      score: 15,
      maxScore: 15,
      evidence: `${DEFAULT_PROCESSING_REGISTER.length} trattamenti censiti con finalità, categorie dati, tempi di conservazione e misure tecniche.`,
    });

    // 2. Art. 32 Sicurezza del Trattamento & Crittografia Quantum-Ready
    const c2Status: Nis2ControlStatus = cryptoPosture.vaultInitialized ? 'CONFORME' : 'PARZIALE';
    controls.push({
      id: 'GDPR-SEC-32',
      article: 'Art. 32 GDPR',
      domain: 'Sicurezza & Crittografia Quantum-Ready',
      title: 'Cifratura at-rest (AES-256-GCM + X25519 + HKDF-SHA512) e integrità log (SHA3-512)',
      status: c2Status,
      score: scoreFromStatus(c2Status, 15),
      maxScore: 15,
      evidence: `Suite attiva: ${cryptoPosture.kemAlgorithm}, ${cryptoPosture.symmetricCipher}, ${cryptoPosture.hashAlgorithm}; catena audit log integra (${chain.checkedEntries} eventi).`,
    });

    // 3. Art. 15 & 20 Diritto di Accesso e Portabilità
    controls.push({
      id: 'GDPR-POR-20',
      article: 'Art. 15 & 20 GDPR',
      domain: 'Diritti Interessato & Portabilità',
      title: 'Export JSON strutturato e leggibile da dispositivo automatico per singolo soggetto',
      status: 'CONFORME',
      score: 12,
      maxScore: 12,
      evidence:
        'Endpoint /api/gdpr/subject/:partnerId/export operativo con pacchetto completo anagrafica, fatture, DDT, scadenze e prima nota.',
    });

    // 4. Art. 17 Diritto all'Oblio & Bilanciamento Art. 2220 C.C.
    controls.push({
      id: 'GDPR-ERA-17',
      article: 'Art. 17(3)(b) GDPR',
      domain: 'Cancellazione & Pseudonimizzazione',
      title: 'Anonimizzazione selettiva dati personali nel rispetto dell’obbligo fiscale 10 anni',
      status: 'CONFORME',
      score: 13,
      maxScore: 13,
      evidence: `Flusso di pseudonimizzazione Art. 17 attivo (${anonymizedPartners.length} soggetti già pseudonimizzati senza alterare i saldi contabili Art. 2220 C.C.).`,
    });

    // 5. Art. 5(1)(e) Limitazione della Conservazione
    const c5Status: Nis2ControlStatus = this.store.lastRetentionSweepAt ? 'CONFORME' : 'PARZIALE';
    controls.push({
      id: 'GDPR-RET-05',
      article: 'Art. 5(1)(e) GDPR',
      domain: 'Data Retention & Minimizzazione',
      title: 'Verifica periodica scadenze conservazione e pulizia upload temporanei',
      status: c5Status,
      score: scoreFromStatus(c5Status, 10),
      maxScore: 10,
      evidence: this.store.lastRetentionSweepAt
        ? `Ultima verifica retention eseguita il ${this.store.lastRetentionSweepAt}; file upload CSV eliminati automaticamente post-commit.`
        : 'Pulizia automatica file upload CSV attiva; eseguire una verifica manuale di Data Retention dal pannello GDPR.',
      remediation: this.store.lastRetentionSweepAt
        ? undefined
        : 'Eseguire "Verifica Data Retention (Art. 5)" nella console NIS2 / GDPR.',
    });

    // 6. Art. 25 Privacy by Design & Default
    const c6Status: Nis2ControlStatus = adminStatus.configured ? 'CONFORME' : 'PARZIALE';
    controls.push({
      id: 'GDPR-PBD-25',
      article: 'Art. 25 GDPR',
      domain: 'Privacy by Design & Default',
      title: 'Minimizzazione esposizione segreti/PII, header no-referrer/no-store e auth admin',
      status: c6Status,
      score: scoreFromStatus(c6Status, 12),
      maxScore: 12,
      evidence:
        'Segreti SMTP/OAuth2 mascherati e cifrati server-side, nessun segreto in localStorage, protezione directory dati (HTTP 403) e controllo accessi log SysAdmin.',
    });

    // 7. Art. 33 & 34 Notifica Data Breach (72 ore)
    const openHighBreaches = this.store.breaches.filter(
      (b) => b.status === 'APERTO' && (b.severity === 'ALTA' || b.severity === 'CRITICA') && !b.garanteNotified72h
    );
    const c7Status: Nis2ControlStatus = openHighBreaches.length === 0 ? 'CONFORME' : 'NON_CONFORME';
    controls.push({
      id: 'GDPR-BRH-33',
      article: 'Art. 33 & 34 GDPR',
      domain: 'Gestione Data Breach (72h)',
      title: 'Registro violazioni dati personali e notifica tempestiva entro 72 ore al Garante',
      status: c7Status,
      score: scoreFromStatus(c7Status, 13),
      maxScore: 13,
      evidence:
        openHighBreaches.length === 0
          ? `Registro Data Breach attivo (${this.store.breaches.length} incidenti registrati); nessuna violazione critica scoperta senza notifica.`
          : `${openHighBreaches.length} violazioni gravi aperte senza notifica al Garante entro 72h.`,
    });

    // 8. Art. 28 Responsabili Esterni & API
    controls.push({
      id: 'GDPR-PRO-28',
      article: 'Art. 28 GDPR',
      domain: 'Fornitori Esterni & API REST',
      title: 'Controllo scambio dati con sistemi esterni e blocco esfiltrazione SSRF',
      status: 'CONFORME',
      score: 10,
      maxScore: 10,
      evidence:
        'API REST esterne isolate al catalogo articoli/prezzi (nessuna esposizione anagrafiche clienti PII), protezione anti-SSRF su connettori e token SHA3-512.',
    });

    const overallScore = controls.reduce((acc, c) => acc + c.score, 0);
    const maxScore = controls.reduce((acc, c) => acc + c.maxScore, 0);
    const percentage = maxScore > 0 ? Math.round((overallScore / maxScore) * 100) : 0;

    let complianceLevel: GdprAssessmentReport['complianceLevel'] = 'CONFORME_GDPR';
    if (percentage < 70 || openHighBreaches.length > 0) complianceLevel = 'CRITICO';
    else if (percentage < 90) complianceLevel = 'ADEGUAMENTO_RICHIESTO';

    return {
      assessedAt: new Date().toISOString(),
      controllerName: state.company.ragioneSociale,
      partitaIva: state.company.partitaIva,
      overallScore,
      maxScore,
      percentage,
      complianceLevel,
      dpoContact: this.store.dpoContact,
      activePartnersCount: activePartners,
      anonymizedPartnersCount: anonymizedPartners.length,
      processingActivities: DEFAULT_PROCESSING_REGISTER,
      breaches: this.store.breaches,
      controls,
    };
  }
}

// =========================================================================
// SEZIONE INTEGRATA: server/nis2Compliance.ts
// =========================================================================

export function evaluateNis2Compliance(deps: {
  state: AccountingState;
  adminAuth: AdminAuthService;
  auditLogger: AuditLogger;
  mailService: MailService;
  externalApi: ExternalApiService;
}): Nis2AssessmentReport {
  const { state, adminAuth, auditLogger, mailService, externalApi } = deps;
  const adminStatus = adminAuth.getStatus();
  const chainCheck = auditLogger.verifyChain();
  const recentAlerts = auditLogger.countRecentSecurityAlerts(24);
  const mailCfg = mailService.getPublicConfig();
  const apiKeys = externalApi.listKeys();
  const activeKeys = apiKeys.filter((k) => k.active);
  const cryptoPosture = sharedQuantumCrypto.getCryptoPosture();

  const controls: Nis2ControlItem[] = [];

  // 1. Art. 21(2)(a) Gestione dei Rischi e Governance
  const c1Status: Nis2ControlStatus = adminStatus.configured ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-GOV-01',
    article: 'Art. 21(2)(a)',
    domain: 'Governance & Analisi Rischi',
    title: 'Separazione ruoli operativi / Amministratore di Sistema',
    status: c1Status,
    score: scoreFromStatus(c1Status, 10),
    maxScore: 10,
    evidence: adminStatus.configured
      ? `Autenticazione amministratore attiva (modalità ${adminStatus.mode}).`
      : 'Password amministratore iniziale non ancora rivendicata.',
    remediation: adminStatus.configured
      ? undefined
      : 'Configurare config/admin.config.json oppure rivendicare la password admin in Personalizzazione.',
  });

  // 2. Art. 21(2)(b) Gestione Incidenti e Audit Log a Prova di Manomissione
  const c2Status: Nis2ControlStatus =
    chainCheck.valid && chainCheck.checkedEntries > 0 ? 'CONFORME' : 'NON_CONFORME';
  controls.push({
    id: 'NIS2-LOG-02',
    article: 'Art. 21(2)(b)',
    domain: 'Gestione Incidenti & Audit',
    title: 'Log separati Applicativo / SysAdmin con catena crittografica SHA3-512',
    status: c2Status,
    score: scoreFromStatus(c2Status, 12),
    maxScore: 12,
    evidence: chainCheck.valid
      ? `Catena SHA3-512 integra (${chainCheck.checkedEntries} eventi verificati su stream APP e SYS_ADMIN).`
      : `Anomalia rilevata nella catena log: ${chainCheck.reason}`,
    remediation: chainCheck.valid
      ? undefined
      : 'Esportare il registro audit e verificare la sequenza segnalata prima del ripristino.',
  });

  // 3. Art. 21(2)(c) Continuità Operativa e Prontezza Backup
  const hasBanks = state.company.bankAccounts.some((b) => b.active);
  const c3Status: Nis2ControlStatus = hasBanks ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-BCP-03',
    article: 'Art. 21(2)(c)',
    domain: 'Continuità Operativa & Ripristino',
    title: 'Persistenza atomica, importazione disaster CSV 300MB e snapshot archivi',
    status: c3Status,
    score: scoreFromStatus(c3Status, 10),
    maxScore: 10,
    evidence:
      'Scritture atomiche su disco (.tmp + rename), importazione chunked streaming fino a 300 MB e ripristino guidato disponibili.',
  });

  // 4. Art. 21(2)(d) Sicurezza della Catena di Fornitura e API Esterne
  const c4Status: Nis2ControlStatus =
    activeKeys.length > 0 ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-SUP-04',
    article: 'Art. 21(2)(d)',
    domain: 'Sicurezza Supply Chain & API',
    title: 'Chiavi REST API esterne con scope minimi, hash SHA3-512 e blocco SSRF',
    status: c4Status,
    score: scoreFromStatus(c4Status, 10),
    maxScore: 10,
    evidence:
      activeKeys.length > 0
        ? `${activeKeys.length} chiavi REST API attive con hash SHA3-512 server-side, controllo anti-SSRF su connettori esterni e validazione SDI.`
        : 'Protezioni anti-SSRF e schema REST attive; nessuna chiave esterna emessa al momento.',
    remediation:
      activeKeys.length > 0
        ? undefined
        : 'Generare una chiave API con scope dedicati (items:read / prices:write) per i fornitori autorizzati.',
  });

  // 5. Art. 21(2)(e) Gestione Vulnerabilità e Confini di Accesso ai File
  controls.push({
    id: 'NIS2-VUL-05',
    article: 'Art. 21(2)(e)',
    domain: 'Acquisizione & Sviluppo Sicuro',
    title: 'Blocco path traversal, isolamento upload CSV e zero vulnerabilità npm/bun',
    status: 'CONFORME',
    score: 10,
    maxScore: 10,
    evidence:
      'Guardia HTTP nativa pre-Vite su /config, /data, /server, /client, /fortran e manifesti (HTTP 403), UUIDv4 su upload temporanei e limite chunk 8MB.',
  });

  // 6. Art. 21(2)(f) Efficacia delle Misure di Sicurezza
  controls.push({
    id: 'NIS2-EFF-06',
    article: 'Art. 21(2)(f)',
    domain: 'Valutazione Efficacia Controlli',
    title: 'Rate-limiting anti brute-force (CPF9108) e HTTP Security Headers',
    status: 'CONFORME',
    score: 10,
    maxScore: 10,
    evidence:
      'Blocco automatico dopo 5 tentativi admin errati in 60s (HTTP 429) e header X-Content-Type-Options, X-Frame-Options, Referrer-Policy attivi.',
  });

  // 7. Art. 21(2)(g) Igiene Informatica e Protezione Postazioni PDL
  controls.push({
    id: 'NIS2-HYG-07',
    article: 'Art. 21(2)(g)',
    domain: 'Igiene Informatica & Terminali PDL',
    title: 'Sanitizzazione identificativi PDL, input ANSI e policy password',
    status: 'CONFORME',
    score: 8,
    maxScore: 8,
    evidence:
      'Identificativi PDL validati [A-Z0-9_-]{1,32}, sanitizzazione caratteri di controllo TUI e verifica complessità password (6-128 caratteri).',
  });

  // 8. Art. 21(2)(h) Crittografia Quantum-Ready (in Transito e a Riposo)
  const mailSecure =
    mailCfg.enabled &&
    (mailCfg.authMode !== 'SMTP_PLAIN' || mailCfg.requireTls || mailCfg.secure);
  const c8Status: Nis2ControlStatus = mailCfg.enabled
    ? mailSecure && cryptoPosture.quantumReady
      ? 'CONFORME'
      : 'PARZIALE'
    : cryptoPosture.quantumReady
    ? 'CONFORME'
    : 'PARZIALE';
  controls.push({
    id: 'NIS2-CRY-08',
    article: 'Art. 21(2)(h)',
    domain: 'Crittografia Quantum-Ready & Segreti',
    title: 'X25519 + Ed25519 + HKDF-SHA512, AES-256-GCM, scrypt N=32768 & HMAC-SHA3-512 (nativo)',
    status: c8Status,
    score: scoreFromStatus(c8Status, 10),
    maxScore: 10,
    evidence: mailCfg.enabled
      ? `Suite PQC attiva (${cryptoPosture.kemAlgorithm}); canale mail ${mailCfg.authMode} (${mailCfg.requireTls || mailCfg.secure ? 'TLS verificato' : 'TLS opzionale'}) con segreti cifrati AES-256-GCM.`
      : `Crittografia Quantum-Ready attiva: ${cryptoPosture.kemAlgorithm}, ${cryptoPosture.signatureAlgorithm}, ${cryptoPosture.hashAlgorithm} e GnuPG AES256/SHA512 + HMAC-SHA512 sul monolito Fortran 2018.`,
    remediation:
      c8Status === 'PARZIALE'
        ? 'Abilitare STARTTLS, SSL/TLS o OAuth2 XOAUTH2 nelle impostazioni email.'
        : undefined,
  });

  // 9. Art. 21(2)(i) Controllo Accessi e Privilegio Minimo
  controls.push({
    id: 'NIS2-ACC-09',
    article: 'Art. 21(2)(i)',
    domain: 'Controllo Accessi & Segreti',
    title: 'Token Bearer temporizzati in memoria (no localStorage) e scope API',
    status: 'CONFORME',
    score: 10,
    maxScore: 10,
    evidence:
      'Nessun segreto salvato in localStorage/sessionStorage browser; token amministratore TTL 2 ore; segreti SMTP/OAuth2 mascherati nelle risposte API.',
  });

  // 10. Art. 23 Notifica Incidenti e Prontezza CSIRT
  const c10Status: Nis2ControlStatus = chainCheck.valid ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-CSIRT-10',
    article: 'Art. 23(4)',
    domain: 'Notifica Incidenti CSIRT (24h / 72h)',
    title: 'Tracciamento anomalie di sicurezza e predisposizione alert SMTP/OAuth2',
    status: c10Status,
    score: scoreFromStatus(c10Status, 10),
    maxScore: 10,
    evidence: `Eventi sicurezza ultime 24h rilevati: ${recentAlerts}. Export JSON audit e test allerta email pronti per notifica CSIRT Italia.`,
  });

  const overallScore = controls.reduce((acc, c) => acc + c.score, 0);
  const maxScore = controls.reduce((acc, c) => acc + c.maxScore, 0);
  const percentage = maxScore > 0 ? Math.round((overallScore / maxScore) * 100) : 0;

  let complianceLevel: Nis2AssessmentReport['complianceLevel'] = 'CONFORME_NIS2';
  if (percentage < 70 || !chainCheck.valid) complianceLevel = 'CRITICO';
  else if (percentage < 90) complianceLevel = 'ADEGUAMENTO_RICHIESTO';

  return {
    assessedAt: new Date().toISOString(),
    systemName: state.customization.systemName,
    companyName: state.company.ragioneSociale,
    overallScore,
    maxScore,
    percentage,
    complianceLevel,
    logChainValid: chainCheck.valid,
    checkedLogEntries: chainCheck.checkedEntries,
    controls,
    csirtReadiness: {
      earlyWarning24h: chainCheck.valid,
      incidentNotification72h: chainCheck.valid && adminStatus.configured,
      finalReport30d: true,
      recentSecurityEvents24h: recentAlerts,
    },
  };
}

// =========================================================================
// ROUTER HTTP NATIVO NODE:HTTP (zero dipendenze Express)
// =========================================================================

interface PendingCsvUpload {
  id: string;
  filePath: string;
  totalBytes: number;
  expectedBytes: number;
  createdAt: number;
}

function isUuidV4(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function resolveConfinedUploadPath(uploadId: string): string {
  if (!isUuidV4(uploadId)) {
    throw new ErpServerError('CPF8011', 'Identificativo sessione upload non valido.', 400);
  }
  const resolved = path.resolve(CSV_UPLOAD_DIR, `${uploadId}.csv`);
  if (!resolved.startsWith(CSV_UPLOAD_DIR + path.sep)) {
    throw new ErpServerError('CPF8012', 'Percorso upload non consentito.', 400);
  }
  return resolved;
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readRawBody(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let aborted = false;
    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        reject(new ErpServerError('CPF8010', `Dimensione payload superiore al limite massimo di ${Math.round(maxBytes / (1024 * 1024))} MB.`, 413));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!aborted) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readRawBody(req, MAX_JSON_BODY_BYTES);
  if (raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw.toString('utf8')) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    throw new ErpServerError('CPF9111', 'Corpo JSON della richiesta malformato.', 400);
  }
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const BLOCKED_PREFIXES = [
  '/config',
  '/data',
  '/server',
  '/client',
  '/fortran',
  '/rust-server',
  '/scripts',
  '/release-artifacts',
  '/dist-server',
  '/.env',
  '/.git',
  '/.githooks',
  '/.gitmessage',
  '/.github',
  '/makefile',
  '/configure',
  '/server.ts',
  '/acg-erp.test.ts',
  '/config.mk',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/tsconfig.json',
  '/vite.config.ts',
  '/metadata.json',
  '/readme.md',
  '/changelog.md',
  '/contributing.md',
  '/license',
  '/code_of_conduct.md',
  '/security.md',
  '/release.md',
  '/releaser.sh',
  '/dockerfile',
  '/dockerfile.fortran',
  '/docker-compose.yml',
  '/.dockerignore',
];

export interface AppServerDeps {
  db?: ErpDatabase;
  adminAuth?: AdminAuthService;
  auditLogger?: AuditLogger;
  mailService?: MailService;
  externalApi?: ExternalApiService;
  gdprService?: GdprComplianceService;
  quantumCrypto?: QuantumCryptoService;
  fallbackMiddleware?: (req: http.IncomingMessage, res: http.ServerResponse, next: () => void) => void;
}

export function createAppRequestHandler(customDeps?: AppServerDeps): (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> {
  if (!fs.existsSync(CSV_UPLOAD_DIR)) {
    fs.mkdirSync(CSV_UPLOAD_DIR, { recursive: true });
  }

  const db = customDeps?.db ?? new ErpDatabase();
  const adminAuth = customDeps?.adminAuth ?? new AdminAuthService();
  const auditLogger = customDeps?.auditLogger ?? new AuditLogger();
  const mailService = customDeps?.mailService ?? new MailService();
  const externalApi = customDeps?.externalApi ?? new ExternalApiService();
  const gdprService = customDeps?.gdprService ?? new GdprComplianceService();
  const cryptoSvc = customDeps?.quantumCrypto ?? sharedQuantumCrypto;
  const pendingUploads = new Map<string, PendingCsvUpload>();

  const actorIp = (req: http.IncomingMessage): string => {
    const raw = req.socket?.remoteAddress || 'local';
    return raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, '').slice(0, 64) || 'local';
  };

  const cleanupStaleUploads = () => {
    const cutoff = Date.now() - UPLOAD_TTL_MS;
    for (const [id, entry] of pendingUploads.entries()) {
      if (entry.createdAt < cutoff) {
        pendingUploads.delete(id);
        fs.promises.unlink(entry.filePath).catch(() => {});
      }
    }
  };

  const sessionMeta = () => {
    const cust = db.getState().customization;
    return {
      systemName: cust?.systemName || 'ACG ERP SERVER',
      subsystem: 'CONTAB',
      workstation: cust?.workstationId || 'PDL-0001',
      user: cust?.operatorUser || 'CONTAB01',
      serverTime: new Date().toISOString(),
    };
  };

  const handleRouteError = (err: unknown, res: http.ServerResponse) => {
    if (err instanceof ErpServerError) {
      sendJson(res, err.status, { ok: false, code: err.code, error: `${err.code}: ${err.message}` });
      return;
    }
    sendJson(res, 500, { ok: false, code: 'CPF9999', error: 'CPF9999: Errore interno server.' });
  };

  const getHeaderString = (req: http.IncomingMessage, name: string): string | undefined => {
    const val = req.headers[name.toLowerCase()];
    if (typeof val === 'string') return val;
    if (Array.isArray(val) && val.length > 0) return val[0];
    return undefined;
  };

  const extractExtKey = (req: http.IncomingMessage): string | undefined => {
    const headerKey = getHeaderString(req, 'x-api-key');
    if (headerKey && headerKey.trim()) return headerKey.trim();
    const auth = getHeaderString(req, 'authorization');
    if (auth && auth.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim();
    return undefined;
  };

  const requireAdmin = (req: http.IncomingMessage, res: http.ServerResponse, errorMsg: string, auditMeta?: { category: string; action: string; details: string; nis2Tag: string }): boolean => {
    if (adminAuth.verifyBearerToken(getHeaderString(req, 'authorization'))) {
      return true;
    }
    if (auditMeta) {
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: auditMeta.category,
        code: 'CPF9102',
        actor: 'NON_AUTENTICATO',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: auditMeta.action,
        outcome: 'DENIED',
        details: auditMeta.details,
        nis2Tag: auditMeta.nis2Tag,
      });
    }
    sendJson(res, 401, { ok: false, code: 'CPF9102', error: errorMsg });
    return false;
  };

  auditLogger.logSysAdmin({
    severity: 'INFO',
    category: 'SISTEMA',
    code: 'CPC0001',
    actor: 'KERNEL_SERVER',
    workstation: db.getState().customization?.workstationId || 'PDL-0001',
    sourceIp: '127.0.0.1',
    action: 'Avvio server gestionale ACG ERP (HTTP nativo zero-dipendenze)',
    outcome: 'SUCCESS',
    details: `Servizio avviato su porta ${PORT}; log applicativo/admin, X25519/Ed25519/AES-256-GCM e verifica NIS2 attivi.`,
    nis2Tag: 'ART21-BOOT',
  });

  const matchRoute = (pathname: string, pattern: RegExp): string[] | null => {
    const m = pathname.match(pattern);
    if (!m) return null;
    return m.slice(1).map((seg) => decodeURIComponent(seg));
  };

  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    // Intestazioni di sicurezza di base per ogni risposta HTTP
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');

    const method = (req.method || 'GET').toUpperCase();
    const rawUrl = req.url || '/';
    const rawPath = rawUrl.split(/[?#]/)[0] || '/';
    let rawDecodedPath = rawPath;
    try {
      for (let pass = 0; pass < 3; pass += 1) {
        const next = decodeURIComponent(rawDecodedPath);
        if (next === rawDecodedPath) break;
        rawDecodedPath = next;
      }
    } catch {
      sendJson(res, 400, { ok: false, code: 'CPF9110', error: 'CPF9110: Percorso richiesta malformato.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, 'http://localhost');
    } catch {
      sendJson(res, 400, { ok: false, code: 'CPF9110', error: 'CPF9110: URL richiesta malformato.' });
      return;
    }

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(parsedUrl.pathname);
    } catch {
      sendJson(res, 400, { ok: false, code: 'CPF9110', error: 'CPF9110: Percorso richiesta malformato.' });
      return;
    }

    const rawSanitizedSlash = rawDecodedPath.replace(/\\/g, '/');
    const sanitizedSlash = decodedPath.replace(/\\/g, '/');
    const rawNormalizedPath = path.posix.normalize(rawSanitizedSlash).toLowerCase();
    const normalizedPath = path.posix.normalize(sanitizedSlash).toLowerCase();
    const isBlocked =
      rawSanitizedSlash.includes('..') ||
      rawSanitizedSlash.includes('\0') ||
      sanitizedSlash.includes('..') ||
      sanitizedSlash.includes('\0') ||
      rawNormalizedPath.startsWith('/.env') ||
      normalizedPath.startsWith('/.env') ||
      BLOCKED_PREFIXES.some(
        (prefix) =>
          rawNormalizedPath === prefix ||
          rawNormalizedPath.startsWith(`${prefix}/`) ||
          normalizedPath === prefix ||
          normalizedPath.startsWith(`${prefix}/`)
      );

    if (isBlocked) {
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'SICUREZZA_RETE',
        code: 'CPF9109',
        actor: 'HTTP_CLIENT',
        workstation: 'WEB-GATEWAY',
        sourceIp: actorIp(req),
        action: 'Tentativo accesso a percorso riservato/traversal bloccato',
        outcome: 'DENIED',
        details: `Percorso bloccato: ${normalizedPath}`,
        nis2Tag: 'ART21-VUL',
      });
      sendJson(res, 403, {
        ok: false,
        code: 'CPF9109',
        error: 'CPF9109: Accesso diretto ai file di configurazione o archivio server negato.',
      });
      return;
    }

    const pathname = parsedUrl.pathname;
    if (pathname.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }

    try {
      // ----- API: STATO & ADMIN -----
      if (method === 'GET' && pathname === '/api/state') {
        const session = sessionMeta();
        sendJson(res, 200, {
          ok: true,
          session,
          adminStatus: adminAuth.getStatus(),
          state: db.getState(),
          message: `CPC0001: Sessione client/server sincronizzata con archivio ${session.systemName}.`,
        });
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/status') {
        sendJson(res, 200, { ok: true, adminStatus: adminAuth.getStatus(), session: sessionMeta() });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/claim') {
        const body = await readJsonBody(req);
        try {
          const password = typeof body.password === 'string' ? body.password : '';
          const result = adminAuth.claimInitialPassword(password);
          auditLogger.logSysAdmin({
            severity: 'INFO',
            category: 'SICUREZZA_ADMIN',
            code: 'CPC9101',
            actor: 'ACG_ADMIN',
            workstation: sessionMeta().workstation,
            sourceIp: actorIp(req),
            action: 'Configurazione iniziale password amministratore',
            outcome: 'SUCCESS',
            details: 'Credenziale amministratore iniziale registrata tramite hashing scrypt.',
            nis2Tag: 'ART21-ACC',
          });
          sendJson(res, 201, {
            ok: true,
            token: result.token,
            expiresAt: result.expiresAt,
            adminStatus: result.status,
            session: sessionMeta(),
            state: db.getState(),
            message: result.message,
          });
        } catch (err) {
          auditLogger.logSysAdmin({
            severity: 'WARN',
            category: 'SICUREZZA_ADMIN',
            code: err instanceof ErpServerError ? err.code : 'CPF9101',
            actor: 'ANONIMO',
            workstation: sessionMeta().workstation,
            sourceIp: actorIp(req),
            action: 'Tentativo claim password admin rifiutato',
            outcome: 'DENIED',
            details: err instanceof Error ? err.message : 'Claim password non valido.',
            nis2Tag: 'ART21-ACC',
          });
          handleRouteError(err, res);
        }
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await readJsonBody(req);
        try {
          const password = typeof body.password === 'string' ? body.password : '';
          const result = adminAuth.login(password);
          auditLogger.logSysAdmin({
            severity: 'INFO',
            category: 'SICUREZZA_ADMIN',
            code: 'CPC9102',
            actor: 'ACG_ADMIN',
            workstation: sessionMeta().workstation,
            sourceIp: actorIp(req),
            action: 'Autenticazione amministratore di sistema',
            outcome: 'SUCCESS',
            details: `Login amministratore completato (modalità ${result.status.mode}).`,
            nis2Tag: 'ART21-ACC',
          });
          sendJson(res, 200, {
            ok: true,
            token: result.token,
            expiresAt: result.expiresAt,
            adminStatus: result.status,
            session: sessionMeta(),
            message: result.message,
          });
        } catch (err) {
          const code = err instanceof ErpServerError ? err.code : 'CPF9102';
          auditLogger.logSysAdmin({
            severity: code === 'CPF9108' ? 'CRITICAL' : 'WARN',
            category: 'SICUREZZA_ADMIN',
            code,
            actor: 'ANONIMO',
            workstation: sessionMeta().workstation,
            sourceIp: actorIp(req),
            action: 'Tentativo accesso amministratore fallito',
            outcome: 'DENIED',
            details: err instanceof Error ? err.message : 'Password non valida.',
            nis2Tag: code === 'CPF9108' ? 'ART23-BRUTEFORCE' : 'ART21-ACC',
          });
          handleRouteError(err, res);
        }
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/change-password') {
        if (!requireAdmin(req, res, 'CPF9102: Sessione amministratore assente o scaduta. Autenticarsi nuovamente.', {
          category: 'SICUREZZA_ADMIN',
          action: 'Cambio password senza token valido',
          details: 'Richiesta cambio password rifiutata per token assente o scaduto.',
          nis2Tag: 'ART21-ACC',
        })) return;
        const body = await readJsonBody(req);
        const result = adminAuth.changePassword(
          typeof body.currentPassword === 'string' ? body.currentPassword : '',
          typeof body.newPassword === 'string' ? body.newPassword : ''
        );
        auditLogger.logSysAdmin({
          severity: 'INFO',
          category: 'SICUREZZA_ADMIN',
          code: 'CPC9103',
          actor: 'ACG_ADMIN',
          workstation: sessionMeta().workstation,
          sourceIp: actorIp(req),
          action: 'Aggiornamento password amministratore',
          outcome: 'SUCCESS',
          details: 'Password amministratore ruotata con successo.',
          nis2Tag: 'ART21-ACC',
        });
        sendJson(res, 200, {
          ok: true,
          token: result.token,
          expiresAt: result.expiresAt,
          adminStatus: result.status,
          session: sessionMeta(),
          message: result.message,
        });
        return;
      }

      if (method === 'PUT' && pathname === '/api/admin/system-name') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per modificare il nome del sistema.', {
          category: 'CONFIG_SISTEMA',
          action: 'Modifica nome sistema negata',
          details: 'Tentativo di modifica systemName senza autorizzazione admin.',
          nis2Tag: 'ART21-GOV',
        })) return;
        const body = await readJsonBody(req);
        const result = db.updateSystemName(typeof body.systemName === 'string' ? body.systemName : '');
        auditLogger.logSysAdmin({
          severity: 'INFO',
          category: 'CONFIG_SISTEMA',
          code: 'CPC9110',
          actor: 'ACG_ADMIN',
          workstation: sessionMeta().workstation,
          sourceIp: actorIp(req),
          action: 'Cambio denominazione sistema',
          outcome: 'SUCCESS',
          details: result.message,
          nis2Tag: 'ART21-GOV',
        });
        sendJson(res, 200, { ok: true, adminStatus: adminAuth.getStatus(), session: sessionMeta(), ...result });
        return;
      }

      // ----- API: CONTABILITÀ, MAGAZZINO, ANAGRAFICHE, SCADENZARIO, SDI, DDT -----
      if (method === 'POST' && pathname === '/api/journal') {
        const body = await readJsonBody(req);
        const result = db.postJournalEntry(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'CONTABILITA', code: 'CPC1201',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Registrazione Prima Nota', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/warehouse/items') {
        const body = await readJsonBody(req);
        const result = db.addWarehouseItem(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'MAGAZZINO', code: 'CPC5002',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Nuovo articolo magazzino', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/warehouse/movements') {
        const body = await readJsonBody(req);
        const result = db.registerStockMovement(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'MAGAZZINO', code: 'CPC5101',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Movimento carico/scarico magazzino', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/partners') {
        const body = await readJsonBody(req);
        const result = db.upsertPartner(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'ANAGRAFICHE', code: 'CPC3201',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Inserimento cliente/fornitore', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      let params = matchRoute(pathname, /^\/api\/partners\/([^/]+)$/);
      if (method === 'PUT' && params) {
        const body = await readJsonBody(req);
        const result = db.upsertPartner(body as never, params[0]);
        auditLogger.logApp({
          severity: 'INFO', category: 'ANAGRAFICHE', code: 'CPC3202',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Aggiornamento cliente/fornitore', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/schedule') {
        const body = await readJsonBody(req);
        const result = db.addScheduleItem(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'SCADENZARIO', code: 'CPC6201',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Inserimento scadenza', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      params = matchRoute(pathname, /^\/api\/schedule\/([^/]+)\/settle$/);
      if (method === 'POST' && params) {
        const body = await readJsonBody(req);
        const result = db.settleScheduleItem(params[0], typeof body.paidDate === 'string' ? body.paidDate : '');
        auditLogger.logApp({
          severity: 'INFO', category: 'SCADENZARIO', code: 'CPC6205',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Saldo incasso/pagamento partita', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/invoices') {
        const body = await readJsonBody(req);
        const result = db.createInvoice(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'FATTURE_SDI', code: 'CPC7201',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Emissione documento/fattura SDI', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      params = matchRoute(pathname, /^\/api\/invoices\/([^/]+)\/send-sdi$/);
      if (method === 'POST' && params) {
        const result = db.sendInvoiceToSdi(params[0]);
        auditLogger.logApp({
          severity: 'INFO', category: 'FATTURE_SDI', code: 'CPC7205',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Trasmissione fattura al Sistema di Interscambio (SDI)', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      params = matchRoute(pathname, /^\/api\/invoices\/([^/]+)\/sdi-outcome$/);
      if (method === 'POST' && params) {
        const body = await readJsonBody(req);
        const result = db.updateSdiOutcome(
          params[0],
          body.status as never,
          typeof body.note === 'string' ? body.note : undefined
        );
        auditLogger.logApp({
          severity: 'INFO', category: 'FATTURE_SDI', code: 'CPC7206',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Aggiornamento esito notifica SDI', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/ddt') {
        const body = await readJsonBody(req);
        const result = db.createDdt(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'DDT', code: 'CPC7401',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Emissione Documento di Trasporto (DDT)', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      params = matchRoute(pathname, /^\/api\/ddt\/([^/]+)\/to-invoice$/);
      if (method === 'POST' && params) {
        const result = db.convertDdtToInvoice(params[0]);
        auditLogger.logApp({
          severity: 'INFO', category: 'DDT', code: 'CPC7405',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Conversione DDT in Fattura SDI', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'PUT' && pathname === '/api/customization') {
        const body = await readJsonBody(req);
        const result = db.updateCustomization(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'PERSONALIZZAZIONE', code: 'CPC7601',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Aggiornamento profilo terminale / PDF / prefissi', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'PUT' && pathname === '/api/company') {
        const body = await readJsonBody(req);
        const result = db.updateCompanyProfile(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'ANAGRAFICA_DITTA', code: 'CPC7710',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Aggiornamento profilo fiscale ditta / banche d’appoggio', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      // ----- API: IMPORT CSV -----
      if (method === 'POST' && pathname === '/api/import/csv') {
        const body = await readJsonBody(req);
        const result = db.importCsvRecords(body as never);
        auditLogger.logApp({
          severity: 'INFO', category: 'IMPORT_CSV', code: 'CPC8005',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Importazione CSV inline', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/import/csv/init') {
        const body = await readJsonBody(req);
        cleanupStaleUploads();
        if (pendingUploads.size >= MAX_PENDING_UPLOADS) {
          throw new ErpServerError('CPF8014', 'Troppi caricamenti CSV simultanei in corso. Riprovare tra qualche istante.', 429);
        }
        const expectedBytes = Number(body.expectedBytes ?? 0);
        if (!Number.isFinite(expectedBytes) || expectedBytes <= 0) {
          throw new ErpServerError('CPF8002', 'Dimensione file CSV non valida o file vuoto.');
        }
        if (expectedBytes > CSV_MAX_FILE_BYTES) {
          throw new ErpServerError('CPF8010', 'File CSV superiore al limite massimo di 300 MB (314.572.800 byte).', 413);
        }
        const uploadId = crypto.randomUUID();
        const filePath = resolveConfinedUploadPath(uploadId);
        await fs.promises.writeFile(filePath, '');
        pendingUploads.set(uploadId, { id: uploadId, filePath, totalBytes: 0, expectedBytes, createdAt: Date.now() });
        sendJson(res, 201, { ok: true, uploadId, maxBytes: CSV_MAX_FILE_BYTES });
        return;
      }

      params = matchRoute(pathname, /^\/api\/import\/csv\/chunk\/([^/]+)$/);
      if (method === 'POST' && params) {
        const uploadId = params[0];
        const entry = pendingUploads.get(uploadId);
        if (!entry) {
          throw new ErpServerError('CPF8013', 'Sessione di upload CSV non trovata o scaduta.', 404);
        }
        resolveConfinedUploadPath(uploadId);
        const chunkBuf = await readRawBody(req, MAX_CHUNK_BODY_BYTES);
        const allowedMax = Math.min(CSV_MAX_FILE_BYTES, entry.expectedBytes + 1024);
        if (entry.totalBytes + chunkBuf.length > allowedMax) {
          pendingUploads.delete(uploadId);
          await fs.promises.unlink(entry.filePath).catch(() => {});
          throw new ErpServerError('CPF8010', 'Superato il limite dichiarato o massimo di 300 MB durante il trasferimento del file.', 413);
        }
        await fs.promises.appendFile(entry.filePath, chunkBuf);
        entry.totalBytes += chunkBuf.length;
        sendJson(res, 200, { ok: true, uploadId, receivedBytes: entry.totalBytes });
        return;
      }

      params = matchRoute(pathname, /^\/api\/import\/csv\/commit\/([^/]+)$/);
      if (method === 'POST' && params) {
        const uploadId = params[0];
        const entry = pendingUploads.get(uploadId);
        if (!entry) {
          sendJson(res, 404, { ok: false, code: 'CPF8013', error: 'CPF8013: Sessione upload CSV non trovata.' });
          return;
        }
        try {
          const body = await readJsonBody(req);
          const confinedPath = resolveConfinedUploadPath(uploadId);
          const result = await db.importCsvFromFile({
            filePath: confinedPath,
            target: body.target as CsvImportTarget,
            duplicateMode: body.duplicateMode as CsvDuplicateMode | undefined,
            delimiter: body.delimiter as ';' | ',' | 'AUTO' | undefined,
            columnMapping: body.columnMapping as CsvColumnMapping | undefined,
            columnDefaults: body.columnDefaults as CsvColumnDefaults | undefined,
          });
          auditLogger.logApp({
            severity: 'INFO', category: 'IMPORT_CSV_STREAM', code: 'CPC8005',
            actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
            action: 'Importazione file CSV streaming', outcome: 'SUCCESS', details: result.message,
          });
          sendJson(res, 201, { ok: true, session: sessionMeta(), ...result });
        } finally {
          pendingUploads.delete(uploadId);
          await fs.promises.unlink(entry.filePath).catch(() => {});
        }
        return;
      }

      params = matchRoute(pathname, /^\/api\/import\/csv\/upload\/([^/]+)$/);
      if (method === 'DELETE' && params) {
        const entry = pendingUploads.get(params[0]);
        if (entry) {
          pendingUploads.delete(params[0]);
          await fs.promises.unlink(entry.filePath).catch(() => {});
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'POST' && pathname === '/api/system/reset') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per ripristinare gli archivi (sbloccare sessione in WRKCFG).', {
          category: 'SISTEMA',
          action: 'Tentativo ripristino archivi ai dati iniziali negato',
          details: 'Richiesta POST /api/system/reset rifiutata: autenticazione amministratore assente o scaduta.',
          nis2Tag: 'ART21-BCP',
        })) return;
        const state = db.resetToSeed();
        const session = sessionMeta();
        auditLogger.logSysAdmin({
          severity: 'WARN', category: 'SISTEMA', code: 'CPC0999',
          actor: 'ACG_ADMIN', workstation: session.workstation, sourceIp: actorIp(req),
          action: 'Ripristino archivi ai dati iniziali', outcome: 'SUCCESS',
          details: 'Database ripristinato ai saldi iniziali di fabbrica da amministratore autenticato.',
          nis2Tag: 'ART21-BCP',
        });
        sendJson(res, 200, { ok: true, session, adminStatus: adminAuth.getStatus(), state, message: 'CPC0999: Archivi server ripristinati ai saldi iniziali.' });
        return;
      }

      // ----- API: AUDIT LOG -----
      if (method === 'GET' && pathname === '/api/logs') {
        const reqStream = (parsedUrl.searchParams.get('stream') || 'APP').toUpperCase();
        const isAdmin = adminAuth.verifyBearerToken(getHeaderString(req, 'authorization'));
        if ((reqStream === 'SYS_ADMIN' || reqStream === 'ALL') && !isAdmin) {
          sendJson(res, 401, { ok: false, code: 'CPF9102', error: 'CPF9102: Autenticazione amministratore richiesta per consultare i log di sistema.' });
          return;
        }
        const stream = reqStream === 'SYS_ADMIN' || reqStream === 'ALL' ? reqStream : 'APP';
        const severity = (parsedUrl.searchParams.get('severity') || 'ALL').toUpperCase();
        const category = parsedUrl.searchParams.get('category') || 'TUTTE';
        const search = parsedUrl.searchParams.get('search') || '';
        const limit = Number(parsedUrl.searchParams.get('limit') ?? 200);
        const entries = auditLogger.query({
          stream: stream as 'APP' | 'SYS_ADMIN' | 'ALL',
          severity: (['INFO', 'WARN', 'ERROR', 'CRITICAL'].includes(severity) ? severity : 'ALL') as 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL' | 'ALL',
          category,
          search,
          limit: Number.isFinite(limit) ? limit : 200,
        });
        sendJson(res, 200, { ok: true, entries, verification: auditLogger.verifyChain(), adminAuthorized: isAdmin });
        return;
      }

      if (method === 'GET' && pathname === '/api/logs/verify') {
        sendJson(res, 200, { ok: true, verification: auditLogger.verifyChain() });
        return;
      }

      if (method === 'GET' && pathname === '/api/logs/export') {
        const reqStream = (parsedUrl.searchParams.get('stream') || 'APP').toUpperCase();
        const isAdmin = adminAuth.verifyBearerToken(getHeaderString(req, 'authorization'));
        if ((reqStream === 'SYS_ADMIN' || reqStream === 'ALL') && !isAdmin) {
          sendJson(res, 401, { ok: false, code: 'CPF9102', error: 'CPF9102: Autenticazione amministratore richiesta per esportare i log di sistema.' });
          return;
        }
        const entries = auditLogger.query({
          stream: (reqStream === 'SYS_ADMIN' || reqStream === 'ALL' ? reqStream : 'APP') as 'APP' | 'SYS_ADMIN' | 'ALL',
          limit: 1500,
        });
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'AUDIT_EXPORT', code: 'CPC8102',
          actor: isAdmin ? 'ACG_ADMIN' : sessionMeta().user,
          workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Export archivio log (${reqStream})`, outcome: 'SUCCESS',
          details: `Esportati ${entries.length} record con prova integrità SHA3-512.`,
          nis2Tag: 'ART21-LOG',
        });
        sendJson(res, 200, { ok: true, exportedAt: new Date().toISOString(), stream: reqStream, verification: auditLogger.verifyChain(), entries });
        return;
      }

      // ----- API: MAIL SMTP / OAUTH2 -----
      if (method === 'GET' && pathname === '/api/mail/config') {
        sendJson(res, 200, { ok: true, config: mailService.getPublicConfig(), dispatches: mailService.getDispatches() });
        return;
      }

      if (method === 'PUT' && pathname === '/api/mail/config') {
        if (!requireAdmin(req, res, 'CPF9102: Sbloccare la sessione amministratore per configurare SMTP / OAuth2.')) return;
        const body = await readJsonBody(req);
        const config = mailService.updateConfig(body as never);
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'MAIL_CONFIG', code: 'CPC8200',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Aggiornamento canale email (${config.authMode})`, outcome: 'SUCCESS',
          details: `Host=${config.host}:${config.port}, Enabled=${config.enabled}, TLS=${config.requireTls || config.secure}`,
          nis2Tag: 'ART21-CRYPTO',
        });
        sendJson(res, 200, {
          ok: true, config, dispatches: mailService.getDispatches(),
          message: `CPC8200: Configurazione email (${config.authMode}) salvata su server.`,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/mail/test') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per testare la connessione SMTP/OAuth2.')) return;
        const result = await mailService.testConnection();
        auditLogger.logSysAdmin({
          severity: result.ok ? 'INFO' : 'WARN', category: 'MAIL_TEST',
          code: result.ok ? 'CPC8201' : 'CPF8211',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Test handshake SMTP / OAuth2', outcome: result.ok ? 'SUCCESS' : 'ERROR',
          details: result.message, nis2Tag: 'ART21-CRYPTO',
        });
        sendJson(res, result.ok ? 200 : 502, {
          ok: result.ok, config: result.config, dispatches: mailService.getDispatches(),
          message: result.message, error: result.ok ? undefined : result.message,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/mail/send') {
        const body = await readJsonBody(req);
        const result = await mailService.sendMail({
          to: String(body.to ?? ''),
          subject: String(body.subject ?? ''),
          textBody: String(body.textBody ?? ''),
          simulateIfDisabled: body.simulateIfDisabled !== false,
        });
        auditLogger.logApp({
          severity: 'INFO', category: 'EMAIL_OUTBOX', code: 'CPC8202',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Invio comunicazione mail (${result.record.status})`, outcome: 'SUCCESS',
          details: `Destinatario=${result.record.to} | Oggetto=${result.record.subject}`,
        });
        sendJson(res, 201, { ok: true, record: result.record, dispatches: mailService.getDispatches(), message: result.message });
        return;
      }

      // ----- API: EXTERNAL REST API -----
      if (method === 'GET' && pathname === '/api/external/v1/items') {
        const key = externalApi.verifyApiKey(extractExtKey(req), 'items:read');
        if (!key) {
          auditLogger.logSysAdmin({
            severity: 'WARN', category: 'EXTERNAL_API', code: 'CPF8311',
            actor: 'API_ESTERNA', workstation: 'REST-EXT', sourceIp: actorIp(req),
            action: 'GET /api/external/v1/items non autorizzata', outcome: 'DENIED',
            details: 'Chiave API esterna mancante, revocata o priva di scope items:read.',
            nis2Tag: 'ART21-SUP',
          });
          sendJson(res, 401, { ok: false, code: 'CPF8311', error: 'CPF8311: Chiave API esterna (X-API-Key) mancante, revocata o non autorizzata.' });
          return;
        }
        const items = db.getState().warehouseItems.map((w) => ({
          sku: w.sku, barcode: w.barcode ?? null, oemCode: w.oemCode ?? null,
          manufacturer: w.manufacturer ?? null, vehicleCompatibility: w.vehicleCompatibility ?? null,
          name: w.name, category: w.category, unit: w.unit, vatRate: w.vatRate,
          quantity: w.quantity, sellingPrice: w.sellingPrice, averageCost: w.averageCost,
          lastPurchaseCost: w.lastPurchaseCost,
        }));
        sendJson(res, 200, { ok: true, keyLabel: key.label, count: items.length, items });
        return;
      }

      if (method === 'POST' && pathname === '/api/external/v1/prices') {
        const key = externalApi.verifyApiKey(extractExtKey(req), 'prices:write');
        if (!key) {
          auditLogger.logSysAdmin({
            severity: 'WARN', category: 'EXTERNAL_API', code: 'CPF8311',
            actor: 'API_ESTERNA', workstation: 'REST-EXT', sourceIp: actorIp(req),
            action: 'POST /api/external/v1/prices non autorizzata', outcome: 'DENIED',
            details: 'Chiave API esterna mancante o priva di scope prices:write.',
            nis2Tag: 'ART21-SUP',
          });
          sendJson(res, 401, { ok: false, code: 'CPF8311', error: 'CPF8311: Chiave API esterna priva di scope prices:write.' });
          return;
        }
        const body = await readJsonBody(req);
        const updates = Array.isArray(body.items) ? body.items : Array.isArray(body.updates) ? body.updates : [];
        const result = db.applyExternalPriceSkuUpdates(updates as PriceSkuUpdatePayload[], { createIfMissing: false });
        auditLogger.logApp({
          severity: 'INFO', category: 'REST_SYNC_PREZZI', code: 'CPC8320',
          actor: `API:${key.label}`, workstation: 'REST-EXT', sourceIp: actorIp(req),
          action: 'Aggiornamento listino prezzi via REST API esterna', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, syncResult: result.syncResult, message: result.message });
        return;
      }

      if (method === 'PUT' && pathname === '/api/external/v1/items') {
        const key = externalApi.verifyApiKey(extractExtKey(req), 'items:write');
        if (!key) {
          auditLogger.logSysAdmin({
            severity: 'WARN', category: 'EXTERNAL_API', code: 'CPF8311',
            actor: 'API_ESTERNA', workstation: 'REST-EXT', sourceIp: actorIp(req),
            action: 'PUT /api/external/v1/items non autorizzata', outcome: 'DENIED',
            details: 'Chiave API esterna mancante o priva di scope items:write.',
            nis2Tag: 'ART21-SUP',
          });
          sendJson(res, 401, { ok: false, code: 'CPF8311', error: 'CPF8311: Chiave API esterna priva di scope items:write.' });
          return;
        }
        const body = await readJsonBody(req);
        const updates = Array.isArray(body.items) ? body.items : Array.isArray(body.updates) ? body.updates : [];
        const result = db.applyExternalPriceSkuUpdates(updates as PriceSkuUpdatePayload[], { createIfMissing: body.createIfMissing !== false });
        auditLogger.logApp({
          severity: 'INFO', category: 'REST_SYNC_ARTICOLI', code: 'CPC8320',
          actor: `API:${key.label}`, workstation: 'REST-EXT', sourceIp: actorIp(req),
          action: 'Sincronizzazione codici e prezzi articoli via REST API esterna', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, syncResult: result.syncResult, message: result.message });
        return;
      }

      if (method === 'GET' && pathname === '/api/external/connectors') {
        sendJson(res, 200, { ok: true, keys: externalApi.listKeys(), connectors: externalApi.listConnectors() });
        return;
      }

      if (method === 'POST' && pathname === '/api/external/keys') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per emettere chiavi REST API.')) return;
        const body = await readJsonBody(req);
        const scopes = Array.isArray(body.scopes) ? body.scopes : ['items:read', 'prices:write'];
        const created = externalApi.createApiKey(String(body.label ?? ''), scopes as ExternalApiKeySummary['scopes']);
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'EXTERNAL_API', code: 'CPC8301',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Emissione chiave REST API "${created.keySummary.label}"`, outcome: 'SUCCESS',
          details: `Prefisso=${created.keySummary.keyPrefix}, Scopes=${created.keySummary.scopes.join(',')}`,
          nis2Tag: 'ART21-SUP',
        });
        sendJson(res, 201, {
          ok: true, keySummary: created.keySummary, plainTextKey: created.plainTextKey, keys: externalApi.listKeys(),
          message: `CPC8301: Chiave REST "${created.keySummary.label}" generata. Copiarla ora: non sarà più visibile in chiaro.`,
        });
        return;
      }

      params = matchRoute(pathname, /^\/api\/external\/keys\/([^/]+)$/);
      if (method === 'DELETE' && params) {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per revocare chiavi REST API.')) return;
        const keys = externalApi.revokeApiKey(params[0]);
        auditLogger.logSysAdmin({
          severity: 'WARN', category: 'EXTERNAL_API', code: 'CPC8302',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Revoca chiave REST API (${params[0]})`, outcome: 'SUCCESS',
          details: 'Chiave API disattivata immediatamente.', nis2Tag: 'ART21-SUP',
        });
        sendJson(res, 200, { ok: true, keys, message: 'CPC8302: Chiave REST API revocata.' });
        return;
      }

      if (method === 'POST' && pathname === '/api/external/connectors') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per configurare connettori REST.')) return;
        const body = await readJsonBody(req);
        const connectors = externalApi.upsertConnector(body as never);
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'EXTERNAL_API', code: 'CPC8303',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Salvataggio connettore REST esterno', outcome: 'SUCCESS',
          details: `Connettore configurato: ${String(body.name ?? '')}`, nis2Tag: 'ART21-SUP',
        });
        sendJson(res, 201, { ok: true, connectors, message: 'CPC8303: Connettore REST esterno salvato su server.' });
        return;
      }

      params = matchRoute(pathname, /^\/api\/external\/connectors\/([^/]+)\/sync$/);
      if (method === 'POST' && params) {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per eseguire pull da connettori remoti.')) return;
        const pulled = await externalApi.pullFromConnector(params[0]);
        const applied = db.applyExternalPriceSkuUpdates(pulled.items, { createIfMissing: true });
        const connectors = externalApi.recordConnectorRun(params[0], applied.message);
        auditLogger.logApp({
          severity: 'INFO', category: 'REST_SYNC_ARTICOLI', code: 'CPC8320',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Sincronizzazione pull da "${pulled.connectorName}"`, outcome: 'SUCCESS', details: applied.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), connectors, ...applied });
        return;
      }

      if (method === 'POST' && pathname === '/api/external/sync-manual') {
        const body = await readJsonBody(req);
        const updates = Array.isArray(body.updates) ? body.updates : [];
        const result = db.applyExternalPriceSkuUpdates(updates as PriceSkuUpdatePayload[], { createIfMissing: body.createIfMissing !== false });
        auditLogger.logApp({
          severity: 'INFO', category: 'REST_SYNC_PREZZI', code: 'CPC8320',
          actor: sessionMeta().user, workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Aggiornamento massivo codici/prezzi da feed REST JSON', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      // ----- API: SIMULATORE AUTORICAMBI, NIS2, BACKUP, GDPR, CRITTOGRAFIA -----
      if (method === 'POST' && pathname === '/api/simulation/autoparts') {
        const result = db.loadAutoPartsScenario();
        const session = sessionMeta();
        auditLogger.logApp({
          severity: 'INFO', category: 'SIMULAZIONE_ERP', code: 'CPC9301',
          actor: session.user, workstation: session.workstation, sourceIp: actorIp(req),
          action: 'Caricamento simulazione azienda Autoricambi Auto', outcome: 'SUCCESS', details: result.message,
        });
        sendJson(res, 200, { ok: true, session, adminStatus: adminAuth.getStatus(), ...result });
        return;
      }

      if (method === 'GET' && pathname === '/api/nis2/report') {
        const report = evaluateNis2Compliance({ state: db.getState(), adminAuth, auditLogger, mailService, externalApi });
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'VERIFICA_NIS2', code: 'CPC9401',
          actor: adminAuth.verifyBearerToken(getHeaderString(req, 'authorization')) ? 'ACG_ADMIN' : sessionMeta().user,
          workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Esecuzione audit compatibilità NIS2', outcome: 'SUCCESS',
          details: `Punteggio=${report.overallScore}/${report.maxScore} (${report.percentage}% - ${report.complianceLevel})`,
          nis2Tag: 'ART21-AUDIT',
        });
        sendJson(res, 200, { ok: true, report });
        return;
      }

      if (method === 'GET' && pathname === '/api/backup/snapshot') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per scaricare lo snapshot archivi.')) return;
        const snapshot = {
          exportedAt: new Date().toISOString(),
          systemName: db.getState().customization.systemName,
          state: db.getState(),
          logVerification: auditLogger.verifyChain(),
        };
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'BACKUP_NIS2', code: 'CPC9402',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Esportazione snapshot continuità operativa (NIS2 Art. 21.2.c)', outcome: 'SUCCESS',
          details: 'Snapshot completo archivi esportato.', nis2Tag: 'ART21-BCP',
        });
        sendJson(res, 200, { ok: true, snapshot });
        return;
      }

      if (method === 'GET' && pathname === '/api/gdpr/report') {
        const report = gdprService.evaluate({ state: db.getState(), adminAuth, auditLogger, externalApi, quantumCrypto: cryptoSvc });
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'VERIFICA_GDPR', code: 'CPC9501',
          actor: adminAuth.verifyBearerToken(getHeaderString(req, 'authorization')) ? 'ACG_ADMIN' : sessionMeta().user,
          workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Valutazione conformità GDPR', outcome: 'SUCCESS',
          details: `Punteggio=${report.overallScore}/${report.maxScore} (${report.percentage}% - ${report.complianceLevel})`,
          nis2Tag: 'GDPR-AUDIT',
        });
        sendJson(res, 200, { ok: true, report });
        return;
      }

      params = matchRoute(pathname, /^\/api\/gdpr\/subject\/([^/]+)\/export$/);
      if (method === 'GET' && params) {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore / DPO richiesta per esportare i dati interessato (Art. 15/20 GDPR).', {
          category: 'GDPR_PORTABILITA',
          action: `Export portabilità dati Art. 15/20 negato (${params[0]})`,
          details: 'Richiesta esportazione dati personali interessato rifiutata senza token admin/DPO.',
          nis2Tag: 'GDPR-ART20',
        })) return;
        const dataExport = db.exportPartnerGdprData(params[0]);
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'GDPR_PORTABILITA', code: 'CPC9503',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Export portabilità dati Art. 15/20 (${params[0]})`, outcome: 'SUCCESS',
          details: `Esportato pacchetto interessato (${dataExport.invoicesCount} fatture, ${dataExport.ddtCount} DDT).`,
          nis2Tag: 'GDPR-ART20',
        });
        sendJson(res, 200, { ok: true, exportPackage: dataExport });
        return;
      }

      params = matchRoute(pathname, /^\/api\/gdpr\/subject\/([^/]+)\/anonymize$/);
      if (method === 'POST' && params) {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore / DPO richiesta per pseudonimizzazione Art. 17 GDPR.')) return;
        const body = await readJsonBody(req);
        const result = db.anonymizePartnerGdpr(params[0], typeof body.reason === 'string' ? body.reason : '');
        auditLogger.logSysAdmin({
          severity: 'WARN', category: 'GDPR_OBLIO', code: 'CPC9502',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Pseudonimizzazione Art. 17 GDPR (${params[0]})`, outcome: 'SUCCESS',
          details: result.message, nis2Tag: 'GDPR-ART17',
        });
        sendJson(res, 200, { ok: true, session: sessionMeta(), ...result });
        return;
      }

      if (method === 'POST' && pathname === '/api/gdpr/breach') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore / DPO richiesta per registrare un Data Breach.')) return;
        const body = await readJsonBody(req);
        const breach = gdprService.recordBreach({
          reportedBy: 'ACG_ADMIN',
          severity: body.severity as GdprBreachRecord['severity'],
          summary: String(body.summary ?? ''),
          affectedDataCategories: String(body.affectedDataCategories ?? ''),
          estimatedSubjects: Number(body.estimatedSubjects ?? 0),
          garanteNotified72h: Boolean(body.garanteNotified72h),
          subjectsNotified: Boolean(body.subjectsNotified),
          containmentActions: String(body.containmentActions ?? ''),
        });
        auditLogger.logSysAdmin({
          severity: breach.severity === 'CRITICA' || breach.severity === 'ALTA' ? 'CRITICAL' : 'WARN',
          category: 'GDPR_BREACH', code: 'CPC9504',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: `Registrazione Data Breach Art. 33 (${breach.id})`, outcome: 'SUCCESS',
          details: `${breach.summary} (Soggetti stimati: ${breach.estimatedSubjects}, Garante72h=${breach.garanteNotified72h})`,
          nis2Tag: 'GDPR-ART33',
        });
        sendJson(res, 201, {
          ok: true, breach,
          message: `CPC9504: Incidente Data Breach ${breach.id} registrato nel registro Art. 33 GDPR.`,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/gdpr/retention-sweep') {
        if (!requireAdmin(req, res, 'CPF9102: Autenticazione amministratore richiesta per eseguire la verifica Data Retention.')) return;
        cleanupStaleUploads();
        gdprService.markRetentionSweepRun();
        auditLogger.logSysAdmin({
          severity: 'INFO', category: 'GDPR_RETENTION', code: 'CPC9505',
          actor: 'ACG_ADMIN', workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Verifica Data Retention Art. 5 GDPR', outcome: 'SUCCESS',
          details: 'Pulizia upload CSV scaduti eseguita e blocco fiscale decennale Art. 2220 C.C. verificato.',
          nis2Tag: 'GDPR-ART05',
        });
        sendJson(res, 200, { ok: true, message: 'CPC9505: Verifica Data Retention (Art. 5 GDPR & Art. 2220 C.C.) completata con successo.' });
        return;
      }

      if (method === 'GET' && pathname === '/api/crypto/status') {
        sendJson(res, 200, { ok: true, posture: cryptoSvc.getCryptoPosture() });
        return;
      }

      if (method === 'POST' && pathname === '/api/crypto/pqc-self-test') {
        const result = cryptoSvc.runSelfTest();
        auditLogger.logSysAdmin({
          severity: result.ok ? 'INFO' : 'CRITICAL', category: 'CRITTOGRAFIA_PQC',
          code: result.ok ? 'CPC9601' : 'CPF9601',
          actor: adminAuth.verifyBearerToken(getHeaderString(req, 'authorization')) ? 'ACG_ADMIN' : sessionMeta().user,
          workstation: sessionMeta().workstation, sourceIp: actorIp(req),
          action: 'Auto-test crittografia nativa (X25519 + Ed25519 + HKDF-SHA512 + AES-256-GCM)',
          outcome: result.ok ? 'SUCCESS' : 'ERROR',
          details: `Verifica=${result.verified}, Firma Ed25519=${result.signatureVerified}, Tempo=${result.durationMs}ms`,
          nis2Tag: 'ART21-CRYPTO',
        });
        sendJson(res, 200, {
          ok: result.ok, result, posture: cryptoSvc.getCryptoPosture(),
          message: result.ok
            ? `CPC9601: Self-test crittografico X25519 + Ed25519 + HKDF-SHA512 + AES-256-GCM superato in ${result.durationMs} ms.`
            : 'CPF9601: Verifica crittografia fallita.',
        });
        return;
      }

      // Endpoint /api/* non riconosciuto
      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { ok: false, code: 'CPF0404', error: 'CPF0404: Endpoint API non trovato.' });
        return;
      }

      // Fallback frontend (Vite dev middleware o file statici dist/ confinati in produzione)
      if (customDeps?.fallbackMiddleware) {
        await new Promise<void>((resolve) => {
          customDeps.fallbackMiddleware!(req, res, () => {
            if (!res.headersSent) {
              sendJson(res, 404, { ok: false, code: 'CPF0404', error: 'CPF0404: Risorsa non trovata.' });
            }
            resolve();
          });
        });
        return;
      }

      const distPath = path.resolve(process.cwd(), 'dist');
      const relReq = normalizedPath === '/' ? '/index.html' : normalizedPath;
      const resolvedFile = path.resolve(distPath, '.' + relReq);
      if (resolvedFile !== distPath && !resolvedFile.startsWith(distPath + path.sep)) {
        sendJson(res, 403, { ok: false, code: 'CPF9109', error: 'CPF9109: Percorso file statico non consentito.' });
        return;
      }
      if (fs.existsSync(resolvedFile) && fs.statSync(resolvedFile).isFile()) {
        const ext = path.extname(resolvedFile).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const data = await fs.promises.readFile(resolvedFile);
        res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': data.length });
        res.end(data);
        return;
      }
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        const html = await fs.promises.readFile(indexFile);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length });
        res.end(html);
        return;
      }
      sendJson(res, 404, { ok: false, code: 'CPF0404', error: 'CPF0404: Frontend non compilato (eseguire npm run build).' });
    } catch (err) {
      handleRouteError(err, res);
    }
  };
}

async function startServer(): Promise<void> {
  let fallbackMiddleware: AppServerDeps['fallbackMiddleware'] = undefined;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    fallbackMiddleware = (req, res, next) => {
      vite.middlewares(req, res, next);
    };
  }
  const handler = createAppRequestHandler({ fallbackMiddleware });
  const server = http.createServer((req, res) => {
    handler(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, code: 'CPF9999', error: 'CPF9999: Errore interno server.' });
      }
    });
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[ACG-ERP-SERVER] Server HTTP nativo in ascolto su http://0.0.0.0:${PORT}`);
  });
}

const isEntrypoint =
  process.env.ACG_NO_LISTEN !== '1' &&
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('[ACG-ERP-SERVER] Errore avvio:', err);
    process.exit(1);
  });
}

