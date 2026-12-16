import React, { useState, useMemo } from 'react';
import type {
  AccountingState,
  DocumentTipo,
  JournalCausal,
  JournalLine,
  PaymentMethod,
  ReverseChargeNatura,
  VatRate,
} from '../types/accounting';
import { validateJournalEntryLines } from '../utils/accountingEngine';
import { calculateVatBreakdown, formatEuro, formatItalianDate } from '../utils/italianCompliance';
import {
  buildReverseChargeJournalLines,
  REVERSE_CHARGE_CATALOG,
} from '../utils/sdiAndReverseCharge';
import { generatePrimaNotaPdf } from '../utils/pdfEngine';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';
import { REFERENCE_TODAY } from '../data/seedData';

interface JournalScreenProps {
  state: AccountingState;
  mode: 'LIST' | 'CREATE';
  onSetMode: (mode: 'LIST' | 'CREATE') => void;
  onPostEntry: (payload: {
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
  }) => Promise<{ ok: boolean; error?: string }>;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
}

const CAUSAL_SHORT: Record<JournalCausal, string> = {
  FATTURA_VENDITA: 'FATT.VEND',
  FATTURA_ACQUISTO: 'FATT.ACQ',
  INCASSO_CLIENTE: 'INC.CLIE',
  PAGAMENTO_FORNITORE: 'PAG.FORN',
  PRIMA_NOTA: 'PR.NOTA',
  LIQUIDAZIONE_IVA: 'LIQ.IVA',
  RETTIFICA_MAGAZZINO: 'RETT.MAG',
};

export const JournalScreen: React.FC<JournalScreenProps> = ({
  state,
  mode,
  onSetMode,
  onPostEntry,
  onOpenPreview,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [causalFilter, setCausalFilter] = useState('TUTTE');
  const [expandedId, setExpandedId] = useState<string | null>(
    state.journalEntries[0]?.id ?? null
  );

  // Stato modulo creazione registrazione contabile
  const [entryMode, setEntryMode] = useState<'GUIDATA' | 'MANUALE'>('GUIDATA');
  const [date, setDate] = useState(REFERENCE_TODAY);
  const [documentRef, setDocumentRef] = useState('');
  const [description, setDescription] = useState('');
  const [invoiceType, setInvoiceType] = useState<'FATTURA_VENDITA' | 'FATTURA_ACQUISTO'>(
    'FATTURA_VENDITA'
  );
  const [partnerId, setPartnerId] = useState('');
  const [imponibileStr, setImponibileStr] = useState('');
  const [vatRate, setVatRate] = useState<VatRate>(state.customization.defaultVatRate);
  const [reverseCharge, setReverseCharge] = useState(false);
  const [rcNatura, setRcNatura] = useState<ReverseChargeNatura>('N6.7');
  const [counterAccount, setCounterAccount] = useState('4010');
  const [createSchedule, setCreateSchedule] = useState(true);
  const [dueDate, setDueDate] = useState('2026-12-19');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    state.customization.defaultPaymentMethod
  );

  // Stato scrittura manuale Partita Doppia
  const [causalManual, setCausalManual] = useState<JournalCausal>('PRIMA_NOTA');
  const [manualLines, setManualLines] = useState<JournalLine[]>([
    { id: 'ml-1', accountCode: '1020', debit: 0, credit: 0 },
    { id: 'ml-2', accountCode: '4010', debit: 0, credit: 0 },
  ]);

  const accountMap = useMemo(
    () => new Map(state.accounts.map((a) => [a.code, a])),
    [state.accounts]
  );

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...state.journalEntries]
      .sort((a, b) => b.date.localeCompare(a.date) || b.entryNumber - a.entryNumber)
      .filter((entry) => {
        if (causalFilter !== 'TUTTE' && entry.causal !== causalFilter) return false;
        if (!q) return true;
        return (
          entry.description.toLowerCase().includes(q) ||
          entry.documentRef.toLowerCase().includes(q) ||
          String(entry.entryNumber).includes(q) ||
          entry.lines.some((l) => l.accountCode.includes(q))
        );
      });
  }, [state.journalEntries, searchQuery, causalFilter]);

  const filteredPartners = useMemo(
    () =>
      state.partners.filter((p) =>
        invoiceType === 'FATTURA_VENDITA'
          ? p.type === 'CLIENTE' || p.type === 'ENTRAMBI'
          : p.type === 'FORNITORE' || p.type === 'ENTRAMBI'
      ),
    [state.partners, invoiceType]
  );

  const guidedBreakdown = useMemo(() => {
    const val = parseFloat(imponibileStr.replace(',', '.'));
    const cleanVal = Number.isFinite(val) ? val : 0;
    if (reverseCharge) {
      return {
        imponibile: cleanVal,
        iva: 0,
        totale: cleanVal,
        ivaIntegrata: calculateVatBreakdown(cleanVal, vatRate === 0 ? 22 : vatRate).iva,
      };
    }
    const base = calculateVatBreakdown(cleanVal, vatRate);
    return { ...base, ivaIntegrata: 0 };
  }, [imponibileStr, vatRate, reverseCharge]);

  const guidedLines: JournalLine[] = useMemo(() => {
    const { imponibile, iva } = guidedBreakdown;
    const partnerName = state.partners.find((p) => p.id === partnerId)?.ragioneSociale;
    if (reverseCharge) {
      return buildReverseChargeJournalLines({
        idPrefix: 'gl-rc',
        mode: invoiceType === 'FATTURA_VENDITA' ? 'VENDITA_RC' : 'ACQUISTO_RC',
        imponibile,
        virtualVatRate: vatRate === 0 ? 22 : vatRate,
        natura: rcNatura,
        counterAccountCode: counterAccount,
        partnerName,
      }).lines;
    }

    const { totale } = guidedBreakdown;
    if (invoiceType === 'FATTURA_VENDITA') {
      const lines: JournalLine[] = [
        { id: 'gl-1', accountCode: '1100', debit: totale, credit: 0 },
        { id: 'gl-2', accountCode: counterAccount || '4010', debit: 0, credit: imponibile },
      ];
      if (iva > 0) lines.push({ id: 'gl-3', accountCode: '2150', debit: 0, credit: iva });
      return lines;
    } else {
      const lines: JournalLine[] = [
        { id: 'gl-1', accountCode: counterAccount || '5010', debit: imponibile, credit: 0 },
      ];
      if (iva > 0) lines.push({ id: 'gl-2', accountCode: '1150', debit: iva, credit: 0 });
      lines.push({ id: 'gl-3', accountCode: '2010', debit: 0, credit: totale });
      return lines;
    }
  }, [guidedBreakdown, invoiceType, counterAccount, reverseCharge, rcNatura, vatRate, partnerId, state.partners]);

  const manualCheck = useMemo(() => validateJournalEntryLines(manualLines), [manualLines]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (entryMode === 'GUIDATA') {
      const res = await onPostEntry({
        date,
        causal: invoiceType,
        documentRef,
        description,
        partnerId: partnerId || undefined,
        vatAmount: reverseCharge ? guidedBreakdown.ivaIntegrata : guidedBreakdown.iva,
        vatType: invoiceType === 'FATTURA_VENDITA' ? 'DEBITO' : 'CREDITO',
        vatRate: reverseCharge ? 0 : vatRate,
        reverseCharge,
        reverseChargeNatura: reverseCharge ? rcNatura : undefined,
        reverseChargeVatAmount: reverseCharge ? guidedBreakdown.ivaIntegrata : undefined,
        documentTipo: reverseCharge
          ? invoiceType === 'FATTURA_ACQUISTO'
            ? 'TD16'
            : 'TD01'
          : 'TD01',
        lines: guidedLines,
        createSchedule:
          createSchedule && partnerId ? { dueDate, paymentMethod } : undefined,
      });
      if (res.ok) {
        setDocumentRef('');
        setDescription('');
        setImponibileStr('');
        setReverseCharge(false);
        onSetMode('LIST');
      }
    } else {
      const res = await onPostEntry({
        date,
        causal: causalManual,
        documentRef,
        description,
        lines: manualLines,
      });
      if (res.ok) {
        setDocumentRef('');
        setDescription('');
        onSetMode('LIST');
      }
    }
  };

  if (mode === 'CREATE') {
    return (
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
          <div className="text-[#22d3ee] font-semibold">
            ACG102R — IMMISSIONE SCRITTURA CONTABILE IN PARTITA DOPPIA
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEntryMode('GUIDATA')}
              className={`px-2.5 py-1 text-xs border ${
                entryMode === 'GUIDATA'
                  ? 'border-[#fde047] bg-[#0d2211] text-[#fde047]'
                  : 'border-[#166534] text-[#4ade80]'
              }`}
            >
              1=Fattura Guidata IVA
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('MANUALE')}
              className={`px-2.5 py-1 text-xs border ${
                entryMode === 'MANUALE'
                  ? 'border-[#fde047] bg-[#0d2211] text-[#fde047]'
                  : 'border-[#166534] text-[#4ade80]'
              }`}
            >
              2=Partita Doppia Libera
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="as-je-date" className="text-[#22d3ee] shrink-0">
              Data Reg.:
            </label>
            <input
              id="as-je-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="as-je-doc" className="text-[#22d3ee] shrink-0">
              N° Doc.:
            </label>
            <input
              id="as-je-doc"
              type="text"
              value={documentRef}
              onChange={(e) => setDocumentRef(e.target.value)}
              placeholder="FV-2026-240"
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="as-je-desc" className="text-[#22d3ee] shrink-0">
              Descr.:
            </label>
            <input
              id="as-je-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Vendita componenti"
              className="erp-field w-full"
            />
          </div>
        </div>

        {entryMode === 'GUIDATA' ? (
          <div className="space-y-4 border border-[#166534] p-3 bg-[#050d07]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-center gap-2">
                <label htmlFor="as-inv-type" className="text-[#22d3ee] shrink-0">
                  Causale IVA:
                </label>
                <select
                  id="as-inv-type"
                  value={invoiceType}
                  onChange={(e) => {
                    const next = e.target.value as 'FATTURA_VENDITA' | 'FATTURA_ACQUISTO';
                    setInvoiceType(next);
                    setPartnerId('');
                    setCounterAccount(next === 'FATTURA_VENDITA' ? '4010' : '5010');
                  }}
                  className="erp-select w-full"
                >
                  <option value="FATTURA_VENDITA">FATTURA VENDITA (IVA A DEBITO)</option>
                  <option value="FATTURA_ACQUISTO">FATTURA ACQUISTO (IVA A CREDITO)</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="as-partner" className="text-[#22d3ee] shrink-0">
                  {invoiceType === 'FATTURA_VENDITA' ? 'Cliente:' : 'Fornitore:'}
                </label>
                <select
                  id="as-partner"
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  className="erp-select w-full"
                >
                  <option value="">-- SELEZIONARE SOGGETTO --</option>
                  {filteredPartners.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.ragioneSociale} ({p.partitaIva})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="flex items-center gap-2">
                <label htmlFor="as-imp" className="text-[#22d3ee] shrink-0">
                  Imponibile:
                </label>
                <input
                  id="as-imp"
                  type="number"
                  step="0.01"
                  value={imponibileStr}
                  onChange={(e) => setImponibileStr(e.target.value)}
                  placeholder="1000.00"
                  className="erp-field w-full text-right"
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="as-vat" className="text-[#22d3ee] shrink-0">
                  Aliq. IVA:
                </label>
                <select
                  id="as-vat"
                  value={vatRate}
                  onChange={(e) => setVatRate(Number(e.target.value) as VatRate)}
                  className="erp-select w-full"
                >
                  <option value={22}>22% ORDINARIA</option>
                  <option value={10}>10% RIDOTTA</option>
                  <option value={4}>4% MINIMA</option>
                  <option value={0}>0% ESENTE ART.10</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="as-cnt" className="text-[#22d3ee] shrink-0">
                  Contropart.:
                </label>
                <select
                  id="as-cnt"
                  value={counterAccount}
                  onChange={(e) => setCounterAccount(e.target.value)}
                  className="erp-select w-full"
                >
                  {state.accounts
                    .filter((a) =>
                      invoiceType === 'FATTURA_VENDITA'
                        ? a.section === 'RICAVI'
                        : a.section === 'COSTI'
                    )
                    .map((a) => (
                      <option key={a.code} value={a.code}>
                        {a.code} {a.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#14532d]">
              <label className="flex items-center gap-2 text-[#fde047] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={reverseCharge}
                  onChange={(e) => setReverseCharge(e.target.checked)}
                />
                <span>Regime Reverse Charge (Art. 17 DPR 633/72)</span>
              </label>
              {reverseCharge && (
                <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                  <label htmlFor="as-rc-nat" className="text-[#22d3ee] text-xs shrink-0">
                    Natura N6:
                  </label>
                  <select
                    id="as-rc-nat"
                    value={rcNatura}
                    onChange={(e) => setRcNatura(e.target.value as ReverseChargeNatura)}
                    className="erp-select text-xs w-full"
                  >
                    {REVERSE_CHARGE_CATALOG.map((c) => (
                      <option key={c.natura} value={c.natura}>
                        {c.natura} — {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[#14532d]">
              <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer">
                <input
                  type="checkbox"
                  checked={createSchedule}
                  onChange={(e) => setCreateSchedule(e.target.checked)}
                />
                <span>Genera rata in Scadenzario</span>
              </label>
              {createSchedule && (
                <>
                  <div className="flex items-center gap-2">
                    <label htmlFor="as-due" className="text-[#22d3ee] text-xs">
                      Scadenza:
                    </label>
                    <input
                      id="as-due"
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="erp-field text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="as-pm" className="text-[#22d3ee] text-xs">
                      Metodo:
                    </label>
                    <select
                      id="as-pm"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="erp-select text-xs"
                    >
                      <option value="BONIFICO_SEPA">BONIFICO SEPA</option>
                      <option value="RIBA">RI.BA.</option>
                      <option value="CARTA_AZIENDALE">CARTA</option>
                      <option value="CONTANTI">CONTANTI</option>
                    </select>
                  </div>
                </>
              )}
            </div>

            <div className="pt-2 border-t border-[#14532d] flex flex-wrap justify-between gap-2 text-xs text-[#f0fdf4]">
              <span>Imponibile: {formatEuro(guidedBreakdown.imponibile)}</span>
              {reverseCharge ? (
                <span className="text-[#fde047]">
                  Reverse Charge {rcNatura} · IVA integrata (D/A):{' '}
                  {formatEuro(guidedBreakdown.ivaIntegrata)}
                </span>
              ) : (
                <span>IVA ({vatRate}%): {formatEuro(guidedBreakdown.iva)}</span>
              )}
              <span className="text-[#fde047] font-bold">
                TOTALE FATTURA: {formatEuro(guidedBreakdown.totale)}
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-3 border border-[#166534] p-3 bg-[#050d07]">
            <div className="flex items-center gap-2">
              <label htmlFor="as-man-cau" className="text-[#22d3ee]">
                Causale:
              </label>
              <select
                id="as-man-cau"
                value={causalManual}
                onChange={(e) => setCausalManual(e.target.value as JournalCausal)}
                className="erp-select"
              >
                <option value="PRIMA_NOTA">PRIMA NOTA GENERALE</option>
                <option value="LIQUIDAZIONE_IVA">LIQUIDAZIONE IVA</option>
                <option value="INCASSO_CLIENTE">INCASSO CLIENTE</option>
                <option value="PAGAMENTO_FORNITORE">PAGAMENTO FORNITORE</option>
              </select>
            </div>

            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="text-[#22d3ee] border-b border-[#166534]">
                  <th className="py-1 pr-2">CONTO</th>
                  <th className="py-1 px-2 text-right w-36">DARE (€)</th>
                  <th className="py-1 px-2 text-right w-36">AVERE (€)</th>
                  <th className="py-1 pl-2 w-20 text-right">OPZ.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#14532d]">
                {manualLines.map((line, idx) => (
                  <tr key={line.id}>
                    <td className="py-1.5 pr-2">
                      <select
                        aria-label={`Conto riga ${idx + 1}`}
                        value={line.accountCode}
                        onChange={(e) =>
                          setManualLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id ? { ...l, accountCode: e.target.value } : l
                            )
                          )
                        }
                        className="erp-select w-full"
                      >
                        {state.accounts.map((a) => (
                          <option key={a.code} value={a.code}>
                            {a.code} · {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`Dare riga ${idx + 1}`}
                        value={line.debit || ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value) || 0;
                          setManualLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id ? { ...l, debit: v, credit: v > 0 ? 0 : l.credit } : l
                            )
                          );
                        }}
                        className="erp-field w-full text-right"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`Avere riga ${idx + 1}`}
                        value={line.credit || ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value) || 0;
                          setManualLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id ? { ...l, credit: v, debit: v > 0 ? 0 : l.debit } : l
                            )
                          );
                        }}
                        className="erp-field w-full text-right"
                      />
                    </td>
                    <td className="py-1.5 pl-2 text-right">
                      <button
                        type="button"
                        disabled={manualLines.length <= 2}
                        onClick={() =>
                          setManualLines((prev) => prev.filter((l) => l.id !== line.id))
                        }
                        className="text-[#f87171] disabled:opacity-30 hover:underline"
                      >
                        4=Canc
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#14532d] text-xs">
              <button
                type="button"
                onClick={() =>
                  setManualLines((prev) => [
                    ...prev,
                    { id: `ml-${Date.now()}`, accountCode: '1020', debit: 0, credit: 0 },
                  ])
                }
                className="px-2.5 py-1 border border-[#22c55e] text-[#dcfce7] hover:bg-[#14532d]"
              >
                + Aggiungi Riga
              </button>
              <div className="flex items-center gap-4">
                <span>DARE: {formatEuro(manualCheck.totalDebit)}</span>
                <span>AVERE: {formatEuro(manualCheck.totalCredit)}</span>
                <span className={manualCheck.valid ? 'text-[#4ade80] font-bold' : 'text-[#f87171] font-bold'}>
                  {manualCheck.valid
                    ? 'QUADRATURA OK'
                    : `SBILANCIO: ${formatEuro(manualCheck.difference)}`}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Contabilizza su Server
          </button>
          <button
            type="button"
            onClick={() => onSetMode('LIST')}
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
      {/* Barra filtri subfile Prima Nota */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#166534]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="pn-search" className="text-[#22d3ee] text-xs">
              Ricerca:
            </label>
            <input
              id="pn-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Doc, descrizione, conto..."
              className="erp-field text-xs w-56"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="pn-causal" className="text-[#22d3ee] text-xs">
              Causale:
            </label>
            <select
              id="pn-causal"
              value={causalFilter}
              onChange={(e) => setCausalFilter(e.target.value)}
              className="erp-select text-xs"
            >
              <option value="TUTTE">TUTTE</option>
              {Object.entries(CAUSAL_SHORT).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPreview({ kind: 'PDF', pdf: generatePrimaNotaPdf(state) })}
            className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
          >
            Stampa PDF Prima Nota
          </button>
          <button
            type="button"
            onClick={() => onSetMode('CREATE')}
            className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
          >
            F6=Nuova Scrittura
          </button>
        </div>
      </div>

      {/* Tabella subfile scritture contabili */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
          <thead>
            <tr className="text-[#22d3ee] border-b border-[#166534]">
              <th className="py-1.5 pr-2">OPZ</th>
              <th className="py-1.5 px-2">N°REG</th>
              <th className="py-1.5 px-2">DATA</th>
              <th className="py-1.5 px-2">CAUSALE</th>
              <th className="py-1.5 px-2">DOC.RIF.</th>
              <th className="py-1.5 px-2">DESCRIZIONE</th>
              <th className="py-1.5 pl-2 text-right">TOTALE DARE/AVERE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {filteredEntries.map((entry) => {
              const total = entry.lines.reduce((s, l) => s + l.debit, 0);
              const isOpen = expandedId === entry.id;
              return (
                <React.Fragment key={entry.id}>
                  <tr className="hover:bg-[#09190c]">
                    <td className="py-1.5 pr-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : entry.id)}
                        className="text-[#fde047] hover:underline font-semibold"
                      >
                        {isOpen ? '5-' : '5=Dett'}
                      </button>
                    </td>
                    <td className="py-1.5 px-2 text-[#f0fdf4] font-semibold">
                      #{String(entry.entryNumber).padStart(4, '0')}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">{formatItalianDate(entry.date)}</td>
                    <td className="py-1.5 px-2 text-[#22d3ee] whitespace-nowrap">
                      {CAUSAL_SHORT[entry.causal]}
                      {entry.reverseCharge && (
                        <span className="ml-1 text-[10px] text-[#fde047]">
                          [RC {entry.reverseChargeNatura ?? 'N6'}]
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-[#bbf7d0] whitespace-nowrap">
                      {entry.documentRef}
                    </td>
                    <td className="py-1.5 px-2">{entry.description}</td>
                    <td className="py-1.5 pl-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                      {formatEuro(total)}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-[#061108]">
                      <td colSpan={7} className="px-6 py-2 border-l-2 border-[#22c55e]">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-[#22c55e] border-b border-[#14532d]">
                              <th className="py-1 text-left w-20">CONTO</th>
                              <th className="py-1 text-left">DESCRIZIONE CONTO PARTITA DOPPIA</th>
                              <th className="py-1 text-right w-32">DARE</th>
                              <th className="py-1 text-right w-32">AVERE</th>
                            </tr>
                          </thead>
                          <tbody>
                            {entry.lines.map((line) => (
                              <tr key={line.id}>
                                <td className="py-0.5 text-[#fde047]">{line.accountCode}</td>
                                <td className="py-0.5 text-[#bbf7d0]">
                                  {accountMap.get(line.accountCode)?.name ?? 'Conto'}
                                  {line.note ? ` (${line.note})` : ''}
                                </td>
                                <td className="py-0.5 text-right text-[#f0fdf4]">
                                  {line.debit > 0 ? formatEuro(line.debit) : '—'}
                                </td>
                                <td className="py-0.5 text-right text-[#f0fdf4]">
                                  {line.credit > 0 ? formatEuro(line.credit) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
