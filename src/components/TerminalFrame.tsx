import React, { useState, useEffect } from 'react';
import type { CompanyProfile, CustomizationProfile } from '../types/accounting';
import type { ErpSessionInfo, TerminalMessage } from '../hooks/useErpClient';
import { REFERENCE_TODAY } from '../data/seedData';
import { formatItalianDate } from '../utils/italianCompliance';

export interface FunctionKeyDef {
  key: string; // es. 'F3', 'F5', 'F6', 'F10', 'F12'
  label: string; // es. 'F3=Esci'
  onClick: () => void;
}

interface TerminalFrameProps {
  programId: string;
  screenTitle: string;
  company: CompanyProfile;
  customization?: CustomizationProfile;
  session: ErpSessionInfo;
  busy: boolean;
  message: TerminalMessage;
  functionKeys: FunctionKeyDef[];
  onCommandSubmit?: (cmd: string) => void;
  commandPlaceholder?: string;
  disableGlobalKeys?: boolean;
  children: React.ReactNode;
}

export const TerminalFrame: React.FC<TerminalFrameProps> = ({
  programId,
  screenTitle,
  company,
  customization,
  session,
  busy,
  message,
  functionKeys,
  onCommandSubmit,
  commandPlaceholder = 'Opzione (1-17) o comando (WRKPNT, WRKMAG, WRKCFG, WRKLOG, WRKMAIL, WRKREST, SIMAUTO, NIS2, GDPR, PQC, GO MAIN)...',
  disableGlobalKeys = false,
  children,
}) => {
  const [commandInput, setCommandInput] = useState('');

  useEffect(() => {
    if (disableGlobalKeys) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const f12 = functionKeys.find((f) => f.key === 'F12');
        const f3 = functionKeys.find((f) => f.key === 'F3');
        const target = f12 ?? f3;
        if (target) {
          e.preventDefault();
          target.onClick();
        }
        return;
      }
      const match = functionKeys.find((f) => f.key === e.key);
      if (match) {
        e.preventDefault();
        match.onClick();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [functionKeys, disableGlobalKeys]);

  const handleCmdForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCommandSubmit || !commandInput.trim()) return;
    onCommandSubmit(commandInput.trim());
    setCommandInput('');
  };

  return (
    <div
      data-theme={customization?.terminalTheme ?? 'VERDE_P39'}
      data-density={customization?.terminalDensity ?? 'STANDARD'}
      className="erp-terminal-root min-h-screen bg-[#020503] p-2 sm:p-4 flex flex-col items-center justify-start"
    >
      <div className="w-full max-w-[1380px] min-h-[calc(100vh-2rem)] bg-[#040a05] border border-[#166534] flex flex-col justify-between text-[13px] sm:text-sm leading-snug">
        {/* RIGHE 1 E 2: INTESTAZIONE SISTEMA TERMINALE */}
        <header className="px-4 py-2.5 border-b border-[#166534] bg-[#050d07]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#22d3ee] font-semibold tracking-wide">
              {programId}
            </span>
            <h1 className="text-[#f0fdf4] font-bold tracking-wide text-center uppercase">
              {screenTitle}
            </h1>
            <span className="text-[#4ade80]">
              SISTEMA: {session.systemName} · {formatItalianDate(REFERENCE_TODAY)}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#22c55e]">
            <span>
              Ditta: <strong className="text-[#bbf7d0]">{company.ragioneSociale}</strong> · P.IVA{' '}
              {company.partitaIva}
            </span>
            <span>
              Utente: {session.user} · Dispositivo: {session.workstation} · Sottosist:{' '}
              {session.subsystem} {busy ? '· [ATTESA SERVER...]' : '· [CLIENT/SERVER CONNESSO]'}
            </span>
          </div>
        </header>

        {/* CORPO PRINCIPALE SCHERMATA TERMINALE */}
        <main className="flex-1 p-4 overflow-x-auto">{children}</main>

        {/* RIGHE 22-24: LINEA COMANDI + TASTI FUNZIONE + RIGA MESSAGGI */}
        <footer className="border-t border-[#166534] bg-[#050d07] px-4 py-2.5 space-y-2">
          {onCommandSubmit && (
            <form onSubmit={handleCmdForm} className="flex flex-wrap items-center gap-2">
              <label htmlFor="erp-cmd-input" className="text-[#22d3ee] font-semibold shrink-0">
                Selezione o comando ===&gt;
              </label>
              <input
                id="erp-cmd-input"
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder={commandPlaceholder}
                aria-label="Linea di comando terminale"
                className="erp-field flex-1 min-w-[240px] text-sm uppercase placeholder:normal-case placeholder:text-[#166534]"
              />
              <button
                type="submit"
                className="px-3 py-1 text-xs font-semibold border border-[#22c55e] text-[#dcfce7] hover:bg-[#14532d] transition-colors whitespace-nowrap"
              >
                INVIO
              </button>
            </form>
          )}

          {/* RIGA 23: TASTI FUNZIONE */}
          <nav aria-label="Tasti funzione terminale" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1">
            {functionKeys.map((fk) => (
              <button
                key={fk.key + fk.label}
                type="button"
                onClick={fk.onClick}
                className="text-xs sm:text-[13px] font-semibold text-[#22d3ee] hover:text-[#fde047] hover:underline focus-visible:outline-1 focus-visible:outline-[#fde047] whitespace-nowrap py-0.5"
              >
                {fk.label}
              </button>
            ))}
          </nav>

          {/* RIGA 24: RIGA MESSAGGI DI STATO */}
          <div
            role="status"
            aria-live="polite"
            className={`px-2.5 py-1 text-xs font-semibold ${
              message.type === 'error'
                ? 'erp-reverse-error'
                : message.type === 'ok'
                ? 'text-[#f0fdf4] bg-[#0c2612] border border-[#166534]'
                : 'text-[#22d3ee]'
            }`}
          >
            {message.text}
          </div>
        </footer>
      </div>
    </div>
  );
};
