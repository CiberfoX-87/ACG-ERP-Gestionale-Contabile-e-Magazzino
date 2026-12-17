import React from 'react';
import type { FunctionKeyDef } from './TerminalFrame';

interface FunctionKeyHelpModalProps {
  open: boolean;
  programId: string;
  screenTitle: string;
  activeKeys: FunctionKeyDef[];
  onClose: () => void;
}

const GLOBAL_FKEYS: { key: string; description: string }[] = [
  { key: 'F1', description: 'Guida contestuale, mappa tasti funzione e comandi rapidi' },
  { key: 'F2', description: 'Console Log Applicativo & Amministratore di Sistema (WRKLOG)' },
  { key: 'F3', description: 'Ritorna al Menu Principale (ACG000M)' },
  { key: 'F4', description: 'Configurazione Email SMTP / OAuth2 & Invio Avvisi (WRKMAIL)' },
  { key: 'F5', description: 'Sincronizza e aggiorna gli archivi dal server' },
  { key: 'F6', description: 'Nuovo inserimento nella schermata attiva (Scrittura / Articolo / Soggetto / Fattura)' },
  { key: 'F7', description: 'Integrazione REST API Esterna Prezzi & Codici Articoli (WRKREST)' },
  { key: 'F8', description: 'Scanner Ottico Barcode EAN-13 / SKU (Consultazione, Carico, Scarico)' },
  { key: 'F9', description: 'Simulazione Azienda Autoricambi Italia (SIMAUTO)' },
  { key: 'F10', description: 'Conferma / Registra azione primaria o apri Console NIS2 / GDPR / PQC' },
  { key: 'F11', description: 'Motore di Personalizzazione Ditta, Banche, Terminale & PDF (WRKCFG)' },
  { key: 'F12 / ESC', description: 'Annulla operazione o torna alla schermata precedente' },
];

export const FunctionKeyHelpModal: React.FC<FunctionKeyHelpModalProps> = ({
  open,
  programId,
  screenTitle,
  activeKeys,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guida Tasti Funzione ACG ERP"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl bg-[#040a05] border-2 border-[#22d3ee] text-[#4ade80] font-mono text-xs sm:text-sm shadow-2xl">
        <div className="px-4 py-2.5 border-b border-[#166534] bg-[#050d07] flex items-center justify-between gap-2">
          <div>
            <span className="text-[#22d3ee] font-bold">F1=AIUTO SISTEMA</span> ·{' '}
            <span className="text-[#f0fdf4] font-semibold">
              {programId} — {screenTitle}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-0.5 border border-[#f87171] text-[#f87171] hover:bg-[#450a0a] text-xs font-semibold"
          >
            ESC / Chiudi
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
          <div>
            <div className="text-[#fde047] font-semibold mb-2">
              Tasti attivi nella schermata corrente ({programId}):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-[#050d07] border border-[#166534] p-2.5">
              {activeKeys.map((fk) => (
                <div key={fk.key + fk.label} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#22d3ee] font-semibold">{fk.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      fk.onClick();
                    }}
                    className="px-2 py-0.5 border border-[#166534] text-[#bbf7d0] hover:border-[#fde047]"
                  >
                    Esegui
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[#22d3ee] font-semibold mb-2">
              Mappa completa Tasti Funzione (F1–F12) & Comandi Terminale:
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#166534] text-[#22d3ee]">
                  <th className="py-1 pr-3 w-28">TASTO</th>
                  <th className="py-1">FUNZIONE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0f2915]">
                {GLOBAL_FKEYS.map((row) => (
                  <tr key={row.key}>
                    <td className="py-1.5 pr-3 text-[#fde047] font-bold">{row.key}</td>
                    <td className="py-1.5 text-[#dcfce7]">{row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#166534] pt-3 text-xs text-[#22c55e]">
            Comandi rapidi digitabili nella riga <code>===&gt;</code>: <code>1–4</code> (contestuali al sottomenu),{' '}
            <code>GO CONTAB</code>, <code>GO MAGAZ</code>, <code>GO INTEG</code>, <code>GO SISTEM</code>,{' '}
            <code>WRKPNT</code>, <code>WRKMAG</code>, <code>WRKSDI</code>, <code>WRKDDT</code>,{' '}
            <code>WRKCFG</code>, <code>CPYFRMIMPF</code>, <code>WRKLOG</code>, <code>WRKMAIL</code>,{' '}
            <code>WRKREST</code>, <code>SIMAUTO</code>, <code>NIS2</code>, <code>GDPR</code>,{' '}
            <code>PQC</code>, <code>BARCODE</code>, <code>GO MAIN</code>.
          </div>
        </div>
      </div>
    </div>
  );
};
