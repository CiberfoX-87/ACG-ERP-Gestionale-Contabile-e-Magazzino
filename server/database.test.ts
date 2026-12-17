import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdminAuthService } from './adminAuth.ts';
import { AuditLogger } from './auditLogger.ts';
import { ErpDatabase, ErpServerError } from './database.ts';
import { ExternalApiService } from './externalApi.ts';
import { GdprComplianceService } from './gdprCompliance.ts';
import { MailService } from './mailService.ts';
import { evaluateNis2Compliance } from './nis2Compliance.ts';
import { QuantumCryptoService, hashSha3_512 } from './quantumCrypto.ts';
import { generateFatturaPaXml } from '../src/utils/sdiAndReverseCharge.ts';

test('ErpDatabase enforces server-side Partita Doppia, P.IVA, CMP stock, and atomic schedule settlement', () => {
  const tmpFile = path.join(os.tmpdir(), `erp-test-${Date.now()}.json`);
  try {
    const db = new ErpDatabase(tmpFile);
    const initialCount = db.getState().journalEntries.length;

    // 1. Rifiuta scritture Partita Doppia sbilanciate
    assert.throws(
      () =>
        db.postJournalEntry({
          date: '2026-11-19',
          causal: 'PRIMA_NOTA',
          documentRef: 'ERR-1',
          description: 'Sbilanciata',
          lines: [
            { id: '1', accountCode: '1020', debit: 100, credit: 0 },
            { id: '2', accountCode: '4010', debit: 0, credit: 50 },
          ],
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF4102'
    );

    // 2. Rifiuta Partita IVA italiana non valida
    assert.throws(
      () =>
        db.upsertPartner({
          type: 'FORNITORE',
          ragioneSociale: 'Fornitore Errato S.r.l.',
          partitaIva: '01234567890',
          codiceFiscale: '01234567890',
          codiceSdi: 'M5UXCR1',
          pec: '',
          indirizzo: '',
          cap: '',
          citta: 'Milano',
          provincia: 'MI',
          iban: '',
          email: '',
          telefono: '',
          paymentTerms: 'BB_30GG',
          regimeFiscale: 'ORDINARIO',
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF3201'
    );

    // 3. Rifiuta movimento di scarico con giacenza negativa
    assert.throws(
      () =>
        db.registerStockMovement({
          date: '2026-11-19',
          itemId: 'wh-6', // attualmente 0 CF
          type: 'SCARICO',
          quantity: 5,
          unitCost: 26.5,
          documentRef: 'DDT-ERR',
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF5104'
    );

    // 4. Il saldo atomico scadenze genera registrazione Prima Nota e persiste su disco
    const res = db.settleScheduleItem('sc-1', '2026-11-19');
    assert.match(res.message, /CPC6205/);
    assert.equal(db.getState().journalEntries.length, initialCount + 1);

    // 5. Il ricaricamento da disco conferma la persistenza
    const dbReloaded = new ErpDatabase(tmpFile);
    assert.equal(dbReloaded.getState().journalEntries.length, initialCount + 1);
    const settled = dbReloaded.getState().scheduleItems.find((s) => s.id === 'sc-1');
    assert.equal(settled?.paidDate, '2026-11-19');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('ErpDatabase handles SDI transmission, Reverse Charge double-VAT posting, DDT stock/invoice conversion, and customization', () => {
  const tmpFile = path.join(os.tmpdir(), `erp-sdi-test-${Date.now()}.json`);
  try {
    const db = new ErpDatabase(tmpFile);
    const beforeJournals = db.getState().journalEntries.length;
    const beforeSchedules = db.getState().scheduleItems.length;

    // 1. Trasmette bozza fattura esistente FV-2026-234 (già collegata a je-11/sc-7) -> nessuna doppia registrazione
    const draft = db.getState().invoices.find((i) => i.sdiStatus === 'BOZZA');
    assert.ok(draft, 'Attesa fattura in bozza iniziale');
    const sdiRes = db.sendInvoiceToSdi(draft.id);
    assert.match(sdiRes.message, /CPC7205/);
    const transmitted = sdiRes.state.invoices.find((i) => i.id === draft.id)!;
    assert.equal(transmitted.sdiStatus, 'CONSEGNATA');
    assert.ok(transmitted.sdiIdentifier?.startsWith('SDI-'));
    assert.equal(db.getState().journalEntries.length, beforeJournals);

    // 1b. Nuova fattura ordinaria genera automaticamente Prima Nota e Scadenzario alla trasmissione SDI
    const client = db.getState().partners.find((p) => p.type === 'CLIENTE')!;
    const ordCreated = db.createInvoice({
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: '2026-11-19',
      partnerId: client.id,
      reverseCharge: false,
      causale: 'Vendita componente tornito',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-12-19',
      lines: [
        {
          id: 'ord-l1',
          sku: 'COMP-1',
          description: 'Componente tornito CNC',
          quantity: 10,
          unit: 'PZ',
          unitPrice: 50,
          discountPct: 0,
          vatRate: 22,
        },
      ],
    });
    db.sendInvoiceToSdi(ordCreated.invoice.id);
    assert.equal(db.getState().journalEntries.length, beforeJournals + 1);
    assert.equal(db.getState().scheduleItems.length, beforeSchedules + 1);

    // 2. Crea fattura passiva Reverse Charge TD16 e trasmette -> doppia annotazione IVA 1150 / 2150
    const supplier = db.getState().partners.find((p) => p.type === 'FORNITORE')!;
    const rcCreated = db.createInvoice({
      documentTipo: 'TD16',
      direction: 'INTEGRAZIONE_RC',
      issueDate: '2026-11-19',
      partnerId: supplier.id,
      reverseCharge: true,
      reverseChargeNatura: 'N6.7',
      virtualVatRate: 22,
      causale: 'Servizio manutenzione impianti',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-12-19',
      lines: [
        {
          id: 'rc-line-1',
          sku: 'MAN',
          description: 'Manutenzione impianto',
          quantity: 1,
          unit: 'NR',
          unitPrice: 1000,
          discountPct: 0,
          vatRate: 0,
          reverseChargeNatura: 'N6.7',
        },
      ],
    });
    const rcSentRes = db.sendInvoiceToSdi(rcCreated.invoice.id);
    const rcSent = rcSentRes.state.invoices.find((i) => i.id === rcCreated.invoice.id)!;
    const lastEntry = db.getState().journalEntries[0];
    assert.equal(lastEntry.reverseCharge, true);
    assert.equal(lastEntry.reverseChargeNatura, 'N6.7');
    assert.ok(lastEntry.lines.some((l) => l.accountCode === '1150' && l.debit === 220));
    assert.ok(lastEntry.lines.some((l) => l.accountCode === '2150' && l.credit === 220));
    assert.equal(rcSent.journalEntryId, lastEntry.id);

    // 3. Creazione DDT con giacenza insufficiente fallisce atomicamente senza scarichi parziali
    const wh1 = db.getState().warehouseItems.find((w) => w.id === 'wh-1')!;
    const qtyBeforeFail = wh1.quantity;
    assert.throws(
      () =>
        db.createDdt({
          issueDate: '2026-11-19',
          partnerId: db.getState().partners.find((p) => p.type === 'CLIENTE')!.id,
          destinationAddress: 'Via Test 1, Milano',
          transportCausal: 'VENDITA',
          carrierName: 'Mittente',
          appearance: 'Bancale',
          packagesCount: 1,
          grossWeightKg: 10,
          transportStartedAt: '19/11/2026 10:00',
          deductWarehouse: true,
          lines: [
            {
              id: 'dl1',
              itemId: wh1.id,
              sku: wh1.sku,
              description: wh1.name,
              unit: wh1.unit,
              quantity: qtyBeforeFail + 500,
              unitPrice: wh1.sellingPrice,
            },
          ],
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF5104'
    );
    assert.equal(
      db.getState().warehouseItems.find((w) => w.id === 'wh-1')!.quantity,
      qtyBeforeFail
    );

    // 4. Creazione DDT valida scala il magazzino e converte in 1 clic in fattura BOZZA
    const ddtRes = db.createDdt({
      issueDate: '2026-11-19',
      partnerId: db.getState().partners.find((p) => p.type === 'CLIENTE')!.id,
      destinationAddress: 'Via Test 1, Milano',
      transportCausal: 'VENDITA',
      carrierName: 'Mittente',
      appearance: 'Colli',
      packagesCount: 1,
      grossWeightKg: 12,
      transportStartedAt: '19/11/2026 11:00',
      deductWarehouse: true,
      lines: [
        {
          id: 'dl-ok',
          itemId: wh1.id,
          sku: wh1.sku,
          description: wh1.name,
          unit: wh1.unit,
          quantity: 2,
          unitPrice: wh1.sellingPrice,
        },
      ],
    });
    assert.equal(
      db.getState().warehouseItems.find((w) => w.id === 'wh-1')!.quantity,
      qtyBeforeFail - 2
    );
    const convRes = db.convertDdtToInvoice(ddtRes.ddt.id);
    assert.equal(convRes.invoice.sdiStatus, 'BOZZA');
    assert.equal(convRes.invoice.linkedDdtId, ddtRes.ddt.id);

    // 5. Persistenza personalizzazioni dopo ricaricamento da disco
    db.updateCustomization({
      terminalTheme: 'AMBRA_P3',
      pdfLayout: 'MODERNO_INDUSTRIALE',
      workstationId: 'PDL_TESORERIA_09',
    });
    const reloaded = new ErpDatabase(tmpFile);
    assert.equal(reloaded.getState().customization.terminalTheme, 'AMBRA_P3');
    assert.equal(reloaded.getState().customization.pdfLayout, 'MODERNO_INDUSTRIALE');
    assert.equal(reloaded.getState().customization.workstationId, 'PDL_TESORERIA_09');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('ErpDatabase handles Company P.IVA/Ragione Sociale customization, barcode enforcement, and CSV batch imports', () => {
  const tmpFile = path.join(os.tmpdir(), `erp-csv-comp-test-${Date.now()}.json`);
  try {
    const db = new ErpDatabase(tmpFile);

    // 1. Profilo azienda rifiuta P.IVA con cifra di controllo errata
    assert.throws(
      () =>
        db.updateCompanyProfile({
          ragioneSociale: 'Nuova Industria S.p.A.',
          partitaIva: '08291430960', // cifra di controllo non valida
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF7712'
    );

    // 2. Aggiornamento azienda valido persiste dopo ricaricamento
    const compRes = db.updateCompanyProfile({
      ragioneSociale: 'Nuova Industria Lombarda S.p.A.',
      partitaIva: '08291430968',
      codiceFiscale: '08291430968',
      iban: 'IT60X0542811101000000123456',
    });
    assert.match(compRes.message, /CPC7710/);
    const reloadedComp = new ErpDatabase(tmpFile);
    assert.equal(reloadedComp.getState().company.ragioneSociale, 'Nuova Industria Lombarda S.p.A.');
    assert.equal(reloadedComp.getState().company.partitaIva, '08291430968');

    // 3. Rifiuta barcode duplicato tra SKU differenti
    assert.throws(
      () =>
        db.addWarehouseItem({
          sku: 'DUP-EAN-TEST',
          barcode: '8004582000016', // già assegnato a wh-1
          name: 'Test duplicato',
          category: 'Test',
          unit: 'PZ',
          vatRate: 22,
          quantity: 1,
          minStock: 1,
          averageCost: 10,
          lastPurchaseCost: 10,
          sellingPrice: 20,
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF5011'
    );

    // 4. Importazione CSV MAGAZZINO inserisce nuovi articoli e aggiorna SKU esistenti in modalità UPDATE
    const whBefore = db.getState().warehouseItems.length;
    const csvWhRes = db.importCsvRecords({
      target: 'MAGAZZINO',
      duplicateMode: 'UPDATE',
      delimiter: ';',
      csvContent: [
        'sku;barcode;descrizione;categoria;um;iva;giacenza;scorta_min;cmp;prezzo_vendita',
        'CSV-NEW-01;8004582000214;Vite Inox M8;Viteria;PZ;22;150;20;0,85;1,60',
        'ACC-C45-40;8004582000016;Barra Tonda Acciaio C45 Ø40mm;Materie Prime;PZ;22;160;40;34,50;64,00',
      ].join('\n'),
    });
    assert.equal(csvWhRes.summary.importedCount, 1);
    assert.equal(csvWhRes.summary.updatedCount, 1);
    assert.equal(csvWhRes.summary.errorCount, 0);
    assert.equal(db.getState().warehouseItems.length, whBefore + 1);
    assert.equal(
      db.getState().warehouseItems.find((w) => w.sku === 'ACC-C45-40')?.quantity,
      160
    );

    // 5. Importazione CSV PRIMA_NOTA scarta singole righe con conti errati importando le valide
    const jeBefore = db.getState().journalEntries.length;
    const csvJeRes = db.importCsvRecords({
      target: 'PRIMA_NOTA',
      duplicateMode: 'SKIP',
      delimiter: ';',
      csvContent: [
        'data;causale;documento;descrizione;conto_dare;conto_avere;importo',
        '2026-11-19;PRIMA_NOTA;CSV-PN-01;Commissioni SEPA CSV;5080;1020;25,00',
        '2026-11-19;PRIMA_NOTA;CSV-PN-ERR;Conto inesistente;9999;1020;10,00',
      ].join('\n'),
    });
    assert.equal(csvJeRes.summary.importedCount, 1);
    assert.equal(csvJeRes.summary.errorCount, 1);
    assert.equal(db.getState().journalEntries.length, jeBefore + 1);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('AdminAuthService, protected systemName, multi-bank accounts, and streaming mapped CSV file import work end-to-end', async () => {
  const tmpDb = path.join(os.tmpdir(), `erp-db-adv-${Date.now()}.json`);
  const tmpAdmin = path.join(os.tmpdir(), `erp-admin-${Date.now()}.json`);
  const tmpConfig = path.join(os.tmpdir(), `erp-admin-cfg-${Date.now()}.json`);
  const tmpCsv = path.join(os.tmpdir(), `erp-stream-${Date.now()}.csv`);

  try {
    // 1. Admin Auth prima inizializzazione, login, blocco manomissioni e modalità ENV
    const auth = new AdminAuthService(tmpAdmin, '', tmpConfig);
    assert.equal(auth.getMode(), 'UNCLAIMED');

    assert.throws(
      () => auth.claimInitialPassword('123'), // troppo corta (< 6 caratteri)
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9104'
    );

    const claimed = auth.claimInitialPassword('SuperAdmin2026!');
    assert.equal(claimed.status.mode, 'CLAIMED');
    assert.equal(auth.verifyBearerToken(`Bearer ${claimed.token}`), true);
    assert.equal(auth.verifyBearerToken(`Bearer ${claimed.token}0`), false);

    // La seconda inizializzazione deve fallire
    assert.throws(
      () => auth.claimInitialPassword('OtherPass99'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9101'
    );

    // Accesso errato rifiutato, accesso corretto consentito
    assert.throws(
      () => auth.login('WrongPassword'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9102'
    );
    const logged = auth.login('SuperAdmin2026!');
    assert.equal(auth.verifyBearerToken(`Bearer ${logged.token}`), true);

    // Il ricaricamento da disco preserva la password registrata senza testo in chiaro
    const authReloaded = new AdminAuthService(tmpAdmin, '', tmpConfig);
    assert.equal(authReloaded.getMode(), 'CLAIMED');
    const rawAdminFile = fs.readFileSync(tmpAdmin, 'utf-8');
    assert.equal(rawAdminFile.includes('SuperAdmin2026!'), false);

    // Il file di configurazione dedicato (adminPassword) prevale su CLAIMED e supporta modifica a caldo
    fs.writeFileSync(tmpConfig, JSON.stringify({ adminPassword: 'FileConfigPass!2026' }), 'utf-8');
    assert.equal(authReloaded.getMode(), 'CONFIG_FILE');
    assert.equal(
      authReloaded.verifyBearerToken(`Bearer ${authReloaded.login('FileConfigPass!2026').token}`),
      true
    );
    assert.throws(
      () => authReloaded.changePassword('FileConfigPass!2026', 'NewPass99'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9107'
    );

    // Il file di configurazione dedicato supporta anche hash scrypt adminPasswordHash + salt
    const cfgSalt = 'config_salt_2026';
    const cfgHash = crypto.scryptSync('HashedCfgPass!26', cfgSalt, 64).toString('hex');
    fs.writeFileSync(
      tmpConfig,
      JSON.stringify({ adminPassword: '', adminPasswordHash: cfgHash, salt: cfgSalt }),
      'utf-8'
    );
    assert.equal(authReloaded.getMode(), 'CONFIG_FILE');
    assert.equal(
      authReloaded.verifyBearerToken(`Bearer ${authReloaded.login('HashedCfgPass!26').token}`),
      true
    );

    // La password in ENV prevale sia sul file config sia sulla modalità claimed
    const envAuth = new AdminAuthService(tmpAdmin + '.unused', 'EnvSecretPass!9', tmpConfig);
    assert.equal(envAuth.getMode(), 'ENV');
    assert.equal(envAuth.verifyBearerToken(`Bearer ${envAuth.login('EnvSecretPass!9').token}`), true);

    // 2. systemName non può essere alterato tramite updateCustomization, solo tramite updateSystemName
    const db = new ErpDatabase(tmpDb);
    db.updateCustomization({ systemName: 'BYPASS_ATTEMPT' });
    assert.equal(db.getState().customization.systemName, 'ACG ERP SERVER');

    const sysRes = db.updateSystemName('ROSSI ERP SERVER');
    assert.match(sysRes.message, /CPC7790/);
    const dbReloaded = new ErpDatabase(tmpDb);
    assert.equal(dbReloaded.getState().customization.systemName, 'ROSSI ERP SERVER');

    // 3. Gestione multi-banca e selezione conto su FatturaPA XML
    assert.throws(
      () =>
        db.updateCompanyProfile({
          bankAccounts: [
            {
              id: 'b1',
              bankName: 'Banca 1',
              iban: 'IT60X0306920700100000019283',
              isDefault: true,
              active: true,
            },
            {
              id: 'b2',
              bankName: 'Banca 2 Dup',
              iban: 'IT60X0306920700100000019283',
              isDefault: false,
              active: true,
            },
          ],
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF7717'
    );

    const bankUpdate = db.updateCompanyProfile({
      bankAccounts: [
        {
          id: 'b-intesa',
          bankName: 'Intesa Sanpaolo Corporate',
          iban: 'IT60X0306920700100000019283',
          bicSwift: 'BCITITMM',
          isDefault: false,
          active: true,
        },
        {
          id: 'b-bpm',
          bankName: 'Banco BPM Imprese',
          iban: 'IT28W0306911200100000045812',
          bicSwift: 'BAPPIT21',
          isDefault: true,
          active: true,
        },
      ],
    });
    assert.equal(bankUpdate.state.company.bankAccounts.length, 2);
    assert.equal(bankUpdate.state.company.iban, 'IT28W0306911200100000045812');

    const client = db.getState().partners.find((p) => p.type === 'CLIENTE')!;
    const invRes = db.createInvoice({
      documentTipo: 'TD01',
      direction: 'EMESSA',
      issueDate: '2026-11-19',
      partnerId: client.id,
      reverseCharge: false,
      causale: 'Fattura con banca dedicata',
      paymentMethod: 'BONIFICO_SEPA',
      dueDate: '2026-12-19',
      bankAccountId: 'b-intesa',
      lines: [
        {
          id: 'l-bank-1',
          sku: 'ACC-C45-40',
          description: 'Barra Tonda',
          quantity: 5,
          unit: 'PZ',
          unitPrice: 60,
          discountPct: 0,
          vatRate: 22,
        },
      ],
    });
    const xml = generateFatturaPaXml(invRes.invoice, db.getState().company, client, '00999');
    assert.match(xml, /<IstitutoFinanziario>Intesa Sanpaolo Corporate<\/IstitutoFinanziario>/);
    assert.match(xml, /<IBAN>IT60X0306920700100000019283<\/IBAN>/);
    assert.match(xml, /<BIC>BCITITMM<\/BIC>/);

    // 4. Importazione file CSV in streaming (> 500 righe, verifica streaming O(1) senza limite 500 righe) con mappatura colonne
    const lines: string[] = ['cod_interno;descr_estesa;giac_attuale;cmp_netto'];
    for (let i = 1; i <= 650; i++) {
      lines.push(`STRM-${i};Articolo Streaming #${i};${i % 50};"4,50"`);
    }
    fs.writeFileSync(tmpCsv, lines.join('\n'), 'utf-8');

    const streamRes = await db.importCsvFromFile({
      filePath: tmpCsv,
      target: 'MAGAZZINO',
      duplicateMode: 'UPDATE',
      delimiter: ';',
      columnMapping: {
        sku: 'cod_interno',
        name: 'descr_estesa',
        quantity: 'giac_attuale',
        averageCost: 'cmp_netto',
      },
      columnDefaults: {
        category: 'Bulloneria Streaming',
        vatRate: '22',
      },
    });
    assert.equal(streamRes.summary.totalRows, 650);
    assert.equal(streamRes.summary.importedCount, 650);
    assert.equal(streamRes.summary.errorCount, 0);
    const imported650 = streamRes.state.warehouseItems.find((w) => w.sku === 'STRM-650');
    assert.equal(imported650?.category, 'Bulloneria Streaming');
    assert.equal(imported650?.averageCost, 4.5);
  } finally {
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
    if (fs.existsSync(tmpAdmin)) fs.unlinkSync(tmpAdmin);
    if (fs.existsSync(tmpConfig)) fs.unlinkSync(tmpConfig);
    if (fs.existsSync(tmpCsv)) fs.unlinkSync(tmpCsv);
  }
});

test('AdminAuthService locks out repeated invalid login attempts with CPF9108', () => {
  const tmpAdmin = path.join(os.tmpdir(), `erp-lockout-${Date.now()}.json`);
  const tmpConfig = path.join(os.tmpdir(), `erp-lockout-cfg-${Date.now()}.json`);
  try {
    const auth = new AdminAuthService(tmpAdmin, '', tmpConfig);
    auth.claimInitialPassword('LockoutTest2026!');

    for (let attempt = 1; attempt <= 4; attempt++) {
      assert.throws(
        () => auth.login('WrongGuess99'),
        (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9102' && err.status === 401
      );
    }

    assert.throws(
      () => auth.login('WrongGuess99'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9108' && err.status === 429
    );

    // Anche la password valida è bloccata durante la finestra di blocco attiva
    assert.throws(
      () => auth.login('LockoutTest2026!'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9108' && err.status === 429
    );
  } finally {
    if (fs.existsSync(tmpAdmin)) fs.unlinkSync(tmpAdmin);
    if (fs.existsSync(tmpConfig)) fs.unlinkSync(tmpConfig);
  }
});

test('QuantumCryptoService provides ML-KEM-768 + X25519 + ML-DSA-65 roundtrip and AES-256-GCM secret sealing', () => {
  const tmpVault = path.join(os.tmpdir(), `erp-pqc-${Date.now()}.json`);
  try {
    const pqc = new QuantumCryptoService(tmpVault);
    const posture = pqc.getCryptoPosture();
    assert.equal(posture.vaultInitialized, true);
    assert.match(posture.kemAlgorithm, /ML-KEM-768/);
    assert.match(posture.signatureAlgorithm, /ML-DSA-65/);

    const sealed = pqc.sealSecret('TopSecretSmtpPass!2026', 'mail:smtpPassword');
    assert.ok(sealed.startsWith('PQC1:'));
    assert.equal(sealed.includes('TopSecretSmtpPass'), false);
    assert.equal(pqc.unsealSecret(sealed, 'mail:smtpPassword'), 'TopSecretSmtpPass!2026');
    // La mancata corrispondenza AAD di contesto fallisce la decifratura in modo pulito
    assert.equal(pqc.unsealSecret(sealed, 'wrong:context'), '');

    const rt = pqc.runSelfTest();
    assert.equal(rt.ok, true);
    assert.equal(rt.verified, true);
    assert.equal(rt.signatureVerified, true);
    assert.equal(rt.sharedSecretBits, 256);
    assert.equal(rt.vaultSealVerified, true);
  } finally {
    if (fs.existsSync(tmpVault)) fs.unlinkSync(tmpVault);
  }
});

test('AuditLogger maintains dual APP/SYS_ADMIN SHA3-512 hash chain, redacts secrets, and detects disk tampering', () => {
  const tmpLog = path.join(os.tmpdir(), `erp-audit-${Date.now()}.json`);
  try {
    const logger = new AuditLogger(tmpLog);
    logger.logApp({
      severity: 'INFO',
      category: 'PRIMA_NOTA',
      code: 'CPC4101',
      action: 'Registrazione fattura',
      outcome: 'SUCCESS',
      details: 'Authorization: Bearer secret_token_should_be_redacted password=MySecret123',
    });
    logger.logSysAdmin({
      severity: 'WARN',
      category: 'SICUREZZA',
      code: 'CPF9102',
      action: 'Tentativo accesso',
      outcome: 'DENIED',
      details: 'Password errata da PDL-99',
      nis2Tag: 'ART21-ACCESS',
    });

    const check = logger.verifyChain();
    assert.equal(check.valid, true);
    assert.equal(check.checkedEntries, 2);

    const appLogs = logger.query({ stream: 'APP' });
    assert.equal(appLogs.length, 1);
    assert.equal(appLogs[0].details.includes('secret_token_should_be_redacted'), false);
    assert.equal(appLogs[0].details.includes('MySecret123'), false);
    assert.match(appLogs[0].entryHash, /^[0-9a-f]{128}$/);

    // Manomissione su disco e ricaricamento -> verifyChain deve fallire
    const raw = JSON.parse(fs.readFileSync(tmpLog, 'utf-8')) as { entries: { details: string }[] };
    raw.entries[0].details = 'TAMPERED_DETAILS';
    fs.writeFileSync(tmpLog, JSON.stringify(raw), 'utf-8');

    const tamperedLogger = new AuditLogger(tmpLog);
    const badCheck = tamperedLogger.verifyChain();
    assert.equal(badCheck.valid, false);
  } finally {
    if (fs.existsSync(tmpLog)) fs.unlinkSync(tmpLog);
  }
});

test('MailService seals secrets at rest, validates addresses/SSRF OAuth URLs, and queues simulated dispatches', async () => {
  const tmpMail = path.join(os.tmpdir(), `erp-mail-${Date.now()}.json`);
  try {
    const mail = new MailService(tmpMail);

    // Rifiuta URL token OAuth2 su IP privato/localhost (SSRF)
    assert.throws(
      () =>
        mail.updateConfig({
          authMode: 'OAUTH2_CUSTOM',
          host: 'smtp.office365.com',
          port: 587,
          fromEmail: 'contabilita@officinerossi.it',
          oauthTokenUrl: 'https://169.254.169.254/latest/meta-data/',
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF8203'
    );

    const pub = mail.updateConfig({
      enabled: false,
      authMode: 'OAUTH2_MICROSOFT',
      host: 'smtp.office365.com',
      port: 587,
      fromName: 'Autoricambi Italia',
      fromEmail: 'fatture@autoricambi.it',
      username: 'fatture@autoricambi.it',
      oauthClientId: 'client-id-123',
      oauthClientSecret: 'SuperSecretOAuthClient!9',
      oauthRefreshToken: 'RefreshTokenOAuth!9',
    });
    assert.equal(pub.hasOauthClientSecret, true);
    assert.equal(pub.hasOauthRefreshToken, true);

    const diskContent = fs.readFileSync(tmpMail, 'utf-8');
    assert.equal(diskContent.includes('SuperSecretOAuthClient'), false);
    assert.equal(diskContent.includes('RefreshTokenOAuth'), false);
    assert.match(diskContent, /PQC1:/);

    // Rifiuta header injection / email non valida
    await assert.rejects(
      () =>
        mail.sendMail({
          to: 'bad@example.com\r\nBcc:evil@attacker.tld',
          subject: 'Test',
          textBody: 'Body',
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF8201'
    );

    const sent = await mail.sendMail({
      to: 'officina@clienti.it',
      subject: 'Fattura cortesia',
      textBody: 'In allegato documentazione contabile.',
      simulateIfDisabled: true,
    });
    assert.equal(sent.record.status, 'SIMULATED');
  } finally {
    if (fs.existsSync(tmpMail)) fs.unlinkSync(tmpMail);
  }
});

test('ExternalApiService enforces SHA3-512 scoped API keys and blocks SSRF connectors', () => {
  const tmpExt = path.join(os.tmpdir(), `erp-ext-${Date.now()}.json`);
  try {
    const ext = new ExternalApiService(tmpExt);
    const created = ext.createApiKey('B2B Listini', ['items:read']);
    assert.ok(created.plainTextKey.startsWith('acg_ext_'));

    // Il disco deve salvare SHA3-512 (128 caratteri hex), mai la chiave in chiaro
    const diskText = fs.readFileSync(tmpExt, 'utf-8');
    assert.equal(diskText.includes(created.plainTextKey), false);
    assert.ok(diskText.includes(hashSha3_512(created.plainTextKey)));

    // Verifica scope
    assert.ok(ext.verifyApiKey(created.plainTextKey, 'items:read'));
    assert.equal(ext.verifyApiKey(created.plainTextKey, 'prices:write'), null);

    // Protezioni anti-SSRF al salvataggio
    for (const ssrfUrl of [
      'http://127.0.0.1:8080/items',
      'http://localhost:3000/api/state',
      'http://169.254.169.254/latest/meta-data/',
      'https://internal-db.internal/feed',
    ]) {
      assert.throws(
        () => ext.upsertConnector({ name: 'SSRF Test', endpointUrl: ssrfUrl }),
        (err: unknown) => err instanceof ErpServerError && err.code === 'CPF8302'
      );
    }

    // Blocco chiavi prototipali nella configurazione dei campi mappati
    for (const badField of ['__proto__', 'constructor', 'prototype']) {
      assert.throws(
        () =>
          ext.upsertConnector({
            name: 'Campo Non Valido',
            endpointUrl: 'https://api.ricambiauto.example.it/v1/catalog',
            skuField: badField,
          }),
        (err: unknown) => err instanceof ErpServerError && err.code === 'CPF8307'
      );
    }

    // Connettore valido cifra apiKey su disco
    ext.upsertConnector({
      name: 'Fornitore Bosch API',
      endpointUrl: 'https://api.ricambiauto.example.it/v1/catalog',
      apiKey: 'BoschSecretFeedKey!2026',
    });
    const afterDisk = fs.readFileSync(tmpExt, 'utf-8');
    assert.equal(afterDisk.includes('BoschSecretFeedKey'), false);
    assert.match(afterDisk, /PQC1:/);

    // La revoca invalida immediatamente l'accesso
    ext.revokeApiKey(created.keySummary.id);
    assert.equal(ext.verifyApiKey(created.plainTextKey, 'items:read'), null);
  } finally {
    if (fs.existsSync(tmpExt)) fs.unlinkSync(tmpExt);
  }
});

test('Auto Parts scenario, GDPR Art. 15/17/20/33 workflows, and NIS2 assessment work cohesively', () => {
  const tmpDb = path.join(os.tmpdir(), `erp-gdpr-db-${Date.now()}.json`);
  const tmpAdmin = path.join(os.tmpdir(), `erp-gdpr-adm-${Date.now()}.json`);
  const tmpLog = path.join(os.tmpdir(), `erp-gdpr-log-${Date.now()}.json`);
  const tmpMail = path.join(os.tmpdir(), `erp-gdpr-mail-${Date.now()}.json`);
  const tmpExt = path.join(os.tmpdir(), `erp-gdpr-ext-${Date.now()}.json`);
  const tmpGdpr = path.join(os.tmpdir(), `erp-gdpr-state-${Date.now()}.json`);
  const tmpVault = path.join(os.tmpdir(), `erp-gdpr-vault-${Date.now()}.json`);

  try {
    const db = new ErpDatabase(tmpDb);
    const adminAuth = new AdminAuthService(tmpAdmin, 'AdminSecurePass!2026');
    const logger = new AuditLogger(tmpLog);
    const mail = new MailService(tmpMail);
    const ext = new ExternalApiService(tmpExt);
    const gdpr = new GdprComplianceService(tmpGdpr);
    const pqc = new QuantumCryptoService(tmpVault);

    // 1. Carica scenario Autoricambi Auto e applica aggiornamenti REST SKU/prezzi
    const scenario = db.loadAutoPartsScenario();
    assert.match(scenario.state.company.ragioneSociale, /Autoricambi Italia/);
    assert.ok(scenario.state.warehouseItems.some((i) => i.oemCode === '1K0615301AA'));

    const syncRes = db.applyExternalPriceSkuUpdates(
      [
        { sku: 'BRM-09977211', sellingPrice: 149.9 },
        {
          sku: 'NEW-OEM-01',
          oemCode: '8K0698151F',
          manufacturer: 'ATE',
          name: 'Pastiglie Posteriori ATE Ceramic',
          sellingPrice: 74.5,
          quantity: 12,
        },
      ],
      { createIfMissing: true }
    );
    assert.equal(syncRes.syncResult.updatedCount, 1);
    assert.equal(syncRes.syncResult.createdCount, 1);

    // 2. Esportazione portabilità GDPR Art. 15/20 e pseudonimizzazione Art. 17 preservando le scritture contabili
    const partnerId = db.getState().partners[0].id;
    const journalCountBefore = db.getState().journalEntries.length;
    const portability = db.exportPartnerGdprData(partnerId);
    assert.equal(portability.partner.id, partnerId);
    assert.match(portability.legalBasis, /Art\. 15.*Art\. 20/i);

    const anon = db.anonymizePartnerGdpr(partnerId, 'Esercizio diritto oblio');
    const anonPartner = anon.state.partners.find((p) => p.id === partnerId)!;
    assert.match(anonPartner.ragioneSociale, /^SOGGETTO ANONIMIZZATO GDPR-/);
    assert.equal(anonPartner.email, '');
    assert.equal(anon.state.journalEntries.length, journalCountBefore);

    // 3. Data Breach GDPR Art. 33 + controllo retention Art. 5 + report NIS2
    const breach = gdpr.recordBreach({
      reportedBy: 'DPO',
      severity: 'BASSA',
      summary: 'Accesso anomalo segnalato e contenuto immediatamente.',
      affectedDataCategories: 'Log sessione',
      estimatedSubjects: 1,
      garanteNotified72h: true,
      containmentActions: 'Token revocato.',
    });
    assert.ok(breach.id.startsWith('DBR-'));
    gdpr.markRetentionSweepRun();

    logger.logApp({
      severity: 'INFO',
      category: 'SIMULATORE',
      code: 'CPC9001',
      action: 'Caricato scenario autoricambi',
      outcome: 'SUCCESS',
      details: 'OK',
    });

    const gdprReport = gdpr.evaluate({
      state: db.getState(),
      adminAuth,
      auditLogger: logger,
      externalApi: ext,
      quantumCrypto: pqc,
    });
    assert.ok(gdprReport.percentage >= 90);
    assert.equal(gdprReport.anonymizedPartnersCount, 1);
    assert.equal(gdprReport.breaches.length, 1);

    const nis2Report = evaluateNis2Compliance({
      state: db.getState(),
      adminAuth,
      auditLogger: logger,
      mailService: mail,
      externalApi: ext,
    });
    assert.equal(nis2Report.logChainValid, true);
    assert.ok(nis2Report.controls.some((c) => c.id === 'NIS2-CRY-08' && /ML-KEM-768/.test(c.evidence)));
  } finally {
    for (const f of [tmpDb, tmpAdmin, tmpLog, tmpMail, tmpExt, tmpGdpr, tmpVault]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }
});

test('AdminAuthService rejects empty/malformed Bearer headers while ErpDatabase resetToSeed restores initial state cleanly', () => {
  const tmpDb = path.join(os.tmpdir(), `erp-reset-db-${Date.now()}.json`);
  const tmpAdmin = path.join(os.tmpdir(), `erp-reset-adm-${Date.now()}.json`);
  try {
    const auth = new AdminAuthService(tmpAdmin, 'ResetGuardPass!2026');
    assert.equal(auth.verifyBearerToken(undefined), false);
    assert.equal(auth.verifyBearerToken(''), false);
    assert.equal(auth.verifyBearerToken('Basic dGVzdA=='), false);
    assert.equal(auth.verifyBearerToken('Bearer invalid-token'), false);

    const { token } = auth.login('ResetGuardPass!2026');
    assert.equal(auth.verifyBearerToken(`Bearer ${token}`), true);

    const db = new ErpDatabase(tmpDb);
    const seedJournals = db.getState().journalEntries.length;
    db.loadAutoPartsScenario();
    assert.notEqual(db.getState().company.ragioneSociale, 'Officine Meccaniche Rossi S.r.l.');
    const resetState = db.resetToSeed();
    assert.equal(resetState.journalEntries.length, seedJournals);
  } finally {
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
    if (fs.existsSync(tmpAdmin)) fs.unlinkSync(tmpAdmin);
  }
});




