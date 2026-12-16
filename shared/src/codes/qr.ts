import { encode } from 'uqr';

export interface QrMatrix {
  readonly size: number;
  readonly data: readonly (readonly boolean[])[];
}

export interface QrEncodeOptions {
  readonly ecc?: 'L' | 'M' | 'Q' | 'H';
  readonly border?: number;
}

/**
 * Encodes a UTF-8 string into a 2D boolean QR matrix (`true` = dark module).
 * Pure TypeScript with zero DOM dependency so both SVG and PDF vector renderers
 * produce identical scannable QR codes.
 */
export function encodeQrMatrix(value: string, options: QrEncodeOptions = {}): QrMatrix {
  const result = encode(value, {
    ecc: options.ecc ?? 'M',
    border: options.border ?? 2,
  });
  return {
    size: result.size,
    data: result.data,
  };
}
