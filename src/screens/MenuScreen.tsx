import React from 'react';
import type { AccountingState } from '../types/accounting';
import {
  computeAccountBalances,
  computeBilancioCEE,
  computeLiquidazioneIva,
  computeScheduleSummary,
  computeWarehouseValuation,
} from '../utils/accountingEngine';
import { formatEuro, formatItalianDate } from '../utils/italianCompliance';
import { REFERENCE_TODAY } from '../data/seedData';

export type ErpRoute =
  | 'MENU'
  | 'PRIMA_NOTA'
  | 'NUOVA_SCRITTURA'
  | 'PIANO_CONTI'
  | 'BILANCIO_IVA'
  | 'MAGAZZINO'
  | 'MOVIMENTO_MAG'
  | 'FORNITORI'
  | 'SCADENZARIO'
  | 'FATTURE_SDI'
  | 'DDT'
  | 'PERSONALIZZAZIONE'
  | 'IMPORT_CSV'
  | 'LOG_AUDIT'
  | 'EMAIL'
  | 'REST_API'
  | 'SIM_RICAMBI'
  | 'NIS2_GDPR';

interface MenuScreenProps {
  state: AccountingState;
  onSelectRoute: (route: ErpRoute) => void;
  onResetArchives: () => void;
}

const MENU_OPTIONS: { num: string; label: string; cmd: string; route: ErpRoute }[] = [
  { num: '1', label: 'Gestione Prima Nota e Partita Doppia', cmd: 'WRKPNT', route: 'PRIMA_NOTA' },
  { num: '2', label: 'Immissione Rapida Scrittura Contabile', cmd: 'ADDJRN', route: 'NUOVA_SCRITTURA' },
  { num: '3', label: 'Piano dei Conti e Saldi Contabili', cmd: 'DSPPDC', route: 'PIANO_CONTI' },
  { num: '4', label: 'Bilancio CEE (Art. 2424/2425) e IVA', cmd: 'DSPBIL', route: 'BILANCIO_IVA' },
  { num: '5', label: 'Gestione Magazzino e Giacenze OIC 13', cmd: 'WRKMAG', route: 'MAGAZZINO' },
  { num: '6', label: 'Movimenti Magazzino Carico / Scarico', cmd: 'WRKMOV', route: 'MOVIMENTO_MAG' },
  { num: '7', label: 'Anagrafica Fornitori e Clienti (SDI)', cmd: 'WRKFOR', route: 'FORNITORI' },
  { num: '8', label: 'Scadenzario Clienti e Fornitori', cmd: 'WRKSCA', route: 'SCADENZARIO' },
  { num: '9', label: 'Fatturazione Elettronica SDI, Reverse Charge & Cortesia PDF', cmd: 'WRKSDI', route: 'FATTURE_SDI' },
  { num: '10', label: 'Documenti di Trasporto (DDT ex D.P.R. 472/96) & PDF', cmd: 'WRKDDT', route: 'DDT' },
  { num: '11', label: 'Motore di Personalizzazione Ditta, Terminale & PDF', cmd: 'WRKCFG', route: 'PERSONALIZZAZIONE' },
  { num: '12', label: 'Importazione Batch File CSV (Magazzino, Partner, Scadenze)', cmd: 'CPYFRMIMPF', route: 'IMPORT_CSV' },
  { num: '13', label: 'Log Applicativo & Amministratori di Sistema (SHA3-512)', cmd: 'WRKLOG', route: 'LOG_AUDIT' },
  { num: '14', label: 'Comunicazioni Email Aziendali (SMTP TLS / OAuth2)', cmd: 'WRKMAIL', route: 'EMAIL' },
  { num: '15', label: 'Integrazione REST API Esterna Prezzi & Codici Articoli', cmd: 'WRKREST', route: 'REST_API' },
  { num: '16', label: 'Simulazione Azienda Autoricambi Italia & OEM', cmd: 'SIMAUTO', route: 'SIM_RICAMBI' },
  { num: '17', label: 'Conformità NIS2, GDPR (UE 2016/679) & Crittografia PQC', cmd: 'NIS2', route: 'NIS2_GDPR' },
];

export const MenuScreen: React.FC<MenuScreenProps> = ({
  state,
  onSelectRoute,
  onResetArchives,
}) => {
  const balances = computeAccountBalances(state.accounts, state.journalEntries);
  const cash = balances.find((b) => b.account.code === '1010')?.balance ?? 0;
  const bank = balances.find((b) => b.account.code === '1020')?.balance ?? 0;
  const bilancio = computeBilancioCEE(state.accounts, state.journalEntries);
  const iva = computeLiquidazioneIva(state.accounts, state.journalEntries, '2026-11');
  const warehouse = computeWarehouseValuation(state.warehouseItems);
  const schedule = computeScheduleSummary(state.scheduleItems, REFERENCE_TODAY);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Classic ACG ERP Numbered Menu */}
      <section className="lg:col-span-7 space-y-4">
        <div className="text-[#22d3ee] font-semibold">
          Selezionare una delle seguenti opzioni (o digitare il comando nella riga ===&gt;):
        </div>

        <div className="space-y-1.5 pl-1">
          {MENU_OPTIONS.map((opt) => (
            <button
              key={opt.num}
              type="button"
              onClick={() => onSelectRoute(opt.route)}
              className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-[#0d2211] focus-visible:bg-[#0d2211] focus-visible:outline-1 focus-visible:outline-[#fde047] transition-colors group"
            >
              <span className="text-[#4ade80] group-hover:text-[#fde047]">
                <span className="inline-block w-7 text-[#f0fdf4] font-bold">{opt.num}.</span>
                <span>{opt.label}</span>
              </span>
              <span className="text-xs text-[#22c55e] shrink-0">[{opt.cmd}]</span>
            </button>
          ))}

          <div className="pt-3 border-t border-[#14532d]">
            <button
              type="button"
              onClick={onResetArchives}
              className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-[#0d2211] transition-colors group"
            >
              <span className="text-[#facc15] group-hover:text-[#fef08a]">
                <span className="inline-block w-7 font-bold">90.</span>
                <span>Ripristina Archivi Server ai Dati Iniziali</span>
              </span>
              <span className="text-xs text-[#ca8a04] shrink-0">[RSTLIB]</span>
            </button>
          </div>
        </div>

        <div className="pt-2 text-xs text-[#22c55e] space-y-1">
          <div>
            Normativa attiva: <span className="text-[#bbf7d0]">{state.company.regimeContabile}</span>
          </div>
          <div>
            Codice ATECO: <span className="text-[#bbf7d0]">{state.company.codiceAteco}</span>
          </div>
          <div>
            Sede legale: <span className="text-[#bbf7d0]">{state.company.indirizzo}</span>
          </div>
        </div>
      </section>

      {/* Destra: riepilogo in tempo reale di contabilità e magazzino su server */}
      <section className="lg:col-span-5 border border-[#166534] bg-[#050d07] p-4 space-y-4">
        <div className="flex items-center justify-between border-b border-[#166534] pb-2">
          <span className="text-[#22d3ee] font-semibold">SITUAZIONE ARCHIVI SERVER</span>
          <span className="text-xs text-[#22c55e]">{formatItalianDate(REFERENCE_TODAY)}</span>
        </div>

        <div className="space-y-2 text-xs sm:text-[13px]">
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Liquidità (Banca 1020 + Cassa 1010)</span>
            <span className="text-[#f0fdf4] font-semibold">{formatEuro(bank + cash)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Crediti Aperti v/Clienti</span>
            <span className="text-[#4ade80] font-semibold">
              {formatEuro(schedule.totaleCreditiAperti)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Debiti Aperti v/Fornitori</span>
            <span className="text-[#f87171] font-semibold">
              {formatEuro(schedule.totaleDebitiAperti)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Partite Scadute (Clienti + Forn.)</span>
            <span
              className={
                schedule.creditiScaduti + schedule.debitiScaduti > 0
                  ? 'text-[#f87171] font-semibold'
                  : 'text-[#4ade80]'
              }
            >
              {formatEuro(schedule.creditiScaduti + schedule.debitiScaduti)}
            </span>
          </div>
          <div className="border-t border-[#14532d] my-2" />
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Ricavi Esercizio (CE A)</span>
            <span className="text-[#f0fdf4]">{formatEuro(bilancio.contoEconomico.valoreProduzione)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Costi Esercizio (CE B)</span>
            <span className="text-[#f0fdf4]">{formatEuro(bilancio.contoEconomico.costiProduzione)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#22d3ee]">Risultato Ante Imposte (A-B)</span>
            <span className="text-[#fde047] font-semibold">
              {formatEuro(bilancio.contoEconomico.risultatoAnteImposte)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">
              Liquidazione IVA Nov ({iva.stato === 'A_DEBITO' ? 'F24' : 'Credito'})
            </span>
            <span className={iva.stato === 'A_DEBITO' ? 'text-[#facc15] font-semibold' : 'text-[#4ade80] font-semibold'}>
              {formatEuro(Math.abs(iva.saldoIva))}
            </span>
          </div>
          <div className="border-t border-[#14532d] my-2" />
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Magazzino OIC 13 (CMP)</span>
            <span className="text-[#f0fdf4] font-semibold">
              {formatEuro(warehouse.totalInventoryValue)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-[#4ade80]">Articoli Sotto Scorta / Esauriti</span>
            <span
              className={
                warehouse.lowStockCount + warehouse.outOfStockCount > 0
                  ? 'text-[#facc15] font-semibold'
                  : 'text-[#4ade80]'
              }
            >
              {warehouse.lowStockCount} sotto scorta · {warehouse.outOfStockCount} esauriti
            </span>
          </div>
        </div>

        <div className="border-t border-[#166534] pt-3 text-xs text-[#22c55e] flex flex-wrap justify-between gap-2">
          <span>Scritture: {state.journalEntries.length}</span>
          <span>Fatture SDI: {state.invoices.length}</span>
          <span>DDT: {state.transportDocuments.length}</span>
          <span>Soggetti: {state.partners.length}</span>
          <span>Articoli: {state.warehouseItems.length}</span>
        </div>
      </section>
    </div>
  );
};
