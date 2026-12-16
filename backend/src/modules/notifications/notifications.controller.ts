import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Authenticated } from '../../common/decorators/require-permission.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get()
  @Authenticated()
  async list(@Query('page') page?: string, @Query('pageSize') pageSize?: string) {
    return this.service.list(
      requireOrganizationId(),
      requireUserId(),
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 25,
    );
  }

  @Get('unread-count')
  @Authenticated()
  async unreadCount() {
    return this.service.unreadCount(requireOrganizationId(), requireUserId());
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async read(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.markRead(requireOrganizationId(), requireUserId(), id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async readAll() {
    return this.service.readAll(requireOrganizationId(), requireUserId());
  }

  @Post(':id/dismiss')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async dismiss(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.dismiss(requireOrganizationId(), requireUserId(), id);
  }
}
