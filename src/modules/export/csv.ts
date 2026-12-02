export const UTF8_BOM = "\uFEFF";

/**
 * Prevents spreadsheet formula injection (CSV/DDE attacks) by prefixing cells
 * that begin with =, +, -, @, tab (\t), or carriage return (\r) with a single quote.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatCsvRow(cells: Array<string | number | null | undefined>): string {
  return `${cells.map(sanitizeCsvCell).join(",")}\r\n`;
}

export function slugifyFilename(title: string, now: Date = new Date()): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const datePart = now.toISOString().slice(0, 10);
  return `${slug || "poll-export"}-${datePart}`;
}
