import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  ApAgingBucketDto,
  CreateSupplierBillInput,
  CreateVendorPaymentInput,
  SupplierBillDto,
  SupplierBillStatus,
  ThreeWayMatchStatus,
  VendorPaymentDto,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type {
  ApAgingBucketDto,
  CreateSupplierBillInput,
  CreateVendorPaymentInput,
  SupplierBillDto,
  SupplierBillStatus,
  ThreeWayMatchStatus,
  VendorPaymentDto,
};

export interface SupplierBillPage {
  readonly items: readonly SupplierBillDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface VendorPaymentPage {
  readonly items: readonly VendorPaymentDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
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

export async function listSupplierBills(
  params: { search?: string; status?: SupplierBillStatus | ''; threeWayStatus?: ThreeWayMatchStatus | ''; page?: number; pageSize?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResult<SupplierBillPage>> {
  return requestJson<SupplierBillPage>(
    `${API_BASE}/ap/bills${buildQuery(params)}`,
    { method: 'GET', signal },
  );
}

export async function getApAging(): Promise<ApiResult<ApAgingBucketDto>> {
  return requestJson<ApAgingBucketDto>(`${API_BASE}/ap/aging`, { method: 'GET' });
}

export async function createSupplierBill(input: CreateSupplierBillInput): Promise<ApiResult<SupplierBillDto>> {
  return requestJson<SupplierBillDto>(`${API_BASE}/ap/bills`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function postSupplierBill(id: string, version: number): Promise<ApiResult<SupplierBillDto>> {
  return requestJson<SupplierBillDto>(`${API_BASE}/ap/bills/${encodeURIComponent(id)}/post`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
  });
}

export async function voidSupplierBill(id: string, version: number): Promise<ApiResult<SupplierBillDto>> {
  return requestJson<SupplierBillDto>(`${API_BASE}/ap/bills/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
  });
}

export async function listVendorPayments(
  params: { search?: string; page?: number; pageSize?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResult<VendorPaymentPage>> {
  return requestJson<VendorPaymentPage>(
    `${API_BASE}/ap/payments${buildQuery(params)}`,
    { method: 'GET', signal },
  );
}

export async function recordVendorPayment(input: CreateVendorPaymentInput): Promise<ApiResult<VendorPaymentDto>> {
  return requestJson<VendorPaymentDto>(`${API_BASE}/ap/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}
