import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AccountingState,
  CustomizationProfile,
  ElectronicInvoice,
  PdfLayoutPreset,
  TransportDocument,
} from '../types/accounting.ts';
import {
  computeAccountBalances,
  computeBilancioCEE,
  computeLiquidazioneIva,
  computeScheduleSummary,
  computeWarehouseValuation,
  getScheduleStatus,
} from './accountingEngine.ts';
import { formatEuro, formatItalianDate } from './italianCompliance.ts';
import {
  calculateInvoiceTotals,
  computeLineNetAmount,
  getReverseChargeEntry,
} from './sdiAndReverseCharge.ts';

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

function createBasePdf(
  cust: CustomizationProfile,
  orientation: 'portrait' | 'landscape' = 'portrait'
): jsPDF {
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: cust.pdfPageFormat || 'a4',
  });
  doc.setFont(cust.pdfFontFamily || 'helvetica', 'normal');
  return doc;
}

function drawDocumentHeader(
  doc: jsPDF,
  state: AccountingState,
  docLabel: string,
  docRef: string,
  dateStr: string
): number {
  const cust = state.customization;
  const company = state.company;
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  if (cust.pdfLayout === 'MODERNO_INDUSTRIALE') {
    // Fascia superiore colorata a tutta larghezza
    doc.setFillColor(...primary);
    doc.rect(0, 0, pageWidth, 28, 'F');
    doc.setFillColor(...accent);
    doc.rect(0, 28, pageWidth, 1.8, 'F');

    // Riquadro monogramma aziendale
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
    doc.text(
      `${company.indirizzo} · P.IVA ${company.partitaIva} · REA ${company.rea}`,
      margin + 22,
      17
    );
    if (cust.companyTagline) {
      doc.text(cust.companyTagline, margin + 22, 22);
    }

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
    doc.text(
      `P.IVA ${company.partitaIva} · C.F. ${company.codiceFiscale} · ${company.indirizzo}`,
      margin,
      17.5
    );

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

  // CLASSICO_FORMALE (predefinito)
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
  doc.text(
    `P.IVA / C.F. ${company.partitaIva} · REA ${company.rea} · ${cust.companyTagline || ''}`,
    margin + 22,
    25.2
  );

  // Riquadro destro titolo documento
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

function stampPageFooters(doc: jsPDF, state: AccountingState, footerNote: string): void {
  const cust = state.customization;
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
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
    doc.text(`Pag. ${i} di ${pageCount}`, pageWidth - margin, pageHeight - 9.5, {
      align: 'right',
    });
  }
}

function finalizePdf(
  doc: jsPDF,
  filename: string,
  title: string,
  subtitle: string,
  previewSheet: PdfPreviewSheet
): GeneratedPdfDocument {
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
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

/**
 * Genera il PDF della Fattura di Cortesia (con clausole Reverse Charge, tracciamento SDI e riquadro IBAN).
 */
export function generateCourtesyInvoicePdf(
  invoice: ElectronicInvoice,
  state: AccountingState
): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  const partner = state.partners.find((p) => p.id === invoice.partnerId);
  const docLabel =
    invoice.documentTipo === 'TD04'
      ? 'NOTA DI CREDITO (COPIA CORTESIA)'
      : invoice.direction === 'INTEGRAZIONE_RC'
      ? `INTEGRAZIONE ${invoice.documentTipo} REVERSE CHARGE`
      : 'FATTURA DI CORTESIA';

  let y = drawDocumentHeader(
    doc,
    state,
    docLabel,
    invoice.documentNumber,
    formatItalianDate(invoice.issueDate)
  );

  // Filigrana di cortesia o bozza se abilitata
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

  // Riquadri destinatario e dati trasmissione
  const boxW = (pageWidth - margin * 2 - 6) / 2;
  doc.setFillColor(...tintColor(primary, 0.96));
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, boxW, 31, 1.5, 1.5, 'FD');
  doc.roundedRect(margin + boxW + 6, y, boxW, 31, 1.5, 1.5, 'FD');

  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...accent);
  doc.text(
    invoice.direction === 'INTEGRAZIONE_RC' ? 'FORNITORE CEDENTE' : 'SPETT.LE DESTINATARIO',
    margin + 3,
    y + 5.5
  );
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(partner?.ragioneSociale ?? 'Controparte', margin + 3, y + 11);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${partner?.indirizzo ?? ''} - ${partner?.cap ?? ''} ${partner?.citta ?? ''} (${partner?.provincia ?? ''})`,
    margin + 3,
    y + 16
  );
  doc.text(
    `P.IVA: ${partner?.partitaIva ?? 'N/D'}  ·  C.F.: ${partner?.codiceFiscale ?? 'N/D'}`,
    margin + 3,
    y + 21
  );
  doc.text(
    `SDI: ${partner?.codiceSdi ?? '0000000'}  ·  PEC: ${partner?.pec || 'N/D'}`,
    margin + 3,
    y + 26
  );

  // Riquadro destro: metadati FatturaPA / SDI
  const rx = margin + boxW + 9;
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...accent);
  doc.text('DATI DOCUMENTO & TRASMISSIONE SDI', rx, y + 5.5);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setTextColor(30, 41, 59);
  doc.text(`Tipo Documento: ${invoice.documentTipo} (FPR12)`, rx, y + 11);
  doc.text(
    `Stato SDI: ${invoice.sdiStatus}${invoice.sdiIdentifier ? ` (${invoice.sdiIdentifier})` : ''}`,
    rx,
    y + 16
  );
  doc.text(`Scadenza Pagamento: ${formatItalianDate(invoice.dueDate)}`, rx, y + 21);
  doc.text(`Modalità: ${invoice.paymentMethod.replace(/_/g, ' ')}`, rx, y + 26);

  y += 37;

  // Riga causale documento
  if (invoice.causale) {
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...primary);
    doc.text(`Causale: ${invoice.causale}`, margin, y);
    y += 5;
  }

  // Tabella righe documento
  const totals = calculateInvoiceTotals(
    invoice.lines,
    invoice.reverseCharge,
    invoice.reverseChargeNatura,
    invoice.virtualVatRate ?? 22
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: {
      font: cust.pdfFontFamily,
      fontSize: 8.5,
      cellPadding: 2.6,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: primary,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: tintColor(primary, 0.97),
    },
    head: [['Cod.', 'Descrizione Bene / Servizio', 'Q.tà', 'U.M.', 'Prezzo Unit.', 'Sc.%', 'IVA / Nat.', 'Importo Net.']],
    body: invoice.lines.map((l) => {
      const net = computeLineNetAmount(l);
      const vatLabel = invoice.reverseCharge
        ? `RC ${l.reverseChargeNatura ?? invoice.reverseChargeNatura ?? 'N6.7'}`
        : `${l.vatRate}%`;
      return [
        l.sku || 'SRV',
        l.description,
        String(l.quantity),
        l.unit,
        formatEuro(l.unitPrice),
        l.discountPct > 0 ? `${l.discountPct}%` : '—',
        vatLabel,
        formatEuro(net),
      ];
    }),
    columnStyles: {
      2: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'center' },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 40) + 6;

  // Clausola legale Inversione Contabile (Reverse Charge)
  if (invoice.reverseCharge) {
    const rcInfo = getReverseChargeEntry(invoice.reverseChargeNatura);
    doc.setFillColor(254, 249, 195);
    doc.setDrawColor(202, 138, 4);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 16, 1.5, 1.5, 'FD');
    doc.setFont(cust.pdfFontFamily, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(133, 77, 14);
    doc.text(
      `ANNOTAZIONE INVERSIONE CONTABILE (REVERSE CHARGE) — CODICE ${rcInfo.natura}`,
      margin + 3,
      y + 5.5
    );
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(8);
    doc.text(
      `Operazione soggetta a Reverse Charge ex ${rcInfo.normative}. Imposta a carico del cessionario (IVA integrata teorica ${invoice.virtualVatRate ?? 22}%: ${formatEuro(totals.ivaReverseChargeVirtuale)}).`,
      margin + 3,
      y + 11.5,
      { maxWidth: pageWidth - margin * 2 - 6 }
    );
    y += 21;
  }

  // Riepilogo IVA e riquadro totali affiancati
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: pageWidth / 2 + 4 },
    styles: { font: cust.pdfFontFamily, fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: accent, textColor: [255, 255, 255] },
    head: [['Aliq. / Natura', 'Imponibile', 'Imposta']],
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
  doc.text(formatEuro(totals.totaleDocumento), pageWidth - margin - 4, y + 23.5, {
    align: 'right',
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tableEnd = ((doc as any).lastAutoTable?.finalY ?? y + 28) as number;
  y = Math.max(tableEnd, y + 28) + 8;

  const selectedBank =
    (invoice.bankAccountId
      ? state.company.bankAccounts?.find((b) => b.id === invoice.bankAccountId)
      : undefined) ??
    state.company.bankAccounts?.find((b) => b.isDefault && b.active) ??
    state.company.bankAccounts?.find((b) => b.active);
  const resolvedIban = selectedBank?.iban || state.company.iban || 'N/D';
  const resolvedBankLabel = selectedBank
    ? `${selectedBank.bankName}${selectedBank.bicSwift ? ` (BIC: ${selectedBank.bicSwift})` : ''} · IBAN: ${resolvedIban}`
    : `IBAN Aziendale: ${resolvedIban}`;

  // Riquadro coordinate bancarie e pagamento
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
    doc.text(
      `Documento originale inviato al Sistema di Interscambio (SDI) — Identificativo: ${invoice.sdiIdentifier} · Progressivo: ${invoice.sdiProgressivo ?? '00001'}`,
      margin,
      y
    );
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
      watermark: cust.courtesyWatermark
        ? invoice.sdiStatus === 'BOZZA'
          ? 'BOZZA NON EMESSA'
          : 'COPIA DI CORTESIA'
        : undefined,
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

/**
 * Genera il PDF del Documento di Trasporto (DDT ex D.P.R. 472/96).
 */
export function generateDdtPdf(
  ddt: TransportDocument,
  state: AccountingState
): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  const partner = state.partners.find((p) => p.id === ddt.partnerId);
  let y = drawDocumentHeader(
    doc,
    state,
    'DOCUMENTO DI TRASPORTO (D.D.T.)',
    ddt.ddtNumber,
    formatItalianDate(ddt.issueDate)
  );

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
  doc.text(
    `${partner?.indirizzo ?? ''} · ${partner?.cap ?? ''} ${partner?.citta ?? ''} (${partner?.provincia ?? ''})`,
    margin + 3,
    y + 16.5
  );
  doc.text(`P.IVA: ${partner?.partitaIva ?? 'N/D'}`, margin + 3, y + 22);

  const rx = margin + boxW + 9;
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setTextColor(...accent);
  doc.text('LUOGO DI DESTINAZIONE MERCE', rx, y + 5.5);
  doc.setFont(cust.pdfFontFamily, 'normal');
  doc.setTextColor(30, 41, 59);
  doc.text(ddt.destinationAddress || partner?.indirizzo || 'Stesso indirizzo', rx, y + 12, {
    maxWidth: boxW - 6,
  });
  doc.text(`Causale Trasporto: ${ddt.transportCausal}`, rx, y + 22);
  y += 32;

  const head = cust.showPricesOnDdt
    ? [['SKU', 'Descrizione Merce', 'U.M.', 'Quantità', 'Prezzo Unit.', 'Valore']]
    : [['SKU', 'Descrizione Merce', 'U.M.', 'Quantità']];

  const body = ddt.lines.map((l) =>
    cust.showPricesOnDdt
      ? [
          l.sku,
          l.description,
          l.unit,
          String(l.quantity),
          formatEuro(l.unitPrice),
          formatEuro(l.quantity * l.unitPrice),
        ]
      : [l.sku, l.description, l.unit, String(l.quantity)]
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: primary, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: tintColor(primary, 0.97) },
    head,
    body,
    columnStyles: cust.showPricesOnDdt
      ? { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' } }
      : { 3: { halign: 'right', fontStyle: 'bold' } },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 40) + 8;

  // Griglia dati trasporto e firme
  doc.setFillColor(...tintColor(primary, 0.96));
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 24, 1.5, 1.5, 'FD');
  doc.setFont(cust.pdfFontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...primary);
  doc.text(`Vettore / Trasporto a mezzo: ${ddt.carrierName}`, margin + 3, y + 6);
  doc.text(`Aspetto esteriore dei beni: ${ddt.appearance}`, margin + 3, y + 12);
  doc.text(
    `Numero Colli: ${ddt.packagesCount}   ·   Peso Lordo: ${ddt.grossWeightKg.toFixed(1)} Kg   ·   Inizio Trasporto: ${ddt.transportStartedAt}`,
    margin + 3,
    y + 18
  );
  y += 30;

  if (ddt.notes) {
    doc.setFont(cust.pdfFontFamily, 'normal');
    doc.setFontSize(8.2);
    doc.text(`Annotazioni: ${ddt.notes}`, margin, y);
    y += 7;
  }

  // 3 riquadri firma (conducente, mittente, destinatario)
  const sigW = (pageWidth - margin * 2 - 8) / 3;
  ['Firma Conducente / Vettore', 'Firma Mittente / Magazzino', 'Firma Destinatario per Ricevuta'].forEach(
    (label, idx) => {
      const sx = margin + idx * (sigW + 4);
      doc.setDrawColor(148, 163, 184);
      doc.rect(sx, y, sigW, 18);
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(label, sx + 2.5, y + 4.5);
    }
  );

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
      columns: cust.showPricesOnDdt
        ? ['SKU', 'Descrizione Merce', 'U.M.', 'Q.tà', 'Prezzo', 'Valore']
        : ['SKU', 'Descrizione Merce', 'U.M.', 'Quantità'],
      rows: ddt.lines.map((l) =>
        cust.showPricesOnDdt
          ? [l.sku, l.description, l.unit, String(l.quantity), formatEuro(l.unitPrice), formatEuro(l.quantity * l.unitPrice)]
          : [l.sku, l.description, l.unit, String(l.quantity)]
      ),
      legalNote: `Aspetto esteriore dei beni: ${ddt.appearance}${ddt.notes ? ` · Note: ${ddt.notes}` : ''}`,
      footerNote: cust.ddtFooterNote,
    }
  );
}

/**
 * Genera il PDF del Libro Giornale / Prima Nota contabile.
 */
export function generatePrimaNotaPdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'landscape');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const margin = 14;
  const accMap = new Map(state.accounts.map((a) => [a.code, a.name]));

  let y = drawDocumentHeader(
    doc,
    state,
    'LIBRO GIORNALE / PRIMA NOTA',
    'ES-2026',
    formatItalianDate('2026-11-19')
  );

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

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 7.8, cellPadding: 2 },
    headStyles: { fillColor: primary, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: tintColor(primary, 0.97) },
    head: [['N°Reg', 'Data', 'Documento', 'Conto', 'Descrizione', 'Dare (€)', 'Avere (€)']],
    body: rows,
    foot: [['', '', '', '', 'TOTALE PROGRESSIVO PARTITA DOPPIA', formatEuro(grandDebit), formatEuro(grandCredit)]],
    footStyles: { fillColor: primary, textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 5: { halign: 'right' }, 6: { halign: 'right' } },
  });

  if (cust.showAuditSignature) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const fy = ((doc as any).lastAutoTable?.finalY ?? 150) + 8;
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Stampa contabile prodotta da ${cust.workstationId} · Responsabile: ${cust.administrativeOfficer}`,
      margin,
      Math.min(fy, doc.internal.pageSize.getHeight() - 18)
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

/**
 * Genera il PDF del Piano dei Conti e Bilancio di Verifica.
 */
export function generatePianoContiPdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const margin = 14;
  const balances = computeAccountBalances(state.accounts, state.journalEntries);

  const y = drawDocumentHeader(
    doc,
    state,
    'PIANO DEI CONTI E SALDI',
    'PDC-2026',
    formatItalianDate('2026-11-19')
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: primary, textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: tintColor(primary, 0.97) },
    head: [['Cod.', 'Conto', 'Voce CEE', 'Sezione', 'Dare', 'Avere', 'Saldo']],
    body: balances.map((b) => [
      b.account.code,
      b.account.name,
      b.account.ceeCode,
      b.account.section,
      formatEuro(b.totalDebit),
      formatEuro(b.totalCredit),
      formatEuro(b.balance),
    ]),
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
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
      rows: balances.map((b) => [
        b.account.code,
        b.account.name,
        b.account.ceeCode,
        b.account.section,
        formatEuro(b.totalDebit),
        formatEuro(b.totalCredit),
        formatEuro(b.balance),
      ]),
      footerNote: `Piano dei Conti Civilistico · Responsabile: ${cust.administrativeOfficer}`,
    }
  );
}

/**
 * Genera il PDF del Bilancio CEE (Art. 2424 / 2425 C.C.) e Liquidazione IVA + Reverse Charge.
 */
export function generateBilancioIvaPdf(
  state: AccountingState,
  periodLabel = '2026-11'
): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const accent = hexToRgb(cust.pdfAccentColor, [22, 101, 52]);
  const margin = 14;

  const bilancio = computeBilancioCEE(state.accounts, state.journalEntries);
  const iva = computeLiquidazioneIva(
    state.accounts,
    state.journalEntries,
    periodLabel === 'TUTTO' ? undefined : periodLabel
  );

  let y = drawDocumentHeader(
    doc,
    state,
    'BILANCIO CEE & LIQUIDAZIONE IVA',
    periodLabel,
    formatItalianDate('2026-11-19')
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 8.2, cellPadding: 2.2 },
    headStyles: { fillColor: primary, textColor: [255, 255, 255] },
    head: [['Sezione Stato Patrimoniale Art. 2424 C.C.', 'Voce CEE', 'Importo (€)']],
    body: [
      ...bilancio.statoPatrimoniale.bySection.ATTIVO.map((r) => [
        `ATTIVO · ${r.account.name}`,
        r.account.ceeCode,
        formatEuro(r.balance),
      ]),
      ['TOTALE ATTIVO', '', formatEuro(bilancio.statoPatrimoniale.totaleAttivo)],
      ...bilancio.statoPatrimoniale.bySection.PATRIMONIO_NETTO.map((r) => [
        `NETTO · ${r.account.name}`,
        r.account.ceeCode,
        formatEuro(r.balance),
      ]),
      ['NETTO · Utile / Perdita d\'Esercizio', 'SP A.IX', formatEuro(bilancio.statoPatrimoniale.risultatoEsercizio)],
      ...bilancio.statoPatrimoniale.bySection.PASSIVO.map((r) => [
        `PASSIVO · ${r.account.name}`,
        r.account.ceeCode,
        formatEuro(r.balance),
      ]),
      ['TOTALE PASSIVO E PATRIMONIO NETTO', '', formatEuro(bilancio.statoPatrimoniale.totalePassivoENetto)],
    ],
    columnStyles: { 2: { halign: 'right', fontStyle: 'bold' } },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = ((doc as any).lastAutoTable?.finalY ?? y + 60) + 6;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 8.2, cellPadding: 2.2 },
    headStyles: { fillColor: accent, textColor: [255, 255, 255] },
    head: [['Conto Economico Art. 2425 C.C. & Liquidazione IVA', 'Riferimento', 'Importo (€)']],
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

/**
 * Genera il PDF della valorizzazione inventario di magazzino OIC 13.
 */
export function generateWarehousePdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const margin = 14;
  const val = computeWarehouseValuation(state.warehouseItems);

  const y = drawDocumentHeader(
    doc,
    state,
    'INVENTARIO MAGAZZINO OIC 13',
    'MAG-CMP',
    formatItalianDate('2026-11-19')
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: primary, textColor: [255, 255, 255] },
    head: [['SKU', 'Descrizione Articolo', 'Ubicazione', 'Giacenza', 'CMP Unit.', 'Valore OIC 13']],
    body: state.warehouseItems.map((w) => [
      w.sku,
      w.name,
      w.location || 'Centrale',
      `${w.quantity} ${w.unit}`,
      formatEuro(w.averageCost),
      formatEuro(w.quantity * w.averageCost),
    ]),
    foot: [['', 'TOTALE VALORIZZAZIONE INVENTARIO', '', `${val.totalUnits} u.`, '', formatEuro(val.totalInventoryValue)]],
    footStyles: { fillColor: primary, textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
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
      rows: state.warehouseItems.map((w) => [
        w.sku,
        w.name,
        w.location || 'Centrale',
        `${w.quantity} ${w.unit}`,
        formatEuro(w.averageCost),
        formatEuro(w.quantity * w.averageCost),
      ]),
      summaryRows: [
        { label: 'Valore Inventario OIC 13 (CMP)', value: formatEuro(val.totalInventoryValue), bold: true },
      ],
      footerNote: 'Libro Inventari Magazzino — Criterio Costo Medio Ponderato (OIC 13)',
    }
  );
}

/**
 * Genera il PDF dello Scadenzario Clienti e Fornitori.
 */
export function generateSchedulePdf(state: AccountingState): GeneratedPdfDocument {
  const cust = state.customization;
  const doc = createBasePdf(cust, 'portrait');
  const primary = hexToRgb(cust.pdfPrimaryColor, [15, 23, 42]);
  const margin = 14;
  const partnerMap = new Map(state.partners.map((p) => [p.id, p.ragioneSociale]));
  const summary = computeScheduleSummary(state.scheduleItems, '2026-11-19');

  const y = drawDocumentHeader(
    doc,
    state,
    'SCADENZARIO CLIENTI E FORNITORI',
    'SCA-2026',
    formatItalianDate('2026-11-19')
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    styles: { font: cust.pdfFontFamily, fontSize: 8, cellPadding: 2.2 },
    headStyles: { fillColor: primary, textColor: [255, 255, 255] },
    head: [['Scadenza', 'Tipo', 'Soggetto', 'Documento', 'Stato', 'Importo (€)']],
    body: [...state.scheduleItems]
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .map((s) => [
        formatItalianDate(s.dueDate),
        s.direction === 'ATTIVA' ? 'INCASSO' : 'PAGAM.',
        partnerMap.get(s.partnerId) ?? 'Controparte',
        s.documentNumber,
        getScheduleStatus(s, '2026-11-19'),
        formatEuro(s.amount),
      ]),
    foot: [
      [
        '',
        'CREDITI APERTI',
        formatEuro(summary.totaleCreditiAperti),
        'DEBITI APERTI',
        formatEuro(summary.totaleDebitiAperti),
        `SCAD. ${formatEuro(summary.creditiScaduti + summary.debitiScaduti)}`,
      ],
    ],
    footStyles: { fillColor: primary, textColor: [255, 255, 255], fontStyle: 'bold' },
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
      rows: [...state.scheduleItems]
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
        .map((s) => [
          formatItalianDate(s.dueDate),
          s.direction === 'ATTIVA' ? 'INCASSO' : 'PAGAM.',
          partnerMap.get(s.partnerId) ?? 'Controparte',
          s.documentNumber,
          getScheduleStatus(s, '2026-11-19'),
          formatEuro(s.amount),
        ]),
      summaryRows: [
        { label: 'Crediti Aperti v/Clienti', value: formatEuro(summary.totaleCreditiAperti) },
        { label: 'Debiti Aperti v/Fornitori', value: formatEuro(summary.totaleDebitiAperti) },
        { label: 'Totale Partite Scadute', value: formatEuro(summary.creditiScaduti + summary.debitiScaduti), bold: true },
      ],
      footerNote: 'Scadenzario Partite Aperte & Saldate — Gestione Tesoreria',
    }
  );
}
