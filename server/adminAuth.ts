import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ErpServerError } from './database.ts';

export type AdminAuthMode = 'ENV' | 'CONFIG_FILE' | 'CLAIMED' | 'UNCLAIMED';

export interface AdminStatusInfo {
  mode: AdminAuthMode;
  configured: boolean;
  configFilePath: string;
}

interface StoredAdminCredential {
  passwordHash: string;
  salt: string;
  updatedAt: string;
}

interface DedicatedConfigCredential {
  adminPassword?: string;
  adminPasswordHash?: string;
  salt?: string;
  sessionSecret?: string;
}

const DEFAULT_ADMIN_FILE = path.resolve(process.cwd(), 'data', 'acg-admin.json');
const DEFAULT_CONFIG_FILE = path.resolve(process.cwd(), 'config', 'admin.config.json');
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 ore
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 60 * 1000; // 60 secondi
const EPHEMERAL_SECRET = crypto.randomBytes(32);

export class AdminAuthService {
  private adminFile: string;
  private configFile: string;
  private envPasscodeOverride?: string;
  private cachedRecord: StoredAdminCredential | null = null;
  private failedAttempts = 0;
  private lockoutUntil = 0;

  constructor(
    adminFile = DEFAULT_ADMIN_FILE,
    envPasscodeOverride?: string,
    configFile?: string
  ) {
    this.adminFile = adminFile;
    this.envPasscodeOverride = envPasscodeOverride;
    const envConfigPath = (process.env.ADMIN_CONFIG_FILE ?? '').trim();
    this.configFile =
      configFile ??
      (envConfigPath ? path.resolve(process.cwd(), envConfigPath) : DEFAULT_CONFIG_FILE);
    this.cachedRecord = this.loadCredential();
  }

  private getEnvPasscode(): string {
    if (typeof this.envPasscodeOverride === 'string') {
      return this.envPasscodeOverride;
    }
    return process.env.ADMIN_PASSCODE ?? '';
  }

  private loadDedicatedConfig(): DedicatedConfigCredential | null {
    try {
      if (!fs.existsSync(this.configFile)) return null;
      const raw = fs.readFileSync(this.configFile, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return null;

      const adminPassword =
        typeof parsed.adminPassword === 'string' && parsed.adminPassword.trim().length > 0
          ? parsed.adminPassword
          : undefined;

      const hasHashPair =
        typeof parsed.adminPasswordHash === 'string' &&
        /^[0-9a-f]{128}$/i.test(parsed.adminPasswordHash.trim()) &&
        typeof parsed.salt === 'string' &&
        parsed.salt.trim().length >= 8;

      const sessionSecret =
        typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.trim().length >= 16
          ? parsed.sessionSecret.trim()
          : undefined;

      if (!adminPassword && !hasHashPair && !sessionSecret) {
        return null;
      }

      return {
        adminPassword,
        adminPasswordHash: hasHashPair ? String(parsed.adminPasswordHash).trim().toLowerCase() : undefined,
        salt: hasHashPair ? String(parsed.salt).trim() : undefined,
        sessionSecret,
      };
    } catch {
      return null;
    }
  }

  private getDisplayConfigPath(): string {
    const cwd = process.cwd();
    const resolved = path.resolve(this.configFile);
    if (resolved.startsWith(cwd + path.sep)) {
      return path.relative(cwd, resolved).replace(/\\/g, '/');
    }
    return path.basename(resolved);
  }

  private getSigningKey(): Buffer {
    const rawSecret = (process.env.SESSION_SECRET ?? '').trim();
    if (rawSecret.length >= 16) {
      return crypto.createHash('sha3-512').update(rawSecret).digest();
    }
    const cfg = this.loadDedicatedConfig();
    if (cfg?.sessionSecret) {
      return crypto.createHash('sha3-512').update(cfg.sessionSecret).digest();
    }
    return EPHEMERAL_SECRET;
  }

  private loadCredential(): StoredAdminCredential | null {
    try {
      if (!fs.existsSync(this.adminFile)) return null;
      const raw = fs.readFileSync(this.adminFile, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
      if (
        parsed &&
        typeof parsed.passwordHash === 'string' &&
        parsed.passwordHash.length === 128 &&
        typeof parsed.salt === 'string' &&
        parsed.salt.length >= 16
      ) {
        return {
          passwordHash: parsed.passwordHash,
          salt: parsed.salt,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private persistCredential(record: StoredAdminCredential): void {
    const dir = path.dirname(this.adminFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.adminFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.adminFile);
    this.cachedRecord = record;
  }

  public getMode(): AdminAuthMode {
    if (this.getEnvPasscode().trim().length > 0) return 'ENV';
    const cfg = this.loadDedicatedConfig();
    if (cfg && (cfg.adminPassword || (cfg.adminPasswordHash && cfg.salt))) {
      return 'CONFIG_FILE';
    }
    if (this.cachedRecord) return 'CLAIMED';
    return 'UNCLAIMED';
  }

  public getStatus(): AdminStatusInfo {
    const mode = this.getMode();
    return {
      mode,
      configured: mode !== 'UNCLAIMED',
      configFilePath: this.getDisplayConfigPath(),
    };
  }

  private validatePasswordPolicy(password: string): string {
    if (typeof password !== 'string') {
      throw new ErpServerError('CPF9103', 'Password amministratore non valida.');
    }
    if (password.length < 6 || password.length > 128) {
      throw new ErpServerError(
        'CPF9104',
        'La password amministratore deve avere tra 6 e 128 caratteri.'
      );
    }
    return password;
  }

  private assertNotLockedOut(): void {
    const now = Date.now();
    if (this.lockoutUntil > now) {
      const remainingSec = Math.max(1, Math.ceil((this.lockoutUntil - now) / 1000));
      throw new ErpServerError(
        'CPF9108',
        `Troppi tentativi di accesso falliti. Riprovare tra ${remainingSec} secondi.`,
        429
      );
    }
    if (this.lockoutUntil !== 0 && now >= this.lockoutUntil) {
      this.lockoutUntil = 0;
      this.failedAttempts = 0;
    }
  }

  private recordFailedAttempt(): never {
    this.failedAttempts += 1;
    if (this.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      this.lockoutUntil = Date.now() + LOCKOUT_WINDOW_MS;
      throw new ErpServerError(
        'CPF9108',
        'Troppi tentativi di accesso errati (5/5). Accesso temporaneamente bloccato per 60 secondi.',
        429
      );
    }
    throw new ErpServerError(
      'CPF9102',
      'Password di amministrazione non corretta. Accesso negato.',
      401
    );
  }

  private resetLockout(): void {
    this.failedAttempts = 0;
    this.lockoutUntil = 0;
  }

  private verifyPassword(password: string): boolean {
    if (typeof password !== 'string' || password.length === 0) return false;
    const mode = this.getMode();
    if (mode === 'UNCLAIMED') return false;

    if (mode === 'ENV') {
      const expected = this.getEnvPasscode();
      const digestInput = crypto.createHash('sha3-512').update(password).digest();
      const digestExpected = crypto.createHash('sha3-512').update(expected).digest();
      return crypto.timingSafeEqual(digestInput, digestExpected);
    }

    if (mode === 'CONFIG_FILE') {
      const cfg = this.loadDedicatedConfig();
      if (!cfg) return false;
      if (cfg.adminPasswordHash && cfg.salt) {
        const derived = crypto.scryptSync(password, cfg.salt, 64, {
          N: 32768,
          r: 8,
          p: 1,
          maxmem: 64 * 1024 * 1024,
        });
        const stored = Buffer.from(cfg.adminPasswordHash, 'hex');
        if (derived.length !== stored.length) return false;
        if (crypto.timingSafeEqual(derived, stored)) return true;
        // Ripiego per hash precalcolati con parametro scrypt predefinito Node N=16384
        const legacyDerived = crypto.scryptSync(password, cfg.salt, 64);
        return legacyDerived.length === stored.length && crypto.timingSafeEqual(legacyDerived, stored);
      }
      if (cfg.adminPassword) {
        const digestInput = crypto.createHash('sha3-512').update(password).digest();
        const digestExpected = crypto.createHash('sha3-512').update(cfg.adminPassword).digest();
        return crypto.timingSafeEqual(digestInput, digestExpected);
      }
      return false;
    }

    const record = this.cachedRecord;
    if (!record) return false;
    const derived = crypto.scryptSync(password, record.salt, 64, {
      N: 32768,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    const stored = Buffer.from(record.passwordHash, 'hex');
    if (derived.length === stored.length && crypto.timingSafeEqual(derived, stored)) return true;
    const legacyDerived = crypto.scryptSync(password, record.salt, 64);
    return legacyDerived.length === stored.length && crypto.timingSafeEqual(legacyDerived, stored);
  }

  private issueToken(): { token: string; expiresAt: string } {
    const now = Date.now();
    const exp = now + TOKEN_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({ sub: 'ACG_ADMIN', alg: 'HMAC-SHA3-512', iat: now, exp }),
      'utf-8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha3-512', this.getSigningKey())
      .update(payload)
      .digest('hex');
    return {
      token: `${payload}.${sig}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  public claimInitialPassword(password: string): {
    token: string;
    expiresAt: string;
    status: AdminStatusInfo;
    message: string;
  } {
    if (this.getMode() !== 'UNCLAIMED') {
      throw new ErpServerError(
        'CPF9101',
        'La password di amministrazione risulta già configurata sul server.',
        409
      );
    }
    const clean = this.validatePasswordPolicy(password);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto
      .scryptSync(clean, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
      .toString('hex');
    this.persistCredential({
      passwordHash,
      salt,
      updatedAt: new Date().toISOString(),
    });
    this.resetLockout();
    const issued = this.issueToken();
    return {
      ...issued,
      status: this.getStatus(),
      message: 'CPC9101: Password amministratore configurata su server (scrypt N=32768 + HMAC-SHA3-512).',
    };
  }

  public login(password: string): {
    token: string;
    expiresAt: string;
    status: AdminStatusInfo;
    message: string;
  } {
    if (this.getMode() === 'UNCLAIMED') {
      throw new ErpServerError(
        'CPF9105',
        'Nessuna password amministratore configurata. Eseguire prima la configurazione iniziale.',
        400
      );
    }
    this.assertNotLockedOut();
    if (!this.verifyPassword(password)) {
      this.recordFailedAttempt();
    }
    this.resetLockout();
    const issued = this.issueToken();
    return {
      ...issued,
      status: this.getStatus(),
      message: 'CPC9102: Sessione amministratore autenticata sul server.',
    };
  }

  public changePassword(currentPassword: string, newPassword: string): {
    token: string;
    expiresAt: string;
    status: AdminStatusInfo;
    message: string;
  } {
    const mode = this.getMode();
    if (mode === 'ENV') {
      throw new ErpServerError(
        'CPF9106',
        'La password è gestita tramite variabile ambiente ADMIN_PASSCODE sul server.',
        400
      );
    }
    if (mode === 'CONFIG_FILE') {
      throw new ErpServerError(
        'CPF9107',
        `La password è gestita tramite file di configurazione dedicato (${this.getDisplayConfigPath()}). Modificare il file sul server.`,
        400
      );
    }
    this.assertNotLockedOut();
    if (!this.verifyPassword(currentPassword)) {
      this.recordFailedAttempt();
    }
    this.resetLockout();
    const clean = this.validatePasswordPolicy(newPassword);
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto
      .scryptSync(clean, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
      .toString('hex');
    this.persistCredential({
      passwordHash,
      salt,
      updatedAt: new Date().toISOString(),
    });
    const issued = this.issueToken();
    return {
      ...issued,
      status: this.getStatus(),
      message: 'CPC9103: Password di amministrazione aggiornata su server.',
    };
  }

  public verifyBearerToken(authHeader?: string): boolean {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const rawToken = authHeader.slice('Bearer '.length).trim();
    const dotIdx = rawToken.indexOf('.');
    if (dotIdx <= 0) return false;
    const payload = rawToken.slice(0, dotIdx);
    const sigHex = rawToken.slice(dotIdx + 1);
    if (!/^[0-9a-f]{128}$/i.test(sigHex)) return false;

    const expectedHex = crypto
      .createHmac('sha3-512', this.getSigningKey())
      .update(payload)
      .digest('hex');
    const sigBuf = Buffer.from(sigHex, 'hex');
    const expBuf = Buffer.from(expectedHex, 'hex');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return false;
    }

    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
        sub?: string;
        exp?: number;
      };
      return parsed?.sub === 'ACG_ADMIN' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
    } catch {
      return false;
    }
  }
}
