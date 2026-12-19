import type { CreatePosSaleInput, PosSaleDto } from '@nexuserp/shared';
import { requestJson, type ApiResult } from '../lib/api-client';

export async function listPosSales(): Promise<ApiResult<{ readonly items: readonly PosSaleDto[] }>> {
  return requestJson<{ readonly items: readonly PosSaleDto[] }>('/api/v1/pos/sales');
}

export async function checkoutPosSale(input: CreatePosSaleInput): Promise<ApiResult<PosSaleDto>> {
  return requestJson<PosSaleDto>('/api/v1/pos/sales', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
