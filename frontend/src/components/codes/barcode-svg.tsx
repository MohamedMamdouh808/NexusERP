import { forwardRef, useMemo } from 'react';
import { encodeBarcodeModules } from '@nexuserp/shared';

export interface BarcodeSvgProps {
  /** Value to encode (EAN-13 auto-detected; all other ASCII uses Code-128B). */
  readonly value: string;
  /** Bar height in SVG viewBox units (default 48). */
  readonly height?: number;
  /** Whether to show the human-readable caption below the bars. */
  readonly showValue?: boolean;
  /** Accessible label for screen readers. */
  readonly label?: string;
  readonly className?: string;
}

/**
 * Pure SVG 1D barcode renderer (EAN-13 & Code-128B) backed by `@nexuserp/shared`.
 * Uses design tokens `--color-code-surface` and `--color-code-ink` so barcodes
 * remain high-contrast and scannable in both light and dark themes.
 */
export const BarcodeSvg = forwardRef<SVGSVGElement, BarcodeSvgProps>(function BarcodeSvg(
  { value, height = 48, showValue = true, label, className },
  ref,
) {
  const encoded = useMemo(() => {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    try {
      return encodeBarcodeModules(trimmed);
    } catch {
      return null;
    }
  }, [value]);

  if (!encoded) return null;

  const quietZone = 10;
  const moduleWidth = 2;
  const totalWidth = encoded.modules.length * moduleWidth + quietZone * 2;
  const captionHeight = showValue ? 16 : 0;
  const totalHeight = height + captionHeight + 8;

  // Group contiguous dark modules into single <rect> elements for smaller, sharper SVG.
  const bars: { x: number; width: number }[] = [];
  let idx = 0;
  while (idx < encoded.modules.length) {
    if (!encoded.modules[idx]) {
      idx += 1;
      continue;
    }
    let run = 1;
    while (idx + run < encoded.modules.length && encoded.modules[idx + run]) {
      run += 1;
    }
    bars.push({ x: quietZone + idx * moduleWidth, width: run * moduleWidth });
    idx += run;
  }

  return (
    <svg
      ref={ref}
      className={className ? `code-svg code-svg--barcode ${className}` : 'code-svg code-svg--barcode'}
      viewBox={`0 0 ${totalWidth} ${totalHeight}`}
      role="img"
      aria-label={label ?? `${encoded.format} barcode ${encoded.displayValue}`}
      xmlns="http://www.w3.org/2000/svg"
      direction="ltr"
    >
      <rect width={totalWidth} height={totalHeight} fill="var(--color-code-surface)" />
      <g fill="var(--color-code-ink)">
        {bars.map((bar) => (
          <rect key={bar.x} x={bar.x} y={4} width={bar.width} height={height} />
        ))}
      </g>
      {showValue && (
        <text
          x={totalWidth / 2}
          y={height + 18}
          textAnchor="middle"
          fontSize="11"
          fontFamily="monospace"
          fill="var(--color-code-ink)"
        >
          {encoded.displayValue}
        </text>
      )}
    </svg>
  );
});
