import { useEffect, useState } from 'react';
import {
  applyDensity,
  applyTheme,
  resolveTheme,
  setDensity,
  setTheme,
  storedDensity,
  storedTheme,
  type Density,
  type ThemePreference,
} from './theme';

/**
 * Theme and density in one hook. The language lives in the i18n module and is
 * read there - nothing here keeps a second copy of it.
 *
 * `main.tsx` applies stored preferences before first paint. This hook then applies
 * them again from effects (never by mutating the DOM during React render).
 */
export function useAppearance() {
  const [preference, setPreference] = useState<ThemePreference>(storedTheme);
  const [density, setDensityState] = useState<Density>(storedDensity);
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => resolveTheme(storedTheme()));

  useEffect(() => {
    setResolved(applyTheme(preference));
    applyDensity(density);
  }, [preference, density]);

  const theme = (next: ThemePreference) => {
    setPreference(next);
    setResolved(setTheme(next));
  };
  const compact = (next: Density) => {
    setDensityState(next);
    setDensity(next);
    applyDensity(next);
  };

  return { preference, resolved, density, theme, compact };
}
