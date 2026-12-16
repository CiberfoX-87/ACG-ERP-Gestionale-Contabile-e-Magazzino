import React, { useState, useEffect, useRef } from 'react';
import type { AccountingState, MovementType, WarehouseItem } from '../types/accounting';
import { findWarehouseItemByScan, playScannerBeep } from '../utils/barcodeSupport';
import { formatEuro } from '../utils/italianCompliance';
import { REFERENCE_TODAY } from '../data/seedData';

interface BarcodeScannerModalProps {
  open: boolean;
  state: AccountingState;
  onClose: () => void;
  onRegisterMovement: (payload: {
    date: string;
    itemId: string;
    type: MovementType;
    quantity: number;
    unitCost: number;
    documentRef: string;
    note?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onGoToWarehouseItem: (skuOrBarcode: string) => void;
}

type ScanActionMode = 'CONSULTA' | 'SCARICO' | 'CARICO';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<{ rawValue?: string }[]>;
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  open,
  state,
  onClose,
  onRegisterMovement,
  onGoToWarehouseItem,
}) => {
  const [scanInput, setScanInput] = useState('');
  const [actionMode, setActionMode] = useState<ScanActionMode>('CONSULTA');
  const [qtyPerScan, setQtyPerScan] = useState('1');
  const [matchedItem, setMatchedItem] = useState<WarehouseItem | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error' | 'info'; text: string }>({
    type: 'info',
    text: 'Pronto alla lettura con pistola USB/Bluetooth HID oppure inserimento manuale codice EAN-13 / SKU.',
  });
  const [cameraActive, setCameraActive] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    const t = setTimeout(() => inputRef.current?.focus(), 40);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'F12') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onEsc);
      stopCamera();
    };
  }, [open, onClose]);

  if (!open) return null;

  const processScanCode = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    const item = findWarehouseItemByScan(state.warehouseItems, code);
    if (!item) {
      playScannerBeep('error');
      setMatchedItem(null);
      setFeedback({
        type: 'error',
        text: `CPF5201: Nessun articolo trovato per barcode o SKU "${code}".`,
      });
      setScanInput('');
      return;
    }

    setMatchedItem(item);
    setScanInput('');

    if (actionMode === 'CONSULTA') {
      playScannerBeep('ok');
      setFeedback({
        type: 'ok',
        text: `LETTO ${item.barcode || item.sku} · ${item.name} — Giacenza attuale: ${item.quantity} ${item.unit}`,
      });
      return;
    }

    const qty = Math.max(1, parseFloat(qtyPerScan.replace(',', '.')) || 1);
    const res = await onRegisterMovement({
      date: REFERENCE_TODAY,
      itemId: item.id,
      type: actionMode,
      quantity: qty,
      unitCost: item.lastPurchaseCost,
      documentRef: `SCAN-${actionMode}-${Date.now().toString().slice(-5)}`,
      note: `Movimento rapido da lettore barcode (${item.barcode || item.sku})`,
    });

    if (res.ok) {
      playScannerBeep('ok');
      const delta = actionMode === 'CARICO' ? qty : -qty;
      setMatchedItem({ ...item, quantity: item.quantity + delta });
      setFeedback({
        type: 'ok',
        text: `CPC5205: ${actionMode} di ${qty} ${item.unit} su ${item.sku} registrato su server (Nuova giacenza: ${item.quantity + delta} ${item.unit}).`,
      });
    } else {
      playScannerBeep('error');
      setFeedback({
        type: 'error',
        text: res.error ?? 'CPF5202: Movimento barcode rifiutato dal server.',
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    processScanCode(scanInput);
  };

  const handleStartCamera = async () => {
    const BarcodeDetectorCtor = (
      window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }
    ).BarcodeDetector;

    if (!BarcodeDetectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setFeedback({
        type: 'error',
        text: 'Lettura ottica webcam non disponibile in questo browser. Usare lettore USB HID o input manuale.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setFeedback({
        type: 'info',
        text: 'Fotocamera attiva: inquadrare codice a barre EAN-13 o Code128.',
      });

      const detector = new BarcodeDetectorCtor({
        formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'qr_code'],
      });

      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        if (videoRef.current.readyState >= 2) {
          try {
            const detected = await detector.detect(videoRef.current);
            const raw = detected[0]?.rawValue;
            if (raw) {
              stopCamera();
              await processScanCode(raw);
              return;
            }
          } catch {
            // Ignora eventuali errori di rilevazione sul singolo fotogramma
          }
        }
        if (streamRef.current) {
          requestAnimationFrame(tick);
        }
      };

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
          requestAnimationFrame(tick);
        }
      }, 60);
    } catch {
      stopCamera();
      setFeedback({
        type: 'error',
        text: 'Accesso alla webcam negato o dispositivo ottico non collegato.',
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Terminale Lettore Barcode Magazzino"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-6"
    >
      <div className="w-full max-w-2xl bg-[#040a05] border-2 border-[#4ade80] text-[#4ade80] font-mono text-xs sm:text-[13px] shadow-2xl">
        <header className="px-4 py-2.5 bg-[#050d07] border-b border-[#166534] flex items-center justify-between gap-2">
          <span className="text-[#22d3ee] font-semibold">
            BAR900R — TERMINALE LETTORE BARCODE (HID USB / BLUETOOTH / OTTICO)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-0.5 border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#14532d]"
          >
            F12=Chiudi (ESC)
          </button>
        </header>

        <div className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['CONSULTA', 'SCARICO', 'CARICO'] as ScanActionMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setActionMode(m)}
                  className={`px-3 py-1 border text-xs font-semibold ${
                    actionMode === m
                      ? 'border-[#fde047] bg-[#0d2211] text-[#fde047]'
                      : 'border-[#166534] text-[#4ade80]'
                  }`}
                >
                  {m === 'CONSULTA'
                    ? 'SOLO CONSULTA'
                    : m === 'SCARICO'
                    ? 'SCARICO RAPIDO (-)'
                    : 'CARICO RAPIDO (+)'}
                </button>
              ))}
            </div>

            {actionMode !== 'CONSULTA' && (
              <div className="flex items-center gap-2">
                <label htmlFor="modal-scan-qty" className="text-[#22d3ee]">
                  Q.tà per scan:
                </label>
                <input
                  id="modal-scan-qty"
                  type="number"
                  min="1"
                  step="1"
                  value={qtyPerScan}
                  onChange={(e) => setQtyPerScan(e.target.value)}
                  className="erp-field w-20 text-right"
                />
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
            <label htmlFor="modal-barcode-input" className="text-[#22d3ee] shrink-0">
              Codice Barcode / SKU:
            </label>
            <input
              ref={inputRef}
              id="modal-barcode-input"
              type="text"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Spara barcode (es. 8004582000016) + INVIO"
              className="erp-field flex-1 min-w-[200px]"
            />
            <button
              type="submit"
              className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
            >
              Esegui Scan
            </button>
            <button
              type="button"
              onClick={cameraActive ? stopCamera : handleStartCamera}
              className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] font-semibold hover:bg-[#0d2211]"
            >
              {cameraActive ? 'Ferma Ottico' : 'Webcam Ottica'}
            </button>
          </form>

          {cameraActive && (
            <div className="border border-[#22d3ee] bg-black p-2 flex flex-col items-center">
              <video ref={videoRef} className="max-h-48 w-full object-contain" muted playsInline />
            </div>
          )}

          {/* Pulsanti rapidi per test di scansione */}
          <div className="space-y-1">
            <div className="text-[11px] text-[#22c55e]">
              Test rapido lettore (simulazione pistola su articoli in archivio):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {state.warehouseItems.slice(0, 4).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => processScanCode(w.barcode || w.sku)}
                  className="px-2 py-0.5 border border-[#166534] text-[11px] text-[#bbf7d0] hover:border-[#fde047] hover:text-[#fde047]"
                >
                  {w.barcode || w.sku} ({w.sku})
                </button>
              ))}
            </div>
          </div>

          {/* Riga esito lettura barcode */}
          <div
            className={`px-3 py-2 border text-xs font-semibold ${
              feedback.type === 'error'
                ? 'border-[#dc2626] bg-[#2a0909] text-[#fca5a5]'
                : feedback.type === 'ok'
                ? 'border-[#4ade80] bg-[#0c2612] text-[#f0fdf4]'
                : 'border-[#166534] bg-[#050d07] text-[#22d3ee]'
            }`}
          >
            {feedback.text}
          </div>

          {matchedItem && (
            <div className="border border-[#166534] bg-[#050d07] p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-1.5">
                <span className="text-[#fde047] font-semibold">
                  {matchedItem.sku} — {matchedItem.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onGoToWarehouseItem(matchedItem.barcode || matchedItem.sku);
                    onClose();
                  }}
                  className="px-2 py-0.5 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
                >
                  Apri in Magazzino
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[#bbf7d0]">
                <div>
                  Barcode: <strong className="text-[#f0fdf4]">{matchedItem.barcode || '—'}</strong>
                </div>
                <div>
                  Giacenza:{' '}
                  <strong className="text-[#fde047]">
                    {matchedItem.quantity} {matchedItem.unit}
                  </strong>
                </div>
                <div>
                  CMP: <strong className="text-[#f0fdf4]">{formatEuro(matchedItem.averageCost)}</strong>
                </div>
                <div>
                  Listino:{' '}
                  <strong className="text-[#f0fdf4]">{formatEuro(matchedItem.sellingPrice)}</strong>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
