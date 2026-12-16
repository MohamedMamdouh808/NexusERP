import { describe, expect, it } from 'vitest';
import {
  buildInvoiceQrPayload,
  buildProductQrPayload,
  buildUserQrPayload,
  computeEan13CheckDigit,
  detectBarcodeFormat,
  encodeBarcodeModules,
  encodeCode128B,
  encodeEan13,
  encodeQrMatrix,
  formatInternalEan13,
  formatUserBadgeCode,
  isValidEan13,
  isValidEan8,
  isValidUpcA,
  parseScannedCode,
} from '../codes/index.js';

describe('@nexuserp/shared codes', () => {
  describe('barcode validation and generation', () => {
    it('computes and validates EAN-13 check digits', () => {
      expect(computeEan13CheckDigit('400638133393')).toBe('1');
      expect(isValidEan13('4006381333931')).toBe(true);
      expect(isValidEan13('4006381333930')).toBe(false);
    });

    it('generates valid internal-use GS1 EAN-13 barcodes', () => {
      const code1 = formatInternalEan13(1);
      const code42 = formatInternalEan13(42);
      expect(code1).toMatch(/^200000000001\d$/);
      expect(isValidEan13(code1)).toBe(true);
      expect(isValidEan13(code42)).toBe(true);
      expect(detectBarcodeFormat(code42)).toBe('EAN13');
    });

    it('validates UPC-A and EAN-8', () => {
      expect(isValidUpcA('036000291452')).toBe(true);
      expect(isValidUpcA('036000291453')).toBe(false);
      expect(isValidEan8('96385074')).toBe(true);
      expect(isValidEan8('96385075')).toBe(false);
    });

    it('encodes EAN-13 into exactly 95 modules with proper guards', () => {
      const modules = encodeEan13('4006381333931');
      expect(modules).toHaveLength(95);
      expect(modules.slice(0, 3)).toEqual([true, false, true]);
      expect(modules.slice(92, 95)).toEqual([true, false, true]);
    });

    it('encodes Code-128B with start, checksum, and stop patterns', () => {
      const modules = encodeCode128B('INV-000042');
      // 11 modules per symbol (1 start + 10 chars + 1 check) + 13 modules stop = 145
      expect(modules).toHaveLength(145);
      expect(modules[0]).toBe(true);
      expect(modules[modules.length - 1]).toBe(true);
    });

    it('chooses EAN13 for valid EAN-13 and falls back to Code-128B for SKUs/invoices', () => {
      const ean = encodeBarcodeModules('4006381333931');
      expect(ean.format).toBe('EAN13');
      expect(ean.modules).toHaveLength(95);

      const inv = encodeBarcodeModules('INV-000001');
      expect(inv.format).toBe('CODE128');
      expect(inv.modules.length).toBeGreaterThan(50);
    });
  });

  describe('QR matrix encoding', () => {
    it('produces a square boolean matrix with quiet zone', () => {
      const qr = encodeQrMatrix('nexuserp://v1/user/USR-000001');
      expect(qr.size).toBeGreaterThanOrEqual(25);
      expect(qr.data).toHaveLength(qr.size);
      expect(qr.data[0]).toHaveLength(qr.size);
      // Border (quiet zone) top-left is light
      expect(qr.data[0][0]).toBe(false);
    });
  });

  describe('canonical scan protocol', () => {
    it('builds and parses user badge QR & 1D codes', () => {
      const badge = formatUserBadgeCode(7);
      expect(badge).toBe('USR-000007');
      const uri = buildUserQrPayload(badge);
      expect(parseScannedCode(uri)).toEqual({
        kind: 'user',
        badgeCode: 'USR-000007',
        raw: uri,
      });
      expect(parseScannedCode('usr-000007')).toEqual({
        kind: 'user',
        badgeCode: 'USR-000007',
        raw: 'usr-000007',
      });
    });

    it('builds and parses operational invoice QR & 1D codes', () => {
      const uri = buildInvoiceQrPayload({
        number: 'INV-000042',
        total: '1250.50',
        currencyCode: 'USD',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
      });
      expect(uri).toContain('op=1');
      expect(parseScannedCode(uri)).toEqual({
        kind: 'invoice',
        number: 'INV-000042',
        total: '1250.50',
        currencyCode: 'USD',
        issueDate: '2026-12-01',
        dueDate: '2026-12-31',
        raw: uri,
      });
      expect(parseScannedCode('INV-000042')).toEqual({
        kind: 'invoice',
        number: 'INV-000042',
        raw: 'INV-000042',
      });
    });

    it('builds and parses product QR & raw EAN/SKU barcodes', () => {
      const uri = buildProductQrPayload('2000000000017');
      expect(parseScannedCode(uri)).toEqual({
        kind: 'product',
        code: '2000000000017',
        raw: uri,
      });
      expect(parseScannedCode('4006381333931')).toEqual({
        kind: 'product',
        code: '4006381333931',
        raw: '4006381333931',
      });
      expect(parseScannedCode('   ')).toBeNull();
    });
  });
});
