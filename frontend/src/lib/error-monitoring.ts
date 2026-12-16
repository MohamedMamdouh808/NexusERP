/** Safe client error reporting. No secrets. requestId correlation. No-op unless a reporter is registered. */
export type ClientErrorEvent = {
  message: string;
  name?: string;
  stack?: string;
  requestId?: string;
  url?: string;
};

type Reporter = (event: ClientErrorEvent) => void;

let reporter: Reporter | null = null;

export function setErrorReporter(fn: Reporter | null): void {
  reporter = fn;
}

export function redactSecrets(value: string): string {
  return value
    .replace(
      /(password|passwd|secret|token|apikey|api_key|authorization|cookie)=([^\s&]+)/gi,
      '$1=[redacted]',
    )
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[redacted]');
}

export function reportError(event: ClientErrorEvent): void {
  reporter?.({
    message: redactSecrets(event.message),
    name: event.name,
    stack: event.stack ? redactSecrets(event.stack) : undefined,
    requestId: event.requestId,
    url: event.url,
  });
}
