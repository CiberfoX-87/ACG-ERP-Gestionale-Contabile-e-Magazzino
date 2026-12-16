import { useEffect, useRef } from 'react';

interface UseBarcodeScannerOptions {
  enabled?: boolean;
  minLength?: number;
  maxInterKeyMs?: number;
  onScan: (code: string) => void;
}

/**
 * Rimane in ascolto dei lettori hardware barcode HID USB/Bluetooth in emulazione tastiera.
 * Gli scanner emettono i caratteri rapidamente (< 55 ms tra un tasto e l'altro) seguiti da Invio.
 * Non intercetta mai la normale digitazione dell'utente in input, select o textarea.
 */
export function useBarcodeScanner({
  enabled = true,
  minLength = 4,
  maxInterKeyMs = 55,
  onScan,
}: UseBarcodeScannerOptions) {
  const bufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        bufferRef.current = '';
        return;
      }

      const now = performance.now();
      const delta = now - lastKeyTimeRef.current;

      if (e.key === 'Enter') {
        const candidate = bufferRef.current.trim();
        bufferRef.current = '';
        if (candidate.length >= minLength && delta <= maxInterKeyMs * 2) {
          e.preventDefault();
          onScanRef.current(candidate);
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (delta > maxInterKeyMs) {
          bufferRef.current = e.key;
        } else {
          bufferRef.current += e.key;
        }
        lastKeyTimeRef.current = now;
      } else if (e.key !== 'Shift') {
        bufferRef.current = '';
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, minLength, maxInterKeyMs]);
}
