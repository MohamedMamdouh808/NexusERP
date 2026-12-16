import { useEffect, useRef } from 'react';

export interface HardwareScannerOptions {
  /** Whether the listener is active (default true). */
  readonly enabled?: boolean;
  /** Max milliseconds between consecutive keystrokes in a scanner burst (default 50). */
  readonly maxIntervalMs?: number;
  /** Minimum scanned length before firing `onScan` (default 4). */
  readonly minLength?: number;
  /** Ignore bursts when focus is already inside an editable input/textarea. */
  readonly ignoreWhenTypingInInput?: boolean;
  readonly onScan: (value: string) => void;
}

/**
 * Captures USB and Bluetooth HID keyboard-wedge barcode/QR scanner bursts.
 *
 * Handheld scanners emulate rapid keyboard entry (< 35ms/char) followed by
 * `Enter`. Normal human typing is slower and ignored so users can type freely.
 */
export function useHardwareScanner({
  enabled = true,
  maxIntervalMs = 50,
  minLength = 4,
  ignoreWhenTypingInInput = true,
  onScan,
}: HardwareScannerOptions): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastTimestamp = 0;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (ignoreWhenTypingInInput) {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
      }

      const now = Date.now();
      if (lastTimestamp !== 0 && now - lastTimestamp > maxIntervalMs) {
        buffer = '';
      }
      lastTimestamp = now;

      if (event.key === 'Enter' || event.key === 'Tab') {
        if (buffer.length >= minLength) {
          event.preventDefault();
          const scanned = buffer.trim();
          buffer = '';
          if (scanned !== '') {
            onScanRef.current(scanned);
          }
        } else {
          buffer = '';
        }
        return;
      }

      if (event.key.length === 1) {
        buffer += event.key;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, maxIntervalMs, minLength, ignoreWhenTypingInInput]);
}
