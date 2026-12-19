import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { EmailDispatchController } from './email-dispatch.controller';
import { EmailDispatchService } from './email-dispatch.service';

@Module({
  imports: [AuditModule],
  controllers: [EmailDispatchController],
  providers: [EmailDispatchService],
  exports: [EmailDispatchService],
})
export class EmailDispatchModule {}
