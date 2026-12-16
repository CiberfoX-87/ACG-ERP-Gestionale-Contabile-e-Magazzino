import React, { useState } from 'react';
import type { AccountingState } from '../types/accounting';
import { AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE } from '../data/autoPartsScenario';
import { formatEuro } from '../utils/italianCompliance';
import type { ErpRoute } from './MenuScreen';

interface AutoPartsSimScreenProps {
  state: AccountingState;
  onLoadScenario: () => Promise<{ ok: boolean; error?: string }>;
  onSyncPricesSample: () => Promise<{ ok: boolean; error?: string }>;
  onRegisterBarcodeMovement: (itemId: string) => Promise<{ ok: boolean; error?: string }>;
  onSendSimulatedEmail: (to: string, subject: string, body: string) => Promise<{ ok: boolean; error?: string }>;
  onNavigate: (route: ErpRoute) => void;
}

export const AutoPartsSimScreen: React.FC<AutoPartsSimScreenProps> = ({
  state,
  onLoadScenario,
  onSyncPricesSample,
  onRegisterBarcodeMovement,
  onSendSimulatedEmail,
  onNavigate,
}) => {
  const [stepLog, setStepLog] = useState<string[]>([]);

  const isAutoPartsLoaded = state.warehouseItems.some((w) => w.sku.startsWith('BRK-') || w.oemCode);
  const autoItems = state.warehouseItems.filter((w) => w.oemCode || w.manufacturer);

  const appendLog = (msg: string) => {
    setStepLog((prev) => [`[${new Date().toLocaleTimeString('it-IT')}] ${msg}`, ...prev]);
  };

  const handleLoadDataset = async () => {
    const res = await onLoadScenario();
    if (res.ok) {
      appendLog(
        'STEP 1 OK — Caricata azienda "Autoricambi Italia & Logistica Ricambi S.r.l." con 8 ricambi OEM/EAN-13 e partner.'
      );
    }
  };

  const handleRestPriceSync = async () => {
    const res = await onSyncPricesSample();
    if (res.ok) {
      appendLog(
        `STEP 2 OK — Sincronizzati ${AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE.length} listini/codici OEM via REST Feed (es. BRK-09A82011 -> € 124,90).`
      );
    }
  };

  const handleBarcodeLoad = async () => {
    const target = state.warehouseItems[0];
    if (!target) return;
    const res = await onRegisterBarcodeMovement(target.id);
    if (res.ok) {
      appendLog(
        `STEP 3 OK — Carico rapido +10 via barcode (${target.barcode || target.sku}) per "${target.name}".`
      );
    }
  };

  const handleSendMailNotice = async () => {
    const recipient = state.partners.find((p) => p.email)?.email || 'officina@autocentromilano.it';
    const res = await onSendSimulatedEmail(
      recipient,
      `Conferma evasione ordine ricambi & DDT — ${state.company.ragioneSociale}`,
      `Spett.le Officina,\n\ni ricambi ordinati sono stati scaricati tramite lettore barcode dal magazzino centrale e predisposti per DDT/Fattura SDI.\n\nCordiali saluti,\n${state.company.ragioneSociale}`
    );
    if (res.ok) {
      appendLog(`STEP 5 OK — Email avviso spedizione ricambi inviata a ${recipient}.`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
        <div className="text-[#22d3ee] font-semibold">
          SIM900R — SIMULATORE GESTIONE AZIENDA RICAMBI AUTO (AUTORICAMBI ITALIA)
        </div>
        <span
          className={`px-2.5 py-0.5 text-xs border font-semibold ${
            isAutoPartsLoaded
              ? 'border-[#4ade80] text-[#4ade80] bg-[#0c2612]'
              : 'border-[#fde047] text-[#fde047]'
          }`}
        >
          {isAutoPartsLoaded ? 'SCENARIO RICAMBI AUTO ATTIVO' : 'ARCHIVIO BASE ATTIVO'}
        </span>
      </div>

      {/* Fascia indicatori KPI */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="border border-[#166534] bg-[#050d07] p-3">
          <div className="text-[#22c55e]">Ragione Sociale</div>
          <div className="text-[#f0fdf4] font-semibold truncate">{state.company.ragioneSociale}</div>
          <div className="text-[11px] text-[#22d3ee]">ATECO {state.company.codiceAteco}</div>
        </div>
        <div className="border border-[#166534] bg-[#050d07] p-3">
          <div className="text-[#22c55e]">Catalogo Ricambi (OEM)</div>
          <div className="text-[#fde047] font-bold text-base">
            {state.warehouseItems.length} SKU ({autoItems.length} con OEM)
          </div>
        </div>
        <div className="border border-[#166534] bg-[#050d07] p-3">
          <div className="text-[#22c55e]">DDT / Fatture SDI</div>
          <div className="text-[#f0fdf4] font-bold text-base">
            {state.transportDocuments.length} DDT · {state.invoices.length} SDI
          </div>
        </div>
        <div className="border border-[#166534] bg-[#050d07] p-3">
          <div className="text-[#22c55e]">Officine / Fornitori</div>
          <div className="text-[#4ade80] font-bold text-base">{state.partners.length} Anagrafiche</div>
        </div>
      </div>

      {/* Flusso operativo interattivo passo-passo */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="border border-[#166534] bg-[#050d07] p-3 space-y-2">
          <div className="text-[#fde047] font-semibold">1. Carica Azienda Ricambi Auto</div>
          <p className="text-[#bbf7d0]">
            Popola l’archivio server con Brembo, Bosch, Mann-Filter, Valeo, INA, Castrol, LuK, officine clienti, DDT e fatture SDI.
          </p>
          <button
            type="button"
            onClick={handleLoadDataset}
            className="w-full py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            Carica Scenario Autoricambi
          </button>
        </div>

        <div className="border border-[#166534] bg-[#050d07] p-3 space-y-2">
          <div className="text-[#fde047] font-semibold">2. Sync Listini & OEM via REST API</div>
          <p className="text-[#bbf7d0]">
            Applica in batch gli aggiornamenti di prezzo e codici OEM/EAN-13 provenienti dal fornitore esterno aftermarket.
          </p>
          <button
            type="button"
            onClick={handleRestPriceSync}
            className="w-full py-1.5 border border-[#22d3ee] text-[#22d3ee] font-semibold hover:bg-[#0d2211]"
          >
            Sincronizza Listino Auto REST
          </button>
        </div>

        <div className="border border-[#166534] bg-[#050d07] p-3 space-y-2">
          <div className="text-[#fde047] font-semibold">3. Carico Barcode CMP + Spedizione</div>
          <p className="text-[#bbf7d0]">
            Simula lettura barcode di riassortimento (+10 pz), verifica DDT/Fattura SDI, notifica email e Audit/NIS2.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleBarcodeLoad}
              className="flex-1 py-1.5 border border-[#4ade80] text-[#4ade80] hover:bg-[#0d2211]"
            >
              Carico +10 Barcode
            </button>
            <button
              type="button"
              onClick={handleSendMailNotice}
              className="flex-1 py-1.5 border border-[#fde047] text-[#fde047] hover:bg-[#0d2211]"
            >
              Invia Mail Officina
            </button>
          </div>
        </div>
      </div>

      {/* Navigazione rapida verso i moduli correlati */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => onNavigate('MAGAZZINO')}
          className="px-3 py-1 border border-[#166534] text-[#4ade80] hover:bg-[#0d2211]"
        >
          Apri Magazzino Ricambi (5)
        </button>
        <button
          type="button"
          onClick={() => onNavigate('DDT')}
          className="px-3 py-1 border border-[#166534] text-[#4ade80] hover:bg-[#0d2211]"
        >
          Apri DDT Ricambi (10)
        </button>
        <button
          type="button"
          onClick={() => onNavigate('FATTURE_SDI')}
          className="px-3 py-1 border border-[#166534] text-[#4ade80] hover:bg-[#0d2211]"
        >
          Apri Fatture SDI (9)
        </button>
        <button
          type="button"
          onClick={() => onNavigate('LOG_AUDIT')}
          className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
        >
          Verifica Audit Log (F2)
        </button>
        <button
          type="button"
          onClick={() => onNavigate('NIS2_GDPR')}
          className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
        >
          Verifica NIS2 / GDPR / PQC
        </button>
      </div>

      {/* Anteprima catalogo ricambi auto */}
      <div className="border border-[#166534] overflow-x-auto">
        <div className="px-3 py-1.5 bg-[#050d07] border-b border-[#166534] text-xs font-semibold text-[#22d3ee]">
          CATALOGO RICAMBI AUTO ATTIVO ({state.warehouseItems.length} REFERENZE)
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#166534] text-[#22d3ee]">
              <th className="py-1.5 px-2">SKU</th>
              <th className="py-1.5 px-2">PRODUTTORE / OEM</th>
              <th className="py-1.5 px-2">DESCRIZIONE & COMPATIBILITÀ VEICOLI</th>
              <th className="py-1.5 px-2">BARCODE EAN-13</th>
              <th className="py-1.5 px-2 text-right">GIACENZA</th>
              <th className="py-1.5 px-2 text-right">LISTINO</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {state.warehouseItems.slice(0, 12).map((item) => (
              <tr key={item.id} className="hover:bg-[#09190c]">
                <td className="py-1.5 px-2 text-[#22d3ee] font-semibold whitespace-nowrap">
                  {item.sku}
                </td>
                <td className="py-1.5 px-2 whitespace-nowrap">
                  <div className="text-[#f0fdf4]">{item.manufacturer || '—'}</div>
                  <div className="text-[11px] text-[#fde047] font-mono">
                    {item.oemCode ? `OEM ${item.oemCode}` : item.category}
                  </div>
                </td>
                <td className="py-1.5 px-2">
                  <div className="text-[#f0fdf4]">{item.name}</div>
                  {item.vehicleCompatibility && (
                    <div className="text-[11px] text-[#22c55e]">{item.vehicleCompatibility}</div>
                  )}
                </td>
                <td className="py-1.5 px-2 font-mono text-[#fde047] whitespace-nowrap">
                  {item.barcode || '—'}
                </td>
                <td className="py-1.5 px-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                  {item.quantity} {item.unit}
                </td>
                <td className="py-1.5 px-2 text-right font-semibold text-[#4ade80] whitespace-nowrap">
                  {formatEuro(item.sellingPrice)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {stepLog.length > 0 && (
        <div className="border border-[#166534] bg-[#050d07] p-3 text-xs space-y-1">
          <div className="text-[#22d3ee] font-semibold">TRACCIA ESECUZIONE SIMULATORE:</div>
          {stepLog.map((line, i) => (
            <div key={i} className="text-[#bbf7d0] font-mono">
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
