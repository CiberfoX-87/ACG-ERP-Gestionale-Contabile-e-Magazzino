import React, { useState, useMemo } from 'react';
import type {
  AccountingState,
  BusinessPartner,
  PartnerType,
  PaymentTerms,
} from '../types/accounting';
import { formatEuro } from '../utils/italianCompliance';
import { getScheduleStatus } from '../utils/accountingEngine';
import { REFERENCE_TODAY } from '../data/seedData';

interface PartnersScreenProps {
  state: AccountingState;
  onUpsertPartner: (
    payload: Omit<BusinessPartner, 'id'>,
    existingId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onGoToCsvImport?: () => void;
}

const TERMS_SHORT: Record<PaymentTerms, string> = {
  IMMEDIATO: 'IMMEDIATO',
  BB_30GG: 'BB 30GG',
  BB_30GG_DF_FM: 'BB 30GG DFFM',
  BB_60GG_DF_FM: 'BB 60GG DFFM',
  RIBA_30GG: 'RIBA 30GG',
  RIBA_60GG: 'RIBA 60GG',
};

const EMPTY_FORM: Omit<BusinessPartner, 'id'> = {
  type: 'FORNITORE',
  ragioneSociale: '',
  partitaIva: '',
  codiceFiscale: '',
  codiceSdi: '0000000',
  pec: '',
  indirizzo: '',
  cap: '',
  citta: '',
  provincia: '',
  iban: '',
  email: '',
  telefono: '',
  paymentTerms: 'BB_30GG_DF_FM',
  regimeFiscale: 'ORDINARIO',
  note: '',
};

export const PartnersScreen: React.FC<PartnersScreenProps> = ({
  state,
  onUpsertPartner,
  onGoToCsvImport,
}) => {
  const [mode, setMode] = useState<'LIST' | 'EDIT'>('LIST');
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<Omit<BusinessPartner, 'id'>>(EMPTY_FORM);
  const [typeFilter, setTypeFilter] = useState<'TUTTI' | 'FORNITORE' | 'CLIENTE'>('TUTTI');
  const [searchQuery, setSearchQuery] = useState('');

  const openBalances = useMemo(() => {
    const map = new Map<string, { crediti: number; debiti: number; scaduto: number }>();
    for (const s of state.scheduleItems) {
      if (s.paidDate) continue;
      const cur = map.get(s.partnerId) ?? { crediti: 0, debiti: 0, scaduto: 0 };
      if (s.direction === 'ATTIVA') cur.crediti += s.amount;
      else cur.debiti += s.amount;
      if (getScheduleStatus(s, REFERENCE_TODAY) === 'SCADUTA') cur.scaduto += s.amount;
      map.set(s.partnerId, cur);
    }
    return map;
  }, [state.scheduleItems]);

  const filteredPartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.partners.filter((p) => {
      if (typeFilter === 'FORNITORE' && p.type === 'CLIENTE') return false;
      if (typeFilter === 'CLIENTE' && p.type === 'FORNITORE') return false;
      if (!q) return true;
      return (
        p.ragioneSociale.toLowerCase().includes(q) ||
        p.partitaIva.includes(q) ||
        p.codiceSdi.toLowerCase().includes(q) ||
        p.citta.toLowerCase().includes(q)
      );
    });
  }, [state.partners, typeFilter, searchQuery]);

  const openCreate = () => {
    setEditingId(undefined);
    setForm({
      ...EMPTY_FORM,
      type: typeFilter === 'CLIENTE' ? 'CLIENTE' : 'FORNITORE',
    });
    setMode('EDIT');
  };

  const openEdit = (partner: BusinessPartner) => {
    const { id, ...rest } = partner;
    setEditingId(id);
    setForm(rest);
    setMode('EDIT');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onUpsertPartner(form, editingId);
    if (res.ok) {
      setMode('LIST');
    }
  };

  if (mode === 'EDIT') {
    return (
      <form onSubmit={handleSubmit} className="space-y-4 max-w-4xl">
        <div className="text-[#22d3ee] font-semibold border-b border-[#166534] pb-2">
          FOR310R — {editingId ? 'VARIAZIONE ANAGRAFICA SOGGETTO' : 'INSERIMENTO NUOVO FORNITORE / CLIENTE'}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="fp-type" className="text-[#22d3ee] w-36 shrink-0">
              Tipo Rapporto:
            </label>
            <select
              id="fp-type"
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as PartnerType })}
              className="as400-select w-full"
            >
              <option value="FORNITORE">FORNITORE</option>
              <option value="CLIENTE">CLIENTE</option>
              <option value="ENTRAMBI">CLIENTE / FORNITORE</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="fp-name" className="text-[#22d3ee] w-36 shrink-0">
              Rag. Sociale:
            </label>
            <input
              id="fp-name"
              type="text"
              value={form.ragioneSociale}
              onChange={(e) => setForm({ ...form, ragioneSociale: e.target.value })}
              placeholder="Meccanica Lombarda S.r.l."
              className="as400-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="fp-piva" className="text-[#22d3ee] w-36 shrink-0">
              Partita IVA:
            </label>
            <input
              id="fp-piva"
              type="text"
              value={form.partitaIva}
              onChange={(e) => setForm({ ...form, partitaIva: e.target.value })}
              placeholder="01234567897"
              className="as400-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="fp-cf" className="text-[#22d3ee] w-36 shrink-0">
              Cod. Fiscale:
            </label>
            <input
              id="fp-cf"
              type="text"
              value={form.codiceFiscale}
              onChange={(e) => setForm({ ...form, codiceFiscale: e.target.value })}
              placeholder="Uguale a P.IVA se società"
              className="as400-field w-full uppercase"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="fp-sdi" className="text-[#22d3ee] w-36 shrink-0">
              Cod. SDI (7):
            </label>
            <input
              id="fp-sdi"
              type="text"
              maxLength={7}
              value={form.codiceSdi}
              onChange={(e) => setForm({ ...form, codiceSdi: e.target.value })}
              placeholder="M5UXCR1"
              className="as400-field w-full uppercase"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="fp-pec" className="text-[#22d3ee] w-36 shrink-0">
              Indirizzo PEC:
            </label>
            <input
              id="fp-pec"
              type="email"
              value={form.pec}
              onChange={(e) => setForm({ ...form, pec: e.target.value })}
              placeholder="amm@pec.azienda.it"
              className="as400-field w-full"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="fp-iban" className="text-[#22d3ee] w-36 shrink-0">
              IBAN SEPA:
            </label>
            <input
              id="fp-iban"
              type="text"
              value={form.iban}
              onChange={(e) => setForm({ ...form, iban: e.target.value })}
              placeholder="IT60X0542811101000000123456"
              className="as400-field w-full uppercase"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="fp-terms" className="text-[#22d3ee] w-36 shrink-0">
              Cond. Pagam.:
            </label>
            <select
              id="fp-terms"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value as PaymentTerms })}
              className="as400-select w-full"
            >
              {Object.entries(TERMS_SHORT).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="fp-addr" className="text-[#22d3ee] w-36 shrink-0">
              Indirizzo:
            </label>
            <input
              id="fp-addr"
              type="text"
              value={form.indirizzo}
              onChange={(e) => setForm({ ...form, indirizzo: e.target.value })}
              placeholder="Via Roma 10"
              className="as400-field w-full"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="fp-city" className="text-[#22d3ee] w-36 shrink-0">
              Città / Prov.:
            </label>
            <input
              id="fp-city"
              type="text"
              value={form.citta}
              onChange={(e) => setForm({ ...form, citta: e.target.value })}
              placeholder="Milano"
              className="as400-field flex-1"
            />
            <input
              aria-label="Provincia"
              type="text"
              maxLength={2}
              value={form.provincia}
              onChange={(e) => setForm({ ...form, provincia: e.target.value })}
              placeholder="MI"
              className="as400-field w-14 uppercase text-center"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            F10=Valida e Salva su Server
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTypeFilter('TUTTI')}
            className={`px-3 py-1 text-xs border ${
              typeFilter === 'TUTTI'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            T=Tutti ({state.partners.length})
          </button>
          <button
            type="button"
            onClick={() => setTypeFilter('FORNITORE')}
            className={`px-3 py-1 text-xs border ${
              typeFilter === 'FORNITORE'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            F=Fornitori
          </button>
          <button
            type="button"
            onClick={() => setTypeFilter('CLIENTE')}
            className={`px-3 py-1 text-xs border ${
              typeFilter === 'CLIENTE'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            C=Clienti
          </button>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca ragione sociale, P.IVA, SDI..."
            aria-label="Cerca fornitori e clienti"
            className="as400-field text-xs w-56 ml-2"
          />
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
            onClick={openCreate}
            className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
          >
            F6=Nuovo Soggetto
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-[13px]">
          <thead>
            <tr className="text-[#22d3ee] border-b border-[#166534]">
              <th className="py-1.5 pr-2">OPZ</th>
              <th className="py-1.5 px-2">RAGIONE SOCIALE</th>
              <th className="py-1.5 px-2">RUOLO</th>
              <th className="py-1.5 px-2">PARTITA IVA</th>
              <th className="py-1.5 px-2">COD.SDI</th>
              <th className="py-1.5 px-2">PAGAMENTO</th>
              <th className="py-1.5 pl-2 text-right">SALDO APERTO</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {filteredPartners.map((p) => {
              const bal = openBalances.get(p.id) ?? { crediti: 0, debiti: 0, scaduto: 0 };
              const net = bal.crediti - bal.debiti;
              return (
                <tr key={p.id} className="hover:bg-[#09190c]">
                  <td className="py-1.5 pr-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      aria-label={`Modifica ${p.ragioneSociale}`}
                      className="text-[#fde047] hover:underline font-semibold"
                    >
                      2=Mod
                    </button>
                  </td>
                  <td className="py-1.5 px-2">
                    <div className="text-[#f0fdf4] font-medium">{p.ragioneSociale}</div>
                    <div className="text-[11px] text-[#22c55e]">
                      {[p.indirizzo, p.citta, p.provincia].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 text-[#22d3ee] whitespace-nowrap">{p.type}</td>
                  <td className="py-1.5 px-2 text-[#bbf7d0] whitespace-nowrap">{p.partitaIva}</td>
                  <td className="py-1.5 px-2 text-[#fde047] whitespace-nowrap">{p.codiceSdi}</td>
                  <td className="py-1.5 px-2 whitespace-nowrap">{TERMS_SHORT[p.paymentTerms]}</td>
                  <td className="py-1.5 pl-2 text-right font-semibold whitespace-nowrap">
                    <span
                      className={
                        net > 0
                          ? 'text-[#4ade80]'
                          : net < 0
                          ? 'text-[#f87171]'
                          : 'text-[#22c55e]'
                      }
                    >
                      {net > 0 ? `+${formatEuro(net)}` : formatEuro(net)}
                    </span>
                    {bal.scaduto > 0 && (
                      <div className="text-[11px] text-[#f87171]">
                        SCADUTO {formatEuro(bal.scaduto)}
                      </div>
                    )}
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
