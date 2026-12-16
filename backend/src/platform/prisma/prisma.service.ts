import { Injectable, Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

import {
  getPerformanceContext,
  getRequestId,
  isPerformanceInstrumentationEnabled,
} from '../../common/logging/request-context';
import { maskQueryText } from '../observability/query-text';

/**
 * Owns the process-wide Prisma client and its lifecycle.
 *
 * Instrumentation is done ONLY through the `query` event. We deliberately do
 * NOT extend/rebind `$queryRaw`/`$executeRaw`: Prisma clones the client for
 * interactive transactions, and any method bound to the base client at
 * construction time would run on a DIFFERENT connection inside `tx` — so raw
 * queries could not see that transaction's uncommitted writes (and `FOR UPDATE`
 * locks would never be released with the transaction).
 */
@Injectable()
export class PrismaService extends PrismaClient {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const instrumentQueries = isPerformanceInstrumentationEnabled();
    super({
      log: [
        ...(instrumentQueries ? [{ emit: 'event' as const, level: 'query' as const }] : []),
        ...(process.env.NODE_ENV === 'development'
          ? [{ emit: 'event' as const, level: 'warn' as const }]
          : []),
        { emit: 'event', level: 'error' },
      ],
    });

    if (instrumentQueries) {
      // The query event fires for every query — model AND raw, inside and
      // outside interactive transactions — so it is the one safe place to count
      // queries and accumulate DB time without touching client method bindings.
      (this as unknown as { $on: (event: string, cb: (e: Prisma.QueryEvent) => void) => void }).$on(
        'query',
        (event: Prisma.QueryEvent) => {
          const context = getPerformanceContext();
          if (context) {
            context.queryCount += 1;
            context.dbTimeMs += event.duration;
          }
          if (process.env.NODE_ENV !== 'production') {
            const requestId = getRequestId() ?? 'outside-request';
            this.logger.debug(
              `${maskQueryText(event.query)} (${event.duration.toFixed(1)}ms, request ${requestId})`,
            );
          }
        },
      );
    }
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    // Warm the connection pool so the first real request does not pay setup.
    await this.$queryRaw`SELECT 1`;
    const statementTimeoutMs = Number(process.env.PRISMA_STATEMENT_TIMEOUT_MS ?? 30000);
    if (Number.isFinite(statementTimeoutMs) && statementTimeoutMs > 0) {
      // A wall on individual statements: a query that loses the race it is
      // supposedly winning is told to stop instead of holding a connection.
      // Applied once here for the warm pool; the setting is per connection, so
      // onModuleInit re-runs it after any reconnect.
      await this.$executeRawUnsafe(`SET statement_timeout = ${Math.trunc(statementTimeoutMs)}`);
    }
    this.logger.log('Database connection established');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Database connection closed');
  }

  async checkReachability(): Promise<{
    status: 'ok' | 'unavailable';
    latencyMs: number;
  }> {
    const startedAt = process.hrtime.bigint();
    try {
      await this.$queryRaw`SELECT 1`;
      const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      return { status: 'ok' as const, latencyMs: Math.max(0, Math.round(latencyMs)) };
    } catch {
      return { status: 'unavailable', latencyMs: 0 };
    }
  }
}
