import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';
import { useSession } from '../../services/auth-session';
import { moduleForPath, isModuleEnabled } from './module-availability';

const CommandPalette = lazy(() =>
  import('../ui/command-palette').then((m) => ({ default: m.CommandPalette })),
);
const QuickScanModal = lazy(() =>
  import('../codes/quick-scan-modal').then((m) => ({ default: m.QuickScanModal })),
);
const AiDrawer = lazy(() =>
  import('../../features/ai/ai-drawer').then((m) => ({ default: m.AiDrawer })),
);

/**
 * The authenticated application shell (T086).
 *
 * MASTER.md "Page Pattern" names this pattern "Authenticated App Shell" and states
 * there is no marketing or landing page pattern in v1. So this is the shell, not a
 * landing page: a persistent sidebar, a top bar, and a content area, with no hero,
 * no logo wall, no pricing block.
 *
 * `skip to content` is the first focusable element. Without it a keyboard user
 * tabs through the whole sidebar on every page (T102, WCAG 2.4.1).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMounted, setPaletteMounted] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scanMounted, setScanMounted] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMounted, setAiMounted] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const session = useSession();
  const gTimer = useRef<number | null>(null);

  useEffect(() => {
    if (paletteOpen) setPaletteMounted(true);
  }, [paletteOpen]);

  useEffect(() => {
    if (scanOpen) setScanMounted(true);
  }, [scanOpen]);

  useEffect(() => {
    if (aiOpen) setAiMounted(true);
  }, [aiOpen]);

  // Route changes after the first paint: reset scroll and move focus into main
  // without remounting the entire subtree on sub-tab navigation.
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current) {
      const main = document.getElementById('main-content');
      main?.scrollTo?.(0, 0);
      main?.focus();
    }
    mounted.current = true;
  }, [location.pathname, location.search]);

  useEffect(() => {
    const shortcuts: Record<string, string> = {
      o: '/',
      s: '/sales',
      i: '/inventory',
      p: '/products',
      c: '/contacts',
      r: '/reports',
      v: '/invoicing',
      u: '/users',
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest('input, textarea, select, [contenteditable="true"]') !== null;
      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setMobileNavigationOpen(false);
        setPaletteOpen((open) => !open);
        return;
      }
      if (command && event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        setMobileNavigationOpen(false);
        setScanOpen((open) => !open);
        return;
      }
      if (command && event.key.toLowerCase() === 'j') {
        if (session.status === 'signed-in' && session.permissions.includes('ai.use')) {
          event.preventDefault();
          setMobileNavigationOpen(false);
          setAiOpen((open) => !open);
        }
        return;
      }
      if (typing || command || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'g') {
        if (gTimer.current !== null) window.clearTimeout(gTimer.current);
        gTimer.current = window.setTimeout(() => { gTimer.current = null; }, 900);
        return;
      }
      if (gTimer.current !== null && shortcuts[key]) {
        event.preventDefault();
        window.clearTimeout(gTimer.current);
        gTimer.current = null;
        setMobileNavigationOpen(false);
        navigate(shortcuts[key]);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (gTimer.current !== null) window.clearTimeout(gTimer.current);
    };
  }, [navigate, session]);
  const gatedModule = moduleForPath(location.pathname);
  useEffect(() => {
    setMobileNavigationOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavigationOpen) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMobileNavigationOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileNavigationOpen]);

  if (gatedModule !== null && !isModuleEnabled(session, gatedModule)) {
    return <Navigate to="/settings/organization" replace state={{ notice: t('shell.sidebar.turnedOff') }} />;
  }

  return (
    <div className="app-shell">
      <a className="sr-only" href="#main-content">
        {t('shell.skipToMain')}
      </a>
      <TopBar
        menuButtonRef={menuButtonRef}
        mobileNavigationOpen={mobileNavigationOpen}
        onMenuToggle={() => setMobileNavigationOpen((open) => !open)}
        onOpenCommandPalette={() => {
          setMobileNavigationOpen(false);
          setPaletteOpen(true);
        }}
        onOpenQuickScan={() => {
          setMobileNavigationOpen(false);
          setScanOpen(true);
        }}
        onOpenAiDrawer={() => {
          setMobileNavigationOpen(false);
          setAiOpen(true);
        }}
      />
      {mobileNavigationOpen && (
        <button
          type="button"
          className="mobile-navigation__overlay"
          aria-label={t('shell.topBar.closeNavigationDrawer')}
          onClick={() => setMobileNavigationOpen(false)}
        />
      )}
      <Sidebar className={mobileNavigationOpen ? 'app-shell__sidebar--open' : undefined} />
      <main className="app-shell__content" id="main-content" tabIndex={-1}>
        {children}
      </main>
      {paletteMounted && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </Suspense>
      )}
      {scanMounted && (
        <Suspense fallback={null}>
          <QuickScanModal open={scanOpen} onClose={() => setScanOpen(false)} />
        </Suspense>
      )}
      {aiMounted && (
        <Suspense fallback={null}>
          <AiDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
