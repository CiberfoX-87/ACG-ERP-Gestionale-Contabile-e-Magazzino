import React, { useState, useEffect, useMemo } from 'react';
import type {
  AccountingState,
  BankAccount,
  CompanyProfile,
  CustomizationProfile,
  PaymentMethod,
  PdfLayoutPreset,
  TerminalDensity,
  TerminalTheme,
  VatRate,
} from '../types/accounting';
import type { AdminStatusInfo } from '../hooks/useAs400Client';
import { INITIAL_ACCOUNTING_STATE } from '../data/seedData';
import { generateCourtesyInvoicePdf } from '../utils/pdfEngine';
import { validatePartitaIva, validateCodiceFiscale } from '../utils/italianCompliance';
import type { DocumentPreviewPayload } from '../components/PdfPreviewModal';

interface CustomizationScreenProps {
  state: AccountingState;
  adminStatus: AdminStatusInfo;
  adminUnlocked: boolean;
  onClaimAdminPassword: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onLoginAdmin: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onLogoutAdmin: () => void;
  onChangeAdminPassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateSystemName: (systemName: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCustomization: (
    patch: Partial<CustomizationProfile>
  ) => Promise<{ ok: boolean; error?: string }>;
  onSaveCompany: (
    patch: Partial<CompanyProfile>
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenPreview: (preview: DocumentPreviewPayload) => void;
}

const COLOR_PRESETS = [
  { label: 'Blu Notte / Verde', primary: '#0f172a', accent: '#15803d' },
  { label: 'Blu Reale / Ciano', primary: '#1e3a8a', accent: '#0284c7' },
  { label: 'Antracite / Ambra', primary: '#1f2937', accent: '#b45309' },
  { label: 'Bordeaux / Oro', primary: '#450a0a', accent: '#a16207' },
];

const IBAN_REGEX = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

export const CustomizationScreen: React.FC<CustomizationScreenProps> = ({
  state,
  adminStatus,
  adminUnlocked,
  onClaimAdminPassword,
  onLoginAdmin,
  onLogoutAdmin,
  onChangeAdminPassword,
  onUpdateSystemName,
  onSaveCustomization,
  onSaveCompany,
  onOpenPreview,
}) => {
  const [companyDraft, setCompanyDraft] = useState<CompanyProfile>(state.company);
  const [draft, setDraft] = useState<CustomizationProfile>(state.customization);

  // Admin System Name Security state (ephemeral, never persisted client-side)
  const [systemNameDraft, setSystemNameDraft] = useState<string>(state.customization.systemName);
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminConfirmInput, setAdminConfirmInput] = useState('');
  const [showChangePw, setShowChangePw] = useState(false);
  const [currentPwInput, setCurrentPwInput] = useState('');
  const [newPwInput, setNewPwInput] = useState('');
  const [adminLocalError, setAdminLocalError] = useState('');

  useEffect(() => {
    setCompanyDraft(state.company);
  }, [state.company]);

  useEffect(() => {
    setDraft(state.customization);
    setSystemNameDraft(state.customization.systemName);
  }, [state.customization]);

  const pivaStatus = useMemo(
    () => validatePartitaIva(companyDraft.partitaIva),
    [companyDraft.partitaIva]
  );
  const cfStatus = useMemo(
    () => validateCodiceFiscale(companyDraft.codiceFiscale || companyDraft.partitaIva),
    [companyDraft.codiceFiscale, companyDraft.partitaIva]
  );

  // Multi-bank handlers
  const handleAddBank = () => {
    const newBank: BankAccount = {
      id: `bank-${Date.now()}`,
      bankName: '',
      iban: '',
      bicSwift: '',
      holder: companyDraft.ragioneSociale,
      isDefault: companyDraft.bankAccounts.length === 0,
      active: true,
    };
    setCompanyDraft((prev) => ({
      ...prev,
      bankAccounts: [...prev.bankAccounts, newBank],
    }));
  };

  const handleUpdateBank = (id: string, patch: Partial<BankAccount>) => {
    setCompanyDraft((prev) => {
      const next = prev.bankAccounts.map((b) => (b.id === id ? { ...b, ...patch } : b));
      const def = next.find((b) => b.isDefault) ?? next[0];
      return {
        ...prev,
        bankAccounts: next,
        iban: def?.iban || prev.iban,
      };
    });
  };

  const handleSetDefaultBank = (id: string) => {
    setCompanyDraft((prev) => {
      const next = prev.bankAccounts.map((b) => ({
        ...b,
        isDefault: b.id === id,
        active: b.id === id ? true : b.active,
      }));
      const def = next.find((b) => b.id === id);
      return {
        ...prev,
        bankAccounts: next,
        iban: def?.iban || prev.iban,
      };
    });
  };

  const handleRemoveBank = (id: string) => {
    setCompanyDraft((prev) => {
      const filtered = prev.bankAccounts.filter((b) => b.id !== id);
      if (filtered.length > 0 && !filtered.some((b) => b.isDefault)) {
        filtered[0] = { ...filtered[0], isDefault: true, active: true };
      }
      const def = filtered.find((b) => b.isDefault) ?? filtered[0];
      return {
        ...prev,
        bankAccounts: filtered,
        iban: def?.iban || '',
      };
    });
  };

  // Admin actions
  const handleClaimPassword = async () => {
    setAdminLocalError('');
    if (adminPasswordInput.length < 6) {
      setAdminLocalError('Inserire almeno 6 caratteri per la password amministratore.');
      return;
    }
    if (adminPasswordInput !== adminConfirmInput) {
      setAdminLocalError('Le due password non coincidono.');
      return;
    }
    const res = await onClaimAdminPassword(adminPasswordInput);
    if (res.ok) {
      setAdminPasswordInput('');
      setAdminConfirmInput('');
    }
  };

  const handleLoginAdmin = async () => {
    setAdminLocalError('');
    if (!adminPasswordInput) {
      setAdminLocalError('Inserire la password amministratore.');
      return;
    }
    const res = await onLoginAdmin(adminPasswordInput);
    if (res.ok) {
      setAdminPasswordInput('');
    }
  };

  const handleApplySystemName = async () => {
    setAdminLocalError('');
    await onUpdateSystemName(systemNameDraft);
  };

  const handleChangePassword = async () => {
    setAdminLocalError('');
    if (newPwInput.length < 6) {
      setAdminLocalError('La nuova password deve avere almeno 6 caratteri.');
      return;
    }
    const res = await onChangeAdminPassword(currentPwInput, newPwInput);
    if (res.ok) {
      setCurrentPwInput('');
      setNewPwInput('');
      setShowChangePw(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const companyRes = await onSaveCompany(companyDraft);
    if (!companyRes.ok) return;
    await onSaveCustomization(draft);
  };

  const handleSaveCompanyOnly = async () => {
    await onSaveCompany(companyDraft);
  };

  const handlePreviewSamplePdf = () => {
    const sampleInvoice = state.invoices[0];
    if (!sampleInvoice) return;
    const simulatedState: AccountingState = {
      ...state,
      company: companyDraft,
      customization: draft,
    };
    const pdf = generateCourtesyInvoicePdf(sampleInvoice, simulatedState);
    onOpenPreview({ kind: 'PDF', pdf });
  };

  const handleResetDefaults = async () => {
    const defCust = {
      ...INITIAL_ACCOUNTING_STATE.customization,
      systemName: state.customization.systemName,
    };
    const defComp = INITIAL_ACCOUNTING_STATE.company;
    setCompanyDraft(defComp);
    setDraft(defCust);
    const compRes = await onSaveCompany(defComp);
    if (compRes.ok) {
      await onSaveCustomization(defCust);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#166534] pb-2">
        <div className="text-[#22d3ee] font-semibold">
          CFG700R — MOTORE DI PERSONALIZZAZIONE SISTEMA, DITTA, BANCHE & STAMPE PDF
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePreviewSamplePdf}
            className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
          >
            Anteprima PDF con Modifiche
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-1 border border-[#166534] text-[#4ade80] text-xs hover:bg-[#0d2211]"
          >
            Ripristina Predefiniti
          </button>
        </div>
      </div>

      {/* Section 0A: Admin-Protected System Name */}
      <section className="border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs sm:text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-1.5">
          <span className="text-[#fde047] font-semibold">
            0A. NOME DEL SISTEMA PERSONALIZZABILE (PROTETTO DA PASSWORD AMMINISTRATORE)
          </span>
          <span className="text-[11px] text-[#22d3ee]">
            Sistema attuale: <strong className="text-[#f0fdf4]">{state.customization.systemName}</strong> ·{' '}
            {adminStatus.mode === 'ENV'
              ? 'Gestito da ADMIN_PASSCODE Server'
              : adminStatus.mode === 'CONFIG_FILE'
                ? `Gestito da File (${adminStatus.configFilePath || 'config/admin.config.json'})`
                : adminStatus.mode === 'CLAIMED'
                  ? adminUnlocked
                    ? 'Sessione Admin Sbloccata'
                    : 'Richiede Password Admin'
                  : 'Configurazione Iniziale Richiesta'}
          </span>
        </div>

        {adminStatus.mode === 'UNCLAIMED' && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-[#040a05] border border-[#14532d] p-3">
            <div className="sm:col-span-12 text-[#bbf7d0]">
              Primo avvio: imposta una password di amministrazione (min. 6 caratteri) qui sotto oppure
              compila <code className="text-[#fde047]">{adminStatus.configFilePath || 'config/admin.config.json'}</code> sul server.
            </div>
            <div className="sm:col-span-4 flex flex-col gap-1">
              <label htmlFor="admin-claim-pw" className="text-[#22d3ee]">
                Nuova Password Amministratore:
              </label>
              <input
                id="admin-claim-pw"
                type="password"
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleClaimPassword();
                  }
                }}
                placeholder="Min. 6 caratteri"
                className="as400-field w-full"
              />
            </div>
            <div className="sm:col-span-4 flex flex-col gap-1">
              <label htmlFor="admin-claim-confirm" className="text-[#22d3ee]">
                Conferma Password:
              </label>
              <input
                id="admin-claim-confirm"
                type="password"
                value={adminConfirmInput}
                onChange={(e) => setAdminConfirmInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleClaimPassword();
                  }
                }}
                placeholder="Ripeti password"
                className="as400-field w-full"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="button"
                onClick={handleClaimPassword}
                className="w-full px-3 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
              >
                Imposta Password &amp; Sblocca
              </button>
            </div>
          </div>
        )}

        {adminStatus.configured && !adminUnlocked && (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end bg-[#040a05] border border-[#14532d] p-3">
            {adminStatus.mode === 'CONFIG_FILE' && (
              <div className="sm:col-span-12 text-[11px] text-[#86efac]">
                Password attiva dal file di configurazione dedicato{' '}
                <code className="text-[#fde047]">{adminStatus.configFilePath || 'config/admin.config.json'}</code>.
              </div>
            )}
            <div className="sm:col-span-8 flex flex-col gap-1">
              <label htmlFor="admin-login-pw" className="text-[#22d3ee]">
                Inserisci Password Amministratore per rinominare il sistema (es. invece di IBM i5/AS400):
              </label>
              <input
                id="admin-login-pw"
                type="password"
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleLoginAdmin();
                  }
                }}
                placeholder="Password amministratore..."
                className="as400-field w-full"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="button"
                onClick={handleLoginAdmin}
                className="w-full px-3 py-1.5 bg-[#14532d] border border-[#fde047] text-[#fde047] font-semibold hover:bg-[#166534]"
              >
                Sblocca Controllo Sistema
              </button>
            </div>
          </div>
        )}

        {adminUnlocked && (
          <div className="space-y-3 bg-[#040a05] border border-[#22c55e] p-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6 flex flex-col gap-1">
                <label htmlFor="cfg-sysname" className="text-[#22d3ee]">
                  Nome del Sistema Personalizzato (mostrato nell&apos;intestazione terminale):
                </label>
                <input
                  id="cfg-sysname"
                  type="text"
                  maxLength={40}
                  value={systemNameDraft}
                  onChange={(e) => setSystemNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplySystemName();
                    }
                  }}
                  placeholder="Es. GESTIONALE ROSSI ERP"
                  className="as400-field w-full font-semibold"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="button"
                  onClick={handleApplySystemName}
                  className="w-full px-3 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
                >
                  Applica Nome Sistema
                </button>
              </div>
              <div className="sm:col-span-3 flex gap-2">
                {adminStatus.mode === 'CLAIMED' && (
                  <button
                    type="button"
                    onClick={() => setShowChangePw((v) => !v)}
                    className="flex-1 px-2.5 py-1.5 border border-[#22d3ee] text-[#22d3ee] text-xs hover:bg-[#0d2211]"
                  >
                    {showChangePw ? 'Chiudi Password' : 'Cambia Password'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogoutAdmin}
                  className="flex-1 px-2.5 py-1.5 border border-[#fde047] text-[#fde047] text-xs hover:bg-[#0d2211]"
                >
                  Blocca
                </button>
              </div>
            </div>

            {showChangePw && adminStatus.mode === 'CLAIMED' && (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-2 border-t border-[#14532d]">
                <div className="sm:col-span-4 flex flex-col gap-1">
                  <label htmlFor="admin-cur-pw" className="text-[#22d3ee]">
                    Password Attuale:
                  </label>
                  <input
                    id="admin-cur-pw"
                    type="password"
                    value={currentPwInput}
                    onChange={(e) => setCurrentPwInput(e.target.value)}
                    className="as400-field w-full"
                  />
                </div>
                <div className="sm:col-span-4 flex flex-col gap-1">
                  <label htmlFor="admin-new-pw" className="text-[#22d3ee]">
                    Nuova Password (min 6):
                  </label>
                  <input
                    id="admin-new-pw"
                    type="password"
                    value={newPwInput}
                    onChange={(e) => setNewPwInput(e.target.value)}
                    className="as400-field w-full"
                  />
                </div>
                <div className="sm:col-span-4">
                  <button
                    type="button"
                    onClick={handleChangePassword}
                    className="w-full px-3 py-1.5 border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#14532d]"
                  >
                    Aggiorna Password Admin
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {adminLocalError && (
          <div className="text-xs text-[#f87171] font-semibold">{adminLocalError}</div>
        )}
      </section>

      {/* Section 0B: Company Master Data (Partita IVA & Ragione Sociale) */}
      <section className="border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs sm:text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-1.5">
          <span className="text-[#fde047] font-semibold">
            0B. IDENTITÀ AZIENDA EMITTENTE (PARTITA IVA, RAGIONE SOCIALE &amp; DATI FISCALI)
          </span>
          <button
            type="button"
            onClick={handleSaveCompanyOnly}
            className="px-2.5 py-0.5 border border-[#4ade80] text-[#dcfce7] text-xs font-semibold hover:bg-[#14532d]"
          >
            Salva Anagrafica Ditta e Banche
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="sm:col-span-2 flex flex-col gap-1">
            <label htmlFor="cfg-comp-rag" className="text-[#22d3ee]">
              Ragione Sociale (Intestazione Terminale, XML FatturaPA &amp; PDF):
            </label>
            <input
              id="cfg-comp-rag"
              type="text"
              value={companyDraft.ragioneSociale}
              onChange={(e) =>
                setCompanyDraft({ ...companyDraft, ragioneSociale: e.target.value })
              }
              placeholder="Es. Officine Meccaniche Rossi S.r.l."
              className="as400-field w-full"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="cfg-comp-piva" className="text-[#22d3ee] flex items-center justify-between">
              <span>Partita IVA (11 cifre):</span>
              <span className={pivaStatus.valid ? 'text-[#4ade80] text-[11px]' : 'text-[#f87171] text-[11px]'}>
                {pivaStatus.valid ? 'CHECK OK' : 'NON VALIDA'}
              </span>
            </label>
            <input
              id="cfg-comp-piva"
              type="text"
              maxLength={11}
              value={companyDraft.partitaIva}
              onChange={(e) =>
                setCompanyDraft({ ...companyDraft, partitaIva: e.target.value })
              }
              placeholder="04582910156"
              className="as400-field w-full font-semibold"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="cfg-comp-cf" className="text-[#22d3ee] flex items-center justify-between">
              <span>Codice Fiscale Ditta:</span>
              <span className={cfStatus.valid ? 'text-[#4ade80] text-[11px]' : 'text-[#f87171] text-[11px]'}>
                {cfStatus.valid ? 'VALIDE' : 'ERRORE'}
              </span>
            </label>
            <input
              id="cfg-comp-cf"
              type="text"
              maxLength={16}
              value={companyDraft.codiceFiscale}
              onChange={(e) =>
                setCompanyDraft({ ...companyDraft, codiceFiscale: e.target.value })
              }
              className="as400-field w-full uppercase"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="cfg-comp-rea" className="text-[#22d3ee]">
              Numero REA / CCIAA:
            </label>
            <input
              id="cfg-comp-rea"
              type="text"
              value={companyDraft.rea}
              onChange={(e) => setCompanyDraft({ ...companyDraft, rea: e.target.value })}
              placeholder="MI-2048192"
              className="as400-field w-full uppercase"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="cfg-comp-liq" className="text-[#22d3ee]">
              Liquidazione IVA:
            </label>
            <select
              id="cfg-comp-liq"
              value={companyDraft.liquidazioneIva}
              onChange={(e) =>
                setCompanyDraft({
                  ...companyDraft,
                  liquidazioneIva: e.target.value as CompanyProfile['liquidazioneIva'],
                })
              }
              className="as400-select w-full"
            >
              <option value="MENSILE">MENSILE (Mod. F24 entro il 16)</option>
              <option value="TRIMESTRALE">TRIMESTRALE (Art. 7 DPR 542/99)</option>
            </select>
          </div>

          <div className="sm:col-span-2 flex flex-col gap-1">
            <label htmlFor="cfg-comp-addr" className="text-[#22d3ee]">
              Sede Legale Completa:
            </label>
            <input
              id="cfg-comp-addr"
              type="text"
              value={companyDraft.indirizzo}
              onChange={(e) => setCompanyDraft({ ...companyDraft, indirizzo: e.target.value })}
              className="as400-field w-full"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="cfg-comp-reg" className="text-[#22d3ee]">
              Regime Contabile:
            </label>
            <input
              id="cfg-comp-reg"
              type="text"
              value={companyDraft.regimeContabile}
              onChange={(e) =>
                setCompanyDraft({ ...companyDraft, regimeContabile: e.target.value })
              }
              className="as400-field w-full"
            />
          </div>

          <div className="sm:col-span-3 flex flex-col gap-1">
            <label htmlFor="cfg-comp-ateco" className="text-[#22d3ee]">
              Codice ATECO:
            </label>
            <input
              id="cfg-comp-ateco"
              type="text"
              value={companyDraft.codiceAteco}
              onChange={(e) =>
                setCompanyDraft({ ...companyDraft, codiceAteco: e.target.value })
              }
              className="as400-field w-full"
            />
          </div>
        </div>
      </section>

      {/* Section 0C: Multi-Bank Accounts */}
      <section className="border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs sm:text-[13px]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-1.5">
          <span className="text-[#fde047] font-semibold">
            0C. BANCHE D&apos;APPOGGIO AZIENDALI (MULTI-IBAN PER FATTUREPA, CORTESIA PDF &amp; SCADENZARIO)
          </span>
          <button
            type="button"
            onClick={handleAddBank}
            className="px-2.5 py-0.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
          >
            + Aggiungi Banca d&apos;Appoggio
          </button>
        </div>

        {companyDraft.bankAccounts.length === 0 ? (
          <div className="text-xs text-[#facc15]">
            Nessuna banca d&apos;appoggio configurata. Cliccare su &ldquo;+ Aggiungi Banca d&apos;Appoggio&rdquo;.
          </div>
        ) : (
          <div className="space-y-2.5">
            {companyDraft.bankAccounts.map((bank, idx) => {
              const cleanIban = bank.iban.trim().replace(/\s+/g, '').toUpperCase();
              const ibanValid = IBAN_REGEX.test(cleanIban);
              return (
                <div
                  key={bank.id}
                  className={`border p-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end ${
                    bank.isDefault
                      ? 'border-[#4ade80] bg-[#07190c]'
                      : 'border-[#14532d] bg-[#040a05]'
                  }`}
                >
                  <div className="md:col-span-4 flex flex-col gap-1">
                    <label htmlFor={`bank-name-${idx}`} className="text-[#22d3ee] text-xs">
                      Istituto Bancario / Filiale #{idx + 1}:
                    </label>
                    <input
                      id={`bank-name-${idx}`}
                      type="text"
                      value={bank.bankName}
                      onChange={(e) => handleUpdateBank(bank.id, { bankName: e.target.value })}
                      placeholder="Es. Banco BPM S.p.A."
                      className="as400-field w-full"
                    />
                  </div>

                  <div className="md:col-span-4 flex flex-col gap-1">
                    <label
                      htmlFor={`bank-iban-${idx}`}
                      className="text-[#22d3ee] text-xs flex items-center justify-between"
                    >
                      <span>IBAN:</span>
                      <span className={ibanValid ? 'text-[#4ade80] text-[10px]' : 'text-[#f87171] text-[10px]'}>
                        {ibanValid ? 'IBAN OK' : 'FORMATO ERRATO'}
                      </span>
                    </label>
                    <input
                      id={`bank-iban-${idx}`}
                      type="text"
                      value={bank.iban}
                      onChange={(e) => handleUpdateBank(bank.id, { iban: e.target.value })}
                      placeholder="IT60X0306920700100000019283"
                      className="as400-field w-full uppercase font-mono"
                    />
                  </div>

                  <div className="md:col-span-2 flex flex-col gap-1">
                    <label htmlFor={`bank-bic-${idx}`} className="text-[#22d3ee] text-xs">
                      BIC / SWIFT:
                    </label>
                    <input
                      id={`bank-bic-${idx}`}
                      type="text"
                      value={bank.bicSwift ?? ''}
                      onChange={(e) => handleUpdateBank(bank.id, { bicSwift: e.target.value })}
                      placeholder="BCITITMM"
                      className="as400-field w-full uppercase font-mono"
                    />
                  </div>

                  <div className="md:col-span-2 flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSetDefaultBank(bank.id)}
                      className={`px-2 py-1 text-[11px] border font-semibold ${
                        bank.isDefault
                          ? 'border-[#4ade80] bg-[#14532d] text-[#f0fdf4]'
                          : 'border-[#166534] text-[#fde047] hover:bg-[#0d2211]'
                      }`}
                    >
                      {bank.isDefault ? 'Predefinita' : 'Imposta Default'}
                    </button>
                    <button
                      type="button"
                      disabled={companyDraft.bankAccounts.length <= 1}
                      onClick={() => handleRemoveBank(bank.id)}
                      className="px-2 py-1 text-[11px] border border-[#dc2626] text-[#f87171] hover:bg-[#2a0a0a] disabled:opacity-30"
                    >
                      Rimuovi
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs sm:text-[13px]">
        {/* Section 1: Terminal & PDL Settings */}
        <section className="lg:col-span-5 border border-[#166534] bg-[#050d07] p-4 space-y-3">
          <div className="text-[#fde047] font-semibold border-b border-[#14532d] pb-1.5">
            1. TERMINALE 5250 &amp; IDENTITÀ PDL
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-theme" className="text-[#22d3ee]">
                Tema Fosforo CRT:
              </label>
              <select
                id="cfg-theme"
                value={draft.terminalTheme}
                onChange={(e) =>
                  setDraft({ ...draft, terminalTheme: e.target.value as TerminalTheme })
                }
                className="as400-select w-56"
              >
                <option value="VERDE_P39">VERDE P39 (IBM 5250 Classico)</option>
                <option value="AMBRA_P3">AMBRA P3 (CRT Ambra Caldo)</option>
                <option value="CIANO_ICE">CIANO ICE (Terminale 3270 Blu)</option>
                <option value="ALTO_CONTRASTO">ALTO CONTRASTO (Accessibile)</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-density" className="text-[#22d3ee]">
                Densità Schermo:
              </label>
              <select
                id="cfg-density"
                value={draft.terminalDensity}
                onChange={(e) =>
                  setDraft({ ...draft, terminalDensity: e.target.value as TerminalDensity })
                }
                className="as400-select w-56"
              >
                <option value="COMPACT">COMPATTA (Alta densità righe)</option>
                <option value="STANDARD">STANDARD (24x80 bilanciata)</option>
                <option value="CONFORTEVOLE">CONFORTEVOLE (Spaziatura ampia)</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-ws" className="text-[#22d3ee]">
                ID Dispositivo PDL:
              </label>
              <input
                id="cfg-ws"
                type="text"
                value={draft.workstationId}
                onChange={(e) => setDraft({ ...draft, workstationId: e.target.value })}
                className="as400-field w-56 uppercase"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-user" className="text-[#22d3ee]">
                Utente Operatore:
              </label>
              <input
                id="cfg-user"
                type="text"
                value={draft.operatorUser}
                onChange={(e) => setDraft({ ...draft, operatorUser: e.target.value })}
                className="as400-field w-56 uppercase"
              />
            </div>
          </div>

          <div className="text-[#fde047] font-semibold border-b border-[#14532d] pb-1.5 pt-3">
            3. NUMERAZIONI &amp; REGOLE FISCALI
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-inv-p" className="text-[#22d3ee]">
                Prefisso Fatture SDI:
              </label>
              <input
                id="cfg-inv-p"
                type="text"
                value={draft.invoicePrefix}
                onChange={(e) => setDraft({ ...draft, invoicePrefix: e.target.value })}
                className="as400-field w-44"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-ddt-p" className="text-[#22d3ee]">
                Prefisso DDT:
              </label>
              <input
                id="cfg-ddt-p"
                type="text"
                value={draft.ddtPrefix}
                onChange={(e) => setDraft({ ...draft, ddtPrefix: e.target.value })}
                className="as400-field w-44"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-rc-p" className="text-[#22d3ee]">
                Prefisso Reverse Charge:
              </label>
              <input
                id="cfg-rc-p"
                type="text"
                value={draft.reverseChargePrefix}
                onChange={(e) => setDraft({ ...draft, reverseChargePrefix: e.target.value })}
                className="as400-field w-44"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-vat" className="text-[#22d3ee]">
                IVA Predefinita:
              </label>
              <select
                id="cfg-vat"
                value={draft.defaultVatRate}
                onChange={(e) =>
                  setDraft({ ...draft, defaultVatRate: Number(e.target.value) as VatRate })
                }
                className="as400-select w-44"
              >
                <option value={22}>22% Ordinaria</option>
                <option value={10}>10% Ridotta</option>
                <option value={4}>4% Minima</option>
                <option value={0}>0% Esente</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-pm" className="text-[#22d3ee]">
                Pagamento Default:
              </label>
              <select
                id="cfg-pm"
                value={draft.defaultPaymentMethod}
                onChange={(e) =>
                  setDraft({ ...draft, defaultPaymentMethod: e.target.value as PaymentMethod })
                }
                className="as400-select w-44"
              >
                <option value="BONIFICO_SEPA">BONIFICO SEPA</option>
                <option value="RIBA">RI.BA.</option>
                <option value="CARTA_AZIENDALE">CARTA AZIENDALE</option>
                <option value="CONTANTI">CONTANTI</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={draft.enableAutoSdiValidation}
                onChange={(e) =>
                  setDraft({ ...draft, enableAutoSdiValidation: e.target.checked })
                }
              />
              <span>Controllo automatico FatturaPA SDI al salvataggio</span>
            </label>
          </div>
        </section>

        {/* Section 2: PDF Template & Print Engine */}
        <section className="lg:col-span-7 border border-[#166534] bg-[#050d07] p-4 space-y-3">
          <div className="text-[#fde047] font-semibold border-b border-[#14532d] pb-1.5">
            2. TEMPLATE STAMPE PDF (FATTURE DI CORTESIA, DDT &amp; STAMPE CONTABILI)
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-layout" className="text-[#22d3ee] shrink-0">
                Stile Layout PDF:
              </label>
              <select
                id="cfg-layout"
                value={draft.pdfLayout}
                onChange={(e) =>
                  setDraft({ ...draft, pdfLayout: e.target.value as PdfLayoutPreset })
                }
                className="as400-select w-full"
              >
                <option value="CLASSICO_FORMALE">CLASSICO FORMALE (Riquadri)</option>
                <option value="MODERNO_INDUSTRIALE">MODERNO INDUSTRIALE (Banner)</option>
                <option value="MINIMALE_COMPATTO">MINIMALE COMPATTO (Tecnico)</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-font" className="text-[#22d3ee] shrink-0">
                Font &amp; Formato:
              </label>
              <select
                id="cfg-font"
                value={draft.pdfFontFamily}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    pdfFontFamily: e.target.value as CustomizationProfile['pdfFontFamily'],
                  })
                }
                className="as400-select w-32"
              >
                <option value="helvetica">Helvetica</option>
                <option value="times">Times Serif</option>
                <option value="courier">Courier Mono</option>
              </select>
              <select
                aria-label="Formato pagina PDF"
                value={draft.pdfPageFormat}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    pdfPageFormat: e.target.value as CustomizationProfile['pdfPageFormat'],
                  })
                }
                className="as400-select w-24"
              >
                <option value="a4">A4</option>
                <option value="letter">Letter</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-mono" className="text-[#22d3ee] shrink-0">
                Monogramma Logo:
              </label>
              <input
                id="cfg-mono"
                type="text"
                maxLength={5}
                value={draft.companyMonogram}
                onChange={(e) => setDraft({ ...draft, companyMonogram: e.target.value })}
                className="as400-field w-full uppercase"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="cfg-off" className="text-[#22d3ee] shrink-0">
                Resp. Amm.vo:
              </label>
              <input
                id="cfg-off"
                type="text"
                value={draft.administrativeOfficer}
                onChange={(e) => setDraft({ ...draft, administrativeOfficer: e.target.value })}
                className="as400-field w-full"
              />
            </div>

            <div className="flex items-center justify-between gap-2 sm:col-span-2">
              <label htmlFor="cfg-tag" className="text-[#22d3ee] shrink-0">
                Sottotitolo / Motto Aziendale:
              </label>
              <input
                id="cfg-tag"
                type="text"
                value={draft.companyTagline}
                onChange={(e) => setDraft({ ...draft, companyTagline: e.target.value })}
                className="as400-field w-full"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#14532d] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label htmlFor="cfg-c1" className="text-[#22d3ee]">
                Colore Primario:
              </label>
              <input
                id="cfg-c1"
                type="color"
                value={draft.pdfPrimaryColor}
                onChange={(e) => setDraft({ ...draft, pdfPrimaryColor: e.target.value })}
                className="h-6 w-10 bg-transparent border border-[#166534] cursor-pointer"
              />
              <label htmlFor="cfg-c2" className="text-[#22d3ee]">
                Accento:
              </label>
              <input
                id="cfg-c2"
                type="color"
                value={draft.pdfAccentColor}
                onChange={(e) => setDraft({ ...draft, pdfAccentColor: e.target.value })}
                className="h-6 w-10 bg-transparent border border-[#166534] cursor-pointer"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, pdfPrimaryColor: p.primary, pdfAccentColor: p.accent })
                  }
                  className="px-2 py-0.5 text-[11px] border border-[#166534] text-[#bbf7d0] hover:border-[#fde047]"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#14532d] text-xs">
            <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.courtesyWatermark}
                onChange={(e) => setDraft({ ...draft, courtesyWatermark: e.target.checked })}
              />
              <span>Filigrana &ldquo;COPIA DI CORTESIA&rdquo;</span>
            </label>
            <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showPaymentBox}
                onChange={(e) => setDraft({ ...draft, showPaymentBox: e.target.checked })}
              />
              <span>Riquadro IBAN / Scadenze su Fattura</span>
            </label>
            <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showSdiMetadata}
                onChange={(e) => setDraft({ ...draft, showSdiMetadata: e.target.checked })}
              />
              <span>Mostra Identificativo SDI su Cortesia</span>
            </label>
            <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showPricesOnDdt}
                onChange={(e) => setDraft({ ...draft, showPricesOnDdt: e.target.checked })}
              />
              <span>Includi prezzi e totali nei PDF DDT</span>
            </label>
            <label className="flex items-center gap-2 text-[#4ade80] cursor-pointer sm:col-span-2">
              <input
                type="checkbox"
                checked={draft.showAuditSignature}
                onChange={(e) => setDraft({ ...draft, showAuditSignature: e.target.checked })}
              />
              <span>Stampa firma responsabile amministrativo sulle stampe contabili</span>
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#14532d]">
            <div>
              <label htmlFor="cfg-fn-inv" className="text-[#22d3ee] block mb-1">
                Piè di pagina Fattura di Cortesia:
              </label>
              <input
                id="cfg-fn-inv"
                type="text"
                value={draft.invoiceFooterNote}
                onChange={(e) => setDraft({ ...draft, invoiceFooterNote: e.target.value })}
                className="as400-field w-full"
              />
            </div>
            <div>
              <label htmlFor="cfg-fn-ddt" className="text-[#22d3ee] block mb-1">
                Piè di pagina Documento di Trasporto (DDT):
              </label>
              <input
                id="cfg-fn-ddt"
                type="text"
                value={draft.ddtFooterNote}
                onChange={(e) => setDraft({ ...draft, ddtFooterNote: e.target.value })}
                className="as400-field w-full"
              />
            </div>
          </div>

          <div className="border border-[#166534] bg-[#040805] p-3">
            <div className="text-[11px] text-[#22c55e] mb-2">
              ANTEPRIMA INTESTAZIONE PDF ({draft.pdfLayout} · {draft.pdfPageFormat.toUpperCase()} · {draft.pdfFontFamily})
            </div>
            <div
              className="bg-white text-slate-900 p-3 flex items-center justify-between border-t-4"
              style={{ borderTopColor: draft.pdfPrimaryColor }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 flex items-center justify-center text-white font-bold text-xs"
                  style={{ backgroundColor: draft.pdfAccentColor }}
                >
                  {draft.companyMonogram || 'OMR'}
                </div>
                <div>
                  <div className="font-bold text-xs" style={{ color: draft.pdfPrimaryColor }}>
                    {companyDraft.ragioneSociale || 'Ragione Sociale Ditta'}
                  </div>
                  <div className="text-[10px] text-slate-600">
                    P.IVA {companyDraft.partitaIva || 'N/D'} · {draft.companyTagline}
                  </div>
                </div>
              </div>
              <div
                className="px-2 py-1 text-[10px] font-bold text-white"
                style={{ backgroundColor: draft.pdfPrimaryColor }}
              >
                FATTURA DI CORTESIA
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
        >
          F10=Salva Ditta, Banche e Personalizzazione su Server
        </button>
      </div>
    </form>
  );
};
