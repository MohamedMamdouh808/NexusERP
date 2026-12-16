import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { IdempotencyService } from '../idempotency/idempotency.service';

/** Six hours between sweeps: long enough to be free, short enough to stay ahead. */
const SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Failed-login rows are diagnostic only; 30 days is the retention window. */
const LOGIN_ATTEMPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Sent outbox rows are operational history; 30 days is enough. */
const EMAIL_OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Periodic table maintenance.
 *
 * Two tables grow with every request and never shrink on their own:
 *
 *   - `idempotency_keys` - a claim is only meaningful for 24 hours, but an
 *     expired row stays until something deletes it. The service treats an
 *     expired claim as absent, so this is pure hygiene.
 *   - `login_attempts` - one row per failed (and successful) sign-in. The
 *     rate limiter only reads the last 15 minutes, so older rows are dead
 *     weight and a privacy liability.
 *
 * The sweep runs on module start and then every six hours. An in-process timer
 * is deliberate: the project has no scheduler dependency, one API instance
 * serves the deployment, and `unref()` keeps the timer from holding the
 * process open during shutdown. The standalone purge script remains available
 * for operators who want to run it out of band.
 */
@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.sweep();
    }, SWEEP_INTERVAL_MS);
    // Do not keep the Node process alive just for the sweep.
    this.timer.unref?.();
    // First sweep shortly after boot, once the pool is healthy.
    const first = setTimeout(() => {
      void this.sweep();
    }, 30_000);
    first.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Deletes expired claims and aged login attempts. Never throws to the caller. */
  async sweep(
    now = new Date(),
  ): Promise<{
    idempotencyKeys: number;
    loginAttempts: number;
    emailOutbox: number;
    passwordResetTokens: number;
    invitations: number;
  }> {
    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>(
          Prisma.sql`SELECT pg_try_advisory_xact_lock(hashtext('nexuserp:retention_sweep')) AS "locked"`,
        );
        if (!lockRows[0]?.locked) {
          return {
            idempotencyKeys: 0,
            loginAttempts: 0,
            emailOutbox: 0,
            passwordResetTokens: 0,
            invitations: 0,
          };
        }

        const idempotencyKeys = await this.idempotency.purgeExpired();
        const aged = await tx.loginAttempt.deleteMany({
          where: { createdAt: { lt: new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS) } },
        });
        const emailOutbox = await tx.emailOutbox.deleteMany({
          where: {
            status: 'SENT',
            sentAt: { lt: new Date(now.getTime() - EMAIL_OUTBOX_RETENTION_MS) },
          },
        });
        const passwordResetTokens = await tx.passwordResetToken.deleteMany({
          where: { expiresAt: { lt: new Date(now.getTime() - EMAIL_OUTBOX_RETENTION_MS) } },
        });
        const invitations = await tx.invitation.deleteMany({
          where: {
            expiresAt: { lt: new Date(now.getTime() - EMAIL_OUTBOX_RETENTION_MS) },
            acceptedAt: null,
            revokedAt: null,
          },
        });
        return {
          idempotencyKeys,
          loginAttempts: aged.count,
          emailOutbox: emailOutbox.count,
          passwordResetTokens: passwordResetTokens.count,
          invitations: invitations.count,
        };
      });
      if (
        outcome.idempotencyKeys > 0 ||
        outcome.loginAttempts > 0 ||
        outcome.emailOutbox > 0 ||
        outcome.passwordResetTokens > 0 ||
        outcome.invitations > 0
      ) {
        this.logger.log(
          `Retention sweep removed ${outcome.idempotencyKeys} idempotency, ${outcome.loginAttempts} login-attempt, ${outcome.emailOutbox} email-outbox, ${outcome.passwordResetTokens} password-reset, ${outcome.invitations} invitation row(s).`,
        );
      }
      return outcome;
    } catch (error) {
      // Maintenance must never take the API down; the next sweep retries.
      this.logger.warn(
        `Retention sweep failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        idempotencyKeys: 0,
        loginAttempts: 0,
        emailOutbox: 0,
        passwordResetTokens: 0,
        invitations: 0,
      };
    }
  }
}
