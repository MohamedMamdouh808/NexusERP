import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PriceListsController } from './pricelists.controller';
import { PriceListsService } from './pricelists.service';

@Module({
  imports: [AuditModule],
  controllers: [PriceListsController],
  providers: [PriceListsService],
  exports: [PriceListsService],
})
export class PriceListsModule {}
