import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AuditModule } from '../audit/audit.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { ApController } from './ap.controller';
import { ApService } from './ap.service';

@Module({
  imports: [AuditModule, ApprovalsModule, OrganizationsModule],
  controllers: [ApController],
  providers: [ApService],
  exports: [ApService],
})
export class ApModule {}
