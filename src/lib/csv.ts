/**
 * CSV output for the admin exports.
 *
 * Lives in `lib` because two controllers now produce spreadsheets, and a
 * formatter that drifts between them would be noticed only by whoever opened
 * the wrong file. The one rule that matters is `csvCell`: a cell beginning with
 * `=`, `+`, `-` or `@` is executed by Excel and Sheets, so it is prefixed with
 * an apostrophe to make it inert.
 */

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  if (Array.isArray(value)) value = value.join('; ');

  let out = String(value);

  // Neutralise spreadsheet formula injection.
  if (/^[=+\-@\t\r]/.test(out)) out = `'${out}`;

  return `"${out.replace(/"/g, '""')}"`;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => (row as unknown[]).map(csvCell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}
