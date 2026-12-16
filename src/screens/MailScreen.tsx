import React, { useState, useEffect, useCallback } from 'react';
import type {
  MailAuthMode,
  MailConfigPublic,
  MailDispatchRecord,
} from '../types/accounting';
import type { AdminStatusInfo } from '../hooks/useErpClient';

interface MailScreenProps {
  companyName: string;
  adminUnlocked: boolean;
  adminStatus: AdminStatusInfo;
  onLoginAdmin: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onFetchMailState: () => Promise<{
    ok: boolean;
    config?: MailConfigPublic;
    dispatches?: MailDispatchRecord[];
    error?: string;
  }>;
  onSaveMailConfig: (
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; config?: MailConfigPublic; error?: string }>;
  onTestMailConnection: () => Promise<{
    ok: boolean;
    config?: MailConfigPublic;
    error?: string;
  }>;
  onSendMail: (payload: {
    to: string;
    subject: string;
    textBody: string;
    simulateIfDisabled?: boolean;
  }) => Promise<{
    ok: boolean;
    record?: MailDispatchRecord;
    dispatches?: MailDispatchRecord[];
    error?: string;
  }>;
}

export const MailScreen: React.FC<MailScreenProps> = ({
  companyName,
  adminUnlocked,
  adminStatus,
  onLoginAdmin,
  onFetchMailState,
  onSaveMailConfig,
  onTestMailConnection,
  onSendMail,
}) => {
  const [config, setConfig] = useState<MailConfigPublic | null>(null);
  const [dispatches, setDispatches] = useState<MailDispatchRecord[]>([]);
  const [adminPass, setAdminPass] = useState('');

  // Form fields
  const [enabled, setEnabled] = useState(false);
  const [providerLabel, setProviderLabel] = useState('');
  const [authMode, setAuthMode] = useState<MailAuthMode>('SMTP_STARTTLS');
  const [host, setHost] = useState('smtp.office365.com');
  const [port, setPort] = useState('587');
  const [secure, setSecure] = useState(false);
  const [requireTls, setRequireTls] = useState(true);
  const [fromName, setFromName] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [username, setUsername] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');

  // OAuth2 fields
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthTenantId, setOauthTenantId] = useState('common');
  const [oauthTokenUrl, setOauthTokenUrl] = useState('');
  const [oauthScope, setOauthScope] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthRefreshToken, setOauthRefreshToken] = useState('');

  // Campi composizione email
  const [mailTo, setMailTo] = useState('amministrazione@clienteesempio.it');
  const [mailSubject, setMailSubject] = useState(`Invio documentazione contabile — ${companyName}`);
  const [mailBody, setMailBody] = useState(
    `Gentile Cliente/Fornitore,\n\nin allegato/riferimento trasmettiamo aggiornamento documenti contabili e stato partita.\n\nCordiali saluti,\n${companyName}`
  );
  const [simulateIfDisabled, setSimulateIfDisabled] = useState(true);

  const hydrateFromConfig = useCallback((cfg: MailConfigPublic) => {
    setConfig(cfg);
    setEnabled(cfg.enabled);
    setProviderLabel(cfg.providerLabel);
    setAuthMode(cfg.authMode);
    setHost(cfg.host);
    setPort(String(cfg.port));
    setSecure(cfg.secure);
    setRequireTls(cfg.requireTls);
    setFromName(cfg.fromName);
    setFromEmail(cfg.fromEmail);
    setUsername(cfg.username);
    setOauthClientId(cfg.oauthClientId);
    setOauthTenantId(cfg.oauthTenantId ?? 'common');
    setOauthTokenUrl(cfg.oauthTokenUrl ?? '');
    setOauthScope(cfg.oauthScope ?? '');
  }, []);

  useEffect(() => {
    (async () => {
      const res = await onFetchMailState();
      if (res.ok && res.config) {
        hydrateFromConfig(res.config);
        setDispatches(res.dispatches ?? []);
      }
    })();
  }, [onFetchMailState, hydrateFromConfig]);

  const applyProviderPreset = (preset: MailAuthMode) => {
    setAuthMode(preset);
    if (preset === 'SMTP_STARTTLS') {
      setHost('smtp.aziendale.it');
      setPort('587');
      setSecure(false);
      setRequireTls(true);
      setProviderLabel('SMTP Aziendale (STARTTLS 587)');
    } else if (preset === 'SMTP_SSL') {
      setHost('smtps.aruba.it');
      setPort('465');
      setSecure(true);
      setRequireTls(true);
      setProviderLabel('SMTP SSL/TLS (465 / PEC)');
    } else if (preset === 'SMTP_PLAIN') {
      setHost('relay.lan.azienda.it');
      setPort('25');
      setSecure(false);
      setRequireTls(false);
      setProviderLabel('Relay SMTP Interno');
    } else if (preset === 'OAUTH2_MICROSOFT') {
      setHost('smtp.office365.com');
      setPort('587');
      setSecure(false);
      setRequireTls(true);
      setOauthTenantId('common');
      setOauthTokenUrl('https://login.microsoftonline.com/common/oauth2/v2.0/token');
      setOauthScope('https://outlook.office365.com/SMTP.Send offline_access');
      setProviderLabel('Microsoft 365 Exchange Online (XOAUTH2)');
    } else if (preset === 'OAUTH2_GOOGLE') {
      setHost('smtp.gmail.com');
      setPort('465');
      setSecure(true);
      setRequireTls(true);
      setOauthTokenUrl('https://oauth2.googleapis.com/token');
      setOauthScope('https://mail.google.com/');
      setProviderLabel('Google Workspace Gmail (XOAUTH2)');
    } else {
      setProviderLabel('Provider OAuth2 Custom');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onSaveMailConfig({
      enabled,
      providerLabel,
      authMode,
      host,
      port: Number(port) || 587,
      secure,
      requireTls,
      fromName,
      fromEmail,
      username,
      smtpPassword: smtpPassword.trim() || undefined,
      oauthClientId,
      oauthTenantId,
      oauthTokenUrl,
      oauthScope,
      oauthClientSecret: oauthClientSecret.trim() || undefined,
      oauthRefreshToken: oauthRefreshToken.trim() || undefined,
    });
    if (res.ok && res.config) {
      hydrateFromConfig(res.config);
      setSmtpPassword('');
      setOauthClientSecret('');
      setOauthRefreshToken('');
    }
  };

  const handleTest = async () => {
    const res = await onTestMailConnection();
    if (res.config) hydrateFromConfig(res.config);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onSendMail({
      to: mailTo,
      subject: mailSubject,
      textBody: mailBody,
      simulateIfDisabled,
    });
    if (res.ok && res.dispatches) {
      setDispatches(res.dispatches);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
        <div className="text-[#22d3ee] font-semibold">
          MAL860R — COMUNICAZIONI EMAIL AZIENDALI (SMTP TLS / OAUTH2 XOAUTH2)
        </div>
        <div className="text-xs text-[#22c55e]">
          Segreti cifrati a riposo con AES-256-GCM + Vault Post-Quantistico (mai esposti al client)
        </div>
      </div>

      {/* Barra sblocco sessione amministratore */}
      {!adminUnlocked && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onLoginAdmin(adminPass);
            setAdminPass('');
          }}
          className="border border-[#facc15] bg-[#1a1402] p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <span className="text-[#fde047]">
            {adminStatus.configured
              ? 'Sblocca la sessione Amministratore per modificare parametri SMTP / credenziali OAuth2 ed eseguire il test.'
              : 'Impostare prima la password admin nella sezione Personalizzazione (11).'}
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
                className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
              >
                Sblocca Admin
              </button>
            </div>
          )}
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Sinistra: configurazione canale SMTP / OAuth2 */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-2">
            <span className="text-[#22d3ee] font-semibold">CONFIGURAZIONE CANALE SMTP / OAUTH2</span>
            <label className="flex items-center gap-2 text-[#fde047] font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={!adminUnlocked}
              />
              Invio Reale Abilitato
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['SMTP_STARTTLS', 'SMTP STARTTLS (587)'],
                ['SMTP_SSL', 'SMTP SSL/PEC (465)'],
                ['SMTP_PLAIN', 'SMTP Relay LAN (25)'],
                ['OAUTH2_MICROSOFT', 'Microsoft 365 XOAUTH2'],
                ['OAUTH2_GOOGLE', 'Google Workspace XOAUTH2'],
                ['OAUTH2_CUSTOM', 'OAuth2 Custom'],
              ] as [MailAuthMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                disabled={!adminUnlocked}
                onClick={() => applyProviderPreset(m)}
                className={`px-2 py-1 border text-[11px] ${
                  authMode === m
                    ? 'border-[#fde047] bg-[#0d2211] text-[#fde047] font-semibold'
                    : 'border-[#166534] text-[#4ade80]'
                } disabled:opacity-60`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#22d3ee] mb-1">Descrizione Provider</label>
              <input
                type="text"
                value={providerLabel}
                onChange={(e) => setProviderLabel(e.target.value)}
                disabled={!adminUnlocked}
                className="erp-field w-full"
              />
            </div>
            <div>
              <label className="block text-[#22d3ee] mb-1">Host Server SMTP</label>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                disabled={!adminUnlocked}
                className="erp-field w-full"
              />
            </div>
            <div>
              <label className="block text-[#22d3ee] mb-1">Porta & Cifratura Trasporto</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  disabled={!adminUnlocked}
                  className="erp-field w-24"
                />
                <label className="flex items-center gap-1 text-[#bbf7d0]">
                  <input
                    type="checkbox"
                    checked={secure}
                    onChange={(e) => setSecure(e.target.checked)}
                    disabled={!adminUnlocked}
                  />
                  SSL
                </label>
                <label className="flex items-center gap-1 text-[#bbf7d0]">
                  <input
                    type="checkbox"
                    checked={requireTls}
                    onChange={(e) => setRequireTls(e.target.checked)}
                    disabled={!adminUnlocked}
                  />
                  STARTTLS
                </label>
              </div>
            </div>
            <div>
              <label className="block text-[#22d3ee] mb-1">Mittente (Nome & Email)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  disabled={!adminUnlocked}
                  placeholder="Nome"
                  className="erp-field w-1/2"
                />
                <input
                  type="email"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  disabled={!adminUnlocked}
                  placeholder="email@azienda.it"
                  className="erp-field w-1/2"
                />
              </div>
            </div>
            <div>
              <label className="block text-[#22d3ee] mb-1">Username / Account Mail</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={!adminUnlocked}
                placeholder="contabilita@azienda.it"
                className="erp-field w-full"
              />
            </div>

            {!authMode.startsWith('OAUTH2_') ? (
              <div>
                <label className="block text-[#22d3ee] mb-1">
                  Password SMTP {config?.hasPassword ? '[CIFRATA SU SERVER]' : '[NON IMPOSTATA]'}
                </label>
                <input
                  type="password"
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  disabled={!adminUnlocked}
                  placeholder={config?.hasPassword ? '•••••••• (lascia vuoto per mantenere)' : 'Inserisci password SMTP'}
                  className="erp-field w-full"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[#22d3ee] mb-1">OAuth2 Client ID</label>
                  <input
                    type="text"
                    value={oauthClientId}
                    onChange={(e) => setOauthClientId(e.target.value)}
                    disabled={!adminUnlocked}
                    className="erp-field w-full"
                  />
                </div>
                <div>
                  <label className="block text-[#22d3ee] mb-1">
                    OAuth2 Client Secret {config?.hasOauthClientSecret ? '[CIFRATO]' : ''}
                  </label>
                  <input
                    type="password"
                    value={oauthClientSecret}
                    onChange={(e) => setOauthClientSecret(e.target.value)}
                    disabled={!adminUnlocked}
                    placeholder="Lascia vuoto per mantenere segreto cifrato"
                    className="erp-field w-full"
                  />
                </div>
                <div>
                  <label className="block text-[#22d3ee] mb-1">
                    OAuth2 Refresh Token {config?.hasOauthRefreshToken ? '[CIFRATO]' : ''}
                  </label>
                  <input
                    type="password"
                    value={oauthRefreshToken}
                    onChange={(e) => setOauthRefreshToken(e.target.value)}
                    disabled={!adminUnlocked}
                    placeholder="Refresh token XOAUTH2"
                    className="erp-field w-full"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[#22d3ee] mb-1">
                    Endpoint Token OAuth2 (HTTPS pubblico) & Scope
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="url"
                      value={oauthTokenUrl}
                      onChange={(e) => setOauthTokenUrl(e.target.value)}
                      disabled={!adminUnlocked}
                      placeholder="https://login.microsoftonline.com/common/oauth2/v2.0/token"
                      className="erp-field w-full"
                    />
                    <input
                      type="text"
                      value={oauthScope}
                      onChange={(e) => setOauthScope(e.target.value)}
                      disabled={!adminUnlocked}
                      placeholder="https://outlook.office365.com/SMTP.Send offline_access"
                      className="erp-field w-full"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          {config?.lastTestAt && (
            <div
              className={`p-2 border ${
                config.lastTestStatus === 'OK'
                  ? 'border-[#4ade80] text-[#4ade80]'
                  : 'border-[#f87171] text-[#f87171]'
              }`}
            >
              Ultimo test ({config.lastTestAt.slice(0, 19).replace('T', ' ')}):{' '}
              {config.lastTestMessage}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={!adminUnlocked}
              className="px-3 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534] disabled:opacity-40"
            >
              Salva Configurazione Mail
            </button>
            <button
              type="button"
              onClick={handleTest}
              disabled={!adminUnlocked}
              className="px-3 py-1.5 border border-[#22d3ee] text-[#22d3ee] font-semibold hover:bg-[#0d2211] disabled:opacity-40"
            >
              Test Handshake SMTP / OAuth2
            </button>
          </div>
        </form>

        {/* Destra: invio notifica o fattura di cortesia */}
        <form
          onSubmit={handleSend}
          className="lg:col-span-5 border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs"
        >
          <div className="text-[#22d3ee] font-semibold border-b border-[#14532d] pb-2">
            INVIA EMAIL OPERATIVA / FATTURA DI CORTESIA / ALERT CSIRT
          </div>

          <div>
            <label className="block text-[#22d3ee] mb-1">Destinatario (To)</label>
            <input
              type="email"
              value={mailTo}
              onChange={(e) => setMailTo(e.target.value)}
              className="erp-field w-full"
            />
          </div>
          <div>
            <label className="block text-[#22d3ee] mb-1">Oggetto</label>
            <input
              type="text"
              value={mailSubject}
              onChange={(e) => setMailSubject(e.target.value)}
              className="erp-field w-full"
            />
          </div>
          <div>
            <label className="block text-[#22d3ee] mb-1">Messaggio</label>
            <textarea
              rows={5}
              value={mailBody}
              onChange={(e) => setMailBody(e.target.value)}
              className="erp-field w-full"
            />
          </div>

          <label className="flex items-center gap-2 text-[#bbf7d0] cursor-pointer">
            <input
              type="checkbox"
              checked={simulateIfDisabled}
              onChange={(e) => setSimulateIfDisabled(e.target.checked)}
            />
            Simula in coda locale se relay reale disabilitato
          </label>

          <button
            type="submit"
            className="w-full py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
          >
            Invia Comunicazione Email
          </button>
        </form>
      </div>

      {/* Dispatch History */}
      <div className="border border-[#166534] overflow-x-auto">
        <div className="px-3 py-1.5 bg-[#050d07] border-b border-[#166534] text-xs font-semibold text-[#22d3ee]">
          CRONOLOGIA INVII EMAIL ({dispatches.length})
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#166534] text-[#22d3ee]">
              <th className="py-1.5 px-2">DATA / ORA</th>
              <th className="py-1.5 px-2">DESTINATARIO</th>
              <th className="py-1.5 px-2">OGGETTO</th>
              <th className="py-1.5 px-2">PROTOCOLLO</th>
              <th className="py-1.5 px-2">STATO</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#0f2915]">
            {dispatches.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 text-center text-[#22c55e]">
                  Nessun invio registrato.
                </td>
              </tr>
            ) : (
              dispatches.map((d) => (
                <tr key={d.id} className="hover:bg-[#09190c]">
                  <td className="py-1.5 px-2 whitespace-nowrap font-mono">
                    {d.sentAt.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="py-1.5 px-2 text-[#f0fdf4]">{d.to}</td>
                  <td className="py-1.5 px-2 text-[#bbf7d0]">{d.subject}</td>
                  <td className="py-1.5 px-2 text-[#22d3ee]">{d.authMode}</td>
                  <td className="py-1.5 px-2 font-semibold">
                    <span
                      className={
                        d.status === 'SENT'
                          ? 'text-[#4ade80]'
                          : d.status === 'SIMULATED'
                          ? 'text-[#fde047]'
                          : 'text-[#f87171]'
                      }
                    >
                      {d.status}
                    </span>
                    {d.error ? ` (${d.error})` : ''}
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
