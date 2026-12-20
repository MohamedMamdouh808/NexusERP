import { Controller, Get, Param, ParseUUIDPipe, Query, StreamableFile } from '@nestjs/common';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { EinvoicingService } from './einvoicing.service';

@Controller('einvoicing/invoices')
export class EinvoicingController {
  constructor(private readonly einvoicing: EinvoicingService) {}

  @Get(':id/export')
  @RequirePermission('invoices.read')
  async exportJson(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('format') format?: string,
  ) {
    const resolved = format === 'eta' ? 'eta' : 'zatca';
    return this.einvoicing.exportInvoice(requireOrganizationId(), requireUserId(), id, resolved);
  }

  @Get(':id/download')
  @RequirePermission('invoices.read')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('format') format?: string,
  ): Promise<StreamableFile> {
    const resolved = format === 'eta' ? 'eta' : 'zatca';
    const exported = await this.einvoicing.exportInvoice(
      requireOrganizationId(),
      requireUserId(),
      id,
      resolved,
    );
    return new StreamableFile(Buffer.from(exported.content, 'utf8'), {
      type: exported.mimeType,
      disposition: `attachment; filename="${exported.filename}"`,
    });
  }
}
