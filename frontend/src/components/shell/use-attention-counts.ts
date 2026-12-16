import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Per-navigation attention counts. Reads the queries the dashboard already ran
 * without importing domain service clients into the shell entry bundle, and
 * subscribes to query-cache updates so sidebar badges react immediately when
 * counts resolve or invalidate.
 */
export interface NavAttentionCounts {
  readonly overview: number;
  readonly invoicing: number;
  readonly sales: number;
  readonly purchasing: number;
  readonly inventory: number;
}

const ZERO_COUNTS: NavAttentionCounts = {
  overview: 0,
  invoicing: 0,
  sales: 0,
  purchasing: 0,
  inventory: 0,
};

export function useCachedAttentionCounts(): NavAttentionCounts {
  const queryClient = useQueryClient();

  const signature = useSyncExternalStore(
    (onStoreChange) => queryClient.getQueryCache().subscribe(onStoreChange),
    () => {
      const c = (name: string) =>
        queryClient.getQueryData<{ total: number } | null>(['dashboard', name])?.total ?? 0;
      return `${c('overdue-invoices')}|${c('confirmed-sales-orders')}|${c('purchase-orders-awaiting-receipt')}|${c('low-stock')}`;
    },
    () => '0|0|0|0',
  );

  if (signature === '0|0|0|0') return ZERO_COUNTS;
  const [invoicing = 0, sales = 0, purchasing = 0, inventory = 0] = signature
    .split('|')
    .map((n) => Number(n) || 0);

  return {
    overview: invoicing + sales + purchasing + inventory,
    invoicing,
    sales,
    purchasing,
    inventory,
  };
}

/** The count behind the shell's Overview badge (kept for compatibility). */
export function useCachedAttentionCount(): number {
  return useCachedAttentionCounts().overview;
}
