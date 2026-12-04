import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef, useState } from 'react';

// (useEffect/useRef/useState are used by useToasts below; the Toast component
// itself stays purely presentational.)

import { Icon } from './icon';

export type ToastTone = 'success' | 'failure' | 'informational';

/** How long each tone stays on screen before auto-dismiss. */
export const TOAST_DURATION_MS: Readonly<Record<ToastTone, number>> = {
  success: 4500,
  failure: 15000,
  informational: 15000,
};

export interface ToastProps {
  readonly id: string;
  readonly tone: ToastTone;
  readonly message: string;
  readonly onDismiss: (id: string) => void;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export function Toast({
  id,
  tone,
  message,
  onDismiss,
  actionLabel,
  onAction,
}: ToastProps) {
  const { t } = useTranslation();
  const role = tone === 'failure' ? 'alert' : 'status';

  return (
    <div className={`toast toast--${tone}`} role={role}>
      <Icon
        name={tone === 'success' ? 'success' : tone === 'failure' ? 'danger' : 'info'}
      />
      <span>{message}</span>
      {actionLabel && onAction && (
        <button type="button" className="toast__action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        className="toast__dismiss"
        aria-label={t('ui.toast.dismiss')}
        onClick={() => onDismiss(id)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** A toast held by `useToasts`. */
export interface ToastItem {
  readonly id: string;
  readonly tone: ToastTone;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly durationMs?: number | null;
}

/**
 * Page-local toast state with auto-dismiss.
 *
 * Every page that used to declare `useState<Toast[]>` + a `pushToast`/`dismissToast`
 * pair can replace them with one call to this hook. Dismissal is idempotent, and
 * all pending timers are cleared on unmount.
 */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((items) => items.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (
      tone: ToastTone,
      message: string,
      options?: {
        readonly actionLabel?: string;
        readonly onAction?: () => void;
        readonly durationMs?: number | null;
      },
    ): string => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const item: ToastItem = { id, tone, message, ...options };
      setToasts((items) => [...items, item]);

      const ms =
        options?.durationMs === undefined
          ? TOAST_DURATION_MS[tone]
          : options.durationMs;
      if (ms !== null) {
        const timer = window.setTimeout(() => {
          timers.current.delete(id);
          setToasts((items) => items.filter((toast) => toast.id !== id));
        }, ms);
        timers.current.set(id, timer);
      }
      return id;
    },
    [],
  );

  useEffect(() => {
    const active = timers.current;
    return () => {
      active.forEach((timer) => window.clearTimeout(timer));
      active.clear();
    };
  }, []);

  return { toasts, push, dismiss };
}

/** The fixed toast stack. `.toast-container` already provides positioning in app.css. */
export function ToastStack({
  toasts,
  onDismiss,
}: {
  readonly toasts: readonly ToastItem[];
  readonly onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((toast) => (
        <Toast
          key={toast.id}
          id={toast.id}
          tone={toast.tone}
          message={toast.message}
          actionLabel={toast.actionLabel}
          onAction={toast.onAction}
          onDismiss={onDismiss}
        />
      ))}
    </div>
  );
}
