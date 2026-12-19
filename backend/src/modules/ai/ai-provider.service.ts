import { Inject, Injectable, Logger } from '@nestjs/common';
import { CONFIGURATION, type AppConfiguration } from '../../config/configuration.module';

export interface ProviderToolDefinition {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Record<string, unknown>;
  };
}

export interface ProviderToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
  readonly extra_content?: unknown;
}

export type ProviderUserContent =
  | string
  | readonly (
      | { readonly type: 'text'; readonly text: string }
      | { readonly type: 'image_url'; readonly image_url: { readonly url: string } }
    )[];

export type ProviderChatMessage =
  | { readonly role: 'system'; readonly content: string }
  | { readonly role: 'user'; readonly content: ProviderUserContent }
  | {
      readonly role: 'assistant';
      readonly content: string | null;
      readonly tool_calls?: readonly {
        readonly id: string;
        readonly type: 'function';
        readonly function: { readonly name: string; readonly arguments: string };
        readonly extra_content?: unknown;
      }[];
    }
  | {
      readonly role: 'tool';
      readonly tool_call_id: string;
      readonly content: string;
    };

export interface ProviderTurnResult {
  readonly content: string;
  readonly toolCalls: readonly ProviderToolCall[];
}

/**
 * Provider-agnostic OpenAI-compatible chat completions adapter.
 *
 * Works with OpenAI, Google Gemini's OpenAI-compatible endpoint, OpenRouter,
 * Groq, or Vercel AI Gateway purely through AI_BASE_URL / AI_API_KEY / AI_MODEL.
 */
@Injectable()
export class AiProviderService {
  private readonly logger = new Logger(AiProviderService.name);

  constructor(
    @Inject(CONFIGURATION)
    private readonly config: AppConfiguration,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.aiApiKey && this.config.aiApiKey.trim().length > 0);
  }

  getModel(): string | null {
    return this.isConfigured() ? this.config.aiModel : null;
  }

  getRateLimitPerHour(): number {
    return this.config.aiRateLimitPerHour;
  }

  async completeChat(params: {
    readonly messages: readonly ProviderChatMessage[];
    readonly tools: readonly ProviderToolDefinition[];
    readonly onToken?: (delta: string) => void;
    readonly signal?: AbortSignal;
  }): Promise<ProviderTurnResult> {
    if (!this.config.aiApiKey) {
      throw new Error('AI_NOT_CONFIGURED');
    }

    const stream = typeof params.onToken === 'function';
    const url = `${this.config.aiBaseUrl}/chat/completions`;
    const body: Record<string, unknown> = {
      model: this.config.aiModel,
      messages: params.messages,
      temperature: 0.2,
      stream,
    };
    if (params.tools.length > 0) {
      body.tools = params.tools;
      body.tool_choice = 'auto';
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    const abortListener = () => controller.abort();
    params.signal?.addEventListener('abort', abortListener, { once: true });

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.aiApiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        this.logger.warn(`AI provider returned HTTP ${response.status}: ${errorText.slice(0, 300)}`);
        throw new Error(`AI_PROVIDER_HTTP_${response.status}`);
      }

      if (!stream || !response.body) {
        const json = (await response.json()) as {
          choices?: Array<{
            message?: {
              content?: string | null;
              tool_calls?: Array<{
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };
        const msg = json.choices?.[0]?.message;
        const content = typeof msg?.content === 'string' ? msg.content : '';
        if (content && params.onToken) {
          params.onToken(content);
        }
        const toolCalls: ProviderToolCall[] = (msg?.tool_calls ?? [])
          .filter((tc) => Boolean(tc.function?.name))
          .map((tc, index) => ({
            id: tc.id || `call_${index}`,
            name: tc.function!.name!,
            arguments: tc.function!.arguments ?? '{}',
          }));
        return { content, toolCalls };
      }

      return await this.consumeStream(response.body, params.onToken);
    } finally {
      clearTimeout(timeout);
      params.signal?.removeEventListener('abort', abortListener);
    }
  }

  /**
   * Multimodal vision call for supplier bill OCR extraction.
   * Uses the same OpenAI-compatible chat completions endpoint (Gemini 2.5 Flash supports image_url data URIs).
   */
  async extractBillFromImage(imageDataUrl: string): Promise<string> {
    if (!this.config.aiApiKey) {
      throw new Error('AI_NOT_CONFIGURED');
    }

    const prompt = [
      'Extract supplier bill/invoice details from this image and respond with ONLY valid JSON (no markdown fences, no commentary).',
      'Schema:',
      '{',
      '  "vendorName": "string or empty",',
      '  "invoiceRef": "string or empty",',
      '  "billDate": "YYYY-MM-DD or empty",',
      '  "dueDate": "YYYY-MM-DD or empty",',
      '  "notes": "string or empty",',
      '  "lines": [',
      '    { "description": "string", "quantity": "decimal string", "unitCost": "decimal string", "taxPercent": "decimal string (0 if absent)" }',
      '  ]',
      '}',
      'If a field is unreadable or absent, use empty string (or "0" for taxPercent, "1" for quantity).',
    ].join('\n');

    const result = await this.completeChat({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
      tools: [],
    });

    return result.content;
  }

  private async consumeStream(
    body: ReadableStream<Uint8Array>,
    onToken?: (delta: string) => void,
  ): Promise<ProviderTurnResult> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    const toolEntries: Array<{
      index: number;
      id: string;
      name: string;
      arguments: string;
      extra_content?: unknown;
    }> = [];

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') return;

      let parsed: {
        choices?: Array<{
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              extra_content?: unknown;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        return;
      }

      const delta = parsed.choices?.[0]?.delta;
      if (!delta) return;

      if (typeof delta.content === 'string' && delta.content.length > 0) {
        content += delta.content;
        onToken?.(delta.content);
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = typeof tc.index === 'number' ? tc.index : toolEntries.length;
          let target =
            tc.id
              ? toolEntries.find((e) => e.id === tc.id)
              : [...toolEntries].reverse().find((e) => e.index === idx) ??
                toolEntries[toolEntries.length - 1];

          if (!target) {
            target = {
              index: idx,
              id: tc.id || `call_${toolEntries.length}`,
              name: '',
              arguments: '',
              ...(tc.extra_content !== undefined ? { extra_content: tc.extra_content } : {}),
            };
            toolEntries.push(target);
          } else if (tc.extra_content !== undefined && target.extra_content === undefined) {
            target.extra_content = tc.extra_content;
          }

          if (tc.function?.name) target.name += tc.function.name;
          if (tc.function?.arguments) target.arguments += tc.function.arguments;
        }
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          processLine(line);
        }
      }
      if (buffer.trim()) {
        processLine(buffer);
      }
    } finally {
      reader.releaseLock();
    }

    const toolCalls: ProviderToolCall[] = toolEntries
      .filter((entry) => entry.name.length > 0)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        arguments: entry.arguments || '{}',
        ...(entry.extra_content !== undefined ? { extra_content: entry.extra_content } : {}),
      }));

    return { content, toolCalls };
  }
}
