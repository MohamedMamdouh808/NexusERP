import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  ExpenseCategoryDto,
  ExpenseDto,
  PnlReportDto,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type {
  CreateExpenseCategoryInput,
  CreateExpenseInput,
  ExpenseCategoryDto,
  ExpenseDto,
  PnlReportDto,
};

export interface ExpensePage {
  readonly items: readonly ExpenseDto[];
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

export async function listExpenseCategories(): Promise<ApiResult<{ items: readonly ExpenseCategoryDto[] }>> {
  return requestJson<{ items: readonly ExpenseCategoryDto[] }>(`${API_BASE}/expenses/categories`, {
    method: 'GET',
  });
}

export async function createExpenseCategory(
  input: CreateExpenseCategoryInput,
): Promise<ApiResult<ExpenseCategoryDto>> {
  return requestJson<ExpenseCategoryDto>(`${API_BASE}/expenses/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listExpenses(
  params: { search?: string; categoryId?: string; from?: string; to?: string; page?: number; pageSize?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResult<ExpensePage>> {
  return requestJson<ExpensePage>(`${API_BASE}/expenses${buildQuery(params)}`, {
    method: 'GET',
    signal,
  });
}

export async function createExpense(input: CreateExpenseInput): Promise<ApiResult<ExpenseDto>> {
  return requestJson<ExpenseDto>(`${API_BASE}/expenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteExpense(id: string): Promise<ApiResult<{ deleted: true }>> {
  return requestJson<{ deleted: true }>(`${API_BASE}/expenses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function getPnlReport(from: string, to: string): Promise<ApiResult<PnlReportDto>> {
  return requestJson<PnlReportDto>(`${API_BASE}/expenses/pnl${buildQuery({ from, to })}`, {
    method: 'GET',
  });
}
