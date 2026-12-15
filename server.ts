import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { AdminAuthService } from './server/adminAuth.ts';
import { ErpDatabase, ErpServerError } from './server/database.ts';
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

  // Baseline security headers for every HTTP response
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    next();
  });

  // Prevent Vite dev middleware or static servers from exposing sensitive config, source, or data files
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
      '/rust-server',
      '/.env',
      '/.git',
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
    ];
    const isBlocked =
      sanitizedSlash.includes('..') ||
      blockedPrefixes.some(
        (prefix) => normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)
      );

    if (isBlocked) {
      res.status(403).json({
        ok: false,
        code: 'CPF9109',
        error: 'CPF9109: Accesso diretto ai file di configurazione o archivio server negato.',
      });
      return;
    }
    next();
  });

  if (!fs.existsSync(CSV_UPLOAD_DIR)) {
    fs.mkdirSync(CSV_UPLOAD_DIR, { recursive: true });
  }

  const db = new ErpDatabase();
  const adminAuth = new AdminAuthService();
  const pendingUploads = new Map<string, PendingCsvUpload>();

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

  // Authoritative Server API Routes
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

  // Admin Authentication & System Name Protection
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
      handleRouteError(err, res);
    }
  });

  app.post('/api/admin/login', (req, res) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const result = adminAuth.login(password);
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

  app.post('/api/admin/change-password', (req, res) => {
    try {
      if (!adminAuth.verifyBearerToken(req.headers.authorization)) {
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
        res.status(401).json({
          ok: false,
          code: 'CPF9102',
          error: 'CPF9102: Autenticazione amministratore richiesta per modificare il nome del sistema.',
        });
        return;
      }
      const systemName = typeof req.body?.systemName === 'string' ? req.body.systemName : '';
      const result = db.updateSystemName(systemName);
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
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/warehouse/items', (req, res) => {
    try {
      const result = db.addWarehouseItem(req.body);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/warehouse/movements', (req, res) => {
    try {
      const result = db.registerStockMovement(req.body);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/partners', (req, res) => {
    try {
      const result = db.upsertPartner(req.body);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/partners/:id', (req, res) => {
    try {
      const result = db.upsertPartner(req.body, req.params.id);
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/schedule', (req, res) => {
    try {
      const result = db.addScheduleItem(req.body);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/schedule/:id/settle', (req, res) => {
    try {
      const paidDate = typeof req.body?.paidDate === 'string' ? req.body.paidDate : '';
      const result = db.settleScheduleItem(req.params.id, paidDate);
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/invoices', (req, res) => {
    try {
      const result = db.createInvoice(req.body);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/invoices/:id/send-sdi', (req, res) => {
    try {
      const result = db.sendInvoiceToSdi(req.params.id);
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
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/ddt', (req, res) => {
    try {
      const result = db.createDdt(req.body);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.post('/api/ddt/:id/to-invoice', (req, res) => {
    try {
      const result = db.convertDdtToInvoice(req.params.id);
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/customization', (req, res) => {
    try {
      const result = db.updateCustomization(req.body ?? {});
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  app.put('/api/company', (req, res) => {
    try {
      const result = db.updateCompanyProfile(req.body ?? {});
      res.json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  // Inline CSV upload (small pasted text up to 500 rows)
  app.post('/api/import/csv', (req, res) => {
    try {
      const result = db.importCsvRecords(req.body ?? {});
      res.status(201).json({ ok: true, session: sessionMeta(), ...result });
    } catch (err) {
      handleRouteError(err, res);
    }
  });

  // Chunked streaming CSV upload up to 300 MB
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

  app.post('/api/system/reset', (_req, res) => {
    const state = db.resetToSeed();
    const session = sessionMeta();
    res.json({
      ok: true,
      session,
      adminStatus: adminAuth.getStatus(),
      state,
      message: 'CPC0999: Archivi server ripristinati ai saldi iniziali.',
    });
  });

  // Frontend Serving (Vite middleware in dev, dist/ static in production)
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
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
