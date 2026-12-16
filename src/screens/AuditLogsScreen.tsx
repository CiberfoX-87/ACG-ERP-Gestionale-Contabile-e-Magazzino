import React, { useState, useEffect, useCallback } from 'react';
import type {
  AuditLogEntry,
  LogChainVerification,
  LogSeverity,
  LogStream,
} from '../types/accounting';
import type { AdminStatusInfo } from '../hooks/useErpClient';

interface AuditLogsScreenProps {
  adminUnlocked: boolean;
  adminStatus: AdminStatusInfo;
  onLoginAdmin: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onFetchLogs: (params: {
    stream: LogStream | 'ALL';
    severity?: LogSeverity | 'ALL';
    search?: string;
  }) => Promise<{
    ok: boolean;
    entries?: AuditLogEntry[];
    verification?: LogChainVerification;
    error?: string;
  }>;
}

export const AuditLogsScreen: React.FC<AuditLogsScreenProps> = ({
  adminUnlocked,
  adminStatus,
  onLoginAdmin,
  onFetchLogs,
}) => {
  const [stream, setStream] = useState<LogStream | 'ALL'>('APP');
  const [severity, setSeverity] = useState<LogSeverity | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [verification, setVerification] = useState<LogChainVerification | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [adminPass, setAdminPass] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const res = await onFetchLogs({ stream, severity, search });
    if (res.ok) {
      setEntries(res.entries ?? []);
      setVerification(res.verification ?? null);
    } else {
      setErrorMsg(res.error ?? 'Impossibile caricare i log dal server.');
    }
    setLoading(false);
  }, [stream, severity, search, onFetchLogs]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleUnlockAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPass.trim()) return;
    const res = await onLoginAdmin(adminPass);
    if (res.ok) {
      setAdminPass('');
      loadLogs();
    } else {
      setErrorMsg(res.error ?? 'Password amministratore non valida.');
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      stream,
      verification,
      count: entries.length,
      entries,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `acg-audit-${stream.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const requiresAdmin = stream === 'SYS_ADMIN' || stream === 'ALL';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#166534] pb-2">
        <div className="text-[#22d3ee] font-semibold">
          LOG850R — REGISTRI AUDIT APPLICATIVO & AMMINISTRATORI DI SISTEMA (CATENA SHA3-512)
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {verification && (
            <span
              className={`px-2.5 py-1 border font-semibold ${
                verification.valid
                  ? 'border-[#4ade80] bg-[#0c2612] text-[#4ade80]'
                  : 'border-[#f87171] bg-[#450a0a] text-[#f87171]'
              }`}
            >
              {verification.valid
                ? `INTEGRITÀ SHA3-512 OK (${verification.checkedEntries} eventi)`
                : `ANOMALIA INTEGRITÀ: ${verification.reason}`}
            </span>
          )}
          <button
            type="button"
            onClick={loadLogs}
            className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
          >
            Verifica & Aggiorna
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={entries.length === 0}
            className="px-3 py-1 border border-[#fde047] text-[#fde047] hover:bg-[#0d2211] disabled:opacity-40"
          >
            Esporta JSON
          </button>
        </div>
      </div>

      {/* Stream Tabs & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#050d07] border border-[#166534] p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStream('APP')}
            className={`px-3 py-1 border ${
              stream === 'APP'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            1=Log Applicativo (APP)
          </button>
          <button
            type="button"
            onClick={() => setStream('SYS_ADMIN')}
            className={`px-3 py-1 border ${
              stream === 'SYS_ADMIN'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            2=Log Amministratori (SYS_ADMIN) {adminUnlocked ? '[SBLOCCATO]' : '[PROTETTO]'}
          </button>
          <button
            type="button"
            onClick={() => setStream('ALL')}
            className={`px-3 py-1 border ${
              stream === 'ALL'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            3=Vista Unificata NIS2 {adminUnlocked ? '' : '[ADMIN]'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtra severità log"
            value={severity}
            onChange={(e) => setSeverity(e.target.value as LogSeverity | 'ALL')}
            className="erp-select text-xs"
          >
            <option value="ALL">TUTTE SEVERITÀ</option>
            <option value="INFO">INFO</option>
            <option value="WARN">WARN</option>
            <option value="ERROR">ERROR</option>
            <option value="CRITICAL">CRITICAL</option>
          </select>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cerca codice CPF/CPC, attore, azione..."
            className="erp-field text-xs w-60"
          />
        </div>
      </div>

      {/* Richiesta sblocco amministratore per flussi SYS_ADMIN / ALL */}
      {requiresAdmin && !adminUnlocked && (
        <form
          onSubmit={handleUnlockAdmin}
          className="border border-[#facc15] bg-[#1a1402] p-4 space-y-2 text-xs"
        >
          <div className="text-[#fde047] font-semibold">
            Accesso riservato agli Amministratori di Sistema (NIS2 Art. 21 / GDPR Art. 32)
          </div>
          <div className="text-[#dcfce7]">
            {adminStatus.configured
              ? 'Inserire la password amministratore per consultare lo stream SYS_ADMIN.'
              : 'Nessuna password admin configurata: impostarla in Personalizzazione (opzione 11).'}
          </div>
          {adminStatus.configured && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="password"
                value={adminPass}
                onChange={(e) => setAdminPass(e.target.value)}
                placeholder="Password amministratore..."
                className="erp-field text-xs w-64"
              />
              <button
                type="submit"
                className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
              >
                Sblocca Log SysAdmin
              </button>
            </div>
          )}
        </form>
      )}

      {errorMsg && (
        <div className="border border-[#f87171] bg-[#450a0a] px-3 py-2 text-xs text-[#fecaca]">
          {errorMsg}
        </div>
      )}

      {/* Tabella voci log di audit */}
      <div className="overflow-x-auto border border-[#166534]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#050d07] text-[#22d3ee] border-b border-[#166534]">
              <th className="py-1.5 px-2">#SEQ</th>
              <th className="py-1.5 px-2">TIMESTAMP</th>
              <th className="py-1.5 px-2">STREAM</th>
              <th className="py-1.5 px-2">SEV.</th>
              <th className="py-1.5 px-2">CODICE</th>
              <th className="py-1.5 px-2">ATTORE / PDL</th>
              <th className="py-1.5 px-2">AZIONE & DETTAGLI</th>
              <th className="py-1.5 px-2">ESITO</th>
              <th className="py-1.5 px-2">HASH SHA3-512</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {loading ? (
              <tr>
                <td colSpan={9} className="py-6 text-center text-[#22d3ee]">
                  Lettura archivio audit server in corso...
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-6 text-center text-[#22c55e]">
                  Nessuna voce di log corrispondente ai filtri selezionati.
                </td>
              </tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#09190c] align-top">
                  <td className="py-1.5 px-2 text-[#fde047] font-semibold whitespace-nowrap">
                    #{entry.sequence}
                  </td>
                  <td className="py-1.5 px-2 text-[#bbf7d0] whitespace-nowrap font-mono">
                    {entry.timestamp.replace('T', ' ').slice(0, 19)}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <span
                      className={
                        entry.stream === 'SYS_ADMIN'
                          ? 'text-[#22d3ee] font-semibold'
                          : 'text-[#4ade80]'
                      }
                    >
                      {entry.stream}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                    <span
                      className={
                        entry.severity === 'CRITICAL' || entry.severity === 'ERROR'
                          ? 'text-[#f87171]'
                          : entry.severity === 'WARN'
                          ? 'text-[#facc15]'
                          : 'text-[#4ade80]'
                      }
                    >
                      {entry.severity}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 text-[#22d3ee] font-mono whitespace-nowrap">
                    {entry.code}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <div className="text-[#f0fdf4]">{entry.actor}</div>
                    <div className="text-[11px] text-[#22c55e]">
                      {entry.workstation} · {entry.sourceIp}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 min-w-[260px]">
                    <div className="text-[#f0fdf4] font-semibold">
                      [{entry.category}] {entry.action}
                    </div>
                    <div className="text-[11px] text-[#bbf7d0]">{entry.details}</div>
                    {entry.nis2Tag && (
                      <div className="text-[10px] text-[#22d3ee]">TAG: {entry.nis2Tag}</div>
                    )}
                  </td>
                  <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                    <span
                      className={
                        entry.outcome === 'SUCCESS'
                          ? 'text-[#4ade80]'
                          : entry.outcome === 'DENIED'
                          ? 'text-[#facc15]'
                          : 'text-[#f87171]'
                      }
                    >
                      {entry.outcome}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 font-mono text-[11px] text-[#22c55e] whitespace-nowrap">
                    {entry.entryHash.slice(0, 14)}…
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
