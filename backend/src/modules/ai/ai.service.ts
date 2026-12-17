import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  AiConversationDetailDto,
  AiConversationSummaryDto,
  AiEntityLink,
  AiMessageDto,
  AiRouteContext,
  AiStatusDto,
} from '@nexuserp/shared';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AiProviderService, type ProviderChatMessage } from './ai-provider.service';
import { AiToolsService, type PendingProposal } from './ai-tools.service';
import { AiActionsService } from './ai-actions.service';

export interface StreamCallbacks {
  readonly onToken?: (delta: string) => void;
  readonly onToolStatus?: (toolName: string) => void;
  readonly signal?: AbortSignal;
}

const MAX_TOOL_ROUNDS = 4;

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: AiProviderService,
    private readonly tools: AiToolsService,
    private readonly actions: AiActionsService,
  ) {}

  async getStatus(organizationId: string, userId: string): Promise<AiStatusDto> {
    const rateLimit = this.provider.getRateLimitPerHour();
    const used = await this.countRecentMessages(organizationId, userId);
    return {
      configured: this.provider.isConfigured(),
      model: this.provider.getModel(),
      rateLimitPerHour: rateLimit,
      remainingThisHour: Math.max(0, rateLimit - used),
    };
  }

  async listConversations(
    organizationId: string,
    userId: string,
  ): Promise<AiConversationSummaryDto[]> {
    const rows = await this.prisma.aiConversation.findMany({
      where: { organizationId, userId },
      orderBy: { updatedAt: 'desc' },
      take: 40,
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async createConversation(
    organizationId: string,
    userId: string,
    title?: string,
  ): Promise<AiConversationSummaryDto> {
    const row = await this.prisma.aiConversation.create({
      data: {
        organizationId,
        userId,
        title: (title?.trim() || 'New conversation').slice(0, 160),
      },
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });
    return {
      id: row.id,
      title: row.title,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getConversation(
    organizationId: string,
    userId: string,
    conversationId: string,
  ): Promise<AiConversationDetailDto> {
    const conversation = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, organizationId, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          include: {
            proposedActions: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }

    return {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
      messages: conversation.messages.map((m) => this.mapMessage(m)),
    };
  }

  async deleteConversation(
    organizationId: string,
    userId: string,
    conversationId: string,
  ): Promise<{ deleted: true }> {
    const existing = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, organizationId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Conversation not found.');
    }
    await this.prisma.aiConversation.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  async sendMessage(
    organizationId: string,
    userId: string,
    conversationId: string,
    content: string,
    routeContext?: AiRouteContext,
    callbacks?: StreamCallbacks,
  ): Promise<{ userMessage: AiMessageDto; assistantMessage: AiMessageDto; conversationTitle: string }> {
    const conversation = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, organizationId, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          take: 24,
        },
      },
    });
    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }

    if (!this.provider.isConfigured()) {
      throw new HttpException(
        'AI Helper is not configured yet. Ask your administrator to set AI_API_KEY on the server.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const rateLimit = this.provider.getRateLimitPerHour();
    const recentCount = await this.countRecentMessages(organizationId, userId);
    if (recentCount >= rateLimit) {
      throw new HttpException(
        `Hourly AI message limit reached (${rateLimit}/hour). Please try again later.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const userRow = await this.prisma.aiMessage.create({
      data: {
        organizationId,
        conversationId,
        role: 'user',
        content,
      },
      include: { proposedActions: true },
    });

    // Auto-title new conversations from the first user prompt
    let conversationTitle = conversation.title;
    if (conversation.messages.length === 0 && conversation.title === 'New conversation') {
      conversationTitle = content.replace(/\s+/g, ' ').trim().slice(0, 72);
      await this.prisma.aiConversation.update({
        where: { id: conversationId },
        data: { title: conversationTitle },
      });
    } else {
      await this.prisma.aiConversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
      });
    }

    const [accessCtx, org] = await Promise.all([
      this.tools.resolveAccessContext(organizationId, userId),
      this.prisma.organization.findUnique({
        where: { id: organizationId },
        select: { name: true, currencyCode: true },
      }),
    ]);

    const allowedTools = this.tools.getAllowedToolDefinitions(accessCtx);
    const systemPrompt = this.buildSystemPrompt(
      org?.name ?? 'Organization',
      org?.currencyCode ?? 'USD',
      routeContext,
    );

    const chatMessages: ProviderChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...conversation.messages.slice(-16).map((m) => ({
        role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
        content: m.content,
      })),
      { role: 'user', content },
    ];

    const collectedLinks: AiEntityLink[] = [];
    const collectedProposals: PendingProposal[] = [];
    let finalAssistantText = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const turn = await this.provider.completeChat({
        messages: chatMessages,
        tools: allowedTools,
        onToken: callbacks?.onToken,
        signal: callbacks?.signal,
      });

      if (turn.toolCalls.length === 0) {
        finalAssistantText = turn.content.trim() || finalAssistantText;
        break;
      }

      chatMessages.push({
        role: 'assistant',
        content: turn.content || null,
        tool_calls: turn.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments },
          ...(tc.extra_content !== undefined ? { extra_content: tc.extra_content } : {}),
        })),
      });

      for (const tc of turn.toolCalls) {
        callbacks?.onToolStatus?.(tc.name);
        const outcome = await this.tools.executeTool(tc.name, tc.arguments, accessCtx);
        for (const link of outcome.links) {
          if (!collectedLinks.some((existing) => existing.path === link.path)) {
            collectedLinks.push(link);
          }
        }
        if (outcome.proposal) {
          collectedProposals.push(outcome.proposal);
        }
        chatMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(outcome.result),
        });
      }
    }

    if (!finalAssistantText) {
      finalAssistantText =
        collectedProposals.length > 0
          ? 'I prepared the proposed action below. Review the details and click Confirm to save it.'
          : 'I could not generate a complete response. Please try rephrasing your question.';
      callbacks?.onToken?.(finalAssistantText);
    }

    const assistantRow = await this.prisma.aiMessage.create({
      data: {
        organizationId,
        conversationId,
        role: 'assistant',
        content: finalAssistantText,
        metadata:
          collectedLinks.length > 0
            ? ({ links: collectedLinks } as unknown as Prisma.InputJsonValue)
            : undefined,
      },
    });

    const createdActions = [];
    for (const proposal of collectedProposals) {
      const created = await this.prisma.aiProposedAction.create({
        data: {
          organizationId,
          conversationId,
          messageId: assistantRow.id,
          userId,
          actionType: proposal.actionType,
          summary: proposal.summary,
          payload: proposal.payload as object,
          status: 'PENDING',
        },
      });
      createdActions.push(created);
    }

    return {
      conversationTitle,
      userMessage: this.mapMessage({ ...userRow, proposedActions: [] }),
      assistantMessage: this.mapMessage({ ...assistantRow, proposedActions: createdActions }),
    };
  }

  private async countRecentMessages(organizationId: string, userId: string): Promise<number> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    return this.prisma.aiMessage.count({
      where: {
        organizationId,
        role: 'user',
        createdAt: { gte: oneHourAgo },
        conversation: { userId },
      },
    });
  }

  private buildSystemPrompt(
    orgName: string,
    currency: string,
    routeContext?: AiRouteContext,
  ): string {
    const today = new Date().toISOString().slice(0, 10);
    const lines = [
      `You are NexusERP AI Helper, an accurate, concise ERP assistant for organization "${orgName}" (currency: ${currency}, today: ${today}).`,
      'Rules:',
      '1. Always use the provided tools to read live ERP data instead of guessing numbers, stock levels, invoices, or orders.',
      '2. Only use tools available to this user. If a user asks for data you have no tool for, politely explain they may lack permission or the module may be disabled.',
      '3. When the user asks to create a contact, product, draft sales order, draft purchase order, or stock adjustment, ALWAYS look up required IDs first (customers, suppliers, products, warehouses), then call the corresponding propose_* tool so the user can review and click Confirm. Never pretend a record was already saved before confirmation.',
      '4. Never claim you can post/issue/void invoices, record/reverse payments, or delete records — explain that financial postings and deletions must be done directly on the document screen.',
      '5. Match the user language automatically (reply in Arabic if the user writes in Arabic, English if in English). Keep answers clear, structured, and concise.',
    ];
    if (routeContext?.pathname) {
      lines.push(
        `Current user screen: ${routeContext.pathname}${routeContext.entityType ? ` (entity: ${routeContext.entityType}${routeContext.entityId ? ` #${routeContext.entityId}` : ''})` : ''}${routeContext.locale ? `, UI locale: ${routeContext.locale}` : ''}.`,
      );
    }
    return lines.join('\n');
  }

  private mapMessage(row: {
    id: string;
    conversationId: string;
    role: string;
    content: string;
    metadata: unknown;
    createdAt: Date;
    proposedActions: Array<{
      id: string;
      conversationId: string;
      messageId: string;
      actionType: string;
      summary: string;
      payload: unknown;
      status: string;
      resultEntityType: string | null;
      resultEntityId: string | null;
      resultPath: string | null;
      errorMessage: string | null;
      createdAt: Date;
      resolvedAt: Date | null;
    }>;
  }): AiMessageDto {
    const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as {
      links?: AiEntityLink[];
    };
    return {
      id: row.id,
      conversationId: row.conversationId,
      role: row.role === 'assistant' ? 'assistant' : 'user',
      content: row.content,
      links: Array.isArray(meta.links) ? meta.links : [],
      proposedActions: row.proposedActions.map((a) => this.actions.toDto(a)),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
