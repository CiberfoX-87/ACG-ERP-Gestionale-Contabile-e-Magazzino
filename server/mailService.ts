import dns from 'dns';
import fs from 'fs';
import net from 'net';
import path from 'path';
import nodemailer from 'nodemailer';
import type {
  MailAuthMode,
  MailConfigPublic,
  MailDispatchRecord,
} from '../src/types/accounting.ts';
import { ErpServerError } from './database.ts';
import { sharedQuantumCrypto } from './quantumCrypto.ts';

const MAIL_CONFIG_FILE = path.resolve(process.cwd(), 'data', 'acg-mail.json');
const MAX_DISPATCH_HISTORY = 100;

interface StoredMailConfig {
  enabled: boolean;
  providerLabel: string;
  authMode: MailAuthMode;
  host: string;
  port: number;
  secure: boolean;
  requireTls: boolean;
  rejectUnauthorized: boolean;
  fromName: string;
  fromEmail: string;
  username: string;
  smtpPassword?: string;
  oauthClientId: string;
  oauthTenantId?: string;
  oauthTokenUrl?: string;
  oauthScope?: string;
  oauthClientSecret?: string;
  oauthRefreshToken?: string;
  oauthAccessToken?: string;
  updatedAt?: string;
  lastTestAt?: string;
  lastTestStatus?: 'OK' | 'ERROR';
  lastTestMessage?: string;
  dispatches: MailDispatchRecord[];
}

const DEFAULT_MAIL_CONFIG: StoredMailConfig = {
  enabled: false,
  providerLabel: 'SMTP Aziendale / Microsoft 365 / Google Workspace',
  authMode: 'SMTP_STARTTLS',
  host: 'smtp.office365.com',
  port: 587,
  secure: false,
  requireTls: true,
  rejectUnauthorized: true,
  fromName: 'ACG ERP — Amministrazione',
  fromEmail: 'contabilita@azienda.it',
  username: '',
  oauthClientId: '',
  oauthTenantId: 'common',
  oauthTokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  oauthScope: 'https://outlook.office365.com/SMTP.Send offline_access',
  dispatches: [],
};

function sanitizeSingleLine(raw: string, maxLen = 200): string {
  return String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function validateEmailAddress(email: string): string {
  const clean = sanitizeSingleLine(email, 160);
  if (!/^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/.test(clean)) {
    throw new ErpServerError('CPF8201', `Indirizzo email non valido: "${clean || '(vuoto)'}".`);
  }
  return clean;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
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

async function assertSafeHttpsOAuthEndpoint(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ErpServerError('CPF8202', 'URL endpoint OAuth2 non valido.');
  }
  if (parsed.protocol !== 'https:') {
    throw new ErpServerError('CPF8202', 'L’endpoint token OAuth2 deve utilizzare HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ErpServerError('CPF8203', 'Endpoint OAuth2 su host locale o interno non consentito.');
  }
  if (net.isIP(host) && isPrivateOrLoopbackIp(host)) {
    throw new ErpServerError('CPF8203', 'Endpoint OAuth2 su indirizzo IP privato non consentito.');
  }
  try {
    const records = await dns.promises.lookup(host, { all: true });
    if (records.some((r) => isPrivateOrLoopbackIp(r.address))) {
      throw new ErpServerError('CPF8203', 'Risoluzione DNS endpoint OAuth2 verso IP privato bloccata.');
    }
  } catch (err) {
    if (err instanceof ErpServerError) throw err;
    throw new ErpServerError('CPF8204', `Impossibile risolvere l’host OAuth2 (${host}).`);
  }
  return parsed;
}

export class MailService {
  private filePath: string;
  private cfg: StoredMailConfig;

  constructor(filePath = MAIL_CONFIG_FILE) {
    this.filePath = filePath;
    this.cfg = this.load();
  }

  private load(): StoredMailConfig {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.persist(DEFAULT_MAIL_CONFIG);
        return structuredClone(DEFAULT_MAIL_CONFIG);
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredMailConfig>;
      return {
        ...DEFAULT_MAIL_CONFIG,
        ...parsed,
        dispatches: Array.isArray(parsed.dispatches) ? parsed.dispatches : [],
      };
    } catch {
      return structuredClone(DEFAULT_MAIL_CONFIG);
    }
  }

  private persist(next: StoredMailConfig): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private effectiveSmtpPassword(): string {
    return (
      (process.env.MAIL_SMTP_PASS ?? '').trim() ||
      sharedQuantumCrypto.unsealSecret(this.cfg.smtpPassword, 'mail:smtpPassword')
    );
  }

  private effectiveOauthClientSecret(): string {
    return (
      (process.env.MAIL_OAUTH_CLIENT_SECRET ?? '').trim() ||
      sharedQuantumCrypto.unsealSecret(this.cfg.oauthClientSecret, 'mail:oauthClientSecret')
    );
  }

  private effectiveOauthRefreshToken(): string {
    return (
      (process.env.MAIL_OAUTH_REFRESH_TOKEN ?? '').trim() ||
      sharedQuantumCrypto.unsealSecret(this.cfg.oauthRefreshToken, 'mail:oauthRefreshToken')
    );
  }

  private effectiveOauthAccessToken(): string {
    return sharedQuantumCrypto.unsealSecret(this.cfg.oauthAccessToken, 'mail:oauthAccessToken');
  }

  public getPublicConfig(): MailConfigPublic {
    return {
      enabled: this.cfg.enabled,
      providerLabel: this.cfg.providerLabel,
      authMode: this.cfg.authMode,
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      requireTls: this.cfg.requireTls,
      rejectUnauthorized: this.cfg.rejectUnauthorized,
      fromName: this.cfg.fromName,
      fromEmail: this.cfg.fromEmail,
      username: this.cfg.username,
      hasPassword: this.effectiveSmtpPassword().length > 0,
      oauthClientId: this.cfg.oauthClientId,
      oauthTenantId: this.cfg.oauthTenantId,
      oauthTokenUrl: this.cfg.oauthTokenUrl,
      oauthScope: this.cfg.oauthScope,
      hasOauthClientSecret: this.effectiveOauthClientSecret().length > 0,
      hasOauthRefreshToken: this.effectiveOauthRefreshToken().length > 0,
      hasOauthAccessToken: this.effectiveOauthAccessToken().length > 0,
      updatedAt: this.cfg.updatedAt,
      lastTestAt: this.cfg.lastTestAt,
      lastTestStatus: this.cfg.lastTestStatus,
      lastTestMessage: this.cfg.lastTestMessage,
    };
  }

  public getDispatches(): MailDispatchRecord[] {
    return this.cfg.dispatches;
  }

  public updateConfig(patch: {
    enabled?: boolean;
    providerLabel?: string;
    authMode?: MailAuthMode;
    host?: string;
    port?: number;
    secure?: boolean;
    requireTls?: boolean;
    rejectUnauthorized?: boolean;
    fromName?: string;
    fromEmail?: string;
    username?: string;
    smtpPassword?: string;
    clearSmtpPassword?: boolean;
    oauthClientId?: string;
    oauthTenantId?: string;
    oauthTokenUrl?: string;
    oauthScope?: string;
    oauthClientSecret?: string;
    oauthRefreshToken?: string;
    oauthAccessToken?: string;
    clearOauthSecrets?: boolean;
  }): MailConfigPublic {
    const authMode = patch.authMode ?? this.cfg.authMode;
    const validModes: MailAuthMode[] = [
      'SMTP_PLAIN',
      'SMTP_STARTTLS',
      'SMTP_SSL',
      'OAUTH2_GOOGLE',
      'OAUTH2_MICROSOFT',
      'OAUTH2_CUSTOM',
    ];
    if (!validModes.includes(authMode)) {
      throw new ErpServerError('CPF8205', 'Modalità autenticazione mail non valida.');
    }

    const host = sanitizeSingleLine(patch.host ?? this.cfg.host, 120).toLowerCase();
    if (!host || /[^a-z0-9.-]/.test(host)) {
      throw new ErpServerError('CPF8206', 'Host server SMTP non valido.');
    }

    const port = Number(patch.port ?? this.cfg.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new ErpServerError('CPF8207', 'Porta SMTP non valida (1–65535).');
    }

    const fromEmail = patch.fromEmail
      ? validateEmailAddress(patch.fromEmail)
      : this.cfg.fromEmail;

    let oauthTokenUrl = patch.oauthTokenUrl ?? this.cfg.oauthTokenUrl;
    if (authMode === 'OAUTH2_GOOGLE' && !patch.oauthTokenUrl) {
      oauthTokenUrl = 'https://oauth2.googleapis.com/token';
    } else if (authMode === 'OAUTH2_MICROSOFT' && !patch.oauthTokenUrl) {
      const tenant = sanitizeSingleLine(patch.oauthTenantId ?? this.cfg.oauthTenantId ?? 'common', 64) || 'common';
      oauthTokenUrl = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
    }
    if (authMode.startsWith('OAUTH2_') && oauthTokenUrl) {
      try {
        const u = new URL(oauthTokenUrl);
        const h = u.hostname.toLowerCase();
        if (
          u.protocol !== 'https:' ||
          h === 'localhost' ||
          h.endsWith('.local') ||
          h.endsWith('.internal') ||
          (net.isIP(h) && isPrivateOrLoopbackIp(h))
        ) {
          throw new ErpServerError('CPF8203', 'Endpoint OAuth2 deve usare HTTPS verso host pubblico valido.');
        }
      } catch (err) {
        if (err instanceof ErpServerError) throw err;
        throw new ErpServerError('CPF8202', 'URL endpoint OAuth2 non valido.');
      }
    }

    const next: StoredMailConfig = {
      ...this.cfg,
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : this.cfg.enabled,
      providerLabel: sanitizeSingleLine(patch.providerLabel ?? this.cfg.providerLabel, 100),
      authMode,
      host,
      port,
      secure:
        authMode === 'SMTP_SSL'
          ? true
          : typeof patch.secure === 'boolean'
          ? patch.secure
          : this.cfg.secure,
      requireTls:
        authMode === 'SMTP_STARTTLS' || authMode.startsWith('OAUTH2_')
          ? true
          : typeof patch.requireTls === 'boolean'
          ? patch.requireTls
          : this.cfg.requireTls,
      rejectUnauthorized:
        typeof patch.rejectUnauthorized === 'boolean'
          ? patch.rejectUnauthorized
          : this.cfg.rejectUnauthorized,
      fromName: sanitizeSingleLine(patch.fromName ?? this.cfg.fromName, 100),
      fromEmail,
      username: sanitizeSingleLine(patch.username ?? this.cfg.username, 160),
      smtpPassword: patch.clearSmtpPassword
        ? undefined
        : patch.smtpPassword && patch.smtpPassword.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.smtpPassword, 'mail:smtpPassword')
        : this.cfg.smtpPassword
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.smtpPassword, 'mail:smtpPassword'),
            'mail:smtpPassword'
          )
        : undefined,
      oauthClientId: sanitizeSingleLine(patch.oauthClientId ?? this.cfg.oauthClientId, 180),
      oauthTenantId: sanitizeSingleLine(patch.oauthTenantId ?? this.cfg.oauthTenantId ?? 'common', 64),
      oauthTokenUrl: oauthTokenUrl ? sanitizeSingleLine(oauthTokenUrl, 240) : undefined,
      oauthScope: sanitizeSingleLine(patch.oauthScope ?? this.cfg.oauthScope ?? '', 240),
      oauthClientSecret: patch.clearOauthSecrets
        ? undefined
        : patch.oauthClientSecret && patch.oauthClientSecret.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.oauthClientSecret.trim(), 'mail:oauthClientSecret')
        : this.cfg.oauthClientSecret
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.oauthClientSecret, 'mail:oauthClientSecret'),
            'mail:oauthClientSecret'
          )
        : undefined,
      oauthRefreshToken: patch.clearOauthSecrets
        ? undefined
        : patch.oauthRefreshToken && patch.oauthRefreshToken.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.oauthRefreshToken.trim(), 'mail:oauthRefreshToken')
        : this.cfg.oauthRefreshToken
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.oauthRefreshToken, 'mail:oauthRefreshToken'),
            'mail:oauthRefreshToken'
          )
        : undefined,
      oauthAccessToken: patch.clearOauthSecrets
        ? undefined
        : patch.oauthAccessToken && patch.oauthAccessToken.trim().length > 0
        ? sharedQuantumCrypto.sealSecret(patch.oauthAccessToken.trim(), 'mail:oauthAccessToken')
        : this.cfg.oauthAccessToken
        ? sharedQuantumCrypto.sealSecret(
            sharedQuantumCrypto.unsealSecret(this.cfg.oauthAccessToken, 'mail:oauthAccessToken'),
            'mail:oauthAccessToken'
          )
        : undefined,
      updatedAt: new Date().toISOString(),
    };

    this.cfg = next;
    this.persist(this.cfg);
    return this.getPublicConfig();
  }

  private async resolveOAuthAccessToken(): Promise<string | undefined> {
    const directToken = this.effectiveOauthAccessToken();
    if (directToken.trim()) {
      return directToken.trim();
    }
    const clientSecret = this.effectiveOauthClientSecret();
    const refreshToken = this.effectiveOauthRefreshToken();
    if (!this.cfg.oauthClientId || !clientSecret || !this.cfg.oauthTokenUrl) {
      return undefined;
    }

    const tokenUrl = await assertSafeHttpsOAuthEndpoint(this.cfg.oauthTokenUrl);
    const params = new URLSearchParams();
    params.set('client_id', this.cfg.oauthClientId);
    params.set('client_secret', clientSecret);
    if (refreshToken) {
      params.set('grant_type', 'refresh_token');
      params.set('refresh_token', refreshToken);
    } else {
      params.set('grant_type', 'client_credentials');
      if (this.cfg.oauthScope) params.set('scope', this.cfg.oauthScope);
    }

    const resp = await fetch(tokenUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      redirect: 'manual',
    });
    if (!resp.ok) {
      throw new ErpServerError(
        'CPF8208',
        `Scambio token OAuth2 rifiutato dal provider (HTTP ${resp.status}).`
      );
    }
    const json = (await resp.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new ErpServerError('CPF8208', 'Risposta OAuth2 priva di access_token.');
    }
    return json.access_token;
  }

  private async createTransporter() {
    if (this.cfg.authMode.startsWith('OAUTH2_')) {
      const accessToken = await this.resolveOAuthAccessToken();
      if (!this.cfg.username) {
        throw new ErpServerError('CPF8209', 'Specificare l’account email (username) per XOAUTH2.');
      }
      if (!accessToken && !this.effectiveOauthRefreshToken()) {
        throw new ErpServerError(
          'CPF8209',
          'Configurare Access Token oppure Client ID + Client Secret + Refresh Token OAuth2.'
        );
      }
      return nodemailer.createTransport({
        host: this.cfg.host,
        port: this.cfg.port,
        secure: this.cfg.secure,
        requireTLS: this.cfg.requireTls,
        tls: { rejectUnauthorized: this.cfg.rejectUnauthorized },
        auth: {
          type: 'OAuth2',
          user: this.cfg.username,
          clientId: this.cfg.oauthClientId || undefined,
          clientSecret: this.effectiveOauthClientSecret() || undefined,
          refreshToken: this.effectiveOauthRefreshToken() || undefined,
          accessToken,
        },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
      });
    }

    const pass = this.effectiveSmtpPassword();
    if (this.cfg.username && !pass) {
      throw new ErpServerError(
        'CPF8210',
        'Password SMTP mancante (impostarla in configurazione o tramite MAIL_SMTP_PASS).'
      );
    }

    return nodemailer.createTransport({
      host: this.cfg.host,
      port: this.cfg.port,
      secure: this.cfg.secure,
      requireTLS: this.cfg.requireTls,
      tls: { rejectUnauthorized: this.cfg.rejectUnauthorized },
      auth: this.cfg.username ? { user: this.cfg.username, pass } : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
    });
  }

  public async testConnection(): Promise<{ ok: boolean; message: string; config: MailConfigPublic }> {
    const now = new Date().toISOString();
    try {
      const transporter = await this.createTransporter();
      await transporter.verify();
      this.cfg.lastTestAt = now;
      this.cfg.lastTestStatus = 'OK';
      this.cfg.lastTestMessage = `Connessione ${this.cfg.authMode} verso ${this.cfg.host}:${this.cfg.port} verificata.`;
      this.persist(this.cfg);
      return {
        ok: true,
        message: `CPC8201: ${this.cfg.lastTestMessage}`,
        config: this.getPublicConfig(),
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Errore connessione SMTP/OAuth2.';
      this.cfg.lastTestAt = now;
      this.cfg.lastTestStatus = 'ERROR';
      this.cfg.lastTestMessage = sanitizeSingleLine(detail, 220);
      this.persist(this.cfg);
      return {
        ok: false,
        message: `CPF8211: Test connessione fallito (${this.cfg.lastTestMessage}).`,
        config: this.getPublicConfig(),
      };
    }
  }

  public async sendMail(payload: {
    to: string;
    subject: string;
    textBody: string;
    simulateIfDisabled?: boolean;
  }): Promise<{ record: MailDispatchRecord; message: string }> {
    const to = validateEmailAddress(payload.to);
    const subject = sanitizeSingleLine(payload.subject, 180);
    if (!subject) {
      throw new ErpServerError('CPF8212', 'Oggetto email obbligatorio.');
    }
    const textBody = String(payload.textBody ?? '').slice(0, 20000);
    if (!textBody.trim()) {
      throw new ErpServerError('CPF8212', 'Corpo email obbligatorio.');
    }

    const now = new Date().toISOString();
    if (!this.cfg.enabled) {
      if (payload.simulateIfDisabled === false) {
        throw new ErpServerError(
          'CPF8213',
          'Canale invio email disabilitato. Abilitarlo nella sezione Email SMTP / OAuth2.'
        );
      }
      const record: MailDispatchRecord = {
        id: `mail-${Date.now()}`,
        sentAt: now,
        to,
        subject,
        authMode: this.cfg.authMode,
        status: 'SIMULATED',
        messageId: `<sim-${Date.now()}@acg-erp.local>`,
      };
      this.cfg.dispatches = [record, ...this.cfg.dispatches].slice(0, MAX_DISPATCH_HISTORY);
      this.persist(this.cfg);
      return {
        record,
        message: `CPC8202: Invio email simulato in coda locale verso ${to} (abilitare il relay SMTP/OAuth2 per la consegna reale).`,
      };
    }

    try {
      const transporter = await this.createTransporter();
      const safeFromName = sanitizeSingleLine(this.cfg.fromName, 80).replace(/["\\<>]/g, '').trim() || 'ACG ERP';
      const info = await transporter.sendMail({
        from: `"${safeFromName}" <${this.cfg.fromEmail}>`,
        to,
        subject,
        text: textBody,
      });
      const record: MailDispatchRecord = {
        id: `mail-${Date.now()}`,
        sentAt: now,
        to,
        subject,
        authMode: this.cfg.authMode,
        status: 'SENT',
        messageId: info.messageId,
      };
      this.cfg.dispatches = [record, ...this.cfg.dispatches].slice(0, MAX_DISPATCH_HISTORY);
      this.persist(this.cfg);
      return {
        record,
        message: `CPC8203: Email trasmessa via ${this.cfg.authMode} a ${to} (ID ${info.messageId}).`,
      };
    } catch (err) {
      const errMsg = sanitizeSingleLine(
        err instanceof Error ? err.message : 'Errore trasmissione SMTP/OAuth2.',
        220
      );
      const record: MailDispatchRecord = {
        id: `mail-${Date.now()}`,
        sentAt: now,
        to,
        subject,
        authMode: this.cfg.authMode,
        status: 'ERROR',
        error: errMsg,
      };
      this.cfg.dispatches = [record, ...this.cfg.dispatches].slice(0, MAX_DISPATCH_HISTORY);
      this.persist(this.cfg);
      throw new ErpServerError('CPF8214', `Invio email fallito: ${errMsg}`, 502);
    }
  }
}
