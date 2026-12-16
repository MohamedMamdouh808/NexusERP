import { expect, test } from '@playwright/test';

/**
 * Appearance preferences (Feature 020).
 *
 * The theme buttons set `data-theme` on the document element; these tests prove the
 * DARK palette actually wins the cascade (the original bug: `[data-theme='dark']`
 * was declared before `:root`, so every dark token was overwritten by the light
 * one), and that the preference survives a reload.
 */

async function readAppearance(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const cs = getComputedStyle(root);
    return {
      theme: root.dataset.theme ?? null,
      colorScheme: cs.colorScheme,
      background: cs.getPropertyValue('--color-background').trim(),
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    };
  });
}

test.describe('appearance preferences', () => {
  test('a stored dark theme is applied before paint and wins over the light palette', async ({ page }) => {
    await page.goto('/login');
    const light = await readAppearance(page);

    await page.evaluate(() => localStorage.setItem('nexuserp-theme', 'dark'));
    await page.reload();
    const dark = await readAppearance(page);

    expect(dark.theme).toBe('dark');
    expect(dark.colorScheme).toBe('dark');
    expect(dark.background).not.toBe(light.background);
    expect(dark.bodyBackground).not.toBe(light.bodyBackground);

    // Light restores the original palette.
    await page.evaluate(() => localStorage.setItem('nexuserp-theme', 'light'));
    await page.reload();
    const restored = await readAppearance(page);
    expect(restored.theme).toBe('light');
    expect(restored.background).toBe(light.background);
  });

  test('the system preference follows the operating system colour scheme', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/login');
    await page.evaluate(() => localStorage.setItem('nexuserp-theme', 'system'));
    await page.reload();
    expect((await readAppearance(page)).theme).toBe('dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await page.reload();
    expect((await readAppearance(page)).theme).toBe('light');
  });
});
