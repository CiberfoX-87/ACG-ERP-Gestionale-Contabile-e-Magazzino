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
import {
  ErpRoute,
  MenuId,
  MenuItemDef,
  getMenuBreadcrumb,
  getMenuNode,
} from '../utils/menuTree';

export type { ErpRoute };

interface MenuScreenProps {
  state: AccountingState;
  activeMenuId: MenuId;
  adminUnlocked: boolean;
  onActivateOption: (item: MenuItemDef) => void;
  onNavigateSubmenu: (menuId: MenuId) => void;
  onGoBackSubmenu: () => void;
}

export const MenuScreen: React.FC<MenuScreenProps> = ({
  state,
  activeMenuId,
  adminUnlocked,
  onActivateOption,
  onNavigateSubmenu,
  onGoBackSubmenu,
}) => {
  const balances = computeAccountBalances(state.accounts, state.journalEntries);
  const cash = balances.find((b) => b.account.code === '1010')?.balance ?? 0;
  const bank = balances.find((b) => b.account.code === '1020')?.balance ?? 0;
  const bilancio = computeBilancioCEE(state.accounts, state.journalEntries);
  const iva = computeLiquidazioneIva(state.accounts, state.journalEntries, '2026-11');
  const warehouse = computeWarehouseValuation(state.warehouseItems);
  const schedule = computeScheduleSummary(state.scheduleItems, REFERENCE_TODAY);

  const activeNode = getMenuNode(activeMenuId);
  const breadcrumb = getMenuBreadcrumb(activeMenuId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Sinistra: Menu gerarchico ACG ERP (massimo 4 voci selezionabili a video) */}
      <section className="lg:col-span-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
          <div className="text-xs text-[#22c55e] flex flex-wrap items-center gap-1.5">
            <span>Percorso:</span>
            {breadcrumb.map((node, idx) => (
              <React.Fragment key={node.id}>
                {idx > 0 && <span className="text-[#166534]">&gt;</span>}
                <button
                  type="button"
                  onClick={() => onNavigateSubmenu(node.id)}
                  className={`hover:underline ${
                    node.id === activeMenuId
                      ? 'text-[#fde047] font-semibold'
                      : 'text-[#4ade80]'
                  }`}
                >
                  {node.shortLabel}
                </button>
              </React.Fragment>
            ))}
          </div>

          {activeNode.parentId && (
            <button
              type="button"
              onClick={onGoBackSubmenu}
              className="px-2.5 py-0.5 border border-[#166534] text-xs text-[#22d3ee] hover:border-[#fde047] hover:text-[#fde047] transition-colors"
            >
              F12 = Sottomenu precedente
            </button>
          )}
        </div>

        <div className="text-[#22d3ee] font-semibold">
          Selezionare una delle opzioni (1-{activeNode.items.length}) o digitare un comando diretto nella riga ===&gt;:
        </div>

        <div className="space-y-2 pl-1">
          {activeNode.items.map((opt) => (
            <button
              key={`${activeNode.id}-${opt.num}`}
              type="button"
              onClick={() => onActivateOption(opt)}
              data-menu-option={opt.num}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 border text-left transition-colors group ${
                opt.adminOnly
                  ? 'border-[#3f2e09] hover:border-[#facc15] hover:bg-[#1a1405]'
                  : 'border-[#14532d] hover:border-[#22d3ee] hover:bg-[#0d2211]'
              } focus-visible:outline-1 focus-visible:outline-[#fde047]`}
            >
              <span
                className={
                  opt.adminOnly
                    ? 'text-[#facc15] group-hover:text-[#fef08a]'
                    : 'text-[#4ade80] group-hover:text-[#fde047]'
                }
              >
                <span className="inline-block w-7 text-[#f0fdf4] font-bold">{opt.num}.</span>
                <span>{opt.label}</span>
              </span>
              <span className="text-xs text-[#22c55e] shrink-0">
                [{opt.cmd}]
                {opt.adminOnly && !adminUnlocked ? ' · ADMIN' : ''}
              </span>
            </button>
          ))}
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
          <div className="text-[#16a34a]">
            Comandi rapidi sempre attivi su riga <code>===&gt;</code>: WRKPNT, WRKMAG, WRKSDI, WRKCFG, WRKLOG, WRKMAIL, WRKREST, SIMAUTO, NIS2, GO MAIN.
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
