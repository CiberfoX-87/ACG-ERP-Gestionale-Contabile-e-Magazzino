import React, { useState, useMemo } from 'react';
import type {
  AccountingState,
  PaymentMethod,
  ScheduleDirection,
  ScheduleItem,
} from '../types/accounting';
import { computeScheduleSummary, getScheduleStatus } from '../utils/accountingEngine';
import { formatEuro, formatItalianDate } from '../utils/italianCompliance';
import { generateSchedulePdf } from '../utils/pdfEngine';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';
import { REFERENCE_TODAY } from '../data/seedData';

interface ScheduleScreenProps {
  state: AccountingState;
  onAddSchedule: (payload: {
    direction: ScheduleDirection;
    partnerId: string;
    documentNumber: string;
    issueDate: string;
    dueDate: string;
    amount: number;
    paymentMethod: PaymentMethod;
    bankAccountId?: string;
    note?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onSettleSchedule: (
    scheduleId: string,
    paidDate: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
}

const METHOD_SHORT: Record<PaymentMethod, string> = {
  BONIFICO_SEPA: 'BON.SEPA',
  RIBA: 'RI.BA.',
  F24: 'MOD.F24',
  CARTA_AZIENDALE: 'CARTA',
  CONTANTI: 'CONTANTI',
};

export const ScheduleScreen: React.FC<ScheduleScreenProps> = ({
  state,
  onAddSchedule,
  onSettleSchedule,
  onOpenPreview,
}) => {
  const [mode, setMode] = useState<'LIST' | 'CREATE' | 'SETTLE'>('LIST');
  const [directionFilter, setDirectionFilter] = useState<'TUTTE' | 'ATTIVA' | 'PASSIVA'>('TUTTE');
  const [statusFilter, setStatusFilter] = useState('TUTTE');
  const [searchQuery, setSearchQuery] = useState('');

  // Scadenza selezionata per il saldo
  const [settlingItem, setSettlingItem] = useState<ScheduleItem | null>(null);
  const [paidDate, setPaidDate] = useState(REFERENCE_TODAY);

  // Modulo creazione nuova scadenza
  const [newDir, setNewDir] = useState<ScheduleDirection>('PASSIVA');
  const [newPartnerId, setNewPartnerId] = useState(state.partners[0]?.id ?? '');
  const [newDocNum, setNewDocNum] = useState('');
  const [newIssueDate, setNewIssueDate] = useState(REFERENCE_TODAY);
  const [newDueDate, setNewDueDate] = useState('2026-12-19');
  const [newAmount, setNewAmount] = useState('');
  const [newMethod, setNewMethod] = useState<PaymentMethod>('BONIFICO_SEPA');
  const [newBankId, setNewBankId] = useState<string>(
    () =>
      state.company.bankAccounts?.find((b) => b.isDefault && b.active)?.id ??
      state.company.bankAccounts?.[0]?.id ??
      ''
  );
  const [newNote, setNewNote] = useState('');

  const bankMap = useMemo(
    () => new Map((state.company.bankAccounts ?? []).map((b) => [b.id, b])),
    [state.company.bankAccounts]
  );

  const partnerMap = useMemo(
    () => new Map(state.partners.map((p) => [p.id, p])),
    [state.partners]
  );

  const summary = useMemo(
    () => computeScheduleSummary(state.scheduleItems, REFERENCE_TODAY),
    [state.scheduleItems]
  );

  const filteredSchedules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...state.scheduleItems]
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .filter((item) => {
        if (directionFilter !== 'TUTTE' && item.direction !== directionFilter) return false;
        const status = getScheduleStatus(item, REFERENCE_TODAY);
        if (statusFilter === 'APERTE_TUTTE' && status === 'SALDATA') return false;
        if (
          statusFilter !== 'TUTTE' &&
          statusFilter !== 'APERTE_TUTTE' &&
          status !== statusFilter
        ) {
          return false;
        }
        if (!q) return true;
        const pname = partnerMap.get(item.partnerId)?.ragioneSociale.toLowerCase() ?? '';
        return item.documentNumber.toLowerCase().includes(q) || pname.includes(q);
      });
  }, [state.scheduleItems, directionFilter, statusFilter, searchQuery, partnerMap]);

  const handleConfirmSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingItem) return;
    const res = await onSettleSchedule(settlingItem.id, paidDate);
    if (res.ok) {
      setSettlingItem(null);
      setMode('LIST');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onAddSchedule({
      direction: newDir,
      partnerId: newPartnerId || state.partners[0]?.id || '',
      documentNumber: newDocNum,
      issueDate: newIssueDate,
      dueDate: newDueDate,
      amount: parseFloat(newAmount.replace(',', '.')) || 0,
      paymentMethod: newMethod,
      bankAccountId: newBankId || undefined,
      note: newNote,
    });
    if (res.ok) {
      setNewDocNum('');
      setNewAmount('');
      setNewNote('');
      setMode('LIST');
    }
  };

  if (mode === 'SETTLE' && settlingItem) {
    const partnerName = partnerMap.get(settlingItem.partnerId)?.ragioneSociale ?? 'Controparte';
    return (
      <form onSubmit={handleConfirmSettle} className="space-y-4 max-w-2xl">
        <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-2">
          SCA410R — CONFERMA {settlingItem.direction === 'ATTIVA' ? 'INCASSO CLIENTE' : 'PAGAMENTO FORNITORE'}
        </div>

        <div className="border border-[#166534] bg-[#050d07] p-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-[#22d3ee]">Soggetto:</span>
            <span className="text-[#f0fdf4] font-semibold">{partnerName}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#22d3ee]">Documento:</span>
            <span className="text-[#bbf7d0]">{settlingItem.documentNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#22d3ee]">Importo Partita:</span>
            <span className="text-[#fde047] font-bold">{formatEuro(settlingItem.amount)}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="sc-paiddate" className="text-[#22d3ee] shrink-0">
            Data Operazione Bancaria:
          </label>
          <input
            id="sc-paiddate"
            type="date"
            value={paidDate}
            onChange={(e) => setPaidDate(e.target.value)}
            className="erp-field"
          />
        </div>

        <p className="text-xs text-[#22c55e]">
          Il server contrassegnerà la partita come SALDATA e genererà automaticamente la scrittura
          in Partita Doppia nella Prima Nota (
          {settlingItem.direction === 'ATTIVA'
            ? 'Banca c/c Dare / Crediti v/Clienti Avere'
            : 'Debiti v/Fornitori Dare / Banca c/c Avere'}
          ).
        </p>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Conferma Saldo su Server
          </button>
          <button
            type="button"
            onClick={() => {
              setSettlingItem(null);
              setMode('LIST');
            }}
            className="px-4 py-1.5 border border-[#166534] text-[#4ade80] hover:bg-[#0d2211]"
          >
            F12=Annulla
          </button>
        </div>
      </form>
    );
  }

  if (mode === 'CREATE') {
    return (
      <form onSubmit={handleCreate} className="space-y-4 max-w-3xl">
        <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-2">
          SCA420R — IMMISSIONE NUOVA SCADENZA CLIENTI / FORNITORI
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="ns-dir" className="text-[#22d3ee] w-32 shrink-0">
              Natura:
            </label>
            <select
              id="ns-dir"
              value={newDir}
              onChange={(e) => setNewDir(e.target.value as ScheduleDirection)}
              className="erp-select w-full"
            >
              <option value="PASSIVA">PAGAMENTO A FORNITORE</option>
              <option value="ATTIVA">INCASSO DA CLIENTE</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-partner" className="text-[#22d3ee] w-32 shrink-0">
              Soggetto:
            </label>
            <select
              id="ns-partner"
              value={newPartnerId}
              onChange={(e) => setNewPartnerId(e.target.value)}
              className="erp-select w-full"
            >
              {state.partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ragioneSociale}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-doc" className="text-[#22d3ee] w-32 shrink-0">
              N° Doc.:
            </label>
            <input
              id="ns-doc"
              type="text"
              value={newDocNum}
              onChange={(e) => setNewDocNum(e.target.value)}
              placeholder="FA-2026-140"
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-amt" className="text-[#22d3ee] w-32 shrink-0">
              Importo (€):
            </label>
            <input
              id="ns-amt"
              type="number"
              step="0.01"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              placeholder="1220.00"
              className="erp-field w-full text-right"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-iss" className="text-[#22d3ee] w-32 shrink-0">
              Emissione:
            </label>
            <input
              id="ns-iss"
              type="date"
              value={newIssueDate}
              onChange={(e) => setNewIssueDate(e.target.value)}
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-due" className="text-[#22d3ee] w-32 shrink-0">
              Scadenza:
            </label>
            <input
              id="ns-due"
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
              className="erp-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-meth" className="text-[#22d3ee] w-32 shrink-0">
              Metodo:
            </label>
            <select
              id="ns-meth"
              value={newMethod}
              onChange={(e) => setNewMethod(e.target.value as PaymentMethod)}
              className="erp-select w-full"
            >
              {Object.entries(METHOD_SHORT).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-bank" className="text-[#22d3ee] w-32 shrink-0">
              Banca d&apos;Appoggio:
            </label>
            <select
              id="ns-bank"
              value={newBankId}
              onChange={(e) => setNewBankId(e.target.value)}
              className="erp-select w-full"
            >
              {(state.company.bankAccounts ?? [])
                .filter((b) => b.active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bankName} ({b.iban.slice(-6)})
                  </option>
                ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ns-note" className="text-[#22d3ee] w-32 shrink-0">
              Note:
            </label>
            <input
              id="ns-note"
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              className="erp-field w-full"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Salva Scadenza su Server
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
      {/* Barra riepilogo scadenze e aging */}
      <div className="border border-[#166534] bg-[#050d07] px-3 py-2 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span>
          CREDITI CLIENTI:{' '}
          <strong className="text-[#4ade80]">{formatEuro(summary.totaleCreditiAperti)}</strong>{' '}
          (SCAD. {formatEuro(summary.creditiScaduti)})
        </span>
        <span>
          DEBITI FORNITORI:{' '}
          <strong className="text-[#f87171]">{formatEuro(summary.totaleDebitiAperti)}</strong>{' '}
          (SCAD. {formatEuro(summary.debitiScaduti)})
        </span>
        <span>
          IN SCADENZA 7GG:{' '}
          <strong className="text-[#facc15]">
            {formatEuro(summary.inScadenzaProssimi7Giorni)}
          </strong>
        </span>
        <span>
          SALDATI: <strong className="text-[#f0fdf4]">{formatEuro(summary.saldatiTotale)}</strong>
        </span>
      </div>

      {/* Barra filtri */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#166534]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDirectionFilter('TUTTE')}
            className={`px-3 py-1 text-xs border ${
              directionFilter === 'TUTTE'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            T=Tutte
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('ATTIVA')}
            className={`px-3 py-1 text-xs border ${
              directionFilter === 'ATTIVA'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            A=Clienti (Incassi)
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('PASSIVA')}
            className={`px-3 py-1 text-xs border ${
              directionFilter === 'PASSIVA'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            P=Fornitori (Pagamenti)
          </button>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca doc. o soggetto..."
            aria-label="Cerca nello scadenzario"
            className="erp-field text-xs w-44 ml-2"
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtra stato scadenza"
            className="erp-select text-xs"
          >
            <option value="TUTTE">STATO: TUTTI</option>
            <option value="APERTE_TUTTE">DA SALDARE</option>
            <option value="SCADUTA">SCADUTE</option>
            <option value="IN_SCADENZA">IN SCADENZA (7GG)</option>
            <option value="APERTA">APERTE</option>
            <option value="SALDATA">SALDATE</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPreview({ kind: 'PDF', pdf: generateSchedulePdf(state) })}
            className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] text-xs font-semibold hover:bg-[#0d2211]"
          >
            PDF Scadenzario
          </button>
          <button
            type="button"
            onClick={() => {
              setNewPartnerId(state.partners[0]?.id ?? '');
              setMode('CREATE');
            }}
            className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
          >
            F6=Nuova Scadenza
          </button>
        </div>
      </div>

      {/* Tabella subfile scadenzario */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
          <thead>
            <tr className="text-[#22d3ee] border-b border-[#166534]">
              <th className="py-1.5 pr-2">OPZ</th>
              <th className="py-1.5 px-2">SCADENZA</th>
              <th className="py-1.5 px-2">TIPO</th>
              <th className="py-1.5 px-2">SOGGETTO / DOCUMENTO</th>
              <th className="py-1.5 px-2">METODO</th>
              <th className="py-1.5 px-2">STATO</th>
              <th className="py-1.5 pl-2 text-right">IMPORTO</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {filteredSchedules.map((item) => {
              const status = getScheduleStatus(item, REFERENCE_TODAY);
              const partner = partnerMap.get(item.partnerId);
              const isAttiva = item.direction === 'ATTIVA';

              return (
                <tr key={item.id} className="hover:bg-[#09190c]">
                  <td className="py-1.5 pr-2 whitespace-nowrap">
                    {status === 'SALDATA' ? (
                      <span className="text-[#22c55e]">OK</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSettlingItem(item);
                          setPaidDate(REFERENCE_TODAY);
                          setMode('SETTLE');
                        }}
                        aria-label={
                          isAttiva
                            ? `Salda incasso ${item.documentNumber}`
                            : `Salda pagamento ${item.documentNumber}`
                        }
                        className="text-[#fde047] hover:underline font-semibold"
                      >
                        4=Salda
                      </button>
                    )}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap text-[#f0fdf4]">
                    {formatItalianDate(item.dueDate)}
                  </td>
                  <td
                    className={`py-1.5 px-2 font-semibold whitespace-nowrap ${
                      isAttiva ? 'text-[#4ade80]' : 'text-[#f87171]'
                    }`}
                  >
                    {isAttiva ? 'INCASSO' : 'PAGAM.'}
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="text-[#f0fdf4]">{partner?.ragioneSociale ?? 'Soggetto'}</div>
                    <div className="text-[11px] text-[#22c55e]">
                      {item.documentNumber}
                      {item.bankAccountId && bankMap.get(item.bankAccountId)
                        ? ` · ${bankMap.get(item.bankAccountId)!.bankName}`
                        : ''}
                      {item.note ? ` · ${item.note}` : ''}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    {METHOD_SHORT[item.paymentMethod]}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                    {status === 'SCADUTA' && <span className="text-[#f87171]">SCADUTA</span>}
                    {status === 'IN_SCADENZA' && (
                      <span className="text-[#facc15]">IN SCADENZA</span>
                    )}
                    {status === 'APERTA' && <span className="text-[#22d3ee]">APERTA</span>}
                    {status === 'SALDATA' && (
                      <span className="text-[#4ade80]">
                        SALDATA {formatItalianDate(item.paidDate ?? '')}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pl-2 text-right font-semibold text-[#f0fdf4] whitespace-nowrap">
                    {formatEuro(item.amount)}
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
