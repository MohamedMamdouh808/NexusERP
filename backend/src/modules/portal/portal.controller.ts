import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { createPortalTokenSchema, type CreatePortalTokenInput } from '@nexuserp/shared';
import { Public, RequirePermission } from '../../common/decorators/require-permission.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { PortalService } from './portal.service';

@Controller()
export class PortalController {
  constructor(private readonly portal: PortalService) {}

  @Get('portal/tokens')
  @RequirePermission('portal.manage')
  async listTokens() {
    return { items: await this.portal.listTokens(requireOrganizationId()) };
  }

  @Post('portal/tokens')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('portal.manage')
  async createToken(
    @Body(new ZodValidationPipe(createPortalTokenSchema)) body: CreatePortalTokenInput,
  ) {
    return this.portal.createToken(requireOrganizationId(), requireUserId(), body);
  }

  @Post('portal/tokens/:id/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('portal.manage')
  async revokeToken(@Param('id', ParseUUIDPipe) id: string) {
    return this.portal.revokeToken(requireOrganizationId(), requireUserId(), id);
  }

  @Get('public/portal/:token')
  @Public()
  async getPublicView(@Param('token') token: string) {
    return this.portal.getPublicView(token);
  }

  @Post('public/portal/:token/quotes/:quoteId/accept')
  @HttpCode(HttpStatus.OK)
  @Public()
  async acceptPublicQuote(
    @Param('token') token: string,
    @Param('quoteId', ParseUUIDPipe) quoteId: string,
  ) {
    return this.portal.acceptPublicQuote(token, quoteId);
  }
}
