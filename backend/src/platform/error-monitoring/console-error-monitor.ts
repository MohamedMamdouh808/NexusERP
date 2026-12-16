import { Logger } from '@nestjs/common';
import { ErrorMonitor, redactSecrets, type ErrorEvent } from './error-monitor';

export class ConsoleErrorMonitor extends ErrorMonitor {
  private readonly logger = new Logger('ErrorMonitor');

  capture(event: ErrorEvent): void {
    this.logger.error(
      `[${event.requestId}] ${event.code} ${event.status} ${event.route} ${event.name}: ${redactSecrets(event.message)}`,
      event.stack ? redactSecrets(event.stack) : undefined,
    );
  }
}
