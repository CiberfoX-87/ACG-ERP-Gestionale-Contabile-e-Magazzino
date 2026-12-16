import fs from 'fs';
import path from 'path';
import type {
  AccountingState,
  BankAccount,
  BusinessPartner,
  CompanyProfile,
  CsvMappingPreset,
  CustomizationProfile,
  DdtLine,
  DocumentTipo,
  ElectronicInvoice,
  ExternalSyncResult,
  GdprDataSubjectExport,
  InvoiceLine,
  JournalCausal,
  JournalEntry,
  JournalLine,
  MovementType,
  PaymentMethod,
  PriceSkuUpdatePayload,
  ReverseChargeNatura,
  ScheduleDirection,
  ScheduleItem,
  SdiStatus,
  TransportDocument,
  VatRate,
  WarehouseItem,
} from '../src/types/accounting.ts';
import { hashSha3_512 } from './quantumCrypto.ts';
import { INITIAL_ACCOUNTING_STATE, REFERENCE_TODAY } from '../src/data/seedData.ts';
import { AUTO_PARTS_SCENARIO_STATE } from '../src/data/autoPartsScenario.ts';
import {
  applyStockMovementCMP,
  buildSettlementJournalEntry,
  validateJournalEntryLines,
} from '../src/utils/accountingEngine.ts';
import {
  roundCurrency,
  validateCodiceFiscale,
  validateCodiceSdi,
  validatePartitaIva,
} from '../src/utils/italianCompliance.ts';
import {
  buildReverseChargeJournalLines,
  calculateInvoiceTotals,
  generateFatturaPaXml,
  validateInvoiceForSdi,
} from '../src/utils/sdiAndReverseCharge.ts';
import { validateBarcodeFormat } from '../src/utils/barcodeSupport.ts';
import {
  CSV_MAX_ROWS,
  CsvColumnDefaults,
  CsvColumnMapping,
  CsvDuplicateMode,
  CsvImportSummary,
  CsvImportTarget,
  StreamingCsvParser,
  parseCsvText,
  parseItalianDecimal,
  parseJournalCausal,
  parsePartnerType,
  parsePaymentMethod,
  parsePaymentTerms,
  parseScheduleDirection,
  parseVatRate,
  parseWarehouseUnit,
  resolveMappedField,
} from '../src/utils/csvEngine.ts';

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
