import React, { useState, useMemo } from 'react';
import type {
  AccountingState,
  DocumentTipo,
  ElectronicInvoice,
  InvoiceLine,
  PaymentMethod,
  ReverseChargeNatura,
  SdiStatus,
  VatRate,
} from '../types/accounting';
import { formatEuro, formatItalianDate } from '../utils/italianCompliance';
import {
  calculateInvoiceTotals,
  generateFatturaPaXml,
  REVERSE_CHARGE_CATALOG,
} from '../utils/sdiAndReverseCharge';
import { generateCourtesyInvoicePdf } from '../utils/pdfEngine';
import { findWarehouseItemByScan, playScannerBeep } from '../utils/barcodeSupport';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';
import { REFERENCE_TODAY } from '../data/seedData';

interface InvoicesSdiScreenProps {
  state: AccountingState;
  onCreateInvoice: (payload: {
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
    bankAccountId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onSendToSdi: (invoiceId: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateSdiOutcome: (
    invoiceId: string,
    status: SdiStatus,
    note?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
}

const STATUS_BADGE: Record<SdiStatus, string> = {
  BOZZA: 'text-[#fde047] border-[#ca8a04]',
  INVIATA_SDI: 'text-[#22d3ee] border-[#0891b2]',
  CONSEGNATA: 'text-[#4ade80] border-[#16a34a]',
  ACCETTATA: 'text-[#bbf7d0] border-[#22c55e]',
  MANCATA_CONSEGNA: 'text-[#fb923c] border-[#ea580c]',
  SCARTATA: 'text-[#f87171] border-[#dc2626]',
};

export const InvoicesSdiScreen: React.FC<InvoicesSdiScreenProps> = ({
  state,
  onCreateInvoice,
  onSendToSdi,
  onUpdateSdiOutcome,
  onOpenPreview,
}) => {
  const [mode, setMode] = useState<'LIST' | 'CREATE'>('LIST');
  const [statusFilter, setStatusFilter] = useState('TUTTE');
  const [searchQuery, setSearchQuery] = useState('');

  // Stato modulo creazione fattura elettronica
  const [documentTipo, setDocumentTipo] = useState<DocumentTipo>('TD01');
  const [direction, setDirection] = useState<'EMESSA' | 'INTEGRAZIONE_RC'>('EMESSA');
  const [partnerId, setPartnerId] = useState(
    state.partners.find((p) => p.type !== 'FORNITORE')?.id ?? state.partners[0]?.id ?? ''
  );
  const [issueDate, setIssueDate] = useState(REFERENCE_TODAY);
  const [dueDate, setDueDate] = useState('2026-12-19');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    state.customization.defaultPaymentMethod
  );
  const [bankAccountId, setBankAccountId] = useState<string>(
    () =>
      state.company.bankAccounts?.find((b) => b.isDefault && b.active)?.id ??
      state.company.bankAccounts?.[0]?.id ??
      ''
  );
  const [causale, setCausale] = useState('');
  const [reverseCharge, setReverseCharge] = useState(false);
  const [rcNatura, setRcNatura] = useState<ReverseChargeNatura>('N6.7');
  const [virtualVatRate, setVirtualVatRate] = useState<VatRate>(22);
  const [scanCode, setScanCode] = useState('');
  const [scanFeedback, setScanFeedback] = useState('');
  const [lines, setLines] = useState<InvoiceLine[]>([
    {
      id: 'nl-1',
      itemId: state.warehouseItems[0]?.id,
      sku: state.warehouseItems[0]?.sku ?? 'SRV',
      description: state.warehouseItems[0]?.name ?? 'Prestazione tecnica',
      quantity: 10,
      unit: state.warehouseItems[0]?.unit ?? 'PZ',
      unitPrice: state.warehouseItems[0]?.sellingPrice ?? 100,
      discountPct: 0,
      vatRate: state.customization.defaultVatRate,
    },
  ]);

  const handleBarcodeAddLine = () => {
    const code = scanCode.trim();
    if (!code) return;
    const item = findWarehouseItemByScan(state.warehouseItems, code);
    if (!item) {
      playScannerBeep('error');
      setScanFeedback(`Codice "${code}" non trovato in magazzino.`);
      setScanCode('');
      return;
    }
    playScannerBeep('ok');
    setLines((prev) => {
      const existing = prev.find((l) => l.itemId === item.id || l.sku === item.sku);
      if (existing) {
        return prev.map((l) =>
          l.id === existing.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          id: `nl-${Date.now()}`,
          itemId: item.id,
          sku: item.sku,
          description: item.name,
          quantity: 1,
          unit: item.unit,
          unitPrice: item.sellingPrice,
          discountPct: 0,
          vatRate: reverseCharge ? 0 : item.vatRate,
          reverseChargeNatura: reverseCharge ? rcNatura : undefined,
        },
      ];
    });
    setScanFeedback(`Aggiunto ${item.sku}${item.barcode ? ` (${item.barcode})` : ''} (+1 ${item.unit}).`);
    setScanCode('');
  };

  const partnerMap = useMemo(
    () => new Map(state.partners.map((p) => [p.id, p])),
    [state.partners]
  );

  const stats = useMemo(() => {
    let delivered = 0;
    let drafts = 0;
    let rcCount = 0;
    for (const inv of state.invoices) {
      if (inv.sdiStatus === 'CONSEGNATA' || inv.sdiStatus === 'ACCETTATA') delivered++;
      if (inv.sdiStatus === 'BOZZA') drafts++;
      if (inv.reverseCharge) rcCount++;
    }
    return { total: state.invoices.length, delivered, drafts, rcCount };
  }, [state.invoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.invoices.filter((inv) => {
      if (statusFilter === 'BOZZA' && inv.sdiStatus !== 'BOZZA') return false;
      if (
        statusFilter === 'INVIATE' &&
        inv.sdiStatus !== 'CONSEGNATA' &&
        inv.sdiStatus !== 'ACCETTATA' &&
        inv.sdiStatus !== 'INVIATA_SDI'
      ) {
        return false;
      }
      if (statusFilter === 'REVERSE_CHARGE' && !inv.reverseCharge) return false;
      if (!q) return true;
      const partnerName = partnerMap.get(inv.partnerId)?.ragioneSociale.toLowerCase() ?? '';
      return (
        inv.documentNumber.toLowerCase().includes(q) ||
        inv.causale.toLowerCase().includes(q) ||
        partnerName.includes(q) ||
        (inv.sdiIdentifier?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.invoices, statusFilter, searchQuery, partnerMap]);

  const formTotals = useMemo(
    () => calculateInvoiceTotals(lines, reverseCharge, rcNatura, virtualVatRate),
    [lines, reverseCharge, rcNatura, virtualVatRate]
  );

  const handleTipoChange = (nextTipo: DocumentTipo) => {
    setDocumentTipo(nextTipo);
    const isIntegration =
      nextTipo === 'TD16' || nextTipo === 'TD17' || nextTipo === 'TD18' || nextTipo === 'TD19';
    if (isIntegration) {
      setDirection('INTEGRAZIONE_RC');
      setReverseCharge(true);
      const forn = state.partners.find((p) => p.type === 'FORNITORE');
      if (forn) setPartnerId(forn.id);
    } else {
      setDirection('EMESSA');
      const cli = state.partners.find((p) => p.type === 'CLIENTE');
      if (cli) setPartnerId(cli.id);
    }
  };

  const handleOpenCourtesyPdf = (inv: ElectronicInvoice) => {
    const pdf = generateCourtesyInvoicePdf(inv, state);
    onOpenPreview({ kind: 'PDF', pdf });
  };

  const handleOpenXml = (inv: ElectronicInvoice) => {
    const partner = partnerMap.get(inv.partnerId);
    if (!partner) return;
    const xml =
      inv.xmlContent ||
      generateFatturaPaXml(inv, state.company, partner, inv.sdiProgressivo || '00001');
    onOpenPreview({
      kind: 'XML',
      filename: `IT${state.company.partitaIva}_${inv.sdiProgressivo || inv.documentNumber}.xml`,
      title: `FatturaPA XML v1.2.2 — ${inv.documentNumber}`,
      subtitle: `${inv.documentTipo} · ${partner.ragioneSociale} (SDI: ${partner.codiceSdi})`,
      content: xml,
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onCreateInvoice({
      documentTipo,
      direction,
      issueDate,
      partnerId,
      lines,
      reverseCharge,
      reverseChargeNatura: reverseCharge ? rcNatura : undefined,
      virtualVatRate: reverseCharge ? virtualVatRate : undefined,
      causale:
        causale.trim() ||
        (reverseCharge
          ? `Operazione in Reverse Charge (${rcNatura})`
          : `Fattura ${documentTipo}`),
      paymentMethod,
      dueDate,
      bankAccountId: bankAccountId || undefined,
    });
    if (res.ok) {
      setCausale('');
      setMode('LIST');
    }
  };

  if (mode === 'CREATE') {
    const eligiblePartners = state.partners.filter((p) =>
      direction === 'INTEGRAZIONE_RC'
        ? p.type === 'FORNITORE' || p.type === 'ENTRAMBI'
        : p.type === 'CLIENTE' || p.type === 'ENTRAMBI'
    );

    return (
      <form onSubmit={handleCreateSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
          <div className="text-[#22d3ee] font-semibold">
            SDI510R — EMISSIONE FATTURA ELETTRONICA / INTEGRAZIONE REVERSE CHARGE
          </div>
          <button
            type="button"
            onClick={() => setMode('LIST')}
            className="px-3 py-1 border border-[#166534] text-[#4ade80] text-xs hover:bg-[#0d2211]"
          >
            F12=Torna all&apos;Elenco
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="sdi-tipo" className="text-[#22d3ee] shrink-0">
              Tipo Doc.:
            </label>
            <select
              id="sdi-tipo"
              value={documentTipo}
              onChange={(e) => handleTipoChange(e.target.value as DocumentTipo)}
              className="erp-select w-full"
            >
              <option value="TD01">TD01 · Fattura Vendita</option>
              <option value="TD04">TD04 · Nota di Credito</option>
              <option value="TD16">TD16 · Integr. Reverse Charge Interno</option>
              <option value="TD17">TD17 · Integr. Servizi Esteri</option>
              <option value="TD18">TD18 · Integr. Acquisti Beni UE</option>
              <option value="TD19">TD19 · Integr. Beni Art.17 c.2</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="sdi-partner" className="text-[#22d3ee] shrink-0">
              {direction === 'INTEGRAZIONE_RC' ? 'Fornitore:' : 'Cliente:'}
            </label>
            <select
              id="sdi-partner"
              value={partnerId}
              onChange={(e) => setPartnerId(e.target.value)}
              className="erp-select w-full"
            >
              {eligiblePartners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ragioneSociale} (SDI: {p.codiceSdi})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="sdi-date" className="text-[#22d3ee] shrink-0">
              Data Doc.:
            </label>
            <input
              id="sdi-date"
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="erp-field w-full"
            />
          </div>
        </div>

        {/* Barra controlli Inversione Contabile (Reverse Charge) */}
        <div className="border border-[#166534] bg-[#050d07] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="flex items-center gap-2 text-[#fde047] font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={reverseCharge}
                onChange={(e) => setReverseCharge(e.target.checked)}
              />
              <span>Applica Regime Reverse Charge (Inversione Contabile Art. 17 D.P.R. 633/72)</span>
            </label>
            <span className="text-xs text-[#22c55e]">
              {direction === 'INTEGRAZIONE_RC'
                ? 'Autofattura elettronica: doppia annotazione IVA (1150 D / 2150 A)'
                : reverseCharge
                ? 'Fattura attiva senza addebito IVA (Natura N6.x)'
                : 'Regime IVA ordinario'}
            </span>
          </div>

          {reverseCharge && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#14532d]">
              <div className="flex items-center gap-2">
                <label htmlFor="sdi-rc-nat" className="text-[#22d3ee] shrink-0 text-xs">
                  Natura IVA N6.x:
                </label>
                <select
                  id="sdi-rc-nat"
                  value={rcNatura}
                  onChange={(e) => setRcNatura(e.target.value as ReverseChargeNatura)}
                  className="erp-select w-full text-xs"
                >
                  {REVERSE_CHARGE_CATALOG.map((item) => (
                    <option key={item.natura} value={item.natura}>
                      {item.natura} — {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="sdi-rc-vat" className="text-[#22d3ee] shrink-0 text-xs">
                  Aliquota Integrazione:
                </label>
                <select
                  id="sdi-rc-vat"
                  value={virtualVatRate}
                  onChange={(e) => setVirtualVatRate(Number(e.target.value) as VatRate)}
                  className="erp-select w-full text-xs"
                >
                  <option value={22}>22% (Aliquota Ordinaria Integrata)</option>
                  <option value={10}>10% (Aliquota Ridotta Integrata)</option>
                  <option value={4}>4% (Aliquota Minima Integrata)</option>
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Tabella righe articolo e servizio */}
        <div className="border border-[#166534] bg-[#050d07] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#22d3ee] text-xs font-semibold">
              DETTAGLIO RIGHE BENE / SERVIZIO (FatturaPA &lt;DettaglioLinee&gt;)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="sdi-barcode-scan"
                type="text"
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleBarcodeAddLine();
                  }
                }}
                placeholder="Scansiona Barcode / SKU (+1)"
                aria-label="Scansione barcode articolo fattura"
                className="erp-field text-xs w-52"
              />
              <button
                type="button"
                onClick={handleBarcodeAddLine}
                className="px-2.5 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
              >
                Scan +1
              </button>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      id: `nl-${Date.now()}`,
                      sku: 'SRV',
                      description: 'Prestazione meccanica / manutenzione',
                      quantity: 1,
                      unit: 'PZ',
                      unitPrice: 250,
                      discountPct: 0,
                      vatRate: state.customization.defaultVatRate,
                    },
                  ])
                }
                className="px-2.5 py-1 border border-[#22c55e] text-[#dcfce7] text-xs hover:bg-[#14532d]"
              >
                + Aggiungi Riga
              </button>
            </div>
          </div>
          {scanFeedback && (
            <div className="text-xs text-[#fde047]">{scanFeedback}</div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="text-[#22d3ee] border-b border-[#166534]">
                  <th className="py-1 pr-2 w-44">ARTICOLO MAG.</th>
                  <th className="py-1 px-2">DESCRIZIONE</th>
                  <th className="py-1 px-2 w-20 text-right">Q.TÀ</th>
                  <th className="py-1 px-2 w-28 text-right">PREZZO (€)</th>
                  <th className="py-1 px-2 w-24">IVA</th>
                  <th className="py-1 pl-2 w-16 text-right">OPZ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#14532d]">
                {lines.map((line, idx) => (
                  <tr key={line.id}>
                    <td className="py-1.5 pr-2">
                      <select
                        aria-label={`Articolo riga ${idx + 1}`}
                        value={line.itemId ?? ''}
                        onChange={(e) => {
                          const wh = state.warehouseItems.find((w) => w.id === e.target.value);
                          setLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id
                                ? wh
                                  ? {
                                      ...l,
                                      itemId: wh.id,
                                      sku: wh.sku,
                                      description: wh.name,
                                      unit: wh.unit,
                                      unitPrice: wh.sellingPrice,
                                      vatRate: wh.vatRate,
                                    }
                                  : { ...l, itemId: undefined, sku: 'SRV' }
                                : l
                            )
                          );
                        }}
                        className="erp-select w-full"
                      >
                        <option value="">SERVIZIO LIBERO</option>
                        {state.warehouseItems.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.sku} · {w.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        aria-label={`Descrizione riga ${idx + 1}`}
                        type="text"
                        value={line.description}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id ? { ...l, description: e.target.value } : l
                            )
                          )
                        }
                        className="erp-field w-full"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        aria-label={`Quantità riga ${idx + 1}`}
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={line.quantity}
                        onChange={(e) => {
                          const q = parseFloat(e.target.value) || 0;
                          setLines((prev) =>
                            prev.map((l) => (l.id === line.id ? { ...l, quantity: q } : l))
                          );
                        }}
                        className="erp-field w-full text-right"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        aria-label={`Prezzo riga ${idx + 1}`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unitPrice}
                        onChange={(e) => {
                          const p = parseFloat(e.target.value) || 0;
                          setLines((prev) =>
                            prev.map((l) => (l.id === line.id ? { ...l, unitPrice: p } : l))
                          );
                        }}
                        className="erp-field w-full text-right"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      {reverseCharge ? (
                        <span className="text-[#fde047] font-semibold">RC {rcNatura}</span>
                      ) : (
                        <select
                          aria-label={`IVA riga ${idx + 1}`}
                          value={line.vatRate}
                          onChange={(e) => {
                            const r = Number(e.target.value) as VatRate;
                            setLines((prev) =>
                              prev.map((l) => (l.id === line.id ? { ...l, vatRate: r } : l))
                            );
                          }}
                          className="erp-select w-full"
                        >
                          <option value={22}>22%</option>
                          <option value={10}>10%</option>
                          <option value={4}>4%</option>
                          <option value={0}>0%</option>
                        </select>
                      )}
                    </td>
                    <td className="py-1.5 pl-2 text-right">
                      <button
                        type="button"
                        disabled={lines.length <= 1}
                        onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                        className="text-[#f87171] disabled:opacity-30 hover:underline"
                      >
                        4=Canc
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="sdi-causale" className="text-[#22d3ee] shrink-0">
              Causale:
            </label>
            <input
              id="sdi-causale"
              type="text"
              value={causale}
              onChange={(e) => setCausale(e.target.value)}
              placeholder="Fornitura / Lavorazione CNC"
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sdi-pm" className="text-[#22d3ee] shrink-0">
              Pagamento:
            </label>
            <select
              id="sdi-pm"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="erp-select w-full"
            >
              <option value="BONIFICO_SEPA">BONIFICO SEPA</option>
              <option value="RIBA">RI.BA.</option>
              <option value="CARTA_AZIENDALE">CARTA</option>
              <option value="CONTANTI">CONTANTI</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sdi-bank" className="text-[#22d3ee] shrink-0">
              Banca:
            </label>
            <select
              id="sdi-bank"
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="erp-select w-full"
            >
              {(state.company.bankAccounts ?? [])
                .filter((b) => b.active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} · {b.iban.slice(-6)}
                    {b.isDefault ? ' (Default)' : ''}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sdi-due" className="text-[#22d3ee] shrink-0">
              Scadenza:
            </label>
            <input
              id="sdi-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="erp-field w-full"
            />
          </div>
        </div>

        <div className="border border-[#166534] bg-[#050d07] p-3 flex flex-wrap justify-between gap-4 text-xs">
          <span>
            Imponibile: <strong className="text-[#f0fdf4]">{formatEuro(formTotals.imponibile)}</strong>
          </span>
          {reverseCharge ? (
            <span className="text-[#fde047]">
              IVA Integrata Virtuale ({virtualVatRate}% {rcNatura}):{' '}
              <strong>{formatEuro(formTotals.ivaReverseChargeVirtuale)}</strong>
            </span>
          ) : (
            <span>
              IVA Ordinaria: <strong className="text-[#f0fdf4]">{formatEuro(formTotals.ivaOrdinaria)}</strong>
            </span>
          )}
          <span className="text-[#fde047] font-bold">
            TOTALE DOCUMENTO: {formatEuro(formTotals.totaleDocumento)}
          </span>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Salva Bozza FatturaPA su Server
          </button>
          <button
            type="button"
            onClick={() => setMode('LIST')}
            className="px-4 py-1.5 border border-[#166534] text-[#4ade80] hover:bg-[#0d2211]"
          >
            F12=Annulla
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-3">
      {/* Barra riepilogo indicatori KPI */}
      <div className="border border-[#166534] bg-[#050d07] px-3 py-2 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span>
          DOCUMENTI SDI: <strong className="text-[#f0fdf4]">{stats.total}</strong>
        </span>
        <span>
          CONSEGNATE / ACCETTATE:{' '}
          <strong className="text-[#4ade80]">{stats.delivered}</strong>
        </span>
        <span>
          BOZZE DA TRASMETTERE:{' '}
          <strong className="text-[#fde047]">{stats.drafts}</strong>
        </span>
        <span>
          REVERSE CHARGE (N6.x / TD16-19):{' '}
          <strong className="text-[#22d3ee]">{stats.rcCount}</strong>
        </span>
      </div>

      {/* Filtri e azione principale */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#166534]">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'TUTTE', label: 'T=Tutte' },
            { id: 'BOZZA', label: 'B=Bozze' },
            { id: 'INVIATE', label: 'S=Inviate SDI' },
            { id: 'REVERSE_CHARGE', label: 'R=Reverse Charge' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 text-xs border ${
                statusFilter === tab.id
                  ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                  : 'border-[#166534] text-[#4ade80]'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca N° fattura, SDI, soggetto..."
            aria-label="Cerca fatture elettroniche"
            className="erp-field text-xs w-52 ml-1"
          />
        </div>

        <button
          type="button"
          onClick={() => setMode('CREATE')}
          className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
        >
          F6=Nuova Fattura / Reverse Charge
        </button>
      </div>

      {/* Tabella subfile documenti SDI */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
          <thead>
            <tr className="text-[#22d3ee] border-b border-[#166534]">
              <th className="py-1.5 pr-2">N° DOC</th>
              <th className="py-1.5 px-2">TIPO</th>
              <th className="py-1.5 px-2">DATA</th>
              <th className="py-1.5 px-2">CONTROPARTE / CANALE SDI</th>
              <th className="py-1.5 px-2">STATO SDI</th>
              <th className="py-1.5 px-2 text-right">TOTALE</th>
              <th className="py-1.5 pl-2 text-right">AZIONI SDI / CORTESIA PDF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {filteredInvoices.map((inv) => {
              const partner = partnerMap.get(inv.partnerId);
              const totals = calculateInvoiceTotals(
                inv.lines,
                inv.reverseCharge,
                inv.reverseChargeNatura,
                inv.virtualVatRate ?? 22
              );
              const canSend = inv.sdiStatus === 'BOZZA' || inv.sdiStatus === 'SCARTATA';

              return (
                <tr key={inv.id} className="hover:bg-[#09190c]">
                  <td className="py-1.5 pr-2 font-semibold text-[#f0fdf4] whitespace-nowrap">
                    <div>{inv.documentNumber}</div>
                    {inv.sdiIdentifier && (
                      <div className="text-[10px] text-[#22c55e]">{inv.sdiIdentifier}</div>
                    )}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <span className="text-[#22d3ee] font-semibold">{inv.documentTipo}</span>
                    {inv.reverseCharge && (
                      <div className="text-[10px] text-[#fde047] font-semibold">
                        RC {inv.reverseChargeNatura}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    {formatItalianDate(inv.issueDate)}
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="text-[#f0fdf4]">{partner?.ragioneSociale ?? 'Soggetto'}</div>
                    <div className="text-[11px] text-[#22c55e]">
                      SDI: {partner?.codiceSdi ?? '0000000'} · {inv.causale}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <span
                      className={`inline-block px-1.5 py-0.5 text-[11px] border font-semibold ${STATUS_BADGE[inv.sdiStatus]}`}
                    >
                      {inv.sdiStatus}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                    {formatEuro(totals.totaleDocumento)}
                  </td>
                  <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {canSend && (
                        <button
                          type="button"
                          onClick={() => onSendToSdi(inv.id)}
                          aria-label={`Invia ${inv.documentNumber} allo SDI`}
                          className="px-2 py-0.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-[11px] font-semibold hover:bg-[#166534]"
                        >
                          Invia SDI
                        </button>
                      )}
                      {inv.sdiStatus === 'CONSEGNATA' && (
                        <button
                          type="button"
                          onClick={() => onUpdateSdiOutcome(inv.id, 'ACCETTATA')}
                          aria-label={`Registra accettazione SDI per ${inv.documentNumber}`}
                          className="px-2 py-0.5 border border-[#22c55e] text-[#4ade80] text-[11px] hover:bg-[#0d2211]"
                        >
                          RC Accetta
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenCourtesyPdf(inv)}
                        aria-label={`Stampa PDF Cortesia ${inv.documentNumber}`}
                        className="px-2 py-0.5 border border-[#fde047] text-[#fde047] text-[11px] font-semibold hover:bg-[#0d2211]"
                      >
                        PDF Cortesia
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenXml(inv)}
                        aria-label={`Visualizza XML FatturaPA ${inv.documentNumber}`}
                        className="px-2 py-0.5 border border-[#22d3ee] text-[#22d3ee] text-[11px] hover:bg-[#0d2211]"
                      >
                        XML
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
