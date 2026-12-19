import type {
  AiConversationDetailDto,
  AiConversationSummaryDto,
  AiMessageDto,
  AiProposedActionDto,
  AiRouteContext,
  AiStatusDto,
} from '@nexuserp/shared';
import { requestJson, getCsrfToken, type ApiResult } from '../lib/api-client';

export interface SendMessageOutcome {
  readonly conversationTitle: string;
  readonly userMessage: AiMessageDto;
  readonly assistantMessage: AiMessageDto;
}

export interface AiAlertItem {
  readonly id: string;
  readonly severity: 'critical' | 'warning' | 'info';
  readonly category: 'overdue_ar' | 'overdue_ap' | 'duplicate_bill' | 'low_stock' | 'pending_approval';
  readonly title: string;
  readonly detail: string;
  readonly path: string;
}

export interface ExtractedBillLine {
  readonly description: string;
  readonly quantity: string;
  readonly unitCost: string;
  readonly taxPercent: string;
}

export interface ExtractedBillResult {
  readonly vendorName: string;
  readonly invoiceRef: string;
  readonly billDate: string;
  readonly dueDate: string;
  readonly notes: string;
  readonly lines: readonly ExtractedBillLine[];
}

export async function getAiAlerts(): Promise<
  ApiResult<{ readonly items: readonly AiAlertItem[] }>
> {
  return requestJson<{ readonly items: readonly AiAlertItem[] }>('/api/v1/ai/alerts');
}

export async function ocrSupplierBillImage(
  imageDataUrl: string,
): Promise<ApiResult<ExtractedBillResult>> {
  return requestJson<ExtractedBillResult>('/api/v1/ai/ocr-bill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageDataUrl }),
  });
}

export async function getAiStatus(): Promise<ApiResult<AiStatusDto>> {
  return requestJson<AiStatusDto>('/api/v1/ai/status');
}

export async function listAiConversations(): Promise<
  ApiResult<{ readonly items: readonly AiConversationSummaryDto[] }>
> {
  return requestJson<{ readonly items: readonly AiConversationSummaryDto[] }>(
    '/api/v1/ai/conversations',
  );
}

export async function createAiConversation(
  title?: string,
): Promise<ApiResult<AiConversationSummaryDto>> {
  return requestJson<AiConversationSummaryDto>('/api/v1/ai/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(title ? { title } : {}),
  });
}

export async function getAiConversation(
  id: string,
): Promise<ApiResult<AiConversationDetailDto>> {
  return requestJson<AiConversationDetailDto>(`/api/v1/ai/conversations/${id}`);
}

export async function deleteAiConversation(id: string): Promise<ApiResult<{ deleted: true }>> {
  return requestJson<{ deleted: true }>(`/api/v1/ai/conversations/${id}`, {
    method: 'DELETE',
  });
}

export async function confirmAiAction(id: string): Promise<ApiResult<AiProposedActionDto>> {
  return requestJson<AiProposedActionDto>(`/api/v1/ai/actions/${id}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export async function cancelAiAction(id: string): Promise<ApiResult<AiProposedActionDto>> {
  return requestJson<AiProposedActionDto>(`/api/v1/ai/actions/${id}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

/**
 * Streams an AI reply over SSE with automatic fallback to standard JSON if
 * the response is returned as `application/json`.
 */
export async function sendAiMessageStream(params: {
  readonly conversationId: string;
  readonly content: string;
  readonly routeContext?: AiRouteContext;
  readonly onToken: (delta: string) => void;
  readonly onToolStatus: (toolName: string) => void;
  readonly signal?: AbortSignal;
}): Promise<{ ok: true; data: SendMessageOutcome } | { ok: false; message: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream, application/json',
  };
  const csrf = getCsrfToken();
  if (csrf) {
    headers['X-CSRF-Token'] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1/ai/conversations/${params.conversationId}/messages`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({
        content: params.content,
        routeContext: params.routeContext,
      }),
      signal: params.signal,
    });
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Network error contacting AI Helper.',
    };
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok) {
    try {
      const errBody = (await response.json()) as { error?: { message?: string }; message?: string };
      return {
        ok: false,
        message: errBody.error?.message || errBody.message || `HTTP ${response.status}`,
      };
    } catch {
      return { ok: false, message: `HTTP ${response.status}` };
    }
  }

  if (contentType.includes('application/json') || !response.body) {
    const data = (await response.json()) as SendMessageOutcome;
    return { ok: true, data };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = 'message';
  let finalData: SendMessageOutcome | null = null;
  let streamError: string | null = null;

  const handleFrame = (frame: string) => {
    const lines = frame.split('\n');
    let ev = currentEvent;
    const dataLines: string[] = [];
    for (const raw of lines) {
      const line = raw.trimEnd();
      if (line.startsWith('event:')) {
        ev = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (ev === 'token' && typeof parsed.delta === 'string') {
        params.onToken(parsed.delta);
      } else if (ev === 'tool_status' && typeof parsed.toolName === 'string') {
        params.onToolStatus(parsed.toolName);
      } else if (ev === 'done') {
        finalData = parsed as unknown as SendMessageOutcome;
      } else if (ev === 'error' && typeof parsed.message === 'string') {
        streamError = parsed.message;
      }
    } catch {
      // ignore malformed keepalive frames
    }
    currentEvent = 'message';
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        if (frame.trim()) handleFrame(frame);
      }
    }
    if (buffer.trim()) handleFrame(buffer);
  } finally {
    reader.releaseLock();
  }

  if (streamError) {
    return { ok: false, message: streamError };
  }
  if (!finalData) {
    return { ok: false, message: 'AI response stream ended unexpectedly.' };
  }
  return { ok: true, data: finalData };
}
