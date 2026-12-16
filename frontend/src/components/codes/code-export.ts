import { buildUserQrPayload, encodeBarcodeModules, encodeQrMatrix } from '@nexuserp/shared';

/**
 * Client-side helpers to serialize rendered QR/barcode SVGs and full Staff ID
 * Badges into standalone `.svg`, `.png`, or printable outputs with concrete
 * colors so exported files render identically outside the app's CSS scope.
 */

export function badgeInitials(name: string): string {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

function readCodeColors(): { surface: string; ink: string } {
  const styles = getComputedStyle(document.documentElement);
  const surface = styles.getPropertyValue('--color-code-surface').trim() || 'white';
  const ink = styles.getPropertyValue('--color-code-ink').trim() || 'black';
  return { surface, ink };
}

function resolveSvgMarkup(svg: SVGSVGElement): string {
  const { surface, ink } = readCodeColors();

  const clone = svg.cloneNode(true) as SVGSVGElement;
  const serialized = new XMLSerializer()
    .serializeToString(clone)
    .replaceAll('var(--color-code-surface)', surface)
    .replaceAll('var(--color-code-ink)', ink);
  return serialized;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function triggerDownload(href: string, filename: string): void {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function downloadSvgMarkup(markup: string, filename: string): void {
  const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename.endsWith('.svg') ? filename : `${filename}.svg`);
  URL.revokeObjectURL(url);
}

export function downloadSvgMarkupAsPng(
  markup: string,
  width: number,
  height: number,
  filename: string,
  scale = 3,
): void {
  const svgBlob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL('image/png');
      triggerDownload(pngUrl, filename.endsWith('.png') ? filename : `${filename}.png`);
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

export function printSvgMarkup(markup: string, title = 'Staff ID Badge'): void {
  printSvgSheet([markup], title, 1);
}

/**
 * Prints one or more standalone badge SVGs in a clean print-only iframe so no
 * app chrome is included and vector colors render accurately on paper/PDF.
 */
export function printSvgSheet(
  markups: readonly string[],
  title = 'Staff ID Badges',
  columns: 1 | 2 = 2,
): void {
  if (markups.length === 0) return;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc || typeof win.print !== 'function') {
    iframe.remove();
    window.print();
    return;
  }

  const cleanup = () => {
    iframe.remove();
  };

  const gridCss =
    columns === 1
      ? 'display: flex; justify-content: center; align-items: flex-start; padding: 16px;'
      : 'display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; padding: 12px; align-items: start; justify-items: center;';

  const itemsHtml = markups
    .map((svg) => `<div class="badge-print-item">${svg}</div>`)
    .join('');

  doc.open();
  doc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(title)}</title>
    <style>
      @page { margin: 10mm; }
      html, body {
        margin: 0;
        padding: 0;
        background: white;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .badge-print-sheet {
        ${gridCss}
      }
      .badge-print-item {
        break-inside: avoid;
        page-break-inside: avoid;
        max-width: 100%;
      }
      svg {
        max-width: 100%;
        height: auto;
        display: block;
      }
    </style>
  </head>
  <body><div class="badge-print-sheet">${itemsHtml}</div></body>
</html>`);
  doc.close();

  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } finally {
      // Fallback cleanup in case afterprint does not fire in some browsers.
      setTimeout(cleanup, 60_000);
    }
  }, 50);
}

export interface StaffBadgeSvgParams {
  readonly organizationName: string;
  readonly statusLabel: string;
  readonly isActive: boolean;
  readonly initials: string;
  readonly displayName: string;
  readonly email: string;
  readonly roles: readonly string[];
  readonly codeLabel: string;
  readonly badgeCode: string;
  readonly qrSvg: SVGSVGElement | null;
  readonly barcodeSvg: SVGSVGElement | null;
  readonly badgeEl: HTMLElement | null;
}

function approxTextWidth(text: string, fontSize: number, bold = false): number {
  const factor = bold ? 0.62 : 0.56;
  return Math.ceil(text.length * fontSize * factor);
}

function generateQrInner(badgeCode: string): { viewBox: string; inner: string } | null {
  const trimmed = badgeCode.trim();
  if (!trimmed) return null;
  try {
    const { surface, ink } = readCodeColors();
    const matrix = encodeQrMatrix(buildUserQrPayload(trimmed), { ecc: 'M', border: 2 });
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
    return {
      viewBox: `0 0 ${matrix.size} ${matrix.size}`,
      inner: `<rect width="${matrix.size}" height="${matrix.size}" fill="${escapeXml(surface)}" /><path d="${segments.join('')}" fill="${escapeXml(ink)}" />`,
    };
  } catch {
    return null;
  }
}

function generateBarcodeInner(badgeCode: string, height = 40): { viewBox: string; inner: string } | null {
  const trimmed = badgeCode.trim();
  if (!trimmed) return null;
  try {
    const { surface, ink } = readCodeColors();
    const encoded = encodeBarcodeModules(trimmed);
    const quietZone = 10;
    const moduleWidth = 2;
    const totalWidth = encoded.modules.length * moduleWidth + quietZone * 2;
    const totalHeight = height + 16 + 8;
    const rects: string[] = [];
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
      rects.push(`<rect x="${quietZone + idx * moduleWidth}" y="4" width="${run * moduleWidth}" height="${height}" />`);
      idx += run;
    }
    return {
      viewBox: `0 0 ${totalWidth} ${totalHeight}`,
      inner: `<rect width="${totalWidth}" height="${totalHeight}" fill="${escapeXml(surface)}" /><g fill="${escapeXml(ink)}">${rects.join('')}</g><text x="${totalWidth / 2}" y="${height + 18}" text-anchor="middle" font-size="11" font-family="monospace" fill="${escapeXml(ink)}">${escapeXml(encoded.displayValue)}</text>`,
    };
  } catch {
    return null;
  }
}

function extractInnerSvg(svg: SVGSVGElement | null): { viewBox: string; inner: string } | null {
  if (!svg) return null;
  const { surface, ink } = readCodeColors();
  const viewBox = svg.getAttribute('viewBox') ?? '0 0 100 100';
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const serialized = new XMLSerializer()
    .serializeToString(clone)
    .replaceAll('var(--color-code-surface)', surface)
    .replaceAll('var(--color-code-ink)', ink);
  const start = serialized.indexOf('>');
  const end = serialized.lastIndexOf('</svg>');
  if (start === -1 || end === -1 || end <= start) return null;
  return { viewBox, inner: serialized.slice(start + 1, end) };
}

function readBadgePalette(badgeEl: HTMLElement | null, isActive: boolean) {
  const rootStyles = getComputedStyle(document.documentElement);
  const badgeStyles = badgeEl ? getComputedStyle(badgeEl) : null;
  const statusEl = badgeEl?.querySelector('.staff-badge__header .badge') as HTMLElement | null;
  const statusStyles = statusEl ? getComputedStyle(statusEl) : null;
  const avatarEl = badgeEl?.querySelector('.staff-badge__avatar') as HTMLElement | null;
  const avatarStyles = avatarEl ? getComputedStyle(avatarEl) : null;
  const roleEl = badgeEl?.querySelector('.role-badges .badge') as HTMLElement | null;
  const roleStyles = roleEl ? getComputedStyle(roleEl) : null;

  const isTransparent = (v: string) =>
    v === '' || v === 'transparent' || v.endsWith(', 0)') || v.endsWith('/ 0)');
  const pick = (value: string | undefined, fallback: string) => {
    const trimmed = value?.trim() ?? '';
    return isTransparent(trimmed) ? fallback : trimmed;
  };
  const token = (name: string, fallback: string) =>
    rootStyles.getPropertyValue(name).trim() || fallback;

  return {
    fontFamily: pick(
      badgeStyles?.fontFamily,
      'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    ),
    cardBg: pick(badgeStyles?.backgroundColor, token('--color-card', 'white')),
    border: pick(badgeStyles?.borderColor, token('--color-border', 'gainsboro')),
    foreground: token('--color-foreground', 'black'),
    mutedForeground: token('--color-muted-foreground', 'slategray'),
    avatarBg: pick(avatarStyles?.backgroundColor, token('--color-primary', 'royalblue')),
    avatarColor: pick(avatarStyles?.color, token('--color-on-primary', 'white')),
    statusBg: pick(
      statusStyles?.backgroundColor,
      isActive
        ? token('--color-success-tint', 'honeydew')
        : token('--color-destructive-tint', 'mistyrose'),
    ),
    statusColor: pick(
      statusStyles?.color,
      isActive
        ? token('--color-on-success-tint', 'forestgreen')
        : token('--color-on-destructive-tint', 'crimson'),
    ),
    roleBg: pick(roleStyles?.backgroundColor, token('--color-info-tint', 'aliceblue')),
    roleColor: pick(roleStyles?.color, token('--color-on-info-tint', 'royalblue')),
    codeSurface: readCodeColors().surface,
  };
}

/**
 * Builds a self-contained vector SVG of the entire Staff ID Badge card
 * matching the live rendered layout, content, and styling.
 */
export function buildStaffBadgeSvg(params: StaffBadgeSvgParams): {
  readonly markup: string;
  readonly width: number;
  readonly height: number;
} {
  const palette = readBadgePalette(params.badgeEl, params.isActive);
  const width = 360;
  const pad = 20;
  const innerWidth = width - pad * 2;
  const font = escapeXml(palette.fontFamily);

  // Header row
  const headerY = pad + 16;
  const statusPillHeight = 24;
  const statusPillWidth = Math.max(54, approxTextWidth(params.statusLabel, 12, true) + 22);
  const statusPillX = width - pad - statusPillWidth;
  const statusPillY = pad;
  const headerDividerY = pad + 36;

  // Identity row
  const identityTop = headerDividerY + 18;
  const avatarSize = 48;
  const avatarX = pad;
  const avatarY = identityTop + 4;
  const infoX = pad + avatarSize + 16;
  const infoMaxW = width - pad - infoX;

  const nameY = identityTop + 14;
  const emailY = nameY + 21;

  // Role pills (wrap onto multiple rows if needed)
  const pillHeight = 22;
  const pillGapX = 6;
  const pillGapY = 6;
  const roleStartY = emailY + 10;
  const rolePills: { x: number; y: number; w: number; label: string }[] = [];
  let cursorX = infoX;
  let cursorY = roleStartY;
  for (const role of params.roles) {
    const pillW = Math.min(infoMaxW, Math.max(48, approxTextWidth(role, 12, true) + 20));
    if (cursorX > infoX && cursorX + pillW > infoX + infoMaxW) {
      cursorX = infoX;
      cursorY += pillHeight + pillGapY;
    }
    rolePills.push({ x: cursorX, y: cursorY, w: pillW, label: role });
    cursorX += pillW + pillGapX;
  }
  const identityBottom = Math.max(
    avatarY + avatarSize,
    rolePills.length > 0 ? cursorY + pillHeight : emailY + 4,
  );

  // Dashed divider
  const dashedY = identityBottom + 18;

  // QR code box
  const qrBoxTop = dashedY + 14;
  const qrSize = 108;
  const qrBoxPad = 6;
  const qrBoxSize = qrSize + qrBoxPad * 2;
  const qrExtracted = extractInnerSvg(params.qrSvg) ?? generateQrInner(params.badgeCode);

  // Barcode section
  const codeLabelY = qrBoxTop + qrBoxSize + 24;
  const barcodeBoxTop = codeLabelY + 10;
  const barcodeBoxHeight = 64;
  const barcodeBoxPadX = 8;
  const barcodeBoxPadY = 6;
  const barcodeExtracted = extractInnerSvg(params.barcodeSvg) ?? generateBarcodeInner(params.badgeCode);

  const height = barcodeBoxTop + barcodeBoxHeight + pad;

  const rolePillsMarkup = rolePills
    .map(
      (pill) => `
    <rect x="${pill.x}" y="${pill.y}" width="${pill.w}" height="${pillHeight}" rx="11" fill="${escapeXml(palette.roleBg)}" />
    <text x="${pill.x + pill.w / 2}" y="${pill.y + 15}" text-anchor="middle" font-size="12" font-weight="600" fill="${escapeXml(palette.roleColor)}" font-family="${font}">${escapeXml(pill.label)}</text>`,
    )
    .join('');

  const qrMarkup = qrExtracted
    ? `<svg x="${pad + qrBoxPad}" y="${qrBoxTop + qrBoxPad}" width="${qrSize}" height="${qrSize}" viewBox="${escapeXml(qrExtracted.viewBox)}" shape-rendering="crispEdges">${qrExtracted.inner}</svg>`
    : '';

  const barcodeMarkup = barcodeExtracted
    ? `<svg x="${pad + barcodeBoxPadX}" y="${barcodeBoxTop + barcodeBoxPadY}" width="${innerWidth - barcodeBoxPadX * 2}" height="${barcodeBoxHeight - barcodeBoxPadY * 2}" viewBox="${escapeXml(barcodeExtracted.viewBox)}" preserveAspectRatio="xMidYMid meet">${barcodeExtracted.inner}</svg>`
    : `<text x="${width / 2}" y="${barcodeBoxTop + 36}" text-anchor="middle" font-size="12" font-family="monospace" fill="${escapeXml(palette.foreground)}">${escapeXml(params.badgeCode)}</text>`;

  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(`${params.displayName} ${params.badgeCode}`)}">
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${escapeXml(palette.cardBg)}" stroke="${escapeXml(palette.border)}" stroke-width="1" />

  <!-- Header -->
  <text x="${pad}" y="${headerY}" font-size="15" font-weight="700" fill="${escapeXml(palette.foreground)}" font-family="${font}">${escapeXml(params.organizationName)}</text>
  <rect x="${statusPillX}" y="${statusPillY}" width="${statusPillWidth}" height="${statusPillHeight}" rx="12" fill="${escapeXml(palette.statusBg)}" />
  <text x="${statusPillX + statusPillWidth / 2}" y="${statusPillY + 16}" text-anchor="middle" font-size="12" font-weight="600" fill="${escapeXml(palette.statusColor)}" font-family="${font}">${escapeXml(params.statusLabel)}</text>
  <line x1="${pad}" y1="${headerDividerY}" x2="${width - pad}" y2="${headerDividerY}" stroke="${escapeXml(palette.border)}" stroke-width="1" />

  <!-- Identity -->
  <circle cx="${avatarX + avatarSize / 2}" cy="${avatarY + avatarSize / 2}" r="${avatarSize / 2}" fill="${escapeXml(palette.avatarBg)}" />
  <text x="${avatarX + avatarSize / 2}" y="${avatarY + avatarSize / 2 + 5.5}" text-anchor="middle" font-size="16" font-weight="700" fill="${escapeXml(palette.avatarColor)}" font-family="${font}">${escapeXml(params.initials)}</text>

  <text x="${infoX}" y="${nameY}" font-size="16" font-weight="700" fill="${escapeXml(palette.foreground)}" font-family="${font}">${escapeXml(params.displayName)}</text>
  <text x="${infoX}" y="${emailY}" font-size="13" font-weight="400" fill="${escapeXml(palette.mutedForeground)}" font-family="${font}">${escapeXml(params.email)}</text>${rolePillsMarkup}

  <!-- Divider -->
  <line x1="${pad}" y1="${dashedY}" x2="${width - pad}" y2="${dashedY}" stroke="${escapeXml(palette.border)}" stroke-width="1" stroke-dasharray="4 3" />

  <!-- QR Code -->
  <rect x="${pad}" y="${qrBoxTop}" width="${qrBoxSize}" height="${qrBoxSize}" rx="8" fill="${escapeXml(palette.codeSurface)}" stroke="${escapeXml(palette.border)}" stroke-width="1" />
  ${qrMarkup}

  <!-- Barcode -->
  <text x="${pad}" y="${codeLabelY}" font-size="12" font-weight="600" letter-spacing="0.5" fill="${escapeXml(palette.mutedForeground)}" font-family="${font}">${escapeXml(params.codeLabel.toUpperCase())}</text>
  <rect x="${pad}" y="${barcodeBoxTop}" width="${innerWidth}" height="${barcodeBoxHeight}" rx="8" fill="${escapeXml(palette.codeSurface)}" stroke="${escapeXml(palette.border)}" stroke-width="1" />
  ${barcodeMarkup}
</svg>`;

  return { markup, width, height };
}

export function downloadSvgElement(svg: SVGSVGElement | null, filename: string): void {
  if (!svg) return;
  downloadSvgMarkup(resolveSvgMarkup(svg), filename);
}

export function downloadSvgAsPng(svg: SVGSVGElement | null, filename: string, scale = 3): void {
  if (!svg) return;
  const viewBox = svg.viewBox?.baseVal;
  const baseW = viewBox && viewBox.width > 0 ? viewBox.width : svg.clientWidth || 240;
  const baseH = viewBox && viewBox.height > 0 ? viewBox.height : svg.clientHeight || 120;
  downloadSvgMarkupAsPng(resolveSvgMarkup(svg), baseW, baseH, filename, scale);
}
