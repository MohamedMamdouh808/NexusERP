import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type ConvertCrmLeadInput,
  type CreateCrmLeadInput,
  type CrmConvertResultDto,
  type CrmLeadDto,
  type CrmStage,
  type UpdateCrmLeadStageInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

async function allocateSeq(
  tx: TransactionClient,
  organizationId: string,
  name: string,
  prefix: string,
  pad = 6,
): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, ${name}, 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `${prefix}-${String(val).padStart(pad, '0')}`;
}

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string): Promise<CrmLeadDto[]> {
    const rows = await this.prisma.crmLead.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: 'desc' }],
      take: 200,
    });
    return rows.map((row) => this.toDto(row));
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateCrmLeadInput,
  ): Promise<CrmLeadDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const number = await allocateSeq(tx, organizationId, 'crm_lead', 'LD', 6);
      const created = await tx.crmLead.create({
        data: {
          organizationId,
          number,
          title: input.title.trim(),
          companyName: input.companyName.trim(),
          contactName: input.contactName.trim(),
          email: input.email.trim(),
          phone: input.phone.trim(),
          stage: input.stage,
          expectedValue: new Prisma.Decimal(input.expectedValue),
          expectedCloseDate: input.expectedCloseDate
            ? new Date(`${input.expectedCloseDate}T00:00:00.000Z`)
            : null,
          notes: input.notes.trim(),
          createdById: userId,
          version: 1,
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.crmLeadCreated,
        recordType: 'crm_lead',
        recordId: created.id,
        after: { number: created.number, title: created.title, stage: created.stage },
      });

      return this.toDto(created);
    });
  }

  async updateStage(
    organizationId: string,
    userId: string,
    id: string,
    input: UpdateCrmLeadStageInput,
  ): Promise<CrmLeadDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const current = await tx.crmLead.findFirst({ where: { organizationId, id } });
      if (!current) {
        throw new NotFoundException('Lead not found.');
      }
      if (current.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Lead was modified by another user.' }],
          'This lead has changed. Refresh and try again.',
        );
      }

      const updated = await tx.crmLead.update({
        where: { id: current.id },
        data: {
          stage: input.stage,
          version: { increment: 1 },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.crmLeadCreated,
        recordType: 'crm_lead',
        recordId: updated.id,
        after: { number: updated.number, fromStage: current.stage, stage: updated.stage },
      });

      return this.toDto(updated);
    });
  }

  /**
   * 1-click conversion: creates a customer Contact + DRAFT Quotation QT-XXXXXX,
   * marks the lead WON, and links both records atomically.
   */
  async convert(
    organizationId: string,
    userId: string,
    id: string,
    input: ConvertCrmLeadInput,
  ): Promise<CrmConvertResultDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const lead = await tx.crmLead.findFirst({ where: { organizationId, id } });
      if (!lead) {
        throw new NotFoundException('Lead not found.');
      }
      if (lead.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Lead was modified by another user.' }],
          'This lead has changed. Refresh and try again.',
        );
      }
      if (lead.convertedContactId && lead.convertedQuotationId) {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'stage', code: 'ALREADY_CONVERTED', message: 'This lead has already been converted.' }],
          'This lead has already been converted to a customer and quotation.',
        );
      }

      const warehouse = await tx.warehouse.findFirst({
        where: { organizationId, id: input.warehouseId, isActive: true },
        select: { id: true },
      });
      if (!warehouse) {
        throw new NotFoundException('Selected warehouse was not found or is inactive.');
      }

      const contactName = lead.companyName.trim() || lead.contactName.trim();
      let contactId = lead.convertedContactId;
      if (!contactId) {
        const emailNorm = lead.email.trim();
        const existingContact = emailNorm
          ? await tx.contact.findFirst({
              where: { organizationId, email: { equals: emailNorm, mode: 'insensitive' } },
              select: { id: true },
            })
          : null;

        if (existingContact) {
          contactId = existingContact.id;
        } else {
          const code = await allocateSeq(tx, organizationId, 'contact_customer', 'CUST', 5);
          const createdContact = await tx.contact.create({
            data: {
              organizationId,
              code,
              name: contactName.slice(0, 255),
              email: emailNorm || null,
              phone: lead.phone.trim() || null,
              isCustomer: true,
              isSupplier: false,
            },
            select: { id: true },
          });
          contactId = createdContact.id;
        }
      }

      const quoteNumber = await allocateSeq(tx, organizationId, 'quotation', 'QT', 6);
      const now = new Date();
      const validUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const quoteNotes = `Converted from CRM lead ${lead.number}: ${lead.title}`.slice(0, 1000);

      const quotation = await tx.quotation.create({
        data: {
          organizationId,
          number: quoteNumber,
          customerId: contactId,
          warehouseId: warehouse.id,
          status: 'DRAFT',
          quoteDate: now,
          validUntil,
          notes: quoteNotes,
          subtotal: new Prisma.Decimal('0.00'),
          discountAmount: new Prisma.Decimal('0.00'),
          taxAmount: new Prisma.Decimal('0.00'),
          total: new Prisma.Decimal('0.00'),
          createdById: userId,
          version: 1,
        },
        select: { id: true, number: true },
      });

      const updatedLead = await tx.crmLead.update({
        where: { id: lead.id },
        data: {
          stage: 'WON',
          convertedContactId: contactId,
          convertedQuotationId: quotation.id,
          version: { increment: 1 },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.crmLeadConverted,
        recordType: 'crm_lead',
        recordId: updatedLead.id,
        after: {
          leadNumber: updatedLead.number,
          contactId,
          quotationId: quotation.id,
          quotationNumber: quotation.number,
        },
      });

      return {
        lead: this.toDto(updatedLead),
        contactId,
        quotationId: quotation.id,
        quotationNumber: quotation.number,
      };
    });
  }

  private toDto(row: {
    id: string;
    number: string;
    title: string;
    companyName: string;
    contactName: string;
    email: string;
    phone: string;
    stage: string;
    expectedValue: Prisma.Decimal;
    expectedCloseDate: Date | null;
    notes: string;
    convertedContactId: string | null;
    convertedQuotationId: string | null;
    version: number;
    createdAt: Date;
  }): CrmLeadDto {
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      companyName: row.companyName,
      contactName: row.contactName,
      email: row.email,
      phone: row.phone,
      stage: row.stage as CrmStage,
      expectedValue: row.expectedValue.toFixed(2),
      expectedCloseDate: row.expectedCloseDate ? row.expectedCloseDate.toISOString().slice(0, 10) : null,
      notes: row.notes,
      convertedContactId: row.convertedContactId,
      convertedQuotationId: row.convertedQuotationId,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
