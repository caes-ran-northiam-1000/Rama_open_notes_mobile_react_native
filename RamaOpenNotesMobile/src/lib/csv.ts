/**
 * Parse a CSV document into rows while respecting escaped quotes,
 * quoted delimiters, and line breaks embedded in quoted fields.
 */
export function parseCsv(input: string): string[][] {
  const source = input.startsWith("\uFEFF") ? input.slice(1) : input;
  if (source.length === 0) return [];

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let afterQuote = false;
  let fieldStarted = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (afterQuote && char !== "," && char !== "\r" && char !== "\n" && char !== " " && char !== "\t") {
      throw new Error("Unexpected character after a quoted CSV field.");
    }

    if (char === '"' && field.length === 0 && !afterQuote) {
      inQuotes = true;
      fieldStarted = true;
      continue;
    }

    if (char === ",") {
      row.push(field);
      field = "";
      afterQuote = false;
      fieldStarted = true;
      continue;
    }

    if (char === "\r" || char === "\n") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.length > 1 || row.some((cell) => cell.length > 0) || fieldStarted) rows.push(row);
      row = [];
      field = "";
      afterQuote = false;
      fieldStarted = false;
      continue;
    }

    if (!afterQuote) {
      field += char;
      if (char.length > 0) fieldStarted = true;
    }
  }

  if (inQuotes) throw new Error("Unterminated quoted CSV field.");
  if (fieldStarted || field.length > 0 || row.length > 0 || afterQuote) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}
