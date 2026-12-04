import { useCallback, useEffect } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps keyboard focus inside an open dialog.
 *
 * Two jobs, because a modal that does only one of them is still broken:
 *
 *   - on open, move focus into the dialog (to `initialFocus` when given, else
 *     the first focusable control) and remember where it came from;
 *   - on Tab / Shift+Tab at either edge, wrap to the other edge instead of
 *     letting focus walk into the page behind the backdrop.
 *
 * The focusable list is re-read on every Tab, so controls added after opening
 * (a validation message with a retry button, a row editor) are included.
 *
 * Returning the cleanup that restores the previous focus is what makes the
 * dialog a return trip: a keyboard user lands back on the button that opened
 * it, not at the top of the document.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  initialFocusRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!active) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = containerRef.current;
    const initial =
      initialFocusRef?.current ??
      container?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR) ??
      container;
    initial?.focus();

    return () => previousFocus?.focus();
  }, [active, containerRef, initialFocusRef]);

  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Tab') return;
      const container = containerRef.current;
      if (container === null) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        return;
      }

      if (event.shiftKey && (document.activeElement === first || document.activeElement === container)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [containerRef],
  );
}
