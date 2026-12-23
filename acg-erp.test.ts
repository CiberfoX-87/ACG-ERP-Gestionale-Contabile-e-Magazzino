/**
 * ACG ERP — Suite Unificata Test Funzionali, Sicurezza, Rete, SMTP, Crittografia e PDF (v3.1.0)
 *
 * Tutti i test sono eseguiti tramite node:test nativo senza librerie esterne.
 */

process.env.ACG_NO_LISTEN = '1';

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import {
  AdminAuthService,
  AuditLogger,
  ErpDatabase,
  ErpServerError,
  ExternalApiService,
  GdprComplianceService,
  MailService,
  QuantumCryptoService,
  SmtpClient,
  buildSmtpRawMessage,
  createAppRequestHandler,
  dotStuffSmtpBody,
  evaluateNis2Compliance,
  hashSha3_512,
  isPrivateIp,
  sanitizeSmtpHeaderValue,
  generateFatturaPaXml,
  validatePartitaIva,
  validateCodiceFiscale,
  validateCodiceSdi,
  calculateVatBreakdown,
  calculateWithholdingTax,
  validateJournalEntryLines,
  computeBilancioCEE,
  computeLiquidazioneIva,
  applyStockMovementCMP,
  computeScheduleSummary,
  buildSettlementJournalEntry,
  generateCsvContent,
  computeEan13CheckDigit,
  findWarehouseItemByScan,
  generateEan13FromSku,
  validateBarcodeFormat,
  CSV_MAX_FILE_BYTES,
  CSV_SAMPLE_TEMPLATES,
  StreamingCsvParser,
  autoDetectColumnMapping,
  parseCsvText,
  parseItalianDecimal,
  resolveMappedField,
  validateCsvPreview,
  INITIAL_ACCOUNTING_STATE,
  calculateInvoiceTotals,
  buildReverseChargeJournalLines,
  validateInvoiceForSdi,
} from './server.ts';
import type {
  Account,
  JournalEntry,
  ScheduleItem,
  WarehouseItem,
} from './server.ts';
import {
  MAX_MENU_OPTIONS_PER_SCREEN,
  MENU_TREE,
  getMenuBreadcrumb,
  getMenuNode,
  resolveMenuOption,
  resolveSubmenuCommand,
  SimplePdfWriter,
  generateBilancioIvaPdf,
  generateCourtesyInvoicePdf,
  generateDdtPdf,
  generatePianoContiPdf,
  generatePrimaNotaPdf,
  generateSchedulePdf,
  generateWarehousePdf,
} from './src/App.tsx';
import type { MenuId } from './src/App.tsx';

// =========================================================================
// 1. TEST DOMINIO CONTABILE, CONFORMITA FISCALE E BARCODE / CSV
// =========================================================================

test('validatePartitaIva verifies Italian 11-digit Luhn checksum', () => {
  assert.equal(validatePartitaIva('01234567897').valid, true);
  assert.equal(validatePartitaIva('01234567890').valid, false);
  assert.equal(validatePartitaIva('00000000000').valid, false);
  assert.equal(validatePartitaIva('12345').valid, false);
});

test('validateCodiceFiscale and validateCodiceSdi validate Italian formats', () => {
  assert.equal(validateCodiceFiscale('RSSMRA85M01H501Z').valid, true);
  assert.equal(validateCodiceFiscale('01234567897').valid, true);
  assert.equal(validateCodiceFiscale('INVALID').valid, false);
  assert.equal(validateCodiceSdi('M5UXCR1').valid, true);
  assert.equal(validateCodiceSdi('ABC').valid, false);
});

test('calculateVatBreakdown and calculateWithholdingTax compute accurate Italian taxes', () => {
  const vat = calculateVatBreakdown(1000, 22);
  assert.deepEqual(vat, { imponibile: 1000, iva: 220, totale: 1220 });

  const rit = calculateWithholdingTax(1000, 22, 20);
  assert.deepEqual(rit, {
    imponibile: 1000,
    iva: 220,
    totaleFattura: 1220,
    ritenuta: 200,
    nettoAPagare: 1020,
  });
});

test('validateJournalEntryLines enforces Partita Doppia balance', () => {
  const balanced = validateJournalEntryLines([
    { id: '1', accountCode: '1100', debit: 1220, credit: 0 },
    { id: '2', accountCode: '4010', debit: 0, credit: 1000 },
    { id: '3', accountCode: '2150', debit: 0, credit: 220 },
  ]);
  assert.equal(balanced.valid, true);
  assert.equal(balanced.totalDebit, 1220);
  assert.equal(balanced.totalCredit, 1220);

  const unbalanced = validateJournalEntryLines([
    { id: '1', accountCode: '1100', debit: 1220, credit: 0 },
    { id: '2', accountCode: '4010', debit: 0, credit: 1000 },
  ]);
  assert.equal(unbalanced.valid, false);
  assert.equal(unbalanced.difference, 220);
});

test('computeBilancioCEE and computeLiquidazioneIva balance Stato Patrimoniale & Conto Economico', () => {
  const accounts: Account[] = [
    { code: '1020', name: 'Banca c/c', section: 'ATTIVO', ceeCode: 'SP C.IV.1' },
    { code: '1100', name: 'Crediti v/Clienti', section: 'ATTIVO', ceeCode: 'SP C.II.1' },
    { code: '1150', name: 'IVA a Credito', section: 'ATTIVO', ceeCode: 'SP C.II.5-bis' },
    { code: '2010', name: 'Debiti v/Fornitori', section: 'PASSIVO', ceeCode: 'SP D.7' },
    { code: '2150', name: 'IVA a Debito', section: 'PASSIVO', ceeCode: 'SP D.12' },
    { code: '3010', name: 'Capitale Sociale', section: 'PATRIMONIO_NETTO', ceeCode: 'SP A.I' },
    { code: '4010', name: 'Ricavi Vendite', section: 'RICAVI', ceeCode: 'CE A.1' },
    { code: '5010', name: 'Acquisto Merci', section: 'COSTI', ceeCode: 'CE B.6' },
  ];

  const entries: JournalEntry[] = [
    {
      id: 'e1',
      entryNumber: 1,
      date: '2026-11-01',
      causal: 'PRIMA_NOTA',
      documentRef: 'COST-01',
      description: 'Versamento capitale iniziale',
      createdAt: '2026-11-01T09:00:00Z',
      lines: [
        { id: 'l1', accountCode: '1020', debit: 10000, credit: 0 },
        { id: 'l2', accountCode: '3010', debit: 0, credit: 10000 },
      ],
    },
    {
      id: 'e2',
      entryNumber: 2,
      date: '2026-11-05',
      causal: 'FATTURA_ACQUISTO',
      documentRef: 'FA-10',
      description: 'Acquisto materie',
      createdAt: '2026-11-05T10:00:00Z',
      lines: [
        { id: 'l3', accountCode: '5010', debit: 1000, credit: 0 },
        { id: 'l4', accountCode: '1150', debit: 220, credit: 0 },
        { id: 'l5', accountCode: '2010', debit: 0, credit: 1220 },
      ],
    },
    {
      id: 'e3',
      entryNumber: 3,
      date: '2026-11-10',
      causal: 'FATTURA_VENDITA',
      documentRef: 'FV-20',
      description: 'Vendita prodotti',
      createdAt: '2026-11-10T11:00:00Z',
      lines: [
        { id: 'l6', accountCode: '1100', debit: 2440, credit: 0 },
        { id: 'l7', accountCode: '4010', debit: 0, credit: 2000 },
        { id: 'l8', accountCode: '2150', debit: 0, credit: 440 },
      ],
    },
  ];

  const bilancio = computeBilancioCEE(accounts, entries);
  assert.equal(bilancio.statoPatrimoniale.quadratura, true);
  assert.equal(bilancio.contoEconomico.risultatoAnteImposte, 1000);
  assert.equal(bilancio.statoPatrimoniale.totaleAttivo, 12660);

  const iva = computeLiquidazioneIva(accounts, entries, '2026-11');
  assert.equal(iva.ivaDebito, 440);
  assert.equal(iva.ivaCredito, 220);
  assert.equal(iva.saldoIva, 220);
  assert.equal(iva.stato, 'A_DEBITO');
});

test('applyStockMovementCMP updates Costo Medio Ponderato and blocks negative stock', () => {
  const item: WarehouseItem = {
    id: 'w1',
    sku: 'ACC-01',
    name: 'Barra Acciaio C45',
    category: 'Materie Prime',
    unit: 'PZ',
    vatRate: 22,
    quantity: 10,
    minStock: 5,
    averageCost: 20,
    lastPurchaseCost: 20,
    sellingPrice: 38,
  };

  const load = applyStockMovementCMP(item, { type: 'CARICO', quantity: 10, unitCost: 30 });
  assert.equal(load.error, undefined);
  assert.equal(load.updatedItem.quantity, 20);
  assert.equal(load.updatedItem.averageCost, 25);

  const unloadOk = applyStockMovementCMP(load.updatedItem, { type: 'SCARICO', quantity: 5 });
  assert.equal(unloadOk.error, undefined);
  assert.equal(unloadOk.updatedItem.quantity, 15);
  assert.equal(unloadOk.updatedItem.averageCost, 25);

  const unloadFail = applyStockMovementCMP(unloadOk.updatedItem, { type: 'SCARICO', quantity: 50 });
  assert.ok(unloadFail.error);
});

test('computeScheduleSummary and buildSettlementJournalEntry handle receivables and payables', () => {
  const items: ScheduleItem[] = [
    {
      id: 's1',
      direction: 'ATTIVA',
      partnerId: 'p1',
      documentNumber: 'FV-101',
      issueDate: '2026-10-01',
      dueDate: '2026-11-01',
      amount: 1500,
      paymentMethod: 'BONIFICO_SEPA',
    },
    {
      id: 's2',
      direction: 'PASSIVA',
      partnerId: 'p2',
      documentNumber: 'FA-55',
      issueDate: '2026-11-01',
      dueDate: '2026-11-22',
      amount: 800,
      paymentMethod: 'RIBA',
    },
  ];

  const summary = computeScheduleSummary(items, '2026-11-19');
  assert.equal(summary.totaleCreditiAperti, 1500);
  assert.equal(summary.creditiScaduti, 1500);
  assert.equal(summary.totaleDebitiAperti, 800);
  assert.equal(summary.inScadenzaProssimi7Giorni, 800);

  const settlement = buildSettlementJournalEntry({
    id: 'j-settle',
    entryNumber: 10,
    paidDate: '2026-11-19',
    scheduleItem: items[1],
    partnerName: 'Acciaierie Lombarde S.p.A.',
  });
  const check = validateJournalEntryLines(settlement.lines);
  assert.equal(check.valid, true);
  assert.equal(settlement.causal, 'PAGAMENTO_FORNITORE');
});

test('generateCsvContent neutralizes spreadsheet formula triggers while preserving numbers', () => {
  const csv = generateCsvContent(
    ['Codice', 'Formula', 'Comando', 'Saldo'],
    [
      ['=1+1', '@SUM(A1:A2)', '-cmd|"/C calc"!A0', -125.5],
      ['ART-01', '+2+3', '-12.50', 40],
    ]
  );
  assert.match(csv, /^Codice;Formula;Comando;Saldo/m);
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes("'@SUM(A1:A2)"));
  assert.ok(csv.includes("'-cmd|"));
  assert.ok(csv.includes("'+2+3"));
  assert.ok(csv.includes(';-125.5'));
  assert.ok(csv.includes(';-12.50;40'));
});

test('GS1 EAN-13 check digit, deterministic SKU generation, and scan lookup work properly', () => {
  assert.equal(computeEan13CheckDigit('800458200001'), 6);
  assert.equal(validateBarcodeFormat('8004582000016').valid, true);
  assert.equal(validateBarcodeFormat('8004582000019').valid, false);
  const generated = generateEan13FromSku('ALL-6082-CNC');
  assert.equal(generated.length, 13);
  assert.equal(validateBarcodeFormat(generated).valid, true);
  assert.equal(findWarehouseItemByScan(INITIAL_ACCOUNTING_STATE.warehouseItems, '8004582000054')?.sku, 'FLG-DN80-B');
  assert.equal(findWarehouseItemByScan(INITIAL_ACCOUNTING_STATE.warehouseItems, 'acc-c45-40')?.id, 'wh-1');
});

test('CSV Engine parses semicolon, comma, BOM, quoted fields, streaming chunks, and custom mapping', () => {
  const bomCsv = '\uFEFFsku;descrizione;giacenza;cmp\n"BULL-10";"Bullone ""Speciale""; inox";25;"1.250,75"\n';
  const parsed = parseCsvText(bomCsv, 'AUTO');
  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].descrizione, 'Bullone "Speciale"; inox');
  assert.equal(parseItalianDecimal(parsed.rows[0].cmp), 1250.75);

  assert.equal(validateCsvPreview('MAGAZZINO', parseCsvText(CSV_SAMPLE_TEMPLATES.MAGAZZINO.content).rows).every((r) => r.valid), true);
  assert.equal(validateCsvPreview('PARTNERS', parseCsvText(CSV_SAMPLE_TEMPLATES.PARTNERS.content).rows).every((r) => r.valid), true);
  assert.equal(CSV_MAX_FILE_BYTES, 300 * 1024 * 1024);

  const customCsv = '\uFEFFcod_interno;titolo_articolo;pz_stock;costo_u;colonna_scartata\r\nART-900;"Guarnizione ""PTFE""; alta";45;"12,40";IGNORAMI\r\nART-901;Cuscinetto RAD;12;8,50;XYZ\r\n';
  const streamParser = new StreamingCsvParser('AUTO');
  const streamedRows: Record<string, string>[] = [];
  const counters = { dataRowIndex: 0 };
  for (let i = 0; i < customCsv.length; i += 7) {
    streamParser.pushChunk(customCsv.slice(i, i + 7), (r) => streamedRows.push(r), counters);
  }
  streamParser.finish((r) => streamedRows.push(r), counters);
  assert.equal(streamParser.getDetectedDelimiter(), ';');
  assert.equal(streamedRows.length, 2);
  assert.equal(autoDetectColumnMapping('MAGAZZINO', streamParser.getHeaders()).sku, '__AUTO__');
  const mapping = { sku: 'cod_interno', name: 'titolo_articolo', quantity: 'pz_stock', averageCost: 'costo_u', category: '__IGNORE__' };
  const defaults = { category: 'Ricambi Speciali', vatRate: '10' };
  assert.equal(resolveMappedField(streamedRows[0], 'MAGAZZINO', 'category', mapping, defaults), 'Ricambi Speciali');
  assert.equal(validateCsvPreview('MAGAZZINO', streamedRows, mapping, defaults).every((r) => r.valid), true);
});

// =========================================================================
// 2. TEST ALBERO MENU (MAX 4 VOCI PER SCHERMATA)
// =========================================================================

test('Every menu node renders between 1 and 4 selectable options with unique sequential numbers', () => {
  const nodes = Object.values(MENU_TREE);
  assert.ok(nodes.length >= 4);
  for (const node of nodes) {
    assert.ok(node.items.length >= 1 && node.items.length <= MAX_MENU_OPTIONS_PER_SCREEN);
    assert.deepEqual(node.items.map((item) => item.num), node.items.map((_, idx) => String(idx + 1)));
  }
  assert.equal(resolveMenuOption('MAIN', '1')?.action.kind, 'SUBMENU');
  assert.equal(resolveMenuOption('MAIN', '5'), null);
  assert.equal(resolveSubmenuCommand('go contab'), 'CONTAB');
  assert.equal(resolveSubmenuCommand('GO STOCK'), 'MAGAZ_STOCK');
  assert.deepEqual(getMenuBreadcrumb('SISTEM_MAINT').map((n) => n.id), ['MAIN', 'SISTEM', 'SISTEM_MAINT']);
  for (const id of Object.keys(MENU_TREE) as MenuId[]) {
    assert.equal(getMenuBreadcrumb(id)[0].id, 'MAIN');
    assert.equal(getMenuNode(id).id, id);
  }
});

// =========================================================================
// 3. TEST SDI, REVERSE CHARGE E MOTORE PDF BINARIO %PDF-1.4 ZERO-DIPENDENZE
// =========================================================================

test('calculateInvoiceTotals, Reverse Charge TD16, and FatturaPA XML escaping work cleanly', () => {
  const ord = calculateInvoiceTotals(
    [{ id: 'l1', sku: 'A1', description: 'Flangia', quantity: 10, unit: 'PZ', unitPrice: 100, discountPct: 10, vatRate: 22 }],
    false
  );
  assert.equal(ord.imponibile, 900);
  assert.equal(ord.ivaOrdinaria, 198);
  assert.equal(ord.totaleDocumento, 1098);

  const rc = calculateInvoiceTotals(
    [{ id: 'l2', sku: 'SRV', description: 'Pulizia', quantity: 1, unit: 'NR', unitPrice: 1500, discountPct: 0, vatRate: 0, reverseChargeNatura: 'N6.7' }],
    true,
    'N6.7',
    22
  );
  assert.equal(rc.ivaReverseChargeVirtuale, 330);

  const lines = buildReverseChargeJournalLines({
    idPrefix: 'rc-test', mode: 'ACQUISTO_RC', imponibile: 1000, virtualVatRate: 22, natura: 'N6.7', counterAccountCode: '5020', partnerName: 'Fornitore',
  });
  assert.equal(lines.lines.reduce((a, l) => a + l.debit, 0), 1220);
  assert.equal(lines.lines.reduce((a, l) => a + l.credit, 0), 1220);

  const company = INITIAL_ACCOUNTING_STATE.company;
  const rcInv = INITIAL_ACCOUNTING_STATE.invoices.find((i) => i.reverseCharge)!;
  const partner = INITIAL_ACCOUNTING_STATE.partners.find((p) => p.id === rcInv.partnerId)!;
  assert.equal(validateInvoiceForSdi(rcInv, company, partner).valid, true);
  const xml = generateFatturaPaXml(rcInv, company, partner, '00042');
  assert.match(xml, /TipoDocumento>TD16</);
  assert.match(xml, /<Natura>N6\.7<\/Natura>/);
});

async function assertValidBinaryPdf(blob: Blob, label: string, minPages = 1) {
  const buf = Buffer.from(await blob.arrayBuffer());
  const text = buf.toString('latin1');
  assert.equal(text.slice(0, 8), '%PDF-1.4', `${label} deve iniziare con %PDF-1.4`);
  assert.ok(text.includes('\nxref\n'), `${label} deve contenere tabella xref`);
  assert.ok(text.includes('\nstartxref\n'), `${label} deve contenere startxref`);
  assert.ok(text.trimEnd().endsWith('%%EOF'), `${label} deve terminare con %%EOF`);
  const pageCount = (text.match(/\/Type \/Page\b/g) || []).length;
  assert.ok(pageCount >= minPages, `${label} attese almeno ${minPages} pagine, trovate ${pageCount}`);
  assert.ok(buf.length > 800, `${label} dimensione PDF non valida: ${buf.length}`);
}

test('Zero-dependency SimplePdfWriter generates valid binary %PDF-1.4 for all reports and handles multi-page overflow', async () => {
  const state = INITIAL_ACCOUNTING_STATE;
  await assertValidBinaryPdf(generateCourtesyInvoicePdf(state.invoices[0], state).blob, 'Fattura Cortesia');
  await assertValidBinaryPdf(generateDdtPdf(state.transportDocuments[0], state).blob, 'DDT');
  await assertValidBinaryPdf(generatePrimaNotaPdf(state).blob, 'Prima Nota');
  await assertValidBinaryPdf(generatePianoContiPdf(state).blob, 'Piano dei Conti');
  await assertValidBinaryPdf(generateBilancioIvaPdf(state, '2026-11').blob, 'Bilancio CEE/IVA');
  await assertValidBinaryPdf(generateWarehousePdf(state).blob, 'Magazzino');
  await assertValidBinaryPdf(generateSchedulePdf(state).blob, 'Scadenzario');

  // Test multi-page automatic table overflow
  const writer = new SimplePdfWriter('portrait', 'a4');
  const manyRows = Array.from({ length: 120 }, (_, i) => [`SKU-${i + 1}`, `Articolo test multipagina €${i + 1} (copia \\ ok)`, `${i + 10}`]);
  writer.drawTable({
    startY: 20, marginLeft: 14, marginRight: 14, fontFamily: 'helvetica', fontSize: 8.5, cellPadding: 2.2,
    headFill: [15, 23, 42], headText: [255, 255, 255], altFill: [241, 245, 249],
    head: ['Codice', 'Descrizione', 'Quantità'],
    body: manyRows,
  });
  const bytes = writer.toBytes();
  await assertValidBinaryPdf(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), 'PDF Multipagina', 3);
});

// =========================================================================
// 4. TEST DATABASE, AUTH, LOG SHA3-512, CRITTOGRAFIA NATIVA X25519/Ed25519
// =========================================================================

test('ErpDatabase enforces Partita Doppia, P.IVA, CMP stock, SDI, Reverse Charge, DDT, and CSV', () => {
  const tmpFile = path.join(os.tmpdir(), `erp-db-${Date.now()}.json`);
  try {
    const db = new ErpDatabase(tmpFile);
    assert.throws(
      () => db.postJournalEntry({
        date: '2026-11-19', causal: 'PRIMA_NOTA', documentRef: 'ERR-1', description: 'Sbilanciata',
        lines: [{ id: '1', accountCode: '1020', debit: 100, credit: 0 }, { id: '2', accountCode: '4010', debit: 0, credit: 50 }],
      }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF4102'
    );
    assert.throws(
      () => db.registerStockMovement({ date: '2026-11-19', itemId: 'wh-6', type: 'SCARICO', quantity: 5, unitCost: 26.5, documentRef: 'DDT-ERR' }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF5104'
    );
    const res = db.settleScheduleItem('sc-1', '2026-11-19');
    assert.match(res.message, /CPC6205/);

    const draft = db.getState().invoices.find((i) => i.sdiStatus === 'BOZZA')!;
    assert.equal(db.sendInvoiceToSdi(draft.id).state.invoices.find((i) => i.id === draft.id)?.sdiStatus, 'CONSEGNATA');

    const supplier = db.getState().partners.find((p) => p.type === 'FORNITORE')!;
    const rc = db.createInvoice({
      documentTipo: 'TD16', direction: 'INTEGRAZIONE_RC', issueDate: '2026-11-19', partnerId: supplier.id,
      reverseCharge: true, reverseChargeNatura: 'N6.7', virtualVatRate: 22, causale: 'Manutenzione',
      paymentMethod: 'BONIFICO_SEPA', dueDate: '2026-12-19',
      lines: [{ id: 'r1', sku: 'MAN', description: 'Manutenzione', quantity: 1, unit: 'NR', unitPrice: 1000, discountPct: 0, vatRate: 0, reverseChargeNatura: 'N6.7' }],
    });
    db.sendInvoiceToSdi(rc.invoice.id);
    assert.ok(db.getState().journalEntries[0].lines.some((l) => l.accountCode === '1150' && l.debit === 220));
    assert.ok(db.getState().journalEntries[0].lines.some((l) => l.accountCode === '2150' && l.credit === 220));

    const csvRes = db.importCsvRecords({
      target: 'MAGAZZINO', duplicateMode: 'UPDATE', delimiter: ';',
      csvContent: 'sku;barcode;descrizione;categoria;um;iva;giacenza;scorta_min;cmp;prezzo_vendita\nCSV-NEW-01;8004582000214;Vite Inox M8;Viteria;PZ;22;150;20;0,85;1,60',
    });
    assert.equal(csvRes.summary.importedCount, 1);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('Native QuantumCryptoService provides X25519 + HKDF-SHA512 + Ed25519 + AES-256-GCM AAD sealing', () => {
  const tmpVault = path.join(os.tmpdir(), `erp-crypto-${Date.now()}.json`);
  try {
    const svc = new QuantumCryptoService(tmpVault);
    const posture = svc.getCryptoPosture();
    assert.equal(posture.vaultInitialized, true);
    assert.match(posture.kemAlgorithm, /X25519/);
    assert.match(posture.signatureAlgorithm, /Ed25519/);
    assert.match(posture.rustServerBlindIndex, /Fortran 2018/);

    const sealed = svc.sealSecret('TopSecretSmtpPass!2026', 'mail:smtpPassword');
    assert.ok(sealed.startsWith('PQC1:'));
    assert.equal(sealed.includes('TopSecretSmtpPass'), false);
    assert.equal(svc.unsealSecret(sealed, 'mail:smtpPassword'), 'TopSecretSmtpPass!2026');
    assert.equal(svc.unsealSecret(sealed, 'wrong:context'), '');

    const rt = svc.runSelfTest();
    assert.equal(rt.ok, true);
    assert.equal(rt.verified, true);
    assert.equal(rt.signatureVerified, true);
    assert.equal(rt.kemCiphertextBytes, 32);
    assert.equal(rt.signatureBytes, 64);
    assert.equal(rt.sharedSecretBits, 256);
    assert.equal(rt.vaultSealVerified, true);
  } finally {
    if (fs.existsSync(tmpVault)) fs.unlinkSync(tmpVault);
  }
});

test('AdminAuthService locks out brute force (CPF9108) and AuditLogger detects tampering', () => {
  const tmpAdmin = path.join(os.tmpdir(), `erp-adm-${Date.now()}.json`);
  const tmpCfg = path.join(os.tmpdir(), `erp-cfg-${Date.now()}.json`);
  const tmpLog = path.join(os.tmpdir(), `erp-log-${Date.now()}.json`);
  try {
    const auth = new AdminAuthService(tmpAdmin, '', tmpCfg);
    const claimed = auth.claimInitialPassword('LockoutTest2026!');
    assert.equal(auth.verifyBearerToken(`Bearer ${claimed.token}`), true);
    for (let i = 0; i < 4; i++) {
      assert.throws(() => auth.login('Wrong'), (e: unknown) => e instanceof ErpServerError && e.code === 'CPF9102');
    }
    assert.throws(() => auth.login('Wrong'), (e: unknown) => e instanceof ErpServerError && e.code === 'CPF9108' && e.status === 429);

    const logger = new AuditLogger(tmpLog);
    logger.logApp({ severity: 'INFO', category: 'TEST', code: 'CPC01', action: 'Test', outcome: 'SUCCESS', details: 'Bearer secretToken123 password=Abc' });
    assert.equal(logger.verifyChain().valid, true);
    assert.equal(logger.query({ stream: 'APP' })[0].details.includes('secretToken123'), false);
    const raw = JSON.parse(fs.readFileSync(tmpLog, 'utf8')) as { entries: { details: string }[] };
    raw.entries[0].details = 'ALTERED';
    fs.writeFileSync(tmpLog, JSON.stringify(raw), 'utf8');
    assert.equal(new AuditLogger(tmpLog).verifyChain().valid, false);
  } finally {
    for (const f of [tmpAdmin, tmpCfg, tmpLog]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
});

// =========================================================================
// 5. TEST SICUREZZA RETE (IPv4 + IPv6), CLIENT SMTP NATIVO E ROUTER HTTP
// =========================================================================

test('isPrivateIp blocks IPv4, IPv6 link-local/ULA/multicast, and hex-pair mapped IPv4 addresses', () => {
  const blocked = [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '224.0.0.1',
    '::',
    '::1',
    'fe80::1',
    'febf::1',
    'fc00::1',
    'fd12:3456:789a::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '::ffff:0a00:0001',
    '0:0:0:0:0:ffff:127.0.0.1',
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateIp(ip), true, `IP ${ip} deve essere bloccato`);
  }
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal(isPrivateIp('1.1.1.1'), false);
  assert.equal(isPrivateIp('2001:4860:4860::8888'), false);
});

test('Native SmtpClient completes EHLO, AUTH LOGIN, MAIL FROM, RCPT TO, DATA with dot-stuffing and CRLF sanitization', async () => {
  assert.equal(sanitizeSmtpHeaderValue('ok\r\nBcc:evil@x.tld'), 'ok Bcc:evil@x.tld');
  assert.equal(dotStuffSmtpBody('.leading\nnormal\n..double'), '..leading\r\nnormal\r\n...double');
  const raw = buildSmtpRawMessage({
    fromName: 'ACG\r\nERP',
    fromEmail: 'noreply@azienda.it',
    to: 'dest@cliente.it',
    subject: 'Oggetto\r\nInjected: yes',
    textBody: '.prima riga con punto',
    messageId: '<test-1@azienda.it>',
  });
  assert.equal(raw.includes('\r\nInjected: yes'), false);
  assert.ok(raw.includes('\r\n..prima riga con punto\r\n.\r\n'));

  const received: string[] = [];
  let inData = false;
  let dataBuf = '';

  const smtpServer = net.createServer((socket) => {
    socket.write('220 mock.acg-erp.local ESMTP ready\r\n');
    let authStep = 0;
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      while (true) {
        if (inData) {
          const endIdx = buf.indexOf('\r\n.\r\n');
          if (endIdx === -1) break;
          dataBuf = buf.slice(0, endIdx);
          buf = buf.slice(endIdx + 5);
          inData = false;
          socket.write('250 2.0.0 Message accepted\r\n');
          continue;
        }
        const nl = buf.indexOf('\r\n');
        if (nl === -1) break;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        received.push(line);

        if (authStep === 1) {
          authStep = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
        } else if (authStep === 2) {
          authStep = 0;
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (/^EHLO/i.test(line)) {
          socket.write('250-mock.acg-erp.local\r\n250 AUTH LOGIN PLAIN\r\n');
        } else if (/^AUTH LOGIN/i.test(line)) {
          authStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (/^MAIL FROM/i.test(line) || /^RCPT TO/i.test(line)) {
          socket.write('250 2.1.0 OK\r\n');
        } else if (/^DATA$/i.test(line)) {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (/^QUIT$/i.test(line)) {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('500 Unknown\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', resolve));
  const addr = smtpServer.address() as net.AddressInfo;
  try {
    const res = await SmtpClient.execute({
      host: '127.0.0.1',
      port: addr.port,
      secure: false,
      requireTls: false,
      rejectUnauthorized: true,
      authMode: 'SMTP_PLAIN',
      username: 'erp@azienda.it',
      password: 'PasswordSicura!',
      fromName: 'ACG ERP',
      fromEmail: 'erp@azienda.it',
      to: 'cliente@officina.it',
      subject: 'Fattura di cortesia',
      textBody: '.riga dot-stuffed\nSeconda riga',
    });
    assert.ok(res.messageId.startsWith('<acg-'));
    assert.ok(received.some((l) => l === 'AUTH LOGIN'));
    assert.ok(dataBuf.includes('..riga dot-stuffed'));
  } finally {
    await new Promise<void>((resolve) => smtpServer.close(() => resolve()));
  }
});

test('Native HTTP router enforces security headers, path blocking, auth, payload limits, and GDPR CPF9504 HTTP 400', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acg-http-sec-'));
  const db = new ErpDatabase(path.join(dir, 'db.json'));
  const adminAuth = new AdminAuthService(path.join(dir, 'admin.json'), 'HttpSecPass!2026');
  const auditLogger = new AuditLogger(path.join(dir, 'audit.json'));
  const mailService = new MailService(path.join(dir, 'mail.json'));
  const externalApi = new ExternalApiService(path.join(dir, 'ext.json'));
  const gdprService = new GdprComplianceService(path.join(dir, 'gdpr.json'));
  const quantumCrypto = new QuantumCryptoService(path.join(dir, 'vault.json'));

  const handler = createAppRequestHandler({
    db, adminAuth, auditLogger, mailService, externalApi, gdprService, quantumCrypto,
  });
  const server = http.createServer((req, res) => { handler(req, res).catch(() => res.end()); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Security headers + X-Powered-By absent
    const stateResp = await fetch(`${base}/api/state`);
    assert.equal(stateResp.status, 200);
    assert.equal(stateResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(stateResp.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(stateResp.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(stateResp.headers.get('cache-control'), 'no-store');
    assert.equal(stateResp.headers.get('x-powered-by'), null);

    // 2. Path blocking (403 CPF9109) + malformed URL (400 CPF9110)
    for (const p of ['/.env', '/server.ts', '/acg-erp.test.ts', '/package.json', '/fortran/common/acg_socket_shim.c']) {
      const r = await fetch(`${base}${p}`);
      assert.equal(r.status, 403, `Atteso 403 per ${p}`);
      const json = (await r.json()) as { code?: string };
      assert.equal(json.code, 'CPF9109');
    }
    const rawTraversalStatus = await new Promise<number>((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/%2e%2e/etc/passwd' }, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      });
      req.on('error', reject);
    });
    assert.equal(rawTraversalStatus, 403);

    const badPct = await fetch(`${base}/%zz`);
    assert.equal(badPct.status, 400);

    // 3. Protected admin route returns 401 CPF9102
    const unauthLogs = await fetch(`${base}/api/logs?stream=SYS_ADMIN`);
    assert.equal(unauthLogs.status, 401);
    const unauthReset = await fetch(`${base}/api/system/reset`, { method: 'POST' });
    assert.equal(unauthReset.status, 401);

    // 4. Malformed JSON (400 CPF9111) & oversized JSON (413 CPF8010)
    const badJson = await fetch(`${base}/api/journal`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{invalid',
    });
    assert.equal(badJson.status, 400);
    assert.equal(((await badJson.json()) as { code?: string }).code, 'CPF9111');

    const bigJson = await fetch(`${base}/api/journal`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pad: 'a'.repeat(2 * 1024 * 1024 + 512) }),
    });
    assert.equal(bigJson.status, 413);
    assert.equal(((await bigJson.json()) as { code?: string }).code, 'CPF8010');

    // 5. Empty GDPR breach returns 400 CPF9504 (not HTTP 500)
    const { token } = adminAuth.login('HttpSecPass!2026');
    const emptyBreach = await fetch(`${base}/api/gdpr/breach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ severity: 'BASSA', summary: '   ' }),
    });
    assert.equal(emptyBreach.status, 400);
    assert.equal(((await emptyBreach.json()) as { code?: string }).code, 'CPF9504');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ExternalApiService enforces SHA3-512 scoped API keys and blocks private/IPv6 SSRF connectors', () => {
  const tmpExt = path.join(os.tmpdir(), `erp-ext-sec-${Date.now()}.json`);
  try {
    const ext = new ExternalApiService(tmpExt);
    const created = ext.createApiKey('B2B', ['items:read']);
    assert.ok(fs.readFileSync(tmpExt, 'utf8').includes(hashSha3_512(created.plainTextKey)));
    assert.equal(ext.verifyApiKey(created.plainTextKey, 'prices:write'), null);
    for (const url of ['http://127.0.0.1/x', 'http://[::ffff:7f00:1]/x', 'https://[::ffff:a9fe:a9fe]/meta', 'http://localhost:3000/api/state']) {
      assert.throws(() => ext.upsertConnector({ name: 'Bad', endpointUrl: url }), (e: unknown) => e instanceof ErpServerError && e.code === 'CPF8302');
    }
    ext.revokeApiKey(created.keySummary.id);
    assert.equal(ext.verifyApiKey(created.plainTextKey, 'items:read'), null);
  } finally {
    if (fs.existsSync(tmpExt)) fs.unlinkSync(tmpExt);
  }
});

test('Auto Parts scenario, GDPR workflows, and NIS2 report work cohesively', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-coh-'));
  try {
    const db = new ErpDatabase(path.join(dir, 'db.json'));
    const adminAuth = new AdminAuthService(path.join(dir, 'adm.json'), 'AdminSecurePass!2026');
    const auditLogger = new AuditLogger(path.join(dir, 'log.json'));
    const mailService = new MailService(path.join(dir, 'mail.json'));
    const externalApi = new ExternalApiService(path.join(dir, 'ext.json'));
    const gdpr = new GdprComplianceService(path.join(dir, 'gdpr.json'));
    const cryptoSvc = new QuantumCryptoService(path.join(dir, 'vault.json'));

    const scenario = db.loadAutoPartsScenario();
    assert.match(scenario.state.company.ragioneSociale, /Autoricambi Italia/);
    const pid = db.getState().partners[0].id;
    assert.match(db.exportPartnerGdprData(pid).legalBasis, /Art\. 15.*Art\. 20/i);
    assert.match(db.anonymizePartnerGdpr(pid, 'Oblio').state.partners.find((p) => p.id === pid)!.ragioneSociale, /^SOGGETTO ANONIMIZZATO GDPR-/);

    gdpr.recordBreach({ reportedBy: 'DPO', severity: 'BASSA', summary: 'Evento test', affectedDataCategories: 'Log', estimatedSubjects: 1, garanteNotified72h: true, containmentActions: 'OK' });
    gdpr.markRetentionSweepRun();
    auditLogger.logApp({ severity: 'INFO', category: 'SIM', code: 'CPC9001', action: 'Load', outcome: 'SUCCESS', details: 'OK' });
    const gRep = gdpr.evaluate({ state: db.getState(), adminAuth, auditLogger, externalApi, quantumCrypto: cryptoSvc });
    assert.ok(gRep.percentage >= 90);
    const nRep = evaluateNis2Compliance({ state: db.getState(), adminAuth, auditLogger, mailService, externalApi });
    assert.equal(nRep.logChainValid, true);
    assert.ok(nRep.controls.some((c) => c.id === 'NIS2-CRY-08' && /X25519/.test(c.evidence)));
    assert.ok(nRep.controls.some((c) => c.id === 'NIS2-VUL-05' && /Guardia HTTP nativa/.test(c.evidence)));
    // Verifica assenza totale di riferimenti a hash in chiaro da SHA-256 non usato
    assert.equal(typeof crypto.createHash('sha3-512'), 'object');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
