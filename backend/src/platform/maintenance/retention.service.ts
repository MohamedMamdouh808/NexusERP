import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { IdempotencyService } from '../idempotency/idempotency.service';

/** Six hours between sweeps: long enough to be free, short enough to stay ahead. */
const SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Failed-login rows are diagnostic only; 30 days is the retention window. */
const LOGIN_ATTEMPT_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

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
  async sweep(now = new Date()): Promise<{ idempotencyKeys: number; loginAttempts: number }> {
    try {
      const idempotencyKeys = await this.idempotency.purgeExpired();
      const aged = await this.prisma.loginAttempt.deleteMany({
        where: { createdAt: { lt: new Date(now.getTime() - LOGIN_ATTEMPT_RETENTION_MS) } },
      });
      if (idempotencyKeys > 0 || aged.count > 0) {
        this.logger.log(
          `Retention sweep removed ${idempotencyKeys} expired idempotency key(s) and ${aged.count} aged login attempt(s).`,
        );
      }
      return { idempotencyKeys, loginAttempts: aged.count };
    } catch (error) {
      // Maintenance must never take the API down; the next sweep retries.
      this.logger.warn(
        `Retention sweep failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { idempotencyKeys: 0, loginAttempts: 0 };
    }
  }
}
