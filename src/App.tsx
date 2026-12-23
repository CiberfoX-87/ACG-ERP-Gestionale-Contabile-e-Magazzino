/**
 * ACG ERP — Interfaccia Frontend & Motore PDF %PDF-1.4 Monolitico Zero-Dipendenze (v3.1.0)
 *
 * Tutti i tipi, dati iniziali, scenari simulazione, motori contabili/fiscali/SDI/barcode/CSV,
 * albero menu a max 4 voci, hook React e scrittore PDF binario %PDF-1.4 nativo sono integrati
 * direttamente in questo file senza librerie esterne di terze parti.
 */

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { TerminalFrame, FunctionKeyDef } from './components/TerminalFrame';
import { PdfPreviewModal, DocumentPreviewPayload } from './components/PdfPreviewModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { FunctionKeyHelpModal } from './components/FunctionKeyHelpModal';
import { MenuScreen } from './screens/MenuScreen';
import { JournalScreen } from './screens/JournalScreen';
import { LedgerAndBalanceScreen } from './screens/LedgerAndBalanceScreen';
import { WarehouseScreen, WarehouseSubMode } from './screens/WarehouseScreen';
import { PartnersScreen } from './screens/PartnersScreen';
import { ScheduleScreen } from './screens/ScheduleScreen';
import { InvoicesSdiScreen } from './screens/InvoicesSdiScreen';
import { DdtScreen } from './screens/DdtScreen';
import { CustomizationScreen } from './screens/CustomizationScreen';
import { ImportCsvScreen } from './screens/ImportCsvScreen';
import { AuditLogsScreen } from './screens/AuditLogsScreen';
import { MailScreen } from './screens/MailScreen';
import { ExternalRestScreen } from './screens/ExternalRestScreen';
import { AutoPartsSimScreen } from './screens/AutoPartsSimScreen';
import { Nis2GdprCryptoScreen } from './screens/Nis2GdprCryptoScreen';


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
// SEZIONE INTEGRATA: src/utils/menuTree.ts
// =========================================================================

/**
 * Struttura gerarchica ad albero dei menu operativi ACG ERP.
 * Ogni schermata di menu espone rigorosamente al massimo 4 voci selezionabili,
 * consentendo di consultare tutte le funzioni tramite sottovoci navigate in profondità.
 */

export type ErpRoute =
  | 'MENU'
  | 'PRIMA_NOTA'
  | 'NUOVA_SCRITTURA'
  | 'PIANO_CONTI'
  | 'BILANCIO_IVA'
  | 'MAGAZZINO'
  | 'MOVIMENTO_MAG'
  | 'FORNITORI'
  | 'SCADENZARIO'
  | 'FATTURE_SDI'
  | 'DDT'
  | 'PERSONALIZZAZIONE'
  | 'IMPORT_CSV'
  | 'LOG_AUDIT'
  | 'EMAIL'
  | 'REST_API'
  | 'SIM_RICAMBI'
  | 'NIS2_GDPR';

export type MenuId =
  | 'MAIN'
  | 'CONTAB'
  | 'CONTAB_PNT'
  | 'MAGAZ'
  | 'MAGAZ_STOCK'
  | 'INTEG'
  | 'SISTEM'
  | 'SISTEM_MAINT';

export type MenuAction =
  | { kind: 'SUBMENU'; targetMenu: MenuId }
  | { kind: 'ROUTE'; targetRoute: ErpRoute }
  | { kind: 'COMMAND'; command: 'BARCODE' | 'REFRESH' | 'RSTLIB' | 'HELP' };

export interface MenuItemDef {
  num: '1' | '2' | '3' | '4';
  label: string;
  cmd: string;
  action: MenuAction;
  adminOnly?: boolean;
}

export interface MenuNodeDef {
  id: MenuId;
  pgmId: string;
  shortLabel: string;
  title: string;
  parentId: MenuId | null;
  items: MenuItemDef[];
}

export const MAX_MENU_OPTIONS_PER_SCREEN = 4;

export const MENU_TREE: Record<MenuId, MenuNodeDef> = {
  MAIN: {
    id: 'MAIN',
    pgmId: 'ACG000M',
    shortLabel: 'Menu Principale',
    title: 'MENU PRINCIPALE CONTABILITÀ E MAGAZZINO',
    parentId: null,
    items: [
      {
        num: '1',
        label: 'Contabilità, Bilancio e Scadenze...',
        cmd: 'GO CONTAB',
        action: { kind: 'SUBMENU', targetMenu: 'CONTAB' },
      },
      {
        num: '2',
        label: 'Magazzino, Partner e Fatture SDI...',
        cmd: 'GO MAGAZ',
        action: { kind: 'SUBMENU', targetMenu: 'MAGAZ' },
      },
      {
        num: '3',
        label: 'Integrazioni, Email e Import CSV...',
        cmd: 'GO INTEG',
        action: { kind: 'SUBMENU', targetMenu: 'INTEG' },
      },
      {
        num: '4',
        label: 'Sistema, Sicurezza NIS2/GDPR e Archivi...',
        cmd: 'GO SISTEM',
        action: { kind: 'SUBMENU', targetMenu: 'SISTEM' },
      },
    ],
  },
  CONTAB: {
    id: 'CONTAB',
    pgmId: 'ACG010M',
    shortLabel: 'Contabilità',
    title: 'SOTTOMENU CONTABILITÀ E FINANZA',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Prima Nota & Nuove Scritture...',
        cmd: 'GO PNT',
        action: { kind: 'SUBMENU', targetMenu: 'CONTAB_PNT' },
      },
      {
        num: '2',
        label: 'Piano dei Conti e Saldi Contabili',
        cmd: 'DSPPDC',
        action: { kind: 'ROUTE', targetRoute: 'PIANO_CONTI' },
      },
      {
        num: '3',
        label: 'Bilancio CEE (Art. 2424/2425) e IVA',
        cmd: 'DSPBIL',
        action: { kind: 'ROUTE', targetRoute: 'BILANCIO_IVA' },
      },
      {
        num: '4',
        label: 'Scadenzario Clienti e Fornitori',
        cmd: 'WRKSCA',
        action: { kind: 'ROUTE', targetRoute: 'SCADENZARIO' },
      },
    ],
  },
  CONTAB_PNT: {
    id: 'CONTAB_PNT',
    pgmId: 'ACG011M',
    shortLabel: 'Prima Nota',
    title: 'SOTTOMENU PRIMA NOTA E PARTITA DOPPIA',
    parentId: 'CONTAB',
    items: [
      {
        num: '1',
        label: 'Gestione Prima Nota e Partita Doppia',
        cmd: 'WRKPNT',
        action: { kind: 'ROUTE', targetRoute: 'PRIMA_NOTA' },
      },
      {
        num: '2',
        label: 'Immissione Rapida Scrittura Contabile',
        cmd: 'ADDJRN',
        action: { kind: 'ROUTE', targetRoute: 'NUOVA_SCRITTURA' },
      },
    ],
  },
  MAGAZ: {
    id: 'MAGAZ',
    pgmId: 'MAG020M',
    shortLabel: 'Magazzino & Fatture',
    title: 'SOTTOMENU MAGAZZINO, PARTNER E FATTURE',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Giacenze, Movimenti & Barcode...',
        cmd: 'GO STOCK',
        action: { kind: 'SUBMENU', targetMenu: 'MAGAZ_STOCK' },
      },
      {
        num: '2',
        label: 'Anagrafica Fornitori e Clienti (SDI)',
        cmd: 'WRKFOR',
        action: { kind: 'ROUTE', targetRoute: 'FORNITORI' },
      },
      {
        num: '3',
        label: 'Fatturazione Elettronica SDI & Reverse Charge',
        cmd: 'WRKSDI',
        action: { kind: 'ROUTE', targetRoute: 'FATTURE_SDI' },
      },
      {
        num: '4',
        label: 'Documenti di Trasporto (DDT) & Stampa PDF',
        cmd: 'WRKDDT',
        action: { kind: 'ROUTE', targetRoute: 'DDT' },
      },
    ],
  },
  MAGAZ_STOCK: {
    id: 'MAGAZ_STOCK',
    pgmId: 'MAG021M',
    shortLabel: 'Scorte & Barcode',
    title: 'SOTTOMENU GESTIONE SCORTE OIC 13 E BARCODE',
    parentId: 'MAGAZ',
    items: [
      {
        num: '1',
        label: 'Gestione Magazzino e Giacenze OIC 13',
        cmd: 'WRKMAG',
        action: { kind: 'ROUTE', targetRoute: 'MAGAZZINO' },
      },
      {
        num: '2',
        label: 'Movimenti Magazzino Carico / Scarico CMP',
        cmd: 'WRKMOV',
        action: { kind: 'ROUTE', targetRoute: 'MOVIMENTO_MAG' },
      },
      {
        num: '3',
        label: 'Scanner Ottico Barcode EAN-13 / SKU',
        cmd: 'BARCODE',
        action: { kind: 'COMMAND', command: 'BARCODE' },
      },
    ],
  },
  INTEG: {
    id: 'INTEG',
    pgmId: 'INT030M',
    shortLabel: 'Integrazioni & CSV',
    title: 'SOTTOMENU INTEGRAZIONI, EMAIL E IMPORT CSV',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Importazione Batch File CSV (fino a 300 MB)',
        cmd: 'CPYFRMIMPF',
        action: { kind: 'ROUTE', targetRoute: 'IMPORT_CSV' },
      },
      {
        num: '2',
        label: 'Comunicazioni Email Aziendali (SMTP / OAuth2)',
        cmd: 'WRKMAIL',
        action: { kind: 'ROUTE', targetRoute: 'EMAIL' },
      },
      {
        num: '3',
        label: 'Integrazione REST API Esterna Prezzi & SKU',
        cmd: 'WRKREST',
        action: { kind: 'ROUTE', targetRoute: 'REST_API' },
      },
      {
        num: '4',
        label: 'Simulazione Azienda Autoricambi Italia & OEM',
        cmd: 'SIMAUTO',
        action: { kind: 'ROUTE', targetRoute: 'SIM_RICAMBI' },
      },
    ],
  },
  SISTEM: {
    id: 'SISTEM',
    pgmId: 'SYS040M',
    shortLabel: 'Sistema & Sicurezza',
    title: 'SOTTOMENU SISTEMA, SICUREZZA NIS2/GDPR E ARCHIVI',
    parentId: 'MAIN',
    items: [
      {
        num: '1',
        label: 'Personalizzazione Ditta, Banche & Admin',
        cmd: 'WRKCFG',
        action: { kind: 'ROUTE', targetRoute: 'PERSONALIZZAZIONE' },
      },
      {
        num: '2',
        label: 'Log Applicativo & Amministratori (SHA3-512)',
        cmd: 'WRKLOG',
        action: { kind: 'ROUTE', targetRoute: 'LOG_AUDIT' },
      },
      {
        num: '3',
        label: 'Conformità NIS2, GDPR & Crittografia PQC',
        cmd: 'NIS2',
        action: { kind: 'ROUTE', targetRoute: 'NIS2_GDPR' },
      },
      {
        num: '4',
        label: 'Manutenzione Archivi & Guida Comandi...',
        cmd: 'GO MAINT',
        action: { kind: 'SUBMENU', targetMenu: 'SISTEM_MAINT' },
      },
    ],
  },
  SISTEM_MAINT: {
    id: 'SISTEM_MAINT',
    pgmId: 'SYS041M',
    shortLabel: 'Manutenzione',
    title: 'SOTTOMENU MANUTENZIONE ARCHIVI E SUPPORTO',
    parentId: 'SISTEM',
    items: [
      {
        num: '1',
        label: 'Sincronizza Archivi dal Server',
        cmd: 'REFRESH',
        action: { kind: 'COMMAND', command: 'REFRESH' },
      },
      {
        num: '2',
        label: 'Ripristina Archivi Server Iniziali (Admin)',
        cmd: 'RSTLIB',
        action: { kind: 'COMMAND', command: 'RSTLIB' },
        adminOnly: true,
      },
      {
        num: '3',
        label: 'Guida Completa Comandi & Tasti Funzione',
        cmd: 'HELP',
        action: { kind: 'COMMAND', command: 'HELP' },
      },
    ],
  },
};

export function getMenuNode(menuId: MenuId): MenuNodeDef {
  return MENU_TREE[menuId] ?? MENU_TREE.MAIN;
}

export function resolveMenuOption(menuId: MenuId, num: string): MenuItemDef | null {
  const node = getMenuNode(menuId);
  return node.items.find((item) => item.num === num.trim()) ?? null;
}

export function resolveSubmenuCommand(rawCmd: string): MenuId | null {
  const cmd = rawCmd.trim().toUpperCase();
  if (cmd === 'GO MAIN' || cmd === 'MAIN' || cmd === 'MENU' || cmd === '0') return 'MAIN';
  if (cmd === 'GO CONTAB' || cmd === 'CONTAB') return 'CONTAB';
  if (cmd === 'GO PNT' || cmd === 'PNT') return 'CONTAB_PNT';
  if (cmd === 'GO MAGAZ' || cmd === 'MAGAZ') return 'MAGAZ';
  if (cmd === 'GO STOCK' || cmd === 'STOCK') return 'MAGAZ_STOCK';
  if (cmd === 'GO INTEG' || cmd === 'INTEG') return 'INTEG';
  if (cmd === 'GO SISTEM' || cmd === 'SISTEM') return 'SISTEM';
  if (cmd === 'GO MAINT' || cmd === 'MAINT') return 'SISTEM_MAINT';
  return null;
}

export function getMenuBreadcrumb(menuId: MenuId): MenuNodeDef[] {
  const trail: MenuNodeDef[] = [];
  let cursor: MenuId | null = menuId;
  const guard = new Set<MenuId>();

  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    const node: MenuNodeDef = MENU_TREE[cursor];
    if (!node) break;
    trail.unshift(node);
    cursor = node.parentId;
  }
  return trail;
}

// =========================================================================
// SEZIONE INTEGRATA: src/hooks/useBarcodeScanner.ts
// =========================================================================

interface UseBarcodeScannerOptions {
  enabled?: boolean;
  minLength?: number;
  maxInterKeyMs?: number;
  onScan: (code: string) => void;
}

/**
 * Rimane in ascolto dei lettori hardware barcode HID USB/Bluetooth in emulazione tastiera.
 * Gli scanner emettono i caratteri rapidamente (< 55 ms tra un tasto e l'altro) seguiti da Invio.
 * Non intercetta mai la normale digitazione dell'utente in input, select o textarea.
 */
export function useBarcodeScanner({
  enabled = true,
  minLength = 4,
  maxInterKeyMs = 55,
  onScan,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        bufferRef.current = '';
        return;
      }

      const now = performance.now();
      const delta = now - lastKeyTimeRef.current;

      if (e.key === 'Enter') {
        const candidate = bufferRef.current.trim();
        bufferRef.current = '';
        if (candidate.length >= minLength && delta <= maxInterKeyMs * 2) {
          e.preventDefault();
          onScanRef.current(candidate);
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (delta > maxInterKeyMs) {
          bufferRef.current = e.key;
        } else {
          bufferRef.current += e.key;
        }
        lastKeyTimeRef.current = now;
      } else if (e.key !== 'Shift') {
        bufferRef.current = '';
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, minLength, maxInterKeyMs]);
}

// =========================================================================
// SEZIONE INTEGRATA: src/hooks/useErpClient.ts
// =========================================================================

export interface ErpSessionInfo {
  systemName: string;
  subsystem: string;
  workstation: string;
  user: string;
  serverTime: string;
}

export interface AdminStatusInfo {
  mode: 'ENV' | 'CONFIG_FILE' | 'CLAIMED' | 'UNCLAIMED';
  configured: boolean;
  configFilePath?: string;
}

export interface CsvUploadProgress {
  phase: 'INIT' | 'UPLOADING' | 'PROCESSING';
  loadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface TerminalMessage {
  type: 'ok' | 'error' | 'info';
  text: string;
}

export function useErpClient() {
  const [state, setState] = useState<AccountingState | null>(null);
  const [session, setSession] = useState<ErpSessionInfo>({
    systemName: 'ACG ERP SERVER',
    subsystem: 'CONTAB',
    workstation: 'PDL-0001',
    user: 'CONTAB01',
    serverTime: '',
  });
  const [adminStatus, setAdminStatus] = useState<AdminStatusInfo>({
    mode: 'UNCLAIMED',
    configured: false,
  });
  // Il token Bearer amministratore è mantenuto esclusivamente in memoria (mai in localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [busy, setBusy] = useState<boolean>(true);
  const [message, setMessage] = useState<TerminalMessage>({
    type: 'info',
    text: 'Connessione al server contabile in corso...',
  });

  const refreshFromServer = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/state');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? 'CPF0001: Errore di lettura archivio server.');
      }
      setState(data.state);
      if (data.session) setSession(data.session);
      if (data.adminStatus) setAdminStatus(data.adminStatus);
      setMessage({
        type: 'ok',
        text: data.message ?? 'CPC0001: Archivi sincronizzati dal server.',
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'CPF9001: Server non raggiungibile.',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    refreshFromServer();
  }, [refreshFromServer]);

  const executePost = useCallback(
    async (
      url: string,
      method: 'POST' | 'PUT',
      body?: unknown,
      extraHeaders?: Record<string, string>
    ): Promise<{ ok: boolean; error?: string; summary?: CsvImportSummary }> => {
      setBusy(true);
      try {
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json', ...extraHeaders },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9999: Operazione rifiutata dal server.';
          if (res.status === 401) {
            setAdminToken(null);
          }
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        if (data.state) setState(data.state);
        if (data.session) setSession(data.session);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        setMessage({
          type: 'ok',
          text: data.message ?? 'CPC0000: Operazione completata su server.',
        });
        return { ok: true, summary: data.summary };
      } catch {
        const errText = 'CPF9002: Errore di comunicazione TCP/IP con il server.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Azioni di autenticazione amministratore
  const claimAdminPassword = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      setBusy(true);
      try {
        const res = await fetch('/api/admin/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9101: Configurazione password fallita.';
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        setAdminToken(data.token ?? null);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        if (data.session) setSession(data.session);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true };
      } catch {
        const errText = 'CPF9002: Errore di rete durante la configurazione password.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const loginAdmin = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      setBusy(true);
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9102: Password non valida.';
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        setAdminToken(data.token ?? null);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true };
      } catch {
        const errText = 'CPF9002: Errore di rete durante autenticazione admin.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const logoutAdmin = useCallback(() => {
    setAdminToken(null);
    setMessage({ type: 'info', text: 'CPC9104: Sessione amministratore bloccata in memoria.' });
  }, []);

  const changeAdminPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      if (!adminToken) {
        return { ok: false, error: 'Autenticarsi prima come amministratore.' };
      }
      setBusy(true);
      try {
        const res = await fetch('/api/admin/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9102: Cambio password fallito.';
          if (res.status === 401) setAdminToken(null);
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        setAdminToken(data.token ?? null);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true };
      } catch {
        const errText = 'CPF9002: Errore di rete cambio password.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    [adminToken]
  );

  const updateSystemName = useCallback(
    (systemName: string) => {
      if (!adminToken) {
        const errText = 'CPF9102: Autenticazione amministratore richiesta per cambiare nome sistema.';
        setMessage({ type: 'error', text: errText });
        return Promise.resolve({ ok: false, error: errText });
      }
      return executePost(
        '/api/admin/system-name',
        'PUT',
        { systemName },
        { Authorization: `Bearer ${adminToken}` }
      );
    },
    [adminToken, executePost]
  );

  const postJournalEntry = useCallback(
    (payload: {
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
    }) => executePost('/api/journal', 'POST', payload),
    [executePost]
  );

  const addWarehouseItem = useCallback(
    (item: Omit<WarehouseItem, 'id'>) => executePost('/api/warehouse/items', 'POST', item),
    [executePost]
  );

  const registerStockMovement = useCallback(
    (payload: {
      date: string;
      itemId: string;
      type: MovementType;
      quantity: number;
      unitCost: number;
      documentRef: string;
      partnerId?: string;
      note?: string;
    }) => executePost('/api/warehouse/movements', 'POST', payload),
    [executePost]
  );

  const upsertPartner = useCallback(
    (payload: Omit<BusinessPartner, 'id'>, existingId?: string) =>
      existingId
        ? executePost(`/api/partners/${existingId}`, 'PUT', payload)
        : executePost('/api/partners', 'POST', payload),
    [executePost]
  );

  const addScheduleItem = useCallback(
    (payload: {
      direction: ScheduleDirection;
      partnerId: string;
      documentNumber: string;
      issueDate: string;
      dueDate: string;
      amount: number;
      paymentMethod: PaymentMethod;
      bankAccountId?: string;
      note?: string;
    }) => executePost('/api/schedule', 'POST', payload),
    [executePost]
  );

  const settleScheduleItem = useCallback(
    (scheduleId: string, paidDate: string) =>
      executePost(`/api/schedule/${scheduleId}/settle`, 'POST', { paidDate }),
    [executePost]
  );

  const createInvoice = useCallback(
    (payload: {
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
    }) => executePost('/api/invoices', 'POST', payload),
    [executePost]
  );

  const sendInvoiceToSdi = useCallback(
    (invoiceId: string) => executePost(`/api/invoices/${invoiceId}/send-sdi`, 'POST'),
    [executePost]
  );

  const updateSdiOutcome = useCallback(
    (invoiceId: string, status: SdiStatus, note?: string) =>
      executePost(`/api/invoices/${invoiceId}/sdi-outcome`, 'POST', { status, note }),
    [executePost]
  );

  const createDdt = useCallback(
    (payload: {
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
    }) => executePost('/api/ddt', 'POST', payload),
    [executePost]
  );

  const convertDdtToInvoice = useCallback(
    (ddtId: string) => executePost(`/api/ddt/${ddtId}/to-invoice`, 'POST'),
    [executePost]
  );

  const updateCustomization = useCallback(
    (patch: Partial<CustomizationProfile>) => executePost('/api/customization', 'PUT', patch),
    [executePost]
  );

  const updateCompanyProfile = useCallback(
    (patch: Partial<CompanyProfile>) => executePost('/api/company', 'PUT', patch),
    [executePost]
  );

  const importCsv = useCallback(
    (payload: {
      target: CsvImportTarget;
      duplicateMode: CsvDuplicateMode;
      delimiter: ';' | ',' | 'AUTO';
      csvContent: string;
      columnMapping?: CsvColumnMapping;
      columnDefaults?: CsvColumnDefaults;
    }) => executePost('/api/import/csv', 'POST', payload),
    [executePost]
  );

  const importCsvFileStreaming = useCallback(
    async (
      file: File,
      options: {
        target: CsvImportTarget;
        duplicateMode: CsvDuplicateMode;
        delimiter: ';' | ',' | 'AUTO';
        columnMapping?: CsvColumnMapping;
        columnDefaults?: CsvColumnDefaults;
      },
      onProgress?: (p: CsvUploadProgress) => void
    ): Promise<{ ok: boolean; error?: string; summary?: CsvImportSummary }> => {
      if (file.size > CSV_MAX_FILE_BYTES) {
        const errText = 'CPF8010: File superiore al limite massimo di 300 MB.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      }

      setBusy(true);
      let uploadId: string | null = null;
      try {
        onProgress?.({ phase: 'INIT', loadedBytes: 0, totalBytes: file.size, percent: 0 });
        const initRes = await fetch('/api/import/csv/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedBytes: file.size, filename: file.name }),
        });
        const initData = await initRes.json();
        if (!initRes.ok || !initData.ok || !initData.uploadId) {
          throw new Error(initData.error ?? 'CPF8011: Impossibile avviare il trasferimento CSV.');
        }
        uploadId = initData.uploadId;

        let offset = 0;
        while (offset < file.size) {
          const slice = file.slice(offset, offset + CSV_CHUNK_SIZE_BYTES);
          const chunkBuf = await slice.arrayBuffer();
          const chunkRes = await fetch(`/api/import/csv/chunk/${uploadId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: chunkBuf,
          });
          const chunkData = await chunkRes.json();
          if (!chunkRes.ok || !chunkData.ok) {
            throw new Error(chunkData.error ?? 'CPF8012: Errore invio chunk CSV.');
          }
          offset += slice.size;
          onProgress?.({
            phase: 'UPLOADING',
            loadedBytes: offset,
            totalBytes: file.size,
            percent: Math.min(99, Math.round((offset / file.size) * 100)),
          });
        }

        onProgress?.({
          phase: 'PROCESSING',
          loadedBytes: file.size,
          totalBytes: file.size,
          percent: 100,
        });
        const commitRes = await fetch(`/api/import/csv/commit/${uploadId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options),
        });
        const commitData = await commitRes.json();
        uploadId = null;
        if (!commitRes.ok || !commitData.ok) {
          throw new Error(commitData.error ?? 'CPF8005: Elaborazione CSV su server fallita.');
        }

        if (commitData.state) setState(commitData.state);
        if (commitData.session) setSession(commitData.session);
        setMessage({
          type: 'ok',
          text: commitData.message ?? 'CPC8005: Importazione streaming completata.',
        });
        return { ok: true, summary: commitData.summary };
      } catch (err) {
        if (uploadId) {
          fetch(`/api/import/csv/upload/${uploadId}`, { method: 'DELETE' }).catch(() => {});
        }
        const errText = err instanceof Error ? err.message : 'CPF8099: Errore upload streaming CSV.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const resetServerDatabase = useCallback(() => {
    if (!adminToken) {
      const errText =
        'CPF9102: Autenticazione amministratore richiesta per ripristinare gli archivi (sbloccare in WRKCFG).';
      setMessage({ type: 'error', text: errText });
      return Promise.resolve({ ok: false, error: errText });
    }
    return executePost('/api/system/reset', 'POST', undefined, {
      Authorization: `Bearer ${adminToken}`,
    });
  }, [adminToken, executePost]);

  // Log di audit applicativi e di sistema (SysAdmin)
  const fetchAuditLogs = useCallback(
    async (params: {
      stream: LogStream | 'ALL';
      severity?: LogSeverity | 'ALL';
      search?: string;
    }): Promise<{
      ok: boolean;
      entries?: AuditLogEntry[];
      verification?: LogChainVerification;
      error?: string;
    }> => {
      const qs = new URLSearchParams();
      qs.set('stream', params.stream);
      if (params.severity) qs.set('severity', params.severity);
      if (params.search) qs.set('search', params.search);
      const res = await fetch(`/api/logs?${qs.toString()}`, {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 401 && params.stream !== 'APP') {
          return { ok: false, error: data.error };
        }
        return { ok: false, error: data.error ?? 'Errore caricamento log.' };
      }
      return { ok: true, entries: data.entries, verification: data.verification };
    },
    [adminToken]
  );

  // Posta elettronica SMTP e OAuth2
  const fetchMailState = useCallback(async (): Promise<{
    ok: boolean;
    config?: MailConfigPublic;
    dispatches?: MailDispatchRecord[];
    error?: string;
  }> => {
    const res = await fetch('/api/mail/config');
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, config: data.config, dispatches: data.dispatches };
  }, []);

  const saveMailConfig = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Sbloccare prima la sessione amministratore.' };
      }
      const res = await fetch('/api/mail/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 401) setAdminToken(null);
        setMessage({ type: 'error', text: data.error ?? 'Errore salvataggio mail.' });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, config: data.config as MailConfigPublic };
    },
    [adminToken]
  );

  const testMailConnection = useCallback(async () => {
    if (!adminToken) {
      return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta per il test mail.' };
    }
    setBusy(true);
    try {
      const res = await fetch('/api/mail/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      setMessage({ type: data.ok ? 'ok' : 'error', text: data.message ?? data.error });
      return { ok: Boolean(data.ok), config: data.config as MailConfigPublic | undefined, error: data.error };
    } finally {
      setBusy(false);
    }
  }, [adminToken]);

  const sendMailMessage = useCallback(
    async (payload: { to: string; subject: string; textBody: string; simulateIfDisabled?: boolean }) => {
      setBusy(true);
      try {
        const res = await fetch('/api/mail/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setMessage({ type: 'error', text: data.error ?? 'Errore invio mail.' });
          return { ok: false, error: data.error };
        }
        setMessage({ type: 'ok', text: data.message });
        return {
          ok: true,
          record: data.record as MailDispatchRecord,
          dispatches: data.dispatches as MailDispatchRecord[],
        };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Chiavi API REST esterne e connettori in uscita
  const fetchExternalApiState = useCallback(async (): Promise<{
    ok: boolean;
    keys?: ExternalApiKeySummary[];
    connectors?: ExternalRestConnector[];
    error?: string;
  }> => {
    const res = await fetch('/api/external/connectors');
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, keys: data.keys, connectors: data.connectors };
  }, []);

  const createExternalApiKey = useCallback(
    async (label: string, scopes: ExternalApiKeySummary['scopes']) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Sbloccare prima la sessione amministratore.' };
      }
      const res = await fetch('/api/external/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ label, scopes }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return {
        ok: true,
        plainTextKey: data.plainTextKey as string,
        keys: data.keys as ExternalApiKeySummary[],
      };
    },
    [adminToken]
  );

  const revokeExternalApiKey = useCallback(
    async (id: string) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
      }
      const res = await fetch(`/api/external/keys/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, keys: data.keys as ExternalApiKeySummary[] };
    },
    [adminToken]
  );

  const saveExternalConnector = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
      }
      const res = await fetch('/api/external/connectors', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, connectors: data.connectors as ExternalRestConnector[] };
    },
    [adminToken]
  );

  const runConnectorSync = useCallback(
    async (id: string) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
      }
      setBusy(true);
      try {
        const res = await fetch(`/api/external/connectors/${id}/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setMessage({ type: 'error', text: data.error });
          return { ok: false, error: data.error };
        }
        if (data.state) setState(data.state);
        setMessage({ type: 'ok', text: data.message });
        return {
          ok: true,
          connectors: data.connectors as ExternalRestConnector[],
          syncResult: data.syncResult as ExternalSyncResult,
        };
      } finally {
        setBusy(false);
      }
    },
    [adminToken]
  );

  const runManualPriceSkuSync = useCallback(
    async (updates: PriceSkuUpdatePayload[], createIfMissing = true) => {
      setBusy(true);
      try {
        const res = await fetch('/api/external/sync-manual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates, createIfMissing }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setMessage({ type: 'error', text: data.error });
          return { ok: false, error: data.error };
        }
        if (data.state) setState(data.state);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true, syncResult: data.syncResult as ExternalSyncResult };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Scenario ricambi auto e reportistica NIS2
  const loadAutoPartsScenario = useCallback(
    () => executePost('/api/simulation/autoparts', 'POST'),
    [executePost]
  );

  const fetchNis2Report = useCallback(async (): Promise<{
    ok: boolean;
    report?: Nis2AssessmentReport;
    error?: string;
  }> => {
    const res = await fetch('/api/nis2/report', {
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, report: data.report };
  }, [adminToken]);

  const downloadBackupSnapshot = useCallback(async (): Promise<{
    ok: boolean;
    snapshot?: unknown;
    error?: string;
  }> => {
    if (!adminToken) {
      return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
    }
    const res = await fetch('/api/backup/snapshot', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, snapshot: data.snapshot };
  }, [adminToken]);

  const fetchGdprReport = useCallback(async (): Promise<{
    ok: boolean;
    report?: GdprAssessmentReport;
    error?: string;
  }> => {
    const res = await fetch('/api/gdpr/report', {
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, report: data.report };
  }, [adminToken]);

  const exportGdprSubjectData = useCallback(
    async (partnerId: string): Promise<{
      ok: boolean;
      exportPackage?: GdprDataSubjectExport;
      error?: string;
    }> => {
      const res = await fetch(`/api/gdpr/subject/${encodeURIComponent(partnerId)}/export`, {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return { ok: false, error: data.error };
      return { ok: true, exportPackage: data.exportPackage };
    },
    [adminToken]
  );

  const anonymizeGdprSubject = useCallback(
    async (partnerId: string, reason?: string) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore / DPO richiesta.' };
      }
      return executePost(
        `/api/gdpr/subject/${encodeURIComponent(partnerId)}/anonymize`,
        'POST',
        { reason },
        { Authorization: `Bearer ${adminToken}` }
      );
    },
    [adminToken, executePost]
  );

  const recordGdprBreach = useCallback(
    async (payload: {
      severity: GdprBreachRecord['severity'];
      summary: string;
      affectedDataCategories: string;
      estimatedSubjects: number;
      garanteNotified72h: boolean;
      subjectsNotified: boolean;
      containmentActions: string;
    }) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore / DPO richiesta.' };
      }
      const res = await fetch('/api/gdpr/breach', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, breach: data.breach as GdprBreachRecord };
    },
    [adminToken]
  );

  const runGdprRetentionSweep = useCallback(async () => {
    if (!adminToken) {
      return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
    }
    const res = await fetch('/api/gdpr/retention-sweep', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setMessage({ type: 'error', text: data.error });
      return { ok: false, error: data.error };
    }
    setMessage({ type: 'ok', text: data.message });
    return { ok: true };
  }, [adminToken]);

  const fetchCryptoStatus = useCallback(async (): Promise<{
    ok: boolean;
    posture?: CryptoPostureReport;
    error?: string;
  }> => {
    const res = await fetch('/api/crypto/status');
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, posture: data.posture };
  }, []);

  const runPqcSelfTest = useCallback(async (): Promise<{
    ok: boolean;
    result?: PqcSelfTestResult;
    posture?: CryptoPostureReport;
    error?: string;
  }> => {
    setBusy(true);
    try {
      const res = await fetch('/api/crypto/pqc-self-test', {
        method: 'POST',
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = await res.json();
      setMessage({
        type: data.ok ? 'ok' : 'error',
        text: data.message ?? data.error ?? 'Test PQC completato.',
      });
      return {
        ok: Boolean(data.ok),
        result: data.result,
        posture: data.posture,
        error: data.error,
      };
    } finally {
      setBusy(false);
    }
  }, [adminToken]);

  return {
    state,
    session,
    adminStatus,
    adminUnlocked: Boolean(adminToken),
    busy,
    message,
    setMessage,
    refreshFromServer,
    claimAdminPassword,
    loginAdmin,
    logoutAdmin,
    changeAdminPassword,
    updateSystemName,
    postJournalEntry,
    addWarehouseItem,
    registerStockMovement,
    upsertPartner,
    addScheduleItem,
    settleScheduleItem,
    createInvoice,
    sendInvoiceToSdi,
    updateSdiOutcome,
    createDdt,
    convertDdtToInvoice,
    updateCustomization,
    updateCompanyProfile,
    importCsv,
    importCsvFileStreaming,
    resetServerDatabase,
    fetchAuditLogs,
    fetchMailState,
    saveMailConfig,
    testMailConnection,
    sendMailMessage,
    fetchExternalApiState,
    createExternalApiKey,
    revokeExternalApiKey,
    saveExternalConnector,
    runConnectorSync,
    runManualPriceSkuSync,
    loadAutoPartsScenario,
    fetchNis2Report,
    downloadBackupSnapshot,
    fetchGdprReport,
    exportGdprSubjectData,
    anonymizeGdprSubject,
    recordGdprBreach,
    runGdprRetentionSweep,
    fetchCryptoStatus,
    runPqcSelfTest,
  };
}

// =========================================================================
// MOTORE PDF BINARIO %PDF-1.4 NATIVO (zero dipendenze jsPDF / autoTable)
// =========================================================================

export interface PdfPreviewSheet {
  layout: PdfLayoutPreset;
  primaryColor: string;
  accentColor: string;
  monogram: string;
  companyName: string;
  companyMeta: string;
  tagline: string;
  docLabel: string;
  docNumber: string;
  docDate: string;
  watermark?: string;
  leftCardTitle?: string;
  leftCardLines?: string[];
  rightCardTitle?: string;
  rightCardLines?: string[];
  columns: string[];
  rows: string[][];
  legalNote?: string;
  summaryRows?: Array<{ label: string; value: string; bold?: boolean }>;
  footerNote: string;
}

export interface GeneratedPdfDocument {
  filename: string;
  title: string;
  subtitle: string;
  blob: Blob;
  byteLength: number;
  pageCount: number;
  previewSheet: PdfPreviewSheet;
}

type RgbTuple = [number, number, number];
type PdfFontFamily = 'helvetica' | 'times' | 'courier';
type PdfFontStyle = 'normal' | 'bold';

const MM_TO_PT = 72 / 25.4;

function hexToRgb(hex: string, fallback: RgbTuple = [15, 23, 42]): RgbTuple {
  const clean = (hex || '').trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function tintColor(rgb: RgbTuple, factor = 0.92): RgbTuple {
  return [
    Math.round(rgb[0] + (255 - rgb[0]) * factor),
    Math.round(rgb[1] + (255 - rgb[1]) * factor),
    Math.round(rgb[2] + (255 - rgb[2]) * factor),
  ];
}

function toWinAnsiPdfLiteral(text: string): string {
  const out: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let byte = 0x3f; // '?'
    if (code === 0x20ac) byte = 0x80; // €
    else if (code === 0x2013) byte = 0x96; // –
    else if (code === 0x2014) byte = 0x97; // —
    else if (code === 0x2018) byte = 0x91; // ‘
    else if (code === 0x2019) byte = 0x92; // ’
    else if (code === 0x201c) byte = 0x93; // “
    else if (code === 0x201d) byte = 0x94; // ”
    else if (code === 0x2022) byte = 0x95; // •
    else if (code === 0x2026) byte = 0x85; // …
    else if (code >= 0x20 && code <= 0x7e) byte = code;
    else if (code >= 0xa0 && code <= 0xff) byte = code;
    else if (code === 0x09) byte = 0x20;
    else byte = 0x20;

    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) {
      out.push('\\' + String.fromCharCode(byte));
    } else if (byte >= 0x20 && byte <= 0x7e) {
      out.push(String.fromCharCode(byte));
    } else {
      out.push('\\' + byte.toString(8).padStart(3, '0'));
    }
  }
  return out.join('');
}

function fmtPdfNum(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, (m) => (m.startsWith('.') ? '' : m));
}

function pdfRgb(rgb: RgbTuple): string {
  return `${(rgb[0] / 255).toFixed(3)} ${(rgb[1] / 255).toFixed(3)} ${(rgb[2] / 255).toFixed(3)}`;
}

function resolveFontResourceKey(family: PdfFontFamily, style: PdfFontStyle): string {
  if (family === 'times') return style === 'bold' ? 'F4' : 'F3';
  if (family === 'courier') return style === 'bold' ? 'F6' : 'F5';
  return style === 'bold' ? 'F2' : 'F1';
}

function estimateTextWidthMm(text: string, fontSizePt: number, family: PdfFontFamily, style: PdfFontStyle): number {
  const avgFactor =
    family === 'courier' ? 0.6 : style === 'bold' ? 0.54 : 0.49;
  const ptWidth = String(text ?? '').length * fontSizePt * avgFactor;
  return ptWidth / MM_TO_PT;
}

function wrapTextToLines(
  text: string,
  maxWidthMm: number,
  fontSizePt: number,
  family: PdfFontFamily,
  style: PdfFontStyle
): string[] {
  const raw = String(text ?? '').replace(/\r\n/g, '\n');
  if (!maxWidthMm || maxWidthMm <= 0) return raw.split('\n');
  const result: string[] = [];
  for (const para of raw.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let line = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = line + ' ' + words[i];
      if (estimateTextWidthMm(candidate, fontSizePt, family, style) <= maxWidthMm) {
        line = candidate;
      } else {
        result.push(line);
        line = words[i];
      }
    }
    result.push(line);
  }
  return result;
}

interface DrawTableColumnStyle {
  halign?: 'left' | 'center' | 'right';
  fontStyle?: PdfFontStyle;
}

interface DrawTableOptions {
  startY: number;
  marginLeft: number;
  marginRight: number;
  fontFamily: PdfFontFamily;
  fontSize: number;
  cellPadding: number;
  headFill: RgbTuple;
  headText: RgbTuple;
  altFill?: RgbTuple;
  bodyText?: RgbTuple;
  head: string[];
  body: string[][];
  foot?: string[];
  footFill?: RgbTuple;
  footText?: RgbTuple;
  columnStyles?: Record<number, DrawTableColumnStyle>;
  colWeights?: number[];
}

export class SimplePdfWriter {
  public readonly pageWidthMm: number;
  public readonly pageHeightMm: number;
  public readonly pageWidthPt: number;
  public readonly pageHeightPt: number;
  private pages: string[][] = [[]];
  private currentPage = 0;
  private fontFamily: PdfFontFamily = 'helvetica';
  private fontStyle: PdfFontStyle = 'normal';
  private fontSizePt = 9;
  private fillColor: RgbTuple = [0, 0, 0];
  private drawColor: RgbTuple = [0, 0, 0];
  private textColor: RgbTuple = [0, 0, 0];
  private lineWidthMm = 0.2;
  public lastTableY = 40;

  constructor(orientation: 'portrait' | 'landscape' = 'portrait', format: 'a4' | 'letter' = 'a4') {
    const baseW = format === 'letter' ? 215.9 : 210;
    const baseH = format === 'letter' ? 279.4 : 297;
    this.pageWidthMm = orientation === 'landscape' ? baseH : baseW;
    this.pageHeightMm = orientation === 'landscape' ? baseW : baseH;
    this.pageWidthPt = this.pageWidthMm * MM_TO_PT;
    this.pageHeightPt = this.pageHeightMm * MM_TO_PT;
  }

  private pushOp(op: string): void {
    this.pages[this.currentPage].push(op);
  }

  private xPt(xMm: number): number {
    return xMm * MM_TO_PT;
  }

  private yPt(yMm: number): number {
    return this.pageHeightPt - yMm * MM_TO_PT;
  }

  public addPage(): number {
    this.pages.push([]);
    this.currentPage = this.pages.length - 1;
    return this.currentPage + 1;
  }

  public setPage(pageOneBased: number): void {
    if (pageOneBased >= 1 && pageOneBased <= this.pages.length) {
      this.currentPage = pageOneBased - 1;
    }
  }

  public getNumberOfPages(): number {
    return this.pages.length;
  }

  public setFont(family: PdfFontFamily, style: PdfFontStyle = 'normal'): void {
    this.fontFamily = family || 'helvetica';
    this.fontStyle = style;
  }

  public setFontSize(sizePt: number): void {
    this.fontSizePt = sizePt;
  }

  public setFillColor(r: number, g: number, b: number): void {
    this.fillColor = [r, g, b];
  }

  public setDrawColor(r: number, g: number, b: number): void {
    this.drawColor = [r, g, b];
  }

  public setTextColor(r: number, g: number, b: number): void {
    this.textColor = [r, g, b];
  }

  public setLineWidth(wMm: number): void {
    this.lineWidthMm = wMm;
  }

  public saveGraphicsState(): void {
    this.pushOp('q');
  }

  public restoreGraphicsState(): void {
    this.pushOp('Q');
  }

  public line(x1Mm: number, y1Mm: number, x2Mm: number, y2Mm: number): void {
    this.pushOp(
      `${pdfRgb(this.drawColor)} RG ${fmtPdfNum(this.lineWidthMm * MM_TO_PT)} w ${fmtPdfNum(this.xPt(x1Mm))} ${fmtPdfNum(this.yPt(y1Mm))} m ${fmtPdfNum(this.xPt(x2Mm))} ${fmtPdfNum(this.yPt(y2Mm))} l S`
    );
  }

  public rect(xMm: number, yMm: number, wMm: number, hMm: number, style: 'F' | 'S' | 'FD' = 'S'): void {
    const x = this.xPt(xMm);
    const y = this.yPt(yMm + hMm);
    const w = wMm * MM_TO_PT;
    const h = hMm * MM_TO_PT;
    const paint = style === 'F' ? 'f' : style === 'FD' ? 'B' : 'S';
    const setup =
      (style === 'F' || style === 'FD' ? `${pdfRgb(this.fillColor)} rg ` : '') +
      (style === 'S' || style === 'FD' ? `${pdfRgb(this.drawColor)} RG ${fmtPdfNum(this.lineWidthMm * MM_TO_PT)} w ` : '');
    this.pushOp(`${setup}${fmtPdfNum(x)} ${fmtPdfNum(y)} ${fmtPdfNum(w)} ${fmtPdfNum(h)} re ${paint}`);
  }

  public roundedRect(
    xMm: number,
    yMm: number,
    wMm: number,
    hMm: number,
    rxMm: number,
    ryMm: number,
    style: 'F' | 'S' | 'FD' = 'S'
  ): void {
    const k = 0.5522847498;
    const x = this.xPt(xMm);
    const y = this.yPt(yMm + hMm);
    const w = wMm * MM_TO_PT;
    const h = hMm * MM_TO_PT;
    const rx = Math.min(rxMm * MM_TO_PT, w / 2);
    const ry = Math.min(ryMm * MM_TO_PT, h / 2);
    const ox = rx * k;
    const oy = ry * k;
    const paint = style === 'F' ? 'f' : style === 'FD' ? 'B' : 'S';
    const setup =
      (style === 'F' || style === 'FD' ? `${pdfRgb(this.fillColor)} rg ` : '') +
      (style === 'S' || style === 'FD' ? `${pdfRgb(this.drawColor)} RG ${fmtPdfNum(this.lineWidthMm * MM_TO_PT)} w ` : '');
    const pathOps = [
      `${fmtPdfNum(x + rx)} ${fmtPdfNum(y)} m`,
      `${fmtPdfNum(x + w - rx)} ${fmtPdfNum(y)} l`,
      `${fmtPdfNum(x + w - rx + ox)} ${fmtPdfNum(y)} ${fmtPdfNum(x + w)} ${fmtPdfNum(y + ry - oy)} ${fmtPdfNum(x + w)} ${fmtPdfNum(y + ry)} c`,
      `${fmtPdfNum(x + w)} ${fmtPdfNum(y + h - ry)} l`,
      `${fmtPdfNum(x + w)} ${fmtPdfNum(y + h - ry + oy)} ${fmtPdfNum(x + w - rx + ox)} ${fmtPdfNum(y + h)} ${fmtPdfNum(x + w - rx)} ${fmtPdfNum(y + h)} c`,
      `${fmtPdfNum(x + rx)} ${fmtPdfNum(y + h)} l`,
      `${fmtPdfNum(x + rx - ox)} ${fmtPdfNum(y + h)} ${fmtPdfNum(x)} ${fmtPdfNum(y + h - ry + oy)} ${fmtPdfNum(x)} ${fmtPdfNum(y + h - ry)} c`,
      `${fmtPdfNum(x)} ${fmtPdfNum(y + ry)} l`,
      `${fmtPdfNum(x)} ${fmtPdfNum(y + ry - oy)} ${fmtPdfNum(x + rx - ox)} ${fmtPdfNum(y)} ${fmtPdfNum(x + rx)} ${fmtPdfNum(y)} c`,
      paint,
    ].join(' ');
    this.pushOp(`${setup}${pathOps}`);
  }

  public text(
    rawText: string,
    xMm: number,
    yMm: number,
    opts?: { align?: 'left' | 'center' | 'right'; angle?: number; maxWidth?: number }
  ): void {
    const fontKey = resolveFontResourceKey(this.fontFamily, this.fontStyle);
    const lines = opts?.maxWidth
      ? wrapTextToLines(rawText, opts.maxWidth, this.fontSizePt, this.fontFamily, this.fontStyle)
      : String(rawText ?? '').split('\n');
    const lineHeightMm = (this.fontSizePt * 1.25) / MM_TO_PT;
    const align = opts?.align ?? 'left';

    for (let idx = 0; idx < lines.length; idx++) {
      const lineStr = lines[idx];
      const estW = estimateTextWidthMm(lineStr, this.fontSizePt, this.fontFamily, this.fontStyle);
      let drawX = xMm;
      if (align === 'center') drawX = xMm - estW / 2;
      else if (align === 'right') drawX = xMm - estW;
      const tx = this.xPt(drawX);
      const ty = this.yPt(yMm + idx * lineHeightMm);
      const encoded = toWinAnsiPdfLiteral(lineStr);

      if (opts?.angle) {
        const rad = (opts.angle * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const cx = this.xPt(xMm);
        const cy = this.yPt(yMm);
        const offsetX = align === 'center' ? -(estW * MM_TO_PT) / 2 : align === 'right' ? -estW * MM_TO_PT : 0;
        this.pushOp(
          `q ${pdfRgb(this.textColor)} rg BT /${fontKey} ${fmtPdfNum(this.fontSizePt)} Tf ${c.toFixed(4)} ${s.toFixed(4)} ${(-s).toFixed(4)} ${c.toFixed(4)} ${fmtPdfNum(cx + offsetX * c)} ${fmtPdfNum(cy + offsetX * s)} Tm (${encoded}) Tj ET Q`
        );
      } else {
        this.pushOp(
          `BT ${pdfRgb(this.textColor)} rg /${fontKey} ${fmtPdfNum(this.fontSizePt)} Tf 1 0 0 1 ${fmtPdfNum(tx)} ${fmtPdfNum(ty)} Tm (${encoded}) Tj ET`
        );
      }
    }
  }

  public drawTable(opts: DrawTableOptions): number {
    const colCount = opts.head.length;
    const totalWidth = this.pageWidthMm - opts.marginLeft - opts.marginRight;
    const weights =
      opts.colWeights && opts.colWeights.length === colCount
        ? opts.colWeights
        : Array(colCount).fill(1);
    const weightSum = weights.reduce((a, b) => a + b, 0);
    const colWidths = weights.map((w) => (w / weightSum) * totalWidth);
    const maxY = this.pageHeightMm - 20;
    const lineH = (opts.fontSize * 1.28) / MM_TO_PT;
    const pad = opts.cellPadding;

    let y = opts.startY;
    const drawRow = (cells: string[], isHeader: boolean, isFooter: boolean, rowIndex: number) => {
      const style: PdfFontStyle = isHeader || isFooter ? 'bold' : 'normal';
      const wrappedCols = cells.map((c, ci) =>
        wrapTextToLines(
          c ?? '',
          Math.max(4, colWidths[ci] - pad * 2),
          opts.fontSize,
          opts.fontFamily,
          isHeader || isFooter ? 'bold' : opts.columnStyles?.[ci]?.fontStyle ?? 'normal'
        )
      );
      const maxLines = Math.max(1, ...wrappedCols.map((w) => w.length));
      const rowH = maxLines * lineH + pad * 2;

      if (!isHeader && y + rowH > maxY) {
        this.addPage();
        y = 16;
        drawRow(opts.head, true, false, -1);
      }

      if (isHeader) {
        this.setFillColor(...opts.headFill);
        this.rect(opts.marginLeft, y, totalWidth, rowH, 'F');
      } else if (isFooter) {
        this.setFillColor(...(opts.footFill ?? opts.headFill));
        this.rect(opts.marginLeft, y, totalWidth, rowH, 'F');
      } else if (opts.altFill && rowIndex % 2 === 1) {
        this.setFillColor(...opts.altFill);
        this.rect(opts.marginLeft, y, totalWidth, rowH, 'F');
      }

      this.setDrawColor(226, 232, 240);
      this.setLineWidth(0.15);
      this.line(opts.marginLeft, y + rowH, opts.marginLeft + totalWidth, y + rowH);

      let cx = opts.marginLeft;
      for (let ci = 0; ci < colCount; ci++) {
        const colW = colWidths[ci];
        const colStyle = opts.columnStyles?.[ci];
        const halign = isHeader ? 'left' : colStyle?.halign ?? 'left';
        const effectiveStyle: PdfFontStyle = isHeader || isFooter ? 'bold' : colStyle?.fontStyle ?? style;
        this.setFont(opts.fontFamily, effectiveStyle);
        this.setFontSize(opts.fontSize);
        if (isHeader) this.setTextColor(...opts.headText);
        else if (isFooter) this.setTextColor(...(opts.footText ?? [255, 255, 255]));
        else this.setTextColor(...(opts.bodyText ?? [30, 41, 59]));

        const textX =
          halign === 'right' ? cx + colW - pad : halign === 'center' ? cx + colW / 2 : cx + pad;
        const lines = wrappedCols[ci];
        for (let li = 0; li < lines.length; li++) {
          this.text(lines[li], textX, y + pad + (opts.fontSize * 0.9) / MM_TO_PT + li * lineH, {
            align: halign,
          });
        }
        cx += colW;
      }
      y += rowH;
    };

    drawRow(opts.head, true, false, -1);
    opts.body.forEach((row, idx) => drawRow(row, false, false, idx));
    if (opts.foot) drawRow(opts.foot, false, true, -2);
    this.lastTableY = y;
    return y;
  }

  public toBytes(): Uint8Array {
    // Oggetti PDF 1.4:
    // 1=Catalog, 2=Pages, 3..8=Base14 Fonts (F1..F6), poi coppie (Page, ContentStream)
    const fontNames = [
      'Helvetica',
      'Helvetica-Bold',
      'Times-Roman',
      'Times-Bold',
      'Courier',
      'Courier-Bold',
    ];
    const objects: string[] = [];
    const pageObjNums: number[] = [];

    // Placeholder per 1=Catalog, 2=Pages
    objects.push(''); // obj 1
    objects.push(''); // obj 2

    // Fonts obj 3..8
    for (const baseFont of fontNames) {
      objects.push(
        `<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} /Encoding /WinAnsiEncoding >>`
      );
    }

    for (const ops of this.pages) {
      const contentStr = ops.join('\n') + '\n';
      const contentObjNum = objects.length + 1;
      objects.push(`<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream`);
      const pageObjNum = objects.length + 1;
      pageObjNums.push(pageObjNum);
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmtPdfNum(this.pageWidthPt)} ${fmtPdfNum(this.pageHeightPt)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R /F5 7 0 R /F6 8 0 R >> >> /Contents ${contentObjNum} 0 R >>`
      );
    }

    objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`;

    let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offsets: number[] = [0];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    }
    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) {
      bytes[i] = pdf.charCodeAt(i) & 0xff;
    }
    return bytes;
  }
}

function createBasePdf(
  cust: CustomizationProfile,
  orientation: 'portrait' | 'landscape' = 'portrait'
): SimplePdfWriter {
  const doc = new SimplePdfWriter(orientation, cust.pdfPageFormat === 'letter' ? 'letter' : 'a4');
  doc.setFont(cust.pdfFontFamily || 'helvetica', 'normal');
  return doc;
}

function drawDocumentHeader(
  doc: SimplePdfWriter,
  state: AccountingState,
  docLabel: string,
  docRef: string,
  dateStr: string
): number {
  const cust = state.customization;
  const company = state.company;
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const pageWidth = doc.pageWidthMm;
  const margin = 14;

  if (cust.pdfLayout === 'MODERNO_INDUSTRIALE') {
    doc.setFillColor(...primary);
    doc.rect(0, 0, pageWidth, 28, 'F');
    doc.setFillColor(...accent);
    doc.rect(0, 28, pageWidth, 1.8, 'F');

    doc.setFillColor(...accent);
    doc.roundedRect(margin, 5, 18, 18, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(11);
    doc.text(cust.companyMonogram.slice(0, 5) || 'OMR', margin + 9, 15.5, { align: 'center' });

    doc.setFontSize(13);
    doc.text(company.ragioneSociale, margin + 22, 11.5);
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(226, 232, 240);
    doc.text(`${company.indirizzo} · P.IVA ${company.partitaIva} · REA ${company.rea}`, margin + 22, 17);
    if (cust.companyTagline) doc.text(cust.companyTagline, margin + 22, 22);

    doc.setTextColor(255, 255, 255);
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(11);
    doc.text(docLabel, pageWidth - margin, 11.5, { align: 'right' });
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(9);
    doc.text(`N° ${docRef} · Data ${dateStr}`, pageWidth - margin, 18, { align: 'right' });
    return 35;
  }

  if (cust.pdfLayout === 'MINIMALE_COMPATTO') {
    doc.setDrawColor(...primary);
    doc.setLineWidth(0.6);
    doc.line(margin, 24, pageWidth - margin, 24);

    doc.setTextColor(...primary);
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(11.5);
    doc.text(`[${cust.companyMonogram || 'OMR'}] ${company.ragioneSociale}`, margin, 12);
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(`P.IVA ${company.partitaIva} · C.F. ${company.codiceFiscale} · ${company.indirizzo}`, margin, 17.5);

    doc.setTextColor(...accent);
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(10.5);
    doc.text(`${docLabel} · ${docRef}`, pageWidth - margin, 12, { align: 'right' });
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(`Data: ${dateStr}`, pageWidth - margin, 17.5, { align: 'right' });
    return 29;
  }

  doc.setFillColor(...tintColor(primary, 0.94));
  doc.roundedRect(margin, 10, 18, 18, 1.5, 1.5, 'F');
  doc.setDrawColor(...accent);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, 10, 18, 18, 1.5, 1.5, 'S');
  doc.setTextColor(...primary);
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(11);
  doc.text(cust.companyMonogram.slice(0, 5) || 'OMR', margin + 9, 20.5, { align: 'center' });

  doc.setFontSize(13.5);
  doc.text(company.ragioneSociale, margin + 22, 15.5);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(company.indirizzo, margin + 22, 20.5);
  doc.text(`P.IVA / C.F. ${company.partitaIva} · REA ${company.rea} · ${cust.companyTagline || ''}`, margin + 22, 25.2);

  doc.setFillColor(...primary);
  doc.rect(pageWidth - margin - 68, 10, 68, 18, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(9.5);
  doc.text(docLabel, pageWidth - margin - 34, 16.5, { align: 'center' });
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setFontSize(8.8);
  doc.text(`N° ${docRef} del ${dateStr}`, pageWidth - margin - 34, 23, { align: 'center' });

  doc.setDrawColor(...accent);
  doc.setLineWidth(0.7);
  doc.line(margin, 32, pageWidth - margin, 32);
  return 37;
}

function stampPageFooters(doc: SimplePdfWriter, state: AccountingState, footerNote: string): void {
  const cust = state.customization;
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.pageWidthMm;
  const pageHeight = doc.pageHeightMm;
  const margin = 14;
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(footerNote, margin, pageHeight - 9.5, { maxWidth: pageWidth - margin * 2 - 35 });
    doc.setTextColor(...primary);
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.text(`Pag. ${i} di ${pageCount}`, pageWidth - margin, pageHeight - 9.5, { align: 'right' });
  }
}

function finalizePdf(
  doc: SimplePdfWriter,
  filename: string,
  title: string,
  subtitle: string,
  previewSheet: PdfPreviewSheet
): GeneratedPdfDocument {
  const bytes = doc.toBytes();
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  return {
    filename,
    title,
    subtitle,
    blob,
    byteLength: blob.size,
    pageCount: doc.getNumberOfPages(),
    previewSheet,
  };
}

export function generateCourtesyInvoicePdf(
  invoice: ElectronicInvoice,
  state: AccountingState
): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const pageWidth = doc.pageWidthMm;
  const margin = 14;
  const partner = state.partners.find((p) => p.id === invoice.partnerId);
  const docLabel =
    invoice.documentTipo === 'TD04'
      ? 'NOTA DI CREDITO (COPIA CORTESIA)'
      : invoice.direction === 'INTEGRAZIONE_RC'
      ? `INTEGRAZIONE ${invoice.documentTipo} REVERSE CHARGE`
      : 'FATTURA DI CORTESIA';

  let y = drawDocumentHeader(doc, state, docLabel, invoice.documentNumber, formatItalianDate(invoice.issueDate));

  if (cust.courtesyWatermark) {
    doc.saveGraphicsState();
    doc.setTextColor(232, 236, 240);
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(34);
    doc.text(
      invoice.sdiStatus === 'BOZZA' ? 'BOZZA NON EMESSA' : 'COPIA DI CORTESIA',
      pageWidth / 2,
      155,
      { align: 'center', angle: 32 }
    );
    doc.restoreGraphicsState();
  }

  const boxW = (pageWidth - margin * 2 - 6) / 2;
  doc.setFillColor(...tintColor(primary, 0.96));
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, boxW, 31, 1.5, 1.5, 'FD');
  doc.roundedRect(margin + boxW + 6, y, boxW, 31, 1.5, 1.5, 'FD');

  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...accent);
  doc.text(invoice.direction === 'INTEGRAZIONE_RC' ? 'FORNITORE CEDENTE' : 'SPETT.LE DESTINATARIO', margin + 3, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(partner?.ragioneSociale ?? 'Controparte', margin + 3, y + 11);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(`${partner?.indirizzo ?? ''} - ${partner?.cap ?? ''} ${partner?.citta ?? ''} (${partner?.provincia ?? ''})`, margin + 3, y + 16);
  doc.text(`P.IVA: ${partner?.partitaIva ?? 'N/D'}  ·  C.F.: ${partner?.codiceFiscale ?? 'N/D'}`, margin + 3, y + 21);
  doc.text(`SDI: ${partner?.codiceSdi ?? '0000000'}  ·  PEC: ${partner?.pec || 'N/D'}`, margin + 3, y + 26);

  const rx = margin + boxW + 9;
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...accent);
  doc.text('DATI DOCUMENTO & TRASMISSIONE SDI', rx, y + 5.5);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setTextColor(30, 41, 59);
  doc.text(`Tipo Documento: ${invoice.documentTipo} (FPR12)`, rx, y + 11);
  doc.text(`Stato SDI: ${invoice.sdiStatus}${invoice.sdiIdentifier ? ` (${invoice.sdiIdentifier})` : ''}`, rx, y + 16);
  doc.text(`Scadenza Pagamento: ${formatItalianDate(invoice.dueDate)}`, rx, y + 21);
  doc.text(`Modalità: ${invoice.paymentMethod.replace(/_/g, ' ')}`, rx, y + 26);
  y += 37;

  if (invoice.causale) {
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...primary);
    doc.text(`Causale: ${invoice.causale}`, margin, y);
    y += 5;
  }

  const totals = calculateInvoiceTotals(invoice.lines, invoice.reverseCharge, invoice.reverseChargeNatura, invoice.virtualVatRate ?? 22);
  y = doc.drawTable({
    startY: y,
    marginLeft: margin,
    marginRight: margin,
    fontFamily: cust.pdfFontFamily,
    fontSize: 8.2,
    cellPadding: 2.3,
    headFill: primary,
    headText: [255, 255, 255],
    altFill: tintColor(primary, 0.97),
    head: ['Cod.', 'Descrizione Bene / Servizio', 'Q.tà', 'U.M.', 'Prezzo Unit.', 'Sc.%', 'IVA / Nat.', 'Importo Net.'],
    colWeights: [1.1, 3.0, 0.7, 0.6, 1.15, 0.65, 1.0, 1.2],
    body: invoice.lines.map((l) => [
      l.sku || 'SRV',
      l.description,
      String(l.quantity),
      l.unit,
      formatEuro(l.unitPrice),
      l.discountPct > 0 ? `${l.discountPct}%` : '—',
      invoice.reverseCharge ? `RC ${l.reverseChargeNatura ?? invoice.reverseChargeNatura ?? 'N6.7'}` : `${l.vatRate}%`,
      formatEuro(computeLineNetAmount(l)),
    ]),
    columnStyles: {
      2: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'center' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  }) + 6;

  if (invoice.reverseCharge) {
    const rcInfo = getReverseChargeEntry(invoice.reverseChargeNatura);
    doc.setFillColor(254, 249, 195);
    doc.setDrawColor(202, 138, 4);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 16, 1.5, 1.5, 'FD');
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(133, 77, 14);
    doc.text(`ANNOTAZIONE INVERSIONE CONTABILE (REVERSE CHARGE) — CODICE ${rcInfo.natura}`, margin + 3, y + 5.5);
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(7.8);
    doc.text(
      `Operazione soggetta a Reverse Charge ex ${rcInfo.normative}. IVA integrata teorica ${invoice.virtualVatRate ?? 22}%: ${formatEuro(totals.ivaReverseChargeVirtuale)}.`,
      margin + 3,
      y + 11.5,
      { maxWidth: pageWidth - margin * 2 - 6 }
    );
    y += 21;
  }

  const vatTableEnd = doc.drawTable({
    startY: y,
    marginLeft: margin,
    marginRight: pageWidth / 2 + 4,
    fontFamily: cust.pdfFontFamily,
    fontSize: 7.8,
    cellPadding: 2,
    headFill: accent,
    headText: [255, 255, 255],
    head: ['Aliq. / Natura', 'Imponibile', 'Imposta'],
    body: totals.riepilogoAliquote.map((r) => [
      r.natura ? `0% (${r.natura})` : `${r.vatRate}%`,
      formatEuro(r.imponibile),
      formatEuro(r.imposta),
    ]),
  });

  const totBoxX = pageWidth / 2 + 8;
  const totBoxW = pageWidth - margin - totBoxX;
  doc.setFillColor(...tintColor(primary, 0.94));
  doc.setDrawColor(...primary);
  doc.roundedRect(totBoxX, y, totBoxW, 28, 1.5, 1.5, 'FD');
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text('Totale Imponibile:', totBoxX + 4, y + 7);
  doc.text(formatEuro(totals.imponibile), pageWidth - margin - 4, y + 7, { align: 'right' });
  doc.text('Totale IVA:', totBoxX + 4, y + 13.5);
  doc.text(formatEuro(totals.ivaOrdinaria), pageWidth - margin - 4, y + 13.5, { align: 'right' });
  doc.setDrawColor(...accent);
  doc.line(totBoxX + 4, y + 17, pageWidth - margin - 4, y + 17);
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...primary);
  doc.text('TOTALE DOCUMENTO:', totBoxX + 4, y + 23.5);
  doc.text(formatEuro(totals.totaleDocumento), pageWidth - margin - 4, y + 23.5, { align: 'right' });
  y = Math.max(vatTableEnd, y + 28) + 8;

  const selectedBank =
    (invoice.bankAccountId ? state.company.bankAccounts?.find((b) => b.id === invoice.bankAccountId) : undefined) ??
    state.company.bankAccounts?.find((b) => b.isDefault && b.active) ??
    state.company.bankAccounts?.find((b) => b.active);
  const resolvedIban = selectedBank?.iban || state.company.iban || 'N/D';
  const resolvedBankLabel = selectedBank
    ? `${selectedBank.bankName}${selectedBank.bicSwift ? ` (BIC: ${selectedBank.bicSwift})` : ''} · IBAN: ${resolvedIban}`
    : `IBAN Aziendale: ${resolvedIban}`;

  if (cust.showPaymentBox) {
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 18, 1.5, 1.5, 'S');
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...accent);
    doc.text('COORDINATE BANCARIE E PAGAMENTO', margin + 3, y + 5.5);
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setTextColor(30, 41, 59);
    doc.text(
      `${resolvedBankLabel} · Scadenza: ${formatItalianDate(invoice.dueDate)} · Importo: ${formatEuro(totals.totaleDocumento)}`,
      margin + 3,
      y + 11.5,
      { maxWidth: pageWidth - margin * 2 - 6 }
    );
    y += 22;
  }

  if (cust.showSdiMetadata && invoice.sdiIdentifier) {
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Documento originale inviato allo SDI — ID: ${invoice.sdiIdentifier} · Prog: ${invoice.sdiProgressivo ?? '00001'}`, margin, y);
  }

  stampPageFooters(doc, state, cust.invoiceFooterNote);
  const rcLegalNote = invoice.reverseCharge
    ? `INVERSIONE CONTABILE (REVERSE CHARGE) — ${getReverseChargeEntry(invoice.reverseChargeNatura).natura}: ${getReverseChargeEntry(invoice.reverseChargeNatura).normative}. IVA integrata virtuale (${invoice.virtualVatRate ?? 22}%): ${formatEuro(totals.ivaReverseChargeVirtuale)}.`
    : undefined;
  return finalizePdf(
    doc,
    `Fattura_${invoice.documentNumber}.pdf`,
    `Fattura di Cortesia ${invoice.documentNumber}`,
    `${partner?.ragioneSociale ?? ''} · ${formatEuro(totals.totaleDocumento)}`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva} · REA ${state.company.rea}`,
      tagline: cust.companyTagline,
      docLabel,
      docNumber: invoice.documentNumber,
      docDate: formatItalianDate(invoice.issueDate),
      watermark: cust.courtesyWatermark ? (invoice.sdiStatus === 'BOZZA' ? 'BOZZA NON EMESSA' : 'COPIA DI CORTESIA') : undefined,
      leftCardTitle: invoice.direction === 'INTEGRAZIONE_RC' ? 'FORNITORE CEDENTE' : 'SPETT.LE DESTINATARIO',
      leftCardLines: [
        partner?.ragioneSociale ?? 'Controparte',
        `${partner?.indirizzo ?? ''} · ${partner?.cap ?? ''} ${partner?.citta ?? ''}`,
        `P.IVA: ${partner?.partitaIva ?? 'N/D'} · SDI: ${partner?.codiceSdi ?? '0000000'}`,
      ],
      rightCardTitle: 'DATI DOCUMENTO & BANCA',
      rightCardLines: [
        `Tipo: ${invoice.documentTipo} · Stato SDI: ${invoice.sdiStatus}${invoice.sdiIdentifier ? ` (${invoice.sdiIdentifier})` : ''}`,
        `Scadenza: ${formatItalianDate(invoice.dueDate)} · ${invoice.paymentMethod.replace(/_/g, ' ')}`,
        `${selectedBank ? `${selectedBank.bankName} · ` : ''}IBAN: ${resolvedIban}`,
      ],
      columns: ['Cod.', 'Descrizione', 'Q.tà', 'Prezzo', 'IVA / Nat.', 'Importo'],
      rows: invoice.lines.map((l) => [
        l.sku || 'SRV',
        l.description,
        `${l.quantity} ${l.unit}`,
        formatEuro(l.unitPrice),
        invoice.reverseCharge ? `RC ${l.reverseChargeNatura ?? invoice.reverseChargeNatura ?? 'N6.7'}` : `${l.vatRate}%`,
        formatEuro(computeLineNetAmount(l)),
      ]),
      legalNote: rcLegalNote,
      summaryRows: [
        { label: 'Totale Imponibile', value: formatEuro(totals.imponibile) },
        { label: 'Totale IVA', value: formatEuro(totals.ivaOrdinaria) },
        { label: 'TOTALE DOCUMENTO', value: formatEuro(totals.totaleDocumento), bold: true },
      ],
      footerNote: cust.invoiceFooterNote,
    }
  );
}

export function generateDdtPdf(ddt: TransportDocument, state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const pageWidth = doc.pageWidthMm;
  const margin = 14;
  const partner = state.partners.find((p) => p.id === ddt.partnerId);

  let y = drawDocumentHeader(doc, state, 'DOCUMENTO DI TRASPORTO (D.D.T.)', ddt.ddtNumber, formatItalianDate(ddt.issueDate));
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text('Emesso ai sensi del D.P.R. 14 agosto 1996 n. 472 e successive modificazioni', margin, y);
  y += 4;

  const boxW = (pageWidth - margin * 2 - 6) / 2;
  doc.setFillColor(...tintColor(primary, 0.96));
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, boxW, 27, 1.5, 1.5, 'FD');
  doc.roundedRect(margin + boxW + 6, y, boxW, 27, 1.5, 1.5, 'FD');

  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...accent);
  doc.text('CESSIONARIO / DESTINATARIO', margin + 3, y + 5.5);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(partner?.ragioneSociale ?? 'Destinatario', margin + 3, y + 11);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(`${partner?.indirizzo ?? ''} · ${partner?.cap ?? ''} ${partner?.citta ?? ''} (${partner?.provincia ?? ''})`, margin + 3, y + 16.5);
  doc.text(`P.IVA: ${partner?.partitaIva ?? 'N/D'}`, margin + 3, y + 22);

  const rx = margin + boxW + 9;
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setTextColor(...accent);
  doc.text('LUOGO DI DESTINAZIONE MERCE', rx, y + 5.5);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setTextColor(30, 41, 59);
  doc.text(ddt.destinationAddress || partner?.indirizzo || 'Stesso indirizzo', rx, y + 12, { maxWidth: boxW - 6 });
  doc.text(`Causale Trasporto: ${ddt.transportCausal}`, rx, y + 22);
  y += 32;

  const head = cust.showPricesOnDdt
    ? ['SKU', 'Descrizione Merce', 'U.M.', 'Quantità', 'Prezzo Unit.', 'Valore']
    : ['SKU', 'Descrizione Merce', 'U.M.', 'Quantità'];
  const body = ddt.lines.map((l) =>
    cust.showPricesOnDdt
      ? [l.sku, l.description, l.unit, String(l.quantity), formatEuro(l.unitPrice), formatEuro(l.quantity * l.unitPrice)]
      : [l.sku, l.description, l.unit, String(l.quantity)]
  );
  y = doc.drawTable({
    startY: y,
    marginLeft: margin,
    marginRight: margin,
    fontFamily: cust.pdfFontFamily,
    fontSize: 8.3,
    cellPadding: 2.3,
    headFill: primary,
    headText: [255, 255, 255],
    altFill: tintColor(primary, 0.97),
    head,
    body,
    colWeights: cust.showPricesOnDdt ? [1.2, 3.2, 0.7, 0.9, 1.2, 1.2] : [1.3, 4.0, 0.8, 1.0],
    columnStyles: cust.showPricesOnDdt
      ? { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' } }
      : { 3: { halign: 'right', fontStyle: 'bold' } },
  }) + 8;

  doc.setFillColor(...tintColor(primary, 0.96));
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 24, 1.5, 1.5, 'FD');
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...primary);
  doc.text(`Vettore / Trasporto a mezzo: ${ddt.carrierName}`, margin + 3, y + 6);
  doc.text(`Aspetto esteriore dei beni: ${ddt.appearance}`, margin + 3, y + 12);
  doc.text(`Numero Colli: ${ddt.packagesCount}   ·   Peso Lordo: ${ddt.grossWeightKg.toFixed(1)} Kg   ·   Inizio: ${ddt.transportStartedAt}`, margin + 3, y + 18);
  y += 30;

  if (ddt.notes) {
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(8.2);
    doc.text(`Annotazioni: ${ddt.notes}`, margin, y);
    y += 7;
  }

  const sigW = (pageWidth - margin * 2 - 8) / 3;
  ['Firma Conducente / Vettore', 'Firma Mittente / Magazzino', 'Firma Destinatario per Ricevuta'].forEach((label, idx) => {
    const sx = margin + idx * (sigW + 4);
    doc.setDrawColor(148, 163, 184);
    doc.rect(sx, y, sigW, 18);
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, sx + 2.5, y + 4.5);
  });

  stampPageFooters(doc, state, cust.ddtFooterNote);
  return finalizePdf(
    doc,
    `DDT_${ddt.ddtNumber}.pdf`,
    `Documento di Trasporto ${ddt.ddtNumber}`,
    `${partner?.ragioneSociale ?? ''} · ${ddt.packagesCount} colli`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva} · REA ${state.company.rea}`,
      tagline: cust.companyTagline,
      docLabel: 'DOCUMENTO DI TRASPORTO (D.D.T.)',
      docNumber: ddt.ddtNumber,
      docDate: formatItalianDate(ddt.issueDate),
      leftCardTitle: 'CESSIONARIO / DESTINATARIO',
      leftCardLines: [
        partner?.ragioneSociale ?? 'Destinatario',
        `${partner?.indirizzo ?? ''} · ${partner?.cap ?? ''} ${partner?.citta ?? ''}`,
        `P.IVA: ${partner?.partitaIva ?? 'N/D'}`,
      ],
      rightCardTitle: 'TRASPORTO & DESTINAZIONE',
      rightCardLines: [
        ddt.destinationAddress || partner?.indirizzo || 'Stesso indirizzo',
        `Causale: ${ddt.transportCausal} · Vettore: ${ddt.carrierName}`,
        `${ddt.packagesCount} colli · ${ddt.grossWeightKg.toFixed(1)} Kg · Partenza: ${ddt.transportStartedAt}`,
      ],
      columns: head,
      rows: body,
      legalNote: `Aspetto esteriore dei beni: ${ddt.appearance}${ddt.notes ? ` · Note: ${ddt.notes}` : ''}`,
      footerNote: cust.ddtFooterNote,
    }
  );
}

export function generatePrimaNotaPdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'landscape');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const margin = 14;
  const accMap = new Map(state.accounts.map((a) => [a.code, a.name]));
  const y = drawDocumentHeader(doc, state, 'LIBRO GIORNALE / PRIMA NOTA', 'ES-2026', formatItalianDate('2026-11-19'));

  const rows: string[][] = [];
  let grandDebit = 0;
  let grandCredit = 0;
  for (const entry of state.journalEntries) {
    for (const line of entry.lines) {
      grandDebit += line.debit;
      grandCredit += line.credit;
      rows.push([
        `#${String(entry.entryNumber).padStart(4, '0')}`,
        formatItalianDate(entry.date),
        entry.documentRef + (entry.reverseCharge ? ` [RC ${entry.reverseChargeNatura ?? ''}]` : ''),
        `${line.accountCode} · ${accMap.get(line.accountCode) ?? 'Conto'}`,
        line.note || entry.description,
        line.debit > 0 ? formatEuro(line.debit) : '',
        line.credit > 0 ? formatEuro(line.credit) : '',
      ]);
    }
  }

  const endY = doc.drawTable({
    startY: y,
    marginLeft: margin,
    marginRight: margin,
    fontFamily: cust.pdfFontFamily,
    fontSize: 7.6,
    cellPadding: 2,
    headFill: primary,
    headText: [255, 255, 255],
    altFill: tintColor(primary, 0.97),
    head: ['N°Reg', 'Data', 'Documento', 'Conto', 'Descrizione', 'Dare (€)', 'Avere (€)'],
    colWeights: [0.8, 1.0, 1.5, 2.2, 3.0, 1.2, 1.2],
    body: rows,
    foot: ['', '', '', '', 'TOTALE PROGRESSIVO PARTITA DOPPIA', formatEuro(grandDebit), formatEuro(grandCredit)],
    columnStyles: { 5: { halign: 'right' }, 6: { halign: 'right' } },
  });

  if (cust.showAuditSignature) {
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Stampa contabile prodotta da ${cust.workstationId} · Responsabile: ${cust.administrativeOfficer}`,
      margin,
      Math.min(endY + 8, doc.pageHeightMm - 18)
    );
  }

  stampPageFooters(doc, state, 'Registro Prima Nota — Conservazione Contabile Art. 2214 C.C.');
  return finalizePdf(
    doc,
    'Libro_Giornale_Prima_Nota_2026.pdf',
    'Stampa Contabile: Libro Giornale / Prima Nota',
    `${state.journalEntries.length} registrazioni · Dare/Avere ${formatEuro(grandDebit)}`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva}`,
      tagline: cust.companyTagline,
      docLabel: 'LIBRO GIORNALE / PRIMA NOTA',
      docNumber: 'ES-2026',
      docDate: formatItalianDate('2026-11-19'),
      columns: ['N°Reg', 'Data', 'Documento', 'Conto', 'Descrizione', 'Dare (€)', 'Avere (€)'],
      rows: rows.slice(0, 40),
      summaryRows: [
        { label: 'Totale Dare', value: formatEuro(grandDebit) },
        { label: 'Totale Avere', value: formatEuro(grandCredit), bold: true },
      ],
      footerNote: 'Registro Prima Nota — Conservazione Contabile Art. 2214 C.C.',
    }
  );
}

export function generatePianoContiPdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const balances = computeAccountBalances(state.accounts, state.journalEntries);
  const y = drawDocumentHeader(doc, state, 'PIANO DEI CONTI E SALDI', 'PDC-2026', formatItalianDate('2026-11-19'));
  const rows = balances.map((b) => [
    b.account.code,
    b.account.name,
    b.account.ceeCode,
    b.account.section,
    formatEuro(b.totalDebit),
    formatEuro(b.totalCredit),
    formatEuro(b.balance),
  ]);

  doc.drawTable({
    startY: y,
    marginLeft: 14,
    marginRight: 14,
    fontFamily: cust.pdfFontFamily,
    fontSize: 7.8,
    cellPadding: 2,
    headFill: primary,
    headText: [255, 255, 255],
    altFill: tintColor(primary, 0.97),
    head: ['Cod.', 'Conto', 'Voce CEE', 'Sezione', 'Dare', 'Avere', 'Saldo'],
    colWeights: [0.8, 2.7, 1.1, 1.3, 1.2, 1.2, 1.2],
    body: rows,
    columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } },
  });

  stampPageFooters(doc, state, `Piano dei Conti Civilistico · Responsabile: ${cust.administrativeOfficer}`);
  return finalizePdf(
    doc,
    'Piano_dei_Conti_Saldi_2026.pdf',
    'Stampa Contabile: Piano dei Conti e Saldi',
    `${balances.length} conti contabili`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva}`,
      tagline: cust.companyTagline,
      docLabel: 'PIANO DEI CONTI E SALDI',
      docNumber: 'PDC-2026',
      docDate: formatItalianDate('2026-11-19'),
      columns: ['Cod.', 'Conto', 'Voce CEE', 'Sezione', 'Dare', 'Avere', 'Saldo'],
      rows,
      footerNote: `Piano dei Conti Civilistico · Responsabile: ${cust.administrativeOfficer}`,
    }
  );
}

export function generateBilancioIvaPdf(state: AccountingState, periodLabel = '2026-11'): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const bilancio = computeBilancioCEE(state.accounts, state.journalEntries);
  const iva = computeLiquidazioneIva(state.accounts, state.journalEntries, periodLabel === 'TUTTO' ? undefined : periodLabel);
  let y = drawDocumentHeader(doc, state, 'BILANCIO CEE & LIQUIDAZIONE IVA', periodLabel, formatItalianDate('2026-11-19'));

  y = doc.drawTable({
    startY: y,
    marginLeft: 14,
    marginRight: 14,
    fontFamily: cust.pdfFontFamily,
    fontSize: 8,
    cellPadding: 2.1,
    headFill: primary,
    headText: [255, 255, 255],
    head: ['Sezione Stato Patrimoniale Art. 2424 C.C.', 'Voce CEE', 'Importo (€)'],
    colWeights: [3.6, 1.2, 1.3],
    body: [
      ...bilancio.statoPatrimoniale.bySection.ATTIVO.map((r) => [`ATTIVO · ${r.account.name}`, r.account.ceeCode, formatEuro(r.balance)]),
      ['TOTALE ATTIVO', '', formatEuro(bilancio.statoPatrimoniale.totaleAttivo)],
      ...bilancio.statoPatrimoniale.bySection.PATRIMONIO_NETTO.map((r) => [`NETTO · ${r.account.name}`, r.account.ceeCode, formatEuro(r.balance)]),
      ["NETTO · Utile / Perdita d'Esercizio", 'SP A.IX', formatEuro(bilancio.statoPatrimoniale.risultatoEsercizio)],
      ...bilancio.statoPatrimoniale.bySection.PASSIVO.map((r) => [`PASSIVO · ${r.account.name}`, r.account.ceeCode, formatEuro(r.balance)]),
      ['TOTALE PASSIVO E PATRIMONIO NETTO', '', formatEuro(bilancio.statoPatrimoniale.totalePassivoENetto)],
    ],
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
  }) + 6;

  doc.drawTable({
    startY: y,
    marginLeft: 14,
    marginRight: 14,
    fontFamily: cust.pdfFontFamily,
    fontSize: 8,
    cellPadding: 2.1,
    headFill: accent,
    headText: [255, 255, 255],
    head: ['Conto Economico Art. 2425 C.C. & Liquidazione IVA', 'Riferimento', 'Importo (€)'],
    colWeights: [3.6, 1.2, 1.3],
    body: [
      ['A) Valore della Produzione (Ricavi)', 'CE A', formatEuro(bilancio.contoEconomico.valoreProduzione)],
      ['B) Costi della Produzione', 'CE B', formatEuro(bilancio.contoEconomico.costiProduzione)],
      ['Risultato Ante Imposte (A - B)', 'CE A-B', formatEuro(bilancio.contoEconomico.risultatoAnteImposte)],
      ['IVA a Debito Periodo', 'Conto 2150', formatEuro(iva.ivaDebito)],
      ['IVA a Credito Periodo', 'Conto 1150', formatEuro(iva.ivaCredito)],
      [
        iva.stato === 'A_DEBITO' ? 'Saldo IVA da Versare (F24)' : 'Saldo IVA a Credito a Riporto',
        'DPR 633/72',
        formatEuro(Math.abs(iva.saldoIva)),
      ],
    ],
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
  });

  stampPageFooters(doc, state, `Bilancio CEE e Prospetto IVA · Responsabile: ${cust.administrativeOfficer}`);
  return finalizePdf(
    doc,
    `Bilancio_CEE_IVA_${periodLabel}.pdf`,
    'Stampa Contabile: Bilancio CEE & Liquidazione IVA',
    `Attivo ${formatEuro(bilancio.statoPatrimoniale.totaleAttivo)} · Utile ${formatEuro(bilancio.contoEconomico.risultatoAnteImposte)}`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva}`,
      tagline: cust.companyTagline,
      docLabel: 'BILANCIO CEE & LIQUIDAZIONE IVA',
      docNumber: periodLabel,
      docDate: formatItalianDate('2026-11-19'),
      columns: ['Sezione / Voce', 'Riferimento', 'Importo (€)'],
      rows: [
        ['TOTALE ATTIVO (SP Art. 2424)', 'SP ATTIVO', formatEuro(bilancio.statoPatrimoniale.totaleAttivo)],
        ['TOTALE PASSIVO E PATRIMONIO NETTO', 'SP PASSIVO', formatEuro(bilancio.statoPatrimoniale.totalePassivoENetto)],
        ['A) Valore della Produzione', 'CE A', formatEuro(bilancio.contoEconomico.valoreProduzione)],
        ['B) Costi della Produzione', 'CE B', formatEuro(bilancio.contoEconomico.costiProduzione)],
        ['Risultato Ante Imposte (A - B)', 'CE A-B', formatEuro(bilancio.contoEconomico.risultatoAnteImposte)],
        ['IVA a Debito Periodo', 'Conto 2150', formatEuro(iva.ivaDebito)],
        ['IVA a Credito Periodo', 'Conto 1150', formatEuro(iva.ivaCredito)],
      ],
      summaryRows: [
        {
          label: iva.stato === 'A_DEBITO' ? 'Saldo IVA da Versare (F24)' : 'Saldo IVA a Credito a Riporto',
          value: formatEuro(Math.abs(iva.saldoIva)),
          bold: true,
        },
      ],
      footerNote: `Bilancio CEE e Prospetto IVA · Responsabile: ${cust.administrativeOfficer}`,
    }
  );
}

export function generateWarehousePdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const val = computeWarehouseValuation(state.warehouseItems);
  const y = drawDocumentHeader(doc, state, 'INVENTARIO MAGAZZINO OIC 13', 'MAG-CMP', formatItalianDate('2026-11-19'));
  const rows = state.warehouseItems.map((w) => [
    w.sku,
    w.name,
    w.location || 'Centrale',
    `${w.quantity} ${w.unit}`,
    formatEuro(w.averageCost),
    formatEuro(w.quantity * w.averageCost),
  ]);

  doc.drawTable({
    startY: y,
    marginLeft: 14,
    marginRight: 14,
    fontFamily: cust.pdfFontFamily,
    fontSize: 7.9,
    cellPadding: 2.1,
    headFill: primary,
    headText: [255, 255, 255],
    head: ['SKU', 'Descrizione Articolo', 'Ubicazione', 'Giacenza', 'CMP Unit.', 'Valore OIC 13'],
    colWeights: [1.3, 3.0, 1.3, 1.0, 1.1, 1.3],
    body: rows,
    foot: ['', 'TOTALE VALORIZZAZIONE INVENTARIO', '', `${val.totalUnits} u.`, '', formatEuro(val.totalInventoryValue)],
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' } },
  });

  stampPageFooters(doc, state, 'Libro Inventari Magazzino — Criterio Costo Medio Ponderato (OIC 13)');
  return finalizePdf(
    doc,
    'Inventario_Magazzino_OIC13.pdf',
    'Stampa Contabile: Inventario Magazzino OIC 13',
    `${state.warehouseItems.length} articoli · Valore ${formatEuro(val.totalInventoryValue)}`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva}`,
      tagline: cust.companyTagline,
      docLabel: 'INVENTARIO MAGAZZINO OIC 13',
      docNumber: 'MAG-CMP',
      docDate: formatItalianDate('2026-11-19'),
      columns: ['SKU', 'Descrizione Articolo', 'Ubicazione', 'Giacenza', 'CMP Unit.', 'Valore OIC 13'],
      rows,
      summaryRows: [{ label: 'Valore Inventario OIC 13 (CMP)', value: formatEuro(val.totalInventoryValue), bold: true }],
      footerNote: 'Libro Inventari Magazzino — Criterio Costo Medio Ponderato (OIC 13)',
    }
  );
}

export function generateSchedulePdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const partnerMap = new Map(state.partners.map((p) => [p.id, p.ragioneSociale]));
  const summary = computeScheduleSummary(state.scheduleItems, '2026-11-19');
  const y = drawDocumentHeader(doc, state, 'SCADENZARIO CLIENTI E FORNITORI', 'SCA-2026', formatItalianDate('2026-11-19'));
  const rows = [...state.scheduleItems]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((s) => [
      formatItalianDate(s.dueDate),
      s.direction === 'ATTIVA' ? 'INCASSO' : 'PAGAM.',
      partnerMap.get(s.partnerId) ?? 'Controparte',
      s.documentNumber,
      getScheduleStatus(s, '2026-11-19'),
      formatEuro(s.amount),
    ]);

  doc.drawTable({
    startY: y,
    marginLeft: 14,
    marginRight: 14,
    fontFamily: cust.pdfFontFamily,
    fontSize: 7.9,
    cellPadding: 2.1,
    headFill: primary,
    headText: [255, 255, 255],
    head: ['Scadenza', 'Tipo', 'Soggetto', 'Documento', 'Stato', 'Importo (€)'],
    colWeights: [1.1, 0.9, 2.7, 1.3, 1.2, 1.2],
    body: rows,
    foot: [
      '',
      'CREDITI',
      formatEuro(summary.totaleCreditiAperti),
      'DEBITI',
      formatEuro(summary.totaleDebitiAperti),
      `SCAD. ${formatEuro(summary.creditiScaduti + summary.debitiScaduti)}`,
    ],
    columnStyles: { 5: { halign: 'right', fontStyle: 'bold' } },
  });

  stampPageFooters(doc, state, 'Scadenzario Partite Aperte & Saldate — Gestione Tesoreria');
  return finalizePdf(
    doc,
    'Scadenzario_Clienti_Fornitori.pdf',
    'Stampa Contabile: Scadenzario Clienti e Fornitori',
    `${state.scheduleItems.length} partite`,
    {
      layout: cust.pdfLayout,
      primaryColor: cust.pdfPrimaryColor,
      accentColor: cust.pdfAccentColor,
      monogram: cust.companyMonogram || 'OMR',
      companyName: state.company.ragioneSociale,
      companyMeta: `${state.company.indirizzo} · P.IVA ${state.company.partitaIva}`,
      tagline: cust.companyTagline,
      docLabel: 'SCADENZARIO CLIENTI E FORNITORI',
      docNumber: 'SCA-2026',
      docDate: formatItalianDate('2026-11-19'),
      columns: ['Scadenza', 'Tipo', 'Soggetto', 'Documento', 'Stato', 'Importo (€)'],
      rows,
      summaryRows: [
        { label: 'Crediti Aperti v/Clienti', value: formatEuro(summary.totaleCreditiAperti) },
        { label: 'Debiti Aperti v/Fornitori', value: formatEuro(summary.totaleDebitiAperti) },
        { label: 'Totale Partite Scadute', value: formatEuro(summary.creditiScaduti + summary.debitiScaduti), bold: true },
      ],
      footerNote: 'Scadenzario Partite Aperte & Saldate — Gestione Tesoreria',
    }
  );
}


// =========================================================================
// APPLICAZIONE PRINCIPALE REACT
// =========================================================================

const ROUTE_META: Record<ErpRoute, { pgm: string; title: string }> = {
  MENU: { pgm: 'ACG000M', title: 'MENU PRINCIPALE CONTABILITÀ E MAGAZZINO' },
  PRIMA_NOTA: { pgm: 'ACG101R', title: 'GESTIONE PRIMA NOTA E PARTITA DOPPIA' },
  NUOVA_SCRITTURA: { pgm: 'ACG102R', title: 'IMMISSIONE SCRITTURA CONTABILE' },
  PIANO_CONTI: { pgm: 'ACG201R', title: 'PIANO DEI CONTI E SALDI CONTABILI' },
  BILANCIO_IVA: { pgm: 'ACG202R', title: 'BILANCIO CEE (ART. 2424/2425) E LIQUIDAZIONE IVA' },
  MAGAZZINO: { pgm: 'MAG200R', title: 'GESTIONE MAGAZZINO, GIACENZE OIC 13 & BARCODE' },
  MOVIMENTO_MAG: { pgm: 'MAG210R', title: 'MOVIMENTI MAGAZZINO CARICO / SCARICO CMP' },
  FORNITORI: { pgm: 'FOR300R', title: 'ANAGRAFICA FORNITORI E CLIENTI (P.IVA / SDI)' },
  SCADENZARIO: { pgm: 'SCA400R', title: 'SCADENZARIO CLIENTI E FORNITORI' },
  FATTURE_SDI: { pgm: 'SDI500R', title: 'FATTURAZIONE ELETTRONICA SDI, REVERSE CHARGE & CORTESIA PDF' },
  DDT: { pgm: 'DDT600R', title: 'DOCUMENTI DI TRASPORTO (D.D.T. DPR 472/96) & STAMPA PDF' },
  PERSONALIZZAZIONE: { pgm: 'CFG700R', title: 'MOTORE DI PERSONALIZZAZIONE DITTA (P.IVA / RAG.SOC.), TERMINALE & PDF' },
  IMPORT_CSV: { pgm: 'IMP800R', title: 'IMPORTAZIONE DATI DA FILE CSV (CPYFRMIMPF)' },
  LOG_AUDIT: { pgm: 'LOG850R', title: 'REGISTRI AUDIT APPLICATIVO & AMMINISTRATORI (SHA3-512)' },
  EMAIL: { pgm: 'MAL860R', title: 'COMUNICAZIONI EMAIL AZIENDALI (SMTP TLS / OAUTH2 XOAUTH2)' },
  REST_API: { pgm: 'API870R', title: 'INTEGRAZIONE REST API ESTERNA PREZZI, CODICI ARTICOLI & OEM' },
  SIM_RICAMBI: { pgm: 'SIM900R', title: 'SIMULATORE GESTIONE AZIENDA RICAMBI AUTO (AUTORICAMBI ITALIA)' },
  NIS2_GDPR: { pgm: 'SEC950R', title: 'CONFORMITÀ NIS2, GDPR (REG. UE 2016/679) & CRITTOGRAFIA QUANTUM-READY' },
};

export default function App() {
  const {
    state,
    session,
    adminStatus,
    adminUnlocked,
    busy,
    message,
    setMessage,
    refreshFromServer,
    claimAdminPassword,
    loginAdmin,
    logoutAdmin,
    changeAdminPassword,
    updateSystemName,
    postJournalEntry,
    addWarehouseItem,
    registerStockMovement,
    upsertPartner,
    addScheduleItem,
    settleScheduleItem,
    createInvoice,
    sendInvoiceToSdi,
    updateSdiOutcome,
    createDdt,
    convertDdtToInvoice,
    updateCustomization,
    updateCompanyProfile,
    importCsv,
    importCsvFileStreaming,
    resetServerDatabase,
    fetchAuditLogs,
    fetchMailState,
    saveMailConfig,
    testMailConnection,
    sendMailMessage,
    fetchExternalApiState,
    createExternalApiKey,
    revokeExternalApiKey,
    saveExternalConnector,
    runConnectorSync,
    runManualPriceSkuSync,
    loadAutoPartsScenario,
    fetchNis2Report,
    downloadBackupSnapshot,
    fetchGdprReport,
    exportGdprSubjectData,
    anonymizeGdprSubject,
    recordGdprBreach,
    runGdprRetentionSweep,
    fetchCryptoStatus,
    runPqcSelfTest,
  } = useErpClient();

  const [route, setRoute] = useState<ErpRoute>('MENU');
  const [activeMenuId, setActiveMenuId] = useState<MenuId>('MAIN');
  const [routeHistory, setRouteHistory] = useState<ErpRoute[]>([]);
  const [warehouseMode, setWarehouseMode] = useState<WarehouseSubMode>('GIACENZE');
  const [warehouseInitialSearch, setWarehouseInitialSearch] = useState('');
  const [csvTarget, setCsvTarget] = useState<CsvImportTarget>('MAGAZZINO');
  const [preview, setPreview] = useState<DocumentPreviewPayload | null>(null);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const navigateTo = useCallback((next: ErpRoute) => {
    setRoute((prev) => {
      if (prev !== next) {
        setRouteHistory((h) => [...h.slice(-15), prev]);
      }
      return next;
    });
    if (next === 'MAGAZZINO') setWarehouseMode('GIACENZE');
    if (next === 'MOVIMENTO_MAG') setWarehouseMode('REGISTRA_MOVIMENTO');
  }, []);

  const openMenuId = useCallback((menuId: MenuId) => {
    setActiveMenuId(menuId);
    setRoute('MENU');
  }, []);

  const goBackSubmenu = useCallback(() => {
    const parent = getMenuNode(activeMenuId).parentId;
    if (parent) {
      setActiveMenuId(parent);
    }
  }, [activeMenuId]);

  const goBack = useCallback(() => {
    if (route === 'MENU') {
      goBackSubmenu();
      return;
    }
    if (route === 'NUOVA_SCRITTURA') {
      navigateTo('PRIMA_NOTA');
      return;
    }
    if (route === 'MOVIMENTO_MAG' || (route === 'MAGAZZINO' && warehouseMode !== 'GIACENZE')) {
      setWarehouseMode('GIACENZE');
      setRoute('MAGAZZINO');
      return;
    }
    setRouteHistory((h) => {
      if (h.length === 0) {
        setRoute('MENU');
        return h;
      }
      const prev = h[h.length - 1];
      setRoute(prev);
      return h.slice(0, -1);
    });
  }, [route, warehouseMode, navigateTo, goBackSubmenu]);

  useEffect(() => {
    if (!helpModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'F1') {
        e.preventDefault();
        setHelpModalOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [helpModalOpen]);

  const openCsvWithTarget = useCallback(
    (target: CsvImportTarget) => {
      setCsvTarget(target);
      navigateTo('IMPORT_CSV');
    },
    [navigateTo]
  );

  // Listener globale per lettori barcode HID USB/Bluetooth quando l'utente non sta digitando in un campo input
  useBarcodeScanner({
    enabled: Boolean(state && !preview && !barcodeModalOpen && !helpModalOpen),
    onScan: (code) => {
      if (!state) return;
      const item = findWarehouseItemByScan(state.warehouseItems, code);
      if (item) {
        playScannerBeep('ok');
        setWarehouseInitialSearch(item.barcode || item.sku);
        setWarehouseMode('GIACENZE');
        setRoute('MAGAZZINO');
        setMessage({
          type: 'ok',
          text: `CPC5200: Lettura barcode HID ${item.barcode || item.sku} — ${item.name} (Giacenza: ${item.quantity} ${item.unit}).`,
        });
      } else {
        playScannerBeep('error');
        setMessage({
          type: 'error',
          text: `CPF5201: Barcode HID "${code}" non associato ad alcun articolo in magazzino.`,
        });
      }
    },
  });

  const activateMenuOption = useCallback(
    (item: MenuItemDef) => {
      if (item.action.kind === 'SUBMENU') {
        openMenuId(item.action.targetMenu);
        return;
      }
      if (item.action.kind === 'ROUTE') {
        navigateTo(item.action.targetRoute);
        return;
      }
      switch (item.action.command) {
        case 'BARCODE':
          setBarcodeModalOpen(true);
          break;
        case 'REFRESH':
          refreshFromServer();
          break;
        case 'RSTLIB':
          resetServerDatabase();
          break;
        case 'HELP':
          setHelpModalOpen(true);
          break;
      }
    },
    [navigateTo, openMenuId, refreshFromServer, resetServerDatabase]
  );

  const handleCommand = useCallback(
    (raw: string) => {
      const cmd = raw.trim().toUpperCase();

      if (route === 'MENU' && ['1', '2', '3', '4'].includes(cmd)) {
        const opt = resolveMenuOption(activeMenuId, cmd);
        if (opt) {
          activateMenuOption(opt);
          return;
        }
        setMessage({
          type: 'error',
          text: `CPF0006: Opzione "${cmd}" non presente nel menu corrente ${getMenuNode(activeMenuId).pgmId}.`,
        });
        return;
      }

      const targetSubmenu = resolveSubmenuCommand(cmd);
      if (targetSubmenu) {
        if (targetSubmenu === 'MAIN') {
          setRouteHistory([]);
        }
        openMenuId(targetSubmenu);
        return;
      }

      if (cmd === 'WRKPNT') return navigateTo('PRIMA_NOTA');
      if (cmd === 'ADDJRN') return navigateTo('NUOVA_SCRITTURA');
      if (cmd === 'DSPPDC') return navigateTo('PIANO_CONTI');
      if (cmd === 'DSPBIL') return navigateTo('BILANCIO_IVA');
      if (cmd === 'WRKMAG') return navigateTo('MAGAZZINO');
      if (cmd === 'WRKMOV') return navigateTo('MOVIMENTO_MAG');
      if (cmd === 'WRKFOR') return navigateTo('FORNITORI');
      if (cmd === 'WRKSCA') return navigateTo('SCADENZARIO');
      if (cmd === 'WRKSDI' || cmd === 'WRKFATT') return navigateTo('FATTURE_SDI');
      if (cmd === 'WRKDDT') return navigateTo('DDT');
      if (cmd === 'WRKCFG' || cmd === 'CUSTOM') return navigateTo('PERSONALIZZAZIONE');
      if (cmd === 'CPYFRMIMPF' || cmd === 'WRKIMP' || cmd === 'IMPCSV') {
        return navigateTo('IMPORT_CSV');
      }
      if (cmd === 'WRKLOG' || cmd === 'AUDIT' || cmd === 'LOG') {
        return navigateTo('LOG_AUDIT');
      }
      if (cmd === 'WRKMAIL' || cmd === 'MAIL' || cmd === 'SMTP') {
        return navigateTo('EMAIL');
      }
      if (cmd === 'WRKREST' || cmd === 'REST' || cmd === 'API') {
        return navigateTo('REST_API');
      }
      if (cmd === 'SIMAUTO' || cmd === 'RICAMBI' || cmd === 'AUTOPARTS') {
        return navigateTo('SIM_RICAMBI');
      }
      if (cmd === 'NIS2' || cmd === 'GDPR' || cmd === 'PQC' || cmd === 'CRYPTO') {
        return navigateTo('NIS2_GDPR');
      }
      if (cmd === 'BARCODE' || cmd === 'SCAN' || cmd === 'F8') {
        setBarcodeModalOpen(true);
        return;
      }
      if (cmd === 'HELP' || cmd === 'AIUTO' || cmd === 'F1') {
        setHelpModalOpen(true);
        return;
      }
      if (cmd === '90' || cmd === 'RSTLIB') {
        resetServerDatabase();
        return;
      }
      if (cmd === 'F5' || cmd === 'REFRESH') {
        refreshFromServer();
        return;
      }

      setMessage({
        type: 'error',
        text: `CPF0006: Comando o opzione "${cmd}" non riconosciuta. Usare 1-4 nel menu attivo oppure WRKPNT, WRKMAG, WRKCFG, GO CONTAB, GO MAGAZ, GO INTEG, GO SISTEM, GO MAIN.`,
      });
    },
    [
      route,
      activeMenuId,
      activateMenuOption,
      openMenuId,
      navigateTo,
      refreshFromServer,
      resetServerDatabase,
      setMessage,
    ]
  );

  const functionKeys: FunctionKeyDef[] = useMemo(() => {
    const keys: FunctionKeyDef[] = [
      {
        key: 'F1',
        label: 'F1=Aiuto',
        onClick: () => setHelpModalOpen(true),
      },
      {
        key: 'F2',
        label: 'F2=Log Audit',
        onClick: () => navigateTo('LOG_AUDIT'),
      },
    ];

    if (route !== 'MENU' || activeMenuId !== 'MAIN') {
      keys.push({
        key: 'F3',
        label: 'F3=Menu',
        onClick: () => {
          setRouteHistory([]);
          openMenuId('MAIN');
        },
      });
    } else {
      keys.push({
        key: 'F3',
        label: 'F3=Prima Nota',
        onClick: () => navigateTo('PRIMA_NOTA'),
      });
    }

    keys.push({
      key: 'F4',
      label: 'F4=Email SMTP/OAuth2',
      onClick: () => navigateTo('EMAIL'),
    });

    keys.push({
      key: 'F5',
      label: 'F5=Aggiorna',
      onClick: () => refreshFromServer(),
    });

    if (route === 'PRIMA_NOTA') {
      keys.push({
        key: 'F6',
        label: 'F6=Nuova Scrittura',
        onClick: () => navigateTo('NUOVA_SCRITTURA'),
      });
    } else if (route === 'MAGAZZINO' || route === 'MOVIMENTO_MAG') {
      keys.push({
        key: 'F6',
        label: 'F6=Nuovo Articolo',
        onClick: () => {
          setRoute('MAGAZZINO');
          setWarehouseMode('NUOVO_ARTICOLO');
        },
      });
    } else if (route !== 'MENU') {
      keys.push({
        key: 'F6',
        label: 'F6=Import CSV',
        onClick: () => navigateTo('IMPORT_CSV'),
      });
    } else {
      keys.push({
        key: 'F6',
        label: 'F6=Nuova Scrittura',
        onClick: () => navigateTo('NUOVA_SCRITTURA'),
      });
    }

    keys.push({
      key: 'F7',
      label: 'F7=REST API SKU',
      onClick: () => navigateTo('REST_API'),
    });

    keys.push({
      key: 'F8',
      label: 'F8=Barcode',
      onClick: () => setBarcodeModalOpen(true),
    });

    keys.push({
      key: 'F9',
      label: 'F9=Sim. Ricambi',
      onClick: () => navigateTo('SIM_RICAMBI'),
    });

    keys.push({
      key: 'F10',
      label: 'F10=NIS2/GDPR/PQC',
      onClick: () => navigateTo('NIS2_GDPR'),
    });

    keys.push({
      key: 'F11',
      label: 'F11=Personalizza',
      onClick: () => navigateTo('PERSONALIZZAZIONE'),
    });

    if (route !== 'MENU' || activeMenuId !== 'MAIN') {
      keys.push({
        key: 'F12',
        label: 'F12=Indietro',
        onClick: goBack,
      });
    } else {
      keys.push({
        key: 'F12',
        label: 'F12=Fatture SDI',
        onClick: () => navigateTo('FATTURE_SDI'),
      });
    }

    return keys;
  }, [route, activeMenuId, navigateTo, openMenuId, refreshFromServer, goBack]);

  if (!state) {
    return (
      <div className="min-h-screen bg-[#020503] text-[#4ade80] flex items-center justify-center p-6 font-mono text-sm">
        <div className="border border-[#166534] bg-[#040a05] p-6 space-y-2 max-w-md w-full">
          <div className="text-[#22d3ee] font-semibold">
            {session.systemName} · SESSIONE {session.workstation}
          </div>
          <div>{message.text}</div>
        </div>
      </div>
    );
  }

  const activeMenuNode = getMenuNode(activeMenuId);
  const meta =
    route === 'MENU'
      ? { pgm: activeMenuNode.pgmId, title: activeMenuNode.title }
      : ROUTE_META[route];

  return (
    <>
      <TerminalFrame
        programId={meta.pgm}
        screenTitle={meta.title}
        company={state.company}
        customization={state.customization}
        session={session}
        busy={busy}
        message={message}
        functionKeys={functionKeys}
        disableGlobalKeys={Boolean(preview || barcodeModalOpen || helpModalOpen)}
        onCommandSubmit={handleCommand}
      >
        {route === 'MENU' && (
          <MenuScreen
            state={state}
            activeMenuId={activeMenuId}
            adminUnlocked={adminUnlocked}
            onActivateOption={activateMenuOption}
            onNavigateSubmenu={openMenuId}
            onGoBackSubmenu={goBackSubmenu}
          />
        )}

        {(route === 'PRIMA_NOTA' || route === 'NUOVA_SCRITTURA') && (
          <JournalScreen
            state={state}
            mode={route === 'NUOVA_SCRITTURA' ? 'CREATE' : 'LIST'}
            onSetMode={(m) => navigateTo(m === 'CREATE' ? 'NUOVA_SCRITTURA' : 'PRIMA_NOTA')}
            onPostEntry={postJournalEntry}
            onOpenPreview={setPreview}
          />
        )}

        {(route === 'PIANO_CONTI' || route === 'BILANCIO_IVA') && (
          <LedgerAndBalanceScreen
            state={state}
            view={route}
            onSwitchView={(v) => navigateTo(v)}
            onOpenPreview={setPreview}
          />
        )}

        {(route === 'MAGAZZINO' || route === 'MOVIMENTO_MAG') && (
          <WarehouseScreen
            state={state}
            mode={warehouseMode}
            initialSearchQuery={warehouseInitialSearch}
            onSetMode={(m) => {
              setWarehouseMode(m);
              if (m === 'REGISTRA_MOVIMENTO') setRoute('MOVIMENTO_MAG');
              else setRoute('MAGAZZINO');
            }}
            onAddItem={addWarehouseItem}
            onRegisterMovement={registerStockMovement}
            onOpenPreview={setPreview}
            onGoToCsvImport={() => openCsvWithTarget('MAGAZZINO')}
          />
        )}

        {route === 'FORNITORI' && (
          <PartnersScreen
            state={state}
            onUpsertPartner={upsertPartner}
            onGoToCsvImport={() => openCsvWithTarget('PARTNERS')}
          />
        )}

        {route === 'SCADENZARIO' && (
          <ScheduleScreen
            state={state}
            onAddSchedule={addScheduleItem}
            onSettleSchedule={settleScheduleItem}
            onOpenPreview={setPreview}
          />
        )}

        {route === 'FATTURE_SDI' && (
          <InvoicesSdiScreen
            state={state}
            onCreateInvoice={createInvoice}
            onSendToSdi={sendInvoiceToSdi}
            onUpdateSdiOutcome={updateSdiOutcome}
            onOpenPreview={setPreview}
          />
        )}

        {route === 'DDT' && (
          <DdtScreen
            state={state}
            onCreateDdt={createDdt}
            onConvertToInvoice={convertDdtToInvoice}
            onOpenPreview={setPreview}
            onGoToInvoices={() => navigateTo('FATTURE_SDI')}
          />
        )}

        {route === 'PERSONALIZZAZIONE' && (
          <CustomizationScreen
            state={state}
            adminStatus={adminStatus}
            adminUnlocked={adminUnlocked}
            onClaimAdminPassword={claimAdminPassword}
            onLoginAdmin={loginAdmin}
            onLogoutAdmin={logoutAdmin}
            onChangeAdminPassword={changeAdminPassword}
            onUpdateSystemName={updateSystemName}
            onSaveCustomization={updateCustomization}
            onSaveCompany={updateCompanyProfile}
            onOpenPreview={setPreview}
          />
        )}

        {route === 'IMPORT_CSV' && (
          <ImportCsvScreen
            initialTarget={csvTarget}
            presets={state.customization.csvMappingPresets ?? []}
            onSavePresets={(csvMappingPresets) => updateCustomization({ csvMappingPresets })}
            onImportCsv={importCsv}
            onImportCsvFileStreaming={importCsvFileStreaming}
            onNavigateToArchive={(target) => {
              if (target === 'MAGAZZINO') navigateTo('MAGAZZINO');
              else if (target === 'PARTNERS') navigateTo('FORNITORI');
              else if (target === 'SCADENZARIO') navigateTo('SCADENZARIO');
              else navigateTo('PRIMA_NOTA');
            }}
          />
        )}

        {route === 'LOG_AUDIT' && (
          <AuditLogsScreen
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchLogs={fetchAuditLogs}
          />
        )}

        {route === 'EMAIL' && (
          <MailScreen
            companyName={state.company.ragioneSociale}
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchMailState={fetchMailState}
            onSaveMailConfig={saveMailConfig}
            onTestMailConnection={testMailConnection}
            onSendMail={sendMailMessage}
          />
        )}

        {route === 'REST_API' && (
          <ExternalRestScreen
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchExternalState={fetchExternalApiState}
            onCreateApiKey={createExternalApiKey}
            onRevokeApiKey={revokeExternalApiKey}
            onSaveConnector={saveExternalConnector}
            onRunConnectorSync={runConnectorSync}
            onRunManualSync={runManualPriceSkuSync}
          />
        )}

        {route === 'SIM_RICAMBI' && (
          <AutoPartsSimScreen
            state={state}
            onLoadScenario={loadAutoPartsScenario}
            onSyncPricesSample={() =>
              runManualPriceSkuSync(AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE, true)
            }
            onRegisterBarcodeMovement={async (itemId) => {
              const target = state.warehouseItems.find((w) => w.id === itemId);
              if (!target) return { ok: false, error: 'Articolo non trovato' };
              return registerStockMovement({
                date: '2026-11-19',
                itemId: target.id,
                type: 'CARICO',
                quantity: 10,
                unitCost: target.lastPurchaseCost || target.averageCost,
                documentRef: 'BARCODE-SIM-2026',
                note: 'Carico rapido simulatore ricambi auto',
              });
            }}
            onSendSimulatedEmail={(to, subject, textBody) =>
              sendMailMessage({ to, subject, textBody, simulateIfDisabled: true })
            }
            onNavigate={navigateTo}
          />
        )}

        {route === 'NIS2_GDPR' && (
          <Nis2GdprCryptoScreen
            state={state}
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchNis2Report={fetchNis2Report}
            onDownloadBackupSnapshot={downloadBackupSnapshot}
            onFetchGdprReport={fetchGdprReport}
            onExportGdprSubject={exportGdprSubjectData}
            onAnonymizeGdprSubject={anonymizeGdprSubject}
            onRecordGdprBreach={recordGdprBreach}
            onRunGdprRetentionSweep={runGdprRetentionSweep}
            onFetchCryptoStatus={fetchCryptoStatus}
            onRunPqcSelfTest={runPqcSelfTest}
          />
        )}
      </TerminalFrame>

      <BarcodeScannerModal
        open={barcodeModalOpen}
        state={state}
        onClose={() => setBarcodeModalOpen(false)}
        onRegisterMovement={registerStockMovement}
        onGoToWarehouseItem={(q) => {
          setWarehouseInitialSearch(q);
          navigateTo('MAGAZZINO');
        }}
      />

      <FunctionKeyHelpModal
        open={helpModalOpen}
        programId={meta.pgm}
        screenTitle={meta.title}
        activeKeys={functionKeys}
        onClose={() => setHelpModalOpen(false)}
      />

      <PdfPreviewModal preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}
