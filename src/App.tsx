import { useState, useMemo, useCallback, useEffect } from 'react';
import { TerminalFrame, FunctionKeyDef } from './components/TerminalFrame';
import { PdfPreviewModal, DocumentPreviewPayload } from './components/PdfPreviewModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { FunctionKeyHelpModal } from './components/FunctionKeyHelpModal';
import { MenuScreen, ErpRoute } from './screens/MenuScreen';
import { JournalScreen } from './screens/JournalScreen';
import { LedgerAndBalanceScreen } from './screens/LedgerAndBalanceScreen';
import { WarehouseScreen, WarehouseSubMode } from './screens/WarehouseScreen';
import { PartnersScreen } from './screens/PartnersScreen';
import { ScheduleScreen } from './screens/ScheduleScreen';
import { InvoicesSdiScreen } from './screens/InvoicesSdiScreen';
import { DdtScreen } from './screens/DdtScreen';
import { CustomizationScreen } from './screens/CustomizationScreen';
import { ImportCsvScreen } from './screens/ImportCsvScreen';
import { AuditLogsScreen } from './screens/AuditLogsScreen';
import { MailScreen } from './screens/MailScreen';
import { ExternalRestScreen } from './screens/ExternalRestScreen';
import { AutoPartsSimScreen } from './screens/AutoPartsSimScreen';
import { Nis2GdprCryptoScreen } from './screens/Nis2GdprCryptoScreen';
import { useErpClient } from './hooks/useErpClient';
import { useBarcodeScanner } from './hooks/useBarcodeScanner';
import { findWarehouseItemByScan, playScannerBeep } from './utils/barcodeSupport';
import { AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE } from './data/autoPartsScenario';
import type { CsvImportTarget } from './utils/csvEngine';
import {
  MenuId,
  MenuItemDef,
  getMenuNode,
  resolveMenuOption,
  resolveSubmenuCommand,
} from './utils/menuTree';

const ROUTE_META: Record<ErpRoute, { pgm: string; title: string }> = {
  MENU: { pgm: 'ACG000M', title: 'MENU PRINCIPALE CONTABILITÀ E MAGAZZINO' },
  PRIMA_NOTA: { pgm: 'ACG101R', title: 'GESTIONE PRIMA NOTA E PARTITA DOPPIA' },
  NUOVA_SCRITTURA: { pgm: 'ACG102R', title: 'IMMISSIONE SCRITTURA CONTABILE' },
  PIANO_CONTI: { pgm: 'ACG201R', title: 'PIANO DEI CONTI E SALDI CONTABILI' },
  BILANCIO_IVA: { pgm: 'ACG202R', title: 'BILANCIO CEE (ART. 2424/2425) E LIQUIDAZIONE IVA' },
  MAGAZZINO: { pgm: 'MAG200R', title: 'GESTIONE MAGAZZINO, GIACENZE OIC 13 & BARCODE' },
  MOVIMENTO_MAG: { pgm: 'MAG210R', title: 'MOVIMENTI MAGAZZINO CARICO / SCARICO CMP' },
  FORNITORI: { pgm: 'FOR300R', title: 'ANAGRAFICA FORNITORI E CLIENTI (P.IVA / SDI)' },
  SCADENZARIO: { pgm: 'SCA400R', title: 'SCADENZARIO CLIENTI E FORNITORI' },
  FATTURE_SDI: { pgm: 'SDI500R', title: 'FATTURAZIONE ELETTRONICA SDI, REVERSE CHARGE & CORTESIA PDF' },
  DDT: { pgm: 'DDT600R', title: 'DOCUMENTI DI TRASPORTO (D.D.T. DPR 472/96) & STAMPA PDF' },
  PERSONALIZZAZIONE: { pgm: 'CFG700R', title: 'MOTORE DI PERSONALIZZAZIONE DITTA (P.IVA / RAG.SOC.), TERMINALE & PDF' },
  IMPORT_CSV: { pgm: 'IMP800R', title: 'IMPORTAZIONE DATI DA FILE CSV (CPYFRMIMPF)' },
  LOG_AUDIT: { pgm: 'LOG850R', title: 'REGISTRI AUDIT APPLICATIVO & AMMINISTRATORI (SHA3-512)' },
  EMAIL: { pgm: 'MAL860R', title: 'COMUNICAZIONI EMAIL AZIENDALI (SMTP TLS / OAUTH2 XOAUTH2)' },
  REST_API: { pgm: 'API870R', title: 'INTEGRAZIONE REST API ESTERNA PREZZI, CODICI ARTICOLI & OEM' },
  SIM_RICAMBI: { pgm: 'SIM900R', title: 'SIMULATORE GESTIONE AZIENDA RICAMBI AUTO (AUTORICAMBI ITALIA)' },
  NIS2_GDPR: { pgm: 'SEC950R', title: 'CONFORMITÀ NIS2, GDPR (REG. UE 2016/679) & CRITTOGRAFIA QUANTUM-READY' },
};

export default function App() {
  const {
    state,
    session,
    adminStatus,
    adminUnlocked,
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
  } = useErpClient();

  const [route, setRoute] = useState<ErpRoute>('MENU');
  const [activeMenuId, setActiveMenuId] = useState<MenuId>('MAIN');
  const [routeHistory, setRouteHistory] = useState<ErpRoute[]>([]);
  const [warehouseMode, setWarehouseMode] = useState<WarehouseSubMode>('GIACENZE');
  const [warehouseInitialSearch, setWarehouseInitialSearch] = useState('');
  const [csvTarget, setCsvTarget] = useState<CsvImportTarget>('MAGAZZINO');
  const [preview, setPreview] = useState<DocumentPreviewPayload | null>(null);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const navigateTo = useCallback((next: ErpRoute) => {
    setRoute((prev) => {
      if (prev !== next) {
        setRouteHistory((h) => [...h.slice(-15), prev]);
      }
      return next;
    });
    if (next === 'MAGAZZINO') setWarehouseMode('GIACENZE');
    if (next === 'MOVIMENTO_MAG') setWarehouseMode('REGISTRA_MOVIMENTO');
  }, []);

  const openMenuId = useCallback((menuId: MenuId) => {
    setActiveMenuId(menuId);
    setRoute('MENU');
  }, []);

  const goBackSubmenu = useCallback(() => {
    const parent = getMenuNode(activeMenuId).parentId;
    if (parent) {
      setActiveMenuId(parent);
    }
  }, [activeMenuId]);

  const goBack = useCallback(() => {
    if (route === 'MENU') {
      goBackSubmenu();
      return;
    }
    if (route === 'NUOVA_SCRITTURA') {
      navigateTo('PRIMA_NOTA');
      return;
    }
    if (route === 'MOVIMENTO_MAG' || (route === 'MAGAZZINO' && warehouseMode !== 'GIACENZE')) {
      setWarehouseMode('GIACENZE');
      setRoute('MAGAZZINO');
      return;
    }
    setRouteHistory((h) => {
      if (h.length === 0) {
        setRoute('MENU');
        return h;
      }
      const prev = h[h.length - 1];
      setRoute(prev);
      return h.slice(0, -1);
    });
  }, [route, warehouseMode, navigateTo, goBackSubmenu]);

  useEffect(() => {
    if (!helpModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'F1') {
        e.preventDefault();
        setHelpModalOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [helpModalOpen]);

  const openCsvWithTarget = useCallback(
    (target: CsvImportTarget) => {
      setCsvTarget(target);
      navigateTo('IMPORT_CSV');
    },
    [navigateTo]
  );

  // Listener globale per lettori barcode HID USB/Bluetooth quando l'utente non sta digitando in un campo input
  useBarcodeScanner({
    enabled: Boolean(state && !preview && !barcodeModalOpen && !helpModalOpen),
    onScan: (code) => {
      if (!state) return;
      const item = findWarehouseItemByScan(state.warehouseItems, code);
      if (item) {
        playScannerBeep('ok');
        setWarehouseInitialSearch(item.barcode || item.sku);
        setWarehouseMode('GIACENZE');
        setRoute('MAGAZZINO');
        setMessage({
          type: 'ok',
          text: `CPC5200: Lettura barcode HID ${item.barcode || item.sku} — ${item.name} (Giacenza: ${item.quantity} ${item.unit}).`,
        });
      } else {
        playScannerBeep('error');
        setMessage({
          type: 'error',
          text: `CPF5201: Barcode HID "${code}" non associato ad alcun articolo in magazzino.`,
        });
      }
    },
  });

  const activateMenuOption = useCallback(
    (item: MenuItemDef) => {
      if (item.action.kind === 'SUBMENU') {
        openMenuId(item.action.targetMenu);
        return;
      }
      if (item.action.kind === 'ROUTE') {
        navigateTo(item.action.targetRoute);
        return;
      }
      switch (item.action.command) {
        case 'BARCODE':
          setBarcodeModalOpen(true);
          break;
        case 'REFRESH':
          refreshFromServer();
          break;
        case 'RSTLIB':
          resetServerDatabase();
          break;
        case 'HELP':
          setHelpModalOpen(true);
          break;
      }
    },
    [navigateTo, openMenuId, refreshFromServer, resetServerDatabase]
  );

  const handleCommand = useCallback(
    (raw: string) => {
      const cmd = raw.trim().toUpperCase();

      if (route === 'MENU' && ['1', '2', '3', '4'].includes(cmd)) {
        const opt = resolveMenuOption(activeMenuId, cmd);
        if (opt) {
          activateMenuOption(opt);
          return;
        }
        setMessage({
          type: 'error',
          text: `CPF0006: Opzione "${cmd}" non presente nel menu corrente ${getMenuNode(activeMenuId).pgmId}.`,
        });
        return;
      }

      const targetSubmenu = resolveSubmenuCommand(cmd);
      if (targetSubmenu) {
        if (targetSubmenu === 'MAIN') {
          setRouteHistory([]);
        }
        openMenuId(targetSubmenu);
        return;
      }

      if (cmd === 'WRKPNT') return navigateTo('PRIMA_NOTA');
      if (cmd === 'ADDJRN') return navigateTo('NUOVA_SCRITTURA');
      if (cmd === 'DSPPDC') return navigateTo('PIANO_CONTI');
      if (cmd === 'DSPBIL') return navigateTo('BILANCIO_IVA');
      if (cmd === 'WRKMAG') return navigateTo('MAGAZZINO');
      if (cmd === 'WRKMOV') return navigateTo('MOVIMENTO_MAG');
      if (cmd === 'WRKFOR') return navigateTo('FORNITORI');
      if (cmd === 'WRKSCA') return navigateTo('SCADENZARIO');
      if (cmd === 'WRKSDI' || cmd === 'WRKFATT') return navigateTo('FATTURE_SDI');
      if (cmd === 'WRKDDT') return navigateTo('DDT');
      if (cmd === 'WRKCFG' || cmd === 'CUSTOM') return navigateTo('PERSONALIZZAZIONE');
      if (cmd === 'CPYFRMIMPF' || cmd === 'WRKIMP' || cmd === 'IMPCSV') {
        return navigateTo('IMPORT_CSV');
      }
      if (cmd === 'WRKLOG' || cmd === 'AUDIT' || cmd === 'LOG') {
        return navigateTo('LOG_AUDIT');
      }
      if (cmd === 'WRKMAIL' || cmd === 'MAIL' || cmd === 'SMTP') {
        return navigateTo('EMAIL');
      }
      if (cmd === 'WRKREST' || cmd === 'REST' || cmd === 'API') {
        return navigateTo('REST_API');
      }
      if (cmd === 'SIMAUTO' || cmd === 'RICAMBI' || cmd === 'AUTOPARTS') {
        return navigateTo('SIM_RICAMBI');
      }
      if (cmd === 'NIS2' || cmd === 'GDPR' || cmd === 'PQC' || cmd === 'CRYPTO') {
        return navigateTo('NIS2_GDPR');
      }
      if (cmd === 'BARCODE' || cmd === 'SCAN' || cmd === 'F8') {
        setBarcodeModalOpen(true);
        return;
      }
      if (cmd === 'HELP' || cmd === 'AIUTO' || cmd === 'F1') {
        setHelpModalOpen(true);
        return;
      }
      if (cmd === '90' || cmd === 'RSTLIB') {
        resetServerDatabase();
        return;
      }
      if (cmd === 'F5' || cmd === 'REFRESH') {
        refreshFromServer();
        return;
      }

      setMessage({
        type: 'error',
        text: `CPF0006: Comando o opzione "${cmd}" non riconosciuta. Usare 1-4 nel menu attivo oppure WRKPNT, WRKMAG, WRKCFG, GO CONTAB, GO MAGAZ, GO INTEG, GO SISTEM, GO MAIN.`,
      });
    },
    [
      route,
      activeMenuId,
      activateMenuOption,
      openMenuId,
      navigateTo,
      refreshFromServer,
      resetServerDatabase,
      setMessage,
    ]
  );

  const functionKeys: FunctionKeyDef[] = useMemo(() => {
    const keys: FunctionKeyDef[] = [
      {
        key: 'F1',
        label: 'F1=Aiuto',
        onClick: () => setHelpModalOpen(true),
      },
      {
        key: 'F2',
        label: 'F2=Log Audit',
        onClick: () => navigateTo('LOG_AUDIT'),
      },
    ];

    if (route !== 'MENU' || activeMenuId !== 'MAIN') {
      keys.push({
        key: 'F3',
        label: 'F3=Menu',
        onClick: () => {
          setRouteHistory([]);
          openMenuId('MAIN');
        },
      });
    } else {
      keys.push({
        key: 'F3',
        label: 'F3=Prima Nota',
        onClick: () => navigateTo('PRIMA_NOTA'),
      });
    }

    keys.push({
      key: 'F4',
      label: 'F4=Email SMTP/OAuth2',
      onClick: () => navigateTo('EMAIL'),
    });

    keys.push({
      key: 'F5',
      label: 'F5=Aggiorna',
      onClick: () => refreshFromServer(),
    });

    if (route === 'PRIMA_NOTA') {
      keys.push({
        key: 'F6',
        label: 'F6=Nuova Scrittura',
        onClick: () => navigateTo('NUOVA_SCRITTURA'),
      });
    } else if (route === 'MAGAZZINO' || route === 'MOVIMENTO_MAG') {
      keys.push({
        key: 'F6',
        label: 'F6=Nuovo Articolo',
        onClick: () => {
          setRoute('MAGAZZINO');
          setWarehouseMode('NUOVO_ARTICOLO');
        },
      });
    } else if (route !== 'MENU') {
      keys.push({
        key: 'F6',
        label: 'F6=Import CSV',
        onClick: () => navigateTo('IMPORT_CSV'),
      });
    } else {
      keys.push({
        key: 'F6',
        label: 'F6=Nuova Scrittura',
        onClick: () => navigateTo('NUOVA_SCRITTURA'),
      });
    }

    keys.push({
      key: 'F7',
      label: 'F7=REST API SKU',
      onClick: () => navigateTo('REST_API'),
    });

    keys.push({
      key: 'F8',
      label: 'F8=Barcode',
      onClick: () => setBarcodeModalOpen(true),
    });

    keys.push({
      key: 'F9',
      label: 'F9=Sim. Ricambi',
      onClick: () => navigateTo('SIM_RICAMBI'),
    });

    keys.push({
      key: 'F10',
      label: 'F10=NIS2/GDPR/PQC',
      onClick: () => navigateTo('NIS2_GDPR'),
    });

    keys.push({
      key: 'F11',
      label: 'F11=Personalizza',
      onClick: () => navigateTo('PERSONALIZZAZIONE'),
    });

    if (route !== 'MENU' || activeMenuId !== 'MAIN') {
      keys.push({
        key: 'F12',
        label: 'F12=Indietro',
        onClick: goBack,
      });
    } else {
      keys.push({
        key: 'F12',
        label: 'F12=Fatture SDI',
        onClick: () => navigateTo('FATTURE_SDI'),
      });
    }

    return keys;
  }, [route, activeMenuId, navigateTo, openMenuId, refreshFromServer, goBack]);

  if (!state) {
    return (
      <div className="min-h-screen bg-[#020503] text-[#4ade80] flex items-center justify-center p-6 font-mono text-sm">
        <div className="border border-[#166534] bg-[#040a05] p-6 space-y-2 max-w-md w-full">
          <div className="text-[#22d3ee] font-semibold">
            {session.systemName} · SESSIONE {session.workstation}
          </div>
          <div>{message.text}</div>
        </div>
      </div>
    );
  }

  const activeMenuNode = getMenuNode(activeMenuId);
  const meta =
    route === 'MENU'
      ? { pgm: activeMenuNode.pgmId, title: activeMenuNode.title }
      : ROUTE_META[route];

  return (
    <>
      <TerminalFrame
        programId={meta.pgm}
        screenTitle={meta.title}
        company={state.company}
        customization={state.customization}
        session={session}
        busy={busy}
        message={message}
        functionKeys={functionKeys}
        disableGlobalKeys={Boolean(preview || barcodeModalOpen || helpModalOpen)}
        onCommandSubmit={handleCommand}
      >
        {route === 'MENU' && (
          <MenuScreen
            state={state}
            activeMenuId={activeMenuId}
            adminUnlocked={adminUnlocked}
            onActivateOption={activateMenuOption}
            onNavigateSubmenu={openMenuId}
            onGoBackSubmenu={goBackSubmenu}
          />
        )}

        {(route === 'PRIMA_NOTA' || route === 'NUOVA_SCRITTURA') && (
          <JournalScreen
            state={state}
            mode={route === 'NUOVA_SCRITTURA' ? 'CREATE' : 'LIST'}
            onSetMode={(m) => navigateTo(m === 'CREATE' ? 'NUOVA_SCRITTURA' : 'PRIMA_NOTA')}
            onPostEntry={postJournalEntry}
            onOpenPreview={setPreview}
          />
        )}

        {(route === 'PIANO_CONTI' || route === 'BILANCIO_IVA') && (
          <LedgerAndBalanceScreen
            state={state}
            view={route}
            onSwitchView={(v) => navigateTo(v)}
            onOpenPreview={setPreview}
          />
        )}

        {(route === 'MAGAZZINO' || route === 'MOVIMENTO_MAG') && (
          <WarehouseScreen
            state={state}
            mode={warehouseMode}
            initialSearchQuery={warehouseInitialSearch}
            onSetMode={(m) => {
              setWarehouseMode(m);
              if (m === 'REGISTRA_MOVIMENTO') setRoute('MOVIMENTO_MAG');
              else setRoute('MAGAZZINO');
            }}
            onAddItem={addWarehouseItem}
            onRegisterMovement={registerStockMovement}
            onOpenPreview={setPreview}
            onGoToCsvImport={() => openCsvWithTarget('MAGAZZINO')}
          />
        )}

        {route === 'FORNITORI' && (
          <PartnersScreen
            state={state}
            onUpsertPartner={upsertPartner}
            onGoToCsvImport={() => openCsvWithTarget('PARTNERS')}
          />
        )}

        {route === 'SCADENZARIO' && (
          <ScheduleScreen
            state={state}
            onAddSchedule={addScheduleItem}
            onSettleSchedule={settleScheduleItem}
            onOpenPreview={setPreview}
          />
        )}

        {route === 'FATTURE_SDI' && (
          <InvoicesSdiScreen
            state={state}
            onCreateInvoice={createInvoice}
            onSendToSdi={sendInvoiceToSdi}
            onUpdateSdiOutcome={updateSdiOutcome}
            onOpenPreview={setPreview}
          />
        )}

        {route === 'DDT' && (
          <DdtScreen
            state={state}
            onCreateDdt={createDdt}
            onConvertToInvoice={convertDdtToInvoice}
            onOpenPreview={setPreview}
            onGoToInvoices={() => navigateTo('FATTURE_SDI')}
          />
        )}

        {route === 'PERSONALIZZAZIONE' && (
          <CustomizationScreen
            state={state}
            adminStatus={adminStatus}
            adminUnlocked={adminUnlocked}
            onClaimAdminPassword={claimAdminPassword}
            onLoginAdmin={loginAdmin}
            onLogoutAdmin={logoutAdmin}
            onChangeAdminPassword={changeAdminPassword}
            onUpdateSystemName={updateSystemName}
            onSaveCustomization={updateCustomization}
            onSaveCompany={updateCompanyProfile}
            onOpenPreview={setPreview}
          />
        )}

        {route === 'IMPORT_CSV' && (
          <ImportCsvScreen
            initialTarget={csvTarget}
            presets={state.customization.csvMappingPresets ?? []}
            onSavePresets={(csvMappingPresets) => updateCustomization({ csvMappingPresets })}
            onImportCsv={importCsv}
            onImportCsvFileStreaming={importCsvFileStreaming}
            onNavigateToArchive={(target) => {
              if (target === 'MAGAZZINO') navigateTo('MAGAZZINO');
              else if (target === 'PARTNERS') navigateTo('FORNITORI');
              else if (target === 'SCADENZARIO') navigateTo('SCADENZARIO');
              else navigateTo('PRIMA_NOTA');
            }}
          />
        )}

        {route === 'LOG_AUDIT' && (
          <AuditLogsScreen
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchLogs={fetchAuditLogs}
          />
        )}

        {route === 'EMAIL' && (
          <MailScreen
            companyName={state.company.ragioneSociale}
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchMailState={fetchMailState}
            onSaveMailConfig={saveMailConfig}
            onTestMailConnection={testMailConnection}
            onSendMail={sendMailMessage}
          />
        )}

        {route === 'REST_API' && (
          <ExternalRestScreen
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchExternalState={fetchExternalApiState}
            onCreateApiKey={createExternalApiKey}
            onRevokeApiKey={revokeExternalApiKey}
            onSaveConnector={saveExternalConnector}
            onRunConnectorSync={runConnectorSync}
            onRunManualSync={runManualPriceSkuSync}
          />
        )}

        {route === 'SIM_RICAMBI' && (
          <AutoPartsSimScreen
            state={state}
            onLoadScenario={loadAutoPartsScenario}
            onSyncPricesSample={() =>
              runManualPriceSkuSync(AUTO_PARTS_EXTERNAL_PRICE_FEED_SAMPLE, true)
            }
            onRegisterBarcodeMovement={async (itemId) => {
              const target = state.warehouseItems.find((w) => w.id === itemId);
              if (!target) return { ok: false, error: 'Articolo non trovato' };
              return registerStockMovement({
                date: '2026-11-19',
                itemId: target.id,
                type: 'CARICO',
                quantity: 10,
                unitCost: target.lastPurchaseCost || target.averageCost,
                documentRef: 'BARCODE-SIM-2026',
                note: 'Carico rapido simulatore ricambi auto',
              });
            }}
            onSendSimulatedEmail={(to, subject, textBody) =>
              sendMailMessage({ to, subject, textBody, simulateIfDisabled: true })
            }
            onNavigate={navigateTo}
          />
        )}

        {route === 'NIS2_GDPR' && (
          <Nis2GdprCryptoScreen
            state={state}
            adminUnlocked={adminUnlocked}
            adminStatus={adminStatus}
            onLoginAdmin={loginAdmin}
            onFetchNis2Report={fetchNis2Report}
            onDownloadBackupSnapshot={downloadBackupSnapshot}
            onFetchGdprReport={fetchGdprReport}
            onExportGdprSubject={exportGdprSubjectData}
            onAnonymizeGdprSubject={anonymizeGdprSubject}
            onRecordGdprBreach={recordGdprBreach}
            onRunGdprRetentionSweep={runGdprRetentionSweep}
            onFetchCryptoStatus={fetchCryptoStatus}
            onRunPqcSelfTest={runPqcSelfTest}
          />
        )}
      </TerminalFrame>

      <BarcodeScannerModal
        open={barcodeModalOpen}
        state={state}
        onClose={() => setBarcodeModalOpen(false)}
        onRegisterMovement={registerStockMovement}
        onGoToWarehouseItem={(q) => {
          setWarehouseInitialSearch(q);
          navigateTo('MAGAZZINO');
        }}
      />

      <FunctionKeyHelpModal
        open={helpModalOpen}
        programId={meta.pgm}
        screenTitle={meta.title}
        activeKeys={functionKeys}
        onClose={() => setHelpModalOpen(false)}
      />

      <PdfPreviewModal preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}
