import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  CreateCreditNoteInput,
  CreateSalesReturnInput,
  CreditNoteDto,
  CreditNoteStatus,
  SalesReturnDto,
  SalesReturnStatus,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type {
  CreateCreditNoteInput,
  CreateSalesReturnInput,
  CreditNoteDto,
  CreditNoteStatus,
  SalesReturnDto,
  SalesReturnStatus,
};

export interface SalesReturnPageResponse {
  readonly items: readonly SalesReturnDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface CreditNotePageResponse {
  readonly items: readonly CreditNoteDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface SalesReturnQuery {
  readonly search?: string;
  readonly status?: SalesReturnStatus | '';
  readonly page?: number;
  readonly pageSize?: number;
}

export interface CreditNoteQuery {
  readonly search?: string;
  readonly status?: CreditNoteStatus | '';
  readonly invoiceId?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

export async function listSalesReturns(
  query: SalesReturnQuery = {},
  signal?: AbortSignal,
): Promise<ApiResult<SalesReturnPageResponse>> {
  return requestJson<SalesReturnPageResponse>(
    `${API_BASE}/sales-returns${buildQuery({
      search: query.search,
      status: query.status,
      page: query.page,
      pageSize: query.pageSize,
    })}`,
    { method: 'GET', signal },
  );
}

export async function createSalesReturn(
  input: CreateSalesReturnInput,
): Promise<ApiResult<SalesReturnDto>> {
  return requestJson<SalesReturnDto>(`${API_BASE}/sales-returns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function receiveSalesReturn(
  id: string,
  version: number,
  issueCreditNote = false,
): Promise<ApiResult<SalesReturnDto>> {
  return requestJson<SalesReturnDto>(`${API_BASE}/sales-returns/${encodeURIComponent(id)}/receive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, issueCreditNote }),
  });
}

export async function cancelSalesReturn(
  id: string,
  version: number,
): Promise<ApiResult<SalesReturnDto>> {
  return requestJson<SalesReturnDto>(`${API_BASE}/sales-returns/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
  });
}

export async function listCreditNotes(
  query: CreditNoteQuery = {},
  signal?: AbortSignal,
): Promise<ApiResult<CreditNotePageResponse>> {
  return requestJson<CreditNotePageResponse>(
    `${API_BASE}/credit-notes${buildQuery({
      search: query.search,
      status: query.status,
      invoiceId: query.invoiceId,
      page: query.page,
      pageSize: query.pageSize,
    })}`,
    { method: 'GET', signal },
  );
}

export async function createCreditNote(
  input: CreateCreditNoteInput,
): Promise<ApiResult<CreditNoteDto>> {
  return requestJson<CreditNoteDto>(`${API_BASE}/credit-notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
