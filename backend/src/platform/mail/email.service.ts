import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionService } from '../transaction/transaction.service';
import { ConsoleEmailProvider } from './console-email-provider';
import { NullEmailProvider } from './null-email-provider';
import { SmtpEmailProvider } from './smtp-email-provider';
import type { EmailProvider, OutboundEmail } from './email-provider';

export interface EnqueueEmailInput {
  readonly organizationId?: string | null;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string | null;
  readonly template: string;
  readonly variables?: Record<string, unknown>;
}

/**
 * Transactional email. `enqueue` writes `email_outbox` in the caller's transaction. `flushPending` sends after
 * commit. A provider failure never rolls back the business change; the row stays `FAILED` for retry. No secrets in
 * logs; `variables` must not contain passwords/tokens (callers pass only the intended one-time link in `text`).
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly provider: EmailProvider;

  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
  ) {
    const which = (process.env.EMAIL_PROVIDER ?? 'console').toLowerCase();
    if (process.env.NODE_ENV === 'test') this.provider = new NullEmailProvider();
    else if (which === 'null') this.provider = new NullEmailProvider();
    else if (which === 'smtp') this.provider = new SmtpEmailProvider();
    else this.provider = new ConsoleEmailProvider();
  }

  /** Insert into `email_outbox` inside the current transaction. */
  async enqueue(input: EnqueueEmailInput): Promise<string> {
    const tx = this.transaction.getClient();
    const row = await tx.emailOutbox.create({
      data: {
        organizationId: input.organizationId ?? null,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html ?? null,
        template: input.template,
        variables: (input.variables ?? {}) as Prisma.InputJsonValue,
        status: 'PENDING',
        attempts: 0,
      },
    });
    return row.id;
  }

  /** Send one newly committed outbox row by id without draining global backlog. Never throws. */
  async dispatchById(id: string): Promise<boolean> {
    try {
      const claimed = await this.prisma.$queryRaw<
        Array<{
          id: string;
          organizationId: string | null;
          to: string;
          subject: string;
          text: string;
          html: string | null;
          template: string;
          variables: unknown;
        }>
      >(Prisma.sql`
        UPDATE "email_outbox"
        SET "status" = 'SENDING'
        WHERE "id" = ${id}::uuid AND "status" = 'PENDING'
        RETURNING "id"::text, "organization_id"::text AS "organizationId", "to", "subject", "text", "html", "template", "variables"
      `);
      const row = claimed[0];
      if (!row) return false;
      return this.dispatch(row.id, {
        id: row.id,
        organizationId: row.organizationId,
        to: row.to,
        subject: row.subject,
        text: row.text,
        html: row.html,
        template: row.template,
        variables: row.variables,
      });
    } catch (error) {
      this.logger.warn(
        `dispatchById error: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /** Send pending rows after commit, claiming atomically via SKIP LOCKED. Never throws. */
  async flushPending(limit = 50): Promise<{ sent: number; failed: number }> {
    let sent = 0;
    let failed = 0;
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          id: string;
          organizationId: string | null;
          to: string;
          subject: string;
          text: string;
          html: string | null;
          template: string;
          variables: unknown;
        }>
      >(Prisma.sql`
        WITH picked AS (
          SELECT "id"
          FROM "email_outbox"
          WHERE "status" = 'PENDING'
          ORDER BY "created_at" ASC
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE "email_outbox" e
        SET "status" = 'SENDING'
        FROM picked
        WHERE e."id" = picked."id"
        RETURNING e."id"::text, e."organization_id"::text AS "organizationId", e."to", e."subject", e."text", e."html", e."template", e."variables"
      `);
      for (const row of rows) {
        const ok = await this.dispatch(row.id, {
          id: row.id,
          organizationId: row.organizationId,
          to: row.to,
          subject: row.subject,
          text: row.text,
          html: row.html,
          template: row.template,
          variables: row.variables,
        });
        if (ok) sent += 1;
        else failed += 1;
      }
    } catch (error) {
      this.logger.warn(
        `flushPending error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return { sent, failed };
  }

  private async dispatch(id: string, message: OutboundEmail): Promise<boolean> {
    try {
      const result = await this.provider.send(message);
      if (result.ok) {
        await this.prisma.emailOutbox.update({
          where: { id },
          data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 } },
        });
        return true;
      }
      await this.prisma.emailOutbox.update({
        where: { id },
        data: {
          status: 'FAILED',
          attempts: { increment: 1 },
          lastError: result.error ?? 'send failed',
        },
      });
      return false;
    } catch (error) {
      await this.prisma.emailOutbox
        .update({
          where: { id },
          data: {
            status: 'FAILED',
            attempts: { increment: 1 },
            lastError: error instanceof Error ? error.message : String(error),
          },
        })
        .catch(() => undefined);
      return false;
    }
  }
}
