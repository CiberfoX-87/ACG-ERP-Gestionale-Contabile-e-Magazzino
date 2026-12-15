import type { VatRate } from '../types/accounting.ts';

/**
 * Validates an Italian Partita IVA (11 digits with official Luhn-variant checksum).
 */
export function validatePartitaIva(raw: string): { valid: boolean; error?: string } {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, error: 'La Partita IVA è obbligatoria.' };
  }
  if (!/^\d{11}$/.test(cleaned)) {
    return { valid: false, error: 'La Partita IVA deve contenere esattamente 11 cifre numeriche.' };
  }
  if (cleaned === '00000000000') {
    return { valid: false, error: 'La Partita IVA non può essere composta da soli zeri.' };
  }

  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const digit = Number(cleaned[i]);
    if (i % 2 === 0) {
      sum += digit;
    } else {
      const doubled = digit * 2;
      sum += doubled > 9 ? doubled - 9 : doubled;
    }
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  if (checkDigit !== Number(cleaned[10])) {
    return { valid: false, error: 'Codice di controllo della Partita IVA non valido.' };
  }
  return { valid: true };
}

/**
 * Validates an Italian Codice Fiscale (16 alphanumeric chars for individuals or 11 digits for entities).
 */
export function validateCodiceFiscale(raw: string): { valid: boolean; error?: string } {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) {
    return { valid: false, error: 'Il Codice Fiscale è obbligatorio.' };
  }
  if (/^\d{11}$/.test(cleaned)) {
    return validatePartitaIva(cleaned);
  }
  if (!/^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Il Codice Fiscale deve avere 16 caratteri alfanumerici (o 11 cifre per società).',
    };
  }
  return { valid: true };
}

/**
 * Validates a 7-character SDI Recipient Code (Codice Destinatario Fatturazione Elettronica).
 */
export function validateCodiceSdi(raw: string): { valid: boolean; error?: string } {
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{7}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Il Codice Destinatario SDI deve essere composto da 7 caratteri alfanumerici.',
    };
  }
  return { valid: true };
}

export function formatNumberIt(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(decimals);
  const [intPart, decPart] = fixed.split('.');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart !== undefined ? `${sign}${groupedInt},${decPart}` : `${sign}${groupedInt}`;
}

export function formatEuro(amount: number): string {
  return `${formatNumberIt(amount, 2)} €`;
}

export function formatItalianDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Computes Italian IVA breakdown from taxable base (imponibile).
 */
export function calculateVatBreakdown(imponibile: number, vatRate: VatRate): {
  imponibile: number;
  iva: number;
  totale: number;
} {
  const cleanBase = roundCurrency(Math.max(0, imponibile));
  const iva = roundCurrency((cleanBase * vatRate) / 100);
  return {
    imponibile: cleanBase,
    iva,
    totale: roundCurrency(cleanBase + iva),
  };
}

/**
 * Computes Ritenuta d'Acconto (20% standard Italian withholding tax for professionals, Art. 25 DPR 600/73).
 */
export function calculateWithholdingTax(
  imponibile: number,
  vatRate: VatRate,
  withholdingRate = 20
): {
  imponibile: number;
  iva: number;
  totaleFattura: number;
  ritenuta: number;
  nettoAPagare: number;
} {
  const { iva, totale } = calculateVatBreakdown(imponibile, vatRate);
  const ritenuta = roundCurrency((roundCurrency(imponibile) * withholdingRate) / 100);
  return {
    imponibile: roundCurrency(imponibile),
    iva,
    totaleFattura: totale,
    ritenuta,
    nettoAPagare: roundCurrency(totale - ritenuta),
  };
}
