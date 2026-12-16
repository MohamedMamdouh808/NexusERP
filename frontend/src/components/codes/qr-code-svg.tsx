import { forwardRef, useMemo } from 'react';
import { encodeQrMatrix } from '@nexuserp/shared';

export interface QrCodeSvgProps {
  readonly value: string;
  /** Rendered square dimension in CSS pixels (default 128). */
  readonly size?: number;
  readonly ecc?: 'L' | 'M' | 'Q' | 'H';
  readonly label?: string;
  readonly className?: string;
}

/**
 * Pure SVG 2D QR code renderer backed by `@nexuserp/shared`.
 * Uses `--color-code-surface` and `--color-code-ink` for guaranteed scanner contrast.
 */
export const QrCodeSvg = forwardRef<SVGSVGElement, QrCodeSvgProps>(function QrCodeSvg(
  { value, size = 128, ecc = 'M', label, className },
  ref,
) {
  const matrix = useMemo(() => {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    try {
      return encodeQrMatrix(trimmed, { ecc, border: 2 });
    } catch {
      return null;
    }
  }, [value, ecc]);

  const pathData = useMemo(() => {
    if (!matrix) return '';
    const segments: string[] = [];
    for (let row = 0; row < matrix.size; row += 1) {
      const rowData = matrix.data[row];
      if (!rowData) continue;
      for (let col = 0; col < matrix.size; col += 1) {
        if (rowData[col]) {
          segments.push(`M${col},${row}h1v1h-1z`);
        }
      }
    }
    return segments.join('');
  }, [matrix]);

  if (!matrix) return null;

  return (
    <svg
      ref={ref}
      className={className ? `code-svg code-svg--qr ${className}` : 'code-svg code-svg--qr'}
      width={size}
      height={size}
      viewBox={`0 0 ${matrix.size} ${matrix.size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label ?? `QR code`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width={matrix.size} height={matrix.size} fill="var(--color-code-surface)" />
      <path d={pathData} fill="var(--color-code-ink)" />
    </svg>
  );
});
