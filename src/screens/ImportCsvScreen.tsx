import React, { useState, useMemo, useEffect } from 'react';
import type { CsvMappingPreset } from '../types/accounting';
import type { CsvUploadProgress } from '../hooks/useErpClient';
import {
  CSV_MAX_FILE_BYTES,
  CSV_MAX_ROWS,
  CSV_PREVIEW_MAX_ROWS,
  CSV_PREVIEW_SLICE_BYTES,
  CSV_SAMPLE_TEMPLATES,
  CSV_TARGET_FIELDS,
  CsvColumnDefaults,
  CsvColumnMapping,
  CsvDuplicateMode,
  CsvImportSummary,
  CsvImportTarget,
  autoDetectColumnMapping,
  parseCsvText,
  validateCsvPreview,
} from '../utils/csvEngine';

interface ImportCsvScreenProps {
  initialTarget?: CsvImportTarget;
  presets: CsvMappingPreset[];
  onSavePresets: (presets: CsvMappingPreset[]) => Promise<{ ok: boolean; error?: string }>;
  onImportCsv: (payload: {
    target: CsvImportTarget;
    duplicateMode: CsvDuplicateMode;
    delimiter: ';' | ',' | 'AUTO';
    csvContent: string;
    columnMapping?: CsvColumnMapping;
    columnDefaults?: CsvColumnDefaults;
  }) => Promise<{ ok: boolean; error?: string; summary?: CsvImportSummary }>;
  onImportCsvFileStreaming: (
    file: File,
    options: {
      target: CsvImportTarget;
      duplicateMode: CsvDuplicateMode;
      delimiter: ';' | ',' | 'AUTO';
      columnMapping?: CsvColumnMapping;
      columnDefaults?: CsvColumnDefaults;
    },
    onProgress?: (p: CsvUploadProgress) => void
  ) => Promise<{ ok: boolean; error?: string; summary?: CsvImportSummary }>;
  onNavigateToArchive: (target: CsvImportTarget) => void;
}

const TARGET_LABELS: Record<CsvImportTarget, { title: string; keyHint: string }> = {
  MAGAZZINO: {
    title: 'Anagrafica Magazzino & Barcode EAN-13 (MAG200R)',
    keyHint: 'Chiave univoca: SKU · Supporto file fino a 300 MB e decimali italiani (es. 12,50)',
  },
  PARTNERS: {
    title: 'Fornitori & Clienti + SDI/PEC/IBAN (FOR300R)',
    keyHint: 'Chiave univoca: Partita IVA · Validazione Luhn-11 + C.F. + SDI server-side',
  },
  SCADENZARIO: {
    title: 'Scadenzario Partite Clienti & Fornitori (SCA400R)',
    keyHint: 'Chiave univoca: Direzione + P.IVA Partner + Numero Documento',
  },
  PRIMA_NOTA: {
    title: 'Movimenti Prima Nota Partita Doppia (ACG101R)',
    keyHint: 'Chiave univoca: Data + Rif. Documento · Verifica Piano dei Conti server-side',
  },
};

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export const ImportCsvScreen: React.FC<ImportCsvScreenProps> = ({
  initialTarget = 'MAGAZZINO',
  presets,
  onSavePresets,
  onImportCsv,
  onImportCsvFileStreaming,
  onNavigateToArchive,
}) => {
  const [target, setTarget] = useState<CsvImportTarget>(initialTarget);
  const [duplicateMode, setDuplicateMode] = useState<CsvDuplicateMode>('UPDATE');
  const [delimiter, setDelimiter] = useState<';' | ',' | 'AUTO'>('AUTO');
  const [csvContent, setCsvContent] = useState<string>(
    CSV_SAMPLE_TEMPLATES[initialTarget].content
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileSampleText, setFileSampleText] = useState<string>('');
  const [fileError, setFileError] = useState<string>('');
  const [uploadProgress, setUploadProgress] = useState<CsvUploadProgress | null>(null);
  const [lastSummary, setLastSummary] = useState<CsvImportSummary | null>(null);

  // Stato motore di personalizzazione mappatura colonne CSV
  const [columnMapping, setColumnMapping] = useState<CsvColumnMapping>({});
  const [columnDefaults, setColumnDefaults] = useState<CsvColumnDefaults>({});
  const [presetName, setPresetName] = useState('');

  useEffect(() => {
    setTarget(initialTarget);
    setSelectedFile(null);
    setFileSampleText('');
    setCsvContent(CSV_SAMPLE_TEMPLATES[initialTarget].content);
    setLastSummary(null);
    setFileError('');
    setColumnMapping({});
    setColumnDefaults({});
  }, [initialTarget]);

  const activeTextForPreview = selectedFile ? fileSampleText : csvContent;

  const parsed = useMemo(
    () => parseCsvText(activeTextForPreview, delimiter, CSV_PREVIEW_MAX_ROWS),
    [activeTextForPreview, delimiter]
  );

  // Sincronizza le intestazioni rilevate con la mappatura automatica al variare di intestazioni o archivio destinazione
  useEffect(() => {
    setColumnMapping((prev) => {
      const auto = autoDetectColumnMapping(target, parsed.headers);
      const next: CsvColumnMapping = {};
      for (const field of CSV_TARGET_FIELDS[target]) {
        const existing = prev[field.key];
        if (
          existing &&
          (existing === '__AUTO__' || existing === '__IGNORE__' || parsed.headers.includes(existing))
        ) {
          next[field.key] = existing;
        } else {
          next[field.key] = auto[field.key];
        }
      }
      return next;
    });
  }, [target, parsed.headers]);

  const previewRows = useMemo(
    () => validateCsvPreview(target, parsed.rows, columnMapping, columnDefaults),
    [target, parsed.rows, columnMapping, columnDefaults]
  );

  const validCount = useMemo(
    () => previewRows.filter((r) => r.valid).length,
    [previewRows]
  );

  const targetPresets = useMemo(
    () => presets.filter((p) => p.target === target),
    [presets, target]
  );

  const handleTargetChange = (next: CsvImportTarget) => {
    setTarget(next);
    setSelectedFile(null);
    setFileSampleText('');
    setCsvContent(CSV_SAMPLE_TEMPLATES[next].content);
    setFileError('');
    setLastSummary(null);
    setColumnMapping({});
    setColumnDefaults({});
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError('');
    setLastSummary(null);
    setUploadProgress(null);

    if (file.size === 0) {
      setFileError('Il file CSV selezionato è vuoto.');
      return;
    }
    if (file.size > CSV_MAX_FILE_BYTES) {
      setFileError('File troppo grande: dimensione massima consentita 300 MB.');
      return;
    }

    try {
      // Legge solo i primi 256 KB affinché l'apertura di file fino a 300 MB sia istantanea senza bloccare l'interfaccia
      const sliceBlob = file.slice(0, CSV_PREVIEW_SLICE_BYTES);
      const sliceText = await sliceBlob.text();
      setSelectedFile(file);
      setFileSampleText(sliceText);
      if (file.size <= CSV_PREVIEW_SLICE_BYTES) {
        setCsvContent(sliceText);
      }
    } catch {
      setFileError('Impossibile leggere l’anteprima del file CSV selezionato.');
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setFileSampleText('');
    setFileError('');
    setUploadProgress(null);
  };

  const handleDownloadTemplate = () => {
    const tpl = CSV_SAMPLE_TEMPLATES[target];
    const blob = new Blob(['\uFEFF' + tpl.content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = tpl.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAutoDetectMapping = () => {
    setColumnMapping(autoDetectColumnMapping(target, parsed.headers));
    setColumnDefaults({});
  };

  const handleSaveMappingPreset = async () => {
    const cleanName = presetName.trim();
    if (!cleanName) return;
    const nextPreset: CsvMappingPreset = {
      id: `preset-${Date.now()}`,
      name: cleanName,
      target,
      delimiter,
      mapping: { ...columnMapping },
      defaults: { ...columnDefaults },
    };
    const nextList = [
      nextPreset,
      ...presets.filter((p) => !(p.target === target && p.name.toLowerCase() === cleanName.toLowerCase())),
    ];
    const res = await onSavePresets(nextList);
    if (res.ok) {
      setPresetName('');
    }
  };

  const handleApplyPreset = (preset: CsvMappingPreset) => {
    setDelimiter(preset.delimiter);
    setColumnMapping({ ...preset.mapping });
    setColumnDefaults({ ...(preset.defaults ?? {}) });
  };

  const handleDeletePreset = async (id: string) => {
    await onSavePresets(presets.filter((p) => p.id !== id));
  };

  const handleExecuteImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setLastSummary(null);
    if (selectedFile) {
      setUploadProgress({ phase: 'INIT', loadedBytes: 0, totalBytes: selectedFile.size, percent: 0 });
      const res = await onImportCsvFileStreaming(
        selectedFile,
        {
          target,
          duplicateMode,
          delimiter,
          columnMapping,
          columnDefaults,
        },
        (prog) => setUploadProgress(prog)
      );
      setUploadProgress(null);
      if (res.summary) setLastSummary(res.summary);
      return;
    }

    const res = await onImportCsv({
      target,
      duplicateMode,
      delimiter,
      csvContent,
      columnMapping,
      columnDefaults,
    });
    if (res.summary) {
      setLastSummary(res.summary);
    }
  };

  const template = CSV_SAMPLE_TEMPLATES[target];
  const targetFields = CSV_TARGET_FIELDS[target];

  return (
    <form onSubmit={handleExecuteImport} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#166534] pb-2">
        <div>
          <div className="text-[#22d3ee] font-semibold">
            IMP800R — IMPORTAZIONE STREAMING CSV FINO A 300 MB &amp; MOTORE PERSONALIZZAZIONE COLONNE
          </div>
          <div className="text-xs text-[#22c55e]">{TARGET_LABELS[target].keyHint}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              handleClearFile();
              setCsvContent(template.content);
            }}
            className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
          >
            Carica Esempio CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="px-3 py-1 border border-[#22d3ee] text-[#22d3ee] text-xs font-semibold hover:bg-[#0d2211]"
          >
            Scarica Modello (.csv)
          </button>
        </div>
      </div>

      {/* Destinazione, controlli e modalità testo/file */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs sm:text-[13px]">
        <div className="md:col-span-5 border border-[#166534] bg-[#050d07] p-3 space-y-3">
          <div className="text-[#fde047] font-semibold border-b border-[#14532d] pb-1">
            1. ARCHIVIO DESTINAZIONE &amp; CARICAMENTO (FINO A 300 MB)
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor="csv-target" className="text-[#22d3ee]">
                Archivio di Destinazione:
              </label>
              <select
                id="csv-target"
                value={target}
                onChange={(e) => handleTargetChange(e.target.value as CsvImportTarget)}
                className="erp-select w-full"
              >
                <option value="MAGAZZINO">MAGAZZINO — Articoli &amp; Barcode EAN-13 (MAG200R)</option>
                <option value="PARTNERS">FORNITORI / CLIENTI — P.IVA, SDI &amp; IBAN (FOR300R)</option>
                <option value="SCADENZARIO">SCADENZARIO — Partite Attive/Passive (SCA400R)</option>
                <option value="PRIMA_NOTA">PRIMA NOTA — Movimenti Partita Doppia (ACG101R)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="csv-dup" className="text-[#22d3ee]">
                  Gestione Duplicati:
                </label>
                <select
                  id="csv-dup"
                  value={duplicateMode}
                  onChange={(e) => setDuplicateMode(e.target.value as CsvDuplicateMode)}
                  className="erp-select w-full"
                >
                  <option value="UPDATE">AGGIORNA ESISTENTI</option>
                  <option value="SKIP">SALTA DUPLICATI</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="csv-delim" className="text-[#22d3ee]">
                  Separatore Colonne:
                </label>
                <select
                  id="csv-delim"
                  value={delimiter}
                  onChange={(e) => setDelimiter(e.target.value as ';' | ',' | 'AUTO')}
                  className="erp-select w-full"
                >
                  <option value="AUTO">AUTO ({parsed.delimiter === ';' ? '; punto-virgola' : ', virgola'})</option>
                  <option value=";">Punto e virgola (; Excel IT)</option>
                  <option value=",">Virgola (, Standard CSV)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="csv-file" className="text-[#22d3ee]">
                Carica File Locale (.csv UTF-8 — max 300 MB):
              </label>
              <input
                id="csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="block w-full text-xs text-[#bbf7d0] file:mr-3 file:py-1 file:px-2.5 file:border file:border-[#4ade80] file:bg-[#14532d] file:text-[#f0fdf4] file:font-semibold hover:file:bg-[#166534] cursor-pointer"
              />
              {selectedFile && (
                <div className="flex items-center justify-between gap-2 bg-[#07190c] border border-[#22c55e] px-2 py-1 text-[11px] text-[#4ade80]">
                  <span>
                    Streaming attivo: <strong>{selectedFile.name}</strong> ({formatFileSize(selectedFile.size)})
                  </span>
                  <button
                    type="button"
                    onClick={handleClearFile}
                    className="text-[#fde047] hover:underline shrink-0"
                  >
                    Rimuovi file
                  </button>
                </div>
              )}
              {fileError && (
                <div className="text-[11px] text-[#f87171] font-semibold">{fileError}</div>
              )}
            </div>

            {uploadProgress && (
              <div className="border border-[#22d3ee] bg-[#040a05] p-2 space-y-1">
                <div className="flex justify-between text-[11px] text-[#22d3ee]">
                  <span>
                    {uploadProgress.phase === 'PROCESSING'
                      ? 'Elaborazione streaming su server...'
                      : 'Trasferimento chunked al server...'}
                  </span>
                  <span>
                    {formatFileSize(uploadProgress.loadedBytes)} / {formatFileSize(uploadProgress.totalBytes)} ({uploadProgress.percent}%)
                  </span>
                </div>
                <div className="w-full h-2 bg-[#09190c] border border-[#166534]">
                  <div
                    className="h-full bg-[#4ade80] transition-all"
                    style={{ width: `${uploadProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Destra: editor CSV manuale o anteprima iniziale file fino a 300 MB */}
        <div className="md:col-span-7 border border-[#166534] bg-[#050d07] p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between border-b border-[#14532d] pb-1">
            <label htmlFor="csv-raw" className="text-[#fde047] font-semibold">
              {selectedFile
                ? `2. ANTEPRIMA PRIME RIGHE DEL FILE (${formatFileSize(selectedFile.size)})`
                : '2. CONTENUTO CSV MANUALE (FINO A 500 RIGHE INCOLLA)'}
            </label>
            <span className="text-[11px] text-[#22d3ee]">
              {selectedFile
                ? `Colonne lette: ${parsed.headers.length} · Campionamento prime ${parsed.rows.length} righe`
                : `Righe rilevate: ${parsed.rows.length} / max ${CSV_MAX_ROWS} (usa Carica File per 300 MB)`}
            </span>
          </div>
          {selectedFile ? (
            <pre className="erp-field w-full font-mono text-[11px] leading-relaxed flex-1 min-h-[190px] max-h-[240px] overflow-auto whitespace-pre">
              {fileSampleText.slice(0, 8000)}
            </pre>
          ) : (
            <textarea
              id="csv-raw"
              rows={9}
              value={csvContent}
              onChange={(e) => {
                setCsvContent(e.target.value);
                setLastSummary(null);
              }}
              spellCheck={false}
              className="erp-field w-full font-mono text-xs leading-relaxed flex-1 min-h-[190px]"
            />
          )}
        </div>
      </div>

      {/* Sezione 3: Motore di personalizzazione e mappatura colonne */}
      <div className="border border-[#166534] bg-[#050d07] p-3 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#14532d] pb-1.5">
          <span className="text-[#fde047] font-semibold">
            3. MOTORE DI PERSONALIZZAZIONE COLONNE CSV ({target})
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Nome preset mappatura..."
              aria-label="Nome preset mappatura colonne"
              className="erp-field text-xs w-44"
            />
            <button
              type="button"
              onClick={handleSaveMappingPreset}
              disabled={!presetName.trim()}
              className="px-2.5 py-1 border border-[#4ade80] text-[#dcfce7] font-semibold hover:bg-[#14532d] disabled:opacity-40"
            >
              Salva Preset Colonne
            </button>
            <button
              type="button"
              onClick={handleAutoDetectMapping}
              className="px-2.5 py-1 border border-[#22d3ee] text-[#22d3ee] hover:bg-[#0d2211]"
            >
              Auto-Rileva Colonne
            </button>
          </div>
        </div>

        {targetPresets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-[#040a05] border border-[#14532d] px-2.5 py-1.5">
            <span className="text-[#22c55e] font-semibold">Preset salvati ({target}):</span>
            {targetPresets.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center border border-[#166534] bg-[#09190c] px-2 py-0.5 gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => handleApplyPreset(p)}
                  className="text-[#fde047] font-semibold hover:underline"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(p.id)}
                  aria-label={`Elimina preset ${p.name}`}
                  className="text-[#f87171] hover:underline"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="overflow-x-auto max-h-64 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="text-[#22d3ee] border-b border-[#14532d]">
                <th className="py-1 pr-2">CAMPO ARCHIVIO DESTINAZIONE</th>
                <th className="py-1 px-2">COLONNA FILE CSV ASSOCIATA</th>
                <th className="py-1 pl-2">VALORE FISSO / FALLBACK SE VUOTO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0f2915]">
              {targetFields.map((field) => {
                const currentMap = columnMapping[field.key] ?? '__AUTO__';
                return (
                  <tr key={field.key} className="hover:bg-[#09190c]">
                    <td className="py-1 pr-2 font-semibold text-[#f0fdf4] whitespace-nowrap">
                      {field.label}
                    </td>
                    <td className="py-1 px-2">
                      <select
                        aria-label={`Colonna CSV per ${field.key}`}
                        value={currentMap}
                        onChange={(e) =>
                          setColumnMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="erp-select w-full text-xs"
                      >
                        <option value="__AUTO__">-- Automatico (alias standard) --</option>
                        <option value="__IGNORE__">-- Ignora colonna CSV --</option>
                        {parsed.headers.map((h, i) => (
                          <option key={`${h}-${i}`} value={h}>
                            Colonna CSV: &ldquo;{parsed.rawHeaders[i] || h}&rdquo; [{h}]
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1 pl-2">
                      <input
                        type="text"
                        aria-label={`Valore predefinito per ${field.key}`}
                        value={columnDefaults[field.key] ?? ''}
                        onChange={(e) =>
                          setColumnDefaults((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        placeholder={field.defaultHint ? `Default es: ${field.defaultHint}` : 'Opzionale'}
                        className="erp-field w-full text-xs"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sezione 4: Griglia anteprima validazione */}
      <div className="border border-[#166534] bg-[#050d07] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-[#14532d] pb-1.5">
          <span className="text-[#22d3ee] font-semibold">
            4. ANTEPRIMA RIGHE CON MAPPATURA APPLICATA ({validCount} VALIDE SU {previewRows.length})
          </span>
          <span className="text-[#22c55e]">
            Intestazioni file: {parsed.headers.join(', ') || 'Nessuna'}
          </span>
        </div>

        <div className="max-h-48 overflow-y-auto">
          {previewRows.length === 0 ? (
            <div className="text-xs text-[#facc15] py-2">
              Nessuna riga dati rilevata. Inserire o caricare un file CSV con intestazione e almeno una riga.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="text-[#22d3ee] border-b border-[#14532d]">
                  <th className="py-1 pr-2 w-14">RIGA</th>
                  <th className="py-1 px-2 w-24">STATO</th>
                  <th className="py-1 px-2">DATI MAPPATI / ESITO VALIDAZIONE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0f2915]">
                {previewRows.map((row) => (
                  <tr key={row.rowNumber} className="hover:bg-[#09190c]">
                    <td className="py-1 pr-2 text-[#bbf7d0]">#{row.rowNumber}</td>
                    <td className="py-1 px-2 font-semibold">
                      {row.valid ? (
                        <span className="text-[#4ade80]">OK</span>
                      ) : (
                        <span className="text-[#f87171]">ERRORE</span>
                      )}
                    </td>
                    <td className="py-1 px-2">
                      <span className="text-[#f0fdf4]">{row.summary}</span>
                      {row.error && (
                        <span className="ml-2 text-[#f87171]">— {row.error}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Esito esecuzione importazione su server */}
      {lastSummary && (
        <div className="border border-[#4ade80] bg-[#07190c] p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#fde047] font-semibold">
              ESITO IMPORTAZIONE SERVER [{lastSummary.target}]:
            </span>
            <button
              type="button"
              onClick={() => onNavigateToArchive(lastSummary.target)}
              className="px-2.5 py-0.5 border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#14532d]"
            >
              Apri Archivio Aggiornato
            </button>
          </div>
          <div className="flex flex-wrap gap-4 text-[#f0fdf4]">
            <span>Totali: <strong>{lastSummary.totalRows}</strong></span>
            <span className="text-[#4ade80]">Inseriti: <strong>{lastSummary.importedCount}</strong></span>
            <span className="text-[#22d3ee]">Aggiornati: <strong>{lastSummary.updatedCount}</strong></span>
            <span className="text-[#fde047]">Saltati: <strong>{lastSummary.skippedCount}</strong></span>
            <span className={lastSummary.errorCount > 0 ? 'text-[#f87171]' : 'text-[#22c55e]'}>
              Errori: <strong>{lastSummary.errorCount}</strong>
            </span>
            {lastSummary.bytesProcessed !== undefined && (
              <span className="text-[#bbf7d0]">
                Dimensione elaborata: <strong>{formatFileSize(lastSummary.bytesProcessed)}</strong>
              </span>
            )}
          </div>
          {lastSummary.errors.length > 0 && (
            <ul className="list-disc pl-5 text-[#f87171] space-y-0.5">
              {lastSummary.errors.slice(0, 10).map((er) => (
                <li key={`${er.rowNumber}-${er.message}`}>
                  Riga {er.rowNumber}: {er.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={(!selectedFile && parsed.rows.length === 0) || Boolean(uploadProgress)}
          className="px-4 py-1.5 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] font-semibold hover:bg-[#166534] disabled:opacity-40"
        >
          {selectedFile
            ? `F10=Avvia Importazione Streaming 300MB (${formatFileSize(selectedFile.size)})`
            : `F10=Esegui Importazione CSV su Server (${parsed.rows.length} righe)`}
        </button>
      </div>
    </form>
  );
};
