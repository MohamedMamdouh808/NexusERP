import { z } from 'zod';

/** Allowed safe action types that the AI Helper may propose (never destructive or financial-posting). */
export const AI_ACTION_TYPES = [
  'create_contact',
  'create_product',
  'create_draft_sales_order',
  'create_draft_purchase_order',
  'create_stock_adjustment',
] as const;

export type AiActionType = (typeof AI_ACTION_TYPES)[number];

export const AI_ACTION_STATUSES = ['PENDING', 'CONFIRMED', 'CANCELLED', 'FAILED'] as const;
export type AiActionStatus = (typeof AI_ACTION_STATUSES)[number];

export const aiRouteContextSchema = z.object({
  pathname: z.string().trim().min(1).max(300),
  entityType: z.string().trim().max(64).optional(),
  entityId: z.string().trim().max(128).optional(),
  locale: z.enum(['en', 'ar']).optional(),
});

export type AiRouteContext = z.infer<typeof aiRouteContextSchema>;

export const createAiConversationSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
});

export type CreateAiConversationInput = z.infer<typeof createAiConversationSchema>;

export const sendAiMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  routeContext: aiRouteContextSchema.optional(),
});

export type SendAiMessageInput = z.infer<typeof sendAiMessageSchema>;

export interface AiEntityLink {
  readonly label: string;
  readonly path: string;
  readonly entityType?: string;
}

export interface AiProposedActionDto {
  readonly id: string;
  readonly conversationId: string;
  readonly messageId: string;
  readonly actionType: AiActionType;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
  readonly status: AiActionStatus;
  readonly resultEntityType: string | null;
  readonly resultEntityId: string | null;
  readonly resultPath: string | null;
  readonly errorMessage: string | null;
  readonly createdAt: string;
  readonly resolvedAt: string | null;
}

export interface AiMessageDto {
  readonly id: string;
  readonly conversationId: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly links: readonly AiEntityLink[];
  readonly proposedActions: readonly AiProposedActionDto[];
  readonly createdAt: string;
}

export interface AiConversationSummaryDto {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AiConversationDetailDto extends AiConversationSummaryDto {
  readonly messages: readonly AiMessageDto[];
}

export interface AiStatusDto {
  readonly configured: boolean;
  readonly model: string | null;
  readonly rateLimitPerHour: number;
  readonly remainingThisHour: number;
}
