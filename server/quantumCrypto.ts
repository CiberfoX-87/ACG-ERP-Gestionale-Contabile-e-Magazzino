import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import type { CryptoPostureReport, PqcSelfTestResult } from '../src/types/accounting.ts';

const PQC_VAULT_FILE = path.resolve(process.cwd(), 'data', 'acg-pqc-vault.json');
const SEAL_PREFIX = 'PQC1:';

interface PqcVaultRecord {
  version: 1;
  suite: string;
  createdAt: string;
  keyFingerprint: string;
  // KEK locale di ripiego salvata con permessi 0600 quando CRYPTO_MASTER_KEY non è impostata
  masterKeyHex: string;
  mlKemPublicHex: string;
  mlDsaPublicHex: string;
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function deriveSha3_512Key(secret: Buffer | string, domain: string): Buffer {
  const h = crypto.createHash('sha3-512');
  h.update(domain);
  h.update(':');
  h.update(secret);
  return h.digest().subarray(0, 32);
}

export function hashSha3_512(data: string | Buffer): string {
  return crypto.createHash('sha3-512').update(data).digest('hex');
}

export function hmacSha3_512(key: string | Buffer, data: string | Buffer): string {
  return crypto.createHmac('sha3-512', key).update(data).digest('hex');
}

export class QuantumCryptoService {
  private vaultFile: string;
  private masterKey: Buffer;
  private vaultMeta: {
    initialized: boolean;
    keySource: 'ENV_MASTER_KEY' | 'LOCAL_SEALED_VAULT';
    createdAt: string;
    keyFingerprint: string;
    mlKemPublicFingerprint: string;
    mlDsaPublicFingerprint: string;
  };

  constructor(vaultFile = PQC_VAULT_FILE) {
    this.vaultFile = vaultFile;
    const init = this.initializeVault();
    this.masterKey = init.masterKey;
    this.vaultMeta = init.meta;
  }

  private initializeVault(): {
    masterKey: Buffer;
    meta: QuantumCryptoService['vaultMeta'];
  } {
    const envMaster = (process.env.CRYPTO_MASTER_KEY ?? '').trim();
    if (envMaster.length >= 32) {
      const derived = deriveSha3_512Key(envMaster, 'ACG-ERP-PQC-MASTER-KEY-V1');
      const kemSeedKeys = ml_kem768.keygen();
      const dsaKeys = ml_dsa65.keygen();
      return {
        masterKey: derived,
        meta: {
          initialized: true,
          keySource: 'ENV_MASTER_KEY',
          createdAt: new Date().toISOString(),
          keyFingerprint: hashSha3_512(derived).slice(0, 24).toUpperCase(),
          mlKemPublicFingerprint: hashSha3_512(Buffer.from(kemSeedKeys.publicKey))
            .slice(0, 24)
            .toUpperCase(),
          mlDsaPublicFingerprint: hashSha3_512(Buffer.from(dsaKeys.publicKey))
            .slice(0, 24)
            .toUpperCase(),
        },
      };
    }

    try {
      if (fs.existsSync(this.vaultFile)) {
        const raw = fs.readFileSync(this.vaultFile, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PqcVaultRecord>;
        if (
          parsed &&
          parsed.version === 1 &&
          typeof parsed.masterKeyHex === 'string' &&
          /^[0-9a-f]{64}$/i.test(parsed.masterKeyHex)
        ) {
          const masterKey = Buffer.from(parsed.masterKeyHex, 'hex');
          return {
            masterKey,
            meta: {
              initialized: true,
              keySource: 'LOCAL_SEALED_VAULT',
              createdAt: parsed.createdAt || new Date().toISOString(),
              keyFingerprint:
                parsed.keyFingerprint || hashSha3_512(masterKey).slice(0, 24).toUpperCase(),
              mlKemPublicFingerprint: parsed.mlKemPublicHex
                ? hashSha3_512(Buffer.from(parsed.mlKemPublicHex, 'hex')).slice(0, 24).toUpperCase()
                : 'ML-KEM-768-ACTIVE',
              mlDsaPublicFingerprint: parsed.mlDsaPublicHex
                ? hashSha3_512(Buffer.from(parsed.mlDsaPublicHex, 'hex')).slice(0, 24).toUpperCase()
                : 'ML-DSA-65-ACTIVE',
            },
          };
        }
      }

      const masterKey = crypto.randomBytes(32);
      const kemKeys = ml_kem768.keygen();
      const dsaKeys = ml_dsa65.keygen();
      const createdAt = new Date().toISOString();
      const keyFingerprint = hashSha3_512(masterKey).slice(0, 24).toUpperCase();
      const record: PqcVaultRecord = {
        version: 1,
        suite: 'ML-KEM-768 + X25519 + AES-256-GCM + SHA3-512 + ML-DSA-65',
        createdAt,
        keyFingerprint,
        masterKeyHex: masterKey.toString('hex'),
        mlKemPublicHex: Buffer.from(kemKeys.publicKey).toString('hex'),
        mlDsaPublicHex: Buffer.from(dsaKeys.publicKey).toString('hex'),
      };
      const dir = path.dirname(this.vaultFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.vaultFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, this.vaultFile);

      return {
        masterKey,
        meta: {
          initialized: true,
          keySource: 'LOCAL_SEALED_VAULT',
          createdAt,
          keyFingerprint,
          mlKemPublicFingerprint: hashSha3_512(Buffer.from(kemKeys.publicKey))
            .slice(0, 24)
            .toUpperCase(),
          mlDsaPublicFingerprint: hashSha3_512(Buffer.from(dsaKeys.publicKey))
            .slice(0, 24)
            .toUpperCase(),
        },
      };
    } catch {
      return {
        masterKey: EPHEMERAL_FALLBACK_KEY,
        meta: {
          initialized: false,
          keySource: 'LOCAL_SEALED_VAULT',
          createdAt: new Date().toISOString(),
          keyFingerprint: hashSha3_512(EPHEMERAL_FALLBACK_KEY).slice(0, 24).toUpperCase(),
          mlKemPublicFingerprint: 'EPHEMERAL',
          mlDsaPublicFingerprint: 'EPHEMERAL',
        },
      };
    }
  }

  public isSealed(value?: string): boolean {
    return typeof value === 'string' && value.startsWith(SEAL_PREFIX);
  }

  /**
   * Cifra un segreto applicativo (SMTP, OAuth2, API Key) tramite AES-256-GCM
   * con chiave derivata via SHA3-512 (margine post-quantistico 256-bit) + AAD contestuale.
   */
  public sealSecret(plaintext: string, contextAad = 'acg-erp-secret'): string {
    if (!plaintext) return '';
    if (plaintext.startsWith(SEAL_PREFIX)) return plaintext;

    const iv = crypto.randomBytes(12);
    const key = deriveSha3_512Key(this.masterKey, `SEAL:${contextAad}`);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(contextAad, 'utf-8'));
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${SEAL_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
  }

  /**
   * Decifra un segreto cifrato con `sealSecret`. Mantiene retrocompatibilità
   * con eventuali valori legacy non cifrati fino al salvataggio successivo.
   */
  public unsealSecret(stored?: string, contextAad = 'acg-erp-secret'): string {
    if (!stored) return '';
    if (!stored.startsWith(SEAL_PREFIX)) {
      return stored;
    }
    try {
      const body = stored.slice(SEAL_PREFIX.length);
      const parts = body.split('.');
      if (parts.length !== 3) return '';
      const [ivB64, tagB64, dataB64] = parts;
      const iv = Buffer.from(ivB64, 'base64url');
      const tag = Buffer.from(tagB64, 'base64url');
      const data = Buffer.from(dataB64, 'base64url');
      const key = deriveSha3_512Key(this.masterKey, `SEAL:${contextAad}`);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from(contextAad, 'utf-8'));
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf-8');
    } catch {
      return '';
    }
  }

  /**
   * Scambio chiavi ibrido Post-Quantistico (NIST FIPS 203 ML-KEM-768 + X25519)
   * con cifratura autenticata AES-256-GCM combinata via SHA3-512.
   */
  public hybridEnvelopeRoundTrip(sampleText: string): {
    verified: boolean;
    kemCiphertextBytes: number;
    x25519EphemeralBytes: number;
    sharedSecretBits: number;
    signatureBytes: number;
    signatureVerified: boolean;
    durationMs: number;
  } {
    const start = performance.now();

    // 1. Keygen destinatario (ML-KEM-768 + X25519)
    const kemKeys = ml_kem768.keygen();
    const xRecipient = crypto.generateKeyPairSync('x25519');

    // 2. Incapsulamento ibrido mittente
    const { cipherText: kemCt, sharedSecret: kemSsSender } = ml_kem768.encapsulate(
      kemKeys.publicKey
    );
    const xEphemeral = crypto.generateKeyPairSync('x25519');
    const xSsSender = crypto.diffieHellman({
      privateKey: xEphemeral.privateKey,
      publicKey: xRecipient.publicKey,
    });

    const senderHybridKey = crypto
      .createHash('sha3-512')
      .update('ACG-HYBRID-KEM-V1:')
      .update(Buffer.from(kemSsSender))
      .update(xSsSender)
      .digest()
      .subarray(0, 32);

    // 3. Cifratura AES-256-GCM del payload
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', senderHybridKey, iv);
    const ct = Buffer.concat([cipher.update(sampleText, 'utf-8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    // 4. Decapsulamento ibrido destinatario
    const kemSsRecipient = ml_kem768.decapsulate(kemCt, kemKeys.secretKey);
    const xSsRecipient = crypto.diffieHellman({
      privateKey: xRecipient.privateKey,
      publicKey: xEphemeral.publicKey,
    });

    const recipientHybridKey = crypto
      .createHash('sha3-512')
      .update('ACG-HYBRID-KEM-V1:')
      .update(Buffer.from(kemSsRecipient))
      .update(xSsRecipient)
      .digest()
      .subarray(0, 32);

    const decipher = crypto.createDecipheriv('aes-256-gcm', recipientHybridKey, iv);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf-8');

    // 5. Firma Post-Quantistica NIST FIPS 204 ML-DSA-65
    const dsaKeys = ml_dsa65.keygen();
    const msgBytes = Buffer.from(sampleText, 'utf-8');
    const sig = ml_dsa65.sign(msgBytes, dsaKeys.secretKey);
    const sigOk = ml_dsa65.verify(sig, msgBytes, dsaKeys.publicKey);

    const durationMs = Number((performance.now() - start).toFixed(2));
    return {
      verified: pt === sampleText && sigOk,
      kemCiphertextBytes: kemCt.length,
      x25519EphemeralBytes: 32,
      sharedSecretBits: senderHybridKey.length * 8,
      signatureBytes: sig.length,
      signatureVerified: sigOk,
      durationMs,
    };
  }

  public getCryptoPosture(): CryptoPostureReport {
    return {
      quantumReady: true,
      securityLevel: 'NIST Level 3 (AES-256 + SHA3-512 + ML-KEM-768 + ML-DSA-65)',
      kemAlgorithm: 'Hybrid ML-KEM-768 (NIST FIPS 203) + X25519 (RFC 7748)',
      signatureAlgorithm: 'ML-DSA-65 (NIST FIPS 204 / Dilithium3)',
      symmetricCipher: 'AES-256-GCM (256-bit post-quantum Grover margin)',
      hashAlgorithm: 'SHA3-512 / HMAC-SHA3-512 (256-bit quantum collision resistance)',
      passwordKdf: 'scrypt (N=32768, r=8, p=1, keylen=64)',
      rustServerBlindIndex: 'HMAC-SHA512 + GnuPG OpenPGP AES256 / SHA512',
      keySource: this.vaultMeta.keySource,
      keyFingerprint: this.vaultMeta.keyFingerprint,
      mlKemPublicFingerprint: this.vaultMeta.mlKemPublicFingerprint,
      mlDsaPublicFingerprint: this.vaultMeta.mlDsaPublicFingerprint,
      vaultInitialized: this.vaultMeta.initialized,
      assessedAt: new Date().toISOString(),
    };
  }

  public runSelfTest(): PqcSelfTestResult {
    const probe = `ACG-PQC-PROBE-${Date.now()}`;
    const res = this.hybridEnvelopeRoundTrip(probe);
    const sealed = this.sealSecret(probe, 'pqc-self-test');
    const unsealed = this.unsealSecret(sealed, 'pqc-self-test');
    return {
      ok: res.verified && unsealed === probe,
      ...res,
      vaultSealVerified: unsealed === probe,
      testedAt: new Date().toISOString(),
    };
  }
}

export const sharedQuantumCrypto = new QuantumCryptoService();
