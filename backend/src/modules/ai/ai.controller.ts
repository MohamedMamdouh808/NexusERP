import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  createAiConversationSchema,
  sendAiMessageSchema,
  type CreateAiConversationInput,
  type SendAiMessageInput,
} from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { AiService } from './ai.service';
import { AiActionsService } from './ai-actions.service';
import { AiV2Service } from './ai-v2.service';
import { z } from 'zod';

const ocrBillSchema = z
  .object({
    imageDataUrl: z.string().min(30, 'Image data is required.'),
  })
  .strict();

@Controller('ai')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly actions: AiActionsService,
    private readonly aiV2: AiV2Service,
  ) {}

  @Get('alerts')
  @RequirePermission('ai.use')
  async alerts() {
    return {
      items: await this.aiV2.getAlerts(requireOrganizationId(), requireUserId()),
    };
  }

  @Post('ocr-bill')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('ai.use')
  async ocrBill(
    @Body(new ZodValidationPipe(ocrBillSchema)) body: { imageDataUrl: string },
  ) {
    return this.aiV2.ocrSupplierBill(body.imageDataUrl);
  }

  @Get('status')
  @RequirePermission('ai.use')
  async status() {
    return this.ai.getStatus(requireOrganizationId(), requireUserId());
  }

  @Get('conversations')
  @RequirePermission('ai.use')
  async listConversations() {
    return {
      items: await this.ai.listConversations(requireOrganizationId(), requireUserId()),
    };
  }

  @Post('conversations')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('ai.use')
  async createConversation(
    @Body(new ZodValidationPipe(createAiConversationSchema))
    body: CreateAiConversationInput,
  ) {
    return this.ai.createConversation(requireOrganizationId(), requireUserId(), body.title);
  }

  @Get('conversations/:id')
  @RequirePermission('ai.use')
  async getConversation(@Param('id', ParseUUIDPipe) id: string) {
    return this.ai.getConversation(requireOrganizationId(), requireUserId(), id);
  }

  @Delete('conversations/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('ai.use')
  async deleteConversation(@Param('id', ParseUUIDPipe) id: string) {
    return this.ai.deleteConversation(requireOrganizationId(), requireUserId(), id);
  }

  /**
   * Sends a message to an AI conversation.
   *
   * When the client sends `Accept: text/event-stream`, tokens and tool statuses
   * stream via SSE with `X-Accel-Buffering: no`. Otherwise returns standard JSON
   * as an automatic serverless-safe fallback.
   */
  @Post('conversations/:id/messages')
  @RequirePermission('ai.use')
  async sendMessage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sendAiMessageSchema)) body: SendAiMessageInput,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const organizationId = requireOrganizationId();
    const userId = requireUserId();
    const wantsStream = (req.headers.accept ?? '').includes('text/event-stream');

    if (!wantsStream) {
      const outcome = await this.ai.sendMessage(
        organizationId,
        userId,
        id,
        body.content,
        body.routeContext,
      );
      res.status(HttpStatus.OK).json(outcome);
      return;
    }

    res.status(HttpStatus.OK);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    try {
      const outcome = await this.ai.sendMessage(
        organizationId,
        userId,
        id,
        body.content,
        body.routeContext,
        {
          signal: abortController.signal,
          onToken: (delta) => writeEvent('token', { delta }),
          onToolStatus: (toolName) => writeEvent('tool_status', { toolName }),
        },
      );
      writeEvent('done', outcome);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to complete AI request.';
      writeEvent('error', { message });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  @Post('actions/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('ai.use')
  async confirmAction(@Param('id', ParseUUIDPipe) id: string) {
    return this.actions.confirmAction(requireOrganizationId(), requireUserId(), id);
  }

  @Post('actions/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('ai.use')
  async cancelAction(@Param('id', ParseUUIDPipe) id: string) {
    return this.actions.cancelAction(requireOrganizationId(), requireUserId(), id);
  }
}
