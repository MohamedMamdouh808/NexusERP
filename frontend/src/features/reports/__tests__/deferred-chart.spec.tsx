import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeferredChart } from '../deferred-chart';

describe('DeferredChart', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('mounts chart content after the frame approaches the viewport', async () => {
    let intersection: IntersectionObserverCallback | undefined;
    class ObserverStub {
      constructor(callback: IntersectionObserverCallback) { intersection = callback; }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords(): IntersectionObserverEntry[] { return []; }
      root = null;
      rootMargin = '300px';
      thresholds = [0];
    }
    vi.stubGlobal('IntersectionObserver', ObserverStub);

    render(<DeferredChart><div>Chart visual</div></DeferredChart>);
    expect(screen.queryByText('Chart visual')).not.toBeInTheDocument();

    act(() => {
      intersection?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    expect(await screen.findByText('Chart visual')).toBeInTheDocument();
  });
});
