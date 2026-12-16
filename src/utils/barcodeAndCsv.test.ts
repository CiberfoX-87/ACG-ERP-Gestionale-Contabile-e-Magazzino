import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEan13CheckDigit,
  findWarehouseItemByScan,
  generateEan13FromSku,
  validateBarcodeFormat,
} from './barcodeSupport.ts';
import {
  CSV_MAX_FILE_BYTES,
  CSV_SAMPLE_TEMPLATES,
  StreamingCsvParser,
  autoDetectColumnMapping,
  parseCsvText,
  parseItalianDecimal,
  resolveMappedField,
  validateCsvPreview,
} from './csvEngine.ts';
import { INITIAL_ACCOUNTING_STATE } from '../data/seedData.ts';

test('GS1 EAN-13 check digit, deterministic SKU generation, and scan lookup work properly', () => {
  assert.equal(computeEan13CheckDigit('800458200001'), 6);
  assert.equal(validateBarcodeFormat('8004582000016').valid, true);
  assert.equal(validateBarcodeFormat('8004582000019').valid, false);

  const generated = generateEan13FromSku('ALL-6082-CNC');
  assert.equal(generated.length, 13);
  assert.equal(validateBarcodeFormat(generated).valid, true);

  const byEan = findWarehouseItemByScan(INITIAL_ACCOUNTING_STATE.warehouseItems, '8004582000054');
  assert.equal(byEan?.sku, 'FLG-DN80-B');

  const bySku = findWarehouseItemByScan(INITIAL_ACCOUNTING_STATE.warehouseItems, 'acc-c45-40');
  assert.equal(bySku?.id, 'wh-1');
});

test('CSV Engine parses semicolon, comma, BOM, quoted fields, and Italian decimals cleanly', () => {
  const bomCsv =
    '\uFEFFsku;descrizione;giacenza;cmp\n' +
    '"BULL-10";"Bullone ""Speciale""; inox";25;"1.250,75"\n';
  const parsed = parseCsvText(bomCsv, 'AUTO');
  assert.equal(parsed.delimiter, ';');
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].sku, 'BULL-10');
  assert.equal(parsed.rows[0].descrizione, 'Bullone "Speciale"; inox');
  assert.equal(parseItalianDecimal(parsed.rows[0].cmp), 1250.75);

  const sampleCheck = validateCsvPreview(
    'MAGAZZINO',
    parseCsvText(CSV_SAMPLE_TEMPLATES.MAGAZZINO.content).rows
  );
  assert.equal(sampleCheck.every((r) => r.valid), true);

  const partnerCheck = validateCsvPreview(
    'PARTNERS',
    parseCsvText(CSV_SAMPLE_TEMPLATES.PARTNERS.content).rows
  );
  assert.equal(partnerCheck.every((r) => r.valid), true);
});

test('CSV Engine supports 300MB streaming across arbitrary chunk splits and custom column mapping', () => {
  assert.equal(CSV_MAX_FILE_BYTES, 300 * 1024 * 1024);

  const customCsv =
    '\uFEFFcod_interno;titolo_articolo;pz_stock;costo_u;colonna_scartata\r\n' +
    'ART-900;"Guarnizione ""PTFE""; alta";45;"12,40";IGNORAMI\r\n' +
    'ART-901;Cuscinetto RAD;12;8,50;XYZ\r\n';

  // Invia frammenti da 7 byte per verificare la macchina a stati in streaming ai confini di blocco
  const streamParser = new StreamingCsvParser('AUTO');
  const streamedRows: Record<string, string>[] = [];
  const counters = { dataRowIndex: 0 };
  for (let i = 0; i < customCsv.length; i += 7) {
    streamParser.pushChunk(customCsv.slice(i, i + 7), (r) => streamedRows.push(r), counters);
  }
  streamParser.finish((r) => streamedRows.push(r), counters);

  assert.equal(streamParser.getDetectedDelimiter(), ';');
  assert.equal(streamedRows.length, 2);
  assert.equal(streamedRows[0].titolo_articolo, 'Guarnizione "PTFE"; alta');

  const autoMap = autoDetectColumnMapping('MAGAZZINO', streamParser.getHeaders());
  assert.equal(autoMap.sku, '__AUTO__');

  const customMapping = {
    sku: 'cod_interno',
    name: 'titolo_articolo',
    quantity: 'pz_stock',
    averageCost: 'costo_u',
    category: '__IGNORE__',
  };
  const customDefaults = {
    category: 'Ricambi Speciali',
    vatRate: '10',
  };

  assert.equal(
    resolveMappedField(streamedRows[0], 'MAGAZZINO', 'sku', customMapping, customDefaults),
    'ART-900'
  );
  assert.equal(
    resolveMappedField(streamedRows[0], 'MAGAZZINO', 'category', customMapping, customDefaults),
    'Ricambi Speciali'
  );

  const preview = validateCsvPreview('MAGAZZINO', streamedRows, customMapping, customDefaults);
  assert.equal(preview.length, 2);
  assert.equal(preview.every((r) => r.valid), true);
  assert.match(preview[0].summary, /ART-900/);
  assert.match(preview[0].summary, /Q\.tà: 45/);
});
