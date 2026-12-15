import { useState, useEffect, useCallback } from 'react';
import type {
  AccountingState,
  BusinessPartner,
  CompanyProfile,
  CustomizationProfile,
  DdtLine,
  DocumentTipo,
  InvoiceLine,
  JournalCausal,
  JournalLine,
  MovementType,
  PaymentMethod,
  ReverseChargeNatura,
  ScheduleDirection,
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

export interface As400SessionInfo {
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

export function useAs400Client() {
  const [state, setState] = useState<AccountingState | null>(null);
  const [session, setSession] = useState<As400SessionInfo>({
    systemName: 'Sistema Contabile',
    subsystem: 'QINTER',
    workstation: 'QPADEV0001',
    user: 'CONTAB01',
    serverTime: '',
  });
  const [adminStatus, setAdminStatus] = useState<AdminStatusInfo>({
    mode: 'UNCLAIMED',
    configured: false,
  });
  // Admin Bearer token is kept strictly in memory (never in localStorage/sessionStorage)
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

  // Admin auth actions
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

  const resetServerDatabase = useCallback(
    () => executePost('/api/system/reset', 'POST'),
    [executePost]
  );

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
  };
}
