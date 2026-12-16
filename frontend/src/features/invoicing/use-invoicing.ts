import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createInvoiceFromOrder,
  getInvoice,
  getPayment,
  issueInvoice,
  listInvoices,
  listOpenInvoicesForCustomer,
  listPayments,
  recordPayment,
  reversePayment,
  updateInvoiceDueDate,
  voidInvoice,
} from '../../services/invoicing-client';
import { listInvoicableOrders } from '../../services/sales-client';
import type {
  CreateInvoiceFromOrderInput,
  InvoiceQuery,
  IssueInvoiceInput,
  PaymentQuery,
  RecordPaymentInput,
  ReversePaymentInput,
  UpdateInvoiceDueDateInput,
  VoidInvoiceInput,
} from '../../services/catalog-service';

/** Turns the client's failure envelope into the error the screens show. */
function toError(failure: {
  code: string;
  message: string;
  requestId: string;
  status?: number;
  details?: unknown;
}): Error {
  const error = new Error(failure.message);
  const enriched = error as Error & {
    code?: string;
    requestId?: string;
    status?: number;
    details?: unknown;
  };
  enriched.code = failure.code;
  enriched.requestId = failure.requestId;
  enriched.status = failure.status;
  enriched.details = failure.details;
  return error;
}

export const invoiceKeys = ['invoices'] as const;
export const paymentKeys = ['payments'] as const;

export function useInvoices(query: InvoiceQuery, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: [...invoiceKeys, query],
    queryFn: async ({ signal }) => {
      const result = await listInvoices(query, signal);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    enabled: options?.enabled,
    placeholderData: keepPreviousData,
  });
}

export function useInvoice(id: string) {
  return useQuery({
    queryKey: [...invoiceKeys, id],
    enabled: id !== '',
    queryFn: async () => {
      const result = await getInvoice(id);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
  });
}

/** The candidates the Create Invoice dialog offers: SHIPPED orders with no non-void invoice. */
export interface InvoicableOrderCandidate {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerId: string;
  readonly customerName: string;
  readonly total: string;
}

export function useInvoicableOrders(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: [...invoiceKeys, 'invoicable'],
    queryFn: async (): Promise<readonly InvoicableOrderCandidate[]> => {
      const result = await listInvoicableOrders();
      if (!result.ok) throw toError(result.failure);
      const body: unknown = result.data;
      return Array.isArray(body)
        ? (body as readonly InvoicableOrderCandidate[])
        : ((body as { items?: readonly InvoicableOrderCandidate[] }).items ?? []);
    },
    enabled: options?.enabled,
  });
}

/** The order's current non-void invoice, if it has one. A VOID one does not count. */
export function useInvoiceForOrder(orderId: string) {
  return useQuery({
    queryKey: [...invoiceKeys, 'for-order', orderId],
    enabled: orderId !== '',
    queryFn: async ({ signal }) => {
      const result = await listInvoices(
        {
          orderId,
          page: 1,
          pageSize: 100,
          sortBy: 'createdAt',
          sortOrder: 'asc',
        },
        signal,
      );
      if (!result.ok) throw toError(result.failure);
      return result.data.items.find((invoice) => invoice.status !== 'VOID') ?? null;
    },
  });
}

export function usePayments(query: PaymentQuery, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: [...paymentKeys, query],
    queryFn: async ({ signal }) => {
      const result = await listPayments(query, signal);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    enabled: options?.enabled,
    placeholderData: keepPreviousData,
  });
}

export function usePayment(id: string) {
  return useQuery({
    queryKey: [...paymentKeys, id],
    enabled: id !== '',
    queryFn: async () => {
      const result = await getPayment(id);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
  });
}

/** GET /invoices/open for one customer: ISSUED or PARTIALLY_PAID with a balance above zero. */
export function useOpenInvoices(customerId: string) {
  return useQuery({
    queryKey: [...invoiceKeys, 'open', customerId],
    queryFn: async () => {
      const result = await listOpenInvoicesForCustomer(customerId);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    enabled: customerId !== '',
  });
}

function refresh(client: ReturnType<typeof useQueryClient>) {
  // Issuing, voiding, recording and reversing move balances on both lists;
  // the customer directory is the contacts domain and does not move.
  client.invalidateQueries({ queryKey: invoiceKeys });
  client.invalidateQueries({ queryKey: paymentKeys });
  client.invalidateQueries({ queryKey: ['dashboard'] });
  client.invalidateQueries({ queryKey: ['reports'] });
}

export function useCreateInvoice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateInvoiceFromOrderInput) => {
      const result = await createInvoiceFromOrder(input);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    onSuccess: () => refresh(client),
  });
}

export function useIssueInvoice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: IssueInvoiceInput) => {
      const result = await issueInvoice(input);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    onSuccess: () => refresh(client),
  });
}

export function useVoidInvoice() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: VoidInvoiceInput) => {
      const result = await voidInvoice(input);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    onSuccess: () => refresh(client),
  });
}

export function useUpdateInvoiceDueDate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateInvoiceDueDateInput) => {
      const result = await updateInvoiceDueDate(input);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    onSuccess: () => refresh(client),
  });
}

export function useRecordPayment() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: RecordPaymentInput) => {
      const result = await recordPayment(input);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    onSuccess: () => refresh(client),
  });
}

export function useReversePayment() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: ReversePaymentInput) => {
      const result = await reversePayment(input);
      if (!result.ok) throw toError(result.failure);
      return result.data;
    },
    onSuccess: () => refresh(client),
  });
}
