import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_ACCOUNTING_STATE } from '../data/seedData.ts';
import {
  buildReverseChargeJournalLines,
  calculateInvoiceTotals,
  generateFatturaPaXml,
  validateInvoiceForSdi,
} from './sdiAndReverseCharge.ts';
import {
  generateBilancioIvaPdf,
  generateCourtesyInvoicePdf,
  generateDdtPdf,
  generatePianoContiPdf,
  generatePrimaNotaPdf,
  generateSchedulePdf,
  generateWarehousePdf,
} from './pdfEngine.ts';

async function assertValidPdfBytes(blob: Blob, label: string) {
  const buf = Buffer.from(await blob.arrayBuffer());
  const header = buf.subarray(0, 5).toString('ascii');
  assert.equal(header, '%PDF-', `${label} must start with %PDF- signature`);
  assert.ok(buf.length > 800, `${label} should produce non-trivial PDF content`);
}

test('calculateInvoiceTotals handles ordinary VAT, discounts, and Reverse Charge virtual VAT', () => {
  const ord = calculateInvoiceTotals(
    [
      {
        id: 'l1',
        sku: 'A1',
        description: 'Flangia acciaio',
        quantity: 10,
        unit: 'PZ',
        unitPrice: 100,
        discountPct: 10,
        vatRate: 22,
      },
    ],
    false
  );
  assert.equal(ord.imponibile, 900);
  assert.equal(ord.ivaOrdinaria, 198);
  assert.equal(ord.totaleDocumento, 1098);
  assert.equal(ord.ivaReverseChargeVirtuale, 0);

  const rc = calculateInvoiceTotals(
    [
      {
        id: 'l2',
        sku: 'SRV',
        description: 'Pulizia impianti ex Art. 17 c.6 lett. a-ter',
        quantity: 1,
        unit: 'NR',
        unitPrice: 1500,
        discountPct: 0,
        vatRate: 0,
        reverseChargeNatura: 'N6.7',
      },
    ],
    true,
    'N6.7',
    22
  );
  assert.equal(rc.imponibile, 1500);
  assert.equal(rc.ivaOrdinaria, 0);
  assert.equal(rc.totaleDocumento, 1500);
  assert.equal(rc.ivaReverseChargeVirtuale, 330);
  assert.equal(rc.riepilogoAliquote[0]?.natura, 'N6.7');
});

test('buildReverseChargeJournalLines generates balanced double-VAT Partita Doppia for ACQUISTO_RC', () => {
  const res = buildReverseChargeJournalLines({
    idPrefix: 'rc-test',
    mode: 'ACQUISTO_RC',
    imponibile: 1000,
    virtualVatRate: 22,
    natura: 'N6.7',
    counterAccountCode: '5020',
    partnerName: 'Fornitore Edile S.r.l.',
  });

  assert.equal(res.ivaIntegrata, 220);
  const totalDebit = res.lines.reduce((acc, l) => acc + l.debit, 0);
  const totalCredit = res.lines.reduce((acc, l) => acc + l.credit, 0);
  assert.equal(totalDebit, 1220);
  assert.equal(totalCredit, 1220);
  assert.ok(res.lines.some((l) => l.accountCode === '1150' && l.debit === 220));
  assert.ok(res.lines.some((l) => l.accountCode === '2150' && l.credit === 220));
});

test('validateInvoiceForSdi and generateFatturaPaXml enforce FatturaPA v1.2.2 rules and TD16 Reverse Charge', () => {
  const company = INITIAL_ACCOUNTING_STATE.company;
  const rcInvoice = INITIAL_ACCOUNTING_STATE.invoices.find((inv) => inv.reverseCharge)!;
  const partner = INITIAL_ACCOUNTING_STATE.partners.find((p) => p.id === rcInvoice.partnerId)!;

  const check = validateInvoiceForSdi(rcInvoice, company, partner);
  assert.equal(check.valid, true, `Expected valid invoice, got: ${check.errors.join('; ')}`);

  const xml = generateFatturaPaXml(rcInvoice, company, partner, '00042');
  assert.match(xml, /FormatoTrasmissione>FPR12</);
  assert.match(xml, /TipoDocumento>TD16</);
  assert.match(xml, /<Natura>N6\.7<\/Natura>/);
  assert.match(xml, /<AliquotaIVA>0\.00<\/AliquotaIVA>/);

  // Una fattura vuota o non valida fallisce la verifica formale
  const badCheck = validateInvoiceForSdi(
    { ...rcInvoice, documentNumber: '', lines: [] },
    company,
    undefined
  );
  assert.equal(badCheck.valid, false);
  assert.ok(badCheck.errors.length >= 3);
});

test('pdfEngine generates valid binary PDF documents for courtesy invoices, DDTs, and all accounting reports', async () => {
  const state = INITIAL_ACCOUNTING_STATE;
  const invoice = state.invoices[0];
  const ddt = state.transportDocuments[0];

  const courtesy = generateCourtesyInvoicePdf(invoice, state);
  const ddtPdf = generateDdtPdf(ddt, state);
  const primaNota = generatePrimaNotaPdf(state);
  const pianoConti = generatePianoContiPdf(state);
  const bilancioIva = generateBilancioIvaPdf(state, '2026-11');
  const warehousePdf = generateWarehousePdf(state);
  const schedulePdf = generateSchedulePdf(state);

  await assertValidPdfBytes(courtesy.blob, 'Fattura di Cortesia');
  await assertValidPdfBytes(ddtPdf.blob, 'Documento di Trasporto');
  await assertValidPdfBytes(primaNota.blob, 'Prima Nota');
  await assertValidPdfBytes(pianoConti.blob, 'Piano dei Conti');
  await assertValidPdfBytes(bilancioIva.blob, 'Bilancio CEE e IVA');
  await assertValidPdfBytes(warehousePdf.blob, 'Inventario Magazzino');
  await assertValidPdfBytes(schedulePdf.blob, 'Scadenzario');

  assert.ok(courtesy.pageCount >= 1);
  assert.ok(ddtPdf.pageCount >= 1);
});
