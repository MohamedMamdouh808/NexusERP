/**
 * The "default landing page" preference.
 *
 * The profile screen offered this choice but nothing read it, so a member could
 * pick Sales and still arrive on the overview every time. The value is a path
 * from a fixed allowlist: it comes from localStorage, which any script on the
 * page can write, so it must never be handed to `navigate()` unchecked.
 */
export const LANDING_PAGE_KEY = 'nexuserp_landing_page';

export const LANDING_PAGES = [
  '/',
  '/invoicing',
  '/sales',
  '/purchasing',
  '/inventory',
  '/reports',
] as const;

export type LandingPage = (typeof LANDING_PAGES)[number];

function isLandingPage(value: string): value is LandingPage {
  return (LANDING_PAGES as readonly string[]).includes(value);
}

/** The stored landing page, or the overview when absent or not allowed. */
export function readLandingPage(): LandingPage {
  try {
    const stored = globalThis.localStorage?.getItem(LANDING_PAGE_KEY) ?? '';
    return isLandingPage(stored) ? stored : '/';
  } catch {
    return '/';
  }
}

/** Stores the choice. An unknown path is ignored rather than persisted. */
export function writeLandingPage(value: string): void {
  if (!isLandingPage(value)) return;
  try {
    globalThis.localStorage?.setItem(LANDING_PAGE_KEY, value);
  } catch {
    /* storage can be unavailable (private mode); the overview remains the default */
  }
}
