import type {
  JournalCausal,
  PaymentMethod,
  PaymentTerms,
  PartnerType,
  ScheduleDirection,
  VatRate,
  WarehouseItem,
} from '../types/accounting.ts';
import {
  validateCodiceFiscale,
  validateCodiceSdi,
  validatePartitaIva,
} from './italianCompliance.ts';
import { validateBarcodeFormat } from './barcodeSupport.ts';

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
