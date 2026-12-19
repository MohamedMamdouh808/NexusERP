import { Injectable } from '@nestjs/common';
import {
  AUDIT_ACTIONS,
  type EmailDispatchResultDto,
  type EmailOutboxItemDto,
  type QueueEmailInput,
} from '@nexuserp/shared';

import { PrismaService } from '../../platform/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class EmailDispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  getProviderStatus(): { configured: boolean; providerName: string } {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim();
    if (apiKey && from) {
      return { configured: true, providerName: 'Resend' };
    }
    return { configured: false, providerName: 'Not configured (outbox queue only)' };
  }

  async list(organizationId: string): Promise<{
    items: EmailOutboxItemDto[];
    providerConfigured: boolean;
    providerName: string;
  }> {
    const rows = await this.prisma.emailOutbox.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const status = this.getProviderStatus();
    return {
      providerConfigured: status.configured,
      providerName: status.providerName,
      items: rows.map((row) => ({
        id: row.id,
        to: row.to,
        subject: row.subject,
        template: row.template,
        status: row.status,
        attempts: row.attempts,
        lastError: row.lastError,
        createdAt: row.createdAt.toISOString(),
        sentAt: row.sentAt?.toISOString() ?? null,
      })),
    };
  }

  async queue(
    organizationId: string,
    userId: string,
    input: QueueEmailInput,
  ): Promise<EmailOutboxItemDto> {
    const row = await this.prisma.emailOutbox.create({
      data: {
        organizationId,
        to: input.to.trim(),
        subject: input.subject.trim(),
        text: input.text,
        template: input.template ?? 'manual',
        status: 'PENDING',
        attempts: 0,
      },
    });

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.emailQueued,
      recordType: 'email_outbox',
      recordId: row.id,
      after: { to: row.to, subject: row.subject, template: row.template },
    });

    return {
      id: row.id,
      to: row.to,
      subject: row.subject,
      template: row.template,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
      sentAt: null,
    };
  }

  async dispatchPending(
    organizationId: string,
    userId: string,
  ): Promise<EmailDispatchResultDto> {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim();
    const status = this.getProviderStatus();

    const pending = await this.prisma.emailOutbox.findMany({
      where: { organizationId, status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: 25,
    });

    if (!apiKey || !from || pending.length === 0) {
      return {
        providerConfigured: status.configured,
        providerName: status.providerName,
        attempted: 0,
        sent: 0,
        failed: 0,
      };
    }

    let sent = 0;
    let failed = 0;

    for (const item of pending) {
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from,
            to: [item.to],
            subject: item.subject,
            text: item.text,
            ...(item.html ? { html: item.html } : {}),
          }),
        });

        if (response.ok) {
          await this.prisma.emailOutbox.update({
            where: { id: item.id },
            data: {
              status: 'SENT',
              attempts: { increment: 1 },
              sentAt: new Date(),
              lastError: null,
            },
          });
          sent += 1;
        } else {
          const errText = (await response.text()).slice(0, 500);
          await this.prisma.emailOutbox.update({
            where: { id: item.id },
            data: {
              status: 'FAILED',
              attempts: { increment: 1 },
              lastError: `HTTP ${response.status}: ${errText}`,
            },
          });
          failed += 1;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 500) : 'Network error';
        await this.prisma.emailOutbox.update({
          where: { id: item.id },
          data: {
            status: 'FAILED',
            attempts: { increment: 1 },
            lastError: msg,
          },
        });
        failed += 1;
      }
    }

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.emailDispatched,
      recordType: 'email_outbox',
      recordId: organizationId,
      after: { attempted: pending.length, sent, failed },
    });

    return {
      providerConfigured: true,
      providerName: status.providerName,
      attempted: pending.length,
      sent,
      failed,
    };
  }
}
