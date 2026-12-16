import { useEffect } from 'react';

/** Warn on browser close/refresh when a form has unsaved changes. Route-leave uses react-router blocking at call site. */
export function UnsavedChangesGuard({ when }: { readonly when: boolean }) {
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!when) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [when]);

  return null;
}
