import type {
  BomDto,
  ConsumeLotInput,
  CreateBomInput,
  CreateLotInput,
  CreatePortalTokenInput,
  CreateWorkOrderInput,
  CurrencyConversionDto,
  ExchangeRateDto,
  InventoryLotDto,
  PortalTokenCreatedDto,
  PortalTokenDto,
  PublicPortalViewDto,
  ToggleLotRecallInput,
  UpsertExchangeRateInput,
  WorkOrderDto,
} from '@nexuserp/shared';
import { requestJson, type ApiResult } from '../lib/api-client';

// Lots & Serials -------------------------------------------------------------
export async function listLots(filter: 'all' | 'expiring' | 'recalled' = 'all') {
  return requestJson<{ readonly items: readonly InventoryLotDto[] }>(
    `/api/v1/lots?filter=${filter}`,
  );
}

export async function createLot(input: CreateLotInput) {
  return requestJson<InventoryLotDto>('/api/v1/lots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function consumeLot(id: string, input: ConsumeLotInput) {
  return requestJson<InventoryLotDto>(`/api/v1/lots/${id}/consume`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function toggleLotRecall(id: string, input: ToggleLotRecallInput) {
  return requestJson<InventoryLotDto>(`/api/v1/lots/${id}/recall`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

// Light Manufacturing (BOM & Work Orders) ------------------------------------
export async function listBoms() {
  return requestJson<{ readonly items: readonly BomDto[] }>('/api/v1/manufacturing/boms');
}

export async function createBom(input: CreateBomInput) {
  return requestJson<BomDto>('/api/v1/manufacturing/boms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listWorkOrders() {
  return requestJson<{ readonly items: readonly WorkOrderDto[] }>('/api/v1/manufacturing/work-orders');
}

export async function createWorkOrder(input: CreateWorkOrderInput) {
  return requestJson<WorkOrderDto>('/api/v1/manufacturing/work-orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function completeWorkOrder(id: string, version: number) {
  return requestJson<WorkOrderDto>(`/api/v1/manufacturing/work-orders/${id}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
  });
}

// Multi-Currency Exchange Rates ----------------------------------------------
export async function listExchangeRates() {
  return requestJson<{ readonly items: readonly ExchangeRateDto[] }>('/api/v1/currencies/rates');
}

export async function upsertExchangeRate(input: UpsertExchangeRateInput) {
  return requestJson<ExchangeRateDto>('/api/v1/currencies/rates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function removeExchangeRate(id: string) {
  return requestJson<{ deleted: boolean; id: string }>(`/api/v1/currencies/rates/${id}`, {
    method: 'DELETE',
  });
}

export async function convertCurrency(from: string, amount: string) {
  return requestJson<CurrencyConversionDto>(
    `/api/v1/currencies/convert?from=${encodeURIComponent(from)}&amount=${encodeURIComponent(amount)}`,
  );
}

// Customer / Supplier Self-Service Portal ------------------------------------
export async function listPortalTokens() {
  return requestJson<{ readonly items: readonly PortalTokenDto[] }>('/api/v1/portal/tokens');
}

export async function createPortalToken(input: CreatePortalTokenInput) {
  return requestJson<PortalTokenCreatedDto>('/api/v1/portal/tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function revokePortalToken(id: string) {
  return requestJson<PortalTokenDto>(`/api/v1/portal/tokens/${id}/revoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export async function getPublicPortalView(token: string): Promise<ApiResult<PublicPortalViewDto>> {
  return requestJson<PublicPortalViewDto>(`/api/v1/public/portal/${encodeURIComponent(token)}`);
}

export async function acceptPublicPortalQuote(token: string, quoteId: string) {
  return requestJson<{ id: string; number: string; status: string }>(
    `/api/v1/public/portal/${encodeURIComponent(token)}/quotes/${quoteId}/accept`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
  );
}

// Regional E-Invoicing (ZATCA / Egypt ETA) -----------------------------------
export interface EInvoiceExportResult {
  readonly format: 'zatca' | 'eta';
  readonly filename: string;
  readonly mimeType: string;
  readonly tlvQrBase64: string;
  readonly content: string;
}

export async function exportEInvoice(invoiceId: string, format: 'zatca' | 'eta') {
  return requestJson<EInvoiceExportResult>(
    `/api/v1/einvoicing/invoices/${encodeURIComponent(invoiceId)}/export?format=${format}`,
  );
}
