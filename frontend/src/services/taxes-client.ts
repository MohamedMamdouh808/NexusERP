import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  CreateTaxRateInput,
  TaxRateDto,
  ToggleTaxRateInput,
  UpdateTaxRateInput,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type { TaxRateDto, CreateTaxRateInput, UpdateTaxRateInput, ToggleTaxRateInput };

export interface TaxRatesListResponse {
  readonly items: readonly TaxRateDto[];
}

export async function listTaxRates(activeOnly = false): Promise<ApiResult<TaxRatesListResponse>> {
  const qs = activeOnly ? '?activeOnly=true' : '';
  return requestJson<TaxRatesListResponse>(`${API_BASE}/taxes${qs}`, { method: 'GET' });
}

export async function createTaxRate(input: CreateTaxRateInput): Promise<ApiResult<TaxRateDto>> {
  return requestJson<TaxRateDto>(`${API_BASE}/taxes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function updateTaxRate(
  id: string,
  input: UpdateTaxRateInput,
): Promise<ApiResult<TaxRateDto>> {
  return requestJson<TaxRateDto>(`${API_BASE}/taxes/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function toggleTaxRate(
  id: string,
  input: ToggleTaxRateInput,
): Promise<ApiResult<TaxRateDto>> {
  return requestJson<TaxRateDto>(`${API_BASE}/taxes/${encodeURIComponent(id)}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
