import { useState, useMemo, useCallback } from 'react';
import { TerminalFrame, FunctionKeyDef } from './components/TerminalFrame';
import { PdfPreviewModal, DocumentPreviewPayload } from './components/PdfPreviewModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { MenuScreen, As400Route } from './screens/MenuScreen';
import { JournalScreen } from './screens/JournalScreen';
import { LedgerAndBalanceScreen } from './screens/LedgerAndBalanceScreen';
import { WarehouseScreen, WarehouseSubMode } from './screens/WarehouseScreen';
import { PartnersScreen } from './screens/PartnersScreen';
import { ScheduleScreen } from './screens/ScheduleScreen';
import { InvoicesSdiScreen } from './screens/InvoicesSdiScreen';
import { DdtScreen } from './screens/DdtScreen';
import { CustomizationScreen } from './screens/CustomizationScreen';
import { ImportCsvScreen } from './screens/ImportCsvScreen';
import { useAs400Client } from './hooks/useAs400Client';
import { useBarcodeScanner } from './hooks/useBarcodeScanner';
import { findWarehouseItemByScan, playScannerBeep } from './utils/barcodeSupport';
import type { CsvImportTarget } from './utils/csvEngine';

const ROUTE_META: Record<As400Route, { pgm: string; title: string }> = {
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
  } = useAs400Client();

  const [route, setRoute] = useState<As400Route>('MENU');
  const [warehouseMode, setWarehouseMode] = useState<WarehouseSubMode>('GIACENZE');
  const [warehouseInitialSearch, setWarehouseInitialSearch] = useState('');
  const [csvTarget, setCsvTarget] = useState<CsvImportTarget>('MAGAZZINO');
  const [preview, setPreview] = useState<DocumentPreviewPayload | null>(null);
  const [barcodeModalOpen, setBarcodeModalOpen] = useState(false);

  const navigateTo = useCallback((next: As400Route) => {
    setRoute(next);
    if (next === 'MAGAZZINO') setWarehouseMode('GIACENZE');
    if (next === 'MOVIMENTO_MAG') setWarehouseMode('REGISTRA_MOVIMENTO');
  }, []);

  const openCsvWithTarget = useCallback(
    (target: CsvImportTarget) => {
      setCsvTarget(target);
      navigateTo('IMPORT_CSV');
    },
    [navigateTo]
  );

  // Global HID USB/Bluetooth Barcode Reader listener when user is not typing inside an input
  useBarcodeScanner({
    enabled: Boolean(state && !preview && !barcodeModalOpen),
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

  const handleCommand = useCallback(
    (raw: string) => {
      const cmd = raw.trim().toUpperCase();
      if (cmd === '1' || cmd === 'WRKPNT') return navigateTo('PRIMA_NOTA');
      if (cmd === '2' || cmd === 'ADDJRN') return navigateTo('NUOVA_SCRITTURA');
      if (cmd === '3' || cmd === 'DSPPDC') return navigateTo('PIANO_CONTI');
      if (cmd === '4' || cmd === 'DSPBIL') return navigateTo('BILANCIO_IVA');
      if (cmd === '5' || cmd === 'WRKMAG') return navigateTo('MAGAZZINO');
      if (cmd === '6' || cmd === 'WRKMOV') return navigateTo('MOVIMENTO_MAG');
      if (cmd === '7' || cmd === 'WRKFOR') return navigateTo('FORNITORI');
      if (cmd === '8' || cmd === 'WRKSCA') return navigateTo('SCADENZARIO');
      if (cmd === '9' || cmd === 'WRKSDI' || cmd === 'WRKFATT') return navigateTo('FATTURE_SDI');
      if (cmd === '10' || cmd === 'WRKDDT') return navigateTo('DDT');
      if (cmd === '11' || cmd === 'WRKCFG' || cmd === 'CUSTOM') return navigateTo('PERSONALIZZAZIONE');
      if (cmd === '12' || cmd === 'CPYFRMIMPF' || cmd === 'WRKIMP' || cmd === 'IMPCSV') {
        return navigateTo('IMPORT_CSV');
      }
      if (cmd === 'BARCODE' || cmd === 'SCAN' || cmd === 'F8') {
        setBarcodeModalOpen(true);
        return;
      }
      if (cmd === '90' || cmd === 'RSTLIB') {
        resetServerDatabase();
        return;
      }
      if (cmd === 'GO MAIN' || cmd === 'MENU' || cmd === '0') return navigateTo('MENU');
      if (cmd === 'F5' || cmd === 'REFRESH') {
        refreshFromServer();
        return;
      }

      setMessage({
        type: 'error',
        text: `CPF0006: Comando o opzione "${cmd}" non riconosciuta. Usare 1-12, WRKPNT, WRKMAG, WRKCFG, CPYFRMIMPF, BARCODE o GO MAIN.`,
      });
    },
    [navigateTo, refreshFromServer, resetServerDatabase, setMessage]
  );

  const functionKeys: FunctionKeyDef[] = useMemo(() => {
    const keys: FunctionKeyDef[] = [];
    if (route !== 'MENU') {
      keys.push({
        key: 'F3',
        label: 'F3=Menu Principale',
        onClick: () => navigateTo('MENU'),
      });
    }
    keys.push({
      key: 'F5',
      label: 'F5=Aggiorna Server',
      onClick: () => refreshFromServer(),
    });
    if (route === 'PRIMA_NOTA') {
      keys.push({
        key: 'F6',
        label: 'F6=Nuova Scrittura',
        onClick: () => navigateTo('NUOVA_SCRITTURA'),
      });
    }
    if (route === 'MAGAZZINO') {
      keys.push({
        key: 'F6',
        label: 'F6=Nuovo Articolo',
        onClick: () => setWarehouseMode('NUOVO_ARTICOLO'),
      });
    }
    keys.push({
      key: 'F8',
      label: 'F8=Scanner Barcode',
      onClick: () => setBarcodeModalOpen(true),
    });
    if (route !== 'MENU') {
      keys.push({
        key: 'F12',
        label: 'F12=Indietro',
        onClick: () => {
          if (route === 'NUOVA_SCRITTURA') navigateTo('PRIMA_NOTA');
          else if (route === 'MOVIMENTO_MAG' || warehouseMode !== 'GIACENZE') {
            setWarehouseMode('GIACENZE');
            setRoute('MAGAZZINO');
          } else {
            navigateTo('MENU');
          }
        },
      });
    }
    return keys;
  }, [route, warehouseMode, navigateTo, refreshFromServer]);

  if (!state) {
    return (
      <div className="min-h-screen bg-[#020503] text-[#4ade80] flex items-center justify-center p-6 font-mono text-sm">
        <div className="border border-[#166534] bg-[#040a05] p-6 space-y-2 max-w-md w-full">
          <div className="text-[#22d3ee] font-semibold">{session.systemName} · SESSIONE {session.workstation}</div>
          <div>{message.text}</div>
        </div>
      </div>
    );
  }

  const meta = ROUTE_META[route];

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
        disableGlobalKeys={Boolean(preview || barcodeModalOpen)}
        onCommandSubmit={handleCommand}
      >
        {route === 'MENU' && (
          <MenuScreen
            state={state}
            onSelectRoute={navigateTo}
            onResetArchives={resetServerDatabase}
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

      <PdfPreviewModal preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}
