import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { EinvoicingController } from './einvoicing.controller';
import { EinvoicingService } from './einvoicing.service';

@Module({
  imports: [AuditModule],
  controllers: [EinvoicingController],
  providers: [EinvoicingService],
  exports: [EinvoicingService],
})
export class EinvoicingModule {}
