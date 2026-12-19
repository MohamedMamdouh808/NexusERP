import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  ApprovalRequestDto,
  ApprovalRuleDto,
  ApprovalStatus,
  DecideApprovalInput,
  UpsertApprovalRuleInput,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type {
  ApprovalRequestDto,
  ApprovalRuleDto,
  ApprovalStatus,
  DecideApprovalInput,
  UpsertApprovalRuleInput,
};

export interface ApprovalRequestPage {
  readonly items: readonly ApprovalRequestDto[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export async function listApprovalRules(): Promise<ApiResult<{ items: readonly ApprovalRuleDto[] }>> {
  return requestJson<{ items: readonly ApprovalRuleDto[] }>(`${API_BASE}/approvals/rules`, {
    method: 'GET',
  });
}

export async function upsertApprovalRule(
  input: UpsertApprovalRuleInput,
): Promise<ApiResult<ApprovalRuleDto>> {
  return requestJson<ApprovalRuleDto>(`${API_BASE}/approvals/rules`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function listApprovalRequests(
  status?: ApprovalStatus | '',
  page = 1,
  pageSize = 25,
): Promise<ApiResult<ApprovalRequestPage>> {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  query.set('page', String(page));
  query.set('pageSize', String(pageSize));
  return requestJson<ApprovalRequestPage>(`${API_BASE}/approvals/requests?${query.toString()}`, {
    method: 'GET',
  });
}

export async function decideApprovalRequest(
  id: string,
  input: DecideApprovalInput,
): Promise<ApiResult<ApprovalRequestDto>> {
  return requestJson<ApprovalRequestDto>(
    `${API_BASE}/approvals/requests/${encodeURIComponent(id)}/decide`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}
