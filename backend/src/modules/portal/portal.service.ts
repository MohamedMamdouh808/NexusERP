import { createHash, randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreatePortalTokenInput,
  type PortalTokenCreatedDto,
  type PortalTokenDto,
  type PublicPortalViewDto,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

function hashPortalToken(raw: string): string {
  return createHash('sha256').update(raw.trim()).digest('hex');
}

@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listTokens(organizationId: string): Promise<PortalTokenDto[]> {
    const rows = await this.prisma.portalToken.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { contact: { select: { name: true } } },
    });
    return rows.map((r) => this.toDto(r));
  }

  async createToken(
    organizationId: string,
    userId: string,
    input: CreatePortalTokenInput,
  ): Promise<PortalTokenCreatedDto> {
    const contact = await this.prisma.contact.findFirst({
      where: { organizationId, id: input.contactId },
      select: { id: true, name: true },
    });
    if (!contact) throw new NotFoundException('Contact not found.');

    const rawToken = randomBytes(24).toString('base64url');
    const tokenHash = hashPortalToken(rawToken);
    const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000);

    const created = await this.prisma.portalToken.create({
      data: {
        organizationId,
        contactId: contact.id,
        tokenHash,
        label: input.label.trim() || 'Customer portal link',
        expiresAt,
        createdById: userId,
      },
      include: { contact: { select: { name: true } } },
    });

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.portalTokenSaved,
      recordType: 'portal_token',
      recordId: created.id,
      after: { contactId: contact.id, label: created.label, expiresAt: created.expiresAt.toISOString() },
    });

    return {
      token: this.toDto(created),
      rawToken,
      portalPath: `/portal/${rawToken}`,
    };
  }

  async revokeToken(organizationId: string, userId: string, id: string): Promise<PortalTokenDto> {
    const existing = await this.prisma.portalToken.findFirst({
      where: { organizationId, id },
      include: { contact: { select: { name: true } } },
    });
    if (!existing) throw new NotFoundException('Portal link not found.');

    const updated = await this.prisma.portalToken.update({
      where: { id: existing.id },
      data: { revokedAt: existing.revokedAt ?? new Date() },
      include: { contact: { select: { name: true } } },
    });

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.portalTokenSaved,
      recordType: 'portal_token',
      recordId: updated.id,
      after: { revoked: true },
    });

    return this.toDto(updated);
  }

  /**
   * Public read-only view resolved strictly from SHA-256 token hash.
   * Zero cross-tenant or cross-contact leakage.
   */
  async getPublicView(rawToken: string): Promise<PublicPortalViewDto> {
    const token = await this.resolveActiveToken(rawToken);
    const [quotes, invoices, shipments] = await Promise.all([
      this.prisma.quotation.findMany({
        where: { organizationId: token.organizationId, customerId: token.contactId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, number: true, status: true, quoteDate: true, validUntil: true, total: true },
      }),
      this.prisma.invoice.findMany({
        where: { organizationId: token.organizationId, customerId: token.contactId, status: { not: 'DRAFT' } },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, number: true, status: true, issueDate: true, dueDate: true, total: true },
      }),
      this.prisma.shipment.findMany({
        where: {
          organizationId: token.organizationId,
          salesOrder: { customerId: token.contactId },
        },
        orderBy: { shippedAt: 'desc' },
        take: 30,
        select: {
          id: true,
          number: true,
          shippedAt: true,
          salesOrder: { select: { number: true } },
        },
      }),
    ]);

    return {
      organizationName: token.organization.name,
      currencyCode: token.organization.currencyCode,
      contactName: token.contact.name,
      label: token.label,
      quotes: quotes.map((q) => ({
        id: q.id,
        number: q.number,
        status: q.status,
        quoteDate: q.quoteDate.toISOString().slice(0, 10),
        validUntil: q.validUntil ? q.validUntil.toISOString().slice(0, 10) : null,
        total: q.total.toFixed(2),
      })),
      invoices: invoices.map((i) => ({
        id: i.id,
        number: i.number,
        status: i.status,
        issueDate: i.issueDate ? i.issueDate.toISOString().slice(0, 10) : null,
        dueDate: i.dueDate ? i.dueDate.toISOString().slice(0, 10) : null,
        total: i.total.toFixed(2),
      })),
      shipments: shipments.map((s) => ({
        id: s.id,
        number: s.number,
        orderNumber: s.salesOrder.number,
        shippedAt: s.shippedAt.toISOString().slice(0, 10),
      })),
    };
  }

  async acceptPublicQuote(rawToken: string, quoteId: string) {
    const token = await this.resolveActiveToken(rawToken);
    const quote = await this.prisma.quotation.findFirst({
      where: {
        organizationId: token.organizationId,
        customerId: token.contactId,
        id: quoteId,
      },
      select: { id: true, number: true, status: true },
    });
    if (!quote) throw new NotFoundException('Quotation not found for this portal link.');
    if (quote.status !== 'DRAFT' && quote.status !== 'SENT') {
      throw new AppException(
        ERROR_CODES.INVALID_STATE_TRANSITION,
        [{ field: 'status', code: 'INVALID_STATUS', message: 'Only draft or sent quotes can be accepted.' }],
        'This quotation can no longer be accepted.',
      );
    }

    const updated = await this.prisma.quotation.update({
      where: { id: quote.id },
      data: { status: 'ACCEPTED', version: { increment: 1 } },
      select: { id: true, number: true, status: true },
    });
    return updated;
  }

  private async resolveActiveToken(rawToken: string) {
    if (!rawToken || rawToken.trim().length < 16) {
      throw new NotFoundException('Portal link is invalid or expired.');
    }
    const tokenHash = hashPortalToken(rawToken);
    const token = await this.prisma.portalToken.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        organization: { select: { name: true, currencyCode: true } },
        contact: { select: { name: true } },
      },
    });
    if (!token) {
      throw new NotFoundException('Portal link is invalid, revoked, or expired.');
    }
    return token;
  }

  private toDto(row: {
    id: string;
    contactId: string;
    contact: { name: string };
    label: string;
    expiresAt: Date;
    revokedAt: Date | null;
    createdAt: Date;
  }): PortalTokenDto {
    return {
      id: row.id,
      contactId: row.contactId,
      contactName: row.contact.name,
      label: row.label,
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
