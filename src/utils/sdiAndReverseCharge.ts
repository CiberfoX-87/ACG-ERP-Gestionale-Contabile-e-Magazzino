import type {
  BusinessPartner,
  CompanyProfile,
  DocumentTipo,
  ElectronicInvoice,
  InvoiceLine,
  JournalLine,
  ReverseChargeNatura,
  VatRate,
} from '../types/accounting.ts';
import {
  roundCurrency,
  validateCodiceFiscale,
  validateCodiceSdi,
  validatePartitaIva,
} from './italianCompliance.ts';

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
