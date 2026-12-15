import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdminAuthService } from './adminAuth.ts';
import { ErpDatabase, ErpServerError } from './database.ts';
import { generateFatturaPaXml } from '../src/utils/sdiAndReverseCharge.ts';

test('ErpDatabase enforces server-side Partita Doppia, P.IVA, CMP stock, and atomic schedule settlement', () => {
  const tmpFile = path.join(os.tmpdir(), `erp-test-${Date.now()}.json`);
  try {
    const db = new ErpDatabase(tmpFile);
    const initialCount = db.getState().journalEntries.length;

    // 1. Rejects unbalanced Partita Doppia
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

    // 2. Rejects invalid Italian P.IVA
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

    // 3. Rejects negative stock movement
    assert.throws(
      () =>
        db.registerStockMovement({
          date: '2026-11-19',
          itemId: 'wh-6', // currently 0 CF
          type: 'SCARICO',
          quantity: 5,
          unitCost: 26.5,
          documentRef: 'DDT-ERR',
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF5104'
    );

    // 4. Atomic schedule settlement creates Prima Nota entry and persists to disk
    const res = db.settleScheduleItem('sc-1', '2026-11-19');
    assert.match(res.message, /CPC6205/);
    assert.equal(db.getState().journalEntries.length, initialCount + 1);

    // 5. Reload from disk confirms persistence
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

    // 1. Transmit existing draft invoice FV-2026-234 (already linked to je-11/sc-7) -> no duplicate posting
    const draft = db.getState().invoices.find((i) => i.sdiStatus === 'BOZZA');
    assert.ok(draft, 'Expected seeded draft invoice');
    const sdiRes = db.sendInvoiceToSdi(draft.id);
    assert.match(sdiRes.message, /CPC7205/);
    const transmitted = sdiRes.state.invoices.find((i) => i.id === draft.id)!;
    assert.equal(transmitted.sdiStatus, 'CONSEGNATA');
    assert.ok(transmitted.sdiIdentifier?.startsWith('SDI-'));
    assert.equal(db.getState().journalEntries.length, beforeJournals);

    // 1b. Newly created ordinary invoice auto-posts Prima Nota + Scadenzario upon SDI transmission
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

    // 2. Create passive Reverse Charge TD16 invoice and transmit -> double VAT 1150 / 2150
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

    // 3. DDT creation with insufficient stock fails atomically without partial deduction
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

    // 4. Valid DDT creation deducts stock and converts 1-click to BOZZA invoice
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

    // 5. Customization persistence across reload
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

    // 1. Company profile rejects invalid P.IVA checksum
    assert.throws(
      () =>
        db.updateCompanyProfile({
          ragioneSociale: 'Nuova Industria S.p.A.',
          partitaIva: '08291430960', // invalid Luhn digit
        }),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF7712'
    );

    // 2. Valid company update persists across reload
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

    // 3. Rejects duplicate barcode across different SKUs
    assert.throws(
      () =>
        db.addWarehouseItem({
          sku: 'DUP-EAN-TEST',
          barcode: '8004582000016', // already assigned to wh-1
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

    // 4. CSV Import for MAGAZZINO inserts new items and updates existing SKU on UPDATE mode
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

    // 5. CSV Import for PRIMA_NOTA rejects invalid account codes gracefully per-row while importing valid ones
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
    // 1. Admin Auth first-run claim, login, tamper rejection & ENV mode
    const auth = new AdminAuthService(tmpAdmin, '', tmpConfig);
    assert.equal(auth.getMode(), 'UNCLAIMED');

    assert.throws(
      () => auth.claimInitialPassword('123'), // too short (< 6 chars)
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9104'
    );

    const claimed = auth.claimInitialPassword('SuperAdmin2026!');
    assert.equal(claimed.status.mode, 'CLAIMED');
    assert.equal(auth.verifyBearerToken(`Bearer ${claimed.token}`), true);
    assert.equal(auth.verifyBearerToken(`Bearer ${claimed.token}0`), false);

    // Second claim must fail
    assert.throws(
      () => auth.claimInitialPassword('OtherPass99'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9101'
    );

    // Wrong login rejected, correct login accepted
    assert.throws(
      () => auth.login('WrongPassword'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9102'
    );
    const logged = auth.login('SuperAdmin2026!');
    assert.equal(auth.verifyBearerToken(`Bearer ${logged.token}`), true);

    // Disk reload preserves claimed password without exposing plaintext
    const authReloaded = new AdminAuthService(tmpAdmin, '', tmpConfig);
    assert.equal(authReloaded.getMode(), 'CLAIMED');
    const rawAdminFile = fs.readFileSync(tmpAdmin, 'utf-8');
    assert.equal(rawAdminFile.includes('SuperAdmin2026!'), false);

    // Dedicated configuration file (adminPassword) overrides CLAIMED and supports live edit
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

    // Dedicated configuration file also supports scrypt adminPasswordHash + salt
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

    // ENV passcode overrides both config file and claimed mode
    const envAuth = new AdminAuthService(tmpAdmin + '.unused', 'EnvSecretPass!9', tmpConfig);
    assert.equal(envAuth.getMode(), 'ENV');
    assert.equal(envAuth.verifyBearerToken(`Bearer ${envAuth.login('EnvSecretPass!9').token}`), true);

    // 2. systemName cannot be altered via updateCustomization, only via updateSystemName
    const db = new ErpDatabase(tmpDb);
    db.updateCustomization({ systemName: 'BYPASS_ATTEMPT' });
    assert.equal(db.getState().customization.systemName, 'ACG ERP SERVER');

    const sysRes = db.updateSystemName('ROSSI ERP SERVER');
    assert.match(sysRes.message, /CPC7790/);
    const dbReloaded = new ErpDatabase(tmpDb);
    assert.equal(dbReloaded.getState().customization.systemName, 'ROSSI ERP SERVER');

    // 3. Multi-bank management & invoice bank selection in FatturaPA XML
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

    // 4. Streaming CSV file import (> 500 rows, verifying O(1) streaming without 500-row cap) with custom columns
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

    // Even valid password is blocked during active lockout window
    assert.throws(
      () => auth.login('LockoutTest2026!'),
      (err: unknown) => err instanceof ErpServerError && err.code === 'CPF9108' && err.status === 429
    );
  } finally {
    if (fs.existsSync(tmpAdmin)) fs.unlinkSync(tmpAdmin);
    if (fs.existsSync(tmpConfig)) fs.unlinkSync(tmpConfig);
  }
});


