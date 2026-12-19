import type {
  CreatePriceListInput,
  PriceListDto,
  PriceListItemDto,
  UpsertPriceListItemInput,
} from '@nexuserp/shared';
import { requestJson, type ApiResult } from '../lib/api-client';

export interface CustomerPriceListRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly priceListId: string | null;
  readonly priceListName: string | null;
}

export interface ResolvedPriceResult {
  readonly productId: string;
  readonly unitPrice: string;
  readonly source: 'PRICE_LIST' | 'BASE_PRICE';
  readonly priceListId: string | null;
  readonly priceListName: string | null;
  readonly minQuantity: string;
}

export async function listPriceLists(): Promise<ApiResult<{ readonly items: readonly PriceListDto[] }>> {
  return requestJson<{ readonly items: readonly PriceListDto[] }>('/api/v1/price-lists');
}

export async function listCustomersForPriceLists(): Promise<
  ApiResult<{ readonly items: readonly CustomerPriceListRow[] }>
> {
  return requestJson<{ readonly items: readonly CustomerPriceListRow[] }>('/api/v1/price-lists/contacts');
}

export async function resolveTierPrice(params: {
  readonly productId: string;
  readonly contactId?: string | null;
  readonly quantity?: string;
}): Promise<ApiResult<ResolvedPriceResult>> {
  const qs = new URLSearchParams({ productId: params.productId });
  if (params.contactId) qs.set('contactId', params.contactId);
  if (params.quantity) qs.set('quantity', params.quantity);
  return requestJson<ResolvedPriceResult>(`/api/v1/price-lists/resolve?${qs.toString()}`);
}

export async function createPriceList(input: CreatePriceListInput): Promise<ApiResult<PriceListDto>> {
  return requestJson<PriceListDto>('/api/v1/price-lists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function upsertPriceListItem(
  priceListId: string,
  input: UpsertPriceListItemInput,
): Promise<ApiResult<PriceListItemDto>> {
  return requestJson<PriceListItemDto>(`/api/v1/price-lists/${priceListId}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function removePriceListItem(
  priceListId: string,
  itemId: string,
): Promise<ApiResult<{ deleted: boolean; id: string }>> {
  return requestJson<{ deleted: boolean; id: string }>(
    `/api/v1/price-lists/${priceListId}/items/${itemId}`,
    { method: 'DELETE' },
  );
}

export async function assignContactPriceList(
  contactId: string,
  priceListId: string | null,
): Promise<ApiResult<{ contactId: string; priceListId: string | null }>> {
  return requestJson<{ contactId: string; priceListId: string | null }>(
    `/api/v1/price-lists/contacts/${contactId}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ priceListId }),
    },
  );
}
