import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  CreateStockTransferInput,
  StockTransferDto,
  StockTransferStatus,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type { CreateStockTransferInput, StockTransferDto, StockTransferStatus };

export interface StockTransferPageResponse {
  readonly items: readonly StockTransferDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface StockTransferQuery {
  readonly search?: string;
  readonly status?: StockTransferStatus | '';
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

export async function listStockTransfers(
  query: StockTransferQuery = {},
  signal?: AbortSignal,
): Promise<ApiResult<StockTransferPageResponse>> {
  return requestJson<StockTransferPageResponse>(
    `${API_BASE}/inventory/transfers${buildQuery({
      search: query.search,
      status: query.status,
      page: query.page,
      pageSize: query.pageSize,
    })}`,
    { method: 'GET', signal },
  );
}

export async function createStockTransfer(
  input: CreateStockTransferInput,
): Promise<ApiResult<StockTransferDto>> {
  return requestJson<StockTransferDto>(`${API_BASE}/inventory/transfers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function dispatchStockTransfer(
  id: string,
  version: number,
): Promise<ApiResult<StockTransferDto>> {
  return requestJson<StockTransferDto>(
    `${API_BASE}/inventory/transfers/${encodeURIComponent(id)}/dispatch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
    },
  );
}

export async function receiveStockTransfer(
  id: string,
  version: number,
): Promise<ApiResult<StockTransferDto>> {
  return requestJson<StockTransferDto>(
    `${API_BASE}/inventory/transfers/${encodeURIComponent(id)}/receive`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
    },
  );
}

export async function cancelStockTransfer(
  id: string,
  version: number,
): Promise<ApiResult<StockTransferDto>> {
  return requestJson<StockTransferDto>(
    `${API_BASE}/inventory/transfers/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
    },
  );
}
