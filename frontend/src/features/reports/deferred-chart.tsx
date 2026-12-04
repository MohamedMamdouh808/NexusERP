import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Mounts chart code only shortly before its frame scrolls into view. */
export function DeferredChart({ children }: { readonly children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: '300px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={host}>
      {nearViewport ? children : <div className="chart-frame__deferred-placeholder" aria-hidden="true" />}
    </div>
  );
}
