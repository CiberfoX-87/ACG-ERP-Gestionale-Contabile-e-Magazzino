import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { AdminAuthService } from './server/adminAuth.ts';
import { AuditLogger } from './server/auditLogger.ts';
import { ErpDatabase, ErpServerError } from './server/database.ts';
import { ExternalApiService } from './server/externalApi.ts';
import { GdprComplianceService } from './server/gdprCompliance.ts';
import { MailService } from './server/mailService.ts';
import { evaluateNis2Compliance } from './server/nis2Compliance.ts';
import { sharedQuantumCrypto } from './server/quantumCrypto.ts';
import { CSV_MAX_FILE_BYTES } from './src/utils/csvEngine.ts';

const PORT = 3000;
const CSV_UPLOAD_DIR = path.resolve(process.cwd(), 'data', 'csv-uploads');
const UPLOAD_TTL_MS = 60 * 60 * 1000; // 1 ora
const MAX_PENDING_UPLOADS = 16;

interface PendingCsvUpload {
  id: string;
  filePath: string;
  totalBytes: number;
  expectedBytes: number;
  createdAt: number;
}

function isUuidV4(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function resolveConfinedUploadPath(uploadId: string): string {
  if (!isUuidV4(uploadId)) {
    throw new ErpServerError('CPF8011', 'Identificativo sessione upload non valido.', 400);
  }
  const resolved = path.resolve(CSV_UPLOAD_DIR, `${uploadId}.csv`);
  if (!resolved.startsWith(CSV_UPLOAD_DIR + path.sep)) {
    throw new ErpServerError('CPF8012', 'Percorso upload non consentito.', 400);
  }
  return resolved;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Intestazioni di sicurezza di base per ogni risposta HTTP
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });

  if (!fs.existsSync(CSV_UPLOAD_DIR)) {
    fs.mkdirSync(CSV_UPLOAD_DIR, { recursive: true });
  }

  const db = new ErpDatabase();
  const adminAuth = new AdminAuthService();
  const auditLogger = new AuditLogger();
  const mailService = new MailService();
  const externalApi = new ExternalApiService();
  const gdprService = new GdprComplianceService();
  const pendingUploads = new Map<string, PendingCsvUpload>();

  const actorIp = (req: express.Request): string => {
    const raw = req.socket?.remoteAddress || req.ip || 'local';
    return raw.replace(/[\r\n\t\x00-\x1f\x7f]/g, '').slice(0, 64) || 'local';
  };

  // Impedisce al middleware Vite o al server statico di esporre configurazioni, sorgenti o dati sensibili
  app.use((req, res, next) => {
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(req.path);
    } catch {
      res.status(400).json({
        ok: false,
        code: 'CPF9110',
        error: 'CPF9110: Percorso richiesta malformato.',
      });
      return;
    }

    const sanitizedSlash = decodedPath.replace(/\\/g, '/');
    const normalizedPath = path.posix.normalize(sanitizedSlash).toLowerCase();
    const blockedPrefixes = [
      '/config',
      '/data',
      '/server',
      '/client',
      '/fortran',
      '/rust-server',
      '/scripts',
      '/release-artifacts',
      '/dist-server',
      '/.env',
      '/.git',
      '/.githooks',
      '/.gitmessage',
      '/.github',
      '/makefile',
      '/configure',
      '/server.ts',
      '/config.mk',
      '/package.json',
      '/package-lock.json',
      '/bun.lock',
      '/tsconfig.json',
      '/vite.config.ts',
      '/metadata.json',
      '/readme.md',
      '/changelog.md',
      '/contributing.md',
      '/license',
      '/code_of_conduct.md',
      '/security.md',
      '/dockerfile',
      '/docker-compose.yml',
      '/.dockerignore',
    ];
    const isBlocked =
      sanitizedSlash.includes('..') ||
      normalizedPath.startsWith('/.env') ||
      blockedPrefixes.some(
        (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
      );

    if (isBlocked) {
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'SICUREZZA_RETE',
        code: 'CPF9109',
        actor: 'HTTP_CLIENT',
        workstation: 'WEB-GATEWAY',
        sourceIp: actorIp(req),
        action: 'Tentativo accesso a percorso riservato/traversal bloccato',
        outcome: 'DENIED',
        details: `Percorso bloccato: ${normalizedPath}`,
        nis2Tag: 'ART21-VUL',
      });
      res.status(403).json({
        ok: false,
        code: 'CPF9109',
        error: 'CPF9109: Accesso diretto ai file di configurazione o archivio server negato.',
      });
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  auditLogger.logSysAdmin({
    severity: 'INFO',
    category: 'SISTEMA',
    code: 'CPC0001',
    actor: 'KERNEL_SERVER',
    workstation: db.getState().customization?.workstationId || 'PDL-0001',
    sourceIp: '127.0.0.1',
    action: 'Avvio server gestionale ACG ERP',
    outcome: 'SUCCESS',
    details: `Servizio avviato su porta ${PORT}; log applicativo/admin e verifica NIS2 attivi.`,
    nis2Tag: 'ART21-BOOT',
  });

  const cleanupStaleUploads = () => {
    const cutoff = Date.now() - UPLOAD_TTL_MS;
    for (const [id, entry] of pendingUploads.entries()) {
      if (entry.createdAt < cutoff) {
        pendingUploads.delete(id);
        fs.promises.unlink(entry.filePath).catch(() => {});
      }
    }
  };

  const sessionMeta = () => {
    const cust = db.getState().customization;
    return {
      systemName: cust?.systemName || 'ACG ERP SERVER',
      subsystem: 'CONTAB',
      workstation: cust?.workstationId || 'PDL-0001',
      user: cust?.operatorUser || 'CONTAB01',
      serverTime: new Date().toISOString(),
    };
  };

  const handleRouteError = (err: unknown, res: express.Response) => {
    if (err instanceof ErpServerError) {
      res.status(err.status).json({ ok: false, code: err.code, error: `${err.code}: ${err.message}` });
      return;
    }
    res.status(500).json({ ok: false, code: 'CPF9999', error: 'CPF9999: Errore interno server.' });
  };

  // Rotte API autorevoli del server
  app.get('/api/state', (_req, res) => {
    const session = sessionMeta();
    res.json({
      ok: true,
      session,
      adminStatus: adminAuth.getStatus(),
      state: db.getState(),
      message: `CPC0001: Sessione client/server sincronizzata con archivio ${session.systemName}.`,
    });
  });

  // Autenticazione amministratore e protezione denominazione sistema
  app.get('/api/admin/status', (_req, res) => {
    res.json({
      ok: true,
      adminStatus: adminAuth.getStatus(),
      session: sessionMeta(),
    });
  });

  app.post('/api/admin/claim', (req, res) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const result = adminAuth.claimInitialPassword(password);
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'SICUREZZA_ADMIN',
        code: 'CPC9101',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Configurazione iniziale password amministratore',
        outcome: 'SUCCESS',
        details: 'Credenziale amministratore iniziale registrata tramite hashing scrypt.',
        nis2Tag: 'ART21-ACC',
      });
      res.status(201).json({
        ok: true,
        token: result.token,
        expiresAt: result.expiresAt,
        adminStatus: result.status,
        session: sessionMeta(),
        state: db.getState(),
        message: result.message,
      });
    } catch (err) {
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'SICUREZZA_ADMIN',
        code: err instanceof ErpServerError ? err.code : 'CPF9101',
        actor: 'ANONIMO',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Tentativo claim password admin rifiutato',
        outcome: 'DENIED',
        details: err instanceof Error ? err.message : 'Claim password non valido.',
        nis2Tag: 'ART21-ACC',
      });
      handleRouteError(err, res);
    }
  });

  app.post('/api/admin/login', (req, res) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const result = adminAuth.login(password);
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'SICUREZZA_ADMIN',
        code: 'CPC9102',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Autenticazione amministratore di sistema',
        outcome: 'SUCCESS',
        details: `Login amministratore completato (modalità ${result.status.mode}).`,
        nis2Tag: 'ART21-ACC',
      });
      res.json({
        ok: true,
        token: result.token,
        expiresAt: result.expiresAt,
        adminStatus: result.status,
        session: sessionMeta(),
        message: result.message,
      });
    } catch (err) {
      const code = err instanceof ErpServerError ? err.code : 'CPF9102';
      auditLogger.logSysAdmin({
        severity: code === 'CPF9108' ? 'CRITICAL' : 'WARN',
        category: 'SICUREZZA_ADMIN',
        code,
        actor: 'ANONIMO',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Tentativo accesso amministratore fallito',
        outcome: 'DENIED',
        details: err instanceof Error ? err.message : 'Password non valida.',
        nis2Tag: code === 'CPF9108' ? 'ART23-BRUTEFORCE' : 'ART21-ACC',
      });
      handleRouteError(err, res);
    }
  });

  app.post('/api/admin/change-password', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        auditLogger.logSysAdmin({
          severity: 'WARN',
          category: 'SICUREZZA_ADMIN',
          code: 'CPF9102',
          actor: 'NON_AUTENTICATO',
          workstation: sessionMeta().workstation,
          sourceIp: actorIp(req),
          action: 'Cambio password senza token valido',
          outcome: 'DENIED',
          details: 'Richiesta cambio password rifiutata per token assente o scaduto.',
          nis2Tag: 'ART21-ACC',
        });
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Sessione amministratore assente o scaduta. Autenticarsi nuovamente.',
        });
        return;
      }
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const result = adminAuth.changePassword(currentPassword, newPassword);
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'SICUREZZA_ADMIN',
        code: 'CPC9103',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Aggiornamento password amministratore',
        outcome: 'SUCCESS',
        details: 'Password amministratore ruotata con successo.',
        nis2Tag: 'ART21-ACC',
      });
      res.json({
        ok: true,
        token: result.token,
        expiresAt: result.expiresAt,
        adminStatus: result.status,
        session: sessionMeta(),
        message: result.message,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/admin/system-name', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        auditLogger.logSysAdmin({
          severity: 'WARN',
          category: 'CONFIG_SISTEMA',
          code: 'CPF9102',
          actor: 'NON_AUTENTICATO',
          workstation: sessionMeta().workstation,
          sourceIp: actorIp(req),
          action: 'Modifica nome sistema negata',
          outcome: 'DENIED',
          details: 'Tentativo di modifica systemName senza autorizzazione admin.',
          nis2Tag: 'ART21-GOV',
        });
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per modificare il nome del sistema.',
        });
        return;
      }
      const systemName = typeof req.body?.systemName === 'string' ? req.body.systemName : '';
      const result = db.updateSystemName(systemName);
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'CONFIG_SISTEMA',
        code: 'CPC9110',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Cambio denominazione sistema',
        outcome: 'SUCCESS',
        details: result.message,
        nis2Tag: 'ART21-GOV',
      });
      res.json({
        ok: true,
        adminStatus: adminAuth.getStatus(),
        session: sessionMeta(),
        ...result,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/journal', (req, res) => {
    try {
      const result = db.postJournalEntry(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'CONTABILITA',
        code: 'CPC1201',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Registrazione Prima Nota',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/warehouse/items', (req, res) => {
    try {
      const result = db.addWarehouseItem(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'MAGAZZINO',
        code: 'CPC5002',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Nuovo articolo magazzino',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/warehouse/movements', (req, res) => {
    try {
      const result = db.registerStockMovement(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'MAGAZZINO',
        code: 'CPC5101',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Movimento carico/scarico magazzino',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/partners', (req, res) => {
    try {
      const result = db.upsertPartner(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'ANAGRAFICHE',
        code: 'CPC3201',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Inserimento cliente/fornitore',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/partners/:id', (req, res) => {
    try {
      const result = db.upsertPartner(req.body, req.params.id);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'ANAGRAFICHE',
        code: 'CPC3202',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Aggiornamento cliente/fornitore',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/schedule', (req, res) => {
    try {
      const result = db.addScheduleItem(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'SCADENZARIO',
        code: 'CPC6201',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Inserimento scadenza',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/schedule/:id/settle', (req, res) => {
    try {
      const paidDate = typeof req.body?.paidDate === 'string' ? req.body.paidDate : '';
      const result = db.settleScheduleItem(req.params.id, paidDate);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'SCADENZARIO',
        code: 'CPC6205',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Saldo incasso/pagamento partita',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/invoices', (req, res) => {
    try {
      const result = db.createInvoice(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'FATTURE_SDI',
        code: 'CPC7201',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Emissione documento/fattura SDI',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/invoices/:id/send-sdi', (req, res) => {
    try {
      const result = db.sendInvoiceToSdi(req.params.id);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'FATTURE_SDI',
        code: 'CPC7205',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Trasmissione fattura al Sistema di Interscambio (SDI)',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/invoices/:id/sdi-outcome', (req, res) => {
    try {
      const status = req.body?.status;
      const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
      const result = db.updateSdiOutcome(req.params.id, status, note);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'FATTURE_SDI',
        code: 'CPC7206',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Aggiornamento esito notifica SDI',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/ddt', (req, res) => {
    try {
      const result = db.createDdt(req.body);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'DDT',
        code: 'CPC7401',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Emissione Documento di Trasporto (DDT)',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/ddt/:id/to-invoice', (req, res) => {
    try {
      const result = db.convertDdtToInvoice(req.params.id);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'DDT',
        code: 'CPC7405',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Conversione DDT in Fattura SDI',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/customization', (req, res) => {
    try {
      const result = db.updateCustomization(req.body ?? {});
      auditLogger.logApp({
        severity: 'INFO',
        category: 'PERSONALIZZAZIONE',
        code: 'CPC7601',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Aggiornamento profilo terminale / PDF / prefissi',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/company', (req, res) => {
    try {
      const result = db.updateCompanyProfile(req.body ?? {});
      auditLogger.logApp({
        severity: 'INFO',
        category: 'ANAGRAFICA_DITTA',
        code: 'CPC7710',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Aggiornamento profilo fiscale ditta / banche d’appoggio',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  // Caricamento CSV inline (testo incollato fino a 500 righe)
  app.post('/api/import/csv', (req, res) => {
    try {
      const result = db.importCsvRecords(req.body ?? {});
      auditLogger.logApp({
        severity: 'INFO',
        category: 'IMPORT_CSV',
        code: 'CPC8005',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Importazione CSV inline',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  // Caricamento CSV in streaming a blocchi fino a 300 MB
  app.post('/api/import/csv/init', async (req, res) => {
    try {
      cleanupStaleUploads();
      if (pendingUploads.size >= MAX_PENDING_UPLOADS) {
        throw new ErpServerError(
          'CPF8014',
          'Troppi caricamenti CSV simultanei in corso. Riprovare tra qualche istante.',
          429
        );
      }
      const expectedBytes = Number(req.body?.expectedBytes ?? 0);
      if (!Number.isFinite(expectedBytes) || expectedBytes <= 0) {
        throw new ErpServerError('CPF8002', 'Dimensione file CSV non valida o file vuoto.');
      }
      if (expectedBytes > CSV_MAX_FILE_BYTES) {
        throw new ErpServerError(
          'CPF8010',
          'File CSV superiore al limite massimo di 300 MB (314.572.800 byte).',
          413
        );
      }
      const uploadId = crypto.randomUUID();
      const filePath = resolveConfinedUploadPath(uploadId);
      await fs.promises.writeFile(filePath, '');
      pendingUploads.set(uploadId, {
        id: uploadId,
        filePath,
        totalBytes: 0,
        expectedBytes,
        createdAt: Date.now(),
      });
      res.status(201).json({
        ok: true,
        uploadId,
        maxBytes: CSV_MAX_FILE_BYTES,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post(
    '/api/import/csv/chunk/:uploadId',
    express.raw({ type: 'application/octet-stream', limit: '8mb' }),
    async (req, res) => {
      try {
        const uploadId = req.params.uploadId;
        const entry = pendingUploads.get(uploadId);
        if (!entry) {
          throw new ErpServerError(
            'CPF8013',
            'Sessione di upload CSV non trovata o scaduta.',
            404
          );
        }
        resolveConfinedUploadPath(uploadId);
        const chunkBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const allowedMax = Math.min(CSV_MAX_FILE_BYTES, entry.expectedBytes + 1024);
        if (entry.totalBytes + chunkBuf.length > allowedMax) {
          pendingUploads.delete(uploadId);
          await fs.promises.unlink(entry.filePath).catch(() => {});
          throw new ErpServerError(
            'CPF8010',
            'Superato il limite dichiarato o massimo di 300 MB durante il trasferimento del file.',
            413
          );
        }
        await fs.promises.appendFile(entry.filePath, chunkBuf);
        entry.totalBytes += chunkBuf.length;
        res.json({
          ok: true,
          uploadId,
          receivedBytes: entry.totalBytes,
        });
      } catch (err) {
        handleRouteError(err, res);
      }
    }
  );

  app.post('/api/import/csv/commit/:uploadId', async (req, res) => {
    const uploadId = req.params.uploadId;
    const entry = pendingUploads.get(uploadId);
    if (!entry) {
      res.status(404).json({
        ok: false,
        code: 'CPF8013',
        error: 'CPF8013: Sessione upload CSV non trovata.',
      });
      return;
    }

    try {
      const confinedPath = resolveConfinedUploadPath(uploadId);
      const result = await db.importCsvFromFile({
        filePath: confinedPath,
        target: req.body?.target,
        duplicateMode: req.body?.duplicateMode,
        delimiter: req.body?.delimiter,
        columnMapping: req.body?.columnMapping,
        columnDefaults: req.body?.columnDefaults,
      });
      auditLogger.logApp({
        severity: 'INFO',
        category: 'IMPORT_CSV_STREAM',
        code: 'CPC8005',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Importazione file CSV streaming',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    } finally {
      pendingUploads.delete(uploadId);
      await fs.promises.unlink(entry.filePath).catch(() => {});
    }
  });

  app.delete('/api/import/csv/upload/:uploadId', async (req, res) => {
    const uploadId = req.params.uploadId;
    const entry = pendingUploads.get(uploadId);
    if (entry) {
      pendingUploads.delete(uploadId);
      await fs.promises.unlink(entry.filePath).catch(() => {});
    }
    res.json({ ok: true });
  });

  app.post('/api/system/reset', (req, res) => {
    if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'SISTEMA',
        code: 'CPF9102',
        actor: 'NON_AUTENTICATO',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Tentativo ripristino archivi ai dati iniziali negato',
        outcome: 'DENIED',
        details: 'Richiesta POST /api/system/reset rifiutata: autenticazione amministratore assente o scaduta.',
        nis2Tag: 'ART21-BCP',
      });
      res.status(401).json({
        ok: false,
        code: 'CPF9102',
        error: 'CPF9102: Autenticazione amministratore richiesta per ripristinare gli archivi (sbloccare sessione in WRKCFG).',
      });
      return;
    }

    const state = db.resetToSeed();
    const session = sessionMeta();
    auditLogger.logSysAdmin({
      severity: 'WARN',
      category: 'SISTEMA',
      code: 'CPC0999',
      actor: 'ACG_ADMIN',
      workstation: session.workstation,
      sourceIp: actorIp(req),
      action: 'Ripristino archivi ai dati iniziali',
      outcome: 'SUCCESS',
      details: 'Database ripristinato ai saldi iniziali di fabbrica da amministratore autenticato.',
      nis2Tag: 'ART21-BCP',
    });
    res.json({
      ok: true,
      session,
      adminStatus: adminAuth.getStatus(),
      state,
      message: 'CPC0999: Archivi server ripristinati ai saldi iniziali.',
    });
  });

  // =========================================================================
  // LOG APPLICATIVI E LOG AMMINISTRATORI DI SISTEMA (NIS2 a prova di manomissione)
  // =========================================================================
  app.get('/api/logs', (req, res) => {
    const reqStream = typeof req.query.stream === 'string' ? req.query.stream.toUpperCase() : 'APP';
    const isAdmin = adminAuth.verifyBearerToken(req.headers.authorization);

    if ((reqStream === 'SYS_ADMIN' || reqStream === 'ALL') && !isAdmin) {
      res.status(401).json({
        ok: false,
        code: 'CPF9102',
        error: 'CPF9102: Autenticazione amministratore richiesta per consultare i log di sistema.',
      });
      return;
    }

    const stream = reqStream === 'SYS_ADMIN' || reqStream === 'ALL' ? reqStream : 'APP';
    const severity = typeof req.query.severity === 'string' ? req.query.severity.toUpperCase() : 'ALL';
    const category = typeof req.query.category === 'string' ? req.query.category : 'TUTTE';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const limit = Number(req.query.limit ?? 200);

    const entries = auditLogger.query({
      stream: stream as 'APP' | 'SYS_ADMIN' | 'ALL',
      severity: (['INFO', 'WARN', 'ERROR', 'CRITICAL'].includes(severity) ? severity : 'ALL') as
        | 'INFO'
        | 'WARN'
        | 'ERROR'
        | 'CRITICAL'
        | 'ALL',
      category,
      search,
      limit: Number.isFinite(limit) ? limit : 200,
    });

    res.json({
      ok: true,
      entries,
      verification: auditLogger.verifyChain(),
      adminAuthorized: isAdmin,
    });
  });

  app.get('/api/logs/verify', (_req, res) => {
    res.json({
      ok: true,
      verification: auditLogger.verifyChain(),
    });
  });

  app.get('/api/logs/export', (req, res) => {
    const reqStream = typeof req.query.stream === 'string' ? req.query.stream.toUpperCase() : 'APP';
    const isAdmin = adminAuth.verifyBearerToken(req.headers.authorization);
    if ((reqStream === 'SYS_ADMIN' || reqStream === 'ALL') && !isAdmin) {
      res.status(401).json({
        ok: false,
        code: 'CPF9102',
        error: 'CPF9102: Autenticazione amministratore richiesta per esportare i log di sistema.',
      });
      return;
    }
    const entries = auditLogger.query({
      stream: (reqStream === 'SYS_ADMIN' || reqStream === 'ALL' ? reqStream : 'APP') as
        | 'APP'
        | 'SYS_ADMIN'
        | 'ALL',
      limit: 1500,
    });
    auditLogger.logSysAdmin({
      severity: 'INFO',
      category: 'AUDIT_EXPORT',
      code: 'CPC8102',
      actor: isAdmin ? 'ACG_ADMIN' : sessionMeta().user,
      workstation: sessionMeta().workstation,
      sourceIp: actorIp(req),
      action: `Export archivio log (${reqStream})`,
      outcome: 'SUCCESS',
      details: `Esportati ${entries.length} record con prova integrità SHA3-512.`,
      nis2Tag: 'ART21-LOG',
    });
    res.json({
      ok: true,
      exportedAt: new Date().toISOString(),
      stream: reqStream,
      verification: auditLogger.verifyChain(),
      entries,
    });
  });

  // =========================================================================
  // COMUNICAZIONI EMAIL (SMTP PLAIN / STARTTLS / SSL + OAUTH2 XOAUTH2)
  // =========================================================================
  app.get('/api/mail/config', (_req, res) => {
    res.json({
      ok: true,
      config: mailService.getPublicConfig(),
      dispatches: mailService.getDispatches(),
    });
  });

  app.put('/api/mail/config', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Sbloccare la sessione amministratore per configurare SMTP / OAuth2.',
        });
        return;
      }
      const config = mailService.updateConfig(req.body ?? {});
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'MAIL_CONFIG',
        code: 'CPC8200',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Aggiornamento canale email (${config.authMode})`,
        outcome: 'SUCCESS',
        details: `Host=${config.host}:${config.port}, Enabled=${config.enabled}, TLS=${config.requireTls || config.secure}`,
        nis2Tag: 'ART21-CRYPTO',
      });
      res.json({
        ok: true,
        config,
        dispatches: mailService.getDispatches(),
        message: `CPC8200: Configurazione email (${config.authMode}) salvata su server.`,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/mail/test', async (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per testare la connessione SMTP/OAuth2.',
        });
        return;
      }
      const result = await mailService.testConnection();
      auditLogger.logSysAdmin({
        severity: result.ok ? 'INFO' : 'WARN',
        category: 'MAIL_TEST',
        code: result.ok ? 'CPC8201' : 'CPF8211',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Test handshake SMTP / OAuth2',
        outcome: result.ok ? 'SUCCESS' : 'ERROR',
        details: result.message,
        nis2Tag: 'ART21-CRYPTO',
      });
      res.status(result.ok ? 200 : 502).json({
        ok: result.ok,
        config: result.config,
        dispatches: mailService.getDispatches(),
        message: result.message,
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/mail/send', async (req, res) => {
    try {
      const result = await mailService.sendMail({
        to: String(req.body?.to ?? ''),
        subject: String(req.body?.subject ?? ''),
        textBody: String(req.body?.textBody ?? ''),
        simulateIfDisabled: req.body?.simulateIfDisabled !== false,
      });
      auditLogger.logApp({
        severity: 'INFO',
        category: 'EMAIL_OUTBOX',
        code: 'CPC8202',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Invio comunicazione mail (${result.record.status})`,
        outcome: 'SUCCESS',
        details: `Destinatario=${result.record.to} | Oggetto=${result.record.subject}`,
      });
      res.status(201).json({
        ok: true,
        record: result.record,
        dispatches: mailService.getDispatches(),
        message: result.message,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  // =========================================================================
  // REST API ESTERNA PREZZI E CODICI ARTICOLI (API IN INGRESSO + SINCRONIZZAZIONE IN USCITA)
  // =========================================================================
  const extractExtKey = (req: express.Request): string | undefined => {
    const headerKey = req.headers['x-api-key'];
    if (typeof headerKey === 'string' && headerKey.trim()) return headerKey.trim();
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
      return auth.slice('Bearer '.length).trim();
    }
    return undefined;
  };

  app.get('/api/external/v1/items', (req, res) => {
    const key = externalApi.verifyApiKey(extractExtKey(req), 'items:read');
    if (!key) {
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'EXTERNAL_API',
        code: 'CPF8311',
        actor: 'API_ESTERNA',
        workstation: 'REST-EXT',
        sourceIp: actorIp(req),
        action: 'GET /api/external/v1/items non autorizzata',
        outcome: 'DENIED',
        details: 'Chiave API esterna mancante, revocata o priva di scope items:read.',
        nis2Tag: 'ART21-SUP',
      });
      res.status(401).json({
        ok: false,
        code: 'CPF8311',
        error: 'CPF8311: Chiave API esterna (X-API-Key) mancante, revocata o non autorizzata.',
      });
      return;
    }
    const items = db.getState().warehouseItems.map((w) => ({
      sku: w.sku,
      barcode: w.barcode ?? null,
      oemCode: w.oemCode ?? null,
      manufacturer: w.manufacturer ?? null,
      vehicleCompatibility: w.vehicleCompatibility ?? null,
      name: w.name,
      category: w.category,
      unit: w.unit,
      vatRate: w.vatRate,
      quantity: w.quantity,
      sellingPrice: w.sellingPrice,
      averageCost: w.averageCost,
      lastPurchaseCost: w.lastPurchaseCost,
    }));
    res.json({ ok: true, keyLabel: key.label, count: items.length, items });
  });

  app.post('/api/external/v1/prices', (req, res) => {
    try {
      const key = externalApi.verifyApiKey(extractExtKey(req), 'prices:write');
      if (!key) {
        auditLogger.logSysAdmin({
          severity: 'WARN',
          category: 'EXTERNAL_API',
          code: 'CPF8311',
          actor: 'API_ESTERNA',
          workstation: 'REST-EXT',
          sourceIp: actorIp(req),
          action: 'POST /api/external/v1/prices non autorizzata',
          outcome: 'DENIED',
          details: 'Chiave API esterna mancante o priva di scope prices:write.',
          nis2Tag: 'ART21-SUP',
        });
        res.status(401).json({
          ok: false,
          code: 'CPF8311',
          error: 'CPF8311: Chiave API esterna priva di scope prices:write.',
        });
        return;
      }
      const updates = Array.isArray(req.body?.items)
        ? req.body.items
        : Array.isArray(req.body?.updates)
        ? req.body.updates
        : [];
      const result = db.applyExternalPriceSkuUpdates(updates, { createIfMissing: false });
      auditLogger.logApp({
        severity: 'INFO',
        category: 'REST_SYNC_PREZZI',
        code: 'CPC8320',
        actor: `API:${key.label}`,
        workstation: 'REST-EXT',
        sourceIp: actorIp(req),
        action: 'Aggiornamento listino prezzi via REST API esterna',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, syncResult: result.syncResult, message: result.message });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/external/v1/items', (req, res) => {
    try {
      const key = externalApi.verifyApiKey(extractExtKey(req), 'items:write');
      if (!key) {
        auditLogger.logSysAdmin({
          severity: 'WARN',
          category: 'EXTERNAL_API',
          code: 'CPF8311',
          actor: 'API_ESTERNA',
          workstation: 'REST-EXT',
          sourceIp: actorIp(req),
          action: 'PUT /api/external/v1/items non autorizzata',
          outcome: 'DENIED',
          details: 'Chiave API esterna mancante o priva di scope items:write.',
          nis2Tag: 'ART21-SUP',
        });
        res.status(401).json({
          ok: false,
          code: 'CPF8311',
          error: 'CPF8311: Chiave API esterna priva di scope items:write.',
        });
        return;
      }
      const updates = Array.isArray(req.body?.items)
        ? req.body.items
        : Array.isArray(req.body?.updates)
        ? req.body.updates
        : [];
      const result = db.applyExternalPriceSkuUpdates(updates, {
        createIfMissing: req.body?.createIfMissing !== false,
      });
      auditLogger.logApp({
        severity: 'INFO',
        category: 'REST_SYNC_ARTICOLI',
        code: 'CPC8320',
        actor: `API:${key.label}`,
        workstation: 'REST-EXT',
        sourceIp: actorIp(req),
        action: 'Sincronizzazione codici e prezzi articoli via REST API esterna',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, syncResult: result.syncResult, message: result.message });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.get('/api/external/connectors', (_req, res) => {
    res.json({
      ok: true,
      keys: externalApi.listKeys(),
      connectors: externalApi.listConnectors(),
    });
  });

  app.post('/api/external/keys', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per emettere chiavi REST API.',
        });
        return;
      }
      const label = String(req.body?.label ?? '');
      const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['items:read', 'prices:write'];
      const created = externalApi.createApiKey(label, scopes);
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'EXTERNAL_API',
        code: 'CPC8301',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Emissione chiave REST API "${created.keySummary.label}"`,
        outcome: 'SUCCESS',
        details: `Prefisso=${created.keySummary.keyPrefix}, Scopes=${created.keySummary.scopes.join(',')}`,
        nis2Tag: 'ART21-SUP',
      });
      res.status(201).json({
        ok: true,
        keySummary: created.keySummary,
        plainTextKey: created.plainTextKey,
        keys: externalApi.listKeys(),
        message: `CPC8301: Chiave REST "${created.keySummary.label}" generata. Copiarla ora: non sarà più visibile in chiaro.`,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.delete('/api/external/keys/:id', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per revocare chiavi REST API.',
        });
        return;
      }
      const keys = externalApi.revokeApiKey(req.params.id);
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'EXTERNAL_API',
        code: 'CPC8302',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Revoca chiave REST API (${req.params.id})`,
        outcome: 'SUCCESS',
        details: 'Chiave API disattivata immediatamente.',
        nis2Tag: 'ART21-SUP',
      });
      res.json({ ok: true, keys, message: 'CPC8302: Chiave REST API revocata.' });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/external/connectors', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per configurare connettori REST.',
        });
        return;
      }
      const connectors = externalApi.upsertConnector(req.body ?? {});
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'EXTERNAL_API',
        code: 'CPC8303',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Salvataggio connettore REST esterno',
        outcome: 'SUCCESS',
        details: `Connettore configurato: ${String(req.body?.name ?? '')}`,
        nis2Tag: 'ART21-SUP',
      });
      res.status(201).json({
        ok: true,
        connectors,
        message: 'CPC8303: Connettore REST esterno salvato su server.',
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/external/connectors/:id/sync', async (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per eseguire pull da connettori remoti.',
        });
        return;
      }
      const pulled = await externalApi.pullFromConnector(req.params.id);
      const applied = db.applyExternalPriceSkuUpdates(pulled.items, { createIfMissing: true });
      const connectors = externalApi.recordConnectorRun(req.params.id, applied.message);
      auditLogger.logApp({
        severity: 'INFO',
        category: 'REST_SYNC_ARTICOLI',
        code: 'CPC8320',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Sincronizzazione pull da "${pulled.connectorName}"`,
        outcome: 'SUCCESS',
        details: applied.message,
      });
      res.json({
        ok: true,
        session: sessionMeta(),
        connectors,
        ...applied,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/external/sync-manual', (req, res) => {
    try {
      const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
      const createIfMissing = req.body?.createIfMissing !== false;
      const result = db.applyExternalPriceSkuUpdates(updates, { createIfMissing });
      auditLogger.logApp({
        severity: 'INFO',
        category: 'REST_SYNC_PREZZI',
        code: 'CPC8320',
        actor: sessionMeta().user,
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: 'Aggiornamento massivo codici/prezzi da feed REST JSON',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  // =========================================================================
  // SIMULAZIONE AZIENDA RICAMBI AUTO & VERIFICA COMPATIBILITÀ NIS2
  // =========================================================================
  app.post('/api/simulation/autoparts', (req, res) => {
    try {
      const result = db.loadAutoPartsScenario();
      const session = sessionMeta();
      auditLogger.logApp({
        severity: 'INFO',
        category: 'SIMULAZIONE_ERP',
        code: 'CPC9301',
        actor: session.user,
        workstation: session.workstation,
        sourceIp: actorIp(req),
        action: 'Caricamento simulazione azienda Autoricambi Auto',
        outcome: 'SUCCESS',
        details: result.message,
      });
      res.json({
        ok: true,
        session,
        adminStatus: adminAuth.getStatus(),
        ...result,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.get('/api/nis2/report', (req, res) => {
    const report = evaluateNis2Compliance({
      state: db.getState(),
      adminAuth,
      auditLogger,
      mailService,
      externalApi,
    });
    auditLogger.logSysAdmin({
      severity: 'INFO',
      category: 'VERIFICA_NIS2',
      code: 'CPC9401',
      actor: adminAuth.verifyBearerToken(req.headers.authorization)
        ? 'ACG_ADMIN'
        : sessionMeta().user,
      workstation: sessionMeta().workstation,
      sourceIp: actorIp(req),
      action: 'Esecuzione audit compatibilità NIS2',
      outcome: 'SUCCESS',
      details: `Punteggio=${report.overallScore}/${report.maxScore} (${report.percentage}% - ${report.complianceLevel})`,
      nis2Tag: 'ART21-AUDIT',
    });
    res.json({ ok: true, report });
  });

  app.get('/api/backup/snapshot', (req, res) => {
    if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
      res.status(401).json({
        ok: false,
        code: 'CPF9102',
        error: 'CPF9102: Autenticazione amministratore richiesta per scaricare lo snapshot archivi.',
      });
      return;
    }
    const snapshot = {
      exportedAt: new Date().toISOString(),
      systemName: db.getState().customization.systemName,
      state: db.getState(),
      logVerification: auditLogger.verifyChain(),
    };
    auditLogger.logSysAdmin({
      severity: 'INFO',
      category: 'BACKUP_NIS2',
      code: 'CPC9402',
      actor: 'ACG_ADMIN',
      workstation: sessionMeta().workstation,
      sourceIp: actorIp(req),
      action: 'Esportazione snapshot continuità operativa (NIS2 Art. 21.2.c)',
      outcome: 'SUCCESS',
      details: 'Snapshot completo archivi esportato.',
      nis2Tag: 'ART21-BCP',
    });
    res.json({ ok: true, snapshot });
  });

  // =========================================================================
  // CONFORMITÀ GDPR (REG. UE 2016/679) E CRITTOGRAFIA QUANTUM-READY (PQC)
  // =========================================================================
  app.get('/api/gdpr/report', (req, res) => {
    const report = gdprService.evaluate({
      state: db.getState(),
      adminAuth,
      auditLogger,
      externalApi,
      quantumCrypto: sharedQuantumCrypto,
    });
    auditLogger.logSysAdmin({
      severity: 'INFO',
      category: 'VERIFICA_GDPR',
      code: 'CPC9501',
      actor: adminAuth.verifyBearerToken(req.headers.authorization)
        ? 'ACG_ADMIN'
        : sessionMeta().user,
      workstation: sessionMeta().workstation,
      sourceIp: actorIp(req),
      action: 'Valutazione conformità GDPR',
      outcome: 'SUCCESS',
      details: `Punteggio=${report.overallScore}/${report.maxScore} (${report.percentage}% - ${report.complianceLevel})`,
      nis2Tag: 'GDPR-AUDIT',
    });
    res.json({ ok: true, report });
  });

  app.get('/api/gdpr/subject/:partnerId/export', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        auditLogger.logSysAdmin({
          severity: 'WARN',
          category: 'GDPR_PORTABILITA',
          code: 'CPF9102',
          actor: 'NON_AUTENTICATO',
          workstation: sessionMeta().workstation,
          sourceIp: actorIp(req),
          action: `Export portabilità dati Art. 15/20 negato (${req.params.partnerId})`,
          outcome: 'DENIED',
          details: 'Richiesta esportazione dati personali interessato rifiutata senza token admin/DPO.',
          nis2Tag: 'GDPR-ART20',
        });
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore / DPO richiesta per esportare i dati interessato (Art. 15/20 GDPR).',
        });
        return;
      }
      const dataExport = db.exportPartnerGdprData(req.params.partnerId);
      auditLogger.logSysAdmin({
        severity: 'INFO',
        category: 'GDPR_PORTABILITA',
        code: 'CPC9503',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Export portabilità dati Art. 15/20 (${req.params.partnerId})`,
        outcome: 'SUCCESS',
        details: `Esportato pacchetto interessato (${dataExport.invoicesCount} fatture, ${dataExport.ddtCount} DDT).`,
        nis2Tag: 'GDPR-ART20',
      });
      res.json({ ok: true, exportPackage: dataExport });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/gdpr/subject/:partnerId/anonymize', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore / DPO richiesta per pseudonimizzazione Art. 17 GDPR.',
        });
        return;
      }
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
      const result = db.anonymizePartnerGdpr(req.params.partnerId, reason);
      auditLogger.logSysAdmin({
        severity: 'WARN',
        category: 'GDPR_OBLIO',
        code: 'CPC9502',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Pseudonimizzazione Art. 17 GDPR (${req.params.partnerId})`,
        outcome: 'SUCCESS',
        details: result.message,
        nis2Tag: 'GDPR-ART17',
      });
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/gdpr/breach', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore / DPO richiesta per registrare un Data Breach.',
        });
        return;
      }
      const breach = gdprService.recordBreach({
        reportedBy: 'ACG_ADMIN',
        severity: req.body?.severity,
        summary: String(req.body?.summary ?? ''),
        affectedDataCategories: String(req.body?.affectedDataCategories ?? ''),
        estimatedSubjects: Number(req.body?.estimatedSubjects ?? 0),
        garanteNotified72h: Boolean(req.body?.garanteNotified72h),
        subjectsNotified: Boolean(req.body?.subjectsNotified),
        containmentActions: String(req.body?.containmentActions ?? ''),
      });
      auditLogger.logSysAdmin({
        severity: breach.severity === 'CRITICA' || breach.severity === 'ALTA' ? 'CRITICAL' : 'WARN',
        category: 'GDPR_BREACH',
        code: 'CPC9504',
        actor: 'ACG_ADMIN',
        workstation: sessionMeta().workstation,
        sourceIp: actorIp(req),
        action: `Registrazione Data Breach Art. 33 (${breach.id})`,
        outcome: 'SUCCESS',
        details: `${breach.summary} (Soggetti stimati: ${breach.estimatedSubjects}, Garante72h=${breach.garanteNotified72h})`,
        nis2Tag: 'GDPR-ART33',
      });
      res.status(201).json({
        ok: true,
        breach,
        message: `CPC9504: Incidente Data Breach ${breach.id} registrato nel registro Art. 33 GDPR.`,
      });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/gdpr/retention-sweep', (req, res) => {
    if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
      res.status(401).json({
        ok: false,
        code: 'CPF9102',
        error: 'CPF9102: Autenticazione amministratore richiesta per eseguire la verifica Data Retention.',
      });
      return;
    }
    cleanupStaleUploads();
    gdprService.markRetentionSweepRun();
    auditLogger.logSysAdmin({
      severity: 'INFO',
      category: 'GDPR_RETENTION',
      code: 'CPC9505',
      actor: 'ACG_ADMIN',
      workstation: sessionMeta().workstation,
      sourceIp: actorIp(req),
      action: 'Verifica Data Retention Art. 5 GDPR',
      outcome: 'SUCCESS',
      details: 'Pulizia upload CSV scaduti eseguita e blocco fiscale decennale Art. 2220 C.C. verificato.',
      nis2Tag: 'GDPR-ART05',
    });
    res.json({
      ok: true,
      message: 'CPC9505: Verifica Data Retention (Art. 5 GDPR & Art. 2220 C.C.) completata con successo.',
    });
  });

  app.get('/api/crypto/status', (_req, res) => {
    res.json({
      ok: true,
      posture: sharedQuantumCrypto.getCryptoPosture(),
    });
  });

  app.post('/api/crypto/pqc-self-test', (req, res) => {
    const result = sharedQuantumCrypto.runSelfTest();
    auditLogger.logSysAdmin({
      severity: result.ok ? 'INFO' : 'CRITICAL',
      category: 'CRITTOGRAFIA_PQC',
      code: result.ok ? 'CPC9601' : 'CPF9601',
      actor: adminAuth.verifyBearerToken(req.headers.authorization)
        ? 'ACG_ADMIN'
        : sessionMeta().user,
      workstation: sessionMeta().workstation,
      sourceIp: actorIp(req),
      action: 'Auto-test crittografia Quantum-Ready (ML-KEM-768 + X25519 + ML-DSA-65)',
      outcome: result.ok ? 'SUCCESS' : 'ERROR',
      details: `Verifica PQC=${result.verified}, Firma ML-DSA-65=${result.signatureVerified}, Tempo=${result.durationMs}ms`,
      nis2Tag: 'ART21-CRYPTO',
    });
    res.json({
      ok: result.ok,
      result,
      posture: sharedQuantumCrypto.getCryptoPosture(),
      message: result.ok
        ? `CPC9601: Self-test Post-Quantum ML-KEM-768 + X25519 + ML-DSA-65 superato in ${result.durationMs} ms.`
        : 'CPF9601: Verifica crittografia Post-Quantum fallita.',
    });
  });

  // Erogazione frontend (middleware Vite in sviluppo, cartella dist/ statica in produzione)
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, error: 'CPF0404: Endpoint API non trovato.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ACG-ERP-SERVER] Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
