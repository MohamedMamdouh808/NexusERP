import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyTheme, resolveTheme, restorePreferences, setTheme, storedTheme } from '../theme';

describe('theme', () => {
  const root = document.documentElement;

  beforeEach(() => {
    window.localStorage.clear();
    root.removeAttribute('data-theme');
    root.style.colorScheme = '';
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('resolves explicit preferences and defaults to light', () => {
    expect(storedTheme()).toBe('light');
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
    window.localStorage.setItem('nexuserp-theme', 'system');
    expect(storedTheme()).toBe('light');
  });

  it('applies data-theme + color-scheme', () => {
    expect(applyTheme('dark')).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
  });

  it('setTheme persists and applies', () => {
    expect(setTheme('dark')).toBe('dark');
    expect(storedTheme()).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
  });

  it('restorePreferences applies stored dark before paint', () => {
    window.localStorage.setItem('nexuserp-theme', 'dark');
    const restored = restorePreferences();
    expect(restored.theme).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
  });
});
