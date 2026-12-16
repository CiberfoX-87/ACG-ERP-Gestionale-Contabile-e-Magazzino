import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AuditLogEntry,
  LogChainVerification,
  LogSeverity,
  LogStream,
} from '../src/types/accounting.ts';

const DEFAULT_LOG_FILE = path.resolve(process.cwd(), 'data', 'acg-audit-log.json');
const MAX_RETAINED_ENTRIES = 1500;
const GENESIS_HASH = '0'.repeat(128);

function sanitizeLogText(raw: string, maxLen = 400): string {
  const cleaned = String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(password|clientSecret|refreshToken|accessToken|apiKey|token)\s*[:=]\s*["']?[^\s"',}]+/gi, '$1=[REDACTED]');
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

export interface LogRecordInput {
  stream: LogStream;
  severity: LogSeverity;
  category: string;
  code: string;
  actor?: string;
  workstation?: string;
  sourceIp?: string;
  action: string;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  details: string;
  nis2Tag?: string;
}

export class AuditLogger {
  private logFile: string;
  private entries: AuditLogEntry[] = [];
  private anchorHash: string = GENESIS_HASH;
  private nextSequence = 1;

  constructor(logFile = DEFAULT_LOG_FILE) {
    this.logFile = logFile;
    this.loadFromDisk();
  }

  private getHmacKey(): string | null {
    const k = (process.env.LOG_HMAC_KEY ?? '').trim();
    return k.length >= 16 ? k : null;
  }

  private computeHash(
    prevHash: string,
    entry: Omit<AuditLogEntry, 'entryHash'>,
    algorithm: 'sha3-512' | 'sha256' = 'sha3-512'
  ): string {
    const canonical = JSON.stringify({
      sequence: entry.sequence,
      timestamp: entry.timestamp,
      stream: entry.stream,
      severity: entry.severity,
      category: entry.category,
      code: entry.code,
      actor: entry.actor,
      workstation: entry.workstation,
      sourceIp: entry.sourceIp,
      action: entry.action,
      outcome: entry.outcome,
      details: entry.details,
      nis2Tag: entry.nis2Tag ?? '',
      prevHash,
    });
    const hmacKey = this.getHmacKey();
    if (hmacKey) {
      return crypto.createHmac(algorithm, hmacKey).update(canonical).digest('hex');
    }
    return crypto.createHash(algorithm).update(canonical).digest('hex');
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.logFile)) {
        this.persist();
        return;
      }
      const raw = fs.readFileSync(this.logFile, 'utf-8');
      const parsed = JSON.parse(raw) as {
        anchorHash?: string;
        nextSequence?: number;
        entries?: AuditLogEntry[];
      };
      if (parsed && Array.isArray(parsed.entries)) {
        this.entries = parsed.entries;
        this.anchorHash =
          typeof parsed.anchorHash === 'string' && /^([0-9a-f]{64}|[0-9a-f]{128})$/i.test(parsed.anchorHash)
            ? parsed.anchorHash
            : GENESIS_HASH;
        const maxSeq = this.entries.reduce((m, e) => Math.max(m, e.sequence), 0);
        this.nextSequence = Math.max(parsed.nextSequence ?? 1, maxSeq + 1);
      }
    } catch {
      this.entries = [];
      this.anchorHash = GENESIS_HASH;
      this.nextSequence = 1;
    }
  }

  private persist(): void {
    const dir = path.dirname(this.logFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.logFile}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          anchorHash: this.anchorHash,
          nextSequence: this.nextSequence,
          entries: this.entries,
        },
        null,
        2
      ),
      { encoding: 'utf-8', mode: 0o600 }
    );
    fs.renameSync(tmp, this.logFile);
  }

  public record(input: LogRecordInput): AuditLogEntry {
    const prevHash =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].entryHash
        : this.anchorHash;

    const base: Omit<AuditLogEntry, 'entryHash'> = {
      id: `log-${Date.now()}-${this.nextSequence}`,
      sequence: this.nextSequence++,
      timestamp: new Date().toISOString(),
      stream: input.stream,
      severity: input.severity,
      category: sanitizeLogText(input.category, 40).toUpperCase() || 'GENERALE',
      code: sanitizeLogText(input.code, 24).toUpperCase() || 'CPC0000',
      actor: sanitizeLogText(input.actor || 'SISTEMA', 48),
      workstation: sanitizeLogText(input.workstation || 'PDL-0001', 32),
      sourceIp: sanitizeLogText(input.sourceIp || 'local', 64),
      action: sanitizeLogText(input.action, 90),
      outcome: input.outcome,
      details: sanitizeLogText(input.details, 400),
      nis2Tag: input.nis2Tag ? sanitizeLogText(input.nis2Tag, 48) : undefined,
      prevHash,
    };

    const entryHash = this.computeHash(prevHash, base);
    const fullEntry: AuditLogEntry = { ...base, entryHash };
    this.entries.push(fullEntry);

    if (this.entries.length > MAX_RETAINED_ENTRIES) {
      const overflow = this.entries.length - MAX_RETAINED_ENTRIES;
      const droppedLast = this.entries[overflow - 1];
      this.anchorHash = droppedLast.entryHash;
      this.entries = this.entries.slice(overflow);
    }

    this.persist();
    return fullEntry;
  }

  public logApp(input: Omit<LogRecordInput, 'stream'>): AuditLogEntry {
    return this.record({ ...input, stream: 'APP' });
  }

  public logSysAdmin(input: Omit<LogRecordInput, 'stream'>): AuditLogEntry {
    return this.record({ ...input, stream: 'SYS_ADMIN' });
  }

  public query(filters?: {
    stream?: LogStream | 'ALL';
    severity?: LogSeverity | 'ALL';
    category?: string;
    search?: string;
    limit?: number;
  }): AuditLogEntry[] {
    const stream = filters?.stream ?? 'ALL';
    const severity = filters?.severity ?? 'ALL';
    const category = (filters?.category ?? '').trim().toUpperCase();
    const search = (filters?.search ?? '').trim().toLowerCase();
    const limit = Math.min(Math.max(filters?.limit ?? 200, 1), MAX_RETAINED_ENTRIES);

    const matched = this.entries.filter((e) => {
      if (stream !== 'ALL' && e.stream !== stream) return false;
      if (severity !== 'ALL' && e.severity !== severity) return false;
      if (category && category !== 'TUTTE' && e.category !== category) return false;
      if (search) {
        const hay = `${e.code} ${e.actor} ${e.workstation} ${e.sourceIp} ${e.action} ${e.details} ${e.category} ${e.nis2Tag ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return matched.slice(-limit).reverse();
  }

  public countRecentSecurityAlerts(hours = 24): number {
    const cutoff = Date.now() - hours * 60 * 60 * 1000;
    return this.entries.filter((e) => {
      const t = Date.parse(e.timestamp);
      return (
        Number.isFinite(t) &&
        t >= cutoff &&
        (e.severity === 'WARN' || e.severity === 'ERROR' || e.severity === 'CRITICAL') &&
        (e.stream === 'SYS_ADMIN' || e.outcome === 'DENIED')
      );
    }).length;
  }

  public verifyChain(): LogChainVerification {
    let expectedPrev = this.anchorHash;
    for (const entry of this.entries) {
      if (entry.prevHash !== expectedPrev) {
        return {
          valid: false,
          checkedEntries: this.entries.length,
          brokenAtSequence: entry.sequence,
          reason: `Discontinuità prevHash alla sequenza #${entry.sequence}`,
          verifiedAt: new Date().toISOString(),
        };
      }
      const { entryHash, ...rest } = entry;
      const algo: 'sha3-512' | 'sha256' = entryHash.length === 64 ? 'sha256' : 'sha3-512';
      const recomputed = this.computeHash(expectedPrev, rest, algo);
      if (recomputed !== entryHash) {
        return {
          valid: false,
          checkedEntries: this.entries.length,
          brokenAtSequence: entry.sequence,
          reason: `Manomissione rilevata su entryHash alla sequenza #${entry.sequence}`,
          verifiedAt: new Date().toISOString(),
        };
      }
      expectedPrev = entryHash;
    }

    return {
      valid: true,
      checkedEntries: this.entries.length,
      verifiedAt: new Date().toISOString(),
    };
  }
}
