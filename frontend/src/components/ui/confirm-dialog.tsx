import { useTranslation } from 'react-i18next';
import { useId, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Button } from './button';
import { Icon } from './icon';
import { useFocusTrap } from './use-focus-trap';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
  readonly title: string;
  readonly description: string;
  readonly actionLabel?: string;
  readonly destructive?: boolean;
  readonly loading?: boolean;
  /**
   * An error shown inside the dialog as a banner. The dialog stays open, so a
   * refused action is visible with its retry button still offered - used by the
   * all-or-nothing confirmations that can be refused with reasons.
   */
  readonly error?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  actionLabel,
  destructive = false,
  loading = false,
  error,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const resolvedActionLabel = actionLabel ?? t('ui.confirmDialog.confirm');
  const titleId = useId();
  const descId = useId();
  const confirmRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // The action button receives focus on open, but Tab wraps inside the dialog
  // exactly as it does in every other modal.
  const trapFocus = useFocusTrap(dialogRef, open, confirmRef);

  if (!open) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !loading) {
      event.preventDefault();
      onClose();
      return;
    }
    trapFocus(event);
  }

  return (
    <div className="dialog-backdrop" onKeyDown={handleKeyDown}>
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="dialog"
      >
        <div className="dialog__header">
          <h2 id={titleId} className="dialog__title">
            {title}
          </h2>
          {!loading && (
            <button
              type="button"
              className="button"
              aria-label={t('ui.confirmDialog.closeDialog')}
              onClick={onClose}
              style={{ padding: 'var(--spacing-xs)' }}
            >
              <Icon name="close" />
            </button>
          )}
        </div>
        <p id={descId} style={{ color: 'var(--color-muted-foreground)', margin: 0 }}>
          {description}
        </p>
        {error !== undefined && error !== '' && (
          <p className="confirm-dialog__error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog__actions">
          <Button disabled={loading} onClick={onClose}>
            {t('ui.confirmDialog.cancel')}
          </Button>
          <Button
            ref={confirmRef}
            variant={destructive ? 'danger' : 'primary'}
            loading={loading}
            onClick={onConfirm}
          >
            {resolvedActionLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
