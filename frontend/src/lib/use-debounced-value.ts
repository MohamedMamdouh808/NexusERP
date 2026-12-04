import { useEffect, useState } from 'react';

/**
 * Returns `value` only after it has stopped changing for `delayMs`.
 *
 * Every list filter used to fire one server request per keystroke. A debounced
 * value keeps the input instant while the query waits for the typist to pause.
 * The delay is intentionally short (300 ms by default): long enough to collapse
 * a burst of keys, short enough that a search feels immediate.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
