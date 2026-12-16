/**
 * Canonical QR & barcode payload protocol shared by `@nexuserp/api` and `@nexuserp/web`.
 *
 * Security & Constitution notes:
 * - Payloads carry NO secrets, NO session tokens, and NO cross-tenant authority.
 * - Every scanned code is resolved server-side under the caller's authenticated
 *   organization and RBAC permissions.
 * - Invoice payloads explicitly mark `op=1` (operational invoice, not a tax invoice)
 *   per Constitution Principle VII.
 */

export const USER_BADGE_PREFIX = 'USR-';

const USER_BADGE_PATTERN = /^USR-\d{6,}$/i;
const INVOICE_NUMBER_PATTERN = /^INV-\d{6,}$/i;

export function formatUserBadgeCode(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Badge sequence must be a positive integer.');
  }
  return `${USER_BADGE_PREFIX}${String(sequence).padStart(6, '0')}`;
}

export function buildUserQrPayload(badgeCode: string): string {
  return `nexuserp://v1/user/${encodeURIComponent(badgeCode.trim().toUpperCase())}`;
}

export function buildProductQrPayload(code: string): string {
  return `nexuserp://v1/product/${encodeURIComponent(code.trim())}`;
}

export interface InvoiceQrInput {
  readonly number: string;
  readonly total: string;
  readonly currencyCode: string;
  readonly issueDate?: string | null;
  readonly dueDate?: string | null;
}

export function buildInvoiceQrPayload(input: InvoiceQrInput): string {
  const params = new URLSearchParams();
  params.set('t', input.total);
  params.set('c', input.currencyCode);
  if (input.issueDate) params.set('i', input.issueDate);
  if (input.dueDate) params.set('d', input.dueDate);
  params.set('op', '1');
  return `nexuserp://v1/invoice/${encodeURIComponent(input.number.trim().toUpperCase())}?${params.toString()}`;
}

export type ScannedCodeResult =
  | {
      readonly kind: 'user';
      readonly badgeCode: string;
      readonly raw: string;
    }
  | {
      readonly kind: 'invoice';
      readonly number: string;
      readonly total?: string;
      readonly currencyCode?: string;
      readonly issueDate?: string;
      readonly dueDate?: string;
      readonly raw: string;
    }
  | {
      readonly kind: 'product';
      readonly code: string;
      readonly raw: string;
    };

/**
 * Parses any scanned QR URI or 1D barcode string into a typed NexusERP target.
 * Returns `null` for blank input.
 */
export function parseScannedCode(rawInput: string): ScannedCodeResult | null {
  const raw = rawInput.trim();
  if (raw === '') return null;

  // 1. Canonical NexusERP URI: nexuserp://v1/<entity>/<value>?...
  if (raw.toLowerCase().startsWith('nexuserp://')) {
    try {
      const withoutScheme = raw.slice('nexuserp://'.length);
      const [pathPart = '', queryPart = ''] = withoutScheme.split('?');
      const segments = pathPart.split('/').filter(Boolean);
      // segments: ['v1', entity, value]
      const entitySegment = segments[1];
      if (segments[0] === 'v1' && entitySegment !== undefined && segments.length >= 3) {
        const entity = entitySegment.toLowerCase();
        const value = decodeURIComponent(segments.slice(2).join('/')).trim();
        const params = new URLSearchParams(queryPart);

        if (entity === 'user' && value !== '') {
          return { kind: 'user', badgeCode: value.toUpperCase(), raw };
        }
        if (entity === 'invoice' && value !== '') {
          return {
            kind: 'invoice',
            number: value.toUpperCase(),
            total: params.get('t') ?? undefined,
            currencyCode: params.get('c') ?? undefined,
            issueDate: params.get('i') ?? undefined,
            dueDate: params.get('d') ?? undefined,
            raw,
          };
        }
        if (entity === 'product' && value !== '') {
          return { kind: 'product', code: value, raw };
        }
      }
    } catch {
      // Fall through to raw pattern matching
    }
  }

  // 2. Direct 1D barcode / document number patterns
  if (INVOICE_NUMBER_PATTERN.test(raw)) {
    return { kind: 'invoice', number: raw.toUpperCase(), raw };
  }
  if (USER_BADGE_PATTERN.test(raw)) {
    return { kind: 'user', badgeCode: raw.toUpperCase(), raw };
  }

  // 3. Default: product barcode (EAN-13, UPC-A, EAN-8, Code-128) or SKU
  return { kind: 'product', code: raw, raw };
}
