import React, { useState, useMemo, useEffect } from 'react';
import type {
  AccountingState,
  MovementType,
  VatRate,
  WarehouseItem,
} from '../types/accounting';
import {
  applyStockMovementCMP,
  computeWarehouseValuation,
} from '../utils/accountingEngine';
import { formatEuro, formatItalianDate } from '../utils/italianCompliance';
import { generateWarehousePdf } from '../utils/pdfEngine';
import {
  findWarehouseItemByScan,
  generateEan13FromSku,
  playScannerBeep,
} from '../utils/barcodeSupport';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';
import { REFERENCE_TODAY } from '../data/seedData';

export type WarehouseSubMode = 'GIACENZE' | 'MOVIMENTI' | 'NUOVO_ARTICOLO' | 'REGISTRA_MOVIMENTO';

interface WarehouseScreenProps {
  state: AccountingState;
  mode: WarehouseSubMode;
  initialSearchQuery?: string;
  onSetMode: (mode: WarehouseSubMode) => void;
  onAddItem: (item: Omit<WarehouseItem, 'id'>) => Promise<{ ok: boolean; error?: string }>;
  onRegisterMovement: (payload: {
    date: string;
    itemId: string;
    type: MovementType;
    quantity: number;
    unitCost: number;
    documentRef: string;
    partnerId?: string;
    note?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
  onGoToCsvImport?: () => void;
}

export const WarehouseScreen: React.FC<WarehouseScreenProps> = ({
  state,
  mode,
  initialSearchQuery = '',
  onSetMode,
  onAddItem,
  onRegisterMovement,
  onOpenPreview,
  onGoToCsvImport,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [categoryFilter, setCategoryFilter] = useState('TUTTE');
  const [scanInput, setScanInput] = useState('');
  const [scanMode, setScanMode] = useState<'CONSULTA' | 'SCARICO' | 'CARICO'>('CONSULTA');
  const [scanNotice, setScanNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (initialSearchQuery) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery]);

  // Movement form
  const [movDate, setMovDate] = useState(REFERENCE_TODAY);
  const [movItemId, setMovItemId] = useState(state.warehouseItems[0]?.id ?? '');
  const [movType, setMovType] = useState<MovementType>('CARICO');
  const [movQty, setMovQty] = useState('10');
  const [movCost, setMovCost] = useState('35.00');
  const [movDocRef, setMovDocRef] = useState('');
  const [movPartnerId, setMovPartnerId] = useState('');
  const [movNote, setMovNote] = useState('');

  // Modulo creazione nuovo articolo magazzino
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState('Materie Prime');
  const [unit, setUnit] = useState<WarehouseItem['unit']>('PZ');
  const [vatRate, setVatRate] = useState<VatRate>(22);
  const [initQty, setInitQty] = useState('0');
  const [minStock, setMinStock] = useState('10');
  const [avgCost, setAvgCost] = useState('20.00');
  const [sellingPrice, setSellingPrice] = useState('35.00');
  const [location, setLocation] = useState('');
  const [oemCode, setOemCode] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [vehicleCompatibility, setVehicleCompatibility] = useState('');

  const valuation = useMemo(
    () => computeWarehouseValuation(state.warehouseItems),
    [state.warehouseItems]
  );

  const itemMap = useMemo(
    () => new Map(state.warehouseItems.map((i) => [i.id, i])),
    [state.warehouseItems]
  );
  const partnerMap = useMemo(
    () => new Map(state.partners.map((p) => [p.id, p.ragioneSociale])),
    [state.partners]
  );
  const categories = useMemo(
    () => Array.from(new Set(state.warehouseItems.map((w) => w.category))).sort(),
    [state.warehouseItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.warehouseItems.filter((item) => {
      if (categoryFilter !== 'TUTTE' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        (item.barcode?.toLowerCase().includes(q) ?? false) ||
        (item.oemCode?.toLowerCase().includes(q) ?? false) ||
        (item.manufacturer?.toLowerCase().includes(q) ?? false) ||
        (item.vehicleCompatibility?.toLowerCase().includes(q) ?? false) ||
        (item.location?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.warehouseItems, searchQuery, categoryFilter]);

  const selectedMovItem = itemMap.get(movItemId) ?? state.warehouseItems[0];

  const cmpPreview = useMemo(() => {
    if (!selectedMovItem) return null;
    const qtyNum = parseFloat(movQty.replace(',', '.'));
    const costNum = parseFloat(movCost.replace(',', '.'));
    if (!Number.isFinite(qtyNum) || qtyNum === 0) return null;
    return applyStockMovementCMP(selectedMovItem, {
      type: movType,
      quantity: qtyNum,
      unitCost: Number.isFinite(costNum) ? costNum : selectedMovItem.averageCost,
    });
  }, [selectedMovItem, movType, movQty, movCost]);

  const openMovementFor = (itemId: string) => {
    const found = itemMap.get(itemId);
    setMovItemId(itemId);
    setMovCost(found ? found.lastPurchaseCost.toFixed(2) : '0.00');
    setMovQty('10');
    setMovDocRef('');
    setMovNote('');
    onSetMode('REGISTRA_MOVIMENTO');
  };

  const handleSubmitMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(movQty.replace(',', '.'));
    const cost = parseFloat(movCost.replace(',', '.'));
    const res = await onRegisterMovement({
      date: movDate,
      itemId: selectedMovItem?.id ?? movItemId,
      type: movType,
      quantity: Number.isFinite(qty) ? qty : 0,
      unitCost: Number.isFinite(cost) ? cost : 0,
      documentRef: movDocRef,
      partnerId: movPartnerId || undefined,
      note: movNote,
    });
    if (res.ok) {
      onSetMode('GIACENZE');
    }
  };

  const handleSubmitNewItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onAddItem({
      sku,
      barcode: barcode.trim() || undefined,
      name: itemName,
      category,
      unit,
      vatRate,
      quantity: parseFloat(initQty.replace(',', '.')) || 0,
      minStock: parseFloat(minStock.replace(',', '.')) || 0,
      averageCost: parseFloat(avgCost.replace(',', '.')) || 0,
      lastPurchaseCost: parseFloat(avgCost.replace(',', '.')) || 0,
      sellingPrice: parseFloat(sellingPrice.replace(',', '.')) || 0,
      location: location.trim() || undefined,
      oemCode: oemCode.trim() ? oemCode.trim().toUpperCase() : undefined,
      manufacturer: manufacturer.trim() || undefined,
      vehicleCompatibility: vehicleCompatibility.trim() || undefined,
    });
    if (res.ok) {
      setSku('');
      setBarcode('');
      setItemName('');
      setLocation('');
      setOemCode('');
      setManufacturer('');
      setVehicleCompatibility('');
      onSetMode('GIACENZE');
    }
  };

  const handleQuickBarcodeScan = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const code = scanInput.trim();
    if (!code) return;

    const found = findWarehouseItemByScan(state.warehouseItems, code);
    if (!found) {
      playScannerBeep('error');
      setScanNotice({
        type: 'error',
        text: `Barcode o SKU "${code}" non trovato in magazzino.`,
      });
      setScanInput('');
      return;
    }

    setScanInput('');
    if (scanMode === 'CONSULTA') {
      playScannerBeep('ok');
      setSearchQuery(found.barcode || found.sku);
      setScanNotice({
        type: 'ok',
        text: `Trovato ${found.sku} (${found.barcode || 'no EAN'}) — ${found.name} · Disp: ${found.quantity} ${found.unit}`,
      });
      return;
    }

    const res = await onRegisterMovement({
      date: REFERENCE_TODAY,
      itemId: found.id,
      type: scanMode,
      quantity: 1,
      unitCost: found.lastPurchaseCost,
      documentRef: `BAR-${scanMode}-${Date.now().toString().slice(-5)}`,
      note: `Scansione rapida barcode (${found.barcode || found.sku})`,
    });
    if (res.ok) {
      playScannerBeep('ok');
      const nextQty = found.quantity + (scanMode === 'CARICO' ? 1 : -1);
      setScanNotice({
        type: 'ok',
        text: `Scan ${scanMode} - ${found.sku} (${found.barcode || found.sku}): nuova giacenza ${nextQty} ${found.unit}.`,
      });
    } else {
      playScannerBeep('error');
      setScanNotice({
        type: 'error',
        text: res.error ?? 'Errore durante movimento barcode.',
      });
    }
  };

  if (mode === 'REGISTRA_MOVIMENTO') {
    return (
      <form onSubmit={handleSubmitMovement} className="space-y-4 max-w-3xl">
        <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-2">
          MAG210R — MOVIMENTO MAGAZZINO CARICO / SCARICO (CRITERIO CMP OIC 13)
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-center gap-2 sm:col-span-2">
            <label htmlFor="mag-item" className="text-[#22d3ee] w-36 shrink-0">
              Articolo:
            </label>
            <select
              id="mag-item"
              value={selectedMovItem?.id ?? movItemId}
              onChange={(e) => {
                setMovItemId(e.target.value);
                const found = itemMap.get(e.target.value);
                if (found) setMovCost(found.lastPurchaseCost.toFixed(2));
              }}
              className="erp-select w-full"
            >
              {state.warehouseItems.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.sku} — {w.name} (Disp: {w.quantity} {w.unit})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="mag-type" className="text-[#22d3ee] w-36 shrink-0">
              Causale Mov.:
            </label>
            <select
              id="mag-type"
              value={movType}
              onChange={(e) => setMovType(e.target.value as MovementType)}
              className="erp-select w-full"
            >
              <option value="CARICO">CARICO (ACQUISTO / RESO)</option>
              <option value="SCARICO">SCARICO (VENDITA / CONSUMO)</option>
              <option value="RETTIFICA">RETTIFICA INVENTARIALE (+/-)</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="mag-date" className="text-[#22d3ee] w-36 shrink-0">
              Data Mov.:
            </label>
            <input
              id="mag-date"
              type="date"
              value={movDate}
              onChange={(e) => setMovDate(e.target.value)}
              className="erp-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="mag-qty" className="text-[#22d3ee] w-36 shrink-0">
              Quantità ({selectedMovItem?.unit ?? 'PZ'}):
            </label>
            <input
              id="mag-qty"
              type="number"
              step="1"
              value={movQty}
              onChange={(e) => setMovQty(e.target.value)}
              className="erp-field w-full text-right"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="mag-cost" className="text-[#22d3ee] w-36 shrink-0">
              Costo Unit. (€):
            </label>
            <input
              id="mag-cost"
              type="number"
              step="0.01"
              min="0"
              disabled={movType !== 'CARICO'}
              value={
                movType === 'CARICO'
                  ? movCost
                  : selectedMovItem?.averageCost.toFixed(2) ?? '0.00'
              }
              onChange={(e) => setMovCost(e.target.value)}
              className="erp-field w-full text-right disabled:opacity-50"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="mag-doc" className="text-[#22d3ee] w-36 shrink-0">
              Rif. DDT/Fatt.:
            </label>
            <input
              id="mag-doc"
              type="text"
              value={movDocRef}
              onChange={(e) => setMovDocRef(e.target.value)}
              placeholder="DDT-2026-089"
              className="erp-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="mag-partner" className="text-[#22d3ee] w-36 shrink-0">
              Controparte:
            </label>
            <select
              id="mag-partner"
              value={movPartnerId}
              onChange={(e) => setMovPartnerId(e.target.value)}
              className="erp-select w-full"
            >
              <option value="">MOVIMENTO INTERNO</option>
              {state.partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ragioneSociale}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 sm:col-span-2">
            <label htmlFor="mag-note" className="text-[#22d3ee] w-36 shrink-0">
              Annotazioni:
            </label>
            <input
              id="mag-note"
              type="text"
              value={movNote}
              onChange={(e) => setMovNote(e.target.value)}
              placeholder="Reintegro scorta minima"
              className="erp-field w-full"
            />
          </div>
        </div>

        {cmpPreview && (
          <div className="border border-[#166534] bg-[#050d07] p-3 text-xs flex flex-wrap justify-between gap-2">
            {cmpPreview.error ? (
              <span className="text-[#f87171] font-semibold">{cmpPreview.error}</span>
            ) : (
              <>
                <span className="text-[#bbf7d0]">
                  Nuova giacenza prevista:{' '}
                  <strong className="text-[#fde047]">
                    {cmpPreview.updatedItem.quantity} {cmpPreview.updatedItem.unit}
                  </strong>
                </span>
                <span className="text-[#bbf7d0]">
                  Nuovo CMP (OIC 13):{' '}
                  <strong className="text-[#fde047]">
                    {formatEuro(cmpPreview.updatedItem.averageCost)}
                  </strong>
                </span>
              </>
            )}
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Registra Movimento su Server
          </button>
          <button
            type="button"
            onClick={() => onSetMode('GIACENZE')}
            className="px-4 py-1.5 border border-[#166534] text-[#4ade80] hover:bg-[#0d2211]"
          >
            F12=Annulla
          </button>
        </div>
      </form>
    );
  }

  if (mode === 'NUOVO_ARTICOLO') {
    return (
      <form onSubmit={handleSubmitNewItem} className="space-y-4 max-w-3xl">
        <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-2">
          MAG205R — CREAZIONE ANAGRAFICA ARTICOLO MAGAZZINO
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="ni-sku" className="text-[#22d3ee] w-32 shrink-0">
              Codice SKU:
            </label>
            <input
              id="ni-sku"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="ALL-6082"
              className="erp-field w-full uppercase"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-barcode" className="text-[#22d3ee] w-32 shrink-0">
              Barcode EAN-13:
            </label>
            <input
              id="ni-barcode"
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="8004582000092"
              className="erp-field flex-1 uppercase"
            />
            <button
              type="button"
              onClick={() => setBarcode(generateEan13FromSku(sku || `ART-${Date.now()}`))}
              className="px-2 py-1 border border-[#22d3ee] text-[#22d3ee] text-[11px] hover:bg-[#0d2211] shrink-0"
            >
              Genera EAN-13
            </button>
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <label htmlFor="ni-name" className="text-[#22d3ee] w-32 shrink-0">
              Descrizione:
            </label>
            <input
              id="ni-name"
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Piastra Alluminio 6082"
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-cat" className="text-[#22d3ee] w-32 shrink-0">
              Categoria:
            </label>
            <input
              id="ni-cat"
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-loc" className="text-[#22d3ee] w-32 shrink-0">
              Ubicazione:
            </label>
            <input
              id="ni-loc"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Corsia B · Scaffale 05"
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-unit" className="text-[#22d3ee] w-32 shrink-0">
              U.M. / IVA:
            </label>
            <select
              id="ni-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value as WarehouseItem['unit'])}
              className="erp-select w-24"
            >
              <option value="PZ">PZ</option>
              <option value="KG">KG</option>
              <option value="LT">LT</option>
              <option value="MT">MT</option>
              <option value="CF">CF</option>
            </select>
            <select
              aria-label="Aliquota IVA articolo"
              value={vatRate}
              onChange={(e) => setVatRate(Number(e.target.value) as VatRate)}
              className="erp-select flex-1"
            >
              <option value={22}>IVA 22%</option>
              <option value={10}>IVA 10%</option>
              <option value={4}>IVA 4%</option>
              <option value={0}>IVA 0%</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-qty" className="text-[#22d3ee] w-32 shrink-0">
              Giac. / Min.:
            </label>
            <input
              id="ni-qty"
              type="number"
              min="0"
              value={initQty}
              onChange={(e) => setInitQty(e.target.value)}
              className="erp-field w-24 text-right"
            />
            <input
              aria-label="Scorta minima"
              type="number"
              min="0"
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
              className="erp-field w-24 text-right"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-cost" className="text-[#22d3ee] w-32 shrink-0">
              CMP Iniziale:
            </label>
            <input
              id="ni-cost"
              type="number"
              step="0.01"
              min="0"
              value={avgCost}
              onChange={(e) => setAvgCost(e.target.value)}
              className="erp-field w-full text-right"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-sell" className="text-[#22d3ee] w-32 shrink-0">
              Listino Vend.:
            </label>
            <input
              id="ni-sell"
              type="number"
              step="0.01"
              min="0"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className="erp-field w-full text-right"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-oem" className="text-[#22d3ee] w-32 shrink-0">
              Codice OEM:
            </label>
            <input
              id="ni-oem"
              type="text"
              value={oemCode}
              onChange={(e) => setOemCode(e.target.value)}
              placeholder="77367135 / 0986479409"
              className="erp-field w-full uppercase"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ni-mfg" className="text-[#22d3ee] w-32 shrink-0">
              Produttore:
            </label>
            <input
              id="ni-mfg"
              type="text"
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              placeholder="Brembo / Bosch / Valeo"
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2 sm:col-span-2">
            <label htmlFor="ni-veh" className="text-[#22d3ee] w-32 shrink-0">
              Veicoli Compat.:
            </label>
            <input
              id="ni-veh"
              type="text"
              value={vehicleCompatibility}
              onChange={(e) => setVehicleCompatibility(e.target.value)}
              placeholder="Fiat Ducato, Alfa Giulia, VW Golf..."
              className="erp-field w-full"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Salva Articolo su Server
          </button>
          <button
            type="button"
            onClick={() => onSetMode('GIACENZE')}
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
      {/* Barra superiore valorizzazione OIC 13 */}
      <div className="border border-[#166534] bg-[#050d07] px-3 py-2 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span>
          VALORE INVENTARIO OIC 13 (CMP):{' '}
          <strong className="text-[#fde047]">{formatEuro(valuation.totalInventoryValue)}</strong>
        </span>
        <span>
          REFERENZE: <strong className="text-[#f0fdf4]">{state.warehouseItems.length}</strong> · UNITÀ
          FISICHE: <strong className="text-[#f0fdf4]">{valuation.totalUnits}</strong>
        </span>
        <span>
          ALLERTE:{' '}
          <strong className="text-[#facc15]">{valuation.lowStockCount} SOTTO SCORTA</strong> ·{' '}
          <strong className="text-[#f87171]">{valuation.outOfStockCount} ESAURITI</strong>
        </span>
      </div>

      {/* Selezione modalità e filtri */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#166534]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onSetMode('GIACENZE')}
            className={`px-3 py-1 text-xs border ${
              mode === 'GIACENZE'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            1=Giacenze ({state.warehouseItems.length})
          </button>
          <button
            type="button"
            onClick={() => onSetMode('MOVIMENTI')}
            className={`px-3 py-1 text-xs border ${
              mode === 'MOVIMENTI'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            2=Registro Movimenti ({state.stockMovements.length})
          </button>
          {mode === 'GIACENZE' && (
            <>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cerca SKU / descr..."
                aria-label="Cerca articoli in magazzino"
                className="erp-field text-xs w-44 ml-2"
              />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filtra per categoria"
                className="erp-select text-xs"
              >
                <option value="TUTTE">TUTTE CATEGORIE</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c.toUpperCase()}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onGoToCsvImport && (
            <button
              type="button"
              onClick={onGoToCsvImport}
              className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
            >
              Importa CSV
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenPreview({ kind: 'PDF', pdf: generateWarehousePdf(state) })}
            className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] text-xs font-semibold hover:bg-[#0d2211]"
          >
            PDF Inventario OIC 13
          </button>
          <button
            type="button"
            onClick={() => onSetMode('NUOVO_ARTICOLO')}
            className="px-3 py-1 border border-[#22c55e] text-[#dcfce7] text-xs font-semibold hover:bg-[#14532d]"
          >
            F6=Nuovo Articolo
          </button>
          <button
            type="button"
            onClick={() => onSetMode('REGISTRA_MOVIMENTO')}
            className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
          >
            F7=Carico/Scarico
          </button>
        </div>
      </div>

      {mode === 'GIACENZE' && (
        <form
          onSubmit={handleQuickBarcodeScan}
          className="border border-[#166534] bg-[#050d07] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <label htmlFor="wh-barcode-scan" className="text-[#22d3ee] font-semibold shrink-0">
              LETTORE BARCODE (EAN-13 / SKU):
            </label>
            <select
              aria-label="Modalità lettore barcode magazzino"
              value={scanMode}
              onChange={(e) => setScanMode(e.target.value as 'CONSULTA' | 'SCARICO' | 'CARICO')}
              className="erp-select text-xs"
            >
              <option value="CONSULTA">CONSULTA ARTICOLO</option>
              <option value="SCARICO">SCARICO RAPIDO (-1)</option>
              <option value="CARICO">CARICO RAPIDO (+1)</option>
            </select>
            <input
              id="wh-barcode-scan"
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Spara codice a barre (es. 8004582000016) + INVIO"
              className="erp-field text-xs flex-1 min-w-[210px]"
            />
            <button
              type="submit"
              className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
            >
              Applica Scan
            </button>
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setScanNotice(null);
                }}
                className="px-2 py-1 border border-[#166534] text-[#fde047] hover:bg-[#0d2211]"
              >
                Reset Filtro
              </button>
            )}
          </div>
          {scanNotice && (
            <span
              className={
                scanNotice.type === 'error'
                  ? 'text-[#f87171] font-semibold'
                  : 'text-[#fde047] font-semibold'
              }
            >
              {scanNotice.text}
            </span>
          )}
        </form>
      )}

      {mode === 'GIACENZE' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead>
              <tr className="text-[#22d3ee] border-b border-[#166534]">
                <th className="py-1.5 pr-2">OPZ</th>
                <th className="py-1.5 px-2">SKU</th>
                <th className="py-1.5 px-2">BARCODE EAN</th>
                <th className="py-1.5 px-2">DESCRIZIONE ARTICOLO</th>
                <th className="py-1.5 px-2">STATO</th>
                <th className="py-1.5 px-2 text-right">GIACENZA</th>
                <th className="py-1.5 px-2 text-right">CMP UNIT.</th>
                <th className="py-1.5 pl-2 text-right">VALORE OIC 13</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0f2915]">
              {filteredItems.map((item) => {
                const isOut = item.quantity === 0;
                const isLow = !isOut && item.quantity <= item.minStock;
                return (
                  <tr key={item.id} className="hover:bg-[#09190c]">
                    <td className="py-1.5 pr-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openMovementFor(item.id)}
                        aria-label={`Movimenta ${item.name}`}
                        className="text-[#fde047] hover:underline font-semibold"
                      >
                        2=Mov
                      </button>
                    </td>
                    <td className="py-1.5 px-2 text-[#22d3ee] font-semibold whitespace-nowrap">
                      {item.sku}
                    </td>
                    <td className="py-1.5 px-2 text-[#fde047] font-mono text-xs whitespace-nowrap">
                      {item.barcode || '—'}
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="text-[#f0fdf4]">{item.name}</div>
                      <div className="text-[11px] text-[#22c55e]">
                        {item.category} · {item.location ?? 'Magazzino centrale'} · IVA {item.vatRate}%
                        {item.oemCode ? ` · OEM ${item.oemCode}` : ''}
                        {item.manufacturer ? ` (${item.manufacturer})` : ''}
                      </div>
                      {item.vehicleCompatibility && (
                        <div className="text-[10px] text-[#22d3ee]">
                          Veicoli: {item.vehicleCompatibility}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                      {isOut ? (
                        <span className="text-[#f87171]">ESAURITO</span>
                      ) : isLow ? (
                        <span className="text-[#facc15]">SOTTO SCORTA (MIN {item.minStock})</span>
                      ) : (
                        <span className="text-[#4ade80]">REGOLARE</span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-1.5 px-2 text-right whitespace-nowrap">
                      {formatEuro(item.averageCost)}
                    </td>
                    <td className="py-1.5 pl-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                      {formatEuro(item.quantity * item.averageCost)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
            <thead>
              <tr className="text-[#22d3ee] border-b border-[#166534]">
                <th className="py-1.5 pr-2">DATA</th>
                <th className="py-1.5 px-2">TIPO</th>
                <th className="py-1.5 px-2">ARTICOLO</th>
                <th className="py-1.5 px-2">DDT / DOC.</th>
                <th className="py-1.5 px-2">CONTROPARTE</th>
                <th className="py-1.5 px-2 text-right">Q.TÀ</th>
                <th className="py-1.5 pl-2 text-right">COSTO UNIT.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0f2915]">
              {state.stockMovements.map((m) => {
                const item = itemMap.get(m.itemId);
                return (
                  <tr key={m.id} className="hover:bg-[#09190c]">
                    <td className="py-1.5 pr-2 whitespace-nowrap">{formatItalianDate(m.date)}</td>
                    <td
                      className={`py-1.5 px-2 font-semibold whitespace-nowrap ${
                        m.type === 'CARICO'
                          ? 'text-[#4ade80]'
                          : m.type === 'SCARICO'
                          ? 'text-[#facc15]'
                          : 'text-[#22d3ee]'
                      }`}
                    >
                      {m.type}
                    </td>
                    <td className="py-1.5 px-2 text-[#f0fdf4]">{item?.name ?? 'Articolo'}</td>
                    <td className="py-1.5 px-2 text-[#bbf7d0]">{m.documentRef}</td>
                    <td className="py-1.5 px-2 text-[#22c55e]">
                      {m.partnerId ? partnerMap.get(m.partnerId) ?? '—' : 'INTERNO'}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                      {m.type === 'SCARICO' ? `-${m.quantity}` : `+${m.quantity}`}{' '}
                      {item?.unit ?? 'PZ'}
                    </td>
                    <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                      {formatEuro(m.unitCost)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
