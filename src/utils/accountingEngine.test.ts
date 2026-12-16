import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validatePartitaIva,
  validateCodiceFiscale,
  validateCodiceSdi,
  calculateVatBreakdown,
  calculateWithholdingTax,
} from './italianCompliance';
import {
  validateJournalEntryLines,
  computeBilancioCEE,
  computeLiquidazioneIva,
  applyStockMovementCMP,
  computeScheduleSummary,
  buildSettlementJournalEntry,
  generateCsvContent,
} from './accountingEngine';
import { Account, JournalEntry, ScheduleItem, WarehouseItem } from '../types/accounting';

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
