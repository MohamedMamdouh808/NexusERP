import { QueryClient } from '@tanstack/react-query';

/**
 * One client for the application (T088).
 *
 * Focus refetching is disabled globally because returning to a tab should not
 * unexpectedly reload costly ERP lists and reports. Screens that need live
 * status refresh opt in explicitly. A failure is never retried automatically;
 * the service's own `Retry-After` is surfaced to the user instead.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        // Reference data is stable for minutes; heavy lists must not refetch on
        // every window focus (Feature 019, FR-014).
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
      },
    },
  });
}

/** Shared application QueryClient instance cleared on sign-out and org switch. */
export const appQueryClient = createQueryClient();
