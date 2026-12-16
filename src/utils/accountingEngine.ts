import type {
  Account,
  AccountSection,
  JournalEntry,
  JournalLine,
  MovementType,
  ScheduleItem,
  ScheduleStatus,
  WarehouseItem,
} from '../types/accounting.ts';
import { roundCurrency } from './italianCompliance.ts';

export interface JournalValidationResult {
  valid: boolean;
  totalDebit: number;
  totalCredit: number;
  difference: number;
  error?: string;
}

/**
 * Verifica l'invariante della Partita Doppia: Totale Dare === Totale Avere.
 */
export function validateJournalEntryLines(lines: JournalLine[]): JournalValidationResult {
  if (!lines || lines.length < 2) {
    return {
      valid: false,
      totalDebit: 0,
      totalCredit: 0,
      difference: 0,
      error: 'Una scrittura in Partita Doppia richiede almeno 2 righe (Dare e Avere).',
    };
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of lines) {
    if (!line.accountCode) {
      return {
        valid: false,
        totalDebit: roundCurrency(totalDebit),
        totalCredit: roundCurrency(totalCredit),
        difference: 0,
        error: 'Tutte le righe devono avere un conto selezionato.',
      };
    }
    if (line.debit < 0 || line.credit < 0) {
      return {
        valid: false,
        totalDebit: roundCurrency(totalDebit),
        totalCredit: roundCurrency(totalCredit),
        difference: 0,
        error: 'Gli importi Dare e Avere non possono essere negativi.',
      };
    }
    if (line.debit > 0 && line.credit > 0) {
      return {
        valid: false,
        totalDebit: roundCurrency(totalDebit),
        totalCredit: roundCurrency(totalCredit),
        difference: 0,
        error: 'Una singola riga non può avere contemporaneamente importi in Dare e in Avere.',
      };
    }
    totalDebit += line.debit;
    totalCredit += line.credit;
  }

  totalDebit = roundCurrency(totalDebit);
  totalCredit = roundCurrency(totalCredit);
  const difference = roundCurrency(Math.abs(totalDebit - totalCredit));

  if (totalDebit === 0 || totalCredit === 0) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      difference,
      error: 'L’importo totale della scrittura deve essere maggiore di zero.',
    };
  }

  if (difference > 0.009) {
    return {
      valid: false,
      totalDebit,
      totalCredit,
      difference,
      error: `Scrittura sbilanciata di € ${difference.toFixed(2)}: Totale Dare deve essere uguale a Totale Avere.`,
    };
  }

  return {
    valid: true,
    totalDebit,
    totalCredit,
    difference: 0,
  };
}

export interface AccountBalance {
  account: Account;
  totalDebit: number;
  totalCredit: number;
  balance: number; // Positivo secondo il segno naturale della sezione
  rawSigned: number; // totalDebit - totalCredit
}

/**
 * Calcola i saldi per ciascun conto del Piano dei Conti.
 * Segno naturale:
 * - ATTIVO / COSTI: Dare - Avere
 * - PASSIVO / PATRIMONIO_NETTO / RICAVI: Avere - Dare
 */
export function computeAccountBalances(
  accounts: Account[],
  entries: JournalEntry[]
): AccountBalance[] {
  const totals = new Map<string, { debit: number; credit: number }>();

  for (const acc of accounts) {
    totals.set(acc.code, { debit: 0, credit: 0 });
  }

  for (const entry of entries) {
    for (const line of entry.lines) {
      const current = totals.get(line.accountCode) ?? { debit: 0, credit: 0 };
      current.debit = roundCurrency(current.debit + line.debit);
      current.credit = roundCurrency(current.credit + line.credit);
      totals.set(line.accountCode, current);
    }
  }

  return accounts.map((account) => {
    const t = totals.get(account.code) ?? { debit: 0, credit: 0 };
    const isDebitNormal = account.section === 'ATTIVO' || account.section === 'COSTI';
    const balance = roundCurrency(isDebitNormal ? t.debit - t.credit : t.credit - t.debit);
    return {
      account,
      totalDebit: t.debit,
      totalCredit: t.credit,
      balance,
      rawSigned: roundCurrency(t.debit - t.credit),
    };
  });
}

export interface BilancioCEE {
  statoPatrimoniale: {
    totaleAttivo: number;
    totalePassivoENetto: number;
    patrimonioNettoContabile: number;
    passivo: number;
    risultatoEsercizio: number;
    quadratura: boolean;
    bySection: Record<AccountSection, AccountBalance[]>;
  };
  contoEconomico: {
    valoreProduzione: number; // Ricavi
    costiProduzione: number; // Costi
    risultatoAnteImposte: number; // Utile / Perdita d'esercizio
  };
}

/**
 * Calcola il Bilancio CEE secondo il Codice Civile italiano Art. 2424 (Stato Patrimoniale) e Art. 2425 (Conto Economico).
 */
export function computeBilancioCEE(
  accounts: Account[],
  entries: JournalEntry[]
): BilancioCEE {
  const balances = computeAccountBalances(accounts, entries);

  const bySection: Record<AccountSection, AccountBalance[]> = {
    ATTIVO: [],
    PASSIVO: [],
    PATRIMONIO_NETTO: [],
    COSTI: [],
    RICAVI: [],
  };

  for (const b of balances) {
    bySection[b.account.section].push(b);
  }

  const sumSection = (sec: AccountSection) =>
    roundCurrency(bySection[sec].reduce((acc, item) => acc + item.balance, 0));

  const totaleAttivo = sumSection('ATTIVO');
  const passivo = sumSection('PASSIVO');
  const patrimonioNettoContabile = sumSection('PATRIMONIO_NETTO');
  const valoreProduzione = sumSection('RICAVI');
  const costiProduzione = sumSection('COSTI');
  const risultatoEsercizio = roundCurrency(valoreProduzione - costiProduzione);
  const totalePassivoENetto = roundCurrency(passivo + patrimonioNettoContabile + risultatoEsercizio);

  return {
    statoPatrimoniale: {
      totaleAttivo,
      totalePassivoENetto,
      patrimonioNettoContabile,
      passivo,
      risultatoEsercizio,
      quadratura: Math.abs(totaleAttivo - totalePassivoENetto) < 0.02,
      bySection,
    },
    contoEconomico: {
      valoreProduzione,
      costiProduzione,
      risultatoAnteImposte: risultatoEsercizio,
    },
  };
}

export interface LiquidazioneIvaResult {
  ivaDebito: number;
  ivaCredito: number;
  saldoIva: number; // positivo = da versare (F24), negativo = credito a riporto
  stato: 'A_DEBITO' | 'A_CREDITO' | 'PAREGGIO';
}

/**
 * Calcola la Liquidazione IVA periodica (D.P.R. 633/1972) dai conti 2150 (IVA a Debito) e 1150 (IVA a Credito).
 */
export function computeLiquidazioneIva(
  accounts: Account[],
  entries: JournalEntry[],
  monthPrefix?: string // filtro mensile facoltativo YYYY-MM
): LiquidazioneIvaResult {
  const filteredEntries = monthPrefix
    ? entries.filter((e) => e.date.startsWith(monthPrefix))
    : entries;

  const balances = computeAccountBalances(accounts, filteredEntries);
  const ivaCredAccount = balances.find((b) => b.account.code === '1150');
  const ivaDebAccount = balances.find((b) => b.account.code === '2150');

  const ivaCredito = roundCurrency(ivaCredAccount?.balance ?? 0);
  const ivaDebito = roundCurrency(ivaDebAccount?.balance ?? 0);
  const saldoIva = roundCurrency(ivaDebito - ivaCredito);

  let stato: LiquidazioneIvaResult['stato'] = 'PAREGGIO';
  if (saldoIva > 0.009) stato = 'A_DEBITO';
  else if (saldoIva < -0.009) stato = 'A_CREDITO';

  return {
    ivaDebito,
    ivaCredito,
    saldoIva,
    stato,
  };
}

/**
 * Applica un movimento di magazzino secondo il Costo Medio Ponderato (CMP) OIC 13.
 */
export function applyStockMovementCMP(
  item: WarehouseItem,
  movement: { type: MovementType; quantity: number; unitCost?: number }
): { updatedItem: WarehouseItem; error?: string } {
  if (!Number.isFinite(movement.quantity) || movement.quantity === 0) {
    return { updatedItem: item, error: 'La quantità del movimento deve essere diversa da zero.' };
  }

  if (movement.type === 'CARICO') {
    if (movement.quantity < 0) {
      return { updatedItem: item, error: 'La quantità di carico deve essere positiva.' };
    }
    const cost = movement.unitCost ?? item.averageCost;
    if (cost < 0) {
      return { updatedItem: item, error: 'Il costo unitario non può essere negativo.' };
    }
    const newQty = item.quantity + movement.quantity;
    const totalPrevValue = item.quantity * item.averageCost;
    const totalAddedValue = movement.quantity * cost;
    const newAverageCost =
      newQty > 0 ? roundCurrency((totalPrevValue + totalAddedValue) / newQty) : item.averageCost;

    return {
      updatedItem: {
        ...item,
        quantity: newQty,
        averageCost: newAverageCost,
        lastPurchaseCost: roundCurrency(cost),
      },
    };
  }

  if (movement.type === 'SCARICO') {
    if (movement.quantity < 0) {
      return { updatedItem: item, error: 'La quantità di scarico deve essere positiva.' };
    }
    if (movement.quantity > item.quantity) {
      return {
        updatedItem: item,
        error: `Giacenza insufficiente per "${item.name}": disponibili ${item.quantity} ${item.unit}, richiesti ${movement.quantity}.`,
      };
    }
    return {
      updatedItem: {
        ...item,
        quantity: item.quantity - movement.quantity,
      },
    };
  }

  // RETTIFICA: la quantità può essere una variazione positiva o negativa
  const adjustedQty = item.quantity + movement.quantity;
  if (adjustedQty < 0) {
    return {
      updatedItem: item,
      error: `La rettifica porterebbe la giacenza di "${item.name}" sotto zero.`,
    };
  }
  return {
    updatedItem: {
      ...item,
      quantity: adjustedQty,
    },
  };
}

export interface WarehouseValuationSummary {
  totalInventoryValue: number;
  totalUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export function computeWarehouseValuation(items: WarehouseItem[]): WarehouseValuationSummary {
  let totalInventoryValue = 0;
  let totalUnits = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const item of items) {
    totalInventoryValue += item.quantity * item.averageCost;
    totalUnits += item.quantity;
    if (item.quantity === 0) {
      outOfStockCount++;
    } else if (item.quantity <= item.minStock) {
      lowStockCount++;
    }
  }

  return {
    totalInventoryValue: roundCurrency(totalInventoryValue),
    totalUnits,
    lowStockCount,
    outOfStockCount,
  };
}

export function getScheduleStatus(item: ScheduleItem, referenceDate: string): ScheduleStatus {
  if (item.paidDate) return 'SALDATA';
  if (item.dueDate < referenceDate) return 'SCADUTA';

  const ref = new Date(`${referenceDate}T00:00:00Z`).getTime();
  const due = new Date(`${item.dueDate}T00:00:00Z`).getTime();
  const diffDays = Math.ceil((due - ref) / (1000 * 60 * 60 * 24));
  if (diffDays <= 7) return 'IN_SCADENZA';
  return 'APERTA';
}

export interface ScheduleSummary {
  totaleCreditiAperti: number;
  totaleDebitiAperti: number;
  creditiScaduti: number;
  debitiScaduti: number;
  inScadenzaProssimi7Giorni: number;
  saldatiTotale: number;
}

export function computeScheduleSummary(
  items: ScheduleItem[],
  referenceDate: string
): ScheduleSummary {
  let totaleCreditiAperti = 0;
  let totaleDebitiAperti = 0;
  let creditiScaduti = 0;
  let debitiScaduti = 0;
  let inScadenzaProssimi7Giorni = 0;
  let saldatiTotale = 0;

  for (const item of items) {
    const status = getScheduleStatus(item, referenceDate);
    if (status === 'SALDATA') {
      saldatiTotale += item.amount;
      continue;
    }
    if (item.direction === 'ATTIVA') {
      totaleCreditiAperti += item.amount;
      if (status === 'SCADUTA') creditiScaduti += item.amount;
    } else {
      totaleDebitiAperti += item.amount;
      if (status === 'SCADUTA') debitiScaduti += item.amount;
    }
    if (status === 'IN_SCADENZA') {
      inScadenzaProssimi7Giorni += item.amount;
    }
  }

  return {
    totaleCreditiAperti: roundCurrency(totaleCreditiAperti),
    totaleDebitiAperti: roundCurrency(totaleDebitiAperti),
    creditiScaduti: roundCurrency(creditiScaduti),
    debitiScaduti: roundCurrency(debitiScaduti),
    inScadenzaProssimi7Giorni: roundCurrency(inScadenzaProssimi7Giorni),
    saldatiTotale: roundCurrency(saldatiTotale),
  };
}

/**
 * Genera una registrazione contabile bilanciata in Partita Doppia all'incasso o pagamento di una partita.
 */
export function buildSettlementJournalEntry(params: {
  id: string;
  entryNumber: number;
  paidDate: string;
  scheduleItem: ScheduleItem;
  partnerName: string;
}): JournalEntry {
  const { id, entryNumber, paidDate, scheduleItem, partnerName } = params;
  const isReceivable = scheduleItem.direction === 'ATTIVA';

  const lines: JournalLine[] = isReceivable
    ? [
        {
          id: `${id}-l1`,
          accountCode: '1020', // Banca c/c Ordinario
          debit: roundCurrency(scheduleItem.amount),
          credit: 0,
          note: `Incasso ${scheduleItem.documentNumber}`,
        },
        {
          id: `${id}-l2`,
          accountCode: '1100', // Crediti v/Clienti
          debit: 0,
          credit: roundCurrency(scheduleItem.amount),
          note: partnerName,
        },
      ]
    : [
        {
          id: `${id}-l1`,
          accountCode: '2010', // Debiti v/Fornitori
          debit: roundCurrency(scheduleItem.amount),
          credit: 0,
          note: partnerName,
        },
        {
          id: `${id}-l2`,
          accountCode: '1020', // Banca c/c Ordinario
          debit: 0,
          credit: roundCurrency(scheduleItem.amount),
          note: `Pagamento ${scheduleItem.documentNumber}`,
        },
      ];

  return {
    id,
    entryNumber,
    date: paidDate,
    causal: isReceivable ? 'INCASSO_CLIENTE' : 'PAGAMENTO_FORNITORE',
    documentRef: scheduleItem.documentNumber,
    description: isReceivable
      ? `Incasso fattura ${scheduleItem.documentNumber} — ${partnerName}`
      : `Pagamento fattura ${scheduleItem.documentNumber} — ${partnerName}`,
    partnerId: scheduleItem.partnerId,
    lines,
    createdAt: new Date().toISOString(),
  };
}

function neutralizeCsvFormula(raw: string): string {
  // Evita l'esecuzione di formule nei fogli di calcolo mantenendo intatti i numeri negativi puri
  if (/^[=+\-@\t\r]/.test(raw) && !/^-\d+(?:[.,]\d+)?$/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

export function generateCsvContent(headers: string[], rows: (string | number)[][]): string {
  const escapeCell = (val: string | number) => {
    const raw = String(val ?? '');
    const str = typeof val === 'number' ? raw : neutralizeCsvFormula(raw);
    if (/[;"\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];
  return lines.join('\r\n');
}
