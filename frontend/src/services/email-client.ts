import { requestJson, type ApiResult } from '../lib/api-client';
import type {
  EmailDispatchResultDto,
  EmailOutboxItemDto,
  QueueEmailInput,
} from '@nexuserp/shared';

const API_BASE = '/api/v1';

export type { EmailDispatchResultDto, EmailOutboxItemDto, QueueEmailInput };

export interface EmailOutboxListResponse {
  readonly items: readonly EmailOutboxItemDto[];
  readonly providerConfigured: boolean;
  readonly providerName: string;
}

export async function listEmailOutbox(): Promise<ApiResult<EmailOutboxListResponse>> {
  return requestJson<EmailOutboxListResponse>(`${API_BASE}/email-outbox`, { method: 'GET' });
}

export async function queueEmail(input: QueueEmailInput): Promise<ApiResult<EmailOutboxItemDto>> {
  return requestJson<EmailOutboxItemDto>(`${API_BASE}/email-outbox/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function dispatchPendingEmails(): Promise<ApiResult<EmailDispatchResultDto>> {
  return requestJson<EmailDispatchResultDto>(`${API_BASE}/email-outbox/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}
