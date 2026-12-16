import React, { useState, useEffect, useCallback } from 'react';
import type {
  ExternalApiKeySummary,
  ExternalRestConnector,
  ExternalSyncResult,
  PriceSkuUpdatePayload,
} from '../types/accounting';
import type { AdminStatusInfo } from '../hooks/useErpClient';
import { AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE } from '../data/autoPartsScenario';

interface ExternalRestScreenProps {
  adminUnlocked: boolean;
  adminStatus: AdminStatusInfo;
  onLoginAdmin: (password: string) => Promise<{ ok: boolean; error?: string }>;
  onFetchExternalState: () => Promise<{
    ok: boolean;
    keys?: ExternalApiKeySummary[];
    connectors?: ExternalRestConnector[];
    error?: string;
  }>;
  onCreateApiKey: (
    label: string,
    scopes: ExternalApiKeySummary['scopes']
  ) => Promise<{
    ok: boolean;
    plainTextKey?: string;
    keys?: ExternalApiKeySummary[];
    error?: string;
  }>;
  onRevokeApiKey: (id: string) => Promise<{
    ok: boolean;
    keys?: ExternalApiKeySummary[];
    error?: string;
  }>;
  onSaveConnector: (payload: Record<string, unknown>) => Promise<{
    ok: boolean;
    connectors?: ExternalRestConnector[];
    error?: string;
  }>;
  onRunConnectorSync: (id: string) => Promise<{
    ok: boolean;
    connectors?: ExternalRestConnector[];
    syncResult?: ExternalSyncResult;
    error?: string;
  }>;
  onRunManualSync: (
    updates: PriceSkuUpdatePayload[],
    createIfMissing?: boolean
  ) => Promise<{
    ok: boolean;
    syncResult?: ExternalSyncResult;
    error?: string;
  }>;
}

export const ExternalRestScreen: React.FC<ExternalRestScreenProps> = ({
  adminUnlocked,
  adminStatus,
  onLoginAdmin,
  onFetchExternalState,
  onCreateApiKey,
  onRevokeApiKey,
  onSaveConnector,
  onRunConnectorSync,
  onRunManualSync,
}) => {
  const [keys, setKeys] = useState<ExternalApiKeySummary[]>([]);
  const [connectors, setConnectors] = useState<ExternalRestConnector[]>([]);
  const [newKeyPlain, setNewKeyPlain] = useState<string | null>(null);
  const [adminPass, setAdminPass] = useState('');

  // Modulo creazione nuova chiave API
  const [keyLabel, setKeyLabel] = useState('Listino B2B Ricambi Auto');
  const [scopeRead, setScopeRead] = useState(true);
  const [scopePrices, setScopePrices] = useState(true);
  const [scopeItems, setScopeItems] = useState(false);

  // Modulo configurazione connettore outbound
  const [connName, setConnName] = useState('Listino Fornitore Automotive REST');
  const [connUrl, setConnUrl] = useState('https://api.ricambiauto.example.it/v1/listino');
  const [connHeader, setConnHeader] = useState('X-API-Key');
  const [connApiKey, setConnApiKey] = useState('');

  // Feed JSON manuale
  const [jsonFeed, setJsonFeed] = useState(() =>
    JSON.stringify(AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE, null, 2)
  );
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const [lastSync, setLastSync] = useState<ExternalSyncResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    const res = await onFetchExternalState();
    if (res.ok) {
      setKeys(res.keys ?? []);
      setConnectors(res.connectors ?? []);
    }
  }, [onFetchExternalState]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const scopes: ExternalApiKeySummary['scopes'] = [];
    if (scopeRead) scopes.push('items:read');
    if (scopePrices) scopes.push('prices:write');
    if (scopeItems) scopes.push('items:write');
    const res = await onCreateApiKey(keyLabel, scopes);
    if (res.ok) {
      if (res.keys) setKeys(res.keys);
      setNewKeyPlain(res.plainTextKey ?? null);
    }
  };

  const handleManualSync = async () => {
    setParseError(null);
    try {
      const parsed = JSON.parse(jsonFeed) as unknown;
      const list = Array.isArray(parsed)
        ? (parsed as PriceSkuUpdatePayload[])
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? ((parsed as { items: PriceSkuUpdatePayload[] }).items)
        : [];
      if (list.length === 0) {
        setParseError('Inserire un array JSON non vuoto di aggiornamenti SKU/prezzi.');
        return;
      }
      const res = await onRunManualSync(list, createIfMissing);
      if (res.ok && res.syncResult) {
        setLastSync(res.syncResult);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'JSON non valido.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#166534] pb-2">
        <div className="text-[#22d3ee] font-semibold">
          API870R — INTEGRAZIONE REST API ESTERNA PREZZI, CODICI ARTICOLI & OEM (SHA3-512)
        </div>
        <span className="text-xs text-[#22c55e]">
          Inbound: <code>GET /api/external/v1/items</code> ·{' '}
          <code>POST /api/external/v1/prices</code> · <code>PUT /api/external/v1/items</code>
        </span>
      </div>

      {!adminUnlocked && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await onLoginAdmin(adminPass);
            setAdminPass('');
          }}
          className="border border-[#facc15] bg-[#1a1402] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="text-[#fde047]">
            {adminStatus.configured
              ? 'Sblocca sessione Amministratore per emettere/revocare chiavi API e configurare connettori REST.'
              : 'Impostare prima la password admin in Personalizzazione (11).'}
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
                Sblocca Admin
              </button>
            </div>
          )}
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Chiavi API in ingresso */}
        <div className="lg:col-span-6 border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs">
          <div className="text-[#22d3ee] font-semibold border-b border-[#14532d] pb-1.5">
            CHIAVI REST API INBOUND (HASH SHA3-512 SERVER-SIDE)
          </div>

          <form onSubmit={handleGenerateKey} className="space-y-2.5">
            <div>
              <label className="block text-[#22d3ee] mb-1">Etichetta Sistema Esterno</label>
              <input
                type="text"
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                disabled={!adminUnlocked}
                className="erp-field w-full"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[#bbf7d0]">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={scopeRead}
                  onChange={(e) => setScopeRead(e.target.checked)}
                  disabled={!adminUnlocked}
                />
                items:read
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={scopePrices}
                  onChange={(e) => setScopePrices(e.target.checked)}
                  disabled={!adminUnlocked}
                />
                prices:write
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={scopeItems}
                  onChange={(e) => setScopeItems(e.target.checked)}
                  disabled={!adminUnlocked}
                />
                items:write
              </label>
            </div>
            <button
              type="submit"
              disabled={!adminUnlocked}
              className="px-3 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold disabled:opacity-40"
            >
              Genera Chiave API Esterna
            </button>
          </form>

          {newKeyPlain && (
            <div className="border border-[#fde047] bg-[#1a1402] p-2.5 space-y-1">
              <div className="text-[#fde047] font-semibold">
                CHIAVE GENERATA (copiare ora, non sarà più mostrabile):
              </div>
              <code className="block break-all text-[#f0fdf4] bg-black p-1.5 border border-[#166534]">
                {newKeyPlain}
              </code>
            </div>
          )}

          <div className="space-y-1.5 pt-2">
            {keys.length === 0 ? (
              <div className="text-[#22c55e]">Nessuna chiave API generata.</div>
            ) : (
              keys.map((k) => (
                <div
                  key={k.id}
                  className="flex flex-wrap items-center justify-between gap-2 border border-[#14532d] p-2"
                >
                  <div>
                    <div className="text-[#f0fdf4] font-semibold">
                      {k.label}{' '}
                      <span className={k.active ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                        [{k.active ? 'ATTIVA' : 'REVOCATA'}]
                      </span>
                    </div>
                    <div className="text-[11px] text-[#22c55e]">
                      Prefisso: <code>{k.keyPrefix}…</code> · Scope: {k.scopes.join(', ')}
                    </div>
                  </div>
                  {k.active && (
                    <button
                      type="button"
                      disabled={!adminUnlocked}
                      onClick={async () => {
                        const res = await onRevokeApiKey(k.id);
                        if (res.ok && res.keys) setKeys(res.keys);
                      }}
                      className="px-2 py-1 border border-[#f87171] text-[#f87171] hover:bg-[#450a0a] disabled:opacity-40"
                    >
                      Revoca
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Connettori REST in uscita */}
        <div className="lg:col-span-6 border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs">
          <div className="text-[#22d3ee] font-semibold border-b border-[#14532d] pb-1.5">
            CONNETTORI REST OUTBOUND (ANTI-SSRF & CREDENZIALI CIFRATE AES-256-GCM)
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await onSaveConnector({
                name: connName,
                endpointUrl: connUrl,
                authHeaderName: connHeader,
                apiKey: connApiKey.trim() || undefined,
              });
              if (res.ok && res.connectors) {
                setConnectors(res.connectors);
                setConnApiKey('');
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
          >
            <div className="sm:col-span-2">
              <label className="block text-[#22d3ee] mb-1">Nome Connettore Listino</label>
              <input
                type="text"
                value={connName}
                onChange={(e) => setConnName(e.target.value)}
                disabled={!adminUnlocked}
                className="erp-field w-full"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[#22d3ee] mb-1">Endpoint URL HTTPS/HTTP Pubblico</label>
              <input
                type="url"
                value={connUrl}
                onChange={(e) => setConnUrl(e.target.value)}
                disabled={!adminUnlocked}
                className="erp-field w-full"
              />
            </div>
            <div>
              <label className="block text-[#22d3ee] mb-1">Header Auth</label>
              <input
                type="text"
                value={connHeader}
                onChange={(e) => setConnHeader(e.target.value)}
                disabled={!adminUnlocked}
                className="erp-field w-full"
              />
            </div>
            <div>
              <label className="block text-[#22d3ee] mb-1">API Key Connettore</label>
              <input
                type="password"
                value={connApiKey}
                onChange={(e) => setConnApiKey(e.target.value)}
                disabled={!adminUnlocked}
                placeholder="Cifrata at-rest AES-256-GCM"
                className="erp-field w-full"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={!adminUnlocked}
                className="px-3 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold disabled:opacity-40"
              >
                Salva Connettore REST
              </button>
            </div>
          </form>

          <div className="space-y-1.5 pt-2">
            {connectors.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 border border-[#14532d] p-2"
              >
                <div>
                  <div className="text-[#f0fdf4] font-semibold">{c.name}</div>
                  <div className="text-[11px] text-[#22c55e] break-all">{c.endpointUrl}</div>
                  {c.lastSyncSummary && (
                    <div className="text-[11px] text-[#fde047]">{c.lastSyncSummary}</div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!adminUnlocked}
                  onClick={async () => {
                    const res = await onRunConnectorSync(c.id);
                    if (res.ok) {
                      if (res.connectors) setConnectors(res.connectors);
                      if (res.syncResult) setLastSync(res.syncResult);
                    }
                  }}
                  className="px-2.5 py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211] disabled:opacity-40"
                >
                  Esegui Pull
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Manual JSON Feed Sync */}
      <div className="border border-[#166534] bg-[#050d07] p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-1.5">
          <span className="text-[#22d3ee] font-semibold">
            SINCRONIZZAZIONE MASSIVA CODICI ARTICOLI / PREZZI DA FEED REST JSON
          </span>
          <label className="flex items-center gap-2 text-[#bbf7d0] cursor-pointer">
            <input
              type="checkbox"
              checked={createIfMissing}
              onChange={(e) => setCreateIfMissing(e.target.checked)}
            />
            Crea nuovi articoli se SKU assente
          </label>
        </div>

        <textarea
          rows={8}
          value={jsonFeed}
          onChange={(e) => setJsonFeed(e.target.value)}
          className="erp-field w-full font-mono text-xs"
        />

        {parseError && <div className="text-[#f87171] font-semibold">{parseError}</div>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleManualSync}
              className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534]"
            >
              Applica Aggiornamento Prezzi & Codici (REST Sync)
            </button>
            <button
              type="button"
              onClick={() =>
                setJsonFeed(JSON.stringify(AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE, null, 2))
              }
              className="px-3 py-1.5 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
            >
              Ripristina Feed Ricambi Auto
            </button>
          </div>
          {lastSync && (
            <span className="text-[#fde047] font-semibold">
              Esito: {lastSync.updatedCount} aggiornati · {lastSync.createdCount} creati ·{' '}
              {lastSync.skippedCount} saltati
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
