import React, { useState, useMemo } from 'react';
import type { AccountingState } from '../types/accounting';
import {
  computeAccountBalances,
  computeBilancioCEE,
  computeLiquidazioneIva,
} from '../utils/accountingEngine';
import { formatEuro } from '../utils/italianCompliance';
import { generateBilancioIvaPdf, generatePianoContiPdf } from '../utils/pdfEngine';
import { calculateInvoiceTotals } from '../utils/sdiAndReverseCharge';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';

interface LedgerAndBalanceScreenProps {
  state: AccountingState;
  view: 'PIANO_CONTI' | 'BILANCIO_IVA';
  onSwitchView: (view: 'PIANO_CONTI' | 'BILANCIO_IVA') => void;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
}

export const LedgerAndBalanceScreen: React.FC<LedgerAndBalanceScreenProps> = ({
  state,
  view,
  onSwitchView,
  onOpenPreview,
}) => {
  const [sectionFilter, setSectionFilter] = useState('TUTTE');
  const [ivaPeriod, setIvaPeriod] = useState('2026-11');

  const balances = useMemo(
    () => computeAccountBalances(state.accounts, state.journalEntries),
    [state.accounts, state.journalEntries]
  );

  const filteredAccounts = useMemo(
    () =>
      sectionFilter === 'TUTTE'
        ? balances
        : balances.filter((b) => b.account.section === sectionFilter),
    [balances, sectionFilter]
  );

  const bilancio = useMemo(
    () => computeBilancioCEE(state.accounts, state.journalEntries),
    [state.accounts, state.journalEntries]
  );

  const iva = useMemo(
    () =>
      computeLiquidazioneIva(
        state.accounts,
        state.journalEntries,
        ivaPeriod === 'TUTTO' ? undefined : ivaPeriod
      ),
    [state.accounts, state.journalEntries, ivaPeriod]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#166534]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSwitchView('PIANO_CONTI')}
            className={`px-3 py-1 text-xs border ${
              view === 'PIANO_CONTI'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            DSPPDC · Piano dei Conti
          </button>
          <button
            type="button"
            onClick={() => onSwitchView('BILANCIO_IVA')}
            className={`px-3 py-1 text-xs border ${
              view === 'BILANCIO_IVA'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            DSPBIL · Bilancio CEE & Liquidazione IVA
          </button>
        </div>

        {view === 'PIANO_CONTI' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="pdc-sec" className="text-[#22d3ee] text-xs">
              Sezione:
            </label>
            <select
              id="pdc-sec"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="erp-select text-xs"
            >
              <option value="TUTTE">TUTTE LE SEZIONI</option>
              <option value="ATTIVO">ATTIVO</option>
              <option value="PASSIVO">PASSIVO</option>
              <option value="PATRIMONIO_NETTO">PATRIMONIO NETTO</option>
              <option value="RICAVI">RICAVI</option>
              <option value="COSTI">COSTI</option>
            </select>
            <button
              type="button"
              onClick={() => onOpenPreview({ kind: 'PDF', pdf: generatePianoContiPdf(state) })}
              className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
            >
              Stampa PDF Piano Conti
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="iva-per" className="text-[#22d3ee] text-xs">
              Periodo IVA:
            </label>
            <select
              id="iva-per"
              value={ivaPeriod}
              onChange={(e) => setIvaPeriod(e.target.value)}
              className="erp-select text-xs"
            >
              <option value="2026-11">NOVEMBRE 2026</option>
              <option value="2026-10">OTTOBRE 2026</option>
              <option value="TUTTO">CUMULATO ESERCIZIO</option>
            </select>
            <button
              type="button"
              onClick={() =>
                onOpenPreview({ kind: 'PDF', pdf: generateBilancioIvaPdf(state, ivaPeriod) })
              }
              className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
            >
              Stampa PDF Bilancio & IVA
            </button>
          </div>
        )}
      </div>

      {view === 'PIANO_CONTI' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead>
              <tr className="text-[#22d3ee] border-b border-[#166534]">
                <th className="py-1.5 pr-2">COD.</th>
                <th className="py-1.5 px-2">DESCRIZIONE CONTO</th>
                <th className="py-1.5 px-2">VOCE CEE</th>
                <th className="py-1.5 px-2">SEZIONE</th>
                <th className="py-1.5 px-2 text-right">PROG. DARE</th>
                <th className="py-1.5 px-2 text-right">PROG. AVERE</th>
                <th className="py-1.5 pl-2 text-right">SALDO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0f2915]">
              {filteredAccounts.map((b) => (
                <tr key={b.account.code} className="hover:bg-[#09190c]">
                  <td className="py-1.5 pr-2 text-[#fde047] font-semibold">{b.account.code}</td>
                  <td className="py-1.5 px-2 text-[#f0fdf4]">{b.account.name}</td>
                  <td className="py-1.5 px-2 text-[#22d3ee]">{b.account.ceeCode}</td>
                  <td className="py-1.5 px-2 text-[#4ade80]">{b.account.section}</td>
                  <td className="py-1.5 px-2 text-right">{formatEuro(b.totalDebit)}</td>
                  <td className="py-1.5 px-2 text-right">{formatEuro(b.totalCredit)}</td>
                  <td className="py-1.5 pl-2 text-right font-semibold text-[#f0fdf4]">
                    {formatEuro(b.balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 text-xs sm:text-[13px]">
          {/* STATO PATRIMONIALE ART. 2424 */}
          <div className="xl:col-span-7 border border-[#166534] bg-[#050d07] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
              <span className="text-[#22d3ee] font-semibold">
                STATO PATRIMONIALE (ART. 2424 CODICE CIVILE)
              </span>
              <span
                className={
                  bilancio.statoPatrimoniale.quadratura
                    ? 'text-[#4ade80] font-semibold'
                    : 'text-[#f87171] font-semibold'
                }
              >
                {bilancio.statoPatrimoniale.quadratura ? 'QUADRATURA VERIFICATA' : 'SBILANCIO'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <div className="text-[#fde047] font-semibold border-b border-[#14532d] pb-1">
                  ATTIVO
                </div>
                {bilancio.statoPatrimoniale.bySection.ATTIVO.map((row) => (
                  <div key={row.account.code} className="flex justify-between items-baseline gap-2">
                    <span className="text-[#bbf7d0] leading-snug">
                      <span className="text-[#22d3ee]">{row.account.ceeCode} </span>
                      {row.account.name}
                    </span>
                    <span className="text-[#f0fdf4] shrink-0">{formatEuro(row.balance)}</span>
                  </div>
                ))}
                <div className="pt-2 border-t border-[#166534] flex justify-between font-bold text-[#f0fdf4]">
                  <span>TOTALE ATTIVO</span>
                  <span>{formatEuro(bilancio.statoPatrimoniale.totaleAttivo)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[#fde047] font-semibold border-b border-[#14532d] pb-1">
                  PASSIVO E PATRIMONIO NETTO
                </div>
                {bilancio.statoPatrimoniale.bySection.PATRIMONIO_NETTO.map((row) => (
                  <div key={row.account.code} className="flex justify-between items-baseline gap-2">
                    <span className="text-[#bbf7d0] leading-snug">
                      <span className="text-[#22d3ee]">{row.account.ceeCode} </span>
                      {row.account.name}
                    </span>
                    <span className="text-[#f0fdf4] shrink-0">{formatEuro(row.balance)}</span>
                  </div>
                ))}
                <div className="flex justify-between items-baseline gap-2">
                  <span className="text-[#bbf7d0] leading-snug">
                    <span className="text-[#22d3ee]">SP A.IX </span>
                    Utile/Perdita d&apos;esercizio
                  </span>
                  <span className="text-[#fde047] font-semibold shrink-0">
                    {formatEuro(bilancio.statoPatrimoniale.risultatoEsercizio)}
                  </span>
                </div>
                {bilancio.statoPatrimoniale.bySection.PASSIVO.map((row) => (
                  <div key={row.account.code} className="flex justify-between items-baseline gap-2">
                    <span className="text-[#bbf7d0] leading-snug">
                      <span className="text-[#22d3ee]">{row.account.ceeCode} </span>
                      {row.account.name}
                    </span>
                    <span className="text-[#f0fdf4] shrink-0">{formatEuro(row.balance)}</span>
                  </div>
                ))}
                <div className="pt-2 border-t border-[#166534] flex justify-between font-bold text-[#f0fdf4]">
                  <span>TOTALE PASSIVO E NETTO</span>
                  <span>{formatEuro(bilancio.statoPatrimoniale.totalePassivoENetto)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* CONTO ECONOMICO & LIQUIDAZIONE IVA */}
          <div className="xl:col-span-5 space-y-5">
            <div className="border border-[#166534] bg-[#050d07] p-4 space-y-2.5">
              <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-1.5">
                CONTO ECONOMICO (ART. 2425 CODICE CIVILE)
              </div>
              <div className="text-[#fde047] font-semibold">A) Valore della Produzione</div>
              {bilancio.statoPatrimoniale.bySection.RICAVI.map((r) => (
                <div key={r.account.code} className="flex justify-between">
                  <span className="text-[#bbf7d0]">{r.account.name}</span>
                  <span className="text-[#f0fdf4]">{formatEuro(r.balance)}</span>
                </div>
              ))}
              <div className="flex justify-between font-semibold text-[#f0fdf4] pt-1 border-t border-[#14532d]">
                <span>Totale A)</span>
                <span>{formatEuro(bilancio.contoEconomico.valoreProduzione)}</span>
              </div>

              <div className="text-[#fde047] font-semibold pt-2">B) Costi della Produzione</div>
              {bilancio.statoPatrimoniale.bySection.COSTI.map((c) => (
                <div key={c.account.code} className="flex justify-between">
                  <span className="text-[#bbf7d0]">{c.account.name}</span>
                  <span className="text-[#f0fdf4]">{formatEuro(c.balance)}</span>
                </div>
              ))}
              <div className="flex justify-between font-semibold text-[#f0fdf4] pt-1 border-t border-[#14532d]">
                <span>Totale B)</span>
                <span>{formatEuro(bilancio.contoEconomico.costiProduzione)}</span>
              </div>

              <div className="pt-2 border-t border-[#166534] flex justify-between font-bold text-[#fde047]">
                <span>DIFFERENZA (A - B)</span>
                <span>{formatEuro(bilancio.contoEconomico.risultatoAnteImposte)}</span>
              </div>
            </div>

            <div className="border border-[#166534] bg-[#050d07] p-4 space-y-2">
              <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-1.5">
                LIQUIDAZIONE IVA PERIODICA (D.P.R. 633/72)
              </div>
              <div className="flex justify-between">
                <span>IVA a Debito su vendite (2150)</span>
                <span className="text-[#f0fdf4]">{formatEuro(iva.ivaDebito)}</span>
              </div>
              <div className="flex justify-between">
                <span>IVA a Credito su acquisti (1150)</span>
                <span className="text-[#f0fdf4]">- {formatEuro(iva.ivaCredito)}</span>
              </div>
              <div className="pt-2 border-t border-[#166534] flex justify-between font-bold">
                <span className={iva.stato === 'A_DEBITO' ? 'text-[#facc15]' : 'text-[#4ade80]'}>
                  {iva.stato === 'A_DEBITO'
                    ? 'IVA DA VERSARE (MOD. F24)'
                    : iva.stato === 'A_CREDITO'
                    ? 'CREDITO IVA A RIPORTO'
                    : 'LIQUIDAZIONE IN PAREGGIO'}
                </span>
                <span className={iva.stato === 'A_DEBITO' ? 'text-[#facc15]' : 'text-[#4ade80]'}>
                  {formatEuro(Math.abs(iva.saldoIva))}
                </span>
              </div>
            </div>

            {/* Scheda registro Inversione Contabile (Reverse Charge) */}
            <div className="border border-[#166534] bg-[#050d07] p-4 space-y-2">
              <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-1.5">
                REGISTRO REVERSE CHARGE (ART. 17 D.P.R. 633/72)
              </div>
              {(() => {
                const rcDocs = state.invoices.filter((i) => i.reverseCharge);
                const rcTaxable = rcDocs.reduce(
                  (sum, inv) =>
                    sum +
                    calculateInvoiceTotals(
                      inv.lines,
                      inv.reverseCharge,
                      inv.reverseChargeNatura,
                      inv.virtualVatRate ?? 22
                    ).imponibile,
                  0
                );
                const rcVirtualVat = rcDocs.reduce(
                  (sum, inv) =>
                    sum +
                    calculateInvoiceTotals(
                      inv.lines,
                      inv.reverseCharge,
                      inv.reverseChargeNatura,
                      inv.virtualVatRate ?? 22
                    ).ivaReverseChargeVirtuale,
                  0
                );
                return (
                  <>
                    <div className="flex justify-between">
                      <span>Operazioni Reverse Charge (TD16-TD19 / N6.x)</span>
                      <span className="text-[#f0fdf4] font-semibold">{rcDocs.length} doc.</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Imponibile in Inversione Contabile</span>
                      <span className="text-[#f0fdf4]">{formatEuro(rcTaxable)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>IVA Integrata Doppia Annotazione (1150 / 2150)</span>
                      <span className="text-[#fde047] font-semibold">{formatEuro(rcVirtualVat)}</span>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
