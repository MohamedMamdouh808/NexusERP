/**
 * CSV download helpers.
 *
 * Values are quoted when they contain a separator, a quote or a newline, so
 * a product name like `Widget, "large"` round-trips as one field instead of
 * breaking the row shape. Line endings are CRLF, as RFC 4180 expects.
 */

const SEPARATOR = ',';
const QUOTE = '"';

function csvField(value: string): string {
  // Neutralize CSV formula injection; cells that would execute in a spreadsheet are prefixed with a single quote.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (
    safe.includes(SEPARATOR) ||
    safe.includes(QUOTE) ||
    safe.includes('\n') ||
    safe.includes('\r')
  ) {
    return `${QUOTE}${safe.replaceAll(QUOTE, QUOTE + QUOTE)}${QUOTE}`;
  }
  return safe;
}

export function csvLines(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [
    headers.map(csvField).join(SEPARATOR),
    ...rows.map((row) => row.map(csvField).join(SEPARATOR)),
  ];
  return lines.join('\r\n') + '\r\n';
}

/** Parses a small RFC 4180 CSV file, including quoted delimiters and newlines. */
export function parseCsv(contents: string): readonly (readonly string[])[] {
  const input = contents.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && input[index + 1] === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error('The CSV file has an unclosed quoted field.');
  row.push(field);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  if (rows.length === 0) throw new Error('The CSV file is empty.');

  const width = rows[0]?.length ?? 0;
  if (width === 0 || rows.some((entry) => entry.length !== width)) {
    throw new Error('Every CSV row must have the same number of columns.');
  }
  return rows;
}

export function downloadCsv(filename: string, contents: string): void {
  const blob = new Blob([contents], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
