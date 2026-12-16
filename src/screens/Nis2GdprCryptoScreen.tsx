import React, { useState, useEffect, useCallback } from 'react';
import type {
  AccountingState,
  CryptoPostureReport,
  GdprAssessmentReport,
  GdprBreachRecord,
  Nis2AssessmentReport,
  PqcSelfTestResult,
} from '../types/accounting';
import type { AdminStatusInfo } from '../hooks/useErpClient';

interface Nis2GdprCryptoScreenProps {
  state: AccountingState;
  adminUnlocked: boolean;
  adminStatus: AdminStatusInfo;
  onLoginAdmin: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onFetchNis2Report: () => Promise<{ ok: boolean; report?: Nis2AssessmentReport; error?: string }>;
  onDownloadBackupSnapshot: () => Promise<{ ok: boolean; snapshot?: unknown; error?: string }>;
  onFetchGdprReport: () => Promise<{ ok: boolean; report?: GdprAssessmentReport; error?: string }>;
  onExportGdprSubject: (partnerId: string) => Promise<{ ok: boolean; exportPackage?: unknown; error?: string }>;
  onAnonymizeGdprSubject: (partnerId: string, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  onRecordGdprBreach: (payload: {
    severity: GdprBreachRecord['severity'];
    summary: string;
    affectedDataCategories: string;
    estimatedSubjects: number;
    garanteNotified72h: boolean;
    subjectsNotified: boolean;
    containmentActions: string;
  }) => Promise<{ ok: boolean; breach?: GdprBreachRecord; error?: string }>;
  onRunGdprRetentionSweep: () => Promise<{ ok: boolean; error?: string }>;
  onFetchCryptoStatus: () => Promise<{ ok: boolean; posture?: CryptoPostureReport; error?: string }>;
  onRunPqcSelfTest: () => Promise<{
    ok: boolean;
    result?: PqcSelfTestResult;
    posture?: CryptoPostureReport;
    error?: string;
  }>;
}

export const Nis2GdprCryptoScreen: React.FC<Nis2GdprCryptoScreenProps> = ({
  state,
  adminUnlocked,
  adminStatus,
  onLoginAdmin,
  onFetchNis2Report,
  onDownloadBackupSnapshot,
  onFetchGdprReport,
  onExportGdprSubject,
  onAnonymizeGdprSubject,
  onRecordGdprBreach,
  onRunGdprRetentionSweep,
  onFetchCryptoStatus,
  onRunPqcSelfTest,
}) => {
  const [tab, setTab] = useState<'NIS2' | 'GDPR' | 'PQC'>('NIS2');
  const [nis2, setNis2] = useState<Nis2AssessmentReport | null>(null);
  const [gdpr, setGdpr] = useState<GdprAssessmentReport | null>(null);
  const [crypto, setCrypto] = useState<CryptoPostureReport | null>(null);
  const [pqcTest, setPqcTest] = useState<PqcSelfTestResult | null>(null);
  const [adminPass, setAdminPass] = useState('');

  // Strumenti diritti interessato GDPR
  const [selectedPartnerId, setSelectedPartnerId] = useState(state.partners[0]?.id ?? '');
  const [anonymizeReason, setAnonymizeReason] = useState('Richiesta interessato Art. 17 GDPR');

  // Modulo registrazione Data Breach GDPR
  const [breachSeverity, setBreachSeverity] = useState<GdprBreachRecord['severity']>('BASSA');
  const [breachSummary, setBreachSummary] = useState('');
  const [breachCategories, setBreachCategories] = useState('Dati contatto / Email');
  const [breachCount, setBreachCount] = useState('1');
  const [breachGarante, setBreachGarante] = useState(true);
  const [breachContainment, setBreachContainment] = useState(
    'Verifica catena audit SHA3-512, revoca chiavi API e cambio credenziali.'
  );

  const loadAll = useCallback(async () => {
    const [n, g, c] = await Promise.all([
      onFetchNis2Report(),
      onFetchGdprReport(),
      onFetchCryptoStatus(),
    ]);
    if (n.ok && n.report) setNis2(n.report);
    if (g.ok && g.report) setGdpr(g.report);
    if (c.ok && c.posture) setCrypto(c.posture);
  }, [onFetchNis2Report, onFetchGdprReport, onFetchCryptoStatus]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const triggerDownload = (filename: string, obj: unknown) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
        <div className="text-[#22d3ee] font-semibold">
          SEC950R — CONFORMITÀ NIS2, GDPR (REG. UE 2016/679) & CRITTOGRAFIA QUANTUM-READY
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('NIS2')}
            className={`px-3 py-1 border ${
              tab === 'NIS2'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            1=Direttiva NIS2 ({nis2 ? `${nis2.percentage}%` : '...'})
          </button>
          <button
            type="button"
            onClick={() => setTab('GDPR')}
            className={`px-3 py-1 border ${
              tab === 'GDPR'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            2=Conformità GDPR ({gdpr ? `${gdpr.percentage}%` : '...'})
          </button>
          <button
            type="button"
            onClick={() => setTab('PQC')}
            className={`px-3 py-1 border ${
              tab === 'PQC'
                ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                : 'border-[#166534] text-[#4ade80]'
            }`}
          >
            3=Crittografia Quantum-Ready (ML-KEM-768)
          </button>
        </div>
      </div>

      {!adminUnlocked && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onLoginAdmin(adminPass);
            setAdminPass('');
            loadAll();
          }}
          className="border border-[#facc15] bg-[#1a1402] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="text-[#fde047]">
            {adminStatus.configured
              ? 'Sblocca Amministratore / DPO per snapshot backup, export portabilità Art. 15/20, pseudonimizzazione Art. 17, Data Retention e registro Data Breach.'
              : 'Configura la password admin in Personalizzazione (11).'}
          </span>
          {adminStatus.configured && (
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={adminPass}
                onChange={(e) => setAdminPass(e.target.value)}
                placeholder="Password admin..."
                className="erp-field text-xs w-52"
              />
              <button
                type="submit"
                className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold"
              >
                Sblocca Admin / DPO
              </button>
            </div>
          )}
        </form>
      )}

      {/* SCHEDA 1: NIS2 */}
      {tab === 'NIS2' && nis2 && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="border border-[#166534] bg-[#050d07] p-3">
              <div className="text-[#22c55e]">Esito Direttiva NIS2</div>
              <div className="text-lg font-bold text-[#4ade80]">
                {nis2.overallScore}/{nis2.maxScore} ({nis2.percentage}%)
              </div>
              <div className="text-[#fde047] font-semibold">{nis2.complianceLevel}</div>
            </div>
            <div className="border border-[#166534] bg-[#050d07] p-3">
              <div className="text-[#22c55e]">Integrità Audit Log</div>
              <div className="font-bold text-[#f0fdf4]">
                {nis2.logChainValid ? 'CATENA SHA3-512 INTEGRA' : 'ANOMALIA'}
              </div>
              <div className="text-[#22d3ee]">{nis2.checkedLogEntries} eventi verificati</div>
            </div>
            <div className="border border-[#166534] bg-[#050d07] p-3">
              <div className="text-[#22c55e]">Prontezza CSIRT Art. 23</div>
              <div className="text-[#f0fdf4]">
                24h: {nis2.csirtReadiness.earlyWarning24h ? 'SI' : 'NO'} · 72h:{' '}
                {nis2.csirtReadiness.incidentNotification72h ? 'SI' : 'NO'}
              </div>
              <div className="text-[#fde047]">
                Allerte 24h: {nis2.csirtReadiness.recentSecurityEvents24h}
              </div>
            </div>
            <div className="border border-[#166534] bg-[#050d07] p-3 flex flex-col justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  triggerDownload(`acg-nis2-report-${new Date().toISOString().slice(0, 10)}.json`, nis2)
                }
                className="py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
              >
                Esporta Report NIS2 JSON
              </button>
              <button
                type="button"
                disabled={!adminUnlocked}
                onClick={async () => {
                  const res = await onDownloadBackupSnapshot();
                  if (res.ok && res.snapshot) {
                    triggerDownload(
                      `acg-backup-snapshot-${new Date().toISOString().slice(0, 10)}.json`,
                      res.snapshot
                    );
                  }
                }}
                className="py-1 border border-[#fde047] text-[#fde047] hover:bg-[#0d2211] disabled:opacity-40"
              >
                Scarica Snapshot Archivi (Admin)
              </button>
            </div>
          </div>

          <div className="border border-[#166534] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#050d07] border-b border-[#166534] text-[#22d3ee]">
                  <th className="py-1.5 px-2">ID / ART.</th>
                  <th className="py-1.5 px-2">DOMINIO & CONTROLLO</th>
                  <th className="py-1.5 px-2">STATO</th>
                  <th className="py-1.5 px-2">EVIDENZA TECNICA & RIMEDIO</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0f2915]">
                {nis2.controls.map((c) => (
                  <tr key={c.id} className="hover:bg-[#09190c] align-top">
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      <div className="text-[#22d3ee] font-semibold">{c.id}</div>
                      <div className="text-[11px] text-[#fde047]">{c.article}</div>
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="text-[#f0fdf4] font-semibold">{c.title}</div>
                      <div className="text-[11px] text-[#22c55e]">{c.domain}</div>
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap font-bold">
                      <span
                        className={
                          c.status === 'CONFORME'
                            ? 'text-[#4ade80]'
                            : c.status === 'PARZIALE'
                            ? 'text-[#fde047]'
                            : 'text-[#f87171]'
                        }
                      >
                        {c.status} ({c.score}/{c.maxScore})
                      </span>
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="text-[#bbf7d0]">{c.evidence}</div>
                      {c.remediation && (
                        <div className="text-[#fde047] text-[11px] mt-0.5">
                          Azione consigliata: {c.remediation}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SCHEDA 2: GDPR */}
      {tab === 'GDPR' && gdpr && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="border border-[#166534] bg-[#050d07] p-3">
              <div className="text-[#22c55e]">Conformità GDPR</div>
              <div className="text-lg font-bold text-[#4ade80]">
                {gdpr.overallScore}/{gdpr.maxScore} ({gdpr.percentage}%)
              </div>
              <div className="text-[#fde047] font-semibold">{gdpr.complianceLevel}</div>
            </div>
            <div className="border border-[#166534] bg-[#050d07] p-3">
              <div className="text-[#22c55e]">Titolare & DPO</div>
              <div className="text-[#f0fdf4] font-semibold truncate">{gdpr.controllerName}</div>
              <div className="text-[#22d3ee]">{gdpr.dpoContact}</div>
            </div>
            <div className="border border-[#166534] bg-[#050d07] p-3">
              <div className="text-[#22c55e]">Soggetti / Anonimizzati</div>
              <div className="text-[#f0fdf4] font-bold text-base">
                {gdpr.activePartnersCount} attivi · {gdpr.anonymizedPartnersCount} anon.
              </div>
            </div>
            <div className="border border-[#166534] bg-[#050d07] p-3 flex flex-col justify-between gap-2">
              <button
                type="button"
                disabled={!adminUnlocked}
                onClick={async () => {
                  const res = await onRunGdprRetentionSweep();
                  if (res.ok) loadAll();
                }}
                className="py-1 border border-[#4ade80] text-[#4ade80] hover:bg-[#0d2211] disabled:opacity-40"
              >
                Verifica Retention Art. 5 (Admin)
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(`acg-gdpr-report-${new Date().toISOString().slice(0, 10)}.json`, gdpr)
                }
                className="py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
              >
                Esporta Report GDPR JSON
              </button>
            </div>
          </div>

          {/* Diritti dell'interessato Art. 15 / 17 / 20 */}
          <div className="border border-[#166534] bg-[#050d07] p-3 space-y-2">
            <div className="text-[#22d3ee] font-semibold">
              DIRITTI INTERESSATO — PORTABILITÀ (ART. 15/20) & PSEUDONIMIZZAZIONE OBLIO (ART. 17 / ART. 2220 C.C.)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Seleziona anagrafica interessato GDPR"
                value={selectedPartnerId}
                onChange={(e) => setSelectedPartnerId(e.target.value)}
                className="erp-select flex-1 min-w-[220px]"
              >
                {state.partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ragioneSociale} (P.IVA {p.partitaIva})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={anonymizeReason}
                onChange={(e) => setAnonymizeReason(e.target.value)}
                placeholder="Motivazione Art. 17"
                className="erp-field w-56"
              />
              <button
                type="button"
                disabled={!adminUnlocked}
                onClick={async () => {
                  if (!selectedPartnerId) return;
                  const res = await onExportGdprSubject(selectedPartnerId);
                  if (res.ok && res.exportPackage) {
                    triggerDownload(`gdpr-portabilita-${selectedPartnerId}.json`, res.exportPackage);
                  }
                }}
                className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211] disabled:opacity-40"
              >
                Export Portabilità JSON (Art. 20)
              </button>
              <button
                type="button"
                disabled={!adminUnlocked}
                onClick={async () => {
                  if (!selectedPartnerId) return;
                  const res = await onAnonymizeGdprSubject(selectedPartnerId, anonymizeReason);
                  if (res.ok) loadAll();
                }}
                className="px-3 py-1 border border-[#f87171] text-[#f87171] hover:bg-[#450a0a] disabled:opacity-40"
              >
                Pseudonimizza PII (Art. 17)
              </button>
            </div>
          </div>

          {/* Registro dei Trattamenti ex Art. 30 GDPR */}
          <div className="border border-[#166534] overflow-x-auto">
            <div className="px-3 py-1.5 bg-[#050d07] border-b border-[#166534] font-semibold text-[#22d3ee]">
              REGISTRO DEI TRATTAMENTI EX ART. 30 GDPR
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#166534] text-[#22d3ee]">
                  <th className="py-1.5 px-2">ID</th>
                  <th className="py-1.5 px-2">ATTIVITÀ & FINALITÀ</th>
                  <th className="py-1.5 px-2">BASE GIURIDICA</th>
                  <th className="py-1.5 px-2">CONSERVAZIONE & MISURE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0f2915]">
                {gdpr.processingActivities.map((act) => (
                  <tr key={act.id} className="hover:bg-[#09190c] align-top">
                    <td className="py-1.5 px-2 text-[#fde047] font-semibold">{act.id}</td>
                    <td className="py-1.5 px-2">
                      <div className="text-[#f0fdf4] font-semibold">{act.activityName}</div>
                      <div className="text-[#bbf7d0] text-[11px]">{act.purpose}</div>
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="text-[#22d3ee] font-semibold">{act.lawfulBasis}</div>
                      <div className="text-[11px] text-[#22c55e]">{act.legalReference}</div>
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="text-[#f0fdf4]">{act.retentionPeriod}</div>
                      <div className="text-[11px] text-[#4ade80]">{act.technicalMeasures}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Registro Data Breach ex Art. 33 GDPR */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await onRecordGdprBreach({
                severity: breachSeverity,
                summary: breachSummary,
                affectedDataCategories: breachCategories,
                estimatedSubjects: Number(breachCount) || 0,
                garanteNotified72h: breachGarante,
                subjectsNotified: false,
                containmentActions: breachContainment,
              });
              if (res.ok) {
                setBreachSummary('');
                loadAll();
              }
            }}
            className="border border-[#166534] bg-[#050d07] p-3 space-y-2"
          >
            <div className="text-[#22d3ee] font-semibold">
              REGISTRO DATA BREACH EX ART. 33 GDPR ({gdpr.breaches.length} EVENTI)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                aria-label="Severità Data Breach"
                value={breachSeverity}
                onChange={(e) => setBreachSeverity(e.target.value as GdprBreachRecord['severity'])}
                disabled={!adminUnlocked}
                className="erp-select"
              >
                <option value="BASSA">BASSA</option>
                <option value="MEDIA">MEDIA</option>
                <option value="ALTA">ALTA</option>
                <option value="CRITICA">CRITICA</option>
              </select>
              <input
                type="text"
                value={breachSummary}
                onChange={(e) => setBreachSummary(e.target.value)}
                disabled={!adminUnlocked}
                placeholder="Descrizione violazione (Art. 33)..."
                className="erp-field sm:col-span-2"
              />
              <input
                type="number"
                min="0"
                value={breachCount}
                onChange={(e) => setBreachCount(e.target.value)}
                disabled={!adminUnlocked}
                placeholder="N. soggetti"
                className="erp-field"
              />
              <input
                type="text"
                value={breachCategories}
                onChange={(e) => setBreachCategories(e.target.value)}
                disabled={!adminUnlocked}
                placeholder="Categorie dati coinvolti"
                className="erp-field sm:col-span-2"
              />
              <input
                type="text"
                value={breachContainment}
                onChange={(e) => setBreachContainment(e.target.value)}
                disabled={!adminUnlocked}
                placeholder="Azioni contenimento"
                className="erp-field sm:col-span-2"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[#bbf7d0]">
                <input
                  type="checkbox"
                  checked={breachGarante}
                  onChange={(e) => setBreachGarante(e.target.checked)}
                  disabled={!adminUnlocked}
                />
                Notifica Garante Privacy entro 72 ore predisposta/inviata
              </label>
              <button
                type="submit"
                disabled={!adminUnlocked || !breachSummary.trim()}
                className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold disabled:opacity-40"
              >
                Registra Evento nel Registro Art. 33
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SCHEDA 3: CRITTOGRAFIA QUANTUM-READY */}
      {tab === 'PQC' && crypto && (
        <div className="space-y-4 text-xs">
          <div className="border border-[#22d3ee] bg-[#050d07] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
              <div>
                <div className="text-[#22d3ee] font-bold">
                  SUITE CRITTOGRAFICA QUANTUM-READY ATTIVA
                </div>
                <div className="text-[#4ade80] font-semibold">{crypto.securityLevel}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await onRunPqcSelfTest();
                  if (res.result) setPqcTest(res.result);
                  if (res.posture) setCrypto(res.posture);
                }}
                className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
              >
                Esegui Self-Test PQC Live (ML-KEM-768 + ML-DSA-65)
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="border border-[#14532d] p-2.5 space-y-1">
                <div className="text-[#fde047] font-semibold">Scambio Chiavi Ibrido Post-Quantistico</div>
                <div className="text-[#f0fdf4]">{crypto.kemAlgorithm}</div>
                <div className="text-[11px] text-[#22c55e] font-mono">
                  Fingerprint ML-KEM-768: {crypto.mlKemPublicFingerprint}
                </div>
              </div>
              <div className="border border-[#14532d] p-2.5 space-y-1">
                <div className="text-[#fde047] font-semibold">Firma Digitale Post-Quantistica</div>
                <div className="text-[#f0fdf4]">{crypto.signatureAlgorithm}</div>
                <div className="text-[11px] text-[#22c55e] font-mono">
                  Fingerprint ML-DSA-65: {crypto.mlDsaPublicFingerprint}
                </div>
              </div>
              <div className="border border-[#14532d] p-2.5 space-y-1">
                <div className="text-[#fde047] font-semibold">Cifratura Simmetrica & Hashing (Grover 256-bit)</div>
                <div className="text-[#f0fdf4]">{crypto.symmetricCipher}</div>
                <div className="text-[#bbf7d0]">{crypto.hashAlgorithm}</div>
              </div>
              <div className="border border-[#14532d] p-2.5 space-y-1">
                <div className="text-[#fde047] font-semibold">KDF Password & Backend Rust/MariaDB</div>
                <div className="text-[#f0fdf4]">{crypto.passwordKdf}</div>
                <div className="text-[#bbf7d0]">{crypto.rustServerBlindIndex}</div>
                <div className="text-[11px] text-[#22d3ee]">
                  Origine KEK: {crypto.keySource} (FP {crypto.keyFingerprint})
                </div>
              </div>
            </div>

            {pqcTest && (
              <div
                className={`border p-3 ${
                  pqcTest.ok
                    ? 'border-[#4ade80] bg-[#0c2612] text-[#f0fdf4]'
                    : 'border-[#f87171] bg-[#450a0a] text-[#fecaca]'
                }`}
              >
                <div className="font-bold">
                  ESITO SELF-TEST PQC: {pqcTest.ok ? 'SUPERATO CON SUCCESSO' : 'FALLITO'} ({pqcTest.durationMs} ms)
                </div>
                <div className="mt-1 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <span>KEM Ciphertext: {pqcTest.kemCiphertextBytes} B</span>
                  <span>Chiave Ibrida: {pqcTest.sharedSecretBits} bit</span>
                  <span>Firma ML-DSA-65: {pqcTest.signatureBytes} B</span>
                  <span>Vault AES-256-GCM: {pqcTest.vaultSealVerified ? 'OK' : 'KO'}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
