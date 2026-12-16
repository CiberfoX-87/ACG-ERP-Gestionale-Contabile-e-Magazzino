import React, { useEffect, useState } from 'react';
import type { GeneratedPdfDocument } from '../utils/pdfEngine';

export type DocumentPreviewPayload =
  | { kind: 'PDF'; pdf: GeneratedPdfDocument }
  | { kind: 'XML'; filename: string; title: string; subtitle: string; content: string };

interface PdfPreviewModalProps {
  preview: DocumentPreviewPayload | null;
  onClose: () => void;
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({ preview, onClose }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfTab, setPdfTab] = useState<'SHEET' | 'NATIVE'>('SHEET');

  useEffect(() => {
    setPdfTab('SHEET');
    if (!preview) {
      setBlobUrl(null);
      return;
    }

    const blob =
      preview.kind === 'PDF'
        ? preview.pdf.blob
        : new Blob([preview.content], { type: 'application/xml;charset=utf-8' });

    const url = URL.createObjectURL(blob);
    setBlobUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [preview]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [preview, onClose]);

  if (!preview) return null;

  const filename = preview.kind === 'PDF' ? preview.pdf.filename : preview.filename;
  const title = preview.kind === 'PDF' ? preview.pdf.title : preview.title;
  const subtitle = preview.kind === 'PDF' ? preview.pdf.subtitle : preview.subtitle;
  const sheet = preview.kind === 'PDF' ? preview.pdf.previewSheet : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="pdf-preview-modal"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-6"
    >
      <div className="w-full max-w-5xl h-[90vh] bg-[#040a05] border-2 border-[#22c55e] flex flex-col">
        <div className="px-4 py-2.5 border-b border-[#166534] bg-[#050d07] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[#f0fdf4] font-bold text-sm">{title}</div>
            <div className="text-xs text-[#22d3ee]">
              {subtitle}
              {preview.kind === 'PDF'
                ? ` · ${preview.pdf.pageCount} pag. · ${(preview.pdf.byteLength / 1024).toFixed(1)} KB`
                : ' · Formato FatturaPA FPR12 XML'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {preview.kind === 'PDF' && (
              <>
                <button
                  type="button"
                  onClick={() => setPdfTab('SHEET')}
                  className={`px-2.5 py-1 text-xs font-semibold border ${
                    pdfTab === 'SHEET'
                      ? 'border-[#fde047] bg-[#0d2211] text-[#fde047]'
                      : 'border-[#166534] text-[#4ade80]'
                  }`}
                >
                  Anteprima Foglio A4
                </button>
                <button
                  type="button"
                  onClick={() => setPdfTab('NATIVE')}
                  className={`px-2.5 py-1 text-xs font-semibold border ${
                    pdfTab === 'NATIVE'
                      ? 'border-[#fde047] bg-[#0d2211] text-[#fde047]'
                      : 'border-[#166534] text-[#4ade80]'
                  }`}
                >
                  Viewer PDF Browser
                </button>
              </>
            )}
            {blobUrl && (
              <a
                href={blobUrl}
                download={filename}
                className="px-3 py-1 bg-[#14532d] border border-[#4ade80] text-[#f0fdf4] text-xs font-semibold hover:bg-[#166534]"
              >
                Scarica {preview.kind === 'PDF' ? 'PDF (.pdf)' : 'XML (.xml)'}
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 border border-[#fde047] text-[#fde047] text-xs font-semibold hover:bg-[#0d2211]"
            >
              ESC=Chiudi Anteprima
            </button>
          </div>
        </div>

        <div className="flex-1 bg-[#0b120d] overflow-auto p-4">
          {preview.kind === 'PDF' && pdfTab === 'SHEET' && sheet ? (
            <div className="mx-auto max-w-4xl bg-white text-slate-900 shadow-lg border border-slate-300 p-6 sm:p-8 font-sans relative overflow-hidden">
              {sheet.watermark && (
                <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center opacity-10">
                  <span className="text-5xl font-black tracking-widest -rotate-12 text-slate-700">
                    {sheet.watermark}
                  </span>
                </div>
              )}

              {/* Intestazione documento */}
              <div
                className="flex flex-wrap items-center justify-between gap-4 pb-4 mb-5 border-b-2"
                style={{
                  borderColor: sheet.accentColor,
                  backgroundColor:
                    sheet.layout === 'MODERNO_INDUSTRIALE' ? sheet.primaryColor : 'transparent',
                  color: sheet.layout === 'MODERNO_INDUSTRIALE' ? '#ffffff' : sheet.primaryColor,
                  padding: sheet.layout === 'MODERNO_INDUSTRIALE' ? '14px 16px' : '0 0 14px 0',
                }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-12 h-12 rounded flex items-center justify-center font-bold text-sm text-white shrink-0"
                    style={{ backgroundColor: sheet.accentColor }}
                  >
                    {sheet.monogram}
                  </div>
                  <div>
                    <div className="font-bold text-base leading-tight">{sheet.companyName}</div>
                    <div
                      className="text-xs"
                      style={{
                        color: sheet.layout === 'MODERNO_INDUSTRIALE' ? '#e2e8f0' : '#475569',
                      }}
                    >
                      {sheet.companyMeta}
                    </div>
                    {sheet.tagline && (
                      <div
                        className="text-[11px]"
                        style={{
                          color: sheet.layout === 'MODERNO_INDUSTRIALE' ? '#cbd5e1' : '#64748b',
                        }}
                      >
                        {sheet.tagline}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  className="px-3 py-2 rounded text-right"
                  style={{
                    backgroundColor:
                      sheet.layout === 'CLASSICO_FORMALE' ? sheet.primaryColor : 'transparent',
                    color:
                      sheet.layout === 'CLASSICO_FORMALE' || sheet.layout === 'MODERNO_INDUSTRIALE'
                        ? '#ffffff'
                        : sheet.accentColor,
                  }}
                >
                  <div className="font-bold text-xs tracking-wide">{sheet.docLabel}</div>
                  <div className="text-xs mt-0.5">
                    N° {sheet.docNumber} · {sheet.docDate}
                  </div>
                </div>
              </div>

              {/* Schede destinatario e dati trasporto */}
              {(sheet.leftCardLines || sheet.rightCardLines) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
                  {sheet.leftCardLines && (
                    <div className="border border-slate-200 bg-slate-50 rounded p-3 text-xs space-y-1">
                      <div className="font-bold" style={{ color: sheet.accentColor }}>
                        {sheet.leftCardTitle}
                      </div>
                      {sheet.leftCardLines.map((line, i) => (
                        <div key={i} className={i === 0 ? 'font-semibold text-slate-900' : 'text-slate-600'}>
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                  {sheet.rightCardLines && (
                    <div className="border border-slate-200 bg-slate-50 rounded p-3 text-xs space-y-1">
                      <div className="font-bold" style={{ color: sheet.accentColor }}>
                        {sheet.rightCardTitle}
                      </div>
                      {sheet.rightCardLines.map((line, i) => (
                        <div key={i} className="text-slate-700">
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tabella righe documento */}
              <div className="overflow-x-auto mb-5">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr style={{ backgroundColor: sheet.primaryColor, color: '#ffffff' }}>
                      {sheet.columns.map((col, idx) => (
                        <th key={idx} className="py-2 px-2.5 font-semibold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sheet.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="py-1.5 px-2.5 text-slate-800">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Nota legale Reverse Charge o trasporto */}
              {sheet.legalNote && (
                <div className="mb-5 border border-amber-400 bg-amber-50 text-amber-950 rounded p-3 text-xs">
                  {sheet.legalNote}
                </div>
              )}

              {/* Riquadro riepilogo totali */}
              {sheet.summaryRows && sheet.summaryRows.length > 0 && (
                <div className="flex justify-end mb-5">
                  <div
                    className="w-full sm:w-80 border rounded p-3 space-y-1.5 text-xs bg-slate-50"
                    style={{ borderColor: sheet.primaryColor }}
                  >
                    {sheet.summaryRows.map((sr, i) => (
                      <div
                        key={i}
                        className={`flex justify-between gap-2 ${
                          sr.bold ? 'font-bold text-sm pt-1 border-t border-slate-300' : ''
                        }`}
                        style={sr.bold ? { color: sheet.primaryColor } : undefined}
                      >
                        <span>{sr.label}:</span>
                        <span>{sr.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Piè di pagina */}
              <div className="pt-3 border-t border-slate-200 text-[11px] text-slate-500 flex justify-between gap-2">
                <span>{sheet.footerNote}</span>
                <span className="font-semibold shrink-0" style={{ color: sheet.primaryColor }}>
                  Pag. 1 di {preview.pdf.pageCount}
                </span>
              </div>
            </div>
          ) : preview.kind === 'PDF' && pdfTab === 'NATIVE' && blobUrl ? (
            <iframe
              title={title}
              src={blobUrl}
              className="w-full h-full bg-white border border-[#166534]"
            />
          ) : preview.kind === 'XML' ? (
            <pre className="w-full h-full overflow-auto p-3 text-xs text-[#bbf7d0] bg-[#040805] border border-[#166534] whitespace-pre-wrap">
              {preview.content}
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  );
};
