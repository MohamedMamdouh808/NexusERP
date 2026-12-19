import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  CreateQuotationInput,
  QuotationDetailDto,
  QuotationRowDto,
  QuotationStatus,
  UpdateQuotationInput,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type {
  CreateQuotationInput,
  QuotationDetailDto,
  QuotationRowDto,
  QuotationStatus,
  UpdateQuotationInput,
};

export interface QuotationPageResponse {
  readonly items: readonly QuotationRowDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface QuotationQuery {
  readonly search?: string;
  readonly status?: QuotationStatus | '';
  readonly page?: number;
  readonly pageSize?: number;
}

export interface ConvertQuotationResult {
  readonly quotation: QuotationDetailDto;
  readonly salesOrderId: string;
  readonly salesOrderNumber: string;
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

export async function listQuotations(
  query: QuotationQuery = {},
  signal?: AbortSignal,
): Promise<ApiResult<QuotationPageResponse>> {
  return requestJson<QuotationPageResponse>(
    `${API_BASE}/quotes${buildQuery({
      search: query.search,
      status: query.status,
      page: query.page,
      pageSize: query.pageSize,
    })}`,
    { method: 'GET', signal },
  );
}

export async function getQuotation(id: string): Promise<ApiResult<QuotationDetailDto>> {
  return requestJson<QuotationDetailDto>(`${API_BASE}/quotes/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
}

export async function createQuotation(
  input: CreateQuotationInput,
): Promise<ApiResult<QuotationDetailDto>> {
  return requestJson<QuotationDetailDto>(`${API_BASE}/quotes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateQuotation(
  id: string,
  input: UpdateQuotationInput,
): Promise<ApiResult<QuotationDetailDto>> {
  return requestJson<QuotationDetailDto>(`${API_BASE}/quotes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function changeQuotationStatus(
  id: string,
  status: 'SENT' | 'ACCEPTED' | 'REJECTED',
  version: number,
): Promise<ApiResult<QuotationDetailDto>> {
  return requestJson<QuotationDetailDto>(`${API_BASE}/quotes/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, version }),
  });
}

export async function convertQuotationToSalesOrder(
  id: string,
  version: number,
): Promise<ApiResult<ConvertQuotationResult>> {
  return requestJson<ConvertQuotationResult>(`${API_BASE}/quotes/${encodeURIComponent(id)}/convert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
  });
}
