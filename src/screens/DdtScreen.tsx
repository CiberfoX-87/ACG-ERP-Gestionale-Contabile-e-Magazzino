import React, { useState, useMemo } from 'react';
import type { AccountingState, DdtLine, TransportDocument } from '../types/accounting';
import { formatEuro, formatItalianDate } from '../utils/italianCompliance';
import { generateDdtPdf } from '../utils/pdfEngine';
import { findWarehouseItemByScan, playScannerBeep } from '../utils/barcodeSupport';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';
import { REFERENCE_TODAY } from '../data/seedData';

interface DdtScreenProps {
  state: AccountingState;
  onCreateDdt: (payload: {
    ddtNumber?: string;
    issueDate: string;
    partnerId: string;
    destinationAddress: string;
    transportCausal: string;
    carrierName: string;
    appearance: string;
    packagesCount: number;
    grossWeightKg: number;
    transportStartedAt: string;
    lines: DdtLine[];
    deductWarehouse: boolean;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onConvertToInvoice: (ddtId: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
  onGoToInvoices: () => void;
}

export const DdtScreen: React.FC<DdtScreenProps> = ({
  state,
  onCreateDdt,
  onConvertToInvoice,
  onOpenPreview,
  onGoToInvoices,
}) => {
  const [mode, setMode] = useState<'LIST' | 'CREATE'>('LIST');
  const [searchQuery, setSearchQuery] = useState('');

  const defaultPartner =
    state.partners.find((p) => p.type !== 'FORNITORE') ?? state.partners[0];
  const [partnerId, setPartnerId] = useState(defaultPartner?.id ?? '');
  const [issueDate, setIssueDate] = useState(REFERENCE_TODAY);
  const [destinationAddress, setDestinationAddress] = useState(
    defaultPartner
      ? `${defaultPartner.indirizzo} · ${defaultPartner.cap} ${defaultPartner.citta} (${defaultPartner.provincia})`
      : ''
  );
  const [transportCausal, setTransportCausal] = useState('VENDITA');
  const [carrierName, setCarrierName] = useState('Mittente (Furgone Aziendale)');
  const [appearance, setAppearance] = useState('Bancale reggiato con film');
  const [packagesCount, setPackagesCount] = useState('2');
  const [grossWeightKg, setGrossWeightKg] = useState('45');
  const [transportStartedAt, setTransportStartedAt] = useState('19/11/2026 09:30');
  const [deductWarehouse, setDeductWarehouse] = useState(true);
  const [notes, setNotes] = useState('');
  const [scanCode, setScanCode] = useState('');
  const [scanFeedback, setScanFeedback] = useState<string>('');
  const [lines, setLines] = useState<DdtLine[]>(() => {
    const firstAvail =
      state.warehouseItems.find((w) => w.quantity > 0) ?? state.warehouseItems[0];
    return [
      {
        id: 'dl-1',
        itemId: firstAvail?.id,
        sku: firstAvail?.sku ?? 'ART-01',
        description: firstAvail?.name ?? 'Articolo meccanico',
        unit: firstAvail?.unit ?? 'PZ',
        quantity: 5,
        unitPrice: firstAvail?.sellingPrice ?? 50,
      },
    ];
  });

  const handleBarcodeAddLine = () => {
    const code = scanCode.trim();
    if (!code) return;
    const item = findWarehouseItemByScan(state.warehouseItems, code);
    if (!item) {
      playScannerBeep('error');
      setScanFeedback(`Codice "${code}" non trovato in anagrafica magazzino.`);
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
          id: `dl-${Date.now()}`,
          itemId: item.id,
          sku: item.sku,
          description: item.name,
          unit: item.unit,
          quantity: 1,
          unitPrice: item.sellingPrice,
        },
      ];
    });
    setScanFeedback(`Letto ${item.sku}${item.barcode ? ` (${item.barcode})` : ''} (+1 ${item.unit}).`);
    setScanCode('');
  };

  const partnerMap = useMemo(
    () => new Map(state.partners.map((p) => [p.id, p])),
    [state.partners]
  );

  const filteredDdts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.transportDocuments.filter((d) => {
      if (!q) return true;
      const partnerName = partnerMap.get(d.partnerId)?.ragioneSociale.toLowerCase() ?? '';
      return (
        d.ddtNumber.toLowerCase().includes(q) ||
        partnerName.includes(q) ||
        d.carrierName.toLowerCase().includes(q)
      );
    });
  }, [state.transportDocuments, searchQuery, partnerMap]);

  const handlePartnerChange = (id: string) => {
    setPartnerId(id);
    const p = partnerMap.get(id);
    if (p) {
      setDestinationAddress(`${p.indirizzo} · ${p.cap} ${p.citta} (${p.provincia})`);
    }
  };

  const handleOpenDdtPdf = (ddt: TransportDocument) => {
    const pdf = generateDdtPdf(ddt, state);
    onOpenPreview({ kind: 'PDF', pdf });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onCreateDdt({
      issueDate,
      partnerId,
      destinationAddress,
      transportCausal,
      carrierName,
      appearance,
      packagesCount: parseInt(packagesCount, 10) || 1,
      grossWeightKg: parseFloat(grossWeightKg.replace(',', '.')) || 1,
      transportStartedAt,
      lines,
      deductWarehouse,
      notes,
    });
    if (res.ok) {
      setNotes('');
      setMode('LIST');
    }
  };

  if (mode === 'CREATE') {
    return (
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
          <div className="text-[#22d3ee] font-semibold">
            DDT610R — EMISSIONE DOCUMENTO DI TRASPORTO (D.P.R. 472/96)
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
            <label htmlFor="ddt-partner" className="text-[#22d3ee] shrink-0">
              Destinatario:
            </label>
            <select
              id="ddt-partner"
              value={partnerId}
              onChange={(e) => handlePartnerChange(e.target.value)}
              className="as400-select w-full"
            >
              {state.partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ragioneSociale}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ddt-date" className="text-[#22d3ee] shrink-0">
              Data DDT:
            </label>
            <input
              id="ddt-date"
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="as400-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ddt-causal" className="text-[#22d3ee] shrink-0">
              Causale:
            </label>
            <select
              id="ddt-causal"
              value={transportCausal}
              onChange={(e) => setTransportCausal(e.target.value)}
              className="as400-select w-full"
            >
              <option value="VENDITA">VENDITA</option>
              <option value="CONTO LAVORAZIONE">CONTO LAVORAZIONE</option>
              <option value="RESO A FORNITORE">RESO A FORNITORE</option>
              <option value="OMAGGIO">OMAGGIO</option>
            </select>
          </div>

          <div className="flex items-center gap-2 sm:col-span-2">
            <label htmlFor="ddt-dest" className="text-[#22d3ee] shrink-0">
              Luogo Dest.:
            </label>
            <input
              id="ddt-dest"
              type="text"
              value={destinationAddress}
              onChange={(e) => setDestinationAddress(e.target.value)}
              className="as400-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ddt-carrier" className="text-[#22d3ee] shrink-0">
              Vettore:
            </label>
            <input
              id="ddt-carrier"
              type="text"
              value={carrierName}
              onChange={(e) => setCarrierName(e.target.value)}
              className="as400-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ddt-app" className="text-[#22d3ee] shrink-0">
              Aspetto Beni:
            </label>
            <input
              id="ddt-app"
              type="text"
              value={appearance}
              onChange={(e) => setAppearance(e.target.value)}
              className="as400-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ddt-pkg" className="text-[#22d3ee] shrink-0">
              Colli / Kg:
            </label>
            <input
              id="ddt-pkg"
              type="number"
              min="1"
              value={packagesCount}
              onChange={(e) => setPackagesCount(e.target.value)}
              className="as400-field w-20 text-right"
            />
            <input
              aria-label="Peso lordo in Kg"
              type="number"
              step="0.1"
              min="0.1"
              value={grossWeightKg}
              onChange={(e) => setGrossWeightKg(e.target.value)}
              className="as400-field w-24 text-right"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="ddt-start" className="text-[#22d3ee] shrink-0">
              Inizio Trasp.:
            </label>
            <input
              id="ddt-start"
              type="text"
              value={transportStartedAt}
              onChange={(e) => setTransportStartedAt(e.target.value)}
              className="as400-field w-full"
            />
          </div>
        </div>

        <div className="border border-[#166534] bg-[#050d07] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#22d3ee] text-xs font-semibold">ELENCO MERCI TRASPORTATE</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="ddt-barcode-scan"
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
                aria-label="Scansione barcode articolo DDT"
                className="as400-field text-xs w-52"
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
                onClick={() => {
                  const wh = state.warehouseItems[0];
                  setLines((prev) => [
                    ...prev,
                    {
                      id: `dl-${Date.now()}`,
                      itemId: wh?.id,
                      sku: wh?.sku ?? 'ART',
                      description: wh?.name ?? 'Articolo',
                      unit: wh?.unit ?? 'PZ',
                      quantity: 1,
                      unitPrice: wh?.sellingPrice ?? 40,
                    },
                  ]);
                }}
                className="px-2.5 py-1 border border-[#22c55e] text-[#dcfce7] text-xs hover:bg-[#14532d]"
              >
                + Aggiungi Riga Merce
              </button>
            </div>
          </div>
          {scanFeedback && (
            <div className="text-xs text-[#fde047]">{scanFeedback}</div>
          )}

          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="text-[#22d3ee] border-b border-[#166534]">
                <th className="py-1 pr-2 w-48">ARTICOLO</th>
                <th className="py-1 px-2">DESCRIZIONE</th>
                <th className="py-1 px-2 w-24 text-right">Q.TÀ</th>
                <th className="py-1 px-2 w-28 text-right">VALORE UNIT.</th>
                <th className="py-1 pl-2 w-16 text-right">OPZ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#14532d]">
              {lines.map((line, idx) => (
                <tr key={line.id}>
                  <td className="py-1.5 pr-2">
                    <select
                      aria-label={`Articolo DDT riga ${idx + 1}`}
                      value={line.itemId ?? ''}
                      onChange={(e) => {
                        const wh = state.warehouseItems.find((w) => w.id === e.target.value);
                        if (!wh) return;
                        setLines((prev) =>
                          prev.map((l) =>
                            l.id === line.id
                              ? {
                                  ...l,
                                  itemId: wh.id,
                                  sku: wh.sku,
                                  description: wh.name,
                                  unit: wh.unit,
                                  unitPrice: wh.sellingPrice,
                                }
                              : l
                          )
                        );
                      }}
                      className="as400-select w-full"
                    >
                      {state.warehouseItems.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.sku} · {w.name} (Disp: {w.quantity})
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      aria-label={`Descrizione DDT riga ${idx + 1}`}
                      type="text"
                      value={line.description}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) =>
                            l.id === line.id ? { ...l, description: e.target.value } : l
                          )
                        )
                      }
                      className="as400-field w-full"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      aria-label={`Quantità DDT riga ${idx + 1}`}
                      type="number"
                      min="1"
                      step="1"
                      value={line.quantity}
                      onChange={(e) => {
                        const q = parseFloat(e.target.value) || 0;
                        setLines((prev) =>
                          prev.map((l) => (l.id === line.id ? { ...l, quantity: q } : l))
                        );
                      }}
                      className="as400-field w-full text-right"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      aria-label={`Valore unitario DDT riga ${idx + 1}`}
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
                      className="as400-field w-full text-right"
                    />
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

        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-2 text-[#fde047] cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={deductWarehouse}
              onChange={(e) => setDeductWarehouse(e.target.checked)}
            />
            <span>Scarica automaticamente giacenze magazzino (Criterio CMP OIC 13)</span>
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Annotazioni autista / consegna..."
            aria-label="Annotazioni DDT"
            className="as400-field text-xs w-72"
          />
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Emetti DDT su Server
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
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#166534]">
        <div className="flex items-center gap-3">
          <span className="text-[#22d3ee] text-xs font-semibold">
            DDT EMESSI: {state.transportDocuments.length}
          </span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca N° DDT, vettore, cliente..."
            aria-label="Cerca documenti di trasporto"
            className="as400-field text-xs w-56"
          />
        </div>
        <button
          type="button"
          onClick={() => setMode('CREATE')}
          className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
        >
          F6=Nuovo DDT
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
          <thead>
            <tr className="text-[#22d3ee] border-b border-[#166534]">
              <th className="py-1.5 pr-2">N° DDT</th>
              <th className="py-1.5 px-2">DATA</th>
              <th className="py-1.5 px-2">DESTINATARIO / LUOGO</th>
              <th className="py-1.5 px-2">VETTORE / COLLI</th>
              <th className="py-1.5 px-2">MAGAZZINO</th>
              <th className="py-1.5 pl-2 text-right">AZIONI PDF / FATTURA</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {filteredDdts.map((ddt) => {
              const partner = partnerMap.get(ddt.partnerId);
              const totalVal = ddt.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
              return (
                <tr key={ddt.id} className="hover:bg-[#09190c]">
                  <td className="py-1.5 pr-2 font-semibold text-[#f0fdf4] whitespace-nowrap">
                    <div>{ddt.ddtNumber}</div>
                    <div className="text-[10px] text-[#22c55e]">{ddt.transportCausal}</div>
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    {formatItalianDate(ddt.issueDate)}
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="text-[#f0fdf4]">{partner?.ragioneSociale ?? 'Destinatario'}</div>
                    <div className="text-[11px] text-[#22c55e]">{ddt.destinationAddress}</div>
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="text-[#bbf7d0]">{ddt.carrierName}</div>
                    <div className="text-[11px] text-[#22c55e]">
                      {ddt.packagesCount} colli · {ddt.grossWeightKg} Kg · Val. {formatEuro(totalVal)}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <span className={ddt.warehouseDeducted ? 'text-[#4ade80]' : 'text-[#fde047]'}>
                      {ddt.warehouseDeducted ? 'SCARICATO CMP' : 'NON SCARICATO'}
                    </span>
                  </td>
                  <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenDdtPdf(ddt)}
                        aria-label={`Stampa PDF DDT ${ddt.ddtNumber}`}
                        className="px-2 py-0.5 border border-[#fde047] text-[#fde047] text-[11px] font-semibold hover:bg-[#0d2211]"
                      >
                        PDF DDT
                      </button>
                      {ddt.convertedInvoiceId ? (
                        <button
                          type="button"
                          onClick={onGoToInvoices}
                          className="px-2 py-0.5 border border-[#166534] text-[#4ade80] text-[11px] hover:bg-[#0d2211]"
                        >
                          Vedi Fattura
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onConvertToInvoice(ddt.id)}
                          aria-label={`Genera Fattura da ${ddt.ddtNumber}`}
                          className="px-2 py-0.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-[11px] font-semibold hover:bg-[#166534]"
                        >
                          Fattura da DDT
                        </button>
                      )}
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
