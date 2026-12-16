import crypto from 'crypto';
import dns from 'dns';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type {
  ExternalApiKeySummary,
  ExternalRestConnector,
  PriceSkuUpdatePayload,
} from '../src/types/accounting.ts';
import { ErpServerError } from './database.ts';
import { sharedQuantumCrypto } from './quantumCrypto.ts';

const EXTERNAL_API_FILE = path.resolve(process.cwd(), 'data', 'acg-external-api.json');

interface StoredApiKey extends ExternalApiKeySummary {
  keyHash: string;
}

interface StoredConnector extends ExternalRestConnector {
  apiKey?: string;
}

interface ExternalApiStore {
  keys: StoredApiKey[];
  connectors: StoredConnector[];
}

const DEFAULT_STORE: ExternalApiStore = {
  keys: [],
  connectors: [
    {
      id: 'conn-tecdoc-autoricambi',
      name: 'Listino Ricambi Auto OEM / Aftermarket (Feed REST)',
      endpointUrl: 'https://api.ricambiauto.example.it/v1/listino',
      method: 'GET',
      authHeaderName: 'X-API-Key',
      hasApiKey: false,
      skuField: 'sku',
      priceField: 'sellingPrice',
      costField: 'averageCost',
      barcodeField: 'barcode',
      oemField: 'oemCode',
      active: true,
    },
  ],
};

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    return (
      low === '::1' ||
      low === '::' ||
      low.startsWith('fe80:') ||
      low.startsWith('fc') ||
      low.startsWith('fd') ||
      low.startsWith('::ffff:127.') ||
      low.startsWith('::ffff:10.') ||
      low.startsWith('::ffff:169.254.') ||
      low.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

export async function assertSafeExternalRestUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ErpServerError('CPF8301', 'URL connettore REST esterno non valido.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ErpServerError('CPF8301', 'Protocollo REST non consentito (usare https:// o http://).');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ErpServerError('CPF8302', 'Indirizzi loopback o interni bloccati (protezione anti-SSRF).');
  }
  if (net.isIP(host) && isPrivateIp(host)) {
    throw new ErpServerError('CPF8302', 'Indirizzi IP privati/metadata bloccati (protezione anti-SSRF).');
  }

  try {
    const addrs = await dns.promises.lookup(host, { all: true });
    if (addrs.some((a) => isPrivateIp(a.address))) {
      throw new ErpServerError(
        'CPF8302',
        `Risoluzione DNS verso IP privato bloccata per ${host} (protezione anti-SSRF).`
      );
    }
  } catch (err) {
    if (err instanceof ErpServerError) throw err;
    throw new ErpServerError('CPF8303', `Impossibile risolvere host remoto "${host}".`);
  }
  return parsed;
}

function hashKey(rawKey: string, alg: 'sha3-512' | 'sha256' = 'sha3-512'): string {
  return crypto.createHash(alg).update(rawKey, 'utf8').digest('hex');
}

const FORBIDDEN_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeConnectorField(raw: string | undefined, fallback: string): string {
  const clean = (raw ?? fallback).trim().slice(0, 48);
  if (!clean) return fallback;
  if (FORBIDDEN_FIELD_KEYS.has(clean)) {
    throw new ErpServerError(
      'CPF8307',
      `Nome campo mappatura "${clean}" non consentito per ragioni di sicurezza.`
    );
  }
  return clean;
}

function readOwnProperty(rec: Record<string, unknown>, field: string): unknown {
  if (!field || FORBIDDEN_FIELD_KEYS.has(field)) return undefined;
  return Object.hasOwn(rec, field) ? rec[field] : undefined;
}

export class ExternalApiService {
  private filePath: string;
  private store: ExternalApiStore;

  constructor(filePath = EXTERNAL_API_FILE) {
    this.filePath = filePath;
    this.store = this.load();
  }

  private load(): ExternalApiStore {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.persist(DEFAULT_STORE);
        return structuredClone(DEFAULT_STORE);
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<ExternalApiStore>;
      return {
        keys: Array.isArray(parsed.keys) ? parsed.keys : [],
        connectors:
          Array.isArray(parsed.connectors) && parsed.connectors.length > 0
            ? parsed.connectors
            : structuredClone(DEFAULT_STORE.connectors),
      };
    } catch {
      return structuredClone(DEFAULT_STORE);
    }
  }

  private persist(next: ExternalApiStore): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  public listKeys(): ExternalApiKeySummary[] {
    return this.store.keys.map(({ keyHash: _omit, ...summary }) => summary);
  }

  public createApiKey(
    label: string,
    scopes: ExternalApiKeySummary['scopes']
  ): { keySummary: ExternalApiKeySummary; plainTextKey: string } {
    const cleanLabel = String(label ?? '').trim().slice(0, 80);
    if (!cleanLabel) {
      throw new ErpServerError('CPF8304', 'Specificare un nome descrittivo per la chiave API.');
    }
    const validScopes: ExternalApiKeySummary['scopes'] = scopes.filter(
      (s): s is 'items:read' | 'items:write' | 'prices:write' =>
        s === 'items:read' || s === 'items:write' || s === 'prices:write'
    );
    if (validScopes.length === 0) {
      throw new ErpServerError('CPF8305', 'Selezionare almeno uno scope operativo per la chiave.');
    }

    const secret = `acg_ext_${crypto.randomBytes(24).toString('base64url')}`;
    const keyHash = hashKey(secret);
    const created: StoredApiKey = {
      id: `extk-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      label: cleanLabel,
      keyPrefix: secret.slice(0, 14),
      scopes: validScopes,
      active: true,
      createdAt: new Date().toISOString(),
      keyHash,
    };

    this.store.keys = [created, ...this.store.keys];
    this.persist(this.store);

    const { keyHash: _omit, ...keySummary } = created;
    return { keySummary, plainTextKey: secret };
  }

  public revokeApiKey(id: string): ExternalApiKeySummary[] {
    const target = this.store.keys.find((k) => k.id === id);
    if (!target) {
      throw new ErpServerError('CPF8306', 'Chiave API esterna non trovata.', 404);
    }
    target.active = false;
    this.persist(this.store);
    return this.listKeys();
  }

  public verifyApiKey(
    rawKey: string | undefined,
    requiredScope: 'items:read' | 'items:write' | 'prices:write'
  ): ExternalApiKeySummary | null {
    if (!rawKey || !rawKey.trim()) return null;
    const cleanKey = rawKey.trim();
    const candidateSha3 = Buffer.from(hashKey(cleanKey, 'sha3-512'), 'hex');
    const candidateSha256 = Buffer.from(hashKey(cleanKey, 'sha256'), 'hex');
    for (const key of this.store.keys) {
      if (!key.active) continue;
      const storedHash = Buffer.from(key.keyHash, 'hex');
      const candidateHash = storedHash.length === 32 ? candidateSha256 : candidateSha3;
      if (
        candidateHash.length === storedHash.length &&
        crypto.timingSafeEqual(candidateHash, storedHash)
      ) {
        if (!key.scopes.includes(requiredScope) && !key.scopes.includes('items:write')) {
          return null;
        }
        key.lastUsedAt = new Date().toISOString();
        this.persist(this.store);
        const { keyHash: _omit, ...summary } = key;
        return summary;
      }
    }
    return null;
  }

  public listConnectors(): ExternalRestConnector[] {
    return this.store.connectors.map(({ apiKey: _omit, ...rest }) => rest);
  }

  public upsertConnector(payload: {
    id?: string;
    name: string;
    endpointUrl: string;
    method?: 'GET' | 'POST';
    authHeaderName?: string;
    apiKey?: string;
    skuField?: string;
    priceField?: string;
    costField?: string;
    barcodeField?: string;
    oemField?: string;
    active?: boolean;
  }): ExternalRestConnector[] {
    const name = String(payload.name ?? '').trim().slice(0, 80);
    const endpointUrl = String(payload.endpointUrl ?? '').trim().slice(0, 260);
    if (!name || !endpointUrl) {
      throw new ErpServerError('CPF8307', 'Nome e URL endpoint del connettore REST sono obbligatori.');
    }
    let parsed: URL;
    try {
      parsed = new URL(endpointUrl);
    } catch {
      throw new ErpServerError('CPF8301', 'Formato URL connettore non valido.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new ErpServerError('CPF8301', 'Usare un URL http:// o https:// valido.');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      (net.isIP(host) && isPrivateIp(host))
    ) {
      throw new ErpServerError(
        'CPF8302',
        'Indirizzi locali o privati bloccati su connettore REST (protezione anti-SSRF).'
      );
    }

    const existing = payload.id
      ? this.store.connectors.find((c) => c.id === payload.id)
      : undefined;

    const existingUnsealedKey = existing?.apiKey
      ? sharedQuantumCrypto.unsealSecret(existing.apiKey, 'external:connectorKey')
      : undefined;

    const record: StoredConnector = {
      id: existing?.id ?? `conn-${Date.now()}`,
      name,
      endpointUrl,
      method: payload.method === 'POST' ? 'POST' : 'GET',
      authHeaderName: (payload.authHeaderName || 'X-API-Key').replace(/[^A-Za-z0-9-]/g, '').slice(0, 48) || 'X-API-Key',
      apiKey: payload.apiKey?.trim()
        ? sharedQuantumCrypto.sealSecret(payload.apiKey.trim(), 'external:connectorKey')
        : existingUnsealedKey
        ? sharedQuantumCrypto.sealSecret(existingUnsealedKey, 'external:connectorKey')
        : undefined,
      hasApiKey: Boolean(payload.apiKey?.trim() || existingUnsealedKey),
      skuField: sanitizeConnectorField(payload.skuField, 'sku'),
      priceField: sanitizeConnectorField(payload.priceField, 'sellingPrice'),
      costField: sanitizeConnectorField(payload.costField, 'averageCost'),
      barcodeField: sanitizeConnectorField(payload.barcodeField, 'barcode'),
      oemField: sanitizeConnectorField(payload.oemField, 'oemCode'),
      active: typeof payload.active === 'boolean' ? payload.active : true,
      lastSyncAt: existing?.lastSyncAt,
      lastSyncSummary: existing?.lastSyncSummary,
    };

    if (existing) {
      this.store.connectors = this.store.connectors.map((c) =>
        c.id === existing.id ? record : c
      );
    } else {
      this.store.connectors = [record, ...this.store.connectors];
    }
    this.persist(this.store);
    return this.listConnectors();
  }

  public async pullFromConnector(connectorId: string): Promise<{
    connectorName: string;
    items: PriceSkuUpdatePayload[];
  }> {
    const conn = this.store.connectors.find((c) => c.id === connectorId);
    if (!conn) {
      throw new ErpServerError('CPF8308', 'Connettore REST non trovato.', 404);
    }
    const safeUrl = await assertSafeExternalRestUrl(conn.endpointUrl);
    const headers: Record<string, string> = { Accept: 'application/json' };
    const clearApiKey = sharedQuantumCrypto.unsealSecret(conn.apiKey, 'external:connectorKey');
    if (clearApiKey && conn.authHeaderName) {
      headers[conn.authHeaderName] = clearApiKey;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const resp = await fetch(safeUrl.toString(), {
        method: conn.method,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        throw new ErpServerError(
          'CPF8302',
          `Redirect HTTP ${resp.status} bloccato su "${conn.name}" (protezione anti-SSRF).`,
          502
        );
      }
      if (!resp.ok) {
        throw new ErpServerError(
          'CPF8309',
          `Endpoint REST "${conn.name}" ha risposto HTTP ${resp.status}.`,
          502
        );
      }
      const rawJson = (await resp.json()) as unknown;
      const list = Array.isArray(rawJson)
        ? rawJson
        : rawJson && typeof rawJson === 'object' && Array.isArray((rawJson as { items?: unknown }).items)
        ? (rawJson as { items: unknown[] }).items
        : [];

      const items: PriceSkuUpdatePayload[] = [];
      for (const row of list.slice(0, 5000)) {
        if (!row || typeof row !== 'object') continue;
        const rec = row as Record<string, unknown>;
        const sku = String(readOwnProperty(rec, conn.skuField) ?? '').trim().toUpperCase();
        if (!sku) continue;
        const priceVal = Number(readOwnProperty(rec, conn.priceField));
        const costVal = conn.costField ? Number(readOwnProperty(rec, conn.costField)) : NaN;
        const rawBarcode = conn.barcodeField ? readOwnProperty(rec, conn.barcodeField) : undefined;
        const rawOem = conn.oemField ? readOwnProperty(rec, conn.oemField) : undefined;
        items.push({
          sku,
          sellingPrice: Number.isFinite(priceVal) && priceVal >= 0 ? priceVal : undefined,
          averageCost: Number.isFinite(costVal) && costVal >= 0 ? costVal : undefined,
          barcode: rawBarcode ? String(rawBarcode) : undefined,
          oemCode: rawOem ? String(rawOem) : undefined,
          name: Object.hasOwn(rec, 'name') && typeof rec.name === 'string' ? rec.name : undefined,
          manufacturer:
            Object.hasOwn(rec, 'manufacturer') && typeof rec.manufacturer === 'string'
              ? rec.manufacturer
              : undefined,
        });
      }

      conn.lastSyncAt = new Date().toISOString();
      conn.lastSyncSummary = `${items.length} articoli ricevuti da ${safeUrl.hostname}`;
      this.persist(this.store);
      return { connectorName: conn.name, items };
    } catch (err) {
      if (err instanceof ErpServerError) throw err;
      throw new ErpServerError(
        'CPF8310',
        `Errore connessione connettore "${conn.name}": ${err instanceof Error ? err.message : 'rete non raggiungibile'}`,
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }

  public recordConnectorRun(connectorId: string, summary: string): ExternalRestConnector[] {
    const conn = this.store.connectors.find((c) => c.id === connectorId);
    if (conn) {
      conn.lastSyncAt = new Date().toISOString();
      conn.lastSyncSummary = summary;
      this.persist(this.store);
    }
    return this.listConnectors();
  }
}
