const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

function toCell(value) {
  if (value === null || value === undefined) return "";

  let text;
  if (value instanceof Date) {
    text = value.toISOString();
  } else if (typeof value === "string") {
    text = FORMULA_START.test(value) ? `'${value}` : value;
  } else {
    text = String(value);
  }

  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(columns, rows) {
  const header = columns.map((column) => toCell(column.label));
  const body = rows.map((row) => columns.map((column) => toCell(row[column.key])));

  return [header, ...body].map((cells) => cells.join(",")).join("\r\n") + "\r\n";
}
