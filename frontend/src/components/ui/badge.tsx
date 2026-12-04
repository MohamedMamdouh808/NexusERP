import type { ReactNode } from 'react';
import type { BadgeStatus } from '../../dev/gallery/state-manifest';

export type StatusTone = 'success' | 'warning' | 'info' | 'neutral' | 'destructive';

/**
 * Mapping of API status names verbatim to design-system semantic tones.
 */
export const STATUS_TO_TONE: Record<BadgeStatus, StatusTone> = {
  DRAFT: 'neutral',
  CONFIRMED: 'info',
  ISSUED: 'info',
  PARTIALLY_RECEIVED: 'warning',
  PARTIALLY_SHIPPED: 'warning',
  PARTIALLY_PAID: 'warning',
  RECEIVED: 'success',
  SHIPPED: 'success',
  PAID: 'success',
  CANCELLED: 'destructive',
  VOID: 'destructive',
  ACTIVE: 'success',
  CONSUMED: 'neutral',
  RELEASED: 'info',
  // Payment lifecycle statuses (Invoicing module)
  RECORDED: 'success',
  REVERSED: 'neutral',
  USER_ACTIVE: 'success',
  USER_DEACTIVATED: 'neutral',
};

export interface BadgeProps {
  readonly status?: BadgeStatus;
  readonly tone?: StatusTone;
  readonly children?: ReactNode;
  readonly className?: string;
  /**
   * Suppress the live `role="status"` when the badge sits in a table cell whose
   * text is already announced as part of the row (prevents double announcements).
   */
  readonly decorative?: boolean;
}

export function Badge({ status, tone, children, className, decorative = false }: BadgeProps) {
  const resolvedTone = tone ?? (status ? STATUS_TO_TONE[status] ?? 'neutral' : 'neutral');
  const content = children ?? status;

  return (
    <span
      className={['badge', className].filter(Boolean).join(' ')}
      data-tone={resolvedTone}
      role={decorative ? undefined : 'status'}
    >
      {content}
    </span>
  );
}
