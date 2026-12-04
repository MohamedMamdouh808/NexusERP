import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TOAST_DURATION_MS, useToasts } from '../toast';

describe('useToasts auto-dismiss', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('uses tone-specific default durations', () => {
    expect(TOAST_DURATION_MS.success).toBe(4500);
    expect(TOAST_DURATION_MS.failure).toBe(15000);
    expect(TOAST_DURATION_MS.informational).toBe(15000);
  });

  it('auto-dismisses a success toast after the default duration', () => {
    const { result } = renderHook(() => useToasts());
    act(() => {
      result.current.push('success', 'Saved');
    });
    expect(result.current.toasts).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS.success - 1);
    });
    expect(result.current.toasts).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.toasts).toHaveLength(0);
  });

  it('supports a custom duration and null (persistent)', () => {
    const { result } = renderHook(() => useToasts());
    act(() => {
      result.current.push('informational', 'Custom', { durationMs: 1000 });
      result.current.push('failure', 'Persistent', { durationMs: null });
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.toasts.map((t) => t.message)).toEqual(['Persistent']);
  });

  it('dismisses immediately and cancels the pending timer', () => {
    const { result } = renderHook(() => useToasts());
    let id = '';
    act(() => {
      id = result.current.push('success', 'Saved');
    });
    act(() => result.current.dismiss(id));
    expect(result.current.toasts).toHaveLength(0);
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS.success));
    expect(result.current.toasts).toHaveLength(0);
  });
});
