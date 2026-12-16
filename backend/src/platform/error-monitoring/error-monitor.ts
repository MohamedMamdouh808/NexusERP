/** Vendor-neutral error monitoring. No secrets. Request-id correlation. */
export interface ErrorEvent {
  readonly requestId: string;
  readonly status: number;
  readonly code: string;
  readonly route: string;
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
}

export class ErrorMonitor {
  capture(_event: ErrorEvent): void {}
}

/** Redact secrets from messages/stacks before logging. */
export function redactSecrets(value: string): string {
  return value
    .replace(
      /(password|passwd|secret|token|apikey|api_key|authorization|cookie)=([^\s&]+)/gi,
      '$1=[redacted]',
    )
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[redacted]')
    .replace(/postgres(?:ql)?:\/\/[^:]+:[^@]+@/gi, 'postgresql://[redacted]@');
}
