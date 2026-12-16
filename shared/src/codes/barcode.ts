/**
 * Pure TypeScript 1D barcode validation, generation, and module encoding.
 *
 * Zero DOM or runtime dependencies: consumed identically by `@nexuserp/web`
 * (for crisp SVG labels) and `@nexuserp/api` (for native vector PDF rendering).
 */

export const BARCODE_MAX_LENGTH = 64;

/** Printable ASCII (Code-128B safe) with no leading/trailing whitespace. */
export const BARCODE_PATTERN = /^[\x21-\x7E](?:[\x20-\x7E]{0,62}[\x21-\x7E])?$/;

export type BarcodeFormat = 'EAN13' | 'EAN8' | 'UPCA' | 'CODE128';

export interface EncodedBarcode {
  readonly format: BarcodeFormat;
  /** Module sequence where `true` = dark bar, `false` = light space. */
  readonly modules: readonly boolean[];
  readonly displayValue: string;
}

/** Computes the GS1 Mod-10 check digit for a 12-digit EAN-13 payload. */
export function computeEan13CheckDigit(twelveDigits: string): string {
  if (!/^\d{12}$/.test(twelveDigits)) {
    throw new Error('EAN-13 payload must be exactly 12 digits.');
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = twelveDigits.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return String(check);
}

/** Returns true when `value` is a valid 13-digit EAN-13 with a matching check digit. */
export function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  return computeEan13CheckDigit(value.slice(0, 12)) === value[12];
}

/** Returns true when `value` is a valid 12-digit UPC-A with a matching check digit. */
export function isValidUpcA(value: string): boolean {
  if (!/^\d{12}$/.test(value)) return false;
  return isValidEan13(`0${value}`);
}

/** Returns true when `value` is a valid 8-digit EAN-8 with a matching check digit. */
export function isValidEan8(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 7; i += 1) {
    const digit = value.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? digit * 3 : digit;
  }
  const check = (10 - (sum % 10)) % 10;
  return String(check) === value[7];
}

/**
 * Formats an internal-use GS1 EAN-13 barcode (prefix `200`, reserved by GS1
 * for in-store / internal numbering) from a positive integer sequence.
 */
export function formatInternalEan13(sequenceNumber: number): string {
  if (!Number.isInteger(sequenceNumber) || sequenceNumber < 1 || sequenceNumber > 999_999_999) {
    throw new Error('Sequence number must be an integer between 1 and 999999999.');
  }
  const body = `200${String(sequenceNumber).padStart(9, '0')}`;
  return `${body}${computeEan13CheckDigit(body)}`;
}

/** Detects the best 1D symbology for a barcode string. */
export function detectBarcodeFormat(value: string): BarcodeFormat {
  const trimmed = value.trim();
  if (isValidEan13(trimmed)) return 'EAN13';
  if (isValidUpcA(trimmed)) return 'UPCA';
  if (isValidEan8(trimmed)) return 'EAN8';
  return 'CODE128';
}

// ---------------------------------------------------------------------------
// EAN-13 encoder (95 modules)
// ---------------------------------------------------------------------------

const EAN_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
] as const;

const EAN_G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
] as const;

const EAN_R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
] as const;

const EAN_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
] as const;

function bitsToBooleans(bits: string): boolean[] {
  const out: boolean[] = [];
  for (let i = 0; i < bits.length; i += 1) {
    out.push(bits[i] === '1');
  }
  return out;
}

/** Encodes a valid 13-digit EAN-13 string into its 95-module bar/space array. */
export function encodeEan13(value: string): readonly boolean[] {
  if (!isValidEan13(value)) {
    throw new Error(`Invalid EAN-13 value: ${value}`);
  }
  const firstDigit = value.charCodeAt(0) - 48;
  const parity = EAN_PARITY[firstDigit]!;
  let bits = '101'; // Left guard
  for (let i = 1; i <= 6; i += 1) {
    const digit = value.charCodeAt(i) - 48;
    bits += parity[i - 1] === 'L' ? EAN_L[digit]! : EAN_G[digit]!;
  }
  bits += '01010'; // Center guard
  for (let i = 7; i <= 12; i += 1) {
    const digit = value.charCodeAt(i) - 48;
    bits += EAN_R[digit]!;
  }
  bits += '101'; // Right guard
  return bitsToBooleans(bits);
}

// ---------------------------------------------------------------------------
// Code-128 Set B encoder (ISO/IEC 15417)
// ---------------------------------------------------------------------------

/** Standard Code-128 bar/space width patterns for values 0..106. */
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412',
  '211214', '211232', '2331112',
];

const CODE128_START_B = 104;
const CODE128_STOP = 106;

function appendWidths(modules: boolean[], pattern: string): void {
  let isBar = true;
  for (let i = 0; i < pattern.length; i += 1) {
    const width = pattern.charCodeAt(i) - 48;
    for (let w = 0; w < width; w += 1) {
      modules.push(isBar);
    }
    isBar = !isBar;
  }
}

/** Encodes any printable ASCII string (0x20..0x7E) into Code-128 Set B modules. */
export function encodeCode128B(value: string): readonly boolean[] {
  if (value.length === 0) {
    throw new Error('Code-128 value must not be empty.');
  }
  const codes: number[] = [CODE128_START_B];
  let checksum = CODE128_START_B;

  for (let i = 0; i < value.length; i += 1) {
    const charCode = value.charCodeAt(i);
    if (charCode < 32 || charCode > 126) {
      throw new Error(`Unsupported Code-128B character at index ${i}.`);
    }
    const symbol = charCode - 32;
    codes.push(symbol);
    checksum += symbol * (i + 1);
  }

  codes.push(checksum % 103);
  codes.push(CODE128_STOP);

  const modules: boolean[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    if (pattern !== undefined) {
      appendWidths(modules, pattern);
    }
  }
  return modules;
}

/**
 * Encodes a barcode value using EAN-13 when it is a valid 13-digit EAN-13,
 * falling back to Code-128B for all other printable ASCII values (SKUs, invoice
 * numbers, badge codes, UPC/EAN-8, custom codes).
 */
export function encodeBarcodeModules(value: string): EncodedBarcode {
  const trimmed = value.trim();
  const format = detectBarcodeFormat(trimmed);
  if (format === 'EAN13') {
    return {
      format: 'EAN13',
      modules: encodeEan13(trimmed),
      displayValue: trimmed,
    };
  }
  return {
    format,
    modules: encodeCode128B(trimmed),
    displayValue: trimmed,
  };
}
