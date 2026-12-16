import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Inject,
  Optional,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import {
  DEFAULT_ERROR_MESSAGES,
  ERROR_CODES,
  ERROR_CODE_STATUS,
  type ErrorCode,
  type ErrorDetail,
} from '@nexuserp/shared';
import type { Response } from 'express';
import { getRequestId } from '../logging/request-context';
import { ErrorMonitor, redactSecrets } from '../../platform/error-monitoring/error-monitor';

/**
 * The single place a failing response is produced.
 *
 * FR-021 and FR-022: EVERY failure - validation, authentication, authorization, missing
 * record, conflict, rate limit, and anything unexpected - returns exactly
 * `{ code, message, details, requestId }`. Making one component responsible for the
 * shape is the only reliable way to guarantee it; per-endpoint filters are exactly the
 * inconsistency the requirement forbids.
 *
 * FR-026: an unexpected failure returns a fixed message containing no stack trace, file
 * path, query, or internal detail. The original error is logged under the request
 * identifier and never returned. The identifier alone is enough to find the full record,
 * which is what makes the message safe to display verbatim.
 */

/** An application-thrown failure carrying an explicit code. */
export class AppException extends HttpException {
  readonly errorCode: ErrorCode;
  readonly details: readonly ErrorDetail[];
  /**
   * How long the caller should wait, in seconds, when the failure is a rate
   * limit. The filter turns it into the `Retry-After` header: a client that is
   * told to wait must be told HOW LONG, in the header every client reads.
   */
  readonly retryAfterSeconds?: number;

  constructor(
    errorCode: ErrorCode,
    details: readonly ErrorDetail[] = [],
    message?: string,
    retryAfterSeconds?: number,
  ) {
    const status = ERROR_CODE_STATUS[errorCode];
    super(message ?? DEFAULT_ERROR_MESSAGES[errorCode], status);
    this.errorCode = errorCode;
    this.details = details;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Maps a validation failure onto `details` entries carrying a dotted field path.
 *
 * FR-024: a form must be able to render the message under the offending control, so the
 * path must identify the field. Nested paths use dots, e.g. `lines.2.quantity`.
 */
function toValidationDetails(exception: HttpException): ErrorDetail[] {
  const response = exception.getResponse();
  if (typeof response !== 'object' || response === null) return [];

  const candidate = response as { message?: unknown; issues?: unknown };

  // The Zod pipes report their issues with a dotted path per issue. That path
  // IS the field the message belongs under, and without it every Zod-validated
  // body answers with an unnamed message - a form cannot put the message under
  // the control that caused it (FR-024).
  if (Array.isArray(candidate.issues)) {
    const details = candidate.issues
      .map((raw) => {
        const issue = raw as { path?: unknown; message?: unknown };
        const path = typeof issue.path === 'string' ? issue.path : '';
        const message = typeof issue.message === 'string' ? issue.message : '';
        return {
          field: path.length > 0 ? path : null,
          code: 'VALIDATION_ERROR',
          message:
            message.length > 0 ? message : DEFAULT_ERROR_MESSAGES[ERROR_CODES.VALIDATION_ERROR],
        };
      })
      .filter((detail) => detail.message.length > 0);
    if (details.length > 0) return details;
  }

  if (typeof candidate.message !== 'string' && !Array.isArray(candidate.message)) return [];

  const messages = Array.isArray(candidate.message) ? candidate.message : [candidate.message];

  return messages.map((raw) => {
    const text = String(raw);
    // NestJS validation messages begin with the property path; split it off so the
    // message a user reads does not repeat a technical path.
    const separator = text.indexOf(' ');
    const path = separator === -1 ? '' : text.slice(0, separator);
    const message = separator === -1 ? text : text.slice(separator + 1);
    return {
      field: path.length > 0 ? path : null,
      code: 'VALIDATION_ERROR',
      message: message.length > 0 ? message : DEFAULT_ERROR_MESSAGES[ERROR_CODES.VALIDATION_ERROR],
    };
  });
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(
    @Optional() @Inject(ErrorMonitor) private readonly errorMonitor: ErrorMonitor | null = null,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const requestId = getRequestId() ?? 'unknown';

    const { status, code, message, details, retryAfterSeconds } = this.classify(exception);

    if (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
      // The stack lives here and ONLY here (FR-040). It is never returned.
      const request = http.getRequest<{ url?: string }>();
      const route = request?.url ?? 'unknown route';
      const name = exception instanceof Error ? exception.name : 'UnknownError';
      const message = exception instanceof Error ? exception.message : String(exception);
      const stack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(
        `${code} ${status} on ${route}`,
        stack ? redactSecrets(stack) : redactSecrets(message),
      );
      this.errorMonitor?.capture({
        requestId,
        status,
        code,
        route,
        name,
        message: redactSecrets(message),
        ...(stack ? { stack: redactSecrets(stack) } : {}),
      });
    }

    // FR-031: the user-visible message carries the identifier so a user can quote it.
    const finalMessage =
      code === ERROR_CODES.INTERNAL_ERROR
        ? DEFAULT_ERROR_MESSAGES[ERROR_CODES.INTERNAL_ERROR].replace('{requestId}', requestId)
        : message;

    // A client that is told to wait is told HOW LONG, in the header every
    // client reads. The message repeats it for the reader.
    if (retryAfterSeconds !== undefined) {
      response.setHeader('Retry-After', String(Math.max(1, Math.ceil(retryAfterSeconds))));
    }

    response.status(status).json({ code, message: finalMessage, details, requestId });
  }

  /** Maps any thrown value onto the catalogued envelope. */
  private classify(exception: unknown): {
    status: number;
    code: ErrorCode;
    message: string;
    details: readonly ErrorDetail[];
    retryAfterSeconds?: number;
  } {
    if (exception instanceof AppException) {
      return {
        status: ERROR_CODE_STATUS[exception.errorCode],
        code: exception.errorCode,
        message: exception.message,
        details: exception.details,
        ...(exception.retryAfterSeconds !== undefined
          ? { retryAfterSeconds: exception.retryAfterSeconds }
          : {}),
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      // Validation details belong to a 400. Splitting the message of a 404 or a
      // 409 on its first space would invent a field ("Sales" for "Sales order
      // not found.") and mangle the sentence, so only validation failures are
      // taken apart.
      const details = status === HttpStatus.BAD_REQUEST ? toValidationDetails(exception) : [];
      const code = this.codeForStatus(status);

      if (code === ERROR_CODES.VALIDATION_ERROR && details.length > 0) {
        return {
          status,
          code,
          message: DEFAULT_ERROR_MESSAGES[ERROR_CODES.VALIDATION_ERROR],
          details,
        };
      }

      return { status, code, message: this.safeMessage(exception, code), details };
    }

    // Anything unrecognised: a fixed message, the cause recorded under the identifier.
    return {
      status: ERROR_CODE_STATUS[ERROR_CODES.INTERNAL_ERROR],
      code: ERROR_CODES.INTERNAL_ERROR,
      message: DEFAULT_ERROR_MESSAGES[ERROR_CODES.INTERNAL_ERROR],
      details: [],
    };
  }

  /** Chooses the catalogued code that matches an HTTP status. */
  private codeForStatus(status: HttpStatus): ErrorCode {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return ERROR_CODES.VALIDATION_ERROR;
      case HttpStatus.UNAUTHORIZED:
        return ERROR_CODES.UNAUTHENTICATED;
      case HttpStatus.FORBIDDEN:
        return ERROR_CODES.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ERROR_CODES.NOT_FOUND;
      case HttpStatus.METHOD_NOT_ALLOWED:
        return ERROR_CODES.METHOD_NOT_ALLOWED;
      case HttpStatus.CONFLICT:
        return ERROR_CODES.CONFLICT;
      case HttpStatus.PAYLOAD_TOO_LARGE:
        return ERROR_CODES.PAYLOAD_TOO_LARGE;
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return ERROR_CODES.VALIDATION_FAILED;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ERROR_CODES.TOO_MANY_REQUESTS;
      case HttpStatus.NOT_IMPLEMENTED:
        return ERROR_CODES.NOT_IMPLEMENTED;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ERROR_CODES.SERVICE_UNAVAILABLE;
      default:
        return status >= HttpStatus.INTERNAL_SERVER_ERROR
          ? ERROR_CODES.INTERNAL_ERROR
          : ERROR_CODES.CONFLICT;
    }
  }

  /**
   * Returns a message that is safe to send.
   *
   * A handler may have set a deliberate message (an `AppException` does), but an
   * arbitrary thrown message is not trusted: it could contain a query or a path.
   *
   * The one exception is a resource-not-found sentence: every service throws
   * `NotFoundException('<Entity> not found.')`, and collapsing those into
   * "Record not found." tells the user nothing about WHAT is missing (FR-024's
   * spirit: say what failed, not just that something did). The match is a narrow
   * allowlist - a short capitalised label ending in " not found." - so a leaked
   * driver message such as `postgres://user:pw@host/db` can never pass through.
   */
  private safeMessage(exception: HttpException, code: ErrorCode): string {
    if (exception.getStatus() === HttpStatus.NOT_FOUND) {
      const response = exception.getResponse();
      const raw =
        typeof response === 'string'
          ? response
          : (response as { message?: unknown } | null)?.message;
      if (typeof raw === 'string' && /^[A-Z][A-Za-z0-9 ,'()/-]{0,80} not found\.$/.test(raw)) {
        return raw;
      }
    }
    return DEFAULT_ERROR_MESSAGES[code] ?? DEFAULT_ERROR_MESSAGES[ERROR_CODES.INTERNAL_ERROR];
  }
}
