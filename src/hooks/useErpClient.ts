import { useState, useEffect, useCallback } from 'react';
import type {
  AccountingState,
  AuditLogEntry,
  BusinessPartner,
  CompanyProfile,
  CryptoPostureReport,
  CustomizationProfile,
  DdtLine,
  DocumentTipo,
  ExternalApiKeySummary,
  ExternalRestConnector,
  ExternalSyncResult,
  GdprAssessmentReport,
  GdprBreachRecord,
  GdprDataSubjectExport,
  InvoiceLine,
  JournalCausal,
  JournalLine,
  LogChainVerification,
  LogSeverity,
  LogStream,
  MailConfigPublic,
  MailDispatchRecord,
  MovementType,
  Nis2AssessmentReport,
  PaymentMethod,
  PqcSelfTestResult,
  PriceSkuUpdatePayload,
  ReverseChargeNatura,
  ScheduleDirection,
  ScheduleItem,
  SdiStatus,
  VatRate,
  WarehouseItem,
} from '../types/accounting';
import {
  CSV_CHUNK_SIZE_BYTES,
  CSV_MAX_FILE_BYTES,
  CsvColumnDefaults,
  CsvColumnMapping,
  CsvDuplicateMode,
  CsvImportSummary,
  CsvImportTarget,
} from '../utils/csvEngine';

export interface ErpSessionInfo {
  systemName: string;
  subsystem: string;
  workstation: string;
  user: string;
  serverTime: string;
}

export interface AdminStatusInfo {
  mode: 'ENV' | 'CONFIG_FILE' | 'CLAIMED' | 'UNCLAIMED';
  configured: boolean;
  configFilePath?: string;
}

export interface CsvUploadProgress {
  phase: 'INIT' | 'UPLOADING' | 'PROCESSING';
  loadedBytes: number;
  totalBytes: number;
  percent: number;
}

export interface TerminalMessage {
  type: 'ok' | 'error' | 'info';
  text: string;
}

export function useErpClient() {
  const [state, setState] = useState<AccountingState | null>(null);
  const [session, setSession] = useState<ErpSessionInfo>({
    systemName: 'ACG ERP SERVER',
    subsystem: 'CONTAB',
    workstation: 'PDL-0001',
    user: 'CONTAB01',
    serverTime: '',
  });
  const [adminStatus, setAdminStatus] = useState<AdminStatusInfo>({
    mode: 'UNCLAIMED',
    configured: false,
  });
  // Il token Bearer amministratore è mantenuto esclusivamente in memoria (mai in localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [busy, setBusy] = useState<boolean>(true);
  const [message, setMessage] = useState<TerminalMessage>({
    type: 'info',
    text: 'Connessione al server contabile in corso...',
  });

  const refreshFromServer = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/state');
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? 'CPF0001: Errore di lettura archivio server.');
      }
      setState(data.state);
      if (data.session) setSession(data.session);
      if (data.adminStatus) setAdminStatus(data.adminStatus);
      setMessage({
        type: 'ok',
        text: data.message ?? 'CPC0001: Archivi sincronizzati dal server.',
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'CPF9001: Server non raggiungibile.',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    refreshFromServer();
  }, [refreshFromServer]);

  const executePost = useCallback(
    async (
      url: string,
      method: 'POST' | 'PUT',
      body?: unknown,
      extraHeaders?: Record<string, string>
    ): Promise<{ ok: boolean; error?: string; summary?: CsvImportSummary }> => {
      setBusy(true);
      try {
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json', ...extraHeaders },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9999: Operazione rifiutata dal server.';
          if (res.status === 401) {
            setAdminToken(null);
          }
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        if (data.state) setState(data.state);
        if (data.session) setSession(data.session);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        setMessage({
          type: 'ok',
          text: data.message ?? 'CPC0000: Operazione completata su server.',
        });
        return { ok: true, summary: data.summary };
      } catch {
        const errText = 'CPF9002: Errore di comunicazione TCP/IP con il server.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Azioni di autenticazione amministratore
  const claimAdminPassword = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      setBusy(true);
      try {
        const res = await fetch('/api/admin/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9101: Configurazione password fallita.';
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        setAdminToken(data.token ?? null);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        if (data.session) setSession(data.session);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true };
      } catch {
        const errText = 'CPF9002: Errore di rete durante la configurazione password.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const loginAdmin = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      setBusy(true);
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9102: Password non valida.';
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        setAdminToken(data.token ?? null);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true };
      } catch {
        const errText = 'CPF9002: Errore di rete durante autenticazione admin.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const logoutAdmin = useCallback(() => {
    setAdminToken(null);
    setMessage({ type: 'info', text: 'CPC9104: Sessione amministratore bloccata in memoria.' });
  }, []);

  const changeAdminPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      if (!adminToken) {
        return { ok: false, error: 'Autenticarsi prima come amministratore.' };
      }
      setBusy(true);
      try {
        const res = await fetch('/api/admin/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          const errText = data.error ?? 'CPF9102: Cambio password fallito.';
          if (res.status === 401) setAdminToken(null);
          setMessage({ type: 'error', text: errText });
          return { ok: false, error: errText };
        }
        setAdminToken(data.token ?? null);
        if (data.adminStatus) setAdminStatus(data.adminStatus);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true };
      } catch {
        const errText = 'CPF9002: Errore di rete cambio password.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    [adminToken]
  );

  const updateSystemName = useCallback(
    (systemName: string) => {
      if (!adminToken) {
        const errText = 'CPF9102: Autenticazione amministratore richiesta per cambiare nome sistema.';
        setMessage({ type: 'error', text: errText });
        return Promise.resolve({ ok: false, error: errText });
      }
      return executePost(
        '/api/admin/system-name',
        'PUT',
        { systemName },
        { Authorization: `Bearer ${adminToken}` }
      );
    },
    [adminToken, executePost]
  );

  const postJournalEntry = useCallback(
    (payload: {
      date: string;
      causal: JournalCausal;
      documentRef: string;
      description: string;
      partnerId?: string;
      vatAmount?: number;
      vatType?: 'DEBITO' | 'CREDITO';
      vatRate?: VatRate;
      reverseCharge?: boolean;
      reverseChargeNatura?: ReverseChargeNatura;
      reverseChargeVatAmount?: number;
      documentTipo?: DocumentTipo;
      lines: JournalLine[];
      createSchedule?: {
        dueDate: string;
        paymentMethod: PaymentMethod;
      };
    }) => executePost('/api/journal', 'POST', payload),
    [executePost]
  );

  const addWarehouseItem = useCallback(
    (item: Omit<WarehouseItem, 'id'>) => executePost('/api/warehouse/items', 'POST', item),
    [executePost]
  );

  const registerStockMovement = useCallback(
    (payload: {
      date: string;
      itemId: string;
      type: MovementType;
      quantity: number;
      unitCost: number;
      documentRef: string;
      partnerId?: string;
      note?: string;
    }) => executePost('/api/warehouse/movements', 'POST', payload),
    [executePost]
  );

  const upsertPartner = useCallback(
    (payload: Omit<BusinessPartner, 'id'>, existingId?: string) =>
      existingId
        ? executePost(`/api/partners/${existingId}`, 'PUT', payload)
        : executePost('/api/partners', 'POST', payload),
    [executePost]
  );

  const addScheduleItem = useCallback(
    (payload: {
      direction: ScheduleDirection;
      partnerId: string;
      documentNumber: string;
      issueDate: string;
      dueDate: string;
      amount: number;
      paymentMethod: PaymentMethod;
      bankAccountId?: string;
      note?: string;
    }) => executePost('/api/schedule', 'POST', payload),
    [executePost]
  );

  const settleScheduleItem = useCallback(
    (scheduleId: string, paidDate: string) =>
      executePost(`/api/schedule/${scheduleId}/settle`, 'POST', { paidDate }),
    [executePost]
  );

  const createInvoice = useCallback(
    (payload: {
      documentNumber?: string;
      documentTipo: DocumentTipo;
      direction: 'EMESSA' | 'INTEGRAZIONE_RC';
      issueDate: string;
      partnerId: string;
      lines: InvoiceLine[];
      reverseCharge: boolean;
      reverseChargeNatura?: ReverseChargeNatura;
      virtualVatRate?: VatRate;
      causale: string;
      paymentMethod: PaymentMethod;
      dueDate: string;
      linkedDdtId?: string;
      bankAccountId?: string;
    }) => executePost('/api/invoices', 'POST', payload),
    [executePost]
  );

  const sendInvoiceToSdi = useCallback(
    (invoiceId: string) => executePost(`/api/invoices/${invoiceId}/send-sdi`, 'POST'),
    [executePost]
  );

  const updateSdiOutcome = useCallback(
    (invoiceId: string, status: SdiStatus, note?: string) =>
      executePost(`/api/invoices/${invoiceId}/sdi-outcome`, 'POST', { status, note }),
    [executePost]
  );

  const createDdt = useCallback(
    (payload: {
      ddtNumber?: string;
      issueDate: string;
      partnerId: string;
      destinationAddress: string;
      transportCausal: string;
      carrierName: string;
      appearance: string;
      packagesCount: number;
      grossWeightKg: number;
      transportStartedAt: string;
      lines: DdtLine[];
      deductWarehouse: boolean;
      notes?: string;
    }) => executePost('/api/ddt', 'POST', payload),
    [executePost]
  );

  const convertDdtToInvoice = useCallback(
    (ddtId: string) => executePost(`/api/ddt/${ddtId}/to-invoice`, 'POST'),
    [executePost]
  );

  const updateCustomization = useCallback(
    (patch: Partial<CustomizationProfile>) => executePost('/api/customization', 'PUT', patch),
    [executePost]
  );

  const updateCompanyProfile = useCallback(
    (patch: Partial<CompanyProfile>) => executePost('/api/company', 'PUT', patch),
    [executePost]
  );

  const importCsv = useCallback(
    (payload: {
      target: CsvImportTarget;
      duplicateMode: CsvDuplicateMode;
      delimiter: ';' | ',' | 'AUTO';
      csvContent: string;
      columnMapping?: CsvColumnMapping;
      columnDefaults?: CsvColumnDefaults;
    }) => executePost('/api/import/csv', 'POST', payload),
    [executePost]
  );

  const importCsvFileStreaming = useCallback(
    async (
      file: File,
      options: {
        target: CsvImportTarget;
        duplicateMode: CsvDuplicateMode;
        delimiter: ';' | ',' | 'AUTO';
        columnMapping?: CsvColumnMapping;
        columnDefaults?: CsvColumnDefaults;
      },
      onProgress?: (p: CsvUploadProgress) => void
    ): Promise<{ ok: boolean; error?: string; summary?: CsvImportSummary }> => {
      if (file.size > CSV_MAX_FILE_BYTES) {
        const errText = 'CPF8010: File superiore al limite massimo di 300 MB.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      }

      setBusy(true);
      let uploadId: string | null = null;
      try {
        onProgress?.({ phase: 'INIT', loadedBytes: 0, totalBytes: file.size, percent: 0 });
        const initRes = await fetch('/api/import/csv/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedBytes: file.size, filename: file.name }),
        });
        const initData = await initRes.json();
        if (!initRes.ok || !initData.ok || !initData.uploadId) {
          throw new Error(initData.error ?? 'CPF8011: Impossibile avviare il trasferimento CSV.');
        }
        uploadId = initData.uploadId;

        let offset = 0;
        while (offset < file.size) {
          const slice = file.slice(offset, offset + CSV_CHUNK_SIZE_BYTES);
          const chunkBuf = await slice.arrayBuffer();
          const chunkRes = await fetch(`/api/import/csv/chunk/${uploadId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: chunkBuf,
          });
          const chunkData = await chunkRes.json();
          if (!chunkRes.ok || !chunkData.ok) {
            throw new Error(chunkData.error ?? 'CPF8012: Errore invio chunk CSV.');
          }
          offset += slice.size;
          onProgress?.({
            phase: 'UPLOADING',
            loadedBytes: offset,
            totalBytes: file.size,
            percent: Math.min(99, Math.round((offset / file.size) * 100)),
          });
        }

        onProgress?.({
          phase: 'PROCESSING',
          loadedBytes: file.size,
          totalBytes: file.size,
          percent: 100,
        });
        const commitRes = await fetch(`/api/import/csv/commit/${uploadId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options),
        });
        const commitData = await commitRes.json();
        uploadId = null;
        if (!commitRes.ok || !commitData.ok) {
          throw new Error(commitData.error ?? 'CPF8005: Elaborazione CSV su server fallita.');
        }

        if (commitData.state) setState(commitData.state);
        if (commitData.session) setSession(commitData.session);
        setMessage({
          type: 'ok',
          text: commitData.message ?? 'CPC8005: Importazione streaming completata.',
        });
        return { ok: true, summary: commitData.summary };
      } catch (err) {
        if (uploadId) {
          fetch(`/api/import/csv/upload/${uploadId}`, { method: 'DELETE' }).catch(() => {});
        }
        const errText = err instanceof Error ? err.message : 'CPF8099: Errore upload streaming CSV.';
        setMessage({ type: 'error', text: errText });
        return { ok: false, error: errText };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  const resetServerDatabase = useCallback(() => {
    if (!adminToken) {
      const errText =
        'CPF9102: Autenticazione amministratore richiesta per ripristinare gli archivi (sbloccare in WRKCFG).';
      setMessage({ type: 'error', text: errText });
      return Promise.resolve({ ok: false, error: errText });
    }
    return executePost('/api/system/reset', 'POST', undefined, {
      Authorization: `Bearer ${adminToken}`,
    });
  }, [adminToken, executePost]);

  // Log di audit applicativi e di sistema (SysAdmin)
  const fetchAuditLogs = useCallback(
    async (params: {
      stream: LogStream | 'ALL';
      severity?: LogSeverity | 'ALL';
      search?: string;
    }): Promise<{
      ok: boolean;
      entries?: AuditLogEntry[];
      verification?: LogChainVerification;
      error?: string;
    }> => {
      const qs = new URLSearchParams();
      qs.set('stream', params.stream);
      if (params.severity) qs.set('severity', params.severity);
      if (params.search) qs.set('search', params.search);
      const res = await fetch(`/api/logs?${qs.toString()}`, {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 401 && params.stream !== 'APP') {
          return { ok: false, error: data.error };
        }
        return { ok: false, error: data.error ?? 'Errore caricamento log.' };
      }
      return { ok: true, entries: data.entries, verification: data.verification };
    },
    [adminToken]
  );

  // Posta elettronica SMTP e OAuth2
  const fetchMailState = useCallback(async (): Promise<{
    ok: boolean;
    config?: MailConfigPublic;
    dispatches?: MailDispatchRecord[];
    error?: string;
  }> => {
    const res = await fetch('/api/mail/config');
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, config: data.config, dispatches: data.dispatches };
  }, []);

  const saveMailConfig = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Sbloccare prima la sessione amministratore.' };
      }
      const res = await fetch('/api/mail/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status === 401) setAdminToken(null);
        setMessage({ type: 'error', text: data.error ?? 'Errore salvataggio mail.' });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, config: data.config as MailConfigPublic };
    },
    [adminToken]
  );

  const testMailConnection = useCallback(async () => {
    if (!adminToken) {
      return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta per il test mail.' };
    }
    setBusy(true);
    try {
      const res = await fetch('/api/mail/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      setMessage({ type: data.ok ? 'ok' : 'error', text: data.message ?? data.error });
      return { ok: Boolean(data.ok), config: data.config as MailConfigPublic | undefined, error: data.error };
    } finally {
      setBusy(false);
    }
  }, [adminToken]);

  const sendMailMessage = useCallback(
    async (payload: { to: string; subject: string; textBody: string; simulateIfDisabled?: boolean }) => {
      setBusy(true);
      try {
        const res = await fetch('/api/mail/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setMessage({ type: 'error', text: data.error ?? 'Errore invio mail.' });
          return { ok: false, error: data.error };
        }
        setMessage({ type: 'ok', text: data.message });
        return {
          ok: true,
          record: data.record as MailDispatchRecord,
          dispatches: data.dispatches as MailDispatchRecord[],
        };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Chiavi API REST esterne e connettori in uscita
  const fetchExternalApiState = useCallback(async (): Promise<{
    ok: boolean;
    keys?: ExternalApiKeySummary[];
    connectors?: ExternalRestConnector[];
    error?: string;
  }> => {
    const res = await fetch('/api/external/connectors');
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, keys: data.keys, connectors: data.connectors };
  }, []);

  const createExternalApiKey = useCallback(
    async (label: string, scopes: ExternalApiKeySummary['scopes']) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Sbloccare prima la sessione amministratore.' };
      }
      const res = await fetch('/api/external/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ label, scopes }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return {
        ok: true,
        plainTextKey: data.plainTextKey as string,
        keys: data.keys as ExternalApiKeySummary[],
      };
    },
    [adminToken]
  );

  const revokeExternalApiKey = useCallback(
    async (id: string) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
      }
      const res = await fetch(`/api/external/keys/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, keys: data.keys as ExternalApiKeySummary[] };
    },
    [adminToken]
  );

  const saveExternalConnector = useCallback(
    async (payload: Record<string, unknown>) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
      }
      const res = await fetch('/api/external/connectors', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, connectors: data.connectors as ExternalRestConnector[] };
    },
    [adminToken]
  );

  const runConnectorSync = useCallback(
    async (id: string) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
      }
      setBusy(true);
      try {
        const res = await fetch(`/api/external/connectors/${id}/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setMessage({ type: 'error', text: data.error });
          return { ok: false, error: data.error };
        }
        if (data.state) setState(data.state);
        setMessage({ type: 'ok', text: data.message });
        return {
          ok: true,
          connectors: data.connectors as ExternalRestConnector[],
          syncResult: data.syncResult as ExternalSyncResult,
        };
      } finally {
        setBusy(false);
      }
    },
    [adminToken]
  );

  const runManualPriceSkuSync = useCallback(
    async (updates: PriceSkuUpdatePayload[], createIfMissing = true) => {
      setBusy(true);
      try {
        const res = await fetch('/api/external/sync-manual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates, createIfMissing }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setMessage({ type: 'error', text: data.error });
          return { ok: false, error: data.error };
        }
        if (data.state) setState(data.state);
        setMessage({ type: 'ok', text: data.message });
        return { ok: true, syncResult: data.syncResult as ExternalSyncResult };
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Scenario ricambi auto e reportistica NIS2
  const loadAutoPartsScenario = useCallback(
    () => executePost('/api/simulation/autoparts', 'POST'),
    [executePost]
  );

  const fetchNis2Report = useCallback(async (): Promise<{
    ok: boolean;
    report?: Nis2AssessmentReport;
    error?: string;
  }> => {
    const res = await fetch('/api/nis2/report', {
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, report: data.report };
  }, [adminToken]);

  const downloadBackupSnapshot = useCallback(async (): Promise<{
    ok: boolean;
    snapshot?: unknown;
    error?: string;
  }> => {
    if (!adminToken) {
      return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
    }
    const res = await fetch('/api/backup/snapshot', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, snapshot: data.snapshot };
  }, [adminToken]);

  const fetchGdprReport = useCallback(async (): Promise<{
    ok: boolean;
    report?: GdprAssessmentReport;
    error?: string;
  }> => {
    const res = await fetch('/api/gdpr/report', {
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    });
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, report: data.report };
  }, [adminToken]);

  const exportGdprSubjectData = useCallback(
    async (partnerId: string): Promise<{
      ok: boolean;
      exportPackage?: GdprDataSubjectExport;
      error?: string;
    }> => {
      const res = await fetch(`/api/gdpr/subject/${encodeURIComponent(partnerId)}/export`, {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) return { ok: false, error: data.error };
      return { ok: true, exportPackage: data.exportPackage };
    },
    [adminToken]
  );

  const anonymizeGdprSubject = useCallback(
    async (partnerId: string, reason?: string) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore / DPO richiesta.' };
      }
      return executePost(
        `/api/gdpr/subject/${encodeURIComponent(partnerId)}/anonymize`,
        'POST',
        { reason },
        { Authorization: `Bearer ${adminToken}` }
      );
    },
    [adminToken, executePost]
  );

  const recordGdprBreach = useCallback(
    async (payload: {
      severity: GdprBreachRecord['severity'];
      summary: string;
      affectedDataCategories: string;
      estimatedSubjects: number;
      garanteNotified72h: boolean;
      subjectsNotified: boolean;
      containmentActions: string;
    }) => {
      if (!adminToken) {
        return { ok: false, error: 'CPF9102: Autenticazione amministratore / DPO richiesta.' };
      }
      const res = await fetch('/api/gdpr/breach', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setMessage({ type: 'error', text: data.error });
        return { ok: false, error: data.error };
      }
      setMessage({ type: 'ok', text: data.message });
      return { ok: true, breach: data.breach as GdprBreachRecord };
    },
    [adminToken]
  );

  const runGdprRetentionSweep = useCallback(async () => {
    if (!adminToken) {
      return { ok: false, error: 'CPF9102: Autenticazione amministratore richiesta.' };
    }
    const res = await fetch('/api/gdpr/retention-sweep', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setMessage({ type: 'error', text: data.error });
      return { ok: false, error: data.error };
    }
    setMessage({ type: 'ok', text: data.message });
    return { ok: true };
  }, [adminToken]);

  const fetchCryptoStatus = useCallback(async (): Promise<{
    ok: boolean;
    posture?: CryptoPostureReport;
    error?: string;
  }> => {
    const res = await fetch('/api/crypto/status');
    const data = await res.json();
    if (!res.ok || !data.ok) return { ok: false, error: data.error };
    return { ok: true, posture: data.posture };
  }, []);

  const runPqcSelfTest = useCallback(async (): Promise<{
    ok: boolean;
    result?: PqcSelfTestResult;
    posture?: CryptoPostureReport;
    error?: string;
  }> => {
    setBusy(true);
    try {
      const res = await fetch('/api/crypto/pqc-self-test', {
        method: 'POST',
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const data = await res.json();
      setMessage({
        type: data.ok ? 'ok' : 'error',
        text: data.message ?? data.error ?? 'Test PQC completato.',
      });
      return {
        ok: Boolean(data.ok),
        result: data.result,
        posture: data.posture,
        error: data.error,
      };
    } finally {
      setBusy(false);
    }
  }, [adminToken]);

  return {
    state,
    session,
    adminStatus,
    adminUnlocked: Boolean(adminToken),
    busy,
    message,
    setMessage,
    refreshFromServer,
    claimAdminPassword,
    loginAdmin,
    logoutAdmin,
    changeAdminPassword,
    updateSystemName,
    postJournalEntry,
    addWarehouseItem,
    registerStockMovement,
    upsertPartner,
    addScheduleItem,
    settleScheduleItem,
    createInvoice,
    sendInvoiceToSdi,
    updateSdiOutcome,
    createDdt,
    convertDdtToInvoice,
    updateCustomization,
    updateCompanyProfile,
    importCsv,
    importCsvFileStreaming,
    resetServerDatabase,
    fetchAuditLogs,
    fetchMailState,
    saveMailConfig,
    testMailConnection,
    sendMailMessage,
    fetchExternalApiState,
    createExternalApiKey,
    revokeExternalApiKey,
    saveExternalConnector,
    runConnectorSync,
    runManualPriceSkuSync,
    loadAutoPartsScenario,
    fetchNis2Report,
    downloadBackupSnapshot,
    fetchGdprReport,
    exportGdprSubjectData,
    anonymizeGdprSubject,
    recordGdprBreach,
    runGdprRetentionSweep,
    fetchCryptoStatus,
    runPqcSelfTest,
  };
}
