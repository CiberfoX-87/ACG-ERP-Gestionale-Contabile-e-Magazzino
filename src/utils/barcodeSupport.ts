import type { WarehouseItem } from '../types/accounting.ts';

/**
 * Calcola il carattere di controllo GS1 per un payload EAN-13 a 12 cifre.
 */
export function computeEan13CheckDigit(twelveDigits: string): number {
  const digits = twelveDigits.replace(/\D/g, '');
  if (digits.length !== 12) {
    throw new Error('EAN-13 richiede esattamente 12 cifre prima del carattere di controllo.');
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const val = Number(digits[i]);
    sum += i % 2 === 0 ? val : val * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Valida codici a barre EAN-13, EAN-8, UPC-A (12 cifre) oppure alfanumerici Code128/Code39.
 */
export function validateBarcodeFormat(raw: string): {
  valid: boolean;
  normalized: string;
  format: 'EAN-13' | 'EAN-8' | 'UPC-A' | 'CODE128' | 'EMPTY';
  error?: string;
} {
  const cleaned = raw.trim().replace(/\s+/g, '').toUpperCase();
  if (!cleaned) {
    return { valid: true, normalized: '', format: 'EMPTY' };
  }

  if (/^\d{13}$/.test(cleaned)) {
    const expected = computeEan13CheckDigit(cleaned.slice(0, 12));
    if (Number(cleaned[12]) !== expected) {
      return {
        valid: false,
        normalized: cleaned,
        format: 'EAN-13',
        error: `Check digit EAN-13 non valido (atteso ${expected} invece di ${cleaned[12]}).`,
      };
    }
    return { valid: true, normalized: cleaned, format: 'EAN-13' };
  }

  if (/^\d{8}$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      const val = Number(cleaned[i]);
      sum += i % 2 === 0 ? val * 3 : val;
    }
    const expected = (10 - (sum % 10)) % 10;
    if (Number(cleaned[7]) !== expected) {
      return {
        valid: false,
        normalized: cleaned,
        format: 'EAN-8',
        error: `Check digit EAN-8 non valido (atteso ${expected}).`,
      };
    }
    return { valid: true, normalized: cleaned, format: 'EAN-8' };
  }

  if (/^\d{12}$/.test(cleaned)) {
    let sum = 0;
    for (let i = 0; i < 11; i++) {
      const val = Number(cleaned[i]);
      sum += i % 2 === 0 ? val * 3 : val;
    }
    const expected = (10 - (sum % 10)) % 10;
    if (Number(cleaned[11]) !== expected) {
      return {
        valid: false,
        normalized: cleaned,
        format: 'UPC-A',
        error: `Check digit UPC-A non valido (atteso ${expected}).`,
      };
    }
    return { valid: true, normalized: cleaned, format: 'UPC-A' };
  }

  if (/^[A-Z0-9._/-]{3,32}$/.test(cleaned)) {
    return { valid: true, normalized: cleaned, format: 'CODE128' };
  }

  return {
    valid: false,
    normalized: cleaned,
    format: 'CODE128',
    error: 'Formato barcode non valido: usare EAN-13 (13 cifre), EAN-8 o Code128 (3-32 caratteri A-Z, 0-9, -, _, /, .).',
  };
}

/**
 * Genera in modo deterministico un barcode EAN-13 GS1 Italia (prefisso 800...) valido dallo SKU.
 */
export function generateEan13FromSku(sku: string): string {
  const clean = sku.trim().toUpperCase();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const body9 = String(Math.abs(hash) % 1_000_000_000).padStart(9, '0');
  const twelve = `800${body9}`;
  const check = computeEan13CheckDigit(twelve);
  return `${twelve}${check}`;
}

/**
 * Cerca un articolo di magazzino tramite scansione hardware/fotocamera o codice SKU.
 * Priorità: corrispondenza esatta barcode -> corrispondenza esatta SKU.
 */
export function findWarehouseItemByScan(
  items: WarehouseItem[],
  rawCode: string
): WarehouseItem | undefined {
  const normalized = rawCode.trim().replace(/\s+/g, '').toUpperCase();
  if (!normalized) return undefined;

  const byBarcode = items.find(
    (item) => (item.barcode ?? '').trim().toUpperCase() === normalized
  );
  if (byBarcode) return byBarcode;

  return items.find((item) => item.sku.trim().toUpperCase() === normalized);
}

/**
 * Riproduce un breve segnale acustico non bloccante per terminale ACG ERP PDL su scansione valida o errata.
 */
export function playScannerBeep(kind: 'ok' | 'error'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'ok' ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(kind === 'ok' ? 1046.5 : 220, ctx.currentTime);
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (kind === 'ok' ? 0.09 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'ok' ? 0.1 : 0.24));
    osc.onended = () => {
      ctx.close().catch(() => undefined);
    };
  } catch {
    // Ignora errori audio quando la policy di riproduzione automatica del browser blocca il suono
  }
}
